'use strict';
const {run}=require('./native-driver.cjs'),fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {sleep}=require('../packages/policy/index.cjs'),verify=require('../tools/inputs.cjs').verify;
const report={build:verify().manifest,started:new Date().toISOString(),status:'running',scope:'Open Ego Windows native test windows, synthetic local content only; no vendor comparison.',tests:[],screenshots:[]};
const save=()=>fs.writeFileSync(path.join(__dirname,'../reports/tab-consent.json'),JSON.stringify(report,null,2));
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

 const current=async()=>{const x=await state();return x.spaces.find(y=>y.id===x.current)};
 const selected=async()=>{const space=await current();return space.pages.find(p=>p.id===space.active)};
 const button=async sel=>{
  await wait(()=>evaluate(sel=>!!document.querySelector(sel),sel));await nativeClick(wc,sel);
 };
 const first=await current();let task;
 await test('W19 Personal pages are private; an individual user page is explicitly shared, revoked and invalidated on route change',async()=>{
  task=await invoke('demoTask',{mode:'library',foreground:true});await wait(async()=> (await state()).current===task);
  await invoke('take');await invoke('newTab');await invoke('navigate',{text:base+'/reader'});
  const p=await selected();a.equal(p.openedBy,'user');a.equal(p.readShared,false);
  const fresh={spaceId:task,page:p.id,epoch:(await current()).epoch,document:p.document,route:p.route,approve:true,confirm:true};
  await a.rejects(invoke('shareUserPage',fresh),/WRONG_WINDOW/);
  await invoke('task');await button('.sharePage');
  await wait(()=>evaluate(()=>!!document.querySelector('.confirmShare')));
  a.equal((await selected()).readShared,false);await sleep(500);await evaluate(async()=>{document.querySelector('.confirmShare').scrollIntoView({block:'center'});await document.fonts.ready;return true});await sleep(400);await snap('35-user-page');
  await button('.confirmShare');await wait(async()=> (await selected()).readShared===true);
  await button('.sharePage');await button('.confirmShare');await wait(async()=> (await selected()).readShared===false);
  await button('.sharePage');await button('.confirmShare');await wait(async()=> (await selected()).readShared===true);
  const guest=locate('/reader');await guest.executeJavaScript("history.pushState({},'', '/reader#changed');true");
  await wait(async()=>!(await selected()).readShared);
  await a.rejects(invoke('shareUserPage',fresh),/STALE_PAGE/);
  await invoke('drawerClose');await invoke('resume');await wait(async()=> (await current()).status==='running');
  a.notEqual((await current()).active,p.id);a.equal((await current()).pages.find(x=>x.id===p.id).readShared,false);
  await invoke('finish',{keep:[]});const remainder=await current();a.equal(remainder.pages.length,1);a.equal(remainder.pages[0].id,p.id);
  await invoke('switchSpace',{spaceId:first.id});
  return {startPrivate:true,confirmed:true,revoked:true,routeInvalidates:true,staleBlocked:true,unsharedPageKept:true};
 });
 await test('W20 Window-to-window transfer: existing view, unsaved edits, activation and one-time token',async()=>{
  await invoke('newTab');await invoke('navigate',{text:base+'/lab'});const moving=await selected();
  const page=locate('/lab');
  const stamp=await page.executeJavaScript("document.getElementById('text').value='保留编辑';sessionStorage.setItem('tab-move','kept');performance.timeOrigin");
  await invoke('newWindow');
  const target=await wait(()=>require('electron').BrowserWindow.getAllWindows().find(x=>x!==win&&x.webContents.getURL().endsWith('/index.html')));
  const run=(f,...args)=>target.webContents.executeJavaScript('('+f.toString()+')(...'+JSON.stringify(args)+')',true);
  const other=()=>run(()=>window.openEgo.invoke('initial'));
  await wait(()=>run(()=>!!document.querySelector('.tabs .tab')),150000);
  const remote=await other();a.equal(remote.spaces[0].profile,first.profile);
  const transfer=await evaluate(id=>{
   const source=document.querySelector('[data-tab="'+id+'"]');const drag=new DataTransfer();window.crossTest=drag;
   source.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:drag}));
   return Object.fromEntries([...drag.types].map(k=>[k,drag.getData(k)]));
  },moving.id);a.equal(transfer['application/x-oe-tab'],moving.id);a.match(transfer['application/x-oe-transfer'],/^[a-f0-9-]{36}$/);
  await sleep(180);
  await run(data=>{
   const target=document.querySelector('.tabs .tab'),drag=new DataTransfer();
   for(const [k,v] of Object.entries(data))drag.setData(k,v);
   for(const type of ['dragover','drop'])target.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:drag}));
   return true;
  },transfer);
  await wait(async()=> (await other()).spaces.find(s=>s.id===remote.current)?.active===moving.id);
  a.equal((await current()).pages.some(p=>p.id===moving.id),false);
  a.equal(target.contentView.children.some(v=>v.webContents===page),true);
  a.equal(win.contentView.children.some(v=>v.webContents===page),false);
  a.deepEqual(await page.executeJavaScript("[document.getElementById('text').value,sessionStorage.getItem('tab-move'),performance.timeOrigin]"),['保留编辑','kept',stamp]);
  const stale={sourcePage:moving.id,token:transfer['application/x-oe-transfer'],index:0,pin:false};
  await a.rejects(run(args=>window.openEgo.invoke('dropWindowTab',args),stale),/STALE_PAGE/);
  target.close();await wait(async()=> (await state()).spaces.some(x=>x.id===remote.current));
  return {realWindows:2,sameNativePage:true,unsavedEdit:true,historyStampSame:true,replayBlocked:true,gesture:'synthetic DragEvents and test bridge between OS windows'};
 });
 await test('W21 Cross-profile and task window guards refuse opening a transfer from a task',async()=>{
  await invoke('switchSpace',{spaceId:task});const p=await selected();
  await a.rejects(invoke('beginWindowTab',{token:require('node:crypto').randomUUID(),page:p.id,document:p.document}),/TASK_ISOLATION/);
  await invoke('switchSpace',{spaceId:first.id});await a.rejects(invoke('dropWindowTab',{token:require('node:crypto').randomUUID(),sourcePage:p.id}),/STALE_PAGE/);
  const item=(await invoke('profile',{action:'add',values:{name:'另一个资料',avatar:'B',color:'#134180'}})).at(-1);
  await invoke('useProfile',{id:item.id});const other=await current();a.notEqual(first.profile,other.profile);
  await a.rejects(invoke('moveToSpace',{target:first.id,page:other.active}),/TASK_ISOLATION/);
  return {unregisteredTokenRefused:true,taskDragRefused:true,differentProfileRefused:true};
 });
 await test('W22 Session-local placeholders, per-group colors, active tab shadow and draggable URL tail',async()=>{
  const newSpace=await invoke('newSpace',{name:''});a.equal((await current()).id,newSpace);a.match((await current()).name,/^Space [0-9]+$/);
  await invoke('navigate',{text:base+'/lab'});const p=await selected();await invoke('groupTab',{group:'笔记',color:2,page:p.id});
  await invoke('newTab');const next=await selected();await invoke('groupTab',{group:'笔记',color:4,page:next.id});
  a.equal((await current()).pages.every(x=>x.group==='笔记'&&x.groupColor===4),true);
  await invoke('switchTab',{page:p.id});
  await wait(()=>evaluate(id=>document.querySelector('.tab.active')?.dataset.tab===id&&!!document.querySelector('.groupMarker')&&!!document.querySelector('.omni .dragTail'),p.id));
  await sleep(300);
  const result=await evaluate(()=>({tone:getComputedStyle(document.querySelector('.groupMarker')).getPropertyValue('--group-color'),shadow:getComputedStyle(document.querySelector('.tab.active')).boxShadow!=='none',tail:getComputedStyle(document.querySelector('.dragTail')).webkitAppRegion,width:document.querySelector('.dragTail').offsetWidth}));
  a.equal(result.tone,'#ae468a');a.equal(result.shadow,true);a.equal(result.tail,'drag');a.ok(result.width>0);
  await snap('36-tab-chrome');return result;
 });
 await test('W23 Vertical pinned grid, cropped shadow guard, last-row reach, arrow and enter',async()=>{
  await invoke('newSpace',{name:'固定标签'});await invoke('settingsUpdate',{values:{vertical:true}});
  for(let n=0;n<8;n++){
   await invoke('newTab');if(n===0||n===7)await invoke('navigate',{text:base+'/reader'});
   await invoke('pinTab',{page:(await selected()).id});
  }
  const rail=()=>evaluate(()=>{
   const box=document.querySelector('.vertical .tabs'),r=box?.getBoundingClientRect(),items=[...document.querySelectorAll('.vertical .tabs>.pinned')];
   if(!r||items.length!==8)return;
   const points=items.map(e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height,tab:e.dataset.tab,
    hit:e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)),inside:b.right<=r.right&&b.bottom<=r.bottom}});
   const first=points[0],rows=[...new Set(points.map(x=>x.y))];
   return {rows:rows.length,width:r.width,cols:points.filter(x=>x.y===first.y).length,firstInset:first.x-r.x,
    allVisible:points.every(x=>x.hit&&x.inside&&x.w>=35),row2:points.find(x=>x.y===rows[1])?.tab,
    noHorizontal:box.scrollWidth<=box.clientWidth,shadow:getComputedStyle(items[0]).boxShadow!=='none'};
  });
  const old=win.getContentSize(),cases=[];
  for(const [width,height] of [[1160,760],[820,610]]){
   win.setContentSize(width,height);await sleep(400);const facts=await wait(rail);a.ok(facts.rows>=2&&facts.cols>=3&&facts.firstInset>=7&&facts.allVisible&&facts.noHorizontal&&facts.shadow);
   cases.push({width,rows:facts.rows,columns:facts.cols,inset:facts.firstInset});if(width===820)await snap('37-pinned-rail');
  }
  const target=(await rail()).row2;
  await evaluate(()=>{document.querySelector('.vertical .tab.pinned').focus()});
  const key=async code=>{wc.sendInputEvent({type:'keyDown',keyCode:code});wc.sendInputEvent({type:'keyUp',keyCode:code});await sleep(130)};
  await key('Down');await wait(()=>evaluate(id=>document.activeElement?.dataset.tab===id,target));a.notEqual((await current()).active,target);
  await key('Enter');await wait(async()=> (await current()).active===target);
  await invoke('settingsUpdate',{values:{vertical:false}});win.setContentSize(...old);
  return {cases,keyboardActivated:true,visiblePins:8};
 });
 await test('W24 Add or import, symbol choice, no implicit import and correct destination',async()=>{
  await invoke('settingsUpdate',{values:{profileWindow:false}});await invoke('profiles');
  await wait(()=>evaluate(()=>!!document.querySelector('.profileSection.local .addImport')));
  a.ok(await evaluate(()=>!document.querySelector('.profileSection.paired')));
  const before=(await state()).profiles.length;
  await button('.profileSection.local .addImport');await button('.newProfile');await button('.symbol[aria-label="头像 ♬"]');
  a.ok(await evaluate(()=>document.querySelector('.symbol[aria-pressed=true]')?.textContent==='♬'&&document.querySelector('.avatarInput').value==='♬'));
  a.equal((await state()).profiles.length,before);await invoke('drawerClose');await invoke('profiles');
  await button('.profileSection.local .addImport');await wait(()=>evaluate(()=>!!document.querySelector('#profile-import')));
  const destination=(await current()).profile;
  await sleep(280);await snap('38-add-or-import');
  const count=(await state()).bookmarks.length;await button('#profile-import');
  await wait(async()=> (await state()).drawer==='bookmarks');a.equal((await current()).profile,destination);
  a.equal((await state()).bookmarks.length,count);a.equal((await state()).profiles.length,before);a.ok(!(await state()).preview);
  await invoke('drawerClose');return {selectedSymbol:true,correctProfile:true,writes:0,noEmptyGroup:true};
 });
 a.equal(verify().manifest,report.build);a.deepEqual(t.errors,[]);
 report.status='passed';report.passed=report.total=report.tests.length;report.completed=new Date().toISOString();save();
},200000);