'use strict';
const {root,env}=require('../tools/runtime.cjs'),path=require('node:path'),fs=require('node:fs'),os=require('node:os'),{spawnSync}=require('node:child_process');
const {fileHash}=require('../packages/storage/releases.cjs'),assert=require('node:assert/strict');
const file=name=>path.join(root,'reports',name+'.json'),read=name=>JSON.parse(fs.readFileSync(file(name),'utf8'));
const baseline=read('load-soak'),quick=read('load-quick'),release=read('package-win');
const digest=fileHash(path.join(root,'dist/manifest.json'));
assert.equal(baseline.status,'passed');assert.equal(quick.build,digest);assert.ok(release.tag.endsWith(digest.slice(0,10)));
const runs=[];
for(const i of [1,2,3]){
 const r=spawnSync(process.execPath,['tests/load.e2e.cjs','--quick','--sample='+i],{env:env(),cwd:root,stdio:'inherit',timeout:150000,windowsHide:true});
 assert.equal(r.status,0);const x=read('load-repeat-'+i);assert.equal(x.build,digest);assert.equal(x.status,'passed');assert.equal(x.rounds,100);assert.equal(x.finalViews,0);assert.equal(x.focusChanges,0);runs.push(x);
}
const measurements=[1,2,4].map((count,i)=>{
 const p95=runs.map(x=>x.measurements[i].p95),sorted=[...p95].sort((a,b)=>a-b),med=sorted[1],ref=baseline.measurements[i].p95;
 const workingSets=runs.map(x=>x.measurements[i].maxMiB),memBase=baseline.measurements[i].maxMiB;
 return {concurrency:count,initialP95:ref,releaseWithOtherLoadP95:quick.measurements[i].p95,retestP95:p95,medianP95:med,deltaPercent:+((med/ref-1)*100).toFixed(1),review:med>1.2*ref,initialPeakMiB:memBase,retestPeakMiB:workingSets,reviewPeak:Math.max(...workingSets)>1.2*memBase};
});
assert.equal(digest,fileHash(path.join(root,'dist/manifest.json')));
const summary={finished:new Date().toISOString(),release:release.tag,build:digest,platform:process.platform,arch:process.arch,logicalCores:os.cpus().length,totalRamGiB:+(os.totalmem()/1024**3).toFixed(1),
 method:'Three serial, independent processes after the first long-duration run, 30 samples per concurrency. Median of per-run p95 values. CPU and RAM for this process tree only. No isolation from other Windows applications is assumed.',
 rounds:runs.reduce((n,x)=>n+x.rounds,0),focusChanges:runs.reduce((n,x)=>n+x.focusChanges,0),cycles:runs.reduce((n,x)=>n+x.cycles,0),observations:runs.reduce((n,x)=>n+x.measurements.reduce((k,y)=>k+y.samples.length,0),0),measurements};
fs.writeFileSync(file('load-comparison'),JSON.stringify(summary,null,2));console.log(JSON.stringify(summary,null,2));