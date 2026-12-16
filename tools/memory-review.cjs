'use strict';
// Read-only analysis of short, alternating replicas. No OS-wide process list.
// Use --history for the first comparison (with two independent soaks in flight).
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {root}=require('./runtime.cjs'),{fileHash}=require('../packages/storage/releases.cjs');
const at=name=>path.join(root,'reports',name+'.json'),historical=process.argv.includes('--history');
const initial='9ee2f7f9eac9fd4d823a0e3cead9de44eff67c7175035fc5ef178b79dd8aebeb';
const current=historical?'3329926ef54ef1878fb16b489384268b8762ec6bcdfa80b4f639ccf3a6e28c29':require('./inputs.cjs').verify().manifest;
const n=(x,dp=1)=>Number(x.toFixed(dp));
const median=xs=>{const ys=[...xs].sort((a,b)=>a-b);return n(ys[(ys.length-1)/2],2)};
const pct=(x,y)=>n((y/x-1)*100);
function panel(prefix,build){
 return [1,2,3].map(num=>{
  const name='load-memory-'+prefix+num;
  const log=JSON.parse(fs.readFileSync(at(name),'utf8'));
  a.equal(log.build,build);a.equal(log.status,'passed');a.equal(log.mode,'short');
  a.deepEqual(log.measurements.map(r=>r.concurrency),[1,2,4]);a.equal(log.rounds,100);
  a.equal(log.domBlur,0);a.equal(log.focusChanges,0);a.equal(log.clipboardCalls,0);
  a.equal(log.finalViews,0);a.equal(log.finalTracked,0);a.equal(log.cycles,30);a.equal(log.invalidRefs,100);
  a.ok(Date.parse(log.completed)>Date.parse(log.started));
  for(const row of log.measurements){
   a.equal(row.samples.length,30);
   for(const x of row.samples){
    a.ok(x.privateMiB>0&&x.workingSetMiB>0);a.equal(x.parts.length,x.processes);
    for(const field of ['workingSetMiB','privateMiB']){
     a.ok(x.parts.every(p=>p[field]>=0));
     a.ok(Math.abs(x[field]-x.parts.reduce((sum,p)=>sum+p[field],0))<=x.processes*0.06);
    }
   }
  }
  return {...log,file:name+'.json',sha256:fileHash(at(name))};
 });
}
const left=panel(historical?'9ee2f-':'ref-',initial),right=panel(historical?'33299-':'',current);
const ordered=[...left,...right].sort((x,y)=>Date.parse(x.started)-Date.parse(y.started));
a.equal(new Set(ordered.map(x=>x.electron)).size,1);a.equal(new Set(ordered.map(x=>x.chrome)).size,1);
a.equal(new Set(ordered.map(x=>x.inputDigest)).size,1);
const order=ordered.map(x=>x.build===initial?'A':'B').join('');
a.equal(order,'ABBAAB');
for(let i=1;i<ordered.length;i++)a.ok(Date.parse(ordered[i-1].completed)<=Date.parse(ordered[i].started));
const measurements=[1,2,4].map((concurrency,index)=>{
 const summarize=run=>{
  const {samples,p95,maxMiB}=run.measurements[index];
  const byKind=kind=>Math.max(...samples.map(x=>n(x.parts.filter(p=>p.kind===kind).reduce((s,p)=>s+p.privateMiB,0))));
  return {p95Ms:p95,peakWorkingSetMiB:maxMiB,peakPrivateMiB:Math.max(...samples.map(x=>x.privateMiB)),
   tabPeakPrivateMiB:byKind('Tab'),gpuPeakPrivateMiB:byKind('GPU')};
 };
 const l=left.map(summarize),r=right.map(summarize);
 const compare=key=>{
  const before=l.map(row=>row[key]),after=r.map(row=>row[key]),leftMedian=median(before),rightMedian=median(after);
  a.ok(leftMedian>0);
  return {before,after,leftMedian,rightMedian,deltaPercent:pct(leftMedian,rightMedian),review:rightMedian>1.2*leftMedian};
 };
 return {concurrency,...Object.fromEntries(Object.keys(l[0]).map(k=>[k,compare(k)]))};
});
const result={status:'passed',scope:historical?'Historical diagnostic. Two independent background soaks were active. Not the final UI release.':
 'Same-host sequential paired diagnostic after the project soaks. No claim of a quiescent OS.',
 method:'A/B/B/A/A/B. Fresh process and user data each time. At 1/2/4 active tasks take 30 samples each of snapshot + click. Per-group median of each run p95 and peak. 20% review flags, not a release threshold or causal attribution.',
 metric:'Electron app.getAppMetrics for the app process tree, KiB / 1024. Summed working sets can count shared pages multiple times; Windows private bytes are a separate measure, not necessarily resident.',
 source:'https://www.electronjs.org/docs/latest/api/structures/memory-info',
 referenceBuild:initial,comparisonBuild:current,electron:ordered[0].electron,chromium:ordered[0].chrome,order,operations:540,
 inputs:ordered.map(({file,sha256,started,completed})=>({file,sha256,started,completed})),measurements};
fs.writeFileSync(at(historical?'memory-review':'memory-final'),JSON.stringify(result,null,2));
console.log('Runs:',order,result.operations);
for(const row of measurements)console.log(row.concurrency,...Object.entries(row).slice(1).map(([k,x])=>k+' '+x.leftMedian+' -> '+x.rightMedian+' ('+x.deltaPercent+'%)'));
