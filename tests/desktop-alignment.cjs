'use strict';
const {run}=require('./native-driver.cjs'),fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {sleep}=require('../packages/policy/index.cjs'),verify=require('../tools/inputs.cjs').verify;
const report={build:verify().manifest,started:new Date().toISOString(),status:'running',scope:'Open Ego Windows native test windows, synthetic local content only; no vendor comparison.',tests:[],screenshots:[]};
const save=()=>fs.writeFileSync(path.join(__dirname,'../reports/desktop-alignment.json'),JSON.stringify(report,null,2));
async function test(name,job){
 try{const proof=await job();report.tests.push({name,pass:true,proof});console.log('PASS',name,proof);save()}
 catch(e){report.tests.push({name,pass:false,error:String(e.message).slice(0,300)});report.status='failed';save();throw e}
}
run(async t=>{
 const {invoke,state,evaluate,nativeClick,wc,locate,wait,win}=t;
 wc.setBackgroundThrottling(false);(await wait(()=>locate('/controls.html'),20000)).setBackgroundThrottling(false);
 const home=(await state()).current,base=(await state()).base;
 const snap=async name=>{await t.snap(name);report.screenshots.push(name)};
 await invoke('settingsUpdate',{values:{theme:'light',motion:true}});
 const ctl=()=>locate('/controls.html'),current=()=>state().then(x=>x.spaces.find(s=>s.id===x.current));
 const menu=()=>locate('/switcher.html'),layer=sender=>win.contentView.children.find(x=>x.webContents===sender);
 const status=()=>ctl().executeJavaScript("document.body.dataset.state");
 const hover=async()=>{
  await wait(()=>evaluate(()=>!!document.querySelector('.app #spaces')));await sleep(180);
  const pos=await evaluate(()=>{const b=document.querySelector('#spaces'),r=b.getBoundingClientRect(),x=Math.floor(r.left+r.width/2),y=Math.floor(r.top+r.height/2);if(!b.contains(document.elementFromPoint(x,y)))throw Error('Hover hit test failed');return {x,y}});
  wc.sendInputEvent({type:'mouseMove',x:48,y:14});await sleep(65);
  const begin=Date.now();wc.sendInputEvent({type:'mouseMove',...pos});
  await wait(()=>menu()&&layer(menu())?.getVisible());await wait(()=>menu().executeJavaScript("document.querySelectorAll('.pick').length>0"));
  return Date.now()-begin;
 };
 const live=await invoke('demoTask',{mode:'library'});await invoke('switchSpace',{spaceId:home});
 const waiting=await invoke('demoTask',{mode:'verify'});await invoke('switchSpace',{spaceId:home});
 const finished=await invoke('demoTask',{mode:'lab',foreground:true});
 await wait(async()=>await status()==='running');
 await test('W01 • rendered sweep, live vignette and terminal fade before detachment',async()=>{
  const control=ctl();
  await control.executeJavaScript("window.aligned=[];for(const k of ['animationstart','animationend'])document.addEventListener(k,e=>{if(['sweep','depart'].includes(e.animationName))window.aligned.push([e.animationName,e.type,Math.round(e.elapsedTime*1000)])},true)");
  const reduced=await control.executeJavaScript("matchMedia('(prefers-reduced-motion:reduce)').matches");
  await invoke('switchSpace',{spaceId:home});await wait(async()=>await status()==='personal');await sleep(250);await invoke('switchSpace',{spaceId:finished});
  await wait(async()=>await status()==='running');
  if(!reduced)await wait(()=>control.executeJavaScript("window.aligned.some(e=>e[0]==='sweep'&&e[1]==='animationend')"));
  const vignette=await control.executeJavaScript("getComputedStyle(document.getElementById('shield'),'::before').backgroundImage.includes('linear-gradient')");
  a.equal(vignette,true);await invoke('finish');
  await wait(()=>!layer(control).getVisible());a.equal((await current()).status,'finished');
  const events=await control.executeJavaScript("window.aligned");
  if(!reduced){a.ok(events.some(e=>e[0]==='sweep'&&e[2]===560));a.ok(events.some(e=>e[0]==='depart'&&e[1]==='animationstart'));a.ok(events.some(e=>e[0]==='depart'&&e[1]==='animationend'&&e[2]===185))}
  return {events,vignette,reduced,hiddenAfterFinish:true};
 });
 await invoke('switchSpace',{spaceId:home});
 await test('W02 • delayed hover, independent groups, preview privacy and stable rows',async()=>{
  const latency=await hover();a.ok(latency>=180);
  const m=menu();
  const value=await m.executeJavaScript("(()=>{window.firstRow=document.querySelector('.pick');return [...document.querySelectorAll('.row')].map(e=>({key:e.dataset.id,header:e.closest('section').querySelector('h3').textContent,private:!e.querySelector('img').getAttribute('src')}))})()");
  a.deepEqual(value.map(v=>v.key),[waiting,finished,live,home]);a.ok(value.filter(x=>x.key!==live).every(x=>x.private));
  await m.executeJavaScript("window.openEgo.invoke('initial').then(x=>window.openEgo.invoke('peekHold',{generation:x.generation}))");
  await sleep(160);
  a.equal(await m.executeJavaScript("window.firstRow===document.querySelector('.pick')"),true);
  await a.rejects(m.executeJavaScript("window.openEgo.invoke('pair')"),/INVALID_COMMAND/);
  const b=layer(m).getBounds(),[width,height]=win.getContentSize();
  a.ok(b.x>=0&&b.y>=0&&b.x+b.width<=width&&b.y+b.height<=height);a.equal((await state()).current,home);
  await snap('25-switcher');
  await nativeClick(m,'#section-0 .pick');await wait(async()=> (await state()).current===waiting);
  a.equal(layer(m).getVisible(),false);a.equal((await current()).status,'waiting');
  return {latency,sections:value.map(x=>x.header),sameFirstRow:true,protectedPreviewsHidden:true,unprivileged:true,bounds:b};
 });
 await test('W03 • cleanup cannot close current, pinned, waiting or human pages',async()=>{
  const extra=await invoke('demoTask',{mode:'library',foreground:true});
  await invoke('finish',{keep:[]});await invoke('switchSpace',{spaceId:home});
  await invoke('pinSpace',{spaceId:extra});a.deepEqual((await state()).cleanIds,[]);
  await invoke('pinSpace',{spaceId:extra});a.deepEqual((await state()).cleanIds,[extra]);
  await a.rejects(invoke('clearDone',{ids:[extra,waiting]}),/CONFIRM_REQUIRED/);
  await invoke('overview');await wait(()=>evaluate(()=>!!document.querySelector('#clean-done')));
  await nativeClick(wc,'#clean-done');await wait(()=>evaluate(()=>!!document.querySelector('[role=dialog]')));
  await nativeClick(wc,'.miniDialog .danger');
  await wait(async()=> !(await state()).spaces.some(x=>x.id===extra));
  a.deepEqual(new Set((await state()).spaces.map(x=>x.id)),new Set([home,live,finished,waiting]));
  await invoke('escape');return {safeExcluded:4,actuallyClosed:1,changedSelectionRefused:true};
 });
 const key=(keyCode,modifiers=['control'])=>{for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode,modifiers})};
 const active=async()=>{const item=await current();return item.pages.find(p=>p.id===item.active)};
 const findTab=id=>'[data-tab="'+id+'"]';
 const mouse=async(id,button='left',modifiers=[])=>{
  const point=await evaluate(sel=>{const e=document.querySelector(sel);if(!e)return null;const b=e.getBoundingClientRect();return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}},findTab(id));
  a.ok(point);wc.sendInputEvent({type:'mouseMove',...point});
  for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,...point,button,modifiers,clickCount:1});
  await sleep(130)
 };
 await test('W04 • pinned tab unloads via keyboard, middle button and menu; stable identity, new native process surface',async()=>{
  const url=base+'/lab?private=never-restore-me';await invoke('navigate',{text:url});
  const pinned=(await active()).id;await invoke('pinTab',{page:pinned});
  await invoke('newTab');const other=(await active()).id;await invoke('switchTab',{page:pinned});
  await wait(()=>evaluate(()=>!!document.querySelector('.tab.pinned.active')));
  const surface=await wait(()=>locate('?private=never-restore-me')),oldId=surface.id;
  key('W');await wait(async()=> (await current()).active===other);
  await wait(()=>surface.isDestroyed());const unloaded=(await current()).pages.find(p=>p.id===pinned);
  a.ok(unloaded.suspended&&unloaded.pinned);a.equal(unloaded.url,base+'/lab');
  const awaken=async()=>{
   await wait(()=>evaluate(()=>!!document.querySelector('.pinned.asleep')));
   await nativeClick(wc,'.pinned.asleep');await wait(async()=>{const p=await active();return p.id===pinned&&!p.suspended&&!p.loading});
   await wait(()=>evaluate(()=>!!document.querySelector('.pinned.active')));
  };
  await awaken();const restored=await wait(()=>require('electron').webContents.getAllWebContents().find(w=>w.getURL()===base+'/lab'&&w.id!==oldId));
  await mouse(pinned,'middle');await wait(()=>restored.isDestroyed());a.equal((await current()).active,other);
  await awaken();await mouse(pinned,'right');await wait(()=>evaluate(()=>!!document.querySelector('.tabPopup')));
  await nativeClick(wc,'.tabPopup > button:last-child');await wait(async()=> (await current()).active===other);
  await awaken();a.equal((await current()).pages.length,2);
  await snap('26-reopened');
  return {newSurface:true,methods:['Ctrl+W','middle','menu'],fallbackToAdjacent:true,sameTab:true,queryNotRestored:true};
 });
 await test('W05 • native Ctrl selection and sanitised copy, keyboard override and inspection fallback',async()=>{
  const [first,other]=(await current()).pages.map(p=>p.id);
  await invoke('switchTab',{page:other});await invoke('navigate',{text:base+'/?pref=never-copy'});
  await wait(()=>evaluate(()=>!!document.querySelector('.tab.active:not(.pinned)')));
  await mouse(first,'left',['control']);await wait(()=>evaluate(()=>document.querySelectorAll('.tab.multi').length===2));
  key('C',['control','shift']);await wait(async()=> (await state()).toast.includes('已复制 2 个链接'));
  const count=await invoke('copyLinks',{pages:[other,first]});a.equal(count,2);a.equal((await state()).copiedDigest,require('../packages/policy/index.cjs').digest(base+'/lab\r\n'+base+'/'));
  await a.rejects(invoke('copyLinks',{pages:[first,'not-this-space']}),/STALE_PAGE/);
  await invoke('settingsUpdate',{values:{copyShortcut:'Ctrl+Alt+C'}});key('C',['control','shift']);
  await wait(async()=> (await state()).drawer==='inspect');await invoke('drawerClose');
  await invoke('settingsUpdate',{values:{copyShortcut:'Ctrl+Shift+C'}});
  return {selected:2,inspectorRestored:true,clipboard:'private QA sink, OS clipboard unchanged',staleRejected:true};
 });
 await test('W06 • move personal tab with session, disallow TaskSpace, drag ordering and close-last policy',async()=>{
  const page=await active(),target=await invoke('newSpace',{name:'笔记'});
  await invoke('switchSpace',{spaceId:home});
  await a.rejects(invoke('moveToSpace',{target:live,page:page.id}),/TASK_ISOLATION/);
  const real=await wait(()=>locate('?pref=never-copy'));const oldId=real.id;
  await invoke('moveToSpace',{target,page:page.id});
  a.equal((await current()).id,target);a.equal((await active()).id,page.id);a.equal(real.id,oldId);
  await invoke('overview');await wait(()=>evaluate(()=>document.querySelectorAll('article.card').length===5));
  await evaluate((from,to)=>{
    const transfer=new DataTransfer(),el=document.querySelector('[data-space="'+from+'"]'),target=document.querySelector('[data-space="'+to+'"]');
    for(const [receiver,type] of [[el,'dragstart'],[target,'dragover'],[target,'drop'],[el,'dragend']])receiver.dispatchEvent(new DragEvent(type,{dataTransfer:transfer,bubbles:true,cancelable:true}));
  },target,home);
  await wait(async()=> (await state()).spaces[0].id===target);
  await invoke('escape');await invoke('closeTab',{page:page.id});await invoke('closeTab');await wait(async()=> (await state()).panel==='overview');
  await invoke('escape');await invoke('settingsUpdate',{values:{lastTab:'blank'}});await invoke('closeTab');a.equal((await state()).panel,'');
  a.equal((await current()).pages.length,1);a.equal((await active()).hasUrl,false);
  return {sameNativeView:true,taskDenied:true,order:'drag events',lastTab:['overview','blank']};
 });
 const {dialog,BrowserWindow,nativeImage}=require('electron');
 const chooseFixture=async(filename,payload,job)=>{
  const file=path.join(t.qa,filename);fs.writeFileSync(file,payload,{flag:'wx'});
  const old=dialog.showOpenDialog;let requests=0;
  try{dialog.showOpenDialog=async()=>{requests++;return {canceled:false,filePaths:[file]}};
   await job();a.equal(requests,1);
  }finally{dialog.showOpenDialog=old}
 };
 await test('W07 • native manager boundary, profile reorder and opt-in avatar re-encoding',async()=>{
  await invoke('settingsUpdate',{values:{profileWindow:true}});
  const profiles=await invoke('profile',{action:'add',values:{name:'研发',avatar:'研',color:'#164CA6'}});
  const id=profiles.find(x=>x.name==='研发').id;
  await invoke('profiles');const manager=await wait(()=>BrowserWindow.getAllWindows().find(x=>x.getParentWindow()===win&&x.webContents.getURL().endsWith('/index.html')));
  const m=manager.webContents,js=code=>m.executeJavaScript(code,true);
  await wait(()=>js("document.querySelectorAll('.managerWindow .profileRow').length===2"));
  const minimal=await js("window.openEgo.invoke('initial')");
  a.ok(minimal.manager&&!minimal.history&&!minimal.requests&&!minimal.clients&&!minimal.bookmarks);
  await a.rejects(js("window.openEgo.invoke('newTab')"),/INVALID_COMMAND/);
  await js("(()=>{const [a,b]=document.querySelectorAll('.profileRow'),d=new DataTransfer();for(const [el,type] of [[b,'dragstart'],[a,'dragover'],[a,'drop'],[b,'dragend']])el.dispatchEvent(new DragEvent(type,{dataTransfer:d,bubbles:true,cancelable:true}));return true})()");
  await wait(async()=> (await state()).profiles[0].id===id);await wait(async()=>await js("document.querySelector('.profileRow').dataset.profile")===id);
  // The source card moves to its final grid cell over 200 ms. Click
  // the actual settled target, not the position of a moving sibling.
  await wait(()=>js("(()=>{const card=document.querySelector('.profileRow');const b=card.querySelector('.profileTools .soft'),r=b.getBoundingClientRect();return card.getAnimations().every(x=>x.playState!=='running')&&b.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))})()"));
  const bytes=Buffer.alloc(120*80*4);for(let i=0;i<bytes.length;i+=4){bytes[i]=166;bytes[i+1]=76;bytes[i+2]=22;bytes[i+3]=255}
  const data=Buffer.concat([nativeImage.createFromBitmap(bytes,{width:120,height:80}).toPNG(),Buffer.from('not-profile-metadata')]);
  await chooseFixture('profile.png',data,async()=>{
   await nativeClick(m,'[data-profile="'+id+'"] .profileTools .soft');await wait(()=>js("!!document.querySelector('#select-photo')"));
   await nativeClick(m,'#select-photo');await wait(()=>js("!!document.querySelector('.photoEdit img')"));
   a.equal((await state()).profiles[0].photo,undefined);
   await wait(()=>js("(()=>{const b=document.querySelector('.pane.padded button.primary');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()"));
   await nativeClick(m,'.pane.padded button.primary');await wait(async()=> !!(await state()).profiles[0].photo);
  });
  const photo=(await state()).profiles[0].photo,decoded=Buffer.from(photo.split(',')[1],'base64');
  a.equal(decoded.includes(Buffer.from('not-profile-metadata')),false);
  a.deepEqual(nativeImage.createFromBuffer(decoded).getSize(),{width:72,height:72});
  await a.rejects(js("window.openEgo.invoke('profile',{action:'edit',values:{name:'研发',id:'"+id+"',photoTicket:'fake'}})"),/BAD_PHOTO/);
  await sleep(330);const img=await m.capturePage();a.ok(!img.isEmpty());fs.writeFileSync(path.join(__dirname,'../reports/ui/27-profile-manager.png'),img.toPNG());
  report.screenshots.push('27-profile-manager');
  await nativeClick(m,'[aria-label="关闭面板"]');await wait(()=>manager.isDestroyed());
  await invoke('settingsUpdate',{values:{profileWindow:false}});
  return {nativeManager:true,isolatedData:true,unauthorizedActionDenied:true,dragWithinList:true,avatar:'72x72 PNG; metadata omitted',dialog:'injected QA picker with synthetic fixture'};
 });
 await test('W08 • Chromium and Firefox backup, preview replacement, cancellation, commit and undo',async()=>{
  const value={roots:{bookmark_bar:{name:'资料夹',children:[{name:'文档',url:base+'/docs?never-retain=true'},{name:'禁用',url:'javascript:alert(1)'},{name:'重复',url:base+'/docs'}]}}};
  await invoke('bookmarks');await wait(()=>evaluate(()=>!!document.querySelector('[aria-label="书签"]')));
  await chooseFixture('Bookmarks',JSON.stringify(value),async()=>{
   const v=await invoke('importBookmarks');a.equal(v.count,1);a.equal(v.dropped,2);a.equal(v.items[0].folder,'资料夹');
   a.equal((await state()).bookmarks.length,0);
   await wait(()=>evaluate(()=>document.querySelector('.dialog')?.textContent.includes('Chromium 书签')));
   await snap('28-migration');await nativeClick(wc,'.dialog .pane.padded button.primary');
   await wait(async()=> (await state()).bookmarks.length===1);const item=(await state()).bookmarks[0];
   a.equal(item.url,base+'/docs');a.equal(item.folder,'资料夹');
   await a.rejects(invoke('importCommit',{ticket:v.ticket}),/NO_PREVIEW/);
  });
  a.equal(await invoke('undoImport'),1);a.equal((await state()).bookmarks.length,0);
  const {sample,asBlock}=require('./firefox-backup.cjs');
  const backup=asBlock(sample(base+'/firefox'),true);
  const replacement=async filename=>chooseFixture(filename,backup,async()=>{
   const v=await invoke('importBookmarks');
   a.deepEqual([v.format,v.count,v.dropped,v.items[0].folder],['Firefox 书签 · JSONLZ4',1,2,'Firefox 书签栏 › 学习']);
   await wait(()=>evaluate(()=>document.querySelector('.dialog')?.textContent.includes('Firefox 书签 · JSONLZ4')));
   a.equal((await state()).bookmarks.length,0);
  });
  await replacement('bookmarks-2026-12-12_1_test.jsonlz4');
  const first=(await state()).preview.ticket;
  await chooseFixture('bookmarks-2026-12-13.jsonlz4',backup.subarray(0,20),async()=>{
   await a.rejects(invoke('importBookmarks'),/BAD_FIREFOX_BOOKMARKS/);
   await a.rejects(invoke('importCommit',{ticket:first}),/NO_PREVIEW/);
   a.ok(!(await state()).preview);a.equal((await state()).bookmarks.length,0);
  });
  await replacement('bookmarks-2026-12-14.jsonlz4');
  const replacementTicket=(await state()).preview.ticket;
  const previousPicker=dialog.showOpenDialog;
  try{
   dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]});
   await invoke('importBookmarks');await a.rejects(invoke('importCommit',{ticket:replacementTicket}),/NO_PREVIEW/);
   a.ok(!(await state()).preview);a.equal((await state()).bookmarks.length,0);
  }finally{dialog.showOpenDialog=previousPicker}
  const oldPicker=dialog.showOpenDialog;
  let deferred;
  try{
   dialog.showOpenDialog=()=>new Promise(resolve=>{deferred=resolve});
   const pending=invoke('importBookmarks');pending.catch(()=>{});
   await wait(()=>!!deferred);await invoke('importCancel');
   deferred({canceled:false,filePaths:[path.join(t.qa,'bookmarks-2026-12-14.jsonlz4')]});
   await a.rejects(pending,/NO_PREVIEW/);a.ok(!(await state()).preview);
   a.equal((await state()).bookmarks.length,0);
  }finally{dialog.showOpenDialog=oldPicker}
  await replacement('bookmarks-2026-12-15.jsonlz4');
  await nativeClick(wc,'.dialog .pane.padded button.primary');
  await wait(async()=> (await state()).bookmarks.length===1);
  const book=(await state()).bookmarks[0];
  a.equal(book.folder,'Firefox 书签栏 › 学习');a.equal(book.url,base+'/firefox');
  a.equal(await invoke('undoImport'),1);a.equal((await state()).bookmarks.length,0);
  await invoke('drawerClose');return {imported:1,rejected:2,replayDenied:true,rolledBack:1,
   firefoxJSONLZ4:true,compressedImported:1,compressedDropped:2,compressedUndone:1,malformedReplacementDenied:true,
   cancelledReplacementRevoked:true,latePickerIgnored:true,fixturePicker:true};
 });
 await test('W09 • separate history preview, explicit selection and undo do not alter normal visits',async()=>{
  const old=(await state()).history.length;
  await invoke('bookmarks');
  const value={'Browser History':[{title:'资料',url:base+'/archive?no=secrets',time_usec:Date.now()*1000}]};
  await chooseFixture('History.json',JSON.stringify(value),async()=>{
   const v=await invoke('importBookmarks',{history:true});a.equal(v.count,0);a.equal(v.historyCount,1);
   await wait(()=>evaluate(()=>!!document.querySelector('[aria-label="确认导入历史"]')));
   a.equal(await evaluate(()=>document.querySelector('.dialog .pane.padded button.primary').disabled),true);
   await nativeClick(wc,'[aria-label="确认导入历史"]');await nativeClick(wc,'.dialog .pane.padded button.primary');
   await wait(async()=> (await state()).history.length===old+1);
   const record=(await state()).history.find(r=>r.url===base+'/archive');a.ok(record);
   a.equal(await invoke('undoImport'),1);a.equal((await state()).history.length,old);
  });
  await invoke('drawerClose');return {defaultOff:true,confirmed:1,undoRetainedEarlierVisits:true};
 });
 a.equal(verify().manifest,report.build);a.deepEqual(t.errors,[]);
 report.status='passed';report.passed=report.total=report.tests.length;report.completed=new Date().toISOString();save();
},200000);