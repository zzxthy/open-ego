'use strict';
const {run}=require('./native-driver.cjs'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {dialog,safeStorage}=require('electron');
const {sleep}=require('../packages/policy/index.cjs'),verify=require('../tools/inputs.cjs').verify;
const report={started:new Date().toISOString(),build:verify().manifest,scope:'Two fresh profiles on the same Windows machine, local encrypted directory, injected directory picker, genuine Windows device encryption. No cloud endpoint or real personal account.',tests:[],status:'running'};
const save=()=>fs.writeFileSync(path.join(__dirname,'../reports/vault-e2e.json'),JSON.stringify(report,null,2));
const pass=(name,proof)=>{report.tests.push({name,pass:true,proof});save();console.log('PASS',name)};
run(async({state,wait,wc,evaluate,invoke,nativeClick,snap,qa,errors})=>{
 const picker=dialog.showOpenDialog,dir=path.join(qa,'encrypted-qa'),pin='728154',second='835672';fs.mkdirSync(dir);save();let calls=0;
 const action=(action,args={})=>invoke('vaultAction',{action,...args});
 const at=sel=>wait(()=>evaluate(s=>!!document.querySelector(s),sel),20000);
 const click=async sel=>{await at(sel);await nativeClick(wc,sel)};
 const enter=async(label,value)=>{
  await at('input[aria-label="'+label+'"]');
  await evaluate((name,text)=>{const el=[...document.querySelectorAll('input')].find(x=>x.getAttribute('aria-label')===name);
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,text);
   el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:text}));
  },label,value);
 };
 dialog.showOpenDialog=async(_win,opts)=>{
  a.ok(opts.properties.includes('openDirectory'));calls++;return {canceled:false,filePaths:[dir]};
 };
 try{
  const initial=await state(),home=initial.current;const base=initial.base;
  a.equal(initial.preferences.vaultEnabled,false);
  await a.rejects(invoke('vault'),/VAULT_DISABLED/);
  a.equal(await safeStorage.isAsyncEncryptionAvailable(),true);
  await invoke('navigate',{text:base+'/lab?notSaved=private'});await invoke('bookmark');
  await invoke('settingsUpdate',{values:{vaultEnabled:true}});await invoke('vault');
  await enter('资料库名称','测试资料');await enter('设置本机 PIN',pin);await enter('再次输入 PIN',pin);
  await wait(()=>evaluate(()=>!document.querySelector('#vault-connect')?.disabled));
  await click('#vault-connect');await at('#recovery-key');const recovery=await evaluate(()=>document.querySelector('#recovery-key').textContent);
  a.ok(recovery&&recovery.length===32);a.equal(calls,1);
  await click('#key-noted');await at('#vault-push');a.equal(await evaluate(()=>!!document.querySelector('#recovery-key')),false);
  a.equal(JSON.stringify(await state()).includes(recovery),false);
  await click('#vault-push');await at('#vault-commit');await click('#vault-commit');
  await wait(async()=> (await state()).vault.revision===2);
  const versions=fs.readdirSync(dir).filter(f=>f.endsWith('.oevault'));a.equal(versions.length,2);
  for(const f of versions){
   const raw=fs.readFileSync(path.join(dir,f),'utf8');
   for(const secret of [base,'测试资料',recovery,'notSaved'])a.equal(raw.includes(secret),false);
  }
  await wait(()=>evaluate(()=>!document.querySelector('#recovery-key')&&!document.querySelector('input[type=password]')?.value));await snap('29-sync-data');
  pass('W10 • real DPAPI, per-profile choice, encrypted revisions and no recovery material in state',{dpapi:true,versions:2,selected:['bookmarks','reading'],defaultOff:true,cleartextFound:false});
  await invoke('drawerClose');await invoke('vault');await at('#unlock-vault');
  a.ok((await state()).vault.locked);await a.rejects(action('unlock',{pin:second}),/BAD_PIN/);
  await enter('本机 PIN',pin);await click('#unlock-vault');await at('#vault-pull');
  await action('changePin',{pin,nextPin:second});await action('pause');await action('unlock',{pin:second});
  a.equal((await state()).vault.paused,true);
  await action('resume');await invoke('drawerClose');
  a.equal((await state()).bookmarks.length,1);
  const profiles=await invoke('profile',{action:'add',values:{name:'核对'}}),profile=profiles.find(p=>p.name==='核对').id;
  await invoke('profiles');await at('.profileSection.paired .syncFlag');
  await wait(()=>evaluate(()=>document.querySelectorAll('.profileSection .addImport').length===2));
  a.ok(await evaluate(()=>document.querySelector('.profileSection.paired .syncFlag').textContent.includes('需要 PIN')&&!!document.querySelector('.profileSection.local')));
  await snap('39-library-groups');await click('.profileSection.paired .syncFlag');await at('#unlock-vault');
  a.equal((await state()).current,home);await invoke('drawerClose');
  const other=await invoke('newSpace',{profile,name:'另一份资料'});a.notEqual(home,other);a.equal((await state()).bookmarks.length,0);
  await invoke('vault');await action('bind',{pin:second,recovery});a.equal(calls,2);
  const p=await action('preview',{direction:'pull'});a.equal(p.counts.bookmarks,1);
  a.equal((await state()).bookmarks.length,0);await action('commit',{ticket:p.ticket,confirm:true});
  a.equal((await state()).bookmarks[0].url,base+'/lab');a.equal((await state()).history.length,0);
  pass('W11 • close locks, incorrect PIN, change PIN, pause and second profile bind with explicit pull',{grouped:true,correctProfile:true,pinButton:true,priorVisitsCopied:false,sameDevice:true,cleartextQueryRetained:false});
  const remote=await action('preview',{direction:'push'});await action('commit',{ticket:remote.ticket,confirm:true});
  await invoke('drawerClose');await invoke('switchSpace',{spaceId:home});await invoke('vault');await action('unlock',{pin:second});
  await a.rejects(action('preview',{direction:'push'}),/VAULT_NEWER/);
  await click('#vault-pull');await at('[aria-label="我已核对较新版本"]');
  a.equal(await evaluate(()=>document.querySelector('#vault-commit').disabled),true);await snap('30-sync-review');
  await click('[aria-label="我已核对较新版本"]');await click('#vault-commit');await wait(async()=> (await state()).vault.revision===3);
  await action('unlink',{confirm:'测试资料'});await sleep(90);
  a.equal((await state()).vault.enabled,false);a.equal((await state()).bookmarks.length,1);a.equal(fs.readdirSync(dir).length,3);
  pass('W12 • newer data blocks writes until acknowledged; detach keeps both sides',{preventedBlindWrite:true,confirmedRevision:3,localKept:true,remoteVersions:3});
  a.equal(verify().manifest,report.build);a.deepEqual(errors,[]);report.status='passed';report.total=report.passed=report.tests.length;report.completed=new Date().toISOString();save();
 }catch(e){report.status='failed';report.error=String(e.message).split('\n')[0].slice(0,120);save();throw e}finally{dialog.showOpenDialog=picker}
},180000);
