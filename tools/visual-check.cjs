'use strict';
// Additional keyboard, pointer and motion reference suite. Dedicated fixed
// viewport; capture only our own layer surfaces, not unrelated host windows.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {worker}=require('../tests/ui-driver.cjs'),{root,dev}=require('./runtime.cjs'),{verify}=require('./inputs.cjs');
const {fileHash}=require('../packages/storage/releases.cjs');
const proof=verify(),steps=['Ctrl+L:focus-address','background:no-switch','Ctrl+Shift+S:overview','select-running','take:manual','early-return:blocked','manual-complete:still-paused','resume:same-page','finish:detached'];
const states=['home','overview','running','waiting','manual','notice','resumed','finished'];
const dest=path.join(root,'reports','visual-'+proof.manifest.slice(0,10));
const expectedScales=[100,125,150,200];
function inputs(){
 return Object.fromEntries(['tools/visual-worker.cjs','tools/visual-check.cjs','tests/native-driver.cjs','tests/ui-driver.cjs','tests/local-handback.cjs'].map(f=>[f,fileHash(path.join(root,f))]));
}
function validate(file,base){
 assert.equal(file.motionEnabled,true);assert.ok(file.motion?.chrome&&file.motion?.controls);
 assert.equal(file.status,'passed');assert.equal(file.build,proof.manifest);assert.deepEqual(file.steps,steps);
 assert.deepEqual(file.states.map(x=>x.id),states);
 const evidence=file.handoffLoad;
 assert.ok(evidence.manualBeforeReturn&&evidence.sameNativePage&&evidence.completedLoads===1);
 assert.ok(evidence.observedMs>=evidence.finishedMs&&evidence.finishedMs>=evidence.commitMs&&evidence.commitMs>=0);
 const scale=file.dpi/100;
 for(const state of file.states){
  const name=path.join(base,state.id+'.png');assert.ok(!fs.lstatSync(name).isSymbolicLink());
  assert.equal(fileHash(name),state.sha256);
  const png=fs.readFileSync(name);assert.equal(png.readUInt32BE(0),0x89504e47);
  assert.equal(png.readUInt32BE(16),state.width);assert.equal(png.readUInt32BE(20),state.height);
  assert.ok(Math.abs(state.width/scale-1120)<=1&&Math.abs(state.height/scale-760)<=1);
  assert.ok(Math.abs(state.metrics.dpr-scale)<.02);
  assert.equal(state.metrics.theme,'light');assert.ok(state.metrics.overflow<=0);
  for(const key of ['#take','#stop'])if(state.controls)assert.equal(state.controls.targets[key].hit,true);
 }
 return file;
}
function verifyArchive(){
 const info=JSON.parse(fs.readFileSync(path.join(root,'reports/visual-check.json'),'utf8'));
 assert.equal(info.status,'passed');assert.equal(info.build,proof.manifest);assert.equal(info.officialReference,'not-available');
 assert.deepEqual(info.scales,expectedScales);assert.deepEqual(info.states,states);assert.deepEqual(info.inputs,inputs());assert.equal(info.views,states.length*expectedScales.length);
 for(const {dpi,sha256} of info.runs){
  const base=path.join(dest,String(dpi)),file=path.join(base,'visual.json');
  for(const p of [dest,base,file])assert.ok(!fs.lstatSync(p).isSymbolicLink());
  assert.equal(fileHash(file),sha256);const run=validate(JSON.parse(fs.readFileSync(file,'utf8')),base);assert.equal(run.dpi,dpi);
 }
 assert.deepEqual(info.runs.map(x=>x.dpi),expectedScales);return info;
}
async function run(){
 if(process.argv.includes('--verify')){const v=verifyArchive();console.log('Visual evidence OK',v.views,v.build);return}
 const reports=path.dirname(dest);assert.ok(!fs.lstatSync(reports).isSymbolicLink());
 // Collect the whole series before copying any files. Never mix two runs.
 if(fs.existsSync(dest))throw Error('Visual archive exists; run --verify instead.');
 const before=inputs(),rows=[];
 for(const dpi of expectedScales){
  const qa=await worker('../tools/visual-worker.cjs',['--demo','--qa','--force-device-scale-factor='+(dpi/100)]);
  assert.equal(path.dirname(qa),path.join(dev,'qa'));const file=path.join(qa,'visual.json');
  const row=validate(JSON.parse(fs.readFileSync(file,'utf8')),qa);assert.equal(row.dpi,dpi);
  rows.push({qa,file,row});
 }
 assert.equal(verify().manifest,proof.manifest);assert.deepEqual(before,inputs());
 if(fs.existsSync(dest))throw Error('Visual archive exists; preserve it before a new capture.');
 fs.mkdirSync(dest);
 const info={status:'running',build:proof.manifest,source:'native Open Ego QA layer composition, synthetic local pages only',inputs:before,scales:expectedScales,states,views:0,steps,officialReference:'not-available',runs:[]};
 for(const {qa,file,row} of rows){
  const base=path.join(dest,String(row.dpi));fs.mkdirSync(base);
  for(const name of [...states.map(n=>n+'.png'),'visual.json']){
   const source=path.join(qa,name),target=path.join(base,name);
   fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL);assert.equal(fileHash(target),fileHash(source));
  }
  info.views+=row.states.length;
  info.runs.push({dpi:row.dpi,sha256:fileHash(file),durationMs:Date.parse(row.completed)-Date.parse(row.started),physical:[row.states[0].width,row.states[0].height],motionReduced:row.states[0].metrics.reduced,ctrlWidth:row.states[4].controls.viewport[0],ctrlHeight:row.states[4].controls.viewport[1]});
 }
 info.status='passed';info.completed=new Date().toISOString();
 const output=path.join(reports,'visual-check.json');
 if(fs.existsSync(output)){
  assert.ok(!fs.lstatSync(output).isSymbolicLink());const prior=JSON.parse(fs.readFileSync(output,'utf8'));
  assert.equal(prior.source,info.source);assert.notEqual(prior.build,info.build);assert.match(prior.build,/^[0-9a-f]{64}$/);
  fs.copyFileSync(output,path.join(reports,'visual-previous-'+prior.build.slice(0,10)+'.json'),fs.constants.COPYFILE_EXCL);
 }
 fs.writeFileSync(output,JSON.stringify(info,null,2));console.log('PASS visual evidence',verifyArchive().views,'states, no official comparison.');
}
module.exports={expectedScales,steps,states,validate,verifyArchive,dest};
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1});
