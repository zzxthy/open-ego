'use strict';
// Internal, offline, user-scope deployment. No network, registry, services,
// startup hooks, desktop shortcuts, browser defaults or deletion of user data.
// Commands are plans unless an operator supplies the exact observed plan hash.
// --test only uses freshly created QA directories and an isolated demo profile.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const {dev,root}=require('./runtime.cjs');
const {fileHash}=require('../packages/storage/releases.cjs');
const {check}=require('../packages/policy/index.cjs');
const releaseTag=/^\d+\.\d+\.\d+-[a-f0-9]{10}$/;
const hashPattern=/^[a-f0-9]{64}$/;
const schema='Open Ego · internal offline deployment v1';
const sha=doc=>crypto.createHash('sha256').update(JSON.stringify(doc)).digest('hex');
const under=(anchor,name)=>{
 check(!path.isAbsolute(name)&&name!=='.'&&name!=='..','INVALID_NAME');
 const dest=path.resolve(anchor,name);check(path.dirname(dest)===anchor,'BAD_PATH');return dest;
};
function checked(p,kind='dir'){
 const st=fs.lstatSync(p);
 check(!st.isSymbolicLink()&&fs.realpathSync.native(p).toLowerCase()===path.resolve(p).toLowerCase(),'LINK_DENIED');
 check(kind==='dir'?st.isDirectory():st.isFile(),'BAD_PATH');return p;
}
function json(file){
 const st=fs.lstatSync(checked(file,'file'));check(st.size>0&&st.size<1024*1024,'BAD_RECORD');
 return JSON.parse(fs.readFileSync(file,'utf8'));
}
function inspect(program,tag){
 check(releaseTag.test(tag),'BAD_VERSION');
 const manifest=under(checked(program),'release.json'),release=json(manifest);
 const app=under(program,'Open Ego');
 check(release.tag===tag&&release.sourceBuilt===true&&release.projectSigned===false&&release.upstreamBinary===false,'BAD_RELEASE');
 const expected=release.files;check(expected&&Object.hasOwn(expected,'Open Ego.exe')&&Object.hasOwn(expected,'resources/app/manifest.json'),'BAD_MANIFEST');
 const files=Object.keys(expected);
 check(files.length>=10&&files.length<=500&&expected['resources/app/manifest.json'].startsWith(tag.split('-')[1]),'WRONG_BUILD');
 const dirs=new Set();
 for(const name of files){
  check(/^[A-Za-z0-9_ .\/-]+$/.test(name)&&name.split('/').every(x=>x&&x!=='.'&&x!=='..'&&!/[. ]$/.test(x))&&hashPattern.test(expected[name]),'BAD_ENTRY');
  let parent=path.posix.dirname(name);while(parent!=='.'){dirs.add(parent);parent=path.posix.dirname(parent)}
 }
 let bytes=0,count=0;
 function walk(folder,rel=''){
  for(const name of fs.readdirSync(checked(folder))){
   const p=under(folder,name),item=rel+name;
   const st=fs.lstatSync(p);check(!st.isSymbolicLink(),'LINK_DENIED');
   if(st.isDirectory()){check(dirs.has(item),'UNKNOWN_DIRECTORY');walk(p,item+'/');continue}
   check(st.isFile()&&Object.hasOwn(expected,item),'UNKNOWN_FILE');
   bytes+=st.size;count++;check(bytes<=1200*1024*1024,'APP_TOO_LARGE');
   check(fileHash(p)===expected[item],'CHANGED_FILE');
  }
 }
 walk(app);check(count===files.length,'MISSING_FILES');
 return {tag,bytes,count,manifest:fileHash(manifest),build:expected['resources/app/manifest.json']};
}
function origin(tag){
 check(releaseTag.test(tag),'BAD_SOURCE_VERSION');
 const collection=checked(under(checked(dev),'releases'));
 const dir=under(collection,tag);return {dir,record:inspect(dir,tag)};
}
function inventory(where){
 if(!fs.existsSync(where))return null;
 const entries=fs.readdirSync(checked(where)).sort();
 check(entries.includes('selected.json')&&entries.length>=2&&entries.length<=32,'UNMANAGED_LOCATION');
 const selector=json(under(where,'selected.json')),versions={};
 check(selector.schema===schema&&releaseTag.test(selector.active)&&(selector.previous===null||releaseTag.test(selector.previous)),'BAD_SELECTION');
 for(const tag of entries){
  if(tag==='selected.json')continue;
  check(releaseTag.test(tag),'UNMANAGED_ENTRY');const slot=checked(under(where,tag));
  assert.deepEqual(fs.readdirSync(slot).sort(),['Open Ego','release.json']);
  versions[tag]=inspect(slot,tag);
 }
 check(versions[selector.active]?.manifest===selector.activeManifest,'ACTIVE_VERSION_CHANGED');
 if(selector.previous!==null)check(versions[selector.previous]?.manifest===selector.previousManifest,'PREVIOUS_VERSION_CHANGED');
 return {active:selector.active,previous:selector.previous,versions};
}
function homes(base){
 checked(base);
 const live=under(base,'internal-desktop-v1'),shelf=under(base,'retired-desktop-v1');
 const qa=checked(under(checked(dev),'qa'));
 check(base===dev||path.dirname(base)===qa&&/^run-setup-[\w-]+$/.test(path.basename(base)),'BAD_INSTALL_ROOT');
 return {live,shelf,qa,lock:under(base,'install-v1.lock')};
}
function examine(base,action,source){
 const {live,shelf}=homes(base);const current=inventory(live),retired=inventory(shelf);
 check(!current||!retired,'MULTIPLE_INSTALLS');
 let next=null,addedBytes=0,selected=null;
 switch(action){
  case 'show':break;
  case 'install':{
   check(!retired,'RESTORE_RETIRED_FIRST');
   selected=origin(source).record;
   check(!current||current.active!==source,'ALREADY_CURRENT');
   if(current?.versions[source])check(current.versions[source].manifest===selected.manifest,'STAGED_COPY_DIFFERS');
   else{check(!current||Object.keys(current.versions).length<31,'TOO_MANY_RELEASES');addedBytes=selected.bytes}
   const stat=fs.statfsSync(base);
   check(stat.bavail*stat.bsize>=addedBytes+256*1024*1024,'NOT_ENOUGH_SPACE');
   next=source;break;
  }
  case 'rollback':check(current?.previous,'NO_PREVIOUS');next=current.previous;break;
  case 'remove':check(current&&!retired,'NOT_INSTALLED');break;
  case 'restore':check(!current&&retired,'NO_RECOVERY_COPY');next=retired.active;break;
  default:throw Error('BAD_OPERATION');
 }
 const facts={schema,action,current,retired,selected,next,addedBytes};
 return {...facts,approval:sha(facts)};
}
function select(where,active,prior,building){
 const dir=checked(where),file=under(dir,'selected.json');
 const value={schema,active:active.tag,activeManifest:active.manifest,previous:prior?.tag||null,previousManifest:prior?.manifest||null};
 const pending=under(checked(building),'choice-'+crypto.randomUUID()+'.json');
 const fd=fs.openSync(pending,'wx',0o600);
 try{fs.writeFileSync(fd,JSON.stringify(value,null,2));fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 if(fs.existsSync(file))checked(file,'file');
 fs.renameSync(pending,file);
}
function enforce(base,action,tag,approval,interrupt=false){
 check(action!=='show'&&hashPattern.test(approval),'CONFIRM_PLAN');
 const {live,shelf,qa,lock}=homes(base);
 check(!interrupt||base!==dev,'INVALID_TEST');
 const fd=fs.openSync(lock,'wx',0o600),token=crypto.randomUUID();
 try{
  fs.writeFileSync(fd,token);fs.fsyncSync(fd);
  const plan=examine(base,action,tag);check(plan.approval===approval,'PLAN_CHANGED');
  if(action==='remove'||action==='restore'){
   const [from,to]=action==='remove'?[live,shelf]:[shelf,live];
   checked(from);check(!fs.existsSync(to),'TARGET_EXISTS');fs.renameSync(from,to);checked(to);return;
  }
  const work=checked(fs.mkdtempSync(path.join(qa,'run-stage-')));
  if(action==='rollback'){
   const row=plan.current;
   select(live,row.versions[row.previous],row.versions[row.active],work);return;
  }
  const first=!plan.current;
  const installed=first?under(work,'root'):live;
  if(first)fs.mkdirSync(installed);
  if(!plan.current?.versions[tag]){
   const staged=under(work,'checked-slot'),src=under(checked(under(dev,'releases')),tag);
   fs.mkdirSync(staged);
   fs.copyFileSync(checked(under(src,'release.json'),'file'),under(staged,'release.json'),fs.constants.COPYFILE_EXCL);
   const entries=json(under(staged,'release.json'));
   check(fileHash(under(staged,'release.json'))===plan.selected.manifest,'SOURCE_CHANGED');
   const from=checked(under(src,'Open Ego')),to=under(staged,'Open Ego');fs.mkdirSync(to);
   // Enumerate only the validated application manifest; do not enumerate or
   // copy parent folders or user profiles. No source symlink is followed.
   for(const rel of Object.keys(entries.files)){
    const parts=rel.split('/'),file=parts.pop();
    let p=from,q=to;
    for(const part of parts){p=checked(under(p,part));q=under(q,part);if(!fs.existsSync(q))fs.mkdirSync(q);checked(q)}
    fs.copyFileSync(checked(under(p,file),'file'),under(q,file),fs.constants.COPYFILE_EXCL);
   }
   assert.deepEqual(inspect(staged,tag),plan.selected);
   const target=under(checked(installed),tag);check(!fs.existsSync(target),'TARGET_EXISTS');
   fs.renameSync(staged,target);
  }
  if(interrupt)throw Error('QA_BEFORE_SELECTION');
  select(installed,plan.selected,first?null:plan.current.versions[plan.current.active],work);
  if(first){check(!fs.existsSync(live),'TARGET_EXISTS');fs.renameSync(checked(installed),live)}
 }finally{
  fs.closeSync(fd);
  if(fs.existsSync(lock)&&fs.readFileSync(checked(lock,'file'),'utf8')===token)fs.unlinkSync(lock);
 }
}

function currentPackage(){
 const f=under(checked(under(root,'reports')),'package-win.json');
 const item=json(f),build=require('./inputs.cjs').verify().manifest;
 check(releaseTag.test(item.tag)&&item.tag.endsWith(build.slice(0,10))&&item.upstreamBinary===false&&item.projectSigned===false,'REBUILD_FIRST');
 check(item.health?.packaged&&item.health?.renderer&&item.health.viewCount===1,'QA_NOT_PASSED');
 return item;
}
function executable(base,tag){
 check(releaseTag.test(tag),'BAD_VERSION');const live=checked(homes(base).live);
 return checked(under(checked(under(checked(under(live,tag)),'Open Ego')),'Open Ego.exe'),'file');
}
function verifySource(active){
 const pack=currentPackage();check(pack.tag===active.tag,'NOT_CURRENT_BUILD');
 check(active.build===require('./inputs.cjs').verify().manifest,'DIFFERENT_BUILD');
 const folder=checked(under(checked(under(checked(dev),'releases')),active.tag));
 check(pack.archive==='OpenEgo-'+active.tag+'-win-x64.zip','BAD_ARCHIVE_NAME');
 check(fileHash(checked(under(folder,pack.archive),'file'))===pack.archiveSha256,'ARCHIVE_CHANGED');
 check(active.count===pack.files,'INVENTORY_CHANGED');
 const inventory=json(under(checked(under(root,'reports')),'components.json'));
 check(inventory.release===pack.tag&&inventory.build===active.build&&inventory.status==='passed','INVENTORY_STALE');
 check(inventory.package.portableSha256===pack.archiveSha256&&inventory.package.totalBytes===active.bytes,'INVENTORY_CHANGED');
 const manifest=under(folder,'release.json');
 check(fileHash(manifest)===active.manifest,'MANIFEST_CHANGED');
 const expected=Object.fromEntries(Object.entries(inventory.files).map(([name,v])=>[name,v.sha256]));
 assert.deepEqual(json(manifest).files,expected);
 return pack;
}
function demo(base,tag){
 check(base!==dev&&path.basename(base).startsWith('run-setup-'),'QA_ONLY');
 const {qa}=homes(base),profile=checked(fs.mkdtempSync(path.join(qa,'run-setup-check-')));
 const exe=executable(base,tag),env={...process.env,OPEN_EGO_QA_DIR:profile};
 for(const key of ['NODE_OPTIONS','NODE_PATH','CLOAKBROWSER_LICENSE_KEY','ELECTRON_RUN_AS_NODE'])delete env[key];
 const run=spawnSync(exe,['--demo','--qa','--self-test'],{cwd:path.dirname(exe),env,windowsHide:true,timeout:180000,stdio:'ignore'});
 check(run.status===0,'APP_HEALTH_FAILED');
 const health=json(under(profile,'self-test.json'));
 check(health.renderer&&health.packaged&&health.viewCount===1,'APP_HEALTH_INVALID');
 return {packaged:true,renderer:true,views:health.viewCount};
}
function test(){
 const proof=require('./inputs.cjs').verify(),pack=currentPackage(),old=pack.selector.previous,tag=pack.tag;
 check(old&&old!==tag&&releaseTag.test(old),'PREVIOUS_RELEASE_NEEDED');
 const qa=checked(under(checked(dev),'qa')),base=checked(fs.mkdtempSync(path.join(qa,'run-setup-')));
 const {live,shelf}=homes(base),probe=under(base,'user-profile-marker.txt');
 fs.writeFileSync(probe,'synthetic unchanged',{flag:'wx'});
 const report={status:'running',scope:'One Windows user; isolated app-only offline deployment, no registry or production location',
  started:new Date().toISOString(),source:fileHash(__filename),build:proof.manifest,release:tag,old,checks:[]};
 const note=s=>{report.checks.push(s);console.log('PASS',s)};
 const preview=action=>examine(base,action,action==='install'?tag:undefined);
 const execute=plan=>enforce(base,plan.action,plan.selected?.tag,plan.approval);
 const first=examine(base,'install',old);assert.equal(first.current,null);assert.equal(fs.existsSync(live),false);
 assert.throws(()=>enforce(base,'install',old,'0'.repeat(64)),{code:'PLAN_CHANGED'});
 assert.equal(fs.existsSync(live),false);note('preview does not install; wrong approval is denied');
 const lock=homes(base).lock;
 fs.writeFileSync(lock,'simulated competing installation',{flag:'wx'});
 assert.throws(()=>execute(first),{code:'EEXIST'});
 assert.equal(fs.readFileSync(lock,'utf8'),'simulated competing installation');
 fs.renameSync(checked(lock,'file'),under(base,'retained-lock-proof.txt'));
 note('exclusive operation lock refuses overlapping installation');
 execute(first);assert.equal(json(under(live,'selected.json')).active,old);
 note('initial offline copy and selection');
 const candidate=preview('install');verifySource(candidate.selected);
 const bad=under(live,'foreign-note.txt');fs.writeFileSync(bad,'keep this synthetic file',{flag:'wx'});
 assert.throws(()=>preview('remove'),{code:'UNMANAGED_ENTRY'});
 assert.equal(fs.readFileSync(bad,'utf8'),'keep this synthetic file');
 fs.renameSync(checked(bad,'file'),under(base,'preserved-note.txt'));note('unknown item blocks removal before any tree change');
 const help=under(checked(under(checked(under(live,old)),'Open Ego')),'Read-me.txt');
 const protectedCopy=under(base,'saved-test-readme.txt');
 fs.renameSync(checked(help,'file'),protectedCopy);
 fs.writeFileSync(help,'changed synthetic rehearsal content',{flag:'wx'});
 assert.throws(()=>preview('install'),{code:'CHANGED_FILE'});
 fs.renameSync(checked(help,'file'),under(base,'tampered-readme-example.txt'));
 fs.renameSync(checked(protectedCopy,'file'),help);
 assert.equal(preview('install').approval,candidate.approval);
 note('a changed file inside the isolated application halts upgrades');
 const before=under(live,'selected.json'),previous=fileHash(before);
 assert.throws(()=>enforce(base,'install',tag,candidate.approval,true),/QA_BEFORE_SELECTION/);
 assert.equal(fileHash(before),previous);note('interruption after staging leaves old choice intact');
 assert.throws(()=>execute(candidate),{code:'PLAN_CHANGED'});note('stale plan cannot select staged version');
 const resume=preview('install');assert.equal(resume.addedBytes,0);execute(resume);
 assert.equal(json(before).active,tag);report.health=demo(base,tag);note('verified update reuses staged bytes and passes packaged demo');
 const roll=preview('rollback');assert.equal(roll.next,old);execute(roll);assert.equal(json(before).active,old);
 execute(preview('rollback'));assert.equal(json(before).active,tag);note('two-way verified selection without data migration');
 const remove=preview('remove');execute(remove);assert.ok(!fs.existsSync(live)&&fs.existsSync(shelf));
 assert.equal(fs.readFileSync(probe,'utf8'),'synthetic unchanged');note('reversible removal retains the independent profile marker');
 execute(preview('restore'));const final=preview('show');
 assert.equal(final.current.active,tag);assert.equal(final.current.previous,old);
 assert.ok(!fs.existsSync(shelf));assert.equal(final.current.versions[tag].build,proof.manifest);
 assert.equal(final.current.versions[tag].manifest,candidate.selected.manifest);
 assert.equal(fs.readFileSync(under(base,'preserved-note.txt'),'utf8'),'keep this synthetic file');
 note('restore recovers current and previous with matching validated trees');
 report.status='passed';report.versionCount=Object.keys(final.current.versions).length;
 report.files=final.current.versions[tag].count;report.bytes=final.current.versions[tag].bytes;
 report.completed=new Date().toISOString();assert.deepEqual(proof,require('./inputs.cjs').verify());
 const out=under(checked(under(root,'reports')),'offline-setup.json');
 if(fs.existsSync(out))check(fs.lstatSync(checked(out,'file')).nlink===1,'LINK_DENIED');
 fs.writeFileSync(out,JSON.stringify(report,null,2));
 console.log('Local setup rehearsal complete:',report.checks.length,report.release);
}
function cli(argv){
 check(process.platform==='win32'&&process.arch==='x64','WINDOWS_X64_ONLY');
 const [action='show',confirmation]=argv;
 check(argv.length<=2&&(!confirmation||/^--apply=[0-9a-f]{64}$/.test(confirmation)),'INVALID_ARGUMENTS');
 if(action==='--test'){check(argv.length===1,'INVALID_ARGUMENTS');test();return}
 check(['show','install','remove','restore','rollback'].includes(action),'BAD_OPERATION');
 const tag=action==='install'?currentPackage().tag:undefined;
 const initial=examine(dev,action,tag);
 if(action==='install')verifySource(initial.selected);
 const present=row=>row?{active:row.active,previous:row.previous,versions:Object.keys(row.versions)}:null;
 if(action!=='show'&&!confirmation){
  console.log(JSON.stringify({preview:true,action,active:present(initial.current),stored:present(initial.retired),next:initial.next,
   appRoot:homes(dev).live,storedRoot:homes(dev).shelf,requiredAdditionalMiB:Math.ceil(initial.addedBytes/1048576),
   warning:'Internal unsigned build. Close all app windows first. Removal is reversible, not deletion. No changes to user profiles, registry or default browser.',
   afterReview:'node tools/manage-win.cjs '+action+' --apply='+initial.approval},null,2));return;
 }
 if(confirmation){
  check(action!=='show'&&confirmation==='--apply='+initial.approval,'PLAN_CHANGED');
  enforce(dev,action,tag,initial.approval);
 }
 const state=confirmation?examine(dev,'show'):initial;
 console.log(JSON.stringify({active:present(state.current),stored:present(state.retired),
  application:state.current?executable(dev,state.current.active):null,registryModified:false,profilesModified:false},null,2));
}
try{cli(process.argv.slice(2))}catch(e){
 const loc=String(e.stack||'').match(/manage-win\.cjs:\d+:\d+/)?.[0];
 console.error('Open Ego offline setup:',e.code||'FAILED',process.argv.includes('--test')?loc||'':'');
 process.exitCode=1;
}
