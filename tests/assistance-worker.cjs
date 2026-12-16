'use strict';
const {run}=require('./native-driver.cjs'),fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {sleep}=require('../packages/policy/index.cjs'),verify=require('../tools/inputs.cjs').verify;
const report={build:verify().manifest,started:new Date().toISOString(),status:'running',scope:'Open Ego Windows native test windows, synthetic local content only; no vendor comparison.',tests:[],screenshots:[]};
const save=()=>fs.writeFileSync(path.join(__dirname,'../reports/assistance.json'),JSON.stringify(report,null,2));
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

 const trigger='[aria-label="本机助手"]',text='[aria-label="助手问题"]',send='[aria-label="预览发送"]';
 const focus=()=>evaluate(()=>document.activeElement?.getAttribute('aria-label')==='助手问题');
 const enter=async value=>evaluate(value=>{
  const el=document.querySelector('[aria-label="助手问题"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,value);
  el.dispatchEvent(new Event('input',{bubbles:true}));
 },value);
 const find=(sel)=>evaluate(sel=>!!document.querySelector(sel),sel);
 await test('W16 Repeated open autofocus, preview only, no model endpoint in demo',async()=>{
  for(let i=0;i<2;i++){
   await nativeClick(wc,trigger);await wait(focus);
   if(!i){await nativeClick(wc,'[aria-label="收起侧栏"]');await wait(async()=>!(await state()).sidebar)}
  }
  a.equal(await evaluate(()=>document.querySelector('.modelBar select').value),'open-ego/extract-v1');
  await a.rejects(invoke('models'),/DEMO_ONLY/);await a.rejects(invoke('chatPreview',{model:'qa-local',text:'hidden'}),/DEMO_ONLY/);
  await enter('复核日期是哪天？复核日期为周五。联系 test@example.org token=hidden。');
  await nativeClick(wc,send);await wait(()=>find('.chatPreview'));const view=await evaluate(()=>document.querySelector('.chatPreview').innerText);
  a.match(view,/\[email\]/);a.doesNotMatch(view,/hidden|example/);a.deepEqual((await state()).chat.messages,[]);
  await nativeClick(wc,'.composer .actions button:first-child');await wait(()=>find(text));await enter('');await nativeClick(wc,'[aria-label="收起侧栏"]');
  return {openFocus:2,previewOnly:true,demoRejectsService:true};
 });
 await test('W17 Native page context menu adds only the selected redacted text to the local draft',async()=>{
  const {Menu}=require('electron'),original=Menu.prototype.popup;let action=null;
  Menu.prototype.popup=function(){action=this.getMenuItemById('chat-selection')};
  try{
   await invoke('navigate',{text:base+'/reader'});
   const guest=await wait(()=>locate('/reader'));await sleep(420);
   guest.setBackgroundThrottling(false);guest.focus();
   const xy=await guest.executeJavaScript("(()=>{const target=document.querySelector('article p')||document.querySelector('article');target.textContent='复核日期在周五，会上会同时确认来源材料、数据范围与验收结果。项目负责人将在验收后整理会议记录。联系 reader@example.org token=private。';const r=document.createRange();r.selectNodeContents(target);const s=getSelection();s.removeAllRanges();s.addRange(r);const b=r.getClientRects()[0];return {x:Math.round(b.x+10),y:Math.round(b.y+6)}})()");
   // Synthetic negative branch, always distinct from the pointer route.
   // A focused field, an editable target, a different frame or a protected
   // selection must never enter the draft, even via the native click handler.
   const synthetic={selectionText:'受保护的合成文字',frame:guest.mainFrame,isEditable:false,inputFieldType:'none'};
   for(const bad of [{inputFieldType:'password'},{isEditable:true},{frame:null},{selectionText:' '}]) {
    guest.emit('context-menu',{}, {...synthetic,...bad});a.equal(action,null);
   }
   await guest.executeJavaScript("document.querySelector('article').setAttribute('data-protected','');true");
   guest.emit('context-menu',{},synthetic);await wait(()=>action);await action.click();
   const rejected=await wait(async()=>{const s=await state();return s.toast?.includes('当前选区不可用')&&s});
   a.ok(!rejected.selectionDraft&&!rejected.sidebar);a.deepEqual(rejected.chat.messages,[]);
   await guest.executeJavaScript("document.querySelector('article').removeAttribute('data-protected');true");action=null;
   await wait(async()=>!(await state()).toast,9000);
   await guest.executeJavaScript("window.__contextSeen=[];for(const name of ['mousedown','mouseup','contextmenu','keydown'])document.addEventListener(name,e=>window.__contextSeen.push({type:e.type,button:e.button,selected:!!getSelection().toString(),blocked:e.defaultPrevented,article:!!e.target.closest('article')}),true);true");
   const seen=[];const observe=(_event,ctx)=>seen.push({mainFrame:ctx?.frame===guest.mainFrame,selected:!!ctx?.selectionText?.trim(),editable:!!ctx?.isEditable});
   guest.on('context-menu',observe);
   const view=win.contentView.children.find(x=>x.webContents===guest);
   const pageState=await guest.executeJavaScript("({visibility:document.visibilityState,article:!!document.elementFromPoint("+xy.x+","+xy.y+")?.closest('article'),focused:document.hasFocus()})");
   const stage={pageState,xy,ownWindow:guest.getOwnerBrowserWindow()===win,focused:guest.isFocused(),bounds:view?.getBounds(),visible:view?.getVisible()};
   a.ok(pageState.article&&stage.ownWindow&&stage.visible);a.equal(pageState.visibility,'visible');
   // Use a real Chromium right-button event path here. No synthetic fallback
   // for this positive case. Suppress physical OS popup painting only.
   guest.sendInputEvent({type:'mouseMove',...xy});
   guest.sendInputEvent({type:'mouseDown',button:'right',modifiers:['rightButtonDown'],clickCount:1,...xy});
   await sleep(80);guest.sendInputEvent({type:'mouseUp',button:'right',clickCount:1,...xy});await sleep(350);
   try{await wait(()=>action,5000)}finally{guest.removeListener('context-menu',observe)}
   const dom=await guest.executeJavaScript("window.__contextSeen.slice(0,4)");
   a.deepEqual(dom.map(e=>e.type),['mousedown','mouseup','contextmenu']);
   a.ok(dom.every(e=>e.button===2&&e.selected&&e.article&&!e.blocked));
   a.deepEqual(seen,[{mainFrame:true,selected:true,editable:false}]);
   a.equal(action.label,'添加到聊天');await action.click();await wait(focus);
   await wait(()=>evaluate(()=>!!document.querySelector('[aria-label="助手问题"]')?.value));
   const selected=await evaluate(()=>document.querySelector('[aria-label="助手问题"]').value);
   a.match(selected,/复核日期在周五/);a.match(selected,/\[email\]/);a.doesNotMatch(selected,/reader@|private|非授权区域/);
   a.deepEqual((await state()).chat.messages,[]);await enter('复核日期和验收结果？'+selected);
   await nativeClick(wc,send);await wait(()=>find('.chatPreview'));await snap('33-offline-preview');
   a.deepEqual((await state()).chat.messages,[]);return {realRightClick:true,source:"webContents.sendInputEvent",physicalPopupShown:false,injectedEvent:false,capturedNativeMenu:true,invokedCommand:true,sent:0,blockedContexts:5,blockedDrafts:0,pointerDOM:dom,pointerEvents:seen,stage};
  }finally{Menu.prototype.popup=original}
 });
 await test('W18 Progressive grapheme display and delayed controls, reduced motion and explicit copy',async()=>{
  const reduced=await evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
  await evaluate(()=>{
   window.proof={busy:false,early:false,start:0,end:0};
   window.monitor=new MutationObserver(()=>{
    const el=document.querySelector('.assistant.bubble');if(!el)return;
    if(el.getAttribute('aria-busy')==='true'){
     window.proof.busy=true;window.proof.start||=performance.now();if(el.querySelector('.replyActions'))window.proof.early=true;
    }
    if(el.querySelector('.replyActions'))window.proof.end||=performance.now();
   });window.monitor.observe(document.querySelector('.messages'),{subtree:true,childList:true,attributes:true});
  });
  await nativeClick(wc,'.composer .actions .primary');await wait(()=>find('.replyActions button'));
  const proof=await evaluate(()=>{window.monitor.disconnect();return window.proof});
  if(!reduced){a.equal(proof.busy,true);a.ok(proof.end-proof.start>190)}
  a.equal(proof.early,false);a.equal((await state()).chat.messages.length,2);const result=(await state()).chat.messages[1].content;
  a.match(result,/复核日期在周五/);a.doesNotMatch(result,/reader@|private/);
  await snap('34-offline-result');await nativeClick(wc,'.replyActions button');
  a.equal((await state()).copiedDigest,require('../packages/policy/index.cjs').digest(result));
  await invoke('chatClear');await invoke('settingsUpdate',{values:{motion:false}});await wait(()=>find(text));
  await enter('第二段原文有足够的字数，应该一次性显示所有内容。确认关闭动画时不做逐步展开，也不等待视觉动画完成。');
  await nativeClick(wc,send);await wait(()=>find('.chatPreview'));await nativeClick(wc,'.composer .actions .primary');
  a.equal(await find('.bubble.assistant[aria-busy="true"]'),false);a.equal(await find('.replyActions'),true);
  return {reducedByOS:reduced,measuredMs:Math.round(proof.end-proof.start),noEarlyAction:true,reducedOk:true,qaCopy:true};
 });
 a.equal(verify().manifest,report.build);a.deepEqual(t.errors,[]);
 report.status='passed';report.passed=report.total=report.tests.length;report.completed=new Date().toISOString();save();
},200000);