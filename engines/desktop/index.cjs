'use strict';
const fs=require('node:fs'),path=require('node:path');
const {WebContentsView,session,nativeImage}=require('electron');
const {id,check,fault,web,origin,redact,cleanUrl,safeError}=require('../../packages/policy/index.cjs');
const dom=require('./observer.cjs');
const {privateState,forget}=require('./private.cjs');
const {Files}=require('../../packages/broker/files.cjs');
const {matchesSubmission}=require('../../packages/policy/approval.cjs');
async function bounded(operation,timeout,code='CAPTURE_FAILED'){
 let timer;
 try{return await Promise.race([operation,new Promise((_,reject)=>{timer=setTimeout(()=>reject(fault(code)),timeout)})])}
 finally{clearTimeout(timer)}
}
function restrictedURL(raw,s){
 if(raw==='about:blank')return true;
 try{web(raw,s.personal?undefined:s.origins);return true}catch{return false}
}
class DesktopEngine{
 constructor({folder,guestScript,allowedDemo,notify,onKey,onSelection,saveDialog,onPermission,record,writeIntegrations=[]}){
  this.name='Open Ego · Chromium '+process.versions.chrome;this.embedded=true;
  this.folder=folder;this.guestScript=guestScript;this.allowedDemo=allowedDemo;
  // Only host-supplied, reviewed exact endpoints with server-side idempotency.
  // This list is never read from web content, query arguments, or the SDK.
  this.writeIntegrations=new Set(writeIntegrations.map(url=>web(url,allowedDemo).href));
  this.notify=notify;this.onKey=onKey;this.onSelection=onSelection;this.saveDialog=saveDialog;this.onPermission=onPermission;this.record=record;
  this.readiness=new WeakMap();
  this.files=new Files(path.join(folder,'artifacts'));this.sessions=new Map();this.views=new Map();this.windows=new Map();this.recorders=new Map();
 }
 connect(events){this.events=events}
 openTab(s,p){return this.open(s,p)}
 movePersonalTab(from,to,p){
  check(from!==to&&from.personal&&to.personal&&!from.guest&&!to.guest&&from.profile===to.profile&&p.openedBy==='user','TASK_ISOLATION');
  const wc=this.wc(p),entry=this.windows.get(wc?.id);
  check(wc&&!wc.isDestroyed()&&entry?.s===from&&entry.p===p,'STALE_PAGE');
  entry.bindSpace(to);
 }
 closeTab(s,p){return this.close(s,p)}
 pause(s,p,reason){this.release(s,p)}
 resume(s,p){return this.inspect(s,p,{op:'verify'})}
 disposeProfile(s){return this.dispose(s)}
 snapshot(s,p,args,guard){return dom.snapshot(this.wc(p),s,p,args,guard)}
 screenshot(s,p,args,guard){return this.capture(s,p,'screenshot',args,guard)}
 exportPdf(s,p,args,guard){return this.capture(s,p,'pdf',args,guard)}
 partition(s){return (s.guest?'':'persist:')+'oe-'+s.profile}
 permitted(url,s){return restrictedURL(url,s)&&(!this.allowedDemo||url==='about:blank'||this.allowedDemo.includes(origin(url)))}
 sessionFor(s){
  const key=this.partition(s);if(this.sessions.has(key))return this.sessions.get(key);
  const ses=session.fromPartition(key,{cache:!s.guest});
  this.sessions.set(key,ses);
  ses.setPermissionCheckHandler((wc,permission,requestingOrigin)=>{
   const pair=this.windows.get(wc?.id);return !!pair&&pair.s.personal&&this.permissionAllowed(pair.s,permission,origin(requestingOrigin));
  });
  ses.setPermissionRequestHandler((wc,permission,callback,details)=>{
   const pair=this.windows.get(wc?.id);if(!pair){callback(false);return}
   const {s:space,p:pg}=pair;const site=origin(details.requestingUrl||wc.getURL());
   if(!space.personal&&space.state!=='manual'){callback(false);this.events.requestHuman(space,'PERMISSION_REQUIRED',pg);return}
   if(!['notifications','fullscreen','media','geolocation'].includes(permission)||site!==origin(wc.getURL())){callback(false);return}
   if(this.permissionAllowed(space,permission,site)){callback(true);return}
   const doc=pg.doc,epoch=space.epoch;
   Promise.resolve(this.onPermission?.(space,pg,permission,site)).then(v=>{
    const same=!!v&&!wc.isDestroyed()&&this.windows.get(wc.id)===pair&&pair.s===space&&pair.p===pg&&space.epoch===epoch&&pg.doc===doc&&
     (space.personal||space.state==='manual')&&space.active===pg.id&&origin(wc.getURL())===site;
    callback(!!same);
   },()=>callback(false));
  });
  ses.setDisplayMediaRequestHandler((_,cb)=>cb({}));
  // A click is not a business receipt. Resolve only after an explicitly bound
  // main-frame POST finishes. Drop the one-shot claim before any redirect.
  const pendingWrites=new Map();
  const readiness=new (require('./readiness.cjs').Readiness)();this.readiness.set(ses,readiness);
  ses.webRequest.onCompleted(details=>{readiness.end(details);pendingWrites.get(details.id)?.settle(details.statusCode>=200&&details.statusCode<400)});
  ses.webRequest.onErrorOccurred(details=>{readiness.end(details);pendingWrites.get(details.id)?.settle(false)});
  ses.webRequest.onBeforeSendHeaders((details,callback)=>{
   const t=pendingWrites.get(details.id),pair=this.windows.get(details.webContentsId);
   if(['GET','HEAD','OPTIONS'].includes(details.method)){callback({});return}
   if(!t){
    if(pair&&!pair.s.personal&&pair.s.state!=='manual'){callback({cancel:true});this.events.requestHuman(pair.s,'WRITE_NEEDS_USER',pair.p);return}
    callback({});return;
   }
   if(t.sent||!pair||pair.s.state!=='running'||pair.s.epoch!==t.epoch||details.url!==t.endpoint||details.method!=='POST'){
    callback({cancel:true});t.settle(false);return
   }
   t.sent=true;
   const headers={...details.requestHeaders};
   for(const name of Object.keys(headers))if(name.toLowerCase()==='idempotency-key')delete headers[name];
   headers['Idempotency-Key']=t.key;callback({requestHeaders:headers});
  });
  ses.webRequest.onBeforeRequest((details,callback)=>{
   const pair=this.windows.get(details.webContentsId);
   if(!pair){callback({cancel:!!this.allowedDemo});return}
   const {s:space,p:page}=pair;
   const top=['mainFrame','subFrame'].includes(details.resourceType);
   if(/^(data|blob):/.test(details.url)&&!top){callback({});return}
   if(!this.permitted(details.url,space)){
    callback({cancel:true});
    if(top&&!space.personal)this.events.requestHuman(space,'ORIGIN_DENIED',page);
    return;
   }
   if(!space.personal&&space.state!=='manual'&&!['GET','HEAD','OPTIONS'].includes(details.method)){
    // Non-idempotent requests are for the person unless they approved the exact
    // one-shot gesture. We never retry or infer success from a click.
    const grant=privateState(page).allowWrite;delete privateState(page).allowWrite;
    if(!this.writeIntegrations.has(details.url)||!matchesSubmission(grant,details,{epoch:space.epoch,doc:page.doc})){
     callback({cancel:true});this.events.requestHuman(space,'WRITE_NEEDS_USER',page);return;
    }
    grant.track(details.id,pendingWrites);
   }
   if(!space.personal)readiness.start(page,details);
   callback({});
  });
  ses.on('will-download',(event,item,wc)=>{
   const pair=this.windows.get(wc?.id);if(!pair){event.preventDefault();return}
   const {s:space,p:pg}=pair;
   if(!space.personal&&space.state!=='manual'&&(!space.scopes.includes('files')||!this.permitted(item.getURL(),space))){
    event.preventDefault();this.events.requestHuman(space,'DOWNLOAD_REQUIRES_APPROVAL',pg);return;
   }
   try{
    const entry=this.files.allocate(space,pg,item.getFilename(),item.getURL());
    entry.expected=item.getTotalBytes();entry.cancel=()=>item.cancel();
    item.setSavePath(entry.path);pg.events.emit('download',this.files.public(entry));this.notify();
    item.on('updated',()=>{entry.size=item.getReceivedBytes();this.notify()});
    item.once('done',async(_e,state)=>{
     if(state==='completed'){try{await this.files.complete(entry)}catch{entry.status='verification-failed'}}
     else entry.status=state;
     delete entry.cancel;pg.events.emit('downloadend',this.files.public(entry));this.notify();
    });
   }catch{event.preventDefault()}
  });
  return ses;
 }
 permissionAllowed(s,permission,site){
  if(s.guest)return false;
  const rules=this.events.readPermissions(s.profile);
  return rules.some(r=>r.origin===site&&r.permission===permission&&r.enabled);
 }
 async open(s,p){
  const ses=this.sessionFor(s);
  if(this.reader&&!s.guest)await this.reader.restore(s,ses);
  const webPreferences={session:ses,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,webviewTag:false,allowRunningInsecureContent:false,backgroundThrottling:true,spellcheck:true,
   ...(s.personal?{}:{preload:this.guestScript,nodeIntegrationInSubFrames:true})};
  const view=new WebContentsView({webPreferences});this.views.set(p.id,view);
  view.setBounds({x:0,y:0,width:1200,height:750});view.setVisible(false);
  const wc=view.webContents;this.windows.set(wc.id,{s,p,bindSpace(next){s=next;this.s=next}});
  wc.setZoomFactor(p.zoom);wc.setAudioMuted(!s.personal);
  if(!s.personal){
   const readiness=this.readiness.get(ses);
   readiness.bind(p);wc.on('dom-ready',()=>readiness.domReady(p));wc.once('destroyed',()=>readiness.drop(p));
  }
  wc.setWindowOpenHandler(({url})=>{
   if(this.permitted(url,s)&&url!=='about:blank'&&(s.personal||s.state==='manual'||s.state==='running'&&s.scopes.includes('navigate'))){
    const human=s.personal||s.state==='manual';
    this.events.openPopup(s,{url,openedBy:human?'user':'popup',opener:p.label,activate:human}).then(opened=>{
     p.events.emit('popup',{label:opened.label,opener:p.label});this.notify();
    }).catch(()=>this.events.requestHuman(s,'POPUP_FAILED',p));
   }else if(!s.personal)this.events.requestHuman(s,'POPUP_NEEDS_USER',p);
   return {action:'deny'};
  });
  wc.on('will-navigate',(event,details)=>{
   const url=typeof details==='string'?details:details?.url||event.url;
   if(!this.permitted(url,s)){event.preventDefault();if(!s.personal)this.events.requestHuman(s,'ORIGIN_DENIED',p)}
  });
  wc.on('context-menu',(_event,params)=>this.onSelection?.(s,p,params));
  wc.on('before-input-event',(event,input)=>{
   if(input.type==='keyDown'&&this.onKey?.(event,input,s,p))return;
   if(!s.personal&&s.state==='running'&&input.type==='keyDown'){event.preventDefault();this.events.manualInput(s)}
  });
  wc.on('did-start-loading',()=>{p.loading=true;this.notify()});
  wc.on('did-navigate',(_event,url)=>{
   p.doc++;privateState(p).refs?.clear();privateState(p).observed=null;privateState(p).keys?.clear();privateState(p).held=null;privateState(p).chooser=null;this.events.invalidatePreview(p.id);p.url=url==='about:blank'?'':url;p.loaded=false;p.error='';
   p.events.emit('navigation',{url:cleanUrl(p.url),document:p.doc});this.notify();
  });
  wc.on('did-navigate-in-page',(_event,url,main)=>{if(main){p.route=(p.route||0)+1;p.url=url;p.events.emit('url',{url:cleanUrl(url)});this.notify()}});
  wc.on('page-title-updated',(_event,title)=>{p.title=redact(title,120)||'新标签页';this.notify()});
  wc.on('did-stop-loading',()=>{p.loading=false;p.loaded=!p.error;p.canBack=wc.navigationHistory.canGoBack();p.canForward=wc.navigationHistory.canGoForward();this.notify()});
  wc.on('did-finish-load',()=>{
   p.title=redact(wc.getTitle(),120)||'新标签页';p.loaded=true;p.loading=false;p.events.emit('load',{url:cleanUrl(p.url)});
   if(s.personal&&p.url&&!s.guest){try{this.events.rememberVisit(s.profile,p.url,p.title)}catch{}}
   this.notify();
  });
  wc.on('did-fail-load',(_e,code,_text,_url,main)=>{if(main&&code!==-3){p.error='LOAD_'+code;p.loaded=false;p.loading=false;p.events.emit('error',{code:p.error});this.notify()}});
  wc.on('render-process-gone',(_e,_details)=>{
   p.error='RENDERER_GONE';p.loaded=false;p.loading=false;p.doc++;privateState(p).refs?.clear();this.events.invalidatePreview(p.id);
   if(!s.personal)this.events.requestHuman(s,'RENDERER_GONE',p);this.notify();
  });
  wc.on('devtools-opened',()=>{if(!s.personal)this.events.requestHuman(s,'DEVTOOLS_OPENED',p)});
  wc.on('destroyed',()=>{if(this.views.get(p.id)===view){this.views.delete(p.id);if(!s.personal)this.events.requestHuman(s,'PAGE_CLOSED',p)}});
  if(!s.personal){
   wc.ipc.on('oe:needs-user',(ev,reason)=>{
    if(!ev.senderFrame||!s.origins.includes(origin(ev.senderFrame.url)))return;
    this.events.requestHuman(s,reason==='PROTECTED_CONTENT'?reason:'HUMAN_REQUIRED',p);
   });
   this.installDialogGate(wc,s,p);
  }
 }
 installDialogGate(wc,s,p){
  if(s.personal)return;
  try{
   wc.debugger.attach('1.3');
   wc.debugger.on('message',(_e,method,params)=>{
    if(method==='Page.javascriptDialogOpening'){
     p.dialog={type:params.type,origin:origin(params.url),message:redact(params.message,140)};
     p.events.emit('dialog',{type:params.type});
     if(params.type!=='alert')this.events.requestHuman(s,'DIALOG_REQUIRES_USER',p);this.notify();
    }else if(method==='Page.javascriptDialogClosed'){p.dialog=null;this.notify()}
   });
   wc.debugger.on('detach',()=>{if(this.views.has(p.id)&&s.state==='running')this.events.requestHuman(s,'DEBUGGER_DETACHED',p)});
   wc.debugger.sendCommand('Page.enable').catch(()=>this.events.requestHuman(s,'DIALOG_GATE_UNAVAILABLE',p));
  }catch{this.events.requestHuman(s,'DIALOG_GATE_UNAVAILABLE',p)}
 }
 async dialog(s,p,accept,human=false){
  check(p.dialog,'NO_DIALOG');check(human||p.dialog.type==='alert','HUMAN_REQUIRED');
  const wc=this.wc(p);await wc.debugger.sendCommand('Page.handleJavaScriptDialog',{accept:!!accept});p.dialog=null;this.notify();return true;
 }
 wc(p){const wc=this.views.get(p.id)?.webContents;check(wc&&!wc.isDestroyed(),'PAGE_CLOSED');return wc}
 async navigate(s,p,raw,options={}){
  const url=web(raw).href;check(this.permitted(url,s),'ORIGIN_DENIED');
  const wc=this.wc(p);p.loading=true;p.error='';this.notify();
  const before={url:p.url,doc:p.doc,loaded:p.loaded};
  const limit=Math.max(100,Math.min(60000,Number(options.timeout)||30000)),generation=s.epoch;let timer,expired=false;
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(fault('LOAD_TIMEOUT'));if(!wc.isDestroyed()&&generation===s.epoch)wc.stop()},limit)});
  try{await Promise.race([wc.loadURL(url),deadline])}
  catch(e){
   const code=expired||e.code==='ERR_TIMED_OUT'?'LOAD_TIMEOUT':'LOAD_FAILED';
   // An uncommitted navigation timeout can leave the former document
   // intact. Do not synthesize a verification or discard that document.
   const retained=code==='LOAD_TIMEOUT'&&generation===s.epoch&&!wc.isDestroyed()&&before.loaded&&!!before.url&&
    before.doc===p.doc&&before.url===p.url&&wc.getURL()===before.url&&!wc.isLoadingMainFrame()&&!p.error;
   p.error=retained?'':code;p.loaded=retained;p.loading=false;p.events.emit('loaderror',{code,retained,attempted:cleanUrl(url)});this.notify();
   throw fault(code);
  }finally{clearTimeout(timer)}
  if(p.url)check(this.permitted(p.url,s),'ORIGIN_DENIED');
  if(!s.personal&&s.state==='running'){
   let status;try{status=await this.inspect(s,p,{op:'verify'})}catch{}
   if(status?.sensitive||status?.protected)this.events.requestHuman(s,status.protected?'PROTECTED_CONTENT':'HUMAN_REQUIRED',p);
   else if(status&&s.identity&&s.identity!==status.identity)this.events.requestHuman(s,'IDENTITY_MISMATCH',p);
  }
  return {url:cleanUrl(p.url),title:redact(p.title),document:p.doc};
 }
 async inspect(s,p,args){
  if(p.dialog){if(['acceptDialog','dismissDialog'].includes(args.op))return {identity:s.identity};throw fault('DIALOG_OPEN')}
  const wc=this.wc(p),meta=await dom.inspect(wc,s,p,args);
  if(meta.submit&&(!meta.submission||!this.writeIntegrations.has(meta.submission.endpoint)))meta.needsHumanWrite=true;
  return meta;
 }
 release(s,p){
  privateState(p).refs?.clear();privateState(p).observed=null;privateState(p).chooser=null;privateState(p).allowWrite=null;privateState(p).pendingPost?.(false);
  const wc=this.views.get(p.id)?.webContents;
  // Input was synthesized in the isolated document, not via the OS. Native
  // key-up events are dropped by hidden views, so release inside that exact
  // document. There is no payload, target selection, focus change or click.
  if(!s.personal&&wc&&!wc.isDestroyed()){
   try{for(const f of dom.frames(wc,s))if(f.allowed)try{f.frame.send('oe:release-input')}catch{}}catch{}
  }
  privateState(p).keys=new Set();privateState(p).held=null;
  this.stopRecording(p).catch(()=>{});
 }
 async close(s,p){
  const view=this.views.get(p.id);if(!view)return;
  this.release(s,p);forget(p);this.views.delete(p.id);
  const wc=view.webContents;
  if(!wc.isDestroyed()){this.windows.delete(wc.id);if(wc.debugger.isAttached())wc.debugger.detach();wc.close({waitForBeforeUnload:false})}
  this.notify();
 }
 async dispose(s){if(s.guest){const ses=this.sessions.get(this.partition(s));if(ses){await ses.clearStorageData();await ses.clearCache();this.sessions.delete(this.partition(s))}}}
 async execute(s,p,op,a,guard,signal,approval){
  const wc=this.wc(p);
  if(op==='snapshot')return dom.snapshot(wc,s,p,a,guard);
  if(op==='readiness'){guard();return this.readiness.get(wc.session).state(p,a.state)}
  if(['back','forward','reload'].includes(op)){
   const event=p.events.wait('load',{timeout:15000},signal);
   if(op==='reload')wc.reload();else if(op==='back'&&wc.navigationHistory.canGoBack())wc.navigationHistory.goBack();
   else if(op==='forward'&&wc.navigationHistory.canGoForward())wc.navigationHistory.goForward();
   else{event.catch(()=>{});throw fault('NO_HISTORY')}
   return event;
  }
  if(op==='acceptDialog'||op==='dismissDialog')return this.dialog(s,p,op==='acceptDialog');
  if(op==='evaluate'||op==='fetch'){
   const {frame,target}=dom.findFrame(wc,s,p,a);check(op!=='fetch'||['links','tables','text'].includes(a.extractor),'UNSUPPORTED_EXTRACTOR');
   check(['links','tables','text','ready','count','selection'].includes(a.extractor),'UNSUPPORTED_EXTRACTOR');
   return dom.ask(frame,{op:'extract',extractor:a.extractor,target,css:a.css});
  }
  if(op==='waitForSelector'||op==='waitForFunction'){
   const {frame,target}=dom.findFrame(wc,s,p,a);
   const condition=a.condition??a.state??'visible';
   check(target&&['visible','hidden','text','enabled'].includes(condition),'UNSUPPORTED_CONDITION');
   check(a.minimum===undefined||condition==='visible'&&Number.isInteger(a.minimum)&&a.minimum>=1&&a.minimum<=1000,'BAD_ARGUMENT');
   return dom.ask(frame,{op:'wait',target,condition,value:a.value,minimum:a.minimum});
  }
  if(op==='setInputFiles'||op==='fileChooser.setFiles'){
   const viaChooser=op==='fileChooser.setFiles';
   if(viaChooser)check(privateState(p).chooser&&privateState(p).chooser.id===a.chooser&&privateState(p).chooser.doc===p.doc,'NO_CHOOSER');
   const {frame,target}=dom.findFrame(wc,s,p,viaChooser?{frame:privateState(p).chooser.index,target:{rid:privateState(p).chooser.rid}}:a);
   const meta=await dom.ask(frame,{op:'describe',target,requireHit:true});check(meta.role==='file','UNSAFE_TARGET');
   const list=await this.files.resolve(a.tokens,s,p,origin(frame.url),meta.multiple);
   const files=list.map(file=>({name:path.basename(file),data:fs.readFileSync(file)}));guard();
   const res=await dom.ask(frame,{op:'act',action:'assignFiles',target:{rid:meta.rid},expected:meta.rid,files});privateState(p).chooser=null;return res;
  }
  if(op.startsWith('download.')){
   const entry=this.files.get(a.id,s,p);
   if(op==='download.path')return entry.status==='completed'?'open-ego://artifact/'+entry.id:null;
   if(op==='download.failure')return ['completed','progress'].includes(entry.status)?null:entry.status;
   if(op==='download.cancel'){entry.cancel?.();return true}
   if(op==='download.delete')return this.files.delete(entry);
   if(op==='download.saveAs'){
    const dest=await this.saveDialog(entry);check(dest,'FILE_DENIED');guard();return this.files.save(entry,dest);
   }
  }
  if(op==='startRecording')return this.startRecording(s,p,guard);
  if(op==='stopRecording')return this.stopRecording(p);
  let receipt,settle;
  if(approval?.plan){
   const state=privateState(p);let timer,tracked,done=false;
   check(!state.pendingPost,'OUTCOME_UNKNOWN');
   receipt=new Promise(resolve=>{
    settle=success=>{
     if(done)return;done=true;clearTimeout(timer);if(tracked)tracked.map.delete(tracked.key);
     state.allowWrite=null;state.pendingPost=null;resolve(success);
    };
    state.pendingPost=settle;timer=setTimeout(()=>settle(false),Math.max(1,approval.until-Date.now()));
    state.allowWrite={...approval,track(key,map){
     clearTimeout(timer);tracked={key,map};map.set(key,{settle,key:id('submission_'),sent:false,endpoint:approval.plan.endpoint,epoch:approval.epoch});timer=setTimeout(()=>settle(false),12000);
    }};
   });
  }
  let r;
  try{r=await dom.act(wc,s,p,op,a,guard);if(receipt)check(await receipt,'OUTCOME_UNKNOWN')}
  finally{settle?.(false)}
  if(r?.fileChooser){
   const chooser={id:id('fc_'),doc:p.doc,rid:r.rid,index:dom.findFrame(wc,s,p,a).index,multiple:r.multiple};privateState(p).chooser=chooser;
   p.events.emit('filechooser',{id:chooser.id,multiple:chooser.multiple});return {chooser:chooser.id,multiple:chooser.multiple};
  }
  if(op==='keyboard.down'||op==='mouse.down')guard();
  if(op==='keyboard.down')(privateState(p).keys??=new Set()).add(a.key);
  if(op==='keyboard.up')privateState(p).keys?.delete(a.key);
  if(op==='mouse.down')privateState(p).held=a.point;if(op==='mouse.up')privateState(p).held=null;
  return r;
 }
 async allowedCapture(s,p,guard){
  guard();check(!p.dialog&&p.url,'CAPTURE_DENIED');const epoch=s.epoch,doc=p.doc;
  const status=await this.inspect(s,p,{op:'verify'});check(!status.sensitive&&!status.protected&&!status.opaque,'CAPTURE_DENIED');
  guard();check(epoch===s.epoch&&doc===p.doc,'STALE_DOCUMENT');
 }
 async pixels(wc,rect,full=false){
  if(!full)try{
   const img=await bounded(wc.capturePage(rect,{stayHidden:true,stayAwake:false}),3200);
   if(!img.isEmpty())return img;
  }catch{}
  check(wc.debugger.isAttached(),'CAPTURE_FAILED');
  const sizes=await bounded(wc.debugger.sendCommand('Page.getLayoutMetrics'),2200);
  const box=full?sizes.cssContentSize:sizes.cssVisualViewport;
  const clip=rect?{...rect,x:rect.x+sizes.cssVisualViewport.pageX,y:rect.y+sizes.cssVisualViewport.pageY,scale:1}:
   {x:box.x??box.pageX??0,y:box.y??box.pageY??0,width:box.width||box.clientWidth,height:box.height||box.clientHeight,scale:1};
  check(clip.width>0&&clip.height>0&&clip.width*clip.height<24000000,'CAPTURE_SIZE');
  let deadline;const clock=new Promise((_,reject)=>{deadline=setTimeout(()=>reject(fault('CAPTURE_FAILED')),2500)});
  let data;try{({data}=await Promise.race([wc.debugger.sendCommand('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,fromSurface:true,clip}),clock]))}finally{clearTimeout(deadline)}
  return nativeImage.createFromBuffer(Buffer.from(data,'base64'));
 }
 async capture(s,p,op,args,guard){
  const frameDoc=p.doc,epoch=s.epoch;
  await this.allowedCapture(s,p,guard);const wc=this.wc(p);let buf,ext;
  if(op==='pdf'){ext='.pdf';buf=await bounded(wc.printToPDF({printBackground:true,pageSize:'A4'}),18000,'PDF_TIMEOUT')}
  else{
   let rect;if(args.target){const {frame,target,index}=dom.findFrame(wc,s,p,args);check(!index,'UNOBSERVABLE');rect=(await dom.ask(frame,{op:'describe',target})).bounds}
   const img=await this.pixels(wc,rect,!!args.fullPage);check(!img.isEmpty(),'CAPTURE_FAILED');buf=img.toPNG();ext='.png';
  }
  await this.allowedCapture(s,p,guard);
  check(frameDoc===p.doc&&epoch===s.epoch,'STALE_DOCUMENT');
  const e=this.files.allocate(s,p,'open-ego-'+Date.now()+ext,p.url,op);fs.writeFileSync(e.path,buf,{flag:'wx'});const result=await this.files.complete(e);this.notify();return result;
 }
 async preview(s,p){
  if(!p.url||!p.loaded||s.state==='manual'||s.state==='waiting'||s.state==='review')return null;
  const wc=this.wc(p);
  if(!s.personal){
   const epoch=s.epoch,doc=p.doc,guard=()=>check(s.state==='running'&&s.scopes.includes('capture')&&epoch===s.epoch&&doc===p.doc,'CAPTURE_DENIED');
   await this.allowedCapture(s,p,guard);
   const image=await this.pixels(wc);await this.allowedCapture(s,p,guard);
   if(!image.isEmpty())return image.resize({width:520,quality:'good'}).toDataURL();
  }return null;
 }
 async startRecording(s,p,guard){
  check(!this.recorders.has(p.id),'RECORDING_ACTIVE');await this.allowedCapture(s,p,guard);
  const e=this.files.allocate(s,p,'open-ego-'+Date.now()+'.webm',p.url,'recording');
  const startDoc=p.doc,startEpoch=s.epoch;
  const rec=await bounded(this.record.start(p.id),6000,'RECORDING_FAILED');
  this.recorders.set(p.id,{rec,e});this.notify();
  let busy=false;
  const step=async()=>{
   if(busy||!this.recorders.has(p.id))return;busy=true;
   try{
    if(Date.now()-e.started>60000||p.doc!==startDoc||s.epoch!==startEpoch||!this.record.visible(p.id))return await this.stopRecording(p);
    await this.allowedCapture(s,p,guard);
    const img=await this.pixels(this.wc(p));await this.allowedCapture(s,p,guard);
    if(!img.isEmpty()&&p.doc===startDoc&&this.recorders.get(p.id)?.rec===rec&&this.record.visible(p.id))await bounded(this.record.frame(rec,img.resize({width:960}).toDataURL()),3500,'RECORDING_FAILED');
   }catch{await this.stopRecording(p).catch(()=>{})}finally{busy=false}
  };
  rec.timer=setInterval(step,200);await step();check(this.recorders.get(p.id)?.rec===rec,'RECORDING_FAILED');return {id:e.id,recording:true};
 }
 async stopRecording(p){
  const active=this.recorders.get(p.id);if(!active)return false;
  this.recorders.delete(p.id);clearInterval(active.rec.timer);
  try{
   const data=await bounded(this.record.stop(active.rec),9000,'RECORDING_FAILED');check(data.length>0&&data.length<100*1024*1024,'RECORDING_FAILED');
   fs.writeFileSync(active.e.path,data,{flag:'wx'});return await this.files.complete(active.e);
  }catch(e){active.e.status='failed';throw e}finally{this.notify()}
 }
}
module.exports={DesktopEngine,restrictedURL};
