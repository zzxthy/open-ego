'use strict';
const {app,BrowserWindow,webContents}=require('electron');
const path=require('node:path'),fs=require('node:fs'),{sleep}=require('../packages/policy/index.cjs');
const qa=process.env.OPEN_EGO_QA_DIR;
if(!qa||!path.basename(qa).startsWith('run-')||!process.argv.includes('--qa')||!process.argv.includes('--demo'))throw Error('Use isolated demo harness only');
const errors=[];app.on('child-process-gone',(_event,d)=>console.log('Open Ego helper exit',d.type,d.reason));app.on('render-process-gone',(_event,_wc,d)=>console.log('Open Ego renderer exited',d.reason));for(const ev of ['before-quit','will-quit','quit'])app.on(ev,()=>console.log('QA '+ev,new Date().toISOString()));app.on('web-contents-created',(_,wc)=>{
 wc.on('console-message',details=>{if(details.level==='error'||details.level==='warning'&&!details.message.includes('Electron Security Warning')){
  const error=details.message.slice(0,300);console.log('qa renderer',error);if(details.level==='error')errors.push(error)
 }});
 wc.on('preload-error',(_e,file,error)=>{console.error('preload error',path.basename(file),error.message);errors.push(error.message)});
 wc.on('did-fail-load',(_e,code,message,url)=>{if(url.startsWith('file:'))console.error('Failed local load',message,code)});
});
require('../dist/main.cjs');
async function wait(fn,timeout=7000){
 const end=Date.now()+timeout;let old;
 while(Date.now()<end){try{old=await fn();if(old)return old}catch(e){old=e.message}await sleep(50)}
 throw Error('Condition timed out: '+String(old).slice(0,260));
}
async function start(){
 await app.whenReady();
 const coldStart=Date.now();
 const win=await wait(()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/index.html')),150000);
 console.log('Open Ego window startup (ms)',Date.now()-coldStart);
 const wc=win.webContents;
 const evaluate=(f,...args)=>wc.executeJavaScript('('+f.toString()+')(...'+JSON.stringify(args)+')',true);
 const state=()=>evaluate(()=>window.openEgo.invoke('initial'));
 const invoke=async(op,args={})=>{
   let timer;if(op==='runBuiltin')console.log('UI artifact request:',args.action);
   try{return await Promise.race([evaluate((op,args)=>window.openEgo.invoke(op,args),op,args),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Unfinished UI operation: '+op)),30000)})])}
   finally{clearTimeout(timer)}
  };
 const locate=pattern=>webContents.getAllWebContents().find(w=>w.getURL().includes(pattern));
 const guest=(pattern,expression)=>{const target=locate(pattern);if(!target)throw Error('Missing QA window '+pattern);return target.executeJavaScript(expression,true)};
 const click=async selector=>{
  await wait(()=>evaluate(sel=>!!document.querySelector(sel),selector));
  await evaluate(sel=>document.querySelector(sel).click(),selector);await sleep(80);
 };
 const nativeClick=async(wc,sel)=>{
  const xy=await wc.executeJavaScript('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');if(!e)throw Error("Missing target");e.scrollIntoView({block:"nearest"});const b=e.getBoundingClientRect();return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)}})()');
  wc.sendInputEvent({type:'mouseMove',...xy});wc.sendInputEvent({type:'mouseDown',...xy,button:'left',clickCount:1});
  wc.sendInputEvent({type:'mouseUp',...xy,button:'left',clickCount:1});await sleep(160);
 };
 const snap=async(name,kind='window')=>{
  await sleep(400);
  const dir=path.join(__dirname,process.argv.includes('--software-rendering')?'../reports/ui-software':'../reports/ui');fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,name+'.png');const target=kind==='window'?win:kind==='shell'?wc:locate(kind);
  const capture=async (target,role)=>{let err;
   for(let i=0;i<4;i++){let timer;try{const img=await Promise.race([target.capturePage(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('surface not ready')),3000)})]);if(!img.isEmpty())return img}catch(e){err=e}finally{clearTimeout(timer)}await sleep(130)}
   throw Error(name+': '+role+' capture failed: '+err?.message);
  };
  // A throttled, non-foreground QA renderer can legitimately be midway
  // through a theme transition after 400 ms. Capture settled state, not a
  // mixture of old icon colors and the new toolbar. Do not force the result
  // by removing animations or issuing the action again.
  if(kind==='window'||kind==='shell'){
   const previous=wc.getBackgroundThrottling();wc.setBackgroundThrottling(false);
   try{
    const settled=await evaluate(async()=>{
     const frame=()=>new Promise(r=>requestAnimationFrame(r)),end=performance.now()+4800;
     await document.fonts.ready;let stable=0;
     while(performance.now()<end){
      await frame();
      const pending=document.getAnimations().filter(x=>Number.isFinite(x.effect?.getComputedTiming().endTime)&&['pending','running'].includes(x.playState));
      if(pending.length===0)stable++;else stable=0;
      if(stable>=3)return true;
     }
     return false;
    });
    if(!settled)throw Error(name+': finite UI motion did not settle');
   }finally{wc.setBackgroundThrottling(previous)}
  }
  const img=await capture(target,kind);
  if(kind!=='window'){fs.writeFileSync(file,img.toPNG());return file}
  // A BrowserWindow capture omits native child views on Windows. Composite
  // only actual captured surfaces, in native z-order, at reported DIP bounds.
  const [width,height]=win.getContentSize(),layers=[{image:img.toDataURL(),x:0,y:0,width,height,role:'chrome'}];
  for(const view of win.contentView.children){
   if(!view.getVisible()||!view.webContents||view.webContents.isDestroyed())continue;
   const b=view.getBounds();if(b.x>=width||b.y>=height||b.width<=0||b.height<=0)continue;
   const role=view.webContents.getURL().endsWith('/controls.html')?'controls':view.webContents.getURL().endsWith('/switcher.html')?'switcher':'page';
   const captured=await capture(view.webContents,role+' '+JSON.stringify(b));
   layers.push({...b,role,image:captured.toDataURL()});
  }
  const png=await evaluate(async(w,h,layers)=>{
   const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');
   for(const layer of layers){
    const image=new Image();image.src=layer.image;await image.decode();ctx.drawImage(image,layer.x,layer.y,layer.width,layer.height);
   }return canvas.toDataURL('image/png').split(',')[1];
  },width,height,layers);
  fs.writeFileSync(file,Buffer.from(png,'base64'));fs.writeFileSync(file.replace(/\.png$/,'.json'),JSON.stringify(layers.map(({image,...rest})=>rest),null,2));return file;
 };
 const page={url:()=>wc.getURL(),locator:sel=>({click:()=>click(sel),waitFor:()=>wait(()=>evaluate(s=>!!document.querySelector(s),sel))}),waitForTimeout:sleep};
 await wait(()=>evaluate(()=>!!document.querySelector('#spaces')),20000);
 return {page,app,win,wc,qa,windowReadyMs:Date.now()-coldStart,errors,state,invoke,guest,wait,snap,evaluate,locate,nativeClick,click,close:async()=>{await sleep(100)}};
}
function run(fn,timeout=90000){
 const timer=setTimeout(()=>{console.error('UI TEST TIMEOUT');app.exit(1)},timeout);
 start().then(fn).then(()=>{clearTimeout(timer);app.quit()},e=>{console.error('UI TEST FAIL',e.stack||e);app.exit(1)});
}
module.exports={start,run};
