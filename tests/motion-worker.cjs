'use strict';
// Real Chromium spatial observations. No capture of the desktop, no target
// outside the demo app. Non-throttled timers apply to the test UI only;
// effective elapsed times are not compositor performance guarantees.
const {run}=require('./native-driver.cjs');
const a=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const {sleep}=require('../packages/policy/index.cjs'),verify=require('../tools/inputs.cjs').verify;
const report={status:'running',started:new Date().toISOString(),build:verify().manifest,
 source:'Hidden Windows QA shell and control layer. CSS events, animation frames and native content bounds. Sampling only: background throttling relaxed for these two test surfaces.',
 scope:'Self-owned UI and local fixture, no vendor binary or system compositor. Durations in milliseconds and bounds in DIP.',
 tests:[]};
const save=()=>fs.writeFileSync(path.join(__dirname,'../reports/motion.json'),JSON.stringify(report,null,2));
const check=(name,proof)=>{report.tests.push({name,proof,pass:true});console.log('PASS',name);save()};
const install=kind=>{
 const state=window.reviewMotions={kind,events:[],frames:[],motionReduced:matchMedia('(prefers-reduced-motion: reduce)').matches};
 const worth=(target,name)=>kind==='overview'?['cardin','overview'].includes(name):target.id==='shield'&&name==='open';
 function event(e){
  if(!worth(e.target,e.animationName))return;
  const now=performance.now();
  state.events.push({kind:e.type,animation:e.animationName,elapsed:+(e.elapsedTime*1000).toFixed(2),tick:+now.toFixed(2)});
  if(e.type!=='animationstart'||state.start!==undefined)return;
  state.start=now;
  const read=()=>{
   const items=[...document.querySelectorAll(kind==='overview'?'.overview,.overview .card':'#shield')];
   const frame={time:+(performance.now()-state.start).toFixed(2),points:[]};
   for(const el of items){
    const style=getComputedStyle(el),rect=el.getBoundingClientRect();
    const tr=style.transform==='none'?new DOMMatrix():new DOMMatrix(style.transform);
    frame.points.push({label:el.classList.contains('overview')?'overview':el.id==='shield'?'edge':'card',
     opacity:+Number(style.opacity).toFixed(4),scale:+tr.a.toFixed(4),translateY:+tr.f.toFixed(4),left:+rect.x.toFixed(2),top:+rect.y.toFixed(2)});
   }
   state.frames.push(frame);
   if(frame.time<480&&state.frames.length<90)requestAnimationFrame(read);else state.done=true;
  };
  read();
 }
 for(const key of ['animationstart','animationend','animationcancel'])document.addEventListener(key,event,true);
 window.stopReview=()=>{for(const key of ['animationstart','animationend','animationcancel'])document.removeEventListener(key,event,true);return state};
 return state.motionReduced;
};
const timing=()=>[...document.querySelectorAll('.overview,.overview .card')].map(e=>{
 const css=getComputedStyle(e);return {animation:css.animationName,duration:css.animationDuration,delay:css.animationDelay};
});
const readControl=()=>{
 const panel=document.getElementById('panel'),shield=document.getElementById('shield'),box=panel.getBoundingClientRect();
 const first=document.getElementById('take').getBoundingClientRect(),second=document.getElementById('stop').getBoundingClientRect();
 const testHit=r=>document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.id;
 return {mode:document.body.dataset.state,width:innerWidth,height:innerHeight,panelWidth:box.width,panelHeight:box.height,
  bottom:innerHeight-box.bottom,remainingGap:second.left-first.right,inside:box.left>=0&&box.top>=0&&box.right<=innerWidth&&box.bottom<=innerHeight,
  takeHit:testHit(first),stopHit:testHit(second),shield:getComputedStyle(shield).display,
  panelDuration:getComputedStyle(panel).animationDuration,overlayDuration:getComputedStyle(shield).animationDuration,
  ripple:getComputedStyle(shield,'::after').animationDuration,rays:getComputedStyle(document.querySelector('.rays')).animationDuration,
  messageHidden:document.getElementById('notice').hidden,cursorShield:document.elementFromPoint(25,40)?.id||null};
};
function eventCheck(capture,name,count,length){
 a.equal(capture.events.filter(e=>e.kind==='animationstart'&&e.animation===name).length,count);
 a.equal(capture.events.filter(e=>e.kind==='animationend'&&e.animation===name&&e.elapsed===length).length,count);
 a.equal(capture.events.filter(e=>e.kind==='animationcancel').length,0);
 a.ok(capture.frames.length>=3);const final=capture.frames.at(-1);
 a.ok(final.points.length>0&&final.points.every(p=>p.opacity===1&&p.scale===1&&p.translateY===0));
 a.ok(capture.frames.some(f=>f.points.some(p=>p.opacity>0&&p.opacity<1)),'At least one real intermediate frame required');
}
run(async({wc,win,locate,nativeClick,wait,evaluate,invoke,state,errors})=>{
 const control=await wait(()=>locate('/controls.html'));
 const get=(f,...args)=>control.executeJavaScript('('+f.toString()+')(...'+JSON.stringify(args)+')');
 const previous=[wc.getBackgroundThrottling(),control.getBackgroundThrottling()];
 const ctl=()=>get(readControl), checkHit=x=>{a.ok(x.inside);a.equal(x.takeHit,'take');a.equal(x.stopHit,'stop');a.ok(x.remainingGap>0)};
 const at=mode=>wait(async()=> (await ctl()).mode===mode);
 const pause=async()=>{await sleep(365)};
 save();wc.setBackgroundThrottling(false);control.setBackgroundThrottling(false);
 try{
  await invoke('settingsUpdate',{values:{motion:true,theme:'light'}});
  const home=(await state()).current;
  const live=await invoke('demoTask',{mode:'library'});await invoke('switchSpace',{spaceId:home});
  const waiting=await invoke('demoTask',{mode:'verify'});await invoke('switchSpace',{spaceId:home});
  await wait(()=>evaluate(()=>!!document.querySelector('#spaces')));await pause();
  const reduced=await evaluate(install,'overview');
  await nativeClick(wc,'#spaces');await wait(()=>evaluate(()=>document.querySelectorAll('.overview .card').length===3));
  const measured=await evaluate(timing);
  if(!reduced){
   await wait(()=>evaluate(()=>window.reviewMotions.done));
   const capture=await evaluate(()=>window.stopReview());
   eventCheck(capture,'overview',1,230);eventCheck(capture,'cardin',3,255);
   a.deepEqual(measured.map(i=>i.delay),['0s','0s','0.03s','0.06s']);
   a.ok(capture.frames.some(x=>x.points.some(y=>y.label==='card'&&y.translateY>0&&y.scale<1)));
   a.ok(capture.frames.some(x=>x.points.some(y=>y.label==='overview'&&y.scale>1)));
   check('Overview and three naturally staggered cards',{measured,...capture});
  }else{
   await evaluate(()=>window.stopReview());a.ok(measured.every(i=>i.duration==='0s'));
   check('OS motion reduction honored instead of overriding preference',{measured,osReduced:true});
  }
  await invoke('switchSpace',{spaceId:waiting});await at('waiting');await pause();
  const locked=await ctl();checkHit(locked);a.equal(locked.cursorShield,'shield');
  a.equal(locked.shield,'block');a.equal(locked.bottom,22);
  await nativeClick(control,'#take');await at('manual');await pause();
  const manual=await ctl();checkHit(manual);a.equal(manual.shield,'none');a.equal(manual.height,104);a.equal(manual.bottom,14);
  const layer=win.contentView.children.find(x=>x.webContents===control);
  a.ok(layer&&layer.getVisible());const bounds=layer.getBounds();
  const [width,height]=win.getContentSize();a.ok(bounds.width<=512&&bounds.height<=104&&bounds.y>height/2);
  a.ok(bounds.x>=0&&bounds.x+bounds.width<=width&&bounds.y+bounds.height<=height);
  check('Waiting overlay blocks, manual strip releases the original page',{locked,manual,bounds});
  await nativeClick(control,'#take');await wait(async()=>!(await ctl()).messageHidden);
  const failed=await ctl();a.equal(failed.mode,'manual');
  await invoke('switchSpace',{spaceId:live});await at('running');a.equal((await ctl()).messageHidden,true);
  await invoke('switchSpace',{spaceId:waiting});await at('manual');a.equal((await ctl()).messageHidden,true);
  check('Previous warning cannot cross Space or reappear on return',{retainedStatus:'manual',staleAcrossSpaces:false});
  const original=locate('/verify');a.ok(original);
  // A cross-Space switch moves a native view from the offscreen stack.
  // Wait for its actual layout and first visible paint, not just the
  // asynchronous control-state message. Never retry the user action.
  const child=win.contentView.children.find(x=>x.webContents===original);a.ok(child);
  await wait(()=>child.getVisible()&&child.getBounds().x<width&&child.getBounds().y<height);
  // Hidden children can legitimately suspend requestAnimationFrame; wait
  // for an explicit, nonempty rendering surface rather than changing page
  // throttling or waiting indefinitely.
  const paintStart=Date.now();
  console.log('Waiting for local paint',child.getBounds());
  await wait(async()=>{
   let timer;try{
    const paint=await Promise.race([original.capturePage(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Child paint unavailable')),1800)})]);
    return !paint.isEmpty();
   }finally{clearTimeout(timer)}
  },6500);
  report.childPaintMs=Date.now()-paintStart;
  await sleep(100);
  const hit=await original.executeJavaScript("(()=>{const r=document.querySelector('#human').getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2).id})()");
  a.equal(hit,'human');
  console.log('Visible synthetic interstitial:',child.getBounds(),hit);
  report.handoffLoad=await require('./local-handback.cjs').localHandoff({original,state,nativeClick,wait,spaceId:waiting});save();
  const pref=await get(install,'edge');
  await nativeClick(control,'#take');await at('running');
  if(!pref){
   await wait(()=>get(()=>window.reviewMotions.done));const track=await get(()=>window.stopReview());eventCheck(track,'open',1,200);
   const running=await ctl();checkHit(running);a.equal(running.messageHidden,true);
   a.equal(running.panelDuration,'0.19s');a.equal(running.ripple,'3.3s');a.equal(running.rays,'1.45s');
   check('Handback: live edge fade and separate control motion',{running,...track});
  }else{await get(()=>window.stopReview());check('OS reduced motion skips edge timeline',{osReduced:true})}
  await invoke('settingsUpdate',{values:{motion:false}});
  await wait(async()=> (await ctl()).panelDuration==='0s');
  const quiet=await ctl();for(const key of ['panelDuration','overlayDuration','ripple','rays'])a.equal(quiet[key],'0s');checkHit(quiet);
  await invoke('overview');await wait(()=>evaluate(()=>!!document.querySelector('.overview')));
  const quietCards=await evaluate(timing);a.ok(quietCards.length>=4&&quietCards.every(row=>row.duration==='0s'));
  await invoke('escape');await wait(()=>evaluate(()=>!!document.querySelector('#spaces')));
  a.equal((await state()).current,waiting);a.deepEqual(errors,[]);
  check('Motion opt-out removes panel, edge, dots, pointer and cards without losing control',{quiet,quietCards});
  a.equal(verify().manifest,report.build);report.status='passed';report.completed=new Date().toISOString();save();
 }catch(e){
  report.status='failed';report.failure=e.message.slice(0,500);save();throw e;
 }finally{wc.setBackgroundThrottling(previous[0]);control.setBackgroundThrottling(previous[1])}
},250000);
