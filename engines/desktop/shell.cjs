'use strict';
const {BrowserWindow,WebContentsView,nativeTheme}=require('electron');
const {pathToFileURL}=require('node:url'),path=require('node:path');
const {id,origin,redact,cleanUrl,shortText,check}=require('../../packages/policy/index.cjs');
const {terminal}=require('../../packages/broker/index.cjs');
const {probeCloak}=require('../../engines/cloak/eligibility.cjs');
const {dispatch}=require('./commands.cjs');
class Shell{
 constructor(host,options){
  this.host=host;this.broker=host.broker;this.id=id('win_');this.current='';this.privateWindow=!!(host.guest||options.guest||options.existing?.guest);
  this.panel='';this.drawer='';this.extent=0;this.sidebar=false;this.ready=false;this.disposed=false;this.controlOffset={x:0,y:0};
  this.previewBusy=false;this.hosted=new Map();this.toast='';this.lastSeen=0;this.activeMenu=false;
  this.welcome=host.store.prefs.firstRun&&!this.privateWindow;this.restored=false;
  this.selectedTheme=nativeTheme.shouldUseDarkColors;
  const shellPrefs={preload:path.join(host.files,'preload.cjs'),sandbox:true,nodeIntegration:false,contextIsolation:true,webSecurity:true,webviewTag:false,backgroundThrottling:false};
  this.win=new BrowserWindow({width:host.qa?1280:1336,height:host.qa?820:850,minWidth:720,minHeight:490,
   show:false,frame:false,title:'Open Ego',backgroundColor:this.selectedTheme?'#25262a':'#edf1f7',
   ...(host.qa?{x:-20000,y:-20000,skipTaskbar:true,focusable:false}:{}),webPreferences:shellPrefs});
  this.shellPrefs=shellPrefs;this.peekVersion=0;this.peeking=false;
  this.control=new WebContentsView({webPreferences:shellPrefs});this.control.setBackgroundColor('#00000000');
  this.control.setVisible(false);this.win.contentView.addChildView(this.control);
  this.bind(this.win.webContents,'index.html','shell');this.bind(this.control.webContents,'controls.html','controls');
  this.win.on('focus',()=>{this.broker.active=this.current});
  this.win.on('blur',()=>this.hidePeek());
  this.win.on('minimize',()=>{if(this.drawer==='vault'){host.vault?.lock(this.broker.spaces.get(this.current)?.profile);host.notify()}});
  for(const ev of ['resize','maximize','unmaximize','enter-full-screen','leave-full-screen','restore'])this.win.on(ev,()=>{this.layout();host.notify()});
  this.win.on('close',event=>{
   if(!host.willQuit&&host.tray&&host.windows.size===1){event.preventDefault();this.win.hide();return}
   if(this.drawer==='vault')this.host.vault?.lock(this.broker.spaces.get(this.current)?.profile);this.disposed=true;this.closeProfiles();clearTimeout(this.fadeTimer);clearTimeout(this.noteTimer);host.importPreviews.delete(this.id);
   for(const s of this.broker.spaces.values())if(s.windowId===this.id)host.chats.get(s.id)?.stop();
   host.windows.delete(this);host.senders.delete(this.win.webContents.id);host.senders.delete(this.control.webContents.id);
   this.hidePeek();
   if(this.switcher&&!this.switcher.webContents.isDestroyed()){
    host.senders.delete(this.switcher.webContents.id);this.switcher.webContents.close();
   }
   for(const v of this.hosted.values())try{this.win.contentView.removeChildView(v)}catch{}
   if(!this.control.webContents.isDestroyed())this.control.webContents.close();
   if(!host.willQuit){
    const other=[...host.windows].find(w=>!w.privateWindow);
    if(other){
     for(const s of [...this.broker.spaces.values()])if(s.windowId===this.id){
      if(s.guest){this.broker.removeSpace(s).then(host.notify,host.notify)}
      else s.windowId=other.id;
     }host.notify()
    }
    else if(host.windows.size){
     for(const s of [...this.broker.spaces.values()])if(s.windowId===this.id){
      if(s.guest)this.broker.removeSpace(s).catch(()=>{});
      else{if(!s.personal&&!terminal.has(s.state))this.broker.waitHuman(s,'WINDOW_CLOSED');s.windowId=''}
     }
    }else if(!host.tray)host.app.quit();
   }
  });
 }
 bind(wc,file,role){
  const url=pathToFileURL(path.join(this.host.files,file)).href;
  this.host.senders.set(wc.id,{window:this,url,role});
  wc.setWindowOpenHandler(()=>({action:'deny'}));wc.on('will-navigate',e=>e.preventDefault());wc.on('will-attach-webview',e=>e.preventDefault());
  wc.on('before-input-event',(event,input)=>{
   if(role==='manager'){if(input.type==='keyDown'&&input.key==='Escape'){event.preventDefault();this.closeProfiles()}return}
   if(input.type==='keyDown'&&role!=='switcher')this.key(event,input)
  });
 }
 profileRows(){
  return this.host.store.profileList.map(r=>({...r,sync:this.host.store.prefs.vaultEnabled&&this.host.vault?(()=>{
   const v=this.host.vault.state(r.id);return {enabled:v.enabled,locked:v.locked,paused:v.paused};
  })():undefined,impact:{...this.host.store.impact(r.id),spaces:[...this.broker.spaces.values()].filter(x=>x.profile===r.id).length}}));
 }
 managerState(){
  const s=this.broker.spaces.get(this.current);check(s&&!s.guest&&!this.privateWindow,'GUEST_RESTRICTED');
  return {manager:true,current:s.id,spaces:[{id:s.id,personal:s.personal,guest:false,profile:s.profile,active:'',pages:[]}],
   drawer:'profiles',preferences:{motion:this.host.store.prefs.motion,highContrast:this.host.store.prefs.highContrast},
   theme:nativeTheme.shouldUseDarkColors?'dark':'light',profiles:this.profileRows(),toast:this.scopedNotice(s)};
 }
 closeProfiles(){
  this.pendingPhoto=null;
  const m=this.manager;if(m&&!m.isDestroyed())m.close();
 }
 async profileManager(){
  if(this.manager&&!this.manager.isDestroyed()){if(!this.host.qa)this.manager.focus();return}
  const m=this.manager=new BrowserWindow({parent:this.win,width:870,height:680,minWidth:540,minHeight:410,title:'Open Ego · 浏览资料',
   show:false,frame:false,backgroundColor:nativeTheme.shouldUseDarkColors?'#23262c':'#f2f4f7',
   ...(this.host.qa?{x:-20000,y:-20000,skipTaskbar:true,focusable:false}:{}),webPreferences:this.shellPrefs});
  this.bind(m.webContents,'index.html','manager');const key=m.webContents.id;
  m.on('closed',()=>{this.host.senders.delete(key);if(this.manager===m){this.manager=null;this.pendingPhoto=null}});
  await m.loadFile(path.join(this.host.files,'index.html'));
  if(!m.isDestroyed()&&!this.disposed){if(this.host.qa)m.showInactive();else m.show()}
 }
 async start(options){
  const s=options.existing||this.broker.addSpace({name:options.guest?'访客空间':'个人空间',guest:!!options.guest,profile:options.profile||'default'});
  s.windowId=this.id;this.current=s.id;
  if(!s.pages.size)await this.broker.newPage(s,{openedBy:'user',activate:true});
  await Promise.all([this.win.loadFile(path.join(this.host.files,'index.html')),this.control.webContents.loadFile(path.join(this.host.files,'controls.html'))]);
  this.ready=true;this.sync();if(this.host.qa)this.win.showInactive();else this.win.show();
 }
 key(event,input){
  const key=input.key?.toLowerCase(),ctrl=input.control||input.meta;
  if(this.peeking&&key==='escape'){this.hidePeek();event.preventDefault();return true}
  let cmd='';
  const chord=(ctrl?'Ctrl+':'')+(input.alt?'Alt+':'')+(input.shift?'Shift+':'')+key?.toUpperCase();
  if(chord===this.host.store.prefs.copyShortcut){this.win.webContents.send('oe:key','copyLinks');event.preventDefault();return true}
  if(chord==='Ctrl+Shift+C')cmd='inspect';else if(ctrl&&key==='l')cmd='address';else if(ctrl&&key==='t')cmd='newTab';
  else if(ctrl&&key==='w')cmd='closeTab';else if(ctrl&&key==='r'||key==='f5')cmd='reload';
  else if(ctrl&&key==='n')cmd=input.shift?'guestWindow':'newWindow';
  else if(ctrl&&key==='j')cmd='downloads';else if(ctrl&&key==='h')cmd='history';
  else if(ctrl&&key==='d')cmd='bookmark';else if(ctrl&&key===',')cmd='settings';
  else if(ctrl&&key==='tab')cmd=input.shift?'previousTab':'nextTab';
  else if(ctrl&&key==='s'&&input.shift)cmd='overview';
  else if(key==='f11')cmd='fullscreen';else if(key==='f12')cmd='devtools';
  else if(input.alt&&key==='arrowleft')cmd='back';else if(input.alt&&key==='arrowright')cmd='forward';
  else if(ctrl&&['=','+','-','0'].includes(key))cmd=key==='-'?'zoomOut':key==='0'?'zoomReset':'zoomIn';
  else if(key==='escape'&&(this.panel||this.drawer||this.win.isFullScreen()))cmd='escape';
  if(!cmd)return false;event.preventDefault();
  if(cmd==='address'){this.win.webContents.focus();this.win.webContents.send('oe:key','address')}
  else dispatch(this.host,this,cmd,{},'shell').then(()=>this.host.notify(),e=>this.notice(e.code||'操作未完成'));
  return true;
 }
 notice(value){
  const s=this.broker.spaces.get(this.current);
  this.noticeOwner={space:this.current,page:s?.active,epoch:s?.epoch,state:s?.state};
  this.toast=shortText(value,150);clearTimeout(this.noteTimer);this.noteTimer=setTimeout(()=>{this.toast='';this.host.notify()},4500);this.host.notify()}
 scopedNotice(s){
  const n=this.noticeOwner;
  return n&&n.space===this.current&&n.page===s?.active&&n.epoch===s?.epoch&&n.state===s?.state?this.toast:'';
 }
 visibleSpaces(){
  const rows=[];for(const s of this.broker.spaces.values()){
   if(!s.windowId&&!this.privateWindow)s.windowId=([...this.host.windows].find(w=>!w.privateWindow&&w.win.isFocused())||this).id;
   if(s.windowId===this.id)rows.push(s);
  }
  return rows;
 }
 eligibleDone(){
  return this.visibleSpaces().filter(s=>s.id!==this.current&&!s.personal&&!s.pinned&&terminal.has(s.state)&&
   ![...s.pages.values()].some(p=>p.pinned||['user','unknown'].includes(p.openedBy)));
 }
 switcherState(){
  const prefs=this.host.store.prefs;
  if(!this.peeking||this.disposed)return {visible:false,generation:this.peekVersion};
  const items=this.visibleSpaces().map(s=>{
   const bucket=s.personal?3:['waiting','review','manual'].includes(s.state)?0:terminal.has(s.state)?1:2;
   return {id:s.id,name:s.name,state:s.personal?'personal':s.state,epoch:s.epoch,personal:s.personal,
    profile:s.guest?'访客':this.host.store.profileList.find(p=>p.id===s.profile)?.name||'本地',
    bucket,pinned:!!s.pinned,pages:s.pages.size,
    preview:bucket===2&&s.scopes.includes('capture')?this.broker.thumbnails.get(s.active):undefined};
  }).sort((a,b)=>a.bucket-b.bucket||Number(b.pinned)-Number(a.pinned));
  return {visible:true,generation:this.peekVersion,items,current:this.current,cleanIds:this.eligibleDone().map(s=>s.id),
   dark:nativeTheme.shouldUseDarkColors,motion:prefs.motion};
 }
 hidePeek(){
  clearTimeout(this.hideTimer);if(!this.peeking)return;
  this.peeking=false;this.peekVersion++;
  if(this.switcher&&!this.switcher.webContents.isDestroyed()){
   this.switcher.setVisible(false);this.switcher.setBounds({x:0,y:0,width:0,height:0});
   this.switcher.webContents.send('oe:state',this.switcherState());
  }
 }
 leavePeek(){
  clearTimeout(this.hideTimer);if(!this.peeking)return;
  this.hideTimer=setTimeout(()=>this.hidePeek(),245);
 }
 preparePeek(){
  if(this.privateWindow||this.welcome||this.panel||this.drawer||this.activeMenu||this.disposed)return;
  if(!this.switcher){
   const view=this.switcher=new WebContentsView({webPreferences:this.shellPrefs});
   view.setBackgroundColor('#00000000');view.setVisible(false);this.win.contentView.addChildView(view);
   this.bind(view.webContents,'switcher.html','switcher');
   this.switcherLoaded=view.webContents.loadFile(path.join(this.host.files,'switcher.html'));
   this.switcherLoaded.catch(()=>{this.hidePeek()});
  }
  return true;
 }
 async peek(anchor){
  if(!this.preparePeek())return;
  clearTimeout(this.hideTimer);this.peekAnchor=Math.round(anchor||0);this.peeking=true;
  const version=++this.peekVersion;
  try{await this.switcherLoaded}
  catch(e){this.hidePeek();throw e}
  if(this.disposed||!this.peeking||version!==this.peekVersion)return;
  this.peekReady=true;this.sync();this.previews();
 }
 layoutSwitcher(width,height){
  if(!this.peeking||!this.peekReady)return;
  if(this.panel||this.drawer||this.activeMenu||this.welcome){this.hidePeek();return}
  const items=this.switcherState().items;
  const targetWidth=Math.min(369,width-12);
  const targetHeight=Math.min(height-52,Math.max(225,120+items.length*62+new Set(items.map(i=>i.bucket)).size*27));
  const place={x:Math.min(width-targetWidth-4,Math.max(4,this.peekAnchor-targetWidth+34)),y:35,width:targetWidth,height:targetHeight};
  const b=this.switcher.getBounds();
  if(['x','y','width','height'].some(k=>b[k]!==place[k]))this.switcher.setBounds(place);
  this.switcher.setVisible(true);
 }
 state(){
  const {store,engine,site,pipe}=this.host;const s=this.broker.spaces.get(this.current);
  const p=s?.pages.get(s.active);const profile=s?.profile||'default';
  const spaces=this.visibleSpaces().map(s=>({
   id:s.id,name:s.name,profile:s.profile,guest:s.guest,personal:s.personal,active:s.active,pinned:s.pinned,
   status:s.state,reason:s.reason,epoch:s.epoch,identity:s.identity,updated:s.updated,owner:this.broker.clients.get(s.owner)?.label||(!s.personal?'本地任务':''),
   approval:s.approval?{...s.approval,hash:s.approval.hash.slice(0,12)}:null,
   preview:this.panel==='overview'?this.broker.thumbnails.get(s.active):null,
   trace:s.trace.slice(0,24),origins:s.origins,capabilities:s.scopes,expires:s.until,
   pages:[...s.pages.values()].map(p=>({id:p.id,label:p.label,title:redact(p.title),url:s.personal?p.url:cleanUrl(p.url),pinned:p.pinned,openedBy:p.openedBy,route:p.route,readShared:p.openedBy==='user'&&this.broker.canSee(s,p),
    group:p.group,groupColor:p.groupColor,suspended:!!p.suspended,canBack:p.canBack,canForward:p.canForward,loading:p.loading,error:p.error,zoom:p.zoom,dialog:p.dialog||null,hasUrl:!!p.url,document:p.doc,
    recording:engine.recorders.has(p.id)})),
  })).sort((a,b)=>Number(b.pinned)-Number(a.pinned));
  const requests=[...this.broker.pending.values()].filter(r=>!r.done).map(r=>({ticket:r.ticket,agent:this.broker.clients.get(r.agent)?.label||'本机客户端',name:r.name,profile:r.profile,allowed:r.allowed,capabilities:r.capabilities,claim:r.claim,ttl:r.ttl,identity:r.identity}));
  const live=s&&p&&!s.guest;
  const privateView=!!(this.privateWindow||s?.guest);
  const recipes=privateView?{flows:[],enabled:false}:require('../../packages/workflow/library.cjs').overview(store,profile);
  const isAdmin=!privateView&&(this.drawer==='settings'||this.drawer==='profiles');
  return {
   winId:this.id,current:this.current,spaces,cleanIds:this.eligibleDone().map(x=>x.id),panel:this.panel,drawer:this.drawer,sidebar:this.sidebar,preferences:store.prefs,theme:nativeTheme.shouldUseDarkColors?'dark':'light',
   size:this.win.getContentSize(),maximized:this.win.isMaximized(),fullscreen:this.win.isFullScreen(),isGuest:privateView,
   vault:!privateView&&s?.personal&&this.drawer==='vault'&&store.prefs.vaultEnabled?this.host.vault?.state(profile):undefined,demo:!!site,nextSpaceNumber:this.broker.nextSpaceNumber||2,...(this.host.qa?{copiedDigest:this.qaCopied?require('../../packages/policy/index.cjs').digest(this.qaCopied):''}:{}),software:this.host.software,fixtureModel:!!this.host.fixtureModel,base:site?.base,qa:this.host.qa,version:'0.2.0',engine:engine.name,cloak:isAdmin?probeCloak():null,
   profiles:privateView?[]:this.drawer==='profiles'?this.profileRows():store.profileList,requests:privateView?[]:requests,clients:privateView?[]:[...this.broker.clients].map(([id,c])=>({id,...c})),toast:this.scopedNotice(s),welcome:this.welcome,
   bookmarks:live?store.list('bookmark',profile):[],history:live?store.list('history',profile):[],reading:live?store.list('reading',profile):[],
   reader:live&&s.personal&&this.drawer==='themes'?engine.reader?.state(s.profile):undefined,themes:live?store.get('styles:'+profile,[]):[],permissions:live?store.get('permissions:'+profile,[]):[],audit:!privateView&&this.drawer==='audit'?store.records():[],
   downloads:[...engine.files.entries.values()].filter(e=>spaces.some(x=>x.id===e.space)).map(e=>engine.files.public(e)).reverse(),
   workflows:recipes.flows,flowLearning:recipes.enabled,recovery:privateView?0:this.host.restores.length,
   selectionDraft:!privateView&&this.insertSelection?.space===s?.id&&this.insertSelection.until>Date.now()?this.insertSelection.id:undefined,
   chat:(!privateView&&this.host.chats.get(this.current)?.view())||{messages:[],model:'',models:[],reply:'',error:'',busy:false,unread:0},
   pendingFiles:!privateView&&this.pendingFor===p?.id?this.pendingFiles||[]:[],latestResult:privateView?null:this.latestResult,preview:!privateView&&this.host.importPreviews.get(this.id)?.profile===profile?this.host.importPreviews.get(this.id)?.summary:null
  };
 }
 controlState(){
  const s=this.broker.spaces.get(this.current),p=s?.pages.get(s.active);
  return {id:s?.id,page:p?.id,visible:this.control.getVisible(),depart:!!this.fading,epoch:s?.epoch,name:s?.name,state:s?.state,reason:s?.reason,dialog:p?.dialog,recording:this.host.engine.recorders.has(p?.id),
   motion:this.host.store.prefs.motion,offset:this.controlOffset,notice:this.scopedNotice(s)};
 }
 endFade(){clearTimeout(this.fadeTimer);this.fading='';this.lastOverlay='';this.sync()}
 layout(){
  if(this.disposed||!this.ready||this.win.isDestroyed())return;
  const [width,height]=this.win.getContentSize(),prefs=this.host.store.prefs;
  this.layoutSwitcher(width,height);
  const spaces=this.visibleSpaces(),s=this.broker.spaces.get(this.current),p=s?.pages.get(s.active);
  const x=prefs.vertical?Math.min(218,Math.floor(width*.24)):0;
  const top=82+(prefs.bookmarksBar?31:0);
  const rect={x,y:top,width:Math.max(250,width-x-(this.sidebar?Math.min(358,Math.max(285,Math.floor(width*.33))):0)),height:Math.max(60,height-top)};
  const show=!!p&&!!p.url&&!this.panel&&!this.drawer&&!this.welcome&&!p.error&&!this.activeMenu;
  const visibleIds=new Set(spaces.flatMap(item=>[...item.pages.keys()]));
  for(const [key,view] of this.hosted)if(!visibleIds.has(key)){try{this.win.contentView.removeChildView(view)}catch{}this.hosted.delete(key)}
  for(const key of visibleIds){
   const view=this.host.engine.views.get(key);if(!view||view.webContents.isDestroyed())continue;
   if(this.hosted.get(key)!==view){const old=this.hosted.get(key);if(old)try{this.win.contentView.removeChildView(old)}catch{}this.win.contentView.addChildView(view,0);this.hosted.set(key,view);view.setVisible(true)}
   const active=show&&key===p?.id;
   const target=active?rect:{...rect,x:width+80,y:0};
   const b=view.getBounds();if(b.x!==target.x||b.y!==target.y||b.width!==target.width||b.height!==target.height)view.setBounds(target);
  }
  const overlay=show&&s&&!s.personal&&!terminal.has(s.state);
  // Native children used to disappear before the renderer could paint a
  // finish transition. Wait for the same view's natural fade completion.
  // Cancellation, verification, Space changes and reduced motion win.
  const mayFade=show&&s?.state==='finished'&&prefs.motion&&this.lastOverlay===s.id;
  if(mayFade&&!this.fading){
   this.fading=s.id;
   this.fadeTimer=setTimeout(()=>this.endFade(),1000);
  }else if(!mayFade){
   clearTimeout(this.fadeTimer);this.fading='';this.lastOverlay=overlay?s.id:'';
  }
  this.control.setVisible(!!overlay||!!this.fading);
  if(overlay||this.fading){
   let bounds=rect;
   if(s.state==='manual'&&!p.dialog){
    const w=Math.min(512,rect.width),h=Math.min(104,rect.height);
    const left=Math.max(0,Math.min(rect.width-w,Math.floor((rect.width-w)/2)+this.controlOffset.x)),y=Math.max(0,Math.min(rect.height-h,rect.height-h-8+this.controlOffset.y));
    bounds={x:rect.x+left,y:rect.y+y,width:w,height:h};
   }
   this.control.setBounds(bounds);
  }else if(this.control.getBounds().width){
   // Clear the last exposed rectangle; Windows UIA can otherwise report a
   // hidden native child as still on screen after cancellation.
   this.control.setBounds({x:0,y:0,width:0,height:0});
  }
 }
 async previews(){
  if(this.disposed||this.previewBusy||(!this.peeking&&this.panel!=='overview'))return;
  this.previewBusy=true;this.layout();
  try{
   const jobs=this.visibleSpaces().filter(s=>!s.personal&&s.state==='running'&&s.scopes.includes('capture'));
   const render=async()=>{
    while(jobs.length&&!this.disposed&&(this.peeking||this.panel==='overview')){
     const s=jobs.shift(),p=s.pages.get(s.active);if(!p||p.openedBy==='user'||!this.broker.canSee(s,p))continue;
     const epoch=s.epoch,doc=p.doc;
     const valid=()=>!this.disposed&&(this.peeking||this.panel==='overview')&&s.state==='running'&&s.epoch===epoch&&s.windowId===this.id&&s.active===p.id&&p.doc===doc;
     // Only retry a read of an unready rendering surface, never a user action.
     for(let n=0;n<3&&valid();n++){
      let preview;
      try{preview=await this.host.engine.preview(s,p)}
      catch(e){if(!['CAPTURE_FAILED','UNOBSERVABLE'].includes(e.code))break}
      if(preview&&valid()){this.broker.thumbnails.set(p.id,preview);this.host.notify();break}
      if(n<2&&valid())await new Promise(done=>setTimeout(done,(n+1)*240));
     }
    }
   };
   await Promise.all([render(),render()]);
  }finally{this.previewBusy=false;this.host.notify()}
 }
 sync(){
  if(!this.ready||this.disposed||this.win.isDestroyed())return;
  this.layout();
  if(this.manager&&!this.manager.isDestroyed()){
   if(this.broker.spaces.get(this.current)?.guest)this.closeProfiles();
   else this.manager.webContents.send('oe:state',this.managerState());
  }
  this.win.webContents.send('oe:state',this.state());this.control.webContents.send('oe:state',this.controlState());
  if(this.peeking&&this.peekReady&&!this.switcher.webContents.isDestroyed())this.switcher.webContents.send('oe:state',this.switcherState());
 }
}
module.exports={Shell};
