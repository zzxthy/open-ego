'use strict';
// Explicitly supplied, non-sensitive side-by-side reference only. Never read
// desktop frames, start vendor clients, or share their assets in the source ZIP.
const {app,nativeImage}=require('electron');
const {dev,root}=require('./runtime.cjs'),{verifyArchive,dest,states,expectedScales}=require('./visual-check.cjs');
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict'),crypto=require('node:crypto');
const {boxes,pixels,geometry,timing,preconditions,selfTest}=require('./visual-metrics.cjs');
const qa=process.env.OPEN_EGO_QA_DIR;
a.ok(qa&&path.dirname(qa)===path.join(dev,'qa')&&path.basename(qa).startsWith('run-'));
app.setPath('userData',qa);
const load=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
function dir(p){
 const st=fs.lstatSync(p);a.ok(st.isDirectory()&&!st.isSymbolicLink());
 a.equal(fs.realpathSync.native(p).toLowerCase(),path.resolve(p).toLowerCase());
 return p;
}
function read(folder,name,limit){
 const p=path.join(dir(folder),name);a.equal(path.dirname(p),folder);
 const st=fs.lstatSync(p);a.ok(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<=limit);
 const data=fs.readFileSync(p);a.equal(data.length,st.size);return data;
}
function decode(folder,name,w,h){
 const b=read(folder,name+'.png',25*1024*1024);a.ok(b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),'PNG required');
 a.equal(b.subarray(12,16).toString(),'IHDR');a.equal(b.readUInt32BE(16),w,'Native width differs: no resampling');
 a.equal(b.readUInt32BE(20),h,'Native height differs: no resampling');
 a.ok(w*h<=4096*3072&&b[24]===8&&[2,6].includes(b[25]),'Use RGB or RGBA 8-bit PNG');
 const im=nativeImage.createFromBuffer(b);a.ok(!im.isEmpty());a.deepEqual(im.getSize(),{width:w,height:h});
 const bitmap=im.toBitmap();a.equal(bitmap.length,w*h*4);
 return {bitmap,sha256:sha(b)};
}
function proposal(run){
 const {dpi,windows,locale,style,motionEnabled,fixture}=run;
 return {dpi,windows,locale,style,motionEnabled,fixture,font:run.states[0].metrics.font,motionReduced:run.states[0].metrics.reduced,
  steps:[],timing:{},states:run.states.map(s=>({id:s.id,width:s.width,height:s.height,targets:{}}))};
}
// Internal regression is deliberately separate from the licensed-product
// workflow. An earlier Open Ego build cannot act as an official reference.
function comparePrevious(id,archive,candidate,retake=false){
 a.match(id,/^[0-9a-f]{10}$/);a.notEqual(id,archive.build.slice(0,10));
 const folder=dir(path.join(root,'reports'));
 // A repaired capture worker must be run against both app revisions. A
 // retake lives beside the original set and must match its application hash.
 const records=retake?dir(path.join(folder,'paired-'+id)):folder;
 const baseline=read(records,retake?'visual-check.json':'visual-previous-'+id+'.json',256*1024);
 const previous=JSON.parse(baseline.toString('utf8'));
 a.match(previous.build,/^[0-9a-f]{64}$/);a.equal(previous.build.slice(0,10),id);
 a.equal(previous.officialReference,'not-available');a.equal(previous.status,'passed');
 a.equal(previous.source,archive.source);a.deepEqual(previous.inputs,archive.inputs);
 a.deepEqual(previous.steps,archive.steps);a.deepEqual(previous.states,states);
 a.deepEqual(previous.scales,expectedScales);a.deepEqual(previous.runs.map(r=>r.dpi),expectedScales);
 if(retake){
  const original=JSON.parse(read(folder,'visual-previous-'+id+'.json',256*1024).toString('utf8'));
  a.equal(original.build,previous.build);a.equal(original.status,'passed');
 }
 const before=dir(path.join(records,'visual-'+id));
 const result={status:'measured-not-approved',kind:'open-ego-previous-only',officialReference:'not-available',
  build:archive.build,previous:previous.build,matchedRetake:retake,manifestSha256:sha(baseline),currentSha256:sha(read(folder,'visual-check.json',256*1024)),
  comparator:sha(fs.readFileSync(__filename)),views:0,targets:0,movedTargets:0,missingTargets:0,hitChanges:0,maxAbsDip:0,
  measuredTimings:0,changedTimings:0,missingTimings:0,worstFrame:null,runs:[]};
 for(const [i,dpi] of expectedScales.entries()){
  const scale=String(dpi),source=dir(path.join(before,scale)),next=dir(path.join(dest,scale));
  const raw=read(source,'visual.json',2*1024*1024);a.equal(sha(raw),previous.runs[i].sha256);
  const prior=JSON.parse(raw.toString('utf8')),actual=candidate[i];
  a.equal(prior.build,previous.build);a.equal(prior.status,'passed');a.equal(prior.dpi,dpi);
  a.deepEqual(prior.states.map(s=>s.id),states);a.deepEqual(prior.steps,actual.steps);
  preconditions({...proposal(prior),steps:prior.steps},actual);
  for(const h of [prior.handoffLoad,actual.handoffLoad]){
   a.ok(h.manualBeforeReturn&&h.sameNativePage&&h.completedLoads===1);
   a.ok(h.observedMs>=h.finishedMs&&h.finishedMs>=h.commitMs&&h.commitMs>=0);
  }
  const timingReferences={};
  for(const x of Object.values(prior.motion).flat()){
   if(x.kind!=='animationend'||!['overview','cardin','rise','open','sweep','depart'].includes(x.animation))continue;
   const key={durationMs:x.elapsedMs,easing:x.easing};
   if(timingReferences[x.animation])a.deepEqual(timingReferences[x.animation],key);
   timingReferences[x.animation]=key;
  }
  const run={dpi,frames:[],motion:timing(timingReferences,actual.motion)};
  for(const row of run.motion){
   if(row.state!=='measured'){result.missingTimings++;continue}
   result.measuredTimings++;if(row.deltasMs.some(delta=>delta!==0)||row.sameEasing!==true)result.changedTimings++;
  }
  // Neither side recording an animation is also a missing comparison.
  result.missingTimings+=6-run.motion.length;
  for(const [j,old] of prior.states.entries()){
   const now=actual.states[j],name=old.id;a.equal(old.width,now.width);a.equal(old.height,now.height);
   const oldImage=decode(source,name,old.width,old.height),newImage=decode(next,name,now.width,now.height);
   a.equal(oldImage.sha256,old.sha256);a.equal(newImage.sha256,now.sha256);
   const metric=pixels(oldImage.bitmap,newImage.bitmap,old.width,old.height);
   const comparisons=geometry({targets:boxes(old)},now);
   for(const mark of comparisons){
    if(mark.state!=='measured'){result.missingTargets++;continue}
    result.targets++;if(mark.sameHit===false)result.hitChanges++;
    if(mark.maxAbsDip>0)result.movedTargets++;
    result.maxAbsDip=Math.max(result.maxAbsDip,mark.maxAbsDip);
   }
   if(!result.worstFrame||metric.percentAtLeast12>result.worstFrame.percentAtLeast12)
    result.worstFrame={dpi,id:name,percentAtLeast12:metric.percentAtLeast12};
   result.views++;run.frames.push({id:name,previous:old.sha256,current:now.sha256,metric,geometry:comparisons});
  }
  result.runs.push(run);
 }
 a.equal(result.views,archive.views);a.equal(result.measuredTimings+result.missingTimings,24);
 const file=path.join(folder,'visual-history-'+archive.build.slice(0,10)+'.json');
 if(fs.existsSync(file))a.deepEqual(JSON.parse(read(folder,path.basename(file),1024*1024).toString('utf8')),result);
 else fs.writeFileSync(file,JSON.stringify(result,null,2),{flag:'wx'});
 const {runs,...summary}=result;console.log('Open Ego internal comparison only:',JSON.stringify(summary));
}
function run(){
 const archive=verifyArchive(),checks=selfTest();const label=process.argv.find(a=>a.startsWith('--reference='));
 const prior=process.argv.find(a=>a.startsWith('--prior-open-ego='));
 const self=process.argv.includes('--check'),template=process.argv.includes('--template');a.equal([!!label,self,template,!!prior].filter(Boolean).length,1);
 const candidate=expectedScales.map(n=>load(path.join(dest,String(n),'visual.json')));
 const retake=process.argv.includes('--matched-retake');a.ok(!retake||prior,'A matched retake requires an internal previous ID');
 if(prior)return comparePrevious(prior.slice('--prior-open-ego='.length),archive,candidate,retake);
 if(template){
  const file=path.join(qa,'manifest.json');
  fs.writeFileSync(file,JSON.stringify({licensedReference:false,sanitized:false,sameWorkstation:false,clientVersion:'',measurements:candidate.map(proposal)},null,2),{flag:'wx'});
  console.log('Empty reference schema with required geometry:',file);return;
 }
 if(self){
  let decoded=0,preconditionChecks=0;
  // Verify that a JSON round trip preserves primitive settings. Motion
  // observations must never be mistaken for the enable/disable preference.
  for(const run of candidate){
   const roundtrip=JSON.parse(JSON.stringify({...proposal(run),steps:run.steps}));
   preconditions(roundtrip,run);a.throws(()=>preconditions({...roundtrip,motionEnabled:false},run),/Motion setting differs/);
   a.throws(()=>preconditions({...roundtrip,steps:[]},run),/Input path differs/);
   for(const frame of run.states)a.ok(geometry({targets:boxes(frame)},frame).every(x=>x.maxAbsDip===0&&x.sameHit===true));
   preconditionChecks++;
  }
  for(const run of candidate)for(const row of run.states){
   const {bitmap,sha256}=decode(path.join(dest,String(run.dpi)),row.id,row.width,row.height);
   a.equal(row.sha256,sha256);a.equal(pixels(bitmap,bitmap,row.width,row.height).changed,0);a.ok(Object.keys(boxes(row)).length>0);decoded++;
  }
  a.equal(decoded,archive.views);
  const output=path.join(root,'reports','visual-metrics.json');a.ok(!fs.existsSync(output)||!fs.lstatSync(output).isSymbolicLink());
  fs.writeFileSync(output,JSON.stringify({status:'passed',kind:'metric-self-check-only',build:archive.build,officialReference:'not-available',decoded,preconditionChecks,checks,completed:new Date().toISOString()},null,2));
  console.log('Self-check only:',decoded,'decoded, no vendor equality asserted');return;
 }
 const id=label.slice('--reference='.length);a.match(id,/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,45}$/);
 const source=dir(path.join(dir(path.join(dev,'approved-reference')),id));
 const manifest=read(source,'manifest.json',1024*1024),group=JSON.parse(manifest.toString('utf8'));
 a.equal(group.licensedReference,true);a.equal(group.sanitized,true);a.equal(group.sameWorkstation,true);a.match(group.clientVersion,/^\d+\.\d+\.\d+\.\d+$/);
 a.deepEqual(group.measurements.map(x=>x.dpi),expectedScales);
 const review={status:'measured-not-approved',scope:'Manual judgement required even if all pixel values match.',build:archive.build,
  referenceManifest:sha(manifest),clientVersion:group.clientVersion,results:[]};
 for(const [i,sample] of group.measurements.entries()){
  const actual=candidate[i];preconditions(sample,actual);a.deepEqual(sample.states.map(x=>x.id),states);
  const scale=String(sample.dpi),entry={dpi:sample.dpi,frames:[],motion:timing(sample.timing,actual.motion)};
  for(const [j,mark] of sample.states.entries()){
   const frame=actual.states[j];a.equal(frame.width,mark.width);a.equal(frame.height,mark.height);
   const ours=decode(path.join(dest,scale),frame.id,frame.width,frame.height);a.equal(ours.sha256,frame.sha256);
   const ref=decode(path.join(source,scale),frame.id,frame.width,frame.height);
   entry.frames.push({id:frame.id,candidate:ours.sha256,reference:ref.sha256,
    metric:pixels(ref.bitmap,ours.bitmap,frame.width,frame.height),geometry:geometry(mark,frame)});
  }
  review.results.push(entry);
 }
 const output=path.join(qa,'reference-metrics.json');
 fs.writeFileSync(output,JSON.stringify(review,null,2),{flag:'wx'});console.log('Measured only; human review required:',output);
}
app.whenReady().then(run).then(()=>app.exit(0),e=>{console.error(e.message?.slice(0,220));app.exit(1)});
