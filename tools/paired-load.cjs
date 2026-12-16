'use strict';
// Deterministic offline audit of the ABBAAB diagnostics. Reads only synthetic
// run records; never launches a browser, enumerates other processes or reads
// native profile contents. Historical validation receipts anchor each build.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {root}=require('./runtime.cjs'),{verify}=require('./inputs.cjs');
const {fileHash}=require('../packages/storage/releases.cjs');
const reports=path.join(root,'reports');
const order=['a1','b1','b2','a2','a3','b3'];
const samplers=['tests/load.e2e.cjs','tests/load-worker.cjs','tests/runtime.cjs','tools/inputs.cjs','tools/runtime.cjs'];
const siteDigest='4f11234f01fc7d87c542f7d5b2954249d1b11c3f695d421f149372ddb5d33491';
const label='load-pair-6708b9bbeb';
const round=(n,digits=1)=>+n.toFixed(digits);
const median=series=>{assert.equal(series.length,3);return series.slice().sort((a,b)=>a-b)[1]};
function source(file){
 assert.match(file,/^[a-z0-9-]+$/);
 const p=path.join(reports,file+'.json');
 assert.equal(fs.realpathSync(p),p);assert.ok(fs.statSync(p).size<3*1024*1024);return p;
}
function compare(before,after){
 const start=median(before),end=median(after);assert.ok(start>0&&end>0);
 return {before,after,start,end,percent:round(100*(end/start-1)),review:end>start*1.2};
}
function checkLog(report,anchor,deep){
 assert.equal(report.build,anchor.buildDigest);assert.deepEqual(report.inputs,anchor.inputs);
 assert.equal(report.status,'passed');assert.equal(report.mode,'short');
 assert.ok(Date.parse(report.started)<Date.parse(report.completed));
 assert.deepEqual([report.rounds,report.cycles,report.invalidRefs],[100,30,100]);
 for(const name of ['focusChanges','domBlur','clipboardCalls','finalViews','finalTracked'])assert.equal(report[name],0);
 assert.deepEqual(report.measurements.map(r=>r.concurrency),[1,2,4]);
 for(const row of report.measurements){
  const s=row.samples;assert.equal(s.length,30);const times=s.map(x=>x.ms).sort((a,b)=>a-b);
  assert.equal(row.p50,times[14]);assert.equal(row.p95,times[28]);assert.equal(row.maxMiB,Math.max(...s.map(x=>x.workingSetMiB)));
  for(const x of s){
   assert.ok(x.ms>0&&x.workingSetMiB>0&&x.processes>=5);assert.equal(x.nodes,48*row.concurrency);
   assert.equal(x.bytes,1+6679*row.concurrency);
   if(!deep)continue;
   assert.ok(x.privateMiB>0);assert.equal(x.parts.length,x.processes);
   for(const key of ['workingSetMiB','privateMiB']){
    const sum=x.parts.reduce((n,p)=>{assert.ok(Number.isFinite(p[key])&&p[key]>=0);return n+p[key]},0);
    assert.ok(Math.abs(x[key]-sum)<=0.051*(x.processes+1));
   }
  }
 }
}
function pairs(read,phase,anchors,soak){
 const numbered=order.map(id=>read('load-pair-'+phase+'-'+id));
 const [first]=numbered;
 for(const [i,r] of numbered.entries()){
  checkLog(r,anchors[order[i][0]],true);
  assert.equal(r.inputDigest,first.inputDigest);assert.equal(r.electron,first.electron);assert.equal(r.chrome,first.chrome);
  if(i)assert.ok(Date.parse(r.started)>=Date.parse(numbered[i-1].completed));
  if(!soak)continue;
  if(phase==='after')assert.ok(Date.parse(r.started)>Date.parse(soak.completed));
  else assert.ok(Date.parse(r.started)>Date.parse(soak.soakStart)&&Date.parse(r.completed)<Date.parse(soak.completed));
 }
 const rows=[1,2,4].map((concurrency,i)=>{
  const methods={
   p50Ms:q=>q.p50,p95Ms:q=>q.p95,peakWorkingSetMiB:q=>q.maxMiB,
   peakPrivateMiB:q=>Math.max(...q.samples.map(x=>x.privateMiB)),
   peakTabPrivateMiB:q=>Math.max(...q.samples.map(x=>round(x.parts.reduce((n,v)=>n+(v.kind==='Tab'?v.privateMiB:0),0)))),
   peakGPUPrivateMiB:q=>Math.max(...q.samples.map(x=>round(x.parts.reduce((n,v)=>n+(v.kind==='GPU'?v.privateMiB:0),0))))
  };
  const group=c=>numbered.filter((x,k)=>order[k][0]===c).map(r=>r.measurements[i]);
  const peaks=c=>group(c).map(q=>Math.max(...q.samples.map(s=>s.ms)));
  const over50=c=>group(c).map(q=>q.samples.filter(x=>x.ms>=50).length);
  return {concurrency,...Object.fromEntries(Object.entries(methods).map(([k,f])=>[k,compare(group('a').map(f),group('b').map(f))])),
   worstMs:{before:peaks('a'),after:peaks('b')},atLeast50ms:{before:over50('a'),after:over50('b')}};
 });
 return {phase,started:first.started,completed:numbered.at(-1).completed,order,processes:6,samples:540,rows};
}
function collect(final){
 const inputs=Object.create(null),read=file=>{
  const p=source(file),hash=fileHash(p);
  if(inputs[file+'.json'])assert.equal(inputs[file+'.json'],hash);
  inputs[file+'.json']=hash;return JSON.parse(fs.readFileSync(p,'utf8'));
 };
 const build=verify().manifest,anchors={a:read('validation-observed-66420c4350'),b:read('validation')};
 assert.equal(anchors.a.buildDigest,'66420c4350e4420b2399d3d1b36c43d08d4c0c891701a73cb5f997fcae5bef41');
 assert.equal(anchors.b.buildDigest,build);assert.equal(build.slice(0,10),label.slice(-10));
 for(const gate of Object.values(anchors)){
  assert.equal(gate.status,'passed');assert.equal(gate.steps.length,24);
  for(const file of samplers)assert.equal(gate.suiteInputs[file],fileHash(path.join(root,file)));
 }
 assert.equal(fileHash(path.join(root,'fixtures/site.cjs')),siteDigest);
 const baseline=read('load-soak'),repeat=read('load-comparison');
 assert.equal(repeat.build,build);assert.equal(repeat.observations,270);assert.equal(baseline.status,'passed');
 const runs=[1,2,3].map(n=>read('load-repeat-'+n));
 for(const [i,r] of runs.entries()){
  checkLog(r,anchors.b,false);
  if(i)assert.ok(Date.parse(r.started)>=Date.parse(runs[i-1].completed));
 }
 for(const [i,m] of repeat.measurements.entries()){
  const init=baseline.measurements[i];
  assert.equal(m.initialP95,init.p95);assert.equal(m.initialPeakMiB,init.maxMiB);
  assert.deepEqual(m.retestP95,runs.map(x=>x.measurements[i].p95));
  assert.deepEqual(m.retestPeakMiB,runs.map(x=>x.measurements[i].maxMiB));
  assert.equal(m.medianP95,median(m.retestP95));assert.equal(m.review,m.medianP95>1.2*init.p95);
  assert.equal(m.reviewPeak,Math.max(...m.retestPeakMiB)>1.2*init.maxMiB);
  assert.equal(m.deltaPercent,round(100*(m.medianP95/init.p95-1)));
 }
 const soak=final?read('load-aligned'):null;
 if(soak){
  assert.equal(soak.build,build);assert.equal(soak.status,'passed');assert.ok(soak.durationMs>=3600000);
  assert.ok(Date.parse(soak.soakStart)<Date.parse(runs[0].started)&&Date.parse(soak.completed)>Date.parse(runs[2].completed));
 }
 const phases=(final?['during','after']:['during']).map(s=>pairs(read,s,anchors,soak));
 // A changed percentile, private memory sum, node count or build must be rejected.
 const rejections=[];
 for(const [key,change] of [
  ['timing',r=>r.measurements[0].p95+=0.1],
  ['private-bytes',r=>r.measurements[1].samples[0].privateMiB+=10],
  ['different-workload',r=>r.measurements[2].samples[1].nodes--],
  ['other-build',r=>r.build=build],
  ['missing-cleanup',r=>r.finalViews=1],
 ]){
  const r=read('load-pair-during-a1');change(r);assert.throws(()=>checkLog(r,anchors.a,true),assert.AssertionError);rejections.push(key);
 }
 return {status:final?'checked-not-approved':'preview-only',release:anchors.b.release,build,previous:anchors.a.buildDigest,
  source:fileHash(__filename),fixture:siteDigest,sampler:samplers.map(f=>({file:f,sha256:anchors.b.suiteInputs[f]})),
  method:'Six fresh processes per phase (A1/B1/B2/A2/A3/B3). Thirty repetitions per concurrency. Median of three per-process results. Relative increases above 20% trigger review, not automatic acceptance. p95 is the 29th of 30. No shared-OS isolation.',
  scope:'App tree only. Summed working sets may count shared pages repeatedly. Private bytes are not necessarily resident. Compare each process against the reference, not against the entire computer.',
  baseline:repeat.measurements,rejections,phases,inputs};
}
function run(mode){
 assert.ok(['--preview','--build','--verify'].includes(mode));
 const result=collect(mode!=='--preview');
 if(mode!=='--preview'){
  const file=path.join(reports,label+'.json');
  if(mode==='--build'&&!fs.existsSync(file))fs.writeFileSync(file,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  assert.deepEqual(JSON.parse(fs.readFileSync(source(label),'utf8')),JSON.parse(JSON.stringify(result)));
 }
 return result;
}
module.exports={run};
if(require.main===module){
 const r=run(process.argv[2]);
 console.log(r.status,r.phases.length*540,'observations,',r.rejections.length,'negative checks');
 for(const phase of r.phases)for(const row of phase.rows)
  console.log(phase.phase,row.concurrency,...['p95Ms','peakWorkingSetMiB','peakPrivateMiB'].map(k=>k+' '+row[k].start+' -> '+row[k].end+' ('+row[k].percent+'%)'),'p95 max',Math.max(...row.p95Ms.after),'sample max',Math.max(...row.worstMs.after));
}
