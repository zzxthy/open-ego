'use strict';
const {app,Menu,ipcMain,Tray,nativeImage,nativeTheme,dialog,BrowserWindow,powerMonitor}=require('electron');
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {Store}=require('../../packages/storage/index.cjs'),{Broker,terminal}=require('../../packages/broker/index.cjs');
const {DesktopEngine}=require('../../engines/desktop/index.cjs'),{probeCloak}=require('../../engines/cloak/eligibility.cjs');
const {LocalPipe}=require('../../packages/broker/pipe.cjs'),{safeError,check,origin,id}=require('../../packages/policy/index.cjs');
const {fixture}=require('../../fixtures/site.cjs');
const {Shell}=require('./shell.cjs'),{dispatch}=require('./commands.cjs');
const {Recorder}=require('./recorder.cjs');
const args=new Set(process.argv.slice(1));
const demo=args.has('--demo'),guest=args.has('--guest'),qa=demo&&args.has('--qa')&&!!process.env.OPEN_EGO_QA_DIR;
const home=process.env.LOCALAPPDATA||app.getPath('appData');
const sandbox=qa?path.resolve(process.env.OPEN_EGO_QA_DIR):null;
if(qa&&(!/^run-[a-z0-9_-]+$/i.test(path.basename(sandbox))||path.dirname(sandbox)!==path.join(home,'OpenEgoDev','qa')))throw Error('Invalid test directory');
const folder=sandbox||path.join(home,demo?'OpenEgoDemo':guest?'OpenEgoGuest':'OpenEgo');
fs.mkdirSync(folder,{recursive:true});app.setPath('userData',folder);app.setName('Open Ego');
if(args.has('--cloak')){
 const info=probeCloak();console.error('CloakBrowser unavailable:',info.reasons.join(', '));app.exit(3);
}else if(!qa&&!app.requestSingleInstanceLock()){app.quit()}else{
 const store=new Store(guest?':memory:':folder);
 if(store.prefs.graphics==='software'||args.has('--software-rendering'))app.disableHardwareAcceleration();
 const host={app,folder,store,guest,qa,demo,software:store.prefs.graphics==='software'||args.has('--software-rendering'),files:__dirname,windows:new Set(),senders:new Map(),closed:false,known:new Set(),importPreviews:new Map(),chats:new Map(),permissions:new Map(),workflows:new Map(),restores:store.get('restore',[]),willQuit:false};
 host.focused=()=>[...host.windows].find(w=>w.win.isFocused())||[...host.windows][0];
 host.notify=()=>{
  if(host.tick||host.closed)return;
  host.tick=setTimeout(()=>{host.tick=null;if(host.closed)return;
   for(const [space,chat] of host.chats)if(!host.broker?.spaces.has(space)){chat.clear();host.chats.delete(space)}
   for(const w of host.windows)w.sync();
  },20);
 };
 host.newWindow=async(options={})=>{
  const w=new Shell(host,options);host.windows.add(w);
  await w.start(options);host.notify();return w;
 };
 host.permission=async(s,p,permission,site)=>{
  const owner=[...host.windows].find(w=>w.current===s.id);
  const epoch=s.epoch,doc=p.doc;
  const valid=()=>owner&&!owner.win.isDestroyed()&&owner.current===s.id&&owner.broker.spaces.get(s.id)===s&&s.active===p.id&&s.pages.get(p.id)===p&&
   s.epoch===epoch&&p.doc===doc&&origin(p.url)===site&&(s.personal||s.state==='manual');
  if(!valid()||!owner.win.isFocused())return false;
  const {response}=await dialog.showMessageBox(owner.win,{type:'question',title:'站点权限',message:site+' 请求 '+permission,detail:'只在你信任当前站点且确实需要此能力时允许。',buttons:s.guest?['拒绝','仅本次']:['拒绝','仅本次','总是允许'],defaultId:0,cancelId:0});
  if(!valid())return false;
  if(response===2&&!s.guest){const key='permissions:'+s.profile;store.set(key,[...store.get(key,[]).filter(x=>x.origin!==site||x.permission!==permission),{origin:site,permission,enabled:true}]);host.notify()}
  return response!==0;
 };
 host.saveAs=async entry=>{
  const owner=host.focused();if(!owner)return null;
  const r=await dialog.showSaveDialog(owner.win,{title:'另存为（已有文件保留）',defaultPath:entry.name});return r.canceled?null:r.filePath;
 };
 host.key=(_event,input,s,p)=>{
  const w=[...host.windows].find(item=>item.current===s.id&&s.active===p.id);
  return w?.key(_event,input)||false;
 };
 host.updateTray=()=>{
  if(!store.prefs.stayInTray||demo||guest){host.tray?.destroy();host.tray=null;return}
  if(host.tray)return;
  const pixels=Buffer.alloc(32*32*4);
  for(let y=0;y<32;y++)for(let x=0;x<32;x++){
   const r=Math.hypot(x-15.5,y-15.5),i=(y*32+x)*4;if(r>15)continue;
   const ring=r>6&&r<11;pixels[i]=ring?254:224;pixels[i+1]=ring?255:106;pixels[i+2]=ring?255:59;pixels[i+3]=255;
  }
  host.tray=new Tray(nativeImage.createFromBitmap(pixels,{width:32,height:32}));host.tray.setToolTip('Open Ego');
  const show=()=>{const win=host.focused()?.win;if(win){win.show();win.focus()}else host.newWindow()};
  host.tray.setContextMenu(Menu.buildFromTemplate([{label:'打开 Open Ego',click:show},{label:'新建窗口',click:()=>host.newWindow()},{type:'separator'},{label:'退出',click:()=>app.quit()}]));
  host.tray.on('click',show);
 };
 app.on('second-instance',()=>{const w=host.focused();if(w){w.win.show();w.win.focus()}});
 app.on('window-all-closed',()=>{if(!host.tray)app.quit()});
 function shutdown(){
  if(host.closed)return;host.closed=true;host.willQuit=true;clearInterval(host.timer);clearTimeout(host.tick);
  clearInterval(host.vaultInterval);host.vault?.lockAll();host.pipe?.close();host.site?.close();host.broker?.shutdown();
  for(const entry of host.chats.values())entry.clear();host.chats.clear();
  if(host.engine){
   const views=[...host.engine.views.values()];host.engine.views.clear();host.engine.windows.clear();
   for(const v of views)if(!v.webContents.isDestroyed()){
    try{if(v.webContents.debugger.isAttached())v.webContents.debugger.detach();v.webContents.close({waitForBeforeUnload:false})}catch{}
   }
  }
  store.close();host.tray?.destroy();host.tray=null;
 }
 app.on('before-quit',shutdown);app.on('will-quit',shutdown);
 app.on('login',(event,_wc,_req,_auth,callback)=>{event.preventDefault();callback()});
 app.on('certificate-error',(event,_wc,_url,_err,_cert,callback)=>{event.preventDefault();callback(false)});
 app.whenReady().then(async()=>{
  Menu.setApplicationMenu(null);nativeTheme.themeSource=store.prefs.theme;
  if(demo){host.site=await fixture();store.updatePrefs({firstRun:false,stayInTray:false})}
  if(qa&&!app.isPackaged&&args.has('--fixture-model'))host.fixtureModel=require('../../fixtures/model.cjs').fixtureTransport;
  host.recorder=new Recorder(host);if(!guest)require('./account.cjs').attach(host);
  powerMonitor.on('lock-screen',()=>{host.vault?.lockAll();host.notify()});
  host.engine=new DesktopEngine({folder,guestScript:path.join(__dirname,'guest.cjs'),allowedDemo:host.site?.origins,writeIntegrations:host.site?.approvedWrites||[],notify:host.notify,onKey:host.key,onSelection:(...args)=>require('./selection.cjs').selectionMenu(host,...args),saveDialog:host.saveAs,onPermission:host.permission,record:host.recorder});
  if(!guest)host.engine.reader=new (require('./extensions.cjs').ReaderExtension)(store,folder);
  host.broker=new Broker(store,host.engine);host.broker.on('change',host.notify);
  host.pipe=new LocalPipe(host.broker,path.join(folder,'ipc'));if(!guest)await host.pipe.start();
  host.timer=setInterval(()=>{host.broker.sweep([...host.windows].map(w=>w.current));host.notify()},10000);host.timer.unref();
  nativeTheme.on('updated',host.notify);powerMonitor.on('suspend',()=>{host.vault?.lockAll();for(const s of host.broker.spaces.values())if(!s.personal)host.broker.waitHuman(s,'DEVICE_SUSPENDED')});
  ipcMain.handle('oe:call',async(event,op,args={})=>{
   try{
    const registered=host.senders.get(event.sender.id);
    check(registered&&event.senderFrame===event.sender.mainFrame&&event.senderFrame.url===registered.url,'INVALID_SENDER');
    check(typeof op==='string'&&args&&typeof args==='object'&&JSON.stringify(args).length<=500000,'INVALID_COMMAND');
    if(registered.role==='manager')check(['initial','drawerClose','profile','profilePhoto','useProfile','guestWindow','exportProfile'].includes(op),'INVALID_COMMAND');
    if(registered.role==='switcher'){
     check(['initial','peekHold','peekLeave','peekClose','switchSpace','overview','spaceCreate','pinSpace','detachSpace','removeSpace','clearDone'].includes(op),'INVALID_COMMAND');
     if(op!=='initial')check(registered.window.peeking&&args.generation===registered.window.peekVersion,'CONTROL_LOST');
    }
    if(registered.role==='controls')check(['initial','fadeDone','take','resume','stop','overview','review','dragControl','dismissDialog','acceptDialog'].includes(op),'INVALID_COMMAND');
    const value=await dispatch(host,registered.window,op,args,registered.role);host.notify();return {ok:true,value};
   }catch(e){if(qa)console.warn('QA command',op,e.code||e.message);return {ok:false,...safeError(e)}}
  });
  await host.newWindow({guest});host.updateTray();
  if(qa&&args.has('--self-test')){
   const w=host.focused();let marker=false;
   for(let i=0;i<80&&!marker;i++){
    marker=await w.win.webContents.executeJavaScript("!!document.querySelector('#spaces') && !!document.querySelector('#demo-run')");
    if(!marker)await new Promise(resolve=>setTimeout(resolve,50));
   }
   const health={software:host.software,renderer:!!marker,engine:host.engine.name,spaceCount:host.broker.spaces.size,viewCount:host.engine.views.size,packaged:app.isPackaged,version:app.getVersion()};
   fs.writeFileSync(path.join(folder,'self-test.json'),JSON.stringify(health,null,2));app.quit();
  }
 }).catch(e=>{console.error('Open Ego startup failed:',e.code||e.message);if(qa)console.error(e.stack);else dialog.showErrorBox('Open Ego 无法启动','请先运行 npm run doctor。错误：'+(e.code||'START_FAILED'));app.exit(1)});
}
