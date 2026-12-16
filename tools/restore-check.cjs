'use strict';
// Round-trip only the two archives made by this local checkout. Inputs are
// never fetched. Executable content must already match the local source or
// the verified portable app inventory before any process is started.
const path=require('node:path'),fs=require('node:fs'),{spawnSync}=require('node:child_process');
const {root,dev,env}=require('./runtime.cjs');
const {fileHash,inventory,verifyFolder}=require('../packages/storage/releases.cjs');
const {check}=require('../packages/policy/index.cjs');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const verified=require('./inputs.cjs').verify();
const record=read(path.join(root,'reports/package-win.json'));
const sourceName=process.argv[2];
check(process.platform==='win32'&&process.arch==='x64','WINDOWS_X64_REQUIRED');
check(/^\d+\.\d+\.\d+-[a-f0-9]{10}$/.test(record.tag)&&record.tag.endsWith('-'+verified.manifest.slice(0,10)),'VERSION_MISMATCH');
check(/^Open-Ego-Source-\d+\.\d+\.\d+-[a-f0-9]{10}-[a-f0-9]{10}\.zip$/.test(sourceName)&&sourceName.startsWith('Open-Ego-Source-'+record.tag+'-'),'USE_LOCAL_SOURCE_BASENAME');
check(record.archive==='OpenEgo-'+record.tag+'-win-x64.zip','VERSION_MISMATCH');
const source=path.join(root,sourceName),release=path.join(dev,'releases',record.tag);
const portable=path.join(release,record.archive),expected=read(path.join(release,'release.json'));
const sourceDigest=fileHash(source);
check(fs.readFileSync(source+'.sha256','utf8').trim()===sourceDigest+'  '+sourceName,'SOURCE_DIGEST_MISMATCH');
check(expected.tag===record.tag&&fileHash(portable)===record.archiveSha256,'PORTABLE_DIGEST_MISMATCH');
verifyFolder(path.join(release,'Open Ego'),expected);
const qa=path.join(dev,'qa');fs.mkdirSync(qa,{recursive:true});
for(const location of [source,source+'.sha256',portable,qa])check(!fs.lstatSync(location).isSymbolicLink(),'LINK_DENIED');
const stat=fs.statfsSync(qa);check(stat.bavail*stat.bsize>=2*1024**3,'NOT_ENOUGH_SPACE');
const work=fs.mkdtempSync(path.join(qa,'run-restore-')),profile=fs.mkdtempSync(path.join(qa,'run-recovery-'));
console.log('Recovery work areas:',path.basename(work),path.basename(profile));
const variable=env();for(const k of ['NODE_OPTIONS','NODE_PATH','ELECTRON_RUN_AS_NODE','CLOAKBROWSER_LICENSE_KEY'])delete variable[k];
const run=(cmd,args,cwd,extra={})=>{
 const p=spawnSync(cmd,args,{env:variable,cwd,timeout:230000,windowsHide:true,encoding:'utf8',maxBuffer:16*1024*1024,...extra});
 if(p.status!==0||p.error){console.error(p.error||p.stderr||p.stdout);throw Error('RESTORE_STEP_FAILED: '+path.basename(cmd)+' '+p.status)}return p.stdout||'';
};
function extract(zip,to,isPortable){
 const lines=mode=>run('tar.exe',[mode,zip],work).trim().split(/\r?\n/);
 const entries=lines('-tf'),attrs=lines('-tvf'),names=new Set();
 check(entries.length===attrs.length&&entries.length<1500,'INVALID_ZIP');
 for(const [i,n] of entries.entries()){
  check(!names.has(n.toLowerCase()),'DUPLICATE_ZIP_ENTRY');names.add(n.toLowerCase());
  const dir=n.endsWith('/'),clean=dir?n.slice(0,-1):n;
  check(attrs[i].startsWith(dir?'d':'-')&&/^[ a-zA-Z0-9_.\/-]+$/.test(clean)&&!clean.split('/').some(x=>!x||x==='.'||x==='..'||/[. ]$/.test(x)),'UNSAFE_ZIP_ENTRY');
  if(isPortable){check(n.startsWith('Open Ego/')&&(dir||Object.hasOwn(expected.files,n.slice(9))),'UNKNOWN_PORTABLE_ENTRY')}
  else {
   check(!dir&&/^(?:(?:apps|packages|engines|examples|fixtures|tools|tests|skills|reports|docs)\/|(?:README(?:\.plan)?\.md|\.gitignore|package(?:-lock)?\.json|OpenEgo(?:-Demo)?\.cmd|open-ego\.cmd)$)/.test(n),'UNKNOWN_SOURCE_ENTRY');
   check(!/\/(?:node_modules|dist|\.git)\//i.test(n),'UNSAFE_ZIP_ENTRY');
  }
 }
 fs.mkdirSync(to);run('tar.exe',['-xf',zip,'-C',to],work);
 if(isPortable){verifyFolder(path.join(to,'Open Ego'),expected);return Object.keys(expected.files).length}
 const tree=inventory(to);check(Object.keys(tree).length===entries.length,'EXTRACTED_FILE_COUNT_CHANGED');
 for(const [file,digest] of Object.entries(tree)){
  if(/^(?:reports|docs)\//.test(file))continue;
  const original=path.join(root,file);check(fs.existsSync(original)&&fileHash(original)===digest,'RESTORED_EXECUTABLE_CHANGED',file);
 }
 return entries.length;
}
const out={started:new Date().toISOString(),release:record.tag,build:verified.manifest,inputs:verified.inputs,source:sourceName,sha256:sourceDigest,
 portable:record.archive,portableSha256:record.archiveSha256,scope:'Current workstation, locked local dependencies; no upstream checkout or online install.'};
const from=path.join(work,'源码恢复 样例'),dest=path.join(work,'便携恢复 样例');out.nonAsciiAndSpaces=true;
out.sourceCount=extract(source,from,false);out.portableCount=extract(portable,dest,true);
check(!fs.existsSync(path.join(from,'dist'))&&!fs.existsSync(path.join(from,'node_modules'))&&!fs.existsSync(path.join(from,'CloakBrowser')),'UNEXPECTED_BUILD_CACHE');
run(process.execPath,['tools/build.cjs','--types'],from);
const manifest=path.join(from,'dist/manifest.json');
out.rebuilt=fileHash(manifest);
const local=read(path.join(root,'dist/manifest.json')),unpacked=read(manifest);
out.assets=Object.keys(local.files).map(name=>({name,same:unpacked.files[name]===local.files[name]&&fileHash(path.join(from,'dist',name))===local.files[name]}));
out.match=out.rebuilt===out.build&&out.assets.every(v=>v.same);
check(out.match,'REBUILD_DIFFERS',JSON.stringify(out.assets));
run(process.execPath,['tools/verify-evidence.cjs',...(process.argv.includes('--release')?['--release']:[])],from);
out.evidenceVerified=true;
const workbook=path.join(from,'reports','Open-Ego-Review-'+record.tag+'.xlsx');
if(process.argv.includes('--with-workbook')||fs.existsSync(workbook)){
 const stats=JSON.parse(run('python',['-I','-B','-X','utf8','tools/audit-workbook.py','--verify'],from));
 check(stats.workbook===path.basename(workbook)&&stats.sha256===fileHash(workbook)&&stats.sheets===11&&stats.checks===41&&stats.supplemental===34,'WORKBOOK_VERIFICATION_FAILED');
 out.workbook=stats;
 run(process.execPath,['tools/mozilla-interop.cjs','--verify'],from);
 out.publicBookmarksVerified=true;
 run(process.execPath,['tools/review-pair.cjs','--verify'],from);
 out.pairedReviewVerified=true;
 run(process.execPath,['tools/paired-load.cjs','--verify'],from);
 out.pairedLoadVerified=true;
 run(process.execPath,['tools/host-codex.cjs','--verify'],from);
 out.codexReceiptVerified=true;
}
run(process.execPath,['tools/unit.cjs'],from);const u=read(path.join(from,'reports/unit.json'));out.unit=[u.passed,u.total];
check(u.passed>0&&u.passed===u.total,'RESTORED_UNIT_FAILED');
run(process.execPath,['tests/runtime.cjs','tests/report-worker.cjs'],from);
const r=read(path.join(from,'reports/review-integrity.json'));out.review={rows:r.rows,images:r.images,localLinks:r.localLinks,linkCount:r.linkCount};
const app=path.join(dest,'Open Ego');
check(fileHash(path.join(app,'resources/app/manifest.json'))===verified.manifest,'PACKAGED_MANIFEST_DIFFERS');
run(path.join(app,'Open Ego.exe'),['--demo','--qa','--self-test','--software-rendering'],app,{env:{...variable,OPEN_EGO_QA_DIR:profile}});
out.health=read(path.join(profile,'self-test.json'));
check(out.health.software&&out.health.renderer&&out.health.packaged&&out.health.viewCount===1&&out.health.version===record.version,'RESTORED_APP_FAILED');
out.completed=new Date().toISOString();out.status='passed';
if(process.argv.includes('--record'))fs.writeFileSync(path.join(root,'reports/recovery.json'),JSON.stringify(out,null,2));
console.log(JSON.stringify(out,null,2));