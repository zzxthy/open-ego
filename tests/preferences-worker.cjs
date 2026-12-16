'use strict';
// The normal --demo entry explicitly skips onboarding. Mount the same desktop
// Shell with fresh QA data, its compiled UI and only a loopback test site.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {app,ipcMain,clipboard,nativeTheme}=require('electron');
const {Broker}=require('../packages/broker/index.cjs'),{Store}=require('../packages/storage/index.cjs');
const {DesktopEngine}=require('../engines/desktop/index.cjs'),{Shell}=require('../engines/desktop/shell.cjs');
const {dispatch,resolveInput}=require('../engines/desktop/commands.cjs');
const {fixture}=require('../fixtures/site.cjs'),{sleep}=require('../packages/policy/index.cjs');
const {root,dev}=require('../tools/runtime.cjs'),proof=require('../tools/inputs.cjs').verify();
const folder=process.env.OPEN_EGO_QA_DIR;
if(!folder||path.dirname(folder)!==path.join(dev,'qa')||!/^run-[\w-]+$/.test(path.basename(folder)))throw Error('Use tests/runtime.cjs');
app.setPath('userData',folder);
const record={started:new Date().toISOString(),build:proof.manifest,scope:'Fresh isolated shell, compiled renderer, loopback fixture; simulated clipboard sink and local permission records.',tests:[]};
const out=path.join(root,'reports/preferences.json');
const save=()=>fs.writeFileSync(out,JSON.stringify(record,null,2));
const pass=(name,evidence)=>{record.tests.push({name,evidence,pass:true});save();console.log('PASS',name)};
async function until(fn,ms=6500){
 const stop=Date.now()+ms;do{if(await fn())return;await sleep(45)}while(Date.now()<stop);throw Error('Missing condition: '+fn.toString().slice(0,130));
}
async function run(){
 const site=await fixture(),store=new Store(folder);
 const host={app,folder,store,site,qa:true,guest:false,software:false,files:path.join(root,'dist'),windows:new Set(),senders:new Map(),closed:false,
  importPreviews:new Map(),chats:new Map(),restores:[],willQuit:false,updateTray:()=>{}};
 host.notify=()=>{if(!host.pending&&!host.closed)host.pending=setTimeout(()=>{host.pending=null;for(const w of host.windows)w.sync()},20)};
 host.engine=new DesktopEngine({folder,allowedDemo:site.origins,guestScript:path.join(host.files,'guest.cjs'),notify:host.notify});
 const broker=host.broker=new Broker(store,host.engine);broker.on('change',host.notify);
 const permit=new Set(['initial','welcome','overlay','settingsUpdate','settings','drawerClose','bookmarks','navigate','bookmark','copy','permissions','revokePermission']);
 ipcMain.handle('oe:call',async(e,op,args={})=>{
  const sender=host.senders.get(e.sender.id);
  if(!sender||!permit.has(op)||e.senderFrame!==e.sender.mainFrame||e.senderFrame.url!==sender.url||sender.role!=='shell'&&op!=='initial')return {ok:false,code:'NOT_IN_TEST'};
  try{const value=await dispatch(host,sender.window,op,args,sender.role);host.notify();return {ok:true,value}}
  catch(err){return {ok:false,code:err.code||'FAILED'}}
 });
 const w=new Shell(host,{});host.windows.add(w);await w.start({});
 const wc=w.win.webContents,js=source=>wc.executeJavaScript(source,true);
 const click=selector=>js("(()=>{const e=document.querySelector("+JSON.stringify(selector)+");if(!e)throw Error('Missing TEST control');e.click();return true})()");
 const invoke=(op,args={})=>js('window.openEgo.invoke('+JSON.stringify(op)+','+JSON.stringify(args)+')');
 const checked=()=>js("document.querySelector('[aria-label=\"保留浏览历史\"]')?.getAttribute('aria-checked')");
 await until(()=>js("!!document.querySelector('.welcome')"));await sleep(300);
 a.equal(store.prefs.firstRun,true);a.equal(store.prefs.diagnostics,false);
 a.equal(await js("document.querySelector('.welcome').dataset.step"),'0');
 const page=async n=>{await until(()=>js("document.querySelector('.welcome')?.dataset.step==='"+n+"'"));await sleep(320)};
 const capture=async name=>{await wc.capturePage();await sleep(180);const x=await wc.capturePage();a.ok(!x.isEmpty());fs.writeFileSync(path.join(root,'reports',name+'.png'),x.toPNG())};
 await capture('first-intro');await click('.welcome button.primary');await page(1);
 a.equal(await js("document.querySelector('#welcome-title').innerText"),'隐私');a.equal(await checked(),'true');
 await click('.privacyDetails summary');a.equal(await js("document.querySelector('.privacyDetails').open"),true);await click('.privacyDetails summary');
 await click('[aria-label="保留浏览历史"]');await until(async()=>await checked()==='false');
 // The first compositor frame may still predate the settings change on
 // a non-activated window. Wait for the real transition and verify stability.
 await until(()=>js("['.onboarding','.welcome'].every(s=>{const e=document.querySelector(s);return getComputedStyle(e).opacity==='1'&&e.getAnimations().every(a=>a.playState==='finished')})"),10000);
 await js("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
 await wc.capturePage();await sleep(350);
 const image=await wc.capturePage();a.ok(!image.isEmpty());a.equal(await checked(),'false');fs.writeFileSync(path.join(root,'reports/first-run.png'),image.toPNG());
 await click('.welcome button.primary');await page(2);a.equal(store.prefs.firstRun,true);
 await capture('first-import');a.ok(await js("document.querySelector('#welcome-import')!=null"));
 await click('#welcome-back');await page(1);a.equal(await checked(),'false');a.equal(store.prefs.firstRun,true);
 await click('.welcome button.primary');await page(2);await click('.welcome button.primary');await until(()=>js("!document.querySelector('.welcome')"));
 a.equal(store.prefs.history,false);a.equal(store.prefs.diagnostics,false);a.equal(store.prefs.firstRun,false);
 await invoke('navigate',{text:site.base+'/lab?sample=withheld#local'});a.equal(store.list('history','default').length,0);
 await invoke('bookmarks');await until(()=>w.drawer==='bookmarks');await invoke('drawerClose');
 pass('Onboarding / opt out and defer import',{historyDisabled:true,diagnosticsDisabled:true,noRecordedVisits:true,laterImportAvailable:true,settledFrame:true,privacyStep:true,backRetained:true,steps:3});
 const targets={bing:'https://www.bing.com',google:'https://www.google.com',duckduckgo:'https://duckduckgo.com',baidu:'https://www.baidu.com'};
 for(const [key,expected] of Object.entries(targets)){
  const url=new URL(resolveInput('测试 资料 & Q',{search:key}));a.equal(url.origin,expected);a.equal(url.searchParams.get(key==='baidu'?'wd':'q'),'测试 资料 & Q');
 }
 a.equal(resolveInput('localhost:9100/example',{}),'http://localhost:9100/example');
 a.equal(resolveInput('127.0.0.1:9100/example',{}),'http://127.0.0.1:9100/example');
 a.equal(resolveInput('[::1]:9100/example',{}),'http://[::1]:9100/example');
 a.equal(resolveInput('docs.example:8443/items',{}),'https://docs.example:8443/items');
 a.equal(resolveInput('localhost.example:8443',{}),'https://localhost.example:8443/');
 a.throws(()=>resolveInput('docs.example:99999',{}),{code:'INVALID_URL'});
 a.throws(()=>resolveInput('file:///invalid',{}),{code:'UNSAFE_URL'});
 pass('Search / address parser only',{templates:Object.keys(targets),unicode:true,hostPortVariants:5,badPortRejected:true,searchRequests:0,unsafeSchemeDenied:true});
 await invoke('bookmark');await until(()=>w.state().bookmarks.length===1);a.equal(w.state().bookmarks[0].url,site.base+'/lab');
 const copied=[];const old=clipboard.writeText;
 try{
  clipboard.writeText=value=>copied.push(value);host.interceptClipboard=true;
  a.notEqual(clipboard.writeText,old);
  await invoke('copy');a.deepEqual(copied,[site.base+'/lab']);
 }finally{host.interceptClipboard=false;clipboard.writeText=old}
 const typeQuery=()=>js("(()=>{const e=document.querySelector('#address');e.focus();e.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'/lab');e.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'/lab'}));return true})()");
 await typeQuery();await until(()=>js("document.querySelectorAll('.suggest button').length===1"));
 a.equal(await js("document.querySelector('.suggest small').textContent"),site.base+'/lab');
 await invoke('settingsUpdate',{values:{suggestions:false}});await until(()=>js("!document.querySelector('.suggest')"));
 await typeQuery();await sleep(160);a.equal(await js("!!document.querySelector('.suggest')"),false);
 await js("document.querySelector('#address').blur();true");
 pass('Address bar / local matching, opt-out and redacted copy',{simulatedFocusOnNonActivatingWindow:true,localMatches:1,disabledMatches:0,copyCalls:copied.length,queryRemoved:true,systemClipboardReadOrWrite:false});
 const template=[{origin:site.base,permission:'notifications',enabled:true},{origin:site.other,permission:'notifications',enabled:true}];
 store.set('permissions:default',template);await invoke('permissions');await until(()=>js("[...document.querySelectorAll('.dialog button')].filter(x=>x.textContent.trim()==='撤销').length===2"));
 const current=broker.getSpace(w.current);a.equal(host.engine.permissionAllowed(current,'notifications',site.base),true);
 await js("[...document.querySelectorAll('.dialog button')].filter(x=>x.textContent.trim()==='撤销')[0].click();true");await until(()=>w.state().permissions.length===1);a.equal(host.engine.permissionAllowed(current,'notifications',site.base),false);
 a.equal(host.engine.permissionAllowed(current,'notifications',site.other),true);
 await invoke('drawerClose');pass('Permissions / remove an individual record',{revoked:1,unrelatedRetained:1,systemPrompts:0});
 host.closed=true;host.willQuit=true;clearTimeout(host.pending);clearTimeout(w.noteTimer);w.win.close();
 const original=broker.getPage(current);await host.engine.close(current,original);broker.shutdown();store.close();site.close();
 const reopened=new Store(folder);a.equal(reopened.prefs.firstRun,false);a.equal(reopened.prefs.history,false);a.equal(reopened.prefs.suggestions,false);
 a.equal(reopened.list('history','default').length,0);a.equal(reopened.get('permissions:default',[]).length,1);
 reopened.close();pass('Persistence / chosen privacy controls',{firstRunAgain:false,historyAfterReopen:0,suggestionsAfterReopen:false});
 a.equal(proof.manifest,require('../tools/inputs.cjs').verify().manifest);
 record.status='passed';record.completed=new Date().toISOString();record.total=record.tests.length;save();app.exit(0);
}
app.whenReady().then(run).catch(e=>{record.status='failed';record.failure=e.code||'UNHANDLED';save();console.error(e);app.exit(1)});
setTimeout(()=>{record.status='timeout';save();app.exit(1)},190000).unref();
