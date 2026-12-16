'use strict';
const {run}=require('./native-driver.cjs'),fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {connect}=require('../packages/sdk/index.cjs'),{sleep}=require('../packages/policy/index.cjs');
const {webContents,BrowserWindow}=require('electron');
const report={build:require('../tools/inputs.cjs').verify().manifest,started:new Date().toISOString(),tests:[],screenshots:[],capture:'Chromium rendered window and visible native child layers in reported z-order and DIP bounds, no desktop capture'};
const destination=path.join(__dirname,process.argv.includes('--software-rendering')?'../reports/ui-software.json':'../reports/ui-e2e.json');const save=()=>fs.writeFileSync(destination,JSON.stringify(report,null,2));
async function test(name,fn){
 console.log('UI START',name);const row={name};report.tests.push(row);let start=Date.now();try{row.evidence=await fn();row.pass=true;console.log('PASS',name)}
 catch(e){row.pass=false;row.error=e.stack?.split('\n').slice(0,8).join('\n')||String(e?.message||e).slice(0,280);console.error('FAIL',name,row.error)}
 row.ms=Date.now()-start;save();
}
run(async t=>{
 const {wc,win,evaluate,invoke,wait,state,nativeClick,locate,qa,click}=t;
 const snap=async name=>{await t.snap(name);report.screenshots.push(name)};
 const shot=async()=>{const x=await state();return x.spaces.find(s=>s.id===x.current)};
 const selected=async()=>{const s=await shot();return s.pages.find(p=>p.id===s.active)};
 const view=()=>locate('/controls.html');
 const gate=async text=>wait(()=>view().executeJavaScript('document.body.innerText.includes('+JSON.stringify(text)+')'));
 const at=async sel=>wait(()=>evaluate(q=>!!document.querySelector(q),sel));
 const clickByName=async name=>{await wait(()=>evaluate(text=>[...document.querySelectorAll('button')].some(x=>x.textContent.trim()===text),name));const result=await evaluate(text=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===text);if(!b)return false;b.click();return true},name);a.equal(result,true,'missing UI button: '+name);await sleep(130)};
 const root=(await state()).current,base=(await state()).base;report.softwareRendering=!!(await state()).software;report.windowReadyMs=t.windowReadyMs;
 await test('UI01 • native toolbar, home, light and dark theme screenshots',async()=>{
  await invoke('settingsUpdate',{values:{theme:'light'}});await snap('01-home-light');
  await invoke('settingsUpdate',{values:{theme:'dark'}});await snap('01-home-dark');
  const chrome=await evaluate(()=>({bar:document.querySelector('.top').offsetHeight,tab:document.querySelector('.tab').offsetHeight,toolbar:document.querySelector('.toolbar').offsetHeight,address:document.querySelector('.omni').offsetHeight,scrollX:document.documentElement.scrollWidth-innerWidth}));
  a.deepEqual(chrome,{bar:82,tab:34,toolbar:42,address:33,scrollX:0});return chrome;
 });
 await test('UI02 • real pointer, card grid, active state and keyboard accessibility',async()=>{
  await nativeClick(wc,'#demo-run');await wait(()=>evaluate(()=>!!document.querySelector('.card.running')),36000);await wait(async()=>!!(await state()).spaces.find(s=>s.status==='running')?.preview,26000);
  await snap('02-spaces');const measures=await evaluate(()=>({cards:document.querySelectorAll('.card').length,columns:getComputedStyle(document.querySelector('.cards')).gridTemplateColumns.split(' ').length,cardDuration:getComputedStyle(document.querySelector('.card')).animationDuration,overviewDuration:getComputedStyle(document.querySelector('.overview')).animationDuration,ring:getComputedStyle(document.querySelector('.current .thumb')).outlineWidth}));
  a.equal(measures.cards,2);a.equal(measures.columns,3);a.equal(measures.ring,'3px');
  await nativeClick(wc,'.card.running .thumb');await at('.toolbar');await gate('Agent 正在控制');await snap('03-active-dark');
  await invoke('settingsUpdate',{values:{theme:'light'}});await snap('03-active-light');
  const strip=await view().executeJavaScript("(()=>{const el=document.querySelector('.panel');const b=el.getBoundingClientRect();return {width:b.width,height:b.height,duration:getComputedStyle(el).animationDuration,bottom:innerHeight-b.bottom}})()");
  a.ok(strip.width>=400&&strip.height>=56);a.ok(strip.bottom>=20&&strip.bottom<=25);
  return {measures,strip};
 });
 await test('UI03 • screenshot / PDF / bounded visible WebM recording, verified artifact versions',async()=>{
  const current=await shot();a.equal(current.status,'running');
  await invoke('runBuiltin',{action:'screenshot'});await wait(async()=> (await state()).downloads.some(r=>r.kind==='screenshot'&&r.status==='completed'));
  await invoke('drawerClose');await invoke('runBuiltin',{action:'pdf'});await invoke('drawerClose');
  await invoke('runBuiltin',{action:'startRecording'});await gate('录制中');await snap('08-recording');await sleep(1400);
  await invoke('runBuiltin',{action:'stopRecording'});await invoke('downloads');await snap('09-downloads');
  const entries=(await state()).downloads.filter(r=>['pdf','recording','screenshot'].includes(r.kind));
  a.equal(entries.length,3);for(const r of entries){a.equal(r.status,'completed');a.ok(r.size>64);a.match(r.sha256,/^[a-f0-9]{64}$/)}
  const clip=entries.find(r=>r.kind==='recording');const file=path.join(qa,'artifacts',clip.id,clip.name);a.equal(fs.readFileSync(file).subarray(0,4).toString('hex'),'1a45dfa3');
  await invoke('drawerClose');await sleep(130);
  const held=win.contentView.children.find(v=>v.webContents?.getURL().startsWith(base)&&v.getBounds().x<win.getContentSize()[0])?.webContents;
  a.ok(held,'local demo document should be visible');
  const play=async encoded=>{
   const bytes=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));
   const video=document.createElement('video'),src=URL.createObjectURL(new Blob([bytes],{type:'video/webm'}));
   video.muted=true;video.preload='auto';video.playsInline=true;video.width=128;video.height=80;video.style.position='fixed';video.style.left='0';video.style.top='0';document.body.appendChild(video);
   const codecs=['video/webm; codecs="vp8"','audio/ogg; codecs="opus"','video/mp4; codecs="avc1.42E01E"'].map(type=>[type,video.canPlayType(type)]);
   const timeout=(ms)=>new Promise((_,reject)=>setTimeout(()=>reject(Error('media timeout')),ms));
   let stage='video';
   try{
    video.src=src;await Promise.race([video.play(),timeout(6500)]);
    const started=performance.now();while(video.currentTime<=0.02&&performance.now()-started<3000)await new Promise(r=>setTimeout(r,50));
    stage='audio';const wav=new ArrayBuffer(44+1600),view=new DataView(wav);
    const word=(at,s)=>{for(let j=0;j<s.length;j++)view.setUint8(at+j,s.charCodeAt(j))};
    word(0,'RIFF');view.setUint32(4,1636,true);word(8,'WAVE');word(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
    view.setUint32(24,8000,true);view.setUint32(28,16000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);word(36,'data');view.setUint32(40,1600,true);
    const audio=await new OfflineAudioContext(1,800,8000).decodeAudioData(wav);
    return {muted:video.muted,width:video.videoWidth,height:video.videoHeight,decoded:true,playedSeconds:video.currentTime,syntheticAudioSeconds:audio.duration,codecs};
    }catch(e){return {failed:stage,code:video.error?.code,media:video.error?.message,message:String(e?.message||e),name:e?.name,codecs}}
   finally{video.pause();video.removeAttribute('src');video.load();video.remove();URL.revokeObjectURL(src)}
  };
  // The harness is deliberately offscreen and never steals desktop focus.
  // Chromium normally parks silent playback in a background view. Only for
  // this synthetic document model foreground visibility during playback.
  const throttled=held.getBackgroundThrottling();let media;
  try{
   held.setBackgroundThrottling(false);
   await sleep(160);
   media=await held.executeJavaScript('('+play.toString()+')('+JSON.stringify(fs.readFileSync(file).toString('base64'))+')');
   media.visibility='fixture-only foreground emulation';
  }finally{held.setBackgroundThrottling(throttled)}
  a.equal(media.failed,undefined,JSON.stringify(media));a.equal(media.muted,true);a.equal(media.width,960);a.equal(media.height,600);a.ok(media.playedSeconds>.02);a.ok(media.syntheticAudioSeconds>.09);
  return {artifacts:entries.map(x=>({kind:x.kind,size:x.size,sha256:x.sha256})),media};
 });
 await test('UI14 • switching away ends recording and protects the original page',async()=>{
  const initial=await shot(),count=(await state()).downloads.filter(r=>r.kind==='recording').length;
  await invoke('runBuiltin',{action:'startRecording'});await gate('录制中');await sleep(850);
  await invoke('switchSpace',{spaceId:root});
  await wait(async()=> (await state()).downloads.filter(r=>r.kind==='recording'&&r.status==='completed').length===count+1);
  const updated=(await state()).spaces.find(s=>s.id===initial.id);
  a.equal(updated.active,initial.active);a.equal(updated.pages.some(x=>x.recording),false);
  a.equal((await state()).current,root);return {endedOnSwitch:true,samePage:true};
 });
 await test('UI04 • SDK task request, no foreground theft, challenge, same tab, handback, cancellation',async()=>{
  await invoke('switchSpace',{spaceId:root});await at('#home-search');
  const pair=await invoke('pair');const api=await connect({folder:path.join(qa,'ipc'),code:pair.code,label:'Local QA Client'});
  await evaluate(()=>{const text=document.querySelector('#home-search');text.focus();const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(text,'个人空间输入保持');text.dispatchEvent(new Event('input',{bubbles:true}));window.oeFocusChanges=0;text.addEventListener('blur',()=>window.oeFocusChanges++)});
  const grant=api.createTaskSpace({name:'核对授权资料',profile:'default',allowed:[base],url:base+'/verify',capabilities:['read','navigate','capture','interact'],timeout:18000});grant.catch(()=>{});
  await at('.request');a.equal((await state()).current,root);a.equal(await evaluate(()=>window.oeFocusChanges),0);
  await nativeClick(wc,'.request');await at('.dialog');await snap('10-permission');await clickByName('仅允许本任务');
  const task=await grant;a.equal((await state()).current,root);const p=task.page();const waiting=(await state()).spaces.find(s=>s.id===task.spaceId);
  a.equal(waiting.status,'waiting');a.equal(await evaluate(()=>document.querySelector('#home-search').value),'个人空间输入保持');
  await a.rejects(p.click('#human'),{code:'CONTROL_LOST'});
  const before=waiting.pages[0],wcBefore=locate('/verify').id;
  await nativeClick(wc,'#spaces');await at('.card.waiting');await snap('11-spaces-waiting');
  await nativeClick(wc,'.card.waiting .thumb');await gate('等待用户');await snap('04-waiting');
  await nativeClick(view(),'#take');await wait(async()=> (await shot()).status==='manual');await snap('05-manual');
  // The command resolves asynchronously in another renderer. Wait for the
  // actual transition rather than assuming the unrelated input delay is a
  // render deadline. Check its identity, bounded onset and lack of repeats.
  await view().executeJavaScript(`(()=>{
    const n=document.querySelector('#notice');if(!n.hidden)throw Error('Unexpected initial notice');
    const start=performance.now(),review=window.noticeReview={seen:0,ms:null};
    const watch=new MutationObserver(entries=>{
     for(const x of entries)if(x.oldValue!==null&&!n.hidden){
      review.seen++;review.ms??=Math.round(performance.now()-start);
     }
    });
    watch.observe(n,{attributes:true,attributeOldValue:true,attributeFilter:['hidden']});
    window.stopNoticeReview=()=>{watch.disconnect();return {...review}};
    return true;
  })()`);
  await nativeClick(view(),'#take');a.equal((await shot()).status,'manual');
  const noticeState=()=>view().executeJavaScript("({hidden:document.querySelector('#notice').hidden,text:document.querySelector('#notice').textContent,caption:document.querySelector('#state').textContent,gap:document.querySelector('#panel').getBoundingClientRect().top-document.querySelector('#notice').getBoundingClientRect().bottom})");
  const premature=await wait(async()=>{const n=await noticeState();return !n.hidden&&n},3000);a.equal(premature.hidden,false);a.equal(premature.text,'需要你完成验证');a.ok(premature.gap>=0,'Notice obscures the active controls');
  await a.rejects(p.snapshot(),{code:'CONTROL_LOST'});
  // Simulated person drives only this synthetic fixture button through native input.
  const handoffLoad=await require('./local-handback.cjs').localHandoff({original:locate('/verify'),state,nativeClick,wait,spaceId:waiting.id});
  a.equal((await shot()).status,'manual');
  a.equal((await selected()).id,before.id);a.equal(locate('/verified').id,wcBefore);
  await nativeClick(view(),'#take');await wait(async()=> (await shot()).status==='running');
  await task.waitForControl({timeout:1000});const result=await p.snapshot({mode:'full'});a.ok(result.frames[0].items.some(x=>x.name.includes('同一会话')));
  await gate('Agent 正在控制');
  const returned=await noticeState();
  const prematureNotice=await view().executeJavaScript('window.stopNoticeReview()');
  a.equal(prematureNotice.seen,1);a.ok(prematureNotice.ms>=0&&prematureNotice.ms<=3000);
  // A previous error must be cleared by the control transition itself;
  // waiting for the alert timer would hide a contradictory status.
  a.equal(returned.hidden,true,'A stale challenge alert survived manual handback');
  a.equal(returned.text,'');a.ok(!returned.caption.includes('验证'));
  await snap('06-resumed');
  await nativeClick(view(),'#stop');await wait(async()=> (await shot()).status==='cancelled');
  const final=await shot();a.equal(final.pages[0].id,before.id);await a.rejects(p.snapshot(),{code:'CONTROL_LOST'});
  const states=final.trace.filter(x=>x.op.startsWith('control.')).map(x=>x.op).reverse();
  a.deepEqual(states,['control.waiting','control.manual','control.running','control.cancelled']);
  return {states,handoffLoad,foregroundRetained:true,sameSpace:true,sameTab:true,sameNativePage:true,reobserved:true,blockedPrematureReturn:true,prematureNotice,expiredNoticeCleared:true,noticeGapDip:premature.gap,originalInputRetained:true};
 });
 await test('UI05 • tab pin, reorder, group, panel orientation, responsive and reduced motion',async()=>{
  await invoke('switchSpace',{spaceId:root});await invoke('newTab');await invoke('newTab');let s=await shot();a.equal(s.pages.length,3);
  const middle=s.pages[1].id,last=s.pages[2].id;
  await invoke('pinTab',{page:middle});await invoke('moveTab',{page:last,index:0});await invoke('groupTab',{page:last,group:'调研'});
  s=await shot();a.equal(s.pages[0].id,middle);a.equal(s.pages.find(p=>p.id===last).group,'调研');
  await invoke('switchTab',{page:middle});await at('.groupMarker');await nativeClick(wc,'.groupMarker');
  await wait(()=>evaluate(()=>document.querySelectorAll('[role=tab]').length===2));
  await nativeClick(wc,'.groupMarker');await wait(()=>evaluate(()=>document.querySelectorAll('[role=tab]').length===3));
  await invoke('switchTab',{page:last});
  await invoke('settingsUpdate',{values:{vertical:true,bookmarksBar:true,motion:false,theme:'light'}});
  await at('.vertical .tabs');await snap('12-vertical');
  await invoke('sidebar');await at('.sidebar');await snap('13-sidebar');
  await invoke('sidebar');win.setContentSize(820,600);await sleep(500);
  const narrow=await evaluate(()=>({width:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth-innerWidth,orientation:document.querySelector('.tabs').getAttribute('aria-orientation'),duration:getComputedStyle(document.querySelector('.home')).animationDuration}));
  a.equal(narrow.orientation,'vertical');a.equal(narrow.scroll,0);a.equal(narrow.duration,'0s');await snap('14-narrow');
  await invoke('overview');await at('.overview');const columns=await evaluate(()=>getComputedStyle(document.querySelector('.cards')).gridTemplateColumns.split(' ').length);a.equal(columns,2);await snap('15-narrow-spaces');
  win.setContentSize(1280,820);await invoke('escape');await invoke('settingsUpdate',{values:{vertical:false,bookmarksBar:false,motion:true,theme:'dark'}});
  await invoke('settings');await snap('07-settings');await invoke('drawerClose');
  return {narrow,columns,pinStable:true,dragCommand:true,actualDpr:await evaluate(()=>devicePixelRatio)};
 });
 await test('UI09 • local declarative extension lifecycle and contrast override',async()=>{
  await invoke('switchSpace',{spaceId:root});await invoke('settingsUpdate',{values:{theme:'light',highContrast:false}});
  await invoke('themes');await clickByName('添加示例主题');await wait(async()=> (await state()).themes.length===1);
  a.equal((await state()).themes[0].enabled,false);await clickByName('启用主题');await wait(async()=> (await state()).themes[0].enabled);
  const frame=()=>evaluate(()=>getComputedStyle(document.querySelector('.top')).backgroundColor);
  await wait(async()=>await frame()==='rgb(208, 229, 225)');await snap('18-local-theme');
  await invoke('settingsUpdate',{values:{highContrast:true}});await wait(async()=>await frame()!=='rgb(208, 229, 225)');
  await clickByName('停用主题');await clickByName('移除主题');a.equal((await state()).themes.length,0);
  await invoke('drawerClose');await invoke('settingsUpdate',{values:{highContrast:false,theme:'dark'}});
  return {localOnly:true,themeApplied:true,highContrastTakesPriority:true,removed:true};
 });
 await test('UI06 • user history, bookmark, actual navigation and a second isolated window',async()=>{
  await invoke('switchSpace',{spaceId:root});await invoke('navigate',{text:base});await wait(async()=>!!(await selected()).hasUrl);
  await invoke('bookmark');await invoke('readLater');const now=await state();a.equal(now.bookmarks.length,1);a.equal(now.reading.length,1);a.ok(now.history.length);
  await invoke('bookmarks');await snap('16-bookmarks');await invoke('drawerClose');
  await invoke('guestWindow');await untilGuest();const guestWin=BrowserWindow.getAllWindows().find(other=>other!==win);
  const data=await guestWin.webContents.executeJavaScript("window.openEgo.invoke('initial')");a.equal(data.spaces[0].guest,true);a.equal(data.history.length,0);
  a.equal(data.isGuest,true);for(const key of ['clients','profiles','workflows','requests','themes','audit','pendingFiles','bookmarks'])a.deepEqual(data[key],[]);
  a.equal(await guestWin.webContents.executeJavaScript("window.openEgo.invoke('pair').then(()=>false,e=>e.message.includes('GUEST_RESTRICTED'))"),true);
  guestWin.close();await sleep(300);a.equal((await state()).current,root);a.equal((await state()).spaces.some(s=>s.guest),false);return {bookmarks:now.bookmarks.length,history:now.history.length,reading:now.reading.length,guestSeparated:true};
  async function untilGuest(){await wait(()=>BrowserWindow.getAllWindows().length===2)}
 });
 await test('UI10 • HTML bookmarks preview, safe export, duplicate import, undo and profile separation',async()=>{
  await invoke('switchSpace',{spaceId:root});const {dialog}=require('electron');
  const oldOpen=dialog.showOpenDialog,oldSave=dialog.showSaveDialog,html=path.join(qa,'sample.html'),json=path.join(qa,'bookmarks.json');
  const sample='<DL><p><DT><A HREF="'+base+'/lab">实验室</A><DT><A HREF="'+base+'/lab">重复</A><DT><A HREF="javascript:1">拒绝</A></DL>';
  fs.writeFileSync(html,sample,{flag:'wx'});
  try{
   dialog.showOpenDialog=async()=>({canceled:false,filePaths:[html]});dialog.showSaveDialog=async()=>({canceled:false,filePath:json});
   await invoke('bookmarks');await clickByName('从文件导入');await wait(async()=>!!(await state()).preview);
   const preview=(await state()).preview;a.equal(preview.count,1);a.equal(preview.dropped,2);a.equal((await state()).bookmarks.length,1);
   await snap('19-bookmark-preview');await clickByName('确认导入');await wait(async()=> (await state()).bookmarks.length===2);
   await clickByName('导出');await wait(()=>fs.existsSync(json));a.equal(JSON.parse(fs.readFileSync(json,'utf8')).length,2);
   dialog.showOpenDialog=async()=>({canceled:false,filePaths:[json]});await clickByName('从文件导入');a.equal((await state()).preview.count,0);
   await clickByName('确认导入');a.equal((await state()).bookmarks.length,2);
   await clickByName('撤回上次导入');await wait(async()=> (await state()).bookmarks.length===1);
   a.equal(fs.readFileSync(html,'utf8'),sample);await invoke('drawerClose');
   const wf=await invoke('flowSave',{values:{name:'仅本资料可见',url:base,steps:[{op:'title'}]}}),saved=(await state()).workflows.find(x=>x.id===wf);
   await invoke('profile',{action:'add',values:{name:'蓝组',color:'#456789'}});const p=(await state()).profiles.find(x=>x.name==='蓝组');
   await invoke('useProfile',{id:p.id});a.equal((await state()).bookmarks.length,0);a.equal((await state()).workflows.length,0);await a.rejects(invoke('flowRun',{id:wf,revision:saved.revision}),/WORKFLOW_NOT_FOUND/);const other=await shot();
   await invoke('switchSpace',{spaceId:root});await invoke('removeSpace',{spaceId:other.id,confirm:other.name});
   await invoke('profile',{action:'remove',values:{id:p.id,confirm:'蓝组'}});a.equal((await state()).profiles.some(x=>x.id===p.id),false);
   await invoke('flowDelete',{id:wf,revision:saved.revision});
   return {profileWorkflowsSeparated:true,simulatedNativePicker:true,sourceUnchanged:true,added:1,dropped:2,duplicateImport:0,undoRemoved:1,profileSeparation:true};
  }finally{dialog.showOpenDialog=oldOpen;dialog.showSaveDialog=oldSave}
 });
 await test('UI11 • portable profile preview, opted-in reading and appearance, stale ticket and undo',async()=>{
  await invoke('switchSpace',{spaceId:root});const {dialog}=require('electron');
  const oldOpen=dialog.showOpenDialog,oldSave=dialog.showSaveDialog,file=path.join(qa,'portable.json');
  try{
   dialog.showSaveDialog=async()=>({canceled:false,filePath:file});await invoke('exportProfile');
   const initial=await state(),data=JSON.parse(fs.readFileSync(file,'utf8'));a.equal(data.schema,'open-ego/portable/2');a.equal(data.history,undefined);
   data.reading.push({title:'独立阅读清单示例',url:base+'/new-reading'});data.settings.motion=!initial.preferences.motion;
   data.settings.diagnostics=!initial.preferences.diagnostics;data.permissions=['ignored'];
   const sample=path.join(qa,'portable-import.json');fs.writeFileSync(sample,JSON.stringify(data),{flag:'wx'});
   dialog.showOpenDialog=async()=>({canceled:false,filePaths:[sample]});await invoke('bookmarks');await clickByName('从文件导入');
   const first=(await state()).preview;a.equal(first.readingCount,1);a.equal(first.changes.length,1);
   const read='[aria-label="导入阅读清单"]',appearance='[aria-label="导入外观"]';
   await at(appearance);a.equal(await evaluate(q=>document.querySelector(q).getAttribute('aria-checked'),read),'false');
   await clickByName('取消');a.equal((await state()).reading.length,initial.reading.length);
   await clickByName('从文件导入');const second=(await state()).preview;a.notEqual(first.ticket,second.ticket);
   await a.rejects(invoke('importCommit',{ticket:first.ticket,reading:true}),/NO_PREVIEW/);
   await nativeClick(wc,read);await nativeClick(wc,appearance);await snap('20-portable-options');await clickByName('确认导入');
   const applied=await state();a.equal(applied.reading.length,initial.reading.length+1);
   a.equal(applied.preferences.motion,!initial.preferences.motion);a.equal(applied.preferences.diagnostics,initial.preferences.diagnostics);
   await clickByName('撤回上次导入');const restored=await state();a.equal(restored.reading.length,initial.reading.length);
   a.deepEqual(restored.preferences,initial.preferences);return {reading:1,appearance:1,unselectedSettings:0,rejectedStalePreview:true,undo:true};
  }finally{dialog.showOpenDialog=oldOpen;dialog.showSaveDialog=oldSave;await invoke('drawerClose')}
 });
 await test('UI07 • named local workflow, observable table output, inspect and identity binding',async()=>{
  await invoke('switchSpace',{spaceId:root});await invoke('flowSave',{values:{name:'读取本机资料表',url:base,identity:'demo-team',steps:[{op:'tables'}]}});
  const flow=(await state()).workflows[0];await invoke('flowRun',{id:flow.id,revision:flow.revision,params:{}});await at('pre.result');
  const result=await evaluate(()=>document.querySelector('pre.result').textContent);a.ok(result.includes('AT-1401'));
  await snap('17-workflow-result');await invoke('drawerClose');await invoke('flowDelete',{id:flow.id,revision:flow.revision});return {matchingRow:true};
 });
 await test('UI12 • separate Spaces, assistant payload preview, local stream, cancel, retry, backup, unread and restore',async()=>{
  const original=await shot();a.equal((await state()).fixtureModel,true);
  const {dialog}=require('electron'),oldOpen=dialog.showOpenDialog,oldSave=dialog.showSaveDialog,file=path.join(qa,'chat.oe');
  const password='qa-only-open-ego-001';
  try{
   await wait(()=>evaluate(()=>!document.querySelector('.veil')));
   const trigger='[aria-label="本机助手"]';
   const hittable=q=>{const e=document.querySelector(q);if(!e)return false;const b=e.getBoundingClientRect();return !e.disabled&&e.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))};
   await wait(()=>evaluate(hittable,trigger));await nativeClick(wc,trigger);await at('.sidebar');
   await wait(()=>evaluate(hittable,'[aria-label="检查本机模型"]'));
   await nativeClick(wc,'[aria-label="检查本机模型"]');await wait(async()=> (await state()).chat.models.length===3);
   await evaluate(()=>{
    const field=document.querySelector('[aria-label="助手问题"]');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'阅读资料 user@example.org token=hidden');
    field.dispatchEvent(new Event('input',{bubbles:true}));
   });
   await nativeClick(wc,'[aria-label="预览发送"]');await at('.chatPreview');
   const shown=await evaluate(()=>document.querySelector('.chatPreview').textContent);
   a.match(shown,/\[email\]/);a.doesNotMatch(shown,/example|hidden/);a.equal((await state()).chat.messages.length,0);
   await snap('21-local-preview');await clickByName('确认发送');await wait(async()=>!!(await state()).chat.reply);
   await invoke('sidebar');await wait(async()=>(await state()).chat.unread===1);
   await invoke('switchSpace',{spaceId:root});a.deepEqual((await state()).chat.messages,[]);
   await invoke('switchSpace',{spaceId:original.id});await invoke('sidebar');const first=(await state()).chat;
   a.equal(first.messages.length,2);a.equal(first.unread,0);a.match(first.messages[1].content,/1 条/);
   await snap('22-local-reply');
   const send=async opts=>{const p=await invoke('chatPreview',opts);return invoke('chatSend',{ticket:p.ticket,confirm:true})};
   await send({model:'qa-offline',text:'重试示例'});a.ok((await state()).chat.error);
   const slow=send({model:'qa-stall',retry:true,context:true});await wait(async()=>!!(await state()).chat.reply);
   await nativeClick(wc,'[aria-label="停止回复"]');await slow;a.equal((await state()).chat.error,'已停止');
   await send({model:'qa-local',retry:true,context:true});const result=(await state()).chat;
   a.equal(result.messages.length,4);a.match(result.messages.at(-1).content,/3 条/);
   dialog.showSaveDialog=async()=>({canceled:false,filePath:file});dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});
   a.equal(await invoke('chatBackup',{password}),true);a.doesNotMatch(fs.readFileSync(file,'utf8'),/重试|阅读|hidden/);
   await a.rejects(invoke('chatRestore',{password,confirm:true}),/CHAT_NOT_EMPTY/);
   await invoke('chatClear');await a.rejects(invoke('chatRestore',{password:password+'wrong',confirm:true}),/BAD_BACKUP/);
   a.equal((await state()).chat.messages.length,0);a.equal(await invoke('chatRestore',{password,confirm:true}),true);
   const final=(await state()).chat;a.deepEqual(final.messages,result.messages);a.equal(final.busy,false);
   return {offlineInMemory:true,realModels:0,separateSpaces:true,redactedPreview:true,unread:1,cancelled:1,retries:1,restored:final.messages.length};
  }finally{dialog.showOpenDialog=oldOpen;dialog.showSaveDialog=oldSave;await invoke('switchSpace',{spaceId:original.id});await invoke('chatClear');if((await state()).sidebar)await invoke('sidebar')}
 });
 await test('UI13 • personal tab moves without navigation; draft, session, history and popup owner preserved',async()=>{
  const previous=await shot();await a.rejects(invoke('detachTab'),/TASK_ISOLATION/);
  await invoke('switchSpace',{spaceId:root});await invoke('newTab');await invoke('navigate',{text:base+'/lab'});
  await wait(async()=>!!(await selected())?.hasUrl&&!(await selected())?.loading);await sleep(160);
  const moving=await selected(),takeTab=()=>win.contentView.children.find(v=>v.webContents?.getURL()===base+'/lab'&&v.getBounds().x<win.getContentSize()[0])?.webContents;
  const page=takeTab();a.ok(page);const doc=await page.executeJavaScript("document.querySelector('#text').value='未提交的编辑';sessionStorage.setItem('moving','kept');history.pushState({},'', '/lab?draft');performance.timeOrigin");
  const before=page.navigationHistory.length();let navigated=0;page.on('did-navigate',()=>navigated++);
  await wait(()=>evaluate(()=>!!document.querySelector('.tab.active')&&!document.querySelector('.veil')));
  await evaluate(()=>{const tab=document.querySelector('.tab.active'),b=tab.getBoundingClientRect();tab.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:b.left+10,clientY:b.top+10}))});
  await clickByName('移动到新窗口');const second=await wait(()=>BrowserWindow.getAllWindows().find(o=>o!==win));
  const other=()=>second.webContents.executeJavaScript("window.openEgo.invoke('initial')");
  const dest=await wait(async()=>{const r=await other();return r.spaces.find(x=>x.active===moving.id)},155000);
  a.ok(dest.personal);a.equal(dest.pages.length,1);a.equal((await shot()).pages.some(x=>x.id===moving.id),false);
  a.equal(second.contentView.children.some(v=>v.webContents===page),true);a.equal(win.contentView.children.some(v=>v.webContents===page),false);
  const checks=await page.executeJavaScript("[document.querySelector('#text').value,sessionStorage.getItem('moving'),performance.timeOrigin]");
  a.deepEqual(checks,['未提交的编辑','kept',doc]);a.equal(page.navigationHistory.length(),before);a.equal(navigated,0);
  await page.executeJavaScript("document.querySelector('a[target=_blank]').click()",true);
  await wait(async()=> (await other()).spaces.find(x=>x.id===dest.id)?.pages.length===2);
  a.equal((await shot()).id,root);second.close();await wait(async()=> (await state()).spaces.some(x=>x.id===dest.id));
  await invoke('removeSpace',{spaceId:dest.id,confirm:dest.name});await invoke('switchSpace',{spaceId:previous.id});
  return {sameView:true,sameDocument:true,newNavigations:navigated,historyKept:true,sessionKept:true,unsavedDraft:true,popupBoundToDestination:true};
 });
 await test('UI15 • avatar, order, per-origin local storage, profile impact and deletion gate',async()=>{
  const previous=await shot();const data=await invoke('profile',{action:'add',values:{name:'独立资料',avatar:'A',color:'#123abc'}}),item=data.at(-1);
  await invoke('profile',{action:'edit',values:{id:item.id,name:'隔离检查',avatar:'乙',color:'#123abc'}});
  await invoke('profile',{action:'move',values:{id:item.id,order:0}});
  a.equal((await state()).profiles[0].avatar,'乙');
  await invoke('useProfile',{id:item.id});const source=await shot();
  await invoke('navigate',{text:base+'/lab'});await wait(async()=> (await selected()).hasUrl&&!(await selected()).loading);
  const port=await wait(()=>win.contentView.children.find(v=>v.webContents?.getURL()===base+'/lab'&&v.getBounds().x<win.getContentSize()[0])?.webContents);
  const frame=await wait(()=>port.mainFrame.frames.find(f=>f.url.endsWith('/frame')));
  await port.executeJavaScript("localStorage.setItem('note','top')");await frame.executeJavaScript("localStorage.setItem('note','second')");
  await a.rejects(invoke('clearSite',{origin:base,confirm:'mismatch'}),/CONFIRM_REQUIRED/);
  a.equal(await port.executeJavaScript("localStorage.getItem('note')"),'top');
  await invoke('clearSite',{origin:base,confirm:new URL(base).origin});
  await wait(async()=>await port.executeJavaScript("localStorage.getItem('note')")===null);
  a.equal(await frame.executeJavaScript("localStorage.getItem('note')"),'second');
  await invoke('bookmark');await invoke('readLater');await invoke('profiles');
  const effects=(await state()).profiles[0].impact;a.equal(effects.spaces,1);a.equal(effects.bookmark,1);a.equal(effects.reading,1);
  await a.rejects(invoke('profile',{action:'remove',values:{id:item.id,confirm:'隔离检查'}}),/PROFILE_IN_USE/);
  await click('[aria-label="移除 隔离检查"]');await snap('23-profile-impact');
  await invoke('drawerClose');await invoke('switchSpace',{spaceId:previous.id});await invoke('removeSpace',{spaceId:source.id,confirm:source.name});
  await invoke('profile',{action:'remove',values:{id:item.id,confirm:'隔离检查'}});
  a.equal((await state()).profiles.some(x=>x.id===item.id),false);
  return {counts:effects,ordered:true,avatar:true,confirmationRequired:true,otherOriginKept:true,activeProfileProtected:true};
 });
 await test('UI16 • local suggestion is opt-in, scoped, versioned and erased on disable',async()=>{
  const previous=await shot();await invoke('workflow');await at('[aria-label="本机复用建议"]');
  a.equal((await state()).flowLearning,false);await click('[aria-label="本机复用建议"]');a.equal((await state()).flowLearning,true);
  const values={name:'已核对分页',url:base+'/grid',identity:'demo-team',steps:[{op:'pageTables',target:{role:'button',name:'下一页'},maxPages:3,expectedRows:8}]};
  const key=await invoke('flowSave',{values});const old=(await state()).workflows.find(x=>x.id===key);
  await invoke('flowSave',{id:key,revision:old.revision,values});const latest=(await state()).workflows.find(x=>x.id===key);
  await a.rejects(invoke('flowRun',{id:key,revision:old.revision}),/WORKFLOW_CHANGED/);
  for(let i=0;i<2;i++){
   await invoke('flowRun',{id:key,revision:latest.revision,params:{}});const result=(await state()).latestResult;
   a.equal(JSON.parse(result.value)[0].verifiedCount,8);const temp=await shot();await invoke('drawerClose');
   await invoke('finish',{keep:[]});await invoke('switchSpace',{spaceId:previous.id});await invoke('removeSpace',{spaceId:temp.id,confirm:temp.name});
  }
  await invoke('workflow');await at('[aria-label="本机复用建议"]');
  const after=(await state()).workflows.find(x=>x.id===key);a.equal(after.usage.ok,2);a.equal(after.usage.recommended,true);
  await snap('24-workflow-learning');await click('[aria-label="本机复用建议"]');
  a.equal((await state()).flowLearning,false);a.equal((await state()).workflows.find(x=>x.id===key).usage,undefined);
  await invoke('flowDelete',{id:key,revision:latest.revision});await invoke('drawerClose');return {localOnly:true,staleRevisionDenied:true,pages:6,verifiedKeysPerRun:8,deleted:true};
 });
 await test('UI08 • reduced motion, keyboard switch, no renderer or sandbox errors',async()=>{
  await invoke('settingsUpdate',{values:{motion:false}});await gate('Agent 正在控制');await sleep(160);
  const duration=await view().executeJavaScript("getComputedStyle(document.querySelector('.panel')).animationDuration");a.equal(duration,'0s');
  const first=(await shot()).id;wc.sendInputEvent({type:'keyDown',keyCode:'S',modifiers:['control','shift']});wc.sendInputEvent({type:'keyUp',keyCode:'S',modifiers:['control','shift']});
  await wait(async()=> (await state()).panel==='overview',1700);await invoke('escape');a.equal((await shot()).id,first);
  a.deepEqual(t.errors,[]);return {duration,keyboard:true,rendererErrors:t.errors.length};
 });
 report.completed=new Date().toISOString();report.passed=report.tests.filter(x=>x.pass).length;report.total=report.tests.length;save();console.log('DESKTOP E2E',report.passed+'/'+report.total);a.equal(report.passed,report.total);
},390000);
