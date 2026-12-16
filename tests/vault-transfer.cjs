'use strict';
// Two independent local profiles on one Windows user. Four clean processes,
// local encrypted file transfer only. Neither the QA secret nor the synthetic
// PIN is ever written to the report, a command argument or the environment.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {dev,root,dependency,env}=require('../tools/runtime.cjs');
const {verify}=require('../tools/inputs.cjs');
const {fileHash}=require('../packages/storage/releases.cjs');
const directory=require('../packages/storage/vault-file.cjs');
const names=['author','recipient','author-restart','recipient-restart'];
const P='default',title='隔离资料库',site='https://transfer.example/';
function checked(p){
 a.equal(fs.realpathSync.native(p).toLowerCase(),path.resolve(p).toLowerCase());
 const st=fs.lstatSync(p);a.ok(!st.isSymbolicLink()&&st.isDirectory());return p;
}
function lab(input){
 a.match(path.basename(input),/^run-\w+$/);a.equal(path.dirname(input),path.join(dev,'qa'));return checked(input);
}
function point(workspace,n){
 const base=checked(path.join(lab(workspace),n%2?'B':'A'));
 return {home:checked(path.join(base,'app')),store:checked(path.join(base,'db')),dir:checked(path.join(base,'vault'))};
}
function transfer(workspace,index,revision){
 const from=point(workspace,index).dir,to=point(workspace,index+1).dir;
 const n=directory.tip(to);a.equal(directory.tip(from),revision);a.ok(n<revision);
 for(let j=1;j<=revision;j++){
  const name='OpenEgo-'+String(j).padStart(8,'0')+'.oevault';
  const src=path.join(from,name),dst=path.join(to,name);
  a.ok(fs.lstatSync(src).isFile()&&!fs.lstatSync(src).isSymbolicLink());
  if(j>n)fs.copyFileSync(src,dst,fs.constants.COPYFILE_EXCL);
  a.ok(fs.lstatSync(dst).isFile()&&!fs.lstatSync(dst).isSymbolicLink());a.equal(fileHash(src),fileHash(dst));
 }
 a.equal(directory.tip(to),revision);return revision-n;
}
async function runChild(workspace,stage,recovery){
 const {Store}=require('../packages/storage/index.cjs'),{Vault}=require('../packages/storage/vault.cjs');
 const {device}=require('../engines/desktop/account.cjs');
 const {store,dir}=point(workspace,stage),record=new Store(store),vault=new Vault(record,device);
 const codeA='583014',codeB='641097',pin=stage%2?codeB:codeA;
 const op=(action,x)=>vault.action(P,action,x);
 const preview=direction=>op('preview',{direction});
 const commit=async(direction,acknowledge=false)=>{
  const before=await preview(direction);
  return op('commit',{ticket:before.ticket,confirm:true,acknowledge});
 };
 const urls=()=>record.list('bookmark',P).map(r=>r.url).sort();
 const facts={stage:names[stage]};
 try{
  if(stage===0){
   a.equal(directory.tip(dir),0);a.equal(vault.state(P).enabled,false);
   ({recovery}=await op('create',{dir,pin,label:title}));a.ok(/^[\w-]{32}$/.test(recovery));
   record.remember('bookmark',P,site+'alpha?private=synthetic','合成书签甲');
   record.remember('reading',P,site+'reading','合成阅读清单');
   record.remember('history',P,site+'visit','合成历史');record.set('permissions:default',[{secret:'local-only-sample'}]);
   record.updatePrefs({theme:'dark'});
   a.equal((await commit('push')).revision,2);a.equal(directory.tip(dir),2);
   a.ok(!JSON.stringify(vault.binding(P)).includes(recovery));
   for(const file of fs.readdirSync(dir)){
    const bytes=fs.readFileSync(path.join(dir,file),'utf8');
    for(const text of [site,title,'合成书签甲','local-only-sample',recovery])a.ok(!bytes.includes(text));
   }
   Object.assign(facts,{revision:2,plaintextMarkers:0});
  }else if(stage===1){
   a.equal(directory.tip(dir),2);a.equal(vault.state(P).enabled,false);a.deepEqual(urls(),[]);
   a.ok(/^[\w-]{32}$/.test(recovery));
   const altered=(recovery[0]==='a'?'b':'a')+recovery.slice(1);
   await a.rejects(op('bind',{dir,pin,recovery:altered}),{code:'VAULT_RECOVERY'});
   a.equal(vault.state(P).enabled,false);a.deepEqual(urls(),[]);
   await op('bind',{dir,pin,recovery});a.deepEqual(urls(),[]);a.equal((await commit('pull')).revision,2);
   a.deepEqual(urls(),[site+'alpha']);a.equal(record.list('reading',P).length,1);
   a.equal(record.list('history',P).length,0);a.deepEqual(record.get('permissions:default',[]),[]);a.equal(record.prefs.theme,'system');
   record.remember('bookmark',P,site+'beta','合成书签乙');
   a.equal((await commit('push')).revision,3);
   Object.assign(facts,{revision:3,wrongRecoveryRejected:true,implicitWrites:0,bookmarks:2,reading:1,history:0,permissions:0,theme:'system'});
  }else{
   a.ok(vault.state(P).enabled&&vault.state(P).locked);
   a.equal(directory.tip(dir),stage+1);
   await a.rejects(preview('pull'),{code:'VAULT_LOCKED'});
   await a.rejects(op('unlock',{pin:stage%2?codeA:codeB}),{code:'BAD_PIN'});
   await op('unlock',{pin});a.equal(vault.state(P).locked,false);
   await a.rejects(preview('push'),{code:'VAULT_NEWER'});
   const before=urls();await a.rejects(commit('pull'),{code:'VAULT_NEWER'});a.deepEqual(urls(),before);
   const applied=await commit('pull',true);a.equal(applied.revision,stage+1);
   Object.assign(facts,{lockedAfterRestart:true,otherPinRejected:true,stalePushRejected:true,explicitApprovalRequired:true});
   if(stage===2){
    a.deepEqual(before,[site+'alpha']);a.deepEqual(urls(),[site+'alpha',site+'beta']);
    record.remember('bookmark',P,site+'gamma','合成书签丙');
    a.equal((await commit('push')).revision,4);Object.assign(facts,{revision:4,bookmarks:3});
   }else{
    a.deepEqual(before,[site+'alpha',site+'beta']);a.deepEqual(urls(),[site+'alpha',site+'beta',site+'gamma']);
    const duplicate=await preview('pull');a.equal(duplicate.counts.bookmarks,0);
    await op('unlink',{confirm:title});a.equal(vault.state(P).enabled,false);
    a.equal(urls().length,3);a.equal(directory.tip(dir),4);
    Object.assign(facts,{revision:4,bookmarks:3,repeatedAdds:0,unlinkPreservedLocalAndEncryptedData:true});
   }
  }
  return {event:'result',facts,recovery:stage===0?recovery:undefined};
 }finally{vault.lockAll();record.close()}
}
function child(){
 const {app}=require('electron');const folder=lab(process.env.OPEN_EGO_QA_DIR);
 const stage=Number(process.argv.find(s=>s.startsWith('--role='))?.slice(7));
 a.ok(Number.isInteger(stage)&&stage>=0&&stage<4);
 app.setPath('userData',point(folder,stage).home);
 if(typeof process.send!=='function')return app.exit(28);
 const respond=(msg,status)=>process.send(msg,()=>app.exit(status));
 const failed=e=>respond({event:'error',code:String(e?.code||'FAILED').replace(/[^A-Z_]/g,'').slice(0,36),
  line:String(e?.stack||'').match(/vault-transfer\.cjs:(\d+)/)?.[1]||'?'},1);
 app.whenReady().then(()=>{
  process.once('message',message=>{
   runChild(folder,stage,message.recovery).then(result=>respond(result,0),failed);
  });
  process.send({event:'ready'});
 },failed);
 setTimeout(()=>app.exit(29),110000).unref();
}
function processStage(workspace,stage,recovery){
 const vars={...env(),OPEN_EGO_QA_DIR:workspace};
 delete vars.ELECTRON_RUN_AS_NODE;delete vars.NODE_OPTIONS;delete vars.CLOAKBROWSER_LICENSE_KEY;
 return new Promise((resolve,reject)=>{
  let data=null,ready=false;
  const cp=spawn(dependency('electron'),[__filename,'--role='+stage],{cwd:root,env:vars,stdio:['ignore','ignore','ignore','ipc'],windowsHide:true,timeout:125000});
  cp.on('error',reject);
  cp.on('message',msg=>{
   if(msg.event==='ready'&&!ready){ready=true;cp.send({recovery:stage===1?recovery:undefined});return}
   if(msg.event==='result'||msg.event==='error')data=msg;
  });
  cp.on('close',code=>{
   if(code===0&&data?.event==='result'&&data.facts.stage===names[stage])resolve(data);
   else reject(Error(names[stage]+' child: '+code+' '+(data?.code||'no result')+' line '+(data?.line||'?')));
  });
 });
}
async function run(){
 const folder=lab(require('./ui-driver.cjs').scratch());
 const proof=verify(),out={build:proof.manifest,source:fileHash(__filename),status:'running',scope:'One Windows account, two app profiles; manual file copies only',stages:[],transferred:[]};
 for(const side of ['A','B']){
  const p=path.join(folder,side);fs.mkdirSync(p);
  for(const child of ['vault','db','app'])fs.mkdirSync(path.join(p,child));
 }
 let recovery;
 for(let i=0;i<4;i++){
  const result=await processStage(folder,i,recovery);recovery=i===0?result.recovery:undefined;
  out.stages.push(result.facts);
  if(i<3)out.transferred.push(transfer(folder,i,i+2));
  console.log('PASS',names[i],'revision',result.facts.revision);
 }
 a.deepEqual(out.transferred,[2,1,1]);a.deepEqual(verify(),proof);
 out.status='passed';out.completed=new Date().toISOString();
 const reports=checked(path.join(root,'reports'));
 const file=path.join(reports,'vault-transfer.json');
 a.ok(!fs.existsSync(file)||!fs.lstatSync(file).isSymbolicLink());
 fs.writeFileSync(file,JSON.stringify(out,null,2));
}
module.exports={run};
if(process.versions.electron)child();else if(require.main===module)run().catch(e=>{console.error(e.message);process.exitCode=1});
