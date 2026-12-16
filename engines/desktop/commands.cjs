'use strict';
const {clipboard,dialog,nativeTheme,shell,session}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const {check,fault,id,shortText,digest,origin,web,cleanUrl,redact,safeError}=require('../../packages/policy/index.cjs');
const {seal,unseal}=require('../../packages/storage/index.cjs');
const firefox=require('../../packages/storage/firefox-bookmarks.cjs');
const {terminal}=require('../../packages/broker/index.cjs');
const {Client,TaskSpace}=require('../../packages/sdk/index.cjs');
const recipes=require('../../packages/workflow/library.cjs'),workflow=require('../../packages/workflow/index.cjs'),{Conversation}=require('../../packages/assistant/conversation.cjs');
function resolveInput(text,prefs){
 const raw=shortText(text,3000);check(raw,'URL_REQUIRED');
 // Resolve host:port before treating the prefix as a custom URL scheme.
 // Otherwise bare IPv4 and domain names with a port are rejected as schemes.
 if(/^(?:\[[0-9a-f:]+\]|localhost|[\w\u0080-\uffff.-]+\.[a-z\u0080-\uffff]{2,}|(?:\d+\.){3}\d+)(?::\d+)?(?:[/?#]\S*)?$/i.test(raw)){
  const local=/^(?:localhost|\[::1\]|127(?:\.\d+){3})(?=[:/?#]|$)/i.test(raw);
  return web((local?'http://':'https://')+raw).href;
 }
 if(/^[a-z][\w+.-]*:/i.test(raw))return web(raw).href;
 const engines={bing:'https://www.bing.com/search?q=',google:'https://www.google.com/search?q=',duckduckgo:'https://duckduckgo.com/?q=',baidu:'https://www.baidu.com/s?wd='};
 return engines[prefs.search]+encodeURIComponent(raw);
}
async function exportData(w,name,payload){
 const chosen=await dialog.showSaveDialog(w.win,{title:'导出本地数据',defaultPath:name});
 if(chosen.canceled)return false;
 const data=typeof payload==='string'?payload:JSON.stringify(payload,null,2);
 fs.writeFileSync(chosen.filePath,data,{flag:'wx',encoding:'utf8'});w.notice('已保存 '+path.basename(chosen.filePath));return true;
}
async function dispatch(host,w,op,a={},role='shell'){
 const {engine,broker,store,site,pipe}=host,win=w.win;
 const current=broker.spaces.get(w.current);
 if(op==='initial')return role==='manager'?w.managerState():role==='switcher'?w.switcherState():role==='controls'?w.controlState():w.state();
 if(role==='manager'&&op==='drawerClose'){w.closeProfiles();return}
 if(op==='fadeDone'){if(role==='controls'&&current?.state==='finished'&&current.id===w.fading&&a.spaceId===current.id&&a.epoch===current.epoch)w.endFade();return}
 // Ignore late overlay messages, including stop, when its view has been
 // hidden, detached or superseded. The finish callback is handled above.
 if(role==='controls')check(w.control?.getVisible()&&!w.fading&&current&&!current.personal&&!terminal.has(current.state)&&
  current.id===a.spaceId&&current.active===a.page&&current.epoch===a.epoch,'CONTROL_LOST');
 if(op==='peekOpen'){check(role==='shell'&&Number.isFinite(a.anchor),'INVALID_COMMAND');await w.peek(a.anchor);if(a.keyboard&&w.peeking&&w.switcher){w.switcher.webContents.focus();w.switcher.webContents.send('oe:key','first')}return}
 if(op==='peekHold'){clearTimeout(w.hideTimer);if(role==='shell')w.preparePeek();return}
 if(op==='peekLeave'){w.leavePeek();return}
 if(op==='peekClose'){w.hidePeek();return}
 if(!['pinSpace','dragControl'].includes(op))w.hidePeek();
 if(w.privateWindow||current?.guest){
  check(!['welcome','newTask','demoTask','pair','decide','unpair','profile','profilePhoto','vault','vaultAction','useProfile','recovery','defaultBrowser','flowSave','flowDelete','flowRun','flowLearning','settingsUpdate','requests','profiles','audit','workflow','taskCreate','chatSend','chatPreview','chatStop','chatClear','chatBackup','chatRestore','sidebar','models','themeManager','readerExtension','themes'].includes(op),'GUEST_RESTRICTED');
 }
 if(w.drawer==='vault'&&!['vaultAction','vault','peekHold','peekLeave','windowMax'].includes(op))host.vault?.lock(current?.profile);
 if(op==='vault'){check(current?.personal&&store.prefs.vaultEnabled&&host.vault,'VAULT_DISABLED');w.drawer='vault';w.activeMenu=false;return}
 if(op==='vaultAction')return require('./account.cjs').account(host,w,current,a);
 if(op==='profiles'&&store.prefs.profileWindow){w.drawer='';w.activeMenu=false;await w.profileManager();return}
 if(op==='windowMin'){win.minimize();return}
 if(op==='windowMax'){win.isMaximized()?win.unmaximize():win.maximize();return}
 if(op==='windowClose'){win.close();return}
 if(op==='quit'){host.app.quit();return}
 if(op==='fullscreen'){win.setFullScreen(!win.isFullScreen());return}
 if(op==='newWindow'||op==='guestWindow'){await host.newWindow({guest:op==='guestWindow'||host.guest});return}
 if(op==='welcome'){store.updatePrefs({firstRun:false,diagnostics:!!a.diagnostics,history:a.history!==false,suggestions:a.suggestions!==false});w.welcome=false;if(a.import)w.drawer='bookmarks';return}
 if(op==='overlay'){w.activeMenu=!!a.open;return}
 if(op==='escape'){
  if(w.drawer)w.drawer='';else if(w.panel)w.panel='';else if(win.isFullScreen())win.setFullScreen(false);
  w.activeMenu=false;return;
 }
 const s=broker.getSpace(a.spaceId||w.current);check(s.windowId===w.id,'WRONG_WINDOW');
 const p=s.pages.get(a.page||s.active);
 const active=()=>{check(p&&s.active===p.id&&s.id===w.current,'STALE_PAGE');return p};
 const takeIfNeeded=()=>{if(!s.personal&&!terminal.has(s.state)&&s.state!=='manual')broker.manual(s)};
 const choose=space=>{if(w.current!==space.id){host.importPreviews.delete(w.id);w.importRequest=null;w.insertSelection=null}if(space.guest)w.sidebar=false;if(w.sidebar&&host.chats.has(space.id))host.chats.get(space.id).unread=0;w.current=space.id;broker.active=space.id;w.drawer='';w.panel='';w.activeMenu=false;w.controlOffset={x:0,y:0};w.latestResult=null};
 const fresh=()=>{check(!a.epoch||a.epoch===s.epoch,'CONTROL_LOST');if(role==='controls')check(a.spaceId===w.current&&a.epoch===s.epoch,'CONTROL_LOST')};
 const authorizedProfile=()=>{check(!s.guest&&broker.profile(s.profile),'GUEST_RESTRICTED');return s.profile};
 const navigate=async(raw,extra=false)=>{
  const url=resolveInput(raw,store.prefs);check(engine.permitted(url,s),'ORIGIN_DENIED');
  takeIfNeeded();w.drawer='';w.activeMenu=false;w.panel='';
  if(extra||!p)await broker.newPage(s,{url,activate:true,openedBy:'user'});
  else await engine.navigate(s,active(),url);
 };
 const create=async({name='',profile,guest=false}={})=>{
  const space=broker.addSpace({name,profile:profile||(!s.guest?s.profile:'default'),guest:guest||host.guest||w.privateWindow});
  space.windowId=w.id;await broker.newPage(space,{openedBy:'user',activate:true});choose(space);return space;
 };
 const createTask=async opts=>{
  const url=web(opts.url).href;check(!site||site.origins.includes(origin(url)),'DEMO_ONLY');
  const allowed=site?site.origins:[origin(url)],profile=authorizedProfile();
  const grant=broker.addSpace({name:opts.name||new URL(url).hostname,profile,personal:false,owner:'local-ui',allowed,identity:opts.identity||'',
   capabilities:opts.capabilities||['read','navigate','interact','capture','files']});
  grant.windowId=w.id;let page;
  try{page=await broker.newPage(grant,{url})}catch(e){broker.cancel(grant,'OPEN_FAILED');throw e}
  if(!w.disposed&&w.current===s.id){w.drawer='';w.activeMenu=false;if(opts.foreground)choose(grant);else{w.panel='overview';w.previews()}}
  return {grant,page};
 };
 if(['overview','toggleOverview'].includes(op)){
  if(role==='controls')fresh();
  w.activeMenu=false;w.drawer='';w.panel=w.panel==='overview'&&op==='toggleOverview'?'':'overview';w.previews();return;
 }
 if(['settings','bookmarks','downloads','history','profiles','audit','workflow','task','requests','files','permissions','review','shortcuts','reading','inspect','taskCreate','spaceCreate','themes'].includes(op)){
  w.drawer=op;w.activeMenu=false;return;
 }
 if(op==='drawerClose'){w.drawer='';w.activeMenu=false;return}
 if(role==='switcher'&&['removeSpace','pinSpace','detachSpace'].includes(op))check(s.epoch===a.expectedEpoch,'CONTROL_LOST');
 if(op==='clearDone'){
  const clean=w.eligibleDone(),ids=clean.map(x=>x.id).sort();
  check(Array.isArray(a.ids)&&ids.length>0&&ids.join('|')===[...a.ids].sort().join('|'),'CONFIRM_REQUIRED');
  let removed=0;
  for(const item of clean)if(w.eligibleDone().includes(item)){await broker.removeSpace(item);removed++}
  w.notice('已清理 '+removed+' 个已完成空间');return removed;
 }
 if(op==='switchSpace'){choose(s);return}
 if(op==='newSpace'){return (await create(a)).id}
 if(op==='reorderSpace'){broker.reorderSpace(s,broker.getSpace(a.target));return}
 if(op==='beginWindowTab'){
   check(role==='shell'&&s.personal&&!s.guest&&p&&p.openedBy==='user'&&!p.transition&&!p.suspended&&w.current===s.id&&a.document===p.doc,'TASK_ISOLATION');
   check(typeof a.token==='string'&&/^[0-9a-f-]{36}$/i.test(a.token),'BAD_ARGUMENT');
   host.tabTransfer={win:w.id,from:s.id,page:p.id,doc:p.doc,token:a.token,until:Date.now()+15000};return true;
  }
  if(op==='endWindowTab'){
   const x=host.tabTransfer;
   if(!x||x.win!==w.id||x.token!==a.token||x.page!==a.page)return;
   // Drag end and drop come from different renderer processes. Give an
   // already-sent drop priority over the detach fallback, and consume once.
   setTimeout(()=>{
    if(host.tabTransfer!==x)return;host.tabTransfer=null;
    if(!a.outside||w.disposed||w.current!==x.from||Date.now()>x.until||s?.pages.get(x.page)?.doc!==x.doc)return;
    dispatch(host,w,'detachTab',{page:x.page,spaceId:x.from},'shell').then(host.notify,()=>{});
   },170);return;
  }
  if(op==='dropWindowTab'){
   const x=host.tabTransfer;
   check(role==='shell'&&x&&x.token===a.token&&x.page===a.sourcePage&&x.until>Date.now()&&x.win!==w.id,'STALE_PAGE');
   host.tabTransfer=null;
   const source=[...host.windows].find(item=>item.id===x.win),from=broker.getSpace(x.from),item=from.pages.get(x.page);
   check(w.current===s.id&&!w.disposed&&source&&!source.disposed&&source.current===from.id&&from.windowId===source.id&&item?.doc===x.doc,'WRONG_WINDOW');
   check(s.personal&&from.personal&&!s.guest&&!from.guest&&s.profile===from.profile,'TASK_ISOLATION');
   await broker.movePersonalTab(from,s,item);
   source.layout();w.layout();
   if(!w.disposed&&w.current===s.id)await dispatch(host,w,'moveTab',{spaceId:s.id,page:item.id,index:a.index,pin:!!a.pin},'shell');
   return item.id;
  }
  if(op==='moveToSpace'){
  const to=broker.getSpace(a.target);check(w.current===s.id&&to.windowId===w.id&&p,'WRONG_WINDOW');
  await broker.movePersonalTab(s,to,p);choose(to);return p.id;
 }
 if(op==='pinSpace'){s.pinned=!s.pinned;broker.change(s,'space.pinned');return}
 if(op==='renameSpace'){const name=shortText(a.name,60);check(name,'NAME_REQUIRED');s.name=name;s.autoName=false;broker.change(s,'space.renamed');return}
 if(op==='removeSpace'){
  check(!s.pinned,'SPACE_PINNED');check(w.visibleSpaces().length>1,'LAST_SPACE');
  if(!terminal.has(s.state)&&(!s.personal||[...s.pages.values()].some(p=>p.url)))check(a.confirm===s.name,'CONFIRM_REQUIRED');
  const fallback=w.visibleSpaces().find(x=>x.id!==s.id);await broker.removeSpace(s);
  if(w.current===s.id)choose(fallback);return;
 }
 if(op==='detachSpace'){
  check(w.visibleSpaces().length>1,'LAST_SPACE');const fallback=w.visibleSpaces().find(x=>x.id!==s.id);
  if(w.current===s.id)choose(fallback);
  for(const page of s.pages.values()){const view=w.hosted.get(page.id);if(view){win.contentView.removeChildView(view);w.hosted.delete(page.id)}}
  await host.newWindow({existing:s});return;
 }
 if(op==='newTask'){
  const granted=await createTask({url:a.url,name:shortText(a.name,64),foreground:!!a.foreground,capabilities:a.capabilities||['read','navigate','interact']});return granted.grant.id;
 }
 if(op==='demoTask'){
  check(site,'DEMO_ONLY');const target=a.mode==='verify'?'/verify':a.mode==='lab'?'/lab':'/';
  const name=(a.mode==='verify'?'人工确认演练':a.mode==='lab'?'网页交互演练':'核对团队资料')+' '+(broker.spaces.size);
  const {grant,page}=await createTask({url:site.base+target,name,foreground:!!a.foreground,identity:'demo-team'});
  if(a.mode==='verify')broker.waitHuman(grant,'HUMAN_REQUIRED',page);
  return grant.id;
 }
 if(op==='shareUserPage'){fresh();check(w.current===s.id&&role==='shell'&&w.drawer==='task','WRONG_WINDOW');return broker.shareUserPage(s,p,a)}
  if(op==='take'){fresh();broker.manual(s);choose(s);return}
 if(op==='resume'){fresh();await broker.resume(s);w.notice('已重新核对页面，Agent 可以继续');return}
 if(op==='stop'){fresh();broker.cancel(s,'CANCELLED');w.notice('任务已停止，原标签页已保留');return}
 if(op==='finish'){fresh();await broker.finish(s,a.keep??(p?[p.label]:[]));w.drawer='';return}
 if(op==='approveAction'){fresh();broker.approveAction(s,!!a.approve);w.drawer='';return}
 if(op==='dragControl'){fresh();w.controlOffset={x:Math.round(Math.max(-1000,Math.min(1000,a.x||0))),y:Math.round(Math.min(0,Math.max(-1000,a.y||0)))};return}
 if(op==='dismissDialog'||op==='acceptDialog'){fresh();await engine.dialog(s,active(),op==='acceptDialog',true);return}
 if(op==='pair'){check(!host.guest,'GUEST_RESTRICTED');return pipe.issue(authorizedProfile())}
 if(op==='unpair'){pipe.revoke(a.client);return}
 if(op==='decide'){await broker.decide(a.ticket,!!a.approve);w.drawer='';return}
 if(op==='newTab'){takeIfNeeded();await broker.newPage(s,{openedBy:'user',activate:true});choose(s);return}
 const activatePage=async page=>{
  check(page,'PAGE_NOT_FOUND');
  const ticket=w.tabTicket=id('select_'),current=w.current;
  await broker.awaken(s,page);
  if(w.disposed||w.tabTicket!==ticket||w.current!==current||s.windowId!==w.id||s.pages.get(page.id)!==page)return;
  s.active=page.id;choose(s);
 };
 if(op==='switchTab')return activatePage(p);
 if(op==='nextTab'||op==='previousTab'){
  const keys=[...s.pages.keys()];if(keys.length)return activatePage(s.pages.get(keys[(keys.indexOf(s.active)+(op==='nextTab'?1:-1)+keys.length)%keys.length]));return;
 }
 if(op==='closeTab'){
  check(p&&!p.transition,'PAGE_NOT_FOUND');
  if(p.pinned){
   if(!s.personal||p.openedBy!=='user'){w.notice('先取消固定再关闭任务标签页');return}
   if(await broker.suspendPin(s,p))w.notice('已卸载固定标签，点击可重新打开');return;
  }
  const wasLast=s.personal&&w.current===s.id&&!broker.nextLive(s,p)&&!p.suspended;
  takeIfNeeded();await broker.dropPage(s,p,{human:true});
  if(wasLast&&!w.disposed&&w.current===s.id&&!w.panel&&!w.drawer){
   if(store.prefs.lastTab==='window'&&w.visibleSpaces().length===1)win.close();
   else if(store.prefs.lastTab!=='blank'){w.panel='overview';w.previews()}
  }return;
 }
 if(op==='pinTab'||op==='groupTab'||op==='moveTab'){
  check(p&&!p.transition,'PAGE_NOT_FOUND');if(op==='pinTab')p.pinned=!p.pinned;
  else if(op==='moveTab'&&typeof a.pin==='boolean')p.pinned=a.pin;
  else if(op==='groupTab'){
   const group=shortText(a.group,24),existing=[...s.pages.values()].find(x=>x.group===group);
   const color=Number.isInteger(a.color)&&a.color>=0&&a.color<6?a.color:existing?.groupColor||0;
   p.group=group;p.groupColor=group?color:0;
   if(group)for(const item of s.pages.values())if(item.group===group)item.groupColor=color;
  }
  const rows=[...s.pages.values()].filter(x=>x!==p);
  rows.splice(op==='moveTab'?Math.max(0,Math.min(rows.length,a.index|0)):p.pinned?0:rows.length,0,p);
  rows.sort((a,b)=>Number(b.pinned)-Number(a.pinned));s.pages=new Map(rows.map(x=>[x.id,x]));broker.change(s,'tab.reorder');return;
 }
 if(op==='detachTab'){
  check(s.personal&&p&&!p.transition&&!p.suspended&&!s.guest&&p.openedBy==='user'&&w.current===s.id,'TASK_ISOLATION');
  const newWin=await host.newWindow({profile:s.profile});
  const ns=broker.getSpace(newWin.current),blank=broker.getPage(ns);
  check(!w.disposed&&!newWin.disposed&&s.windowId===w.id,'WRONG_WINDOW');
  await broker.movePersonalTab(s,ns,p);
  w.layout();newWin.layout();
  if(!blank.url&&!blank.doc&&!blank.loading&&!blank.pinned)await broker.dropPage(ns,blank,{human:true});
  return {windowId:newWin.id,spaceId:ns.id,page:p.id};
 }
 if(op==='navigate')return navigate(a.text,!!a.newTab);
 if(op==='copy'||op==='copyLinks'){
  const keys=op==='copy'?[active().id]:a.pages;
  check(w.current===s.id&&Array.isArray(keys)&&keys.length>0&&keys.length<=150&&keys.every(key=>s.pages.has(key)),'STALE_PAGE');
  const lines=[...s.pages.values()].filter(x=>keys.includes(x.id)&&origin(x.url)).map(x=>cleanUrl(x.url));
  check(lines.length,'URL_REQUIRED');const text=lines.join('\r\n');
  if(host.qa&&!host.interceptClipboard)w.qaCopied=text;else clipboard.writeText(text);
  w.notice(lines.length===1?'已复制地址（不含查询串）':'已复制 '+lines.length+' 个链接（不含查询串）');return lines.length;
 }
 if(op==='dropText'){
  check(current===s&&s.personal&&typeof a.text==='string'&&a.text.length<=3000&&!/[\u0000-\u001f]/.test(a.text),'INVALID_URL');
  return navigate(a.text,true);
 }
 if(op==='bookmark'||op==='readLater'){
  const page=active(),profile=authorizedProfile();check(page.url,'URL_REQUIRED');
  const kind=op==='bookmark'?'bookmark':'reading',url=cleanUrl(page.url);
  if(store.list(kind,profile).some(r=>r.url===url)){store.remove(kind,profile,url);w.notice('已移除')}
  else{store.remember(kind,profile,page.url,page.title);w.notice(kind==='bookmark'?'已加入书签':'已加入阅读清单')}return;
 }
 if(['back','forward','reload','stopLoading','devtools','zoomIn','zoomOut','zoomReset'].includes(op)){
  if(!p?.url)return;takeIfNeeded();const wc=engine.wc(active());
  if(op==='back'&&wc.navigationHistory.canGoBack())wc.navigationHistory.goBack();
  else if(op==='forward'&&wc.navigationHistory.canGoForward())wc.navigationHistory.goForward();
  else if(op==='reload'){p.error='';wc.reload()}else if(op==='stopLoading')wc.stop();
  else if(op==='devtools'){if(host.qa)throw fault('QA_NO_EXTERNAL_WINDOWS');wc.toggleDevTools()}
  else if(op.startsWith('zoom')){p.zoom=op==='zoomReset'?1:Math.max(.5,Math.min(2,Math.round((p.zoom+(op==='zoomIn'?.1:-.1))*10)/10));wc.setZoomFactor(p.zoom);w.notice('缩放 '+Math.round(p.zoom*100)+'%')}
  return;
 }
 if(op==='settingsUpdate'){
  const prefs=store.updatePrefs(a.values||{});
  if(!prefs.vaultEnabled){
   host.vault?.lockAll();
   for(const other of host.windows)if(other.drawer==='vault')other.drawer='';
  }
  nativeTheme.themeSource=prefs.theme;host.updateTray();return prefs;
 }
 if(op==='profilePhoto'){
  check(!s.guest&&w.current===s.id&&(role==='manager'||w.drawer==='profiles'),'GUEST_RESTRICTED');
  const subject=a.profile;check(subject==='new'||broker.profile(subject),'PROFILE_NOT_FOUND');
  const chosen=await dialog.showOpenDialog(role==='manager'?w.manager:win,{title:'选择头像（最多 2 MiB）',properties:['openFile'],filters:[{name:'PNG / JPEG / WebP',extensions:['png','jpg','jpeg','webp']}]});
  if(chosen.canceled)return;
  check(!w.disposed&&w.current===s.id&&(role==='manager'?w.manager&&!w.manager.isDestroyed():w.drawer==='profiles'),'WRONG_WINDOW');
  const photo=require('./avatar.cjs').readPhoto(chosen.filePaths[0]),ticket=id('photo_');
  w.pendingPhoto={ticket,photo,subject,role,space:w.current,until:Date.now()+300000};return {photo,ticket};
 }
 if(op==='profile'){
  check(!host.guest,'GUEST_RESTRICTED');const {action}=a,values={...a.values};delete values.photo;
  if(action==='add'||action==='edit'){
   if(values.photoTicket){
    const pending=w.pendingPhoto;
    check(pending&&pending.space===w.current&&pending.subject===(action==='add'?'new':values.id)&&pending.role===role&&pending.until>Date.now()&&pending.ticket===values.photoTicket,'BAD_PHOTO');
    values.photo=pending.photo;
   }else if(values.clearPhoto)values.photo='';
  }
  check(!store.pendingDeletion.has(values?.id),'PROFILE_IN_USE');
  if(action==='remove'){
   const item=broker.profile(values.id);check(item&&item.name===values.confirm&&values.id!=='default','CONFIRM_PROFILE');
   check(![...broker.spaces.values()].some(x=>x.profile===values.id),'PROFILE_IN_USE');
   host.vault?.lock(values.id);store.pendingDeletion.add(values.id);
   try{
    engine.reader?.unload(values.id);const ses=session.fromPartition('persist:oe-'+values.id);await ses.clearStorageData();await ses.clearCache();
    for(const [win,v] of host.importPreviews)if(v.profile===values.id)host.importPreviews.delete(win);
    host.restores=host.restores.filter(r=>r.profile!==values.id);
    return store.profile(action,values);
   }finally{store.pendingDeletion.delete(values.id)}
  }
  const changed=store.profile(action,values);if(values.photoTicket)w.pendingPhoto=null;return changed;
 }
 if(op==='useProfile'){
  const profile=broker.profile(a.id);check(profile,'PROFILE_NOT_FOUND');check(!(a.openImport&&a.openVault),'BAD_ARGUMENT');
  const same=(a.openImport||a.openVault)&&s.personal&&!s.guest&&s.profile===a.id&&w.current===s.id;
  const target=same?s:await create({profile:a.id,name:profile.name+' · 空间'});
  check(target.personal&&!target.guest&&target.profile===a.id&&w.current===target.id,'WRONG_WINDOW');
  if(role==='manager')w.closeProfiles();
  if(a.openVault&&store.prefs.vaultEnabled&&host.vault)w.drawer='vault';
  if(a.openImport===true){w.activeMenu=false;w.drawer='bookmarks'}
  return;
 }
 if(op==='readerExtension'){
  check(authorizedProfile()===s.profile&&s.personal&&engine.reader&&w.current===s.id&&w.drawer==='themes','TASK_ISOLATION');
  if(['enable','remove','update','rollback'].includes(a.action))check(a.confirm===true,'CONFIRM_REQUIRED');
  const out=await engine.reader.change(s,engine.sessionFor(s),a.action);
  w.notice(out.loaded?'扩展已启用，重新加载本机文章后生效':'扩展未运行，已打开的文章可手动刷新');return out;
 }
 if(op==='themeManager'){
  const profile=authorizedProfile(),key='styles:'+profile,manager=require('../../packages/storage/themes.cjs');
  let action=a.action,value=a.id;
  if(action==='sample'){action='install';value=JSON.stringify(manager.example)}
  else if(action==='install'){
   const pick=await dialog.showOpenDialog(win,{title:'选择主题 manifest.json（只读取颜色，不运行脚本）',properties:['openFile'],filters:[{name:'主题清单',extensions:['json']}]});
   if(pick.canceled)return;const file=pick.filePaths[0],stat=fs.lstatSync(file);
   check(!stat.isSymbolicLink()&&stat.isFile()&&stat.size<=32768,'BAD_THEME');
   value=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
  }
  check(authorizedProfile()===profile&&w.current===s.id,'WRONG_WINDOW');
  store.set(key,manager.update(store.get(key,[]),action,value));if(action==='install')w.notice('已导入主题，你可以选择启用');
  return true;
 }
 if(op==='exportProfile'){
  const data=store.exportProfile(authorizedProfile());
  return a.password?exportData(w,'open-ego-profile.oe',seal(data,a.password)):exportData(w,'open-ego-profile.json',data);
 }
 if(op==='collectionDelete'){
  check(['bookmark','history','reading'].includes(a.kind),'INVALID_COLLECTION');
  check(a.url||a.confirm===true,'CONFIRM_REQUIRED');store.remove(a.kind,authorizedProfile(),a.url);return;
 }
 if(op==='exportBookmarks'){
  const all=store.list('bookmark',authorizedProfile(),'',5000);
  return a.password?exportData(w,'bookmarks.oe',seal(all,a.password)):exportData(w,'bookmarks.json',all);
 }
 if(op==='importBookmarks'){
  const profile=authorizedProfile(),kind=a.history?'history':'bookmark';
  check(!a.history||store.prefs.history,'HISTORY_OFF');
  // Choosing a replacement file revokes the current preview immediately.
  // A cancel, invalid file or late picker must not revive an older ticket.
  const activeRequest=Symbol('import');w.importRequest=activeRequest;
  host.importPreviews.delete(w.id);host.notify();
  const pick=await dialog.showOpenDialog(win,{title:a.history?'选择本人导出的浏览历史 JSON（仅保留时间范围内的记录）':'选择浏览器导出的书签或加密备份',properties:['openFile'],filters:[{name:'Bookmark files',extensions:a.history?['json']:['html','htm','json','jsonlz4','oe','*']}]});
  check(w.importRequest===activeRequest,'NO_PREVIEW');w.importRequest=null;
  if(pick.canceled)return;
  check(w.current===s.id&&!w.disposed&&authorizedProfile()===profile,'WRONG_WINDOW');
  const file=pick.filePaths[0],compressed=firefox.isBackup(path.basename(file),kind);
  const stat=fs.lstatSync(file);
  check(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=6*1024*1024,'IMPORT_TOO_LARGE');
  const bytes=fs.readFileSync(file);
  const data=compressed?firefox.bookmarkBackup(bytes):bytes.toString('utf8').replace(/^\uFEFF/,'');
  const parsed=store.importPreview(data.startsWith('OE1.')?JSON.stringify(unseal(data,a.password||'')):data,profile,kind);
  if(compressed){check(parsed.format==='Firefox 书签','BAD_FIREFOX_BOOKMARKS');parsed.format+=' · JSONLZ4'}
  const summary={ticket:id('preview_'),count:parsed.items.length,dropped:parsed.dropped,items:parsed.items.slice(0,6),reading:parsed.reading?.slice(0,6)||[],
   format:parsed.format||(parsed.portable?'Open Ego 资料':'书签'),historyCount:parsed.history?.length||0,history:parsed.history?.slice(0,6)||[],readingCount:parsed.reading?.length||0,changes:parsed.changes||[],portable:!!parsed.portable};
  host.importPreviews.set(w.id,{profile,parsed,summary});return summary;
 }
 if(op==='importCommit'){
  const item=host.importPreviews.get(w.id);check(item?.profile===authorizedProfile()&&item.summary.ticket===a.ticket&&w.current===s.id,'NO_PREVIEW');
  const result=store.importCommit(item.parsed,item.profile,a);host.importPreviews.delete(w.id);nativeTheme.themeSource=store.prefs.theme;
  w.notice('已导入：书签 '+result.bookmarks+'，阅读清单 '+result.reading+'，偏好 '+result.appearance+'，历史 '+result.history);return result;
 }
 if(op==='importCancel'){w.importRequest=null;host.importPreviews.delete(w.id);return}
 if(op==='undoImport'){const count=store.undoImport(authorizedProfile());nativeTheme.themeSource=store.prefs.theme;w.notice('已撤回 '+count+' 项');return count}
 if(op==='revokePermission'){
  const key='permissions:'+authorizedProfile();store.set(key,store.get(key,[]).filter(r=>r.origin!==a.origin||r.permission!==a.permission));return;
 }
 if(op==='clearSite'){
  const site=origin(a.origin);check(site&&a.confirm===site,'CONFIRM_REQUIRED');authorizedProfile();
  check(![...broker.spaces.values()].some(x=>x.profile===s.profile&&!x.personal&&!terminal.has(x.state)),'PROFILE_IN_USE');
  await engine.sessionFor(s).clearStorageData({origin:site,storages:['localstorage','indexdb','serviceworkers','cachestorage']});
  w.notice('该来源的站点存储已清理，不涉及其他浏览器');return;
 }
 if(op==='defaultBrowser'){check(!host.qa,'QA_NO_EXTERNAL_WINDOWS');return shell.openExternal('ms-settings:defaultapps')}
 if(op==='recovery'){
  const available=host.restores.filter(r=>r.personal&&broker.profile(r.profile));
  if(a.restore)for(const item of available){
   const restored=await create(item),blank=broker.getPage(restored);restored.pinned=!!item.pinned;
   for(const row of item.pages){
    if(!origin(row.url)||!engine.permitted(row.url,restored)||row.url.includes('/[redacted]'))continue;
    const asleep=row.suspended&&row.pinned;
    const page=await broker.newPage(restored,{url:asleep?'':row.url,openedBy:'user',activate:!asleep});page.group=shortText(row.group||'',24);page.groupColor=Number.isInteger(row.groupColor)&&row.groupColor>=0&&row.groupColor<6?row.groupColor:0;page.pinned=row.pinned;
    if(asleep){page.url=row.url;page.title=row.title;await broker.suspendPin(restored,page)}
   }
   if(broker.nextLive(restored,blank))await broker.dropPage(restored,blank,{human:true});
  }
  host.restores=[];w.notice(a.restore?'已恢复个人标签；不会恢复或重放任务':'本次不恢复历史窗口');return;
 }
 if(op==='fileApprove'){
  check(!s.personal&&s.scopes.includes('files')&&s.state==='running','FILE_DENIED');
  const page=active();const site=origin(page.url);check(s.origins.includes(site),'ORIGIN_DENIED');
  const epoch=s.epoch;const pick=await dialog.showOpenDialog(win,{title:'仅授权给 '+site+'，两分钟内单次有效',properties:['openFile','multiSelections']});
  if(pick.canceled)return;broker.checkControl(s,epoch,'files');check(origin(page.url)===site,'ORIGIN_CHANGED');
  w.pendingFiles=await engine.files.approve(pick.filePaths,s,page,site);w.pendingFor=page.id;return;
 }
 if(op==='artifact'){
  const entry=engine.files.get(a.id,s);
  if(a.action==='save'){const dest=await host.saveAs(entry);if(dest){await engine.files.save(entry,dest);w.notice('已另存并校验 SHA-256')}}
  else if(a.action==='cancel')entry.cancel?.();
  else if(a.action==='delete')engine.files.delete(entry);
  else if(a.action==='reveal'){check(entry.status==='completed','DOWNLOAD_NOT_READY');shell.showItemInFolder(entry.path)}
  else throw fault('INVALID_COMMAND');return;
 }
 if(op==='runBuiltin'){
  check(!s.personal&&s.state==='running','CONTROL_LOST');const page=active();fresh();
  const allowed=['snapshot','tables','links','title','screenshot','pdf','startRecording','stopRecording','nextPage'];
  check(allowed.includes(a.action),'INVALID_COMMAND');
  const operation=a.action==='tables'||a.action==='links'?'evaluate':a.action==='nextPage'?'click':a.action;
  if(a.action==='nextPage')check(site,'DEMO_ONLY');
  if(a.action==='startRecording'){w.drawer='';w.activeMenu=false;w.layout()}
  const result=await broker.call(s.owner,{op:operation,token:s.token,epoch:s.epoch,spaceId:s.id,page:page.id,requestId:id(),
   args:operation==='evaluate'?{extractor:a.action}:operation==='click'?{target:'#next'}:{mode:a.full?'full':'viewport',fullPage:!!a.full}});
  if(a.action==='startRecording'){w.drawer='';return}
  if(w.current!==s.id||w.disposed)return;w.latestResult={type:a.action,value:JSON.stringify(result,null,2).slice(0,30000),at:Date.now()};w.drawer='inspect';return;
 }
 if(op==='flowLearning'){
  check(a.enabled!==true||a.confirm===true,'CONFIRM_REQUIRED');
  recipes.configure(store,authorizedProfile(),a.enabled);w.notice(a.enabled?'已开启本机复用建议':'建议已关闭，使用计数已删除');return;
 }
 if(op==='flowSave'){
  const key=recipes.save(store,authorizedProfile(),a.values,a.id,a.revision);w.notice('已保存工作流');return key;
 }
 if(op==='flowDelete')return recipes.remove(store,authorizedProfile(),a.id,a.revision);
 if(op==='flowRun'){
  const profile=authorizedProfile();
  const {flow:f,proof}=recipes.prepare(store,profile,a.id,a.revision);
  const {grant,page}=await createTask({...f,foreground:true,capabilities:['read','interact','navigate']});
  const client=new Client(row=>broker.call(grant.owner,row));
  const task=new TaskSpace(client,{spaceId:grant.id,token:grant.token,ownership:{epoch:grant.epoch},name:f.name});
  try{const result=await workflow.run(f,task.page(page.label),a.params||{});recipes.record(store,profile,proof,true);if(w.current!==grant.id||w.disposed)return;w.latestResult={type:f.name,value:JSON.stringify(result,null,2).slice(0,30000),at:Date.now()};w.drawer='inspect'}
  catch(e){broker.waitHuman(grant,'WORKFLOW_STOPPED',page);recipes.record(store,profile,proof,false);throw e}return;
 }
 if(['sidebar','models','chatCopy','chatPull','chatStop','chatClear','chatPreview','chatSend','chatBackup','chatRestore'].includes(op)){
  check(w.current===s.id&&!s.guest,'WRONG_WINDOW');
  if(!host.chats.has(s.id))host.chats.set(s.id,new Conversation());
  const chat=host.chats.get(s.id);
  if(op==='sidebar'){w.sidebar=!w.sidebar;if(w.sidebar){chat.unread=0;win.webContents.focus()}else w.insertSelection=null;return}
  if(op==='chatCopy'){
   check(w.sidebar&&Number.isInteger(a.index)&&a.index>=0,'BAD_ARGUMENT');const m=chat.messages[a.index];
   check(m?.role==='assistant'&&m.content===a.expected,'STALE_PAGE');
   if(host.qa)w.qaCopied=m.content;else clipboard.writeText(m.content);w.notice('已复制回复');return true;
  }
  if(op==='chatPull'){
   const ticket=w.insertSelection;w.insertSelection=null;
   check(w.sidebar&&ticket&&ticket.id===a.id&&ticket.until>Date.now()&&ticket.space===s.id&&ticket.epoch===s.epoch&&
    ticket.page===active().id&&ticket.doc===p.doc,'STALE_PAGE');return ticket.text;
  }
  if(op==='chatStop'){chat.stop();return}
  if(op==='chatClear'){chat.clear();w.insertSelection=null;return}
  if(site&&!host.fixtureModel){
   const {EXTRACT}=require('../../packages/assistant/local.cjs');
   if(op==='chatPreview')check(a.model===EXTRACT,'DEMO_ONLY');
   else if(op==='chatSend')check(chat.quoted?.model===EXTRACT,'DEMO_ONLY');
   else check(false,'DEMO_ONLY');
  }
  if(op==='models')return chat.discover(host.fixtureModel);
  if(op==='chatPreview'){chat.previewPage=[s.epoch,p?.id,p?.doc].join(':');return chat.preview(a)}
  if(op==='chatSend'){
   check(chat.previewPage===[s.epoch,p?.id,p?.doc].join(':'),'CHAT_PREVIEW_REQUIRED');
   return chat.send(a,host.fixtureModel,host.notify,()=>w.sidebar&&!w.disposed&&w.current===s.id);
  }
  check(typeof a.password==='string'&&a.password.length>=12,'WEAK_PASSPHRASE');
  if(op==='chatBackup')return exportData(w,'open-ego-chat.oe',seal(chat.backup(),a.password));
  check(a.confirm===true,'CONFIRM_REQUIRED');
  const pick=await dialog.showOpenDialog(win,{title:'恢复到空白会话，不会发给模型',properties:['openFile'],filters:[{name:'Open Ego',extensions:['oe']}]});
  if(pick.canceled)return false;
  check(w.current===s.id&&!w.disposed&&host.chats.get(s.id)===chat,'WRONG_WINDOW');
  const file=pick.filePaths[0],stat=fs.lstatSync(file);
  check(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<6000000,'BAD_BACKUP');
  const result=chat.restore(unseal(fs.readFileSync(file,'utf8'),a.password));w.notice('已恢复 '+result.count+' 条本机会话消息');return true;
 }
 if(op==='selection'){
  check(!s.personal&&s.state==='running','AUTHORIZED_TASK_REQUIRED');
  return broker.call(s.owner,{op:'evaluate',epoch:s.epoch,token:s.token,spaceId:s.id,page:active().id,args:{extractor:'selection'}});
 }

 throw fault('UNKNOWN_COMMAND');
}
module.exports={dispatch,resolveInput};
