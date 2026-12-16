'use strict';
const assert=require('node:assert/strict');
const selected=['#take','#stop','.top','.toolbar','.omni','#spaces','.tab.active','.card.current','.card.running','.card.waiting','.overview','.home','.chipButton'];
const finite=n=>Number.isFinite(n)&&Math.abs(n)<=20000;
const validRect=b=>b&&[b.x,b.y,b.w,b.h].every(finite)&&b.w>0&&b.h>0;
const round=v=>Math.round(v*1000)/1000;
function pixels(first,second,w,h){
 assert.ok(Number.isInteger(w)&&w>0&&w<=4096&&Number.isInteger(h)&&h>0&&h<=3072);
 assert.equal(first.length,second.length);assert.equal(first.length,w*h*4);
 let mismatch=0,visible=0,absolute=0,peak=0,moving=0;const tiles=new Array(24).fill(0);
 for(let i=0;i<w*h;i++){
  const j=i*4;
  const a=Math.abs(first[j]-second[j]),b=Math.abs(first[j+1]-second[j+1]),c=Math.abs(first[j+2]-second[j+2]),d=Math.abs(first[j+3]-second[j+3]);
  const hi=Math.max(a,b,c,d);absolute+=a+b+c+d;peak=Math.max(hi,peak);
  if(hi>0)mismatch++;
  if(hi>=12){visible++;const x=i%w,y=Math.floor(i/w);tiles[Math.floor(y*4/h)*6+Math.floor(x*6/w)]++}
  if(hi>=48)moving++;
 }
 return {pixels:w*h,changed:mismatch,atLeast12:visible,atLeast48:moving,percentAtLeast12:round(100*visible/(w*h)),
  meanAbsoluteChannel:round(absolute/(w*h*4)),peak,regions6x4:tiles};
}
function boxes(state){
 const out={};
 for(const k of selected){
  const chrome=state.metrics?.targets?.[k],control=state.controls?.targets?.[k];
  if(!chrome&&!control)continue;
  const box=chrome||control;
  assert.ok(validRect(box));
  const layer=control?state.layers?.find(x=>x.kind==='controls')?.bounds:{x:0,y:0};
  assert.ok(finite(layer?.x)&&finite(layer?.y));
  out[k]={x:layer.x+box.x,y:layer.y+box.y,w:box.w,h:box.h,hit:box.hit};
 }
 return out;
}
function geometry(ref,actual){
 const expected=ref.targets||{},seen=boxes(actual),items=[];
 for(const k of selected){
  const a=expected[k],b=seen[k];if(!a&&!b)continue;
  if(!a||!b){items.push({target:k,state:!a?'missing-reference':'missing-candidate'});continue}
  assert.ok(validRect(a));
  const deltas=Object.fromEntries(['x','y','w','h'].map(key=>[key,round(b[key]-a[key])]));
  items.push({target:k,state:'measured',dip:deltas,maxAbsDip:Math.max(...Object.values(deltas).map(Math.abs)),
   sameHit:typeof a.hit==='boolean'?a.hit===b.hit:null});
 }
 return items;
}
function timing(reference,observed){
 const result=[];
 for(const animation of ['overview','cardin','open','sweep','depart','rise']){
  const a=reference?.[animation],b=Object.values(observed).flat().filter(x=>x.animation===animation&&x.kind==='animationend');
  if(!a&&!b.length)continue;
  if(!a||!b.length){result.push({animation,state:a?'missing-candidate':'missing-reference'});continue}
  assert.ok(finite(a.durationMs)&&a.durationMs>=0);
  result.push({animation,state:'measured',deltasMs:b.map(x=>round(x.elapsedMs-a.durationMs)),
   sameEasing:typeof a.easing==='string'?b.every(x=>a.easing===x.easing):null,observations:b.length});
 }
 return result;
}
function preconditions(expected,actual){
 assert.equal(expected.dpi,actual.dpi,'DPI differs');assert.equal(expected.windows,actual.windows,'OS build differs');
 assert.equal(expected.locale,actual.locale,'Language differs');assert.equal(expected.style,actual.style,'Theme differs');
 assert.equal(expected.fixture,actual.fixture,'Fixture differs');assert.equal(actual.motionEnabled,true,'Candidate motion flag absent');assert.equal(expected.motionEnabled,actual.motionEnabled,'Motion setting differs');
 assert.equal(expected.font,actual.states[0].metrics.font,'Fonts differ');
 assert.equal(expected.motionReduced,actual.states[0].metrics.reduced,'Reduced-motion differs');
 assert.deepEqual(expected.steps,actual.steps,'Input path differs');
}
function selfTest(){
 const a=Buffer.alloc(64,80),b=Buffer.from(a);
 assert.equal(pixels(a,b,4,4).changed,0);b[21]=141;
 const changed=pixels(a,b,4,4);assert.equal(changed.changed,1);assert.equal(changed.atLeast12,1);assert.equal(changed.peak,61);
 assert.throws(()=>pixels(a,b,2,2));
 const example={controls:{targets:{'#take':{x:8,y:10,w:50,h:20,hit:true}}},layers:[{kind:'controls',bounds:{x:400,y:700}}]};
 const metrics=geometry({targets:{'#take':{x:406,y:710,w:48,h:20,hit:false}}},example);
 assert.deepEqual(metrics[0].dip,{x:2,y:0,w:2,h:0});assert.equal(metrics[0].sameHit,false);
 assert.equal(geometry({},example)[0].state,'missing-reference');
 assert.deepEqual(timing({sweep:{durationMs:520}},{controls:[{animation:'sweep',kind:'animationend',elapsedMs:560}]})[0].deltasMs,[40]);
 assert.throws(()=>preconditions({dpi:125},{dpi:100}),/DPI differs/);
 assert.throws(()=>preconditions({dpi:125,windows:'a'},{dpi:125,windows:'b'}),/OS build differs/);
 return {identical:true,onePixelDetected:true,sizeRejected:true,offsetTranslated:true,missingBoxExplicit:true,motionDelta:true,dpiRejected:true,otherOSRejected:true};
}
module.exports={pixels,geometry,timing,preconditions,boxes,selfTest};
if(require.main===module)console.log('Visual metric self-checks',selfTest());
