'use strict';
// Dedicated native-surface capture. Never read desktop pixels. The browser only
// visits fixtures; image buffers and public metrics stay in the project.
const {run}=require('../tests/native-driver.cjs'),{verify}=require('./inputs.cjs');
const {root,dev}=require('./runtime.cjs'),{fileHash}=require('../packages/storage/releases.cjs');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),a=require('node:assert/strict');
const {sleep}=require('../packages/policy/index.cjs');
const {localHandoff}=require('../tests/local-handback.cjs');
const dpr=Number(process.argv.find(x=>x.startsWith('--force-device-scale-factor='))?.split('=')[1]);
a.ok([1,1.25,1.5,2].includes(dpr));
const qa=process.env.OPEN_EGO_QA_DIR;a.equal(path.dirname(qa),path.join(dev,'qa'));
const report={build:verify().manifest,started:new Date().toISOString(),windows:os.release(),locale:'zh-CN',dpi:dpr*100,style:'light',motionEnabled:true,fixture:'Atlas Local v1',gesture:'native window events in local test surfaces, not physical desktop input',states:[],steps:[]};
const put=file=>fs.writeFileSync(path.join(qa,file),JSON.stringify(report,null,2));
const BOX=[1120,760];
const code=(fn,args=[])=>'('+fn.toString()+')(...'+JSON.stringify(args)+')';
function profile(){
 const rect=e=>{const b=e?.getBoundingClientRect();if(!b)return null;
  const hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2);
  const style=getComputedStyle(e);
  return {x:b.x,y:b.y,w:b.width,h:b.height,hit:!!hit&&e.contains(hit),animation:style.animationName,
   easing:style.animationTimingFunction,duration:style.animationDuration,delay:style.animationDelay,
   background:style.backgroundColor,foreground:style.color};
 };
 const controls=document.getElementById('panel');
 const keys=controls?['#take','#stop','#grip','#panel','#notice','#shield','#sweep']:['.top','.toolbar','.omni','#address','#spaces','.tab.active','.card.current','.card.running','.card.waiting','.overview','.home','.chipButton'];
 return {dpr:devicePixelRatio,font:getComputedStyle(document.body).fontFamily,theme:document.documentElement.dataset.theme,
  reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,overflow:document.documentElement.scrollWidth-innerWidth,
  viewport:[innerWidth,innerHeight],targets:Object.fromEntries(keys.map(k=>[k,rect(document.querySelector(k))]).filter(([,v])=>v&&v.w>0&&v.h>0))};
}
function instrument(){
 const start=performance.now();window.motionEvents=[];
 for(const kind of ['animationstart','animationend','animationcancel'])document.addEventListener(kind,e=>{
  if(!['open','sweep','depart','rise','overview','cardin'].includes(e.animationName))return;
  const style=getComputedStyle(e.target,e.pseudoElement||null);window.motionEvents.push({animation:e.animationName,kind,elapsedMs:Math.round(e.elapsedTime*1000),atMs:Math.round(performance.now()-start),easing:style.animationTimingFunction});
 },true);return true;
}
run(async({wc,win,state,invoke,evaluate,locate,nativeClick,wait,errors})=>{
 const ctl=await wait(()=>locate('/controls.html'),20000);
 const view=()=>win.contentView.children.find(v=>v.webContents===ctl);
 const focused=async()=>{const s=await state();return s.spaces.find(x=>x.id===s.current)};
 const mode=async expected=>wait(async()=> (await focused()).status===expected&&await ctl.executeJavaScript('document.body.dataset.state')===expected,11000);
 const original=[wc.getBackgroundThrottling(),ctl.getBackgroundThrottling()];
 wc.setBackgroundThrottling(false);ctl.setBackgroundThrottling(false);const before=async target=>{
  await target.executeJavaScript('document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))');
 };
 const capture=async id=>{
  await sleep(550);await before(wc);if(view().getVisible())await before(ctl);
  const p=await evaluate(profile);a.ok(Math.abs(p.dpr-dpr)<.02);a.ok(p.viewport.every((x,i)=>Math.abs(x-BOX[i])<=1),JSON.stringify({name:id,expected:BOX,viewport:p.viewport,content:win.getContentSize(),bounds:win.getBounds(),zoom:wc.getZoomFactor()}));a.equal(p.theme,'light');a.ok(p.overflow<=0);
  const shown=await focused();const labels={id,spaceStatus:shown.status,pageCount:shown.pages.length,metrics:p,layers:[]};
  const images=[];
  async function add(target,kind,bounds){
   let im;
   for(let i=0;i<5;i++){
    let tim;
    try{
     im=await Promise.race([target.capturePage(),new Promise((_,reject)=>{tim=setTimeout(()=>reject(Error('Capture timeout')),3500)})]);
     if(!im.isEmpty())break;
    }catch(e){if(i===4)throw Error(id+'/'+kind+' : '+e.message)}
    finally{clearTimeout(tim)}
    report.rereads=(report.rereads||0)+1;await sleep(180);
   }
   a.ok(im&&!im.isEmpty(),'No pixels for '+kind);
   const b=im.toPNG();const width=b.readUInt32BE(16),height=b.readUInt32BE(20);
   a.ok(width>0&&height>0);labels.layers.push({kind,bounds,width,height});images.push({image:im.toDataURL(),bounds});
  }
  const dimensions=win.getContentSize();
  await add(wc,'chrome',{x:0,y:0,width:dimensions[0],height:dimensions[1]});
  for(const item of win.contentView.children){
   if(!item.getVisible()||!item.webContents||item.webContents.isDestroyed())continue;
   const b=item.getBounds();if(b.x>=dimensions[0]||b.y>=dimensions[1]||!b.width||!b.height)continue;
   const kind=item.webContents===ctl?'controls':item.webContents.getURL().endsWith('/switcher.html')?'menu':'web';
   if(kind==='web')a.match(item.webContents.getURL(),/^http:\/\/(?:127\.0\.0\.1|localhost):[0-9]+\//);
   if(kind==='controls'){
    const m=await ctl.executeJavaScript(code(profile));labels.controls=m;
    for(const key of ['#take','#stop'])a.ok(m.targets[key]?.hit,key+' must be reachable in '+id);
    if(id==='manual'||id==='notice')a.ok(b.height<=104);else a.ok(b.height>104);
   }
   await add(item.webContents,kind,b);
  }
  const width=Math.round(dimensions[0]*dpr),height=Math.round(dimensions[1]*dpr);
  const result=await evaluate(async(images,w,h,k)=>{
   const c=document.createElement('canvas');c.width=w;c.height=h;const cx=c.getContext('2d');
   for(const {image,bounds:b} of images){const im=new Image();im.src=image;await im.decode();
    const x=Math.round(k*b.x),y=Math.round(k*b.y);
    cx.drawImage(im,x,y,Math.round((b.x+b.width)*k)-x,Math.round((b.y+b.height)*k)-y);
   }
   return c.toDataURL().split(',')[1];
  },images,width,height,dpr);
  const file=path.join(qa,id+'.png');fs.writeFileSync(file,Buffer.from(result,'base64'),{flag:'wx'});
  Object.assign(labels,{width,height,sha256:fileHash(file)});report.states.push(labels);
  console.log('VIS',dpr,id,width,height,labels.layers.map(x=>x.kind).join('/'));put('visual.json');
 };
 const shortcut=async(key,modifiers)=>{
  for(const type of ['keyDown','keyUp'])wc.sendInputEvent({type,keyCode:key,modifiers});
  await sleep(150);
 };
 try{
  win.setContentSize(...BOX);await sleep(270);
  // Off-screen frameless Windows return different client and outer sizes.
  // Measure the actual client viewport and correct the *window*, not pixels.
  report.windowCalibration=[];let requested=[...BOX],best={distance:Infinity};
  for(let attempt=0;attempt<9;attempt++){
   const [w,h]=win.getContentSize(),b=win.getBounds();report.windowCalibration.push({content:[w,h],requested:[...requested],outer:[b.width,b.height]});
   const distance=Math.max(Math.abs(w-BOX[0]),Math.abs(h-BOX[1]));
   if(distance<best.distance)best={distance,requested:[...requested]};
   if(distance===0)break;
   const bounded=x=>attempt>2?Math.sign(x):x;
   requested=[requested[0]+bounded(BOX[0]-w),requested[1]+bounded(BOX[1]-h)];
   win.setContentSize(...requested);await sleep(190);
  }
  console.log('Calibration',dpr,best);
  win.setContentSize(...best.requested);await sleep(240);
  await invoke('settingsUpdate',{values:{motion:true,theme:'light',vertical:false,bookmarksBar:false}});
  await wait(()=>evaluate(()=>document.documentElement.dataset.theme==='light'&&!!document.getElementById('home-search')));
  await evaluate(instrument);await ctl.executeJavaScript(code(instrument));
  await capture('home');
  await shortcut('L',['control']);await wait(()=>evaluate(()=>document.activeElement.id==='address'));
  report.steps.push('Ctrl+L:focus-address');await invoke('escape');
  const home=(await state()).current;
  const live=await invoke('demoTask',{mode:'library'});const challenge=await invoke('demoTask',{mode:'verify'});
  a.equal((await state()).current,home);report.steps.push('background:no-switch');
  await shortcut('S',['control','shift']);await wait(()=>evaluate(()=>document.querySelectorAll('.card').length===3));
  report.steps.push('Ctrl+Shift+S:overview');await capture('overview');
  await nativeClick(wc,'.card.running .thumb');await mode('running');a.equal((await state()).current,live);await sleep(500);
  report.steps.push('select-running');await capture('running');
  await invoke('switchSpace',{spaceId:challenge});await mode('waiting');await capture('waiting');
  const p=(await focused()).active,page=locate('/verify');a.ok(page);
  await nativeClick(ctl,'#take');await mode('manual');report.steps.push('take:manual');await capture('manual');
  await nativeClick(ctl,'#take');await wait(()=>ctl.executeJavaScript("!document.querySelector('#notice').hidden"),3600);
  a.equal((await focused()).status,'manual');report.steps.push('early-return:blocked');await capture('notice');
  // A commit can precede completion. Wait for this one navigation only;
  // never retry human confirmation, handback, or the preceding action.
  report.handoffLoad=await localHandoff({original:page,state,nativeClick,wait,spaceId:challenge});
  a.equal(locate('/verified'),page);a.equal((await focused()).status,'manual');
  report.steps.push('manual-complete:still-paused');await nativeClick(ctl,'#take');await mode('running');
  a.equal((await focused()).active,p);a.equal(locate('/verified'),page);
  a.equal(await ctl.executeJavaScript("document.querySelector('#notice').hidden"),true);
  report.steps.push('resume:same-page');await sleep(480);await capture('resumed');
  await invoke('finish');await wait(()=>!view().getVisible());report.steps.push('finish:detached');await capture('finished');
  report.motion={chrome:await evaluate(()=>window.motionEvents),controls:await ctl.executeJavaScript('window.motionEvents')};
  a.equal(report.states.length,8);a.equal(report.steps.length,9);
  const ids=report.states.map(x=>x.id);a.equal(new Set(ids).size,8);
  for(const index of [2,3,4,5,6])a.ok(report.states[index].controls);
  a.ok(report.states[5].controls.targets['#notice']&&!report.states[6].controls.targets['#notice']);
  a.ok(!report.states[7].controls);a.deepEqual(errors,[]);
  if(!report.states[0].metrics.reduced){
   const all=Object.values(report.motion).flat();
   for(const key of ['overview','cardin','sweep','depart']){
    a.ok(all.some(x=>x.animation===key&&x.kind==='animationend'),key+' end event missing');
   }
  }
  a.equal(verify().manifest,report.build);
  report.status='passed';report.completed=new Date().toISOString();put('visual.json');
 }finally{wc.setBackgroundThrottling(original[0]);ctl.setBackgroundThrottling(original[1])}
},245000);
