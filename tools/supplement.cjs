'use strict';
// Cross-check the native and packaging receipts, including sources and build,
// rather than inferring coverage from exit status or one human-written note.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {root}=require('./runtime.cjs'),{fileHash}=require('../packages/storage/releases.cjs');
const {verify}=require('./inputs.cjs');
function evidence(name,source){
 const file=path.join(root,'reports',name+'.json'),st=fs.lstatSync(file);
 a.ok(st.isFile()&&!st.isSymbolicLink()&&st.size<2*1024*1024);
 const data=JSON.parse(fs.readFileSync(file,'utf8'));
 a.equal(data.status,'passed');a.equal(data.build,verify().manifest);
 if(source)a.equal(data.source,fileHash(path.join(root,'tools',source+'.cjs')));
 return data;
}
function access(){
 const native=evidence('accessibility-window','accessibility-window');
 a.deepEqual(native.frames.map(r=>r.label),['home','overview','waiting','manual','running','cancelled']);
 a.deepEqual(native.keyboard.map(k=>[k.label,k.keyboardActivations,k.tabCheck]),[
  ['打开等待任务',1,false],['接管',1,true],['交还并继续',1,true],['停止',1,false]
 ]);
 const visible=['waiting','manual','running'];
 for(const frame of native.frames){
  a.ok(frame.elements>0&&frame.elements<=800);
  a.equal(frame.overlayVisible,visible.includes(frame.label));
  const controls=frame.rows.filter(x=>['任务控制','接管','交还并继续','停止'].includes(x.label));
  if(!frame.overlayVisible){a.equal(controls.length,0,'Inactive controls still exposed to UIA');continue}
  a.equal(controls.length,3);
  const toolbar=controls.find(x=>x.label==='任务控制');a.equal(toolbar.type,'ToolBar');
  a.ok(controls.every(x=>x.enabled&&x.control&&!x.offscreen));
  a.deepEqual(controls.filter(x=>x.type==='Button'&&x.invoke&&x.keyboard).map(x=>x.label).sort(),
   ['停止',frame.label==='manual'?'交还并继续':'接管'].sort());
 }
 a.deepEqual(native.withdrawn,{hidden:true,inert:true,locked:true,staleDenied:true});
 const step=native.handoff;
 a.ok(step.sameNativePage&&step.manualBeforeReturn&&step.completedLoads===1&&step.observedMs>=step.finishedMs&&step.finishedMs>=step.commitMs);
 return {states:native.frames.length,keyboard:native.keyboard.length,withdrawn:true};
}
function maintenance(bin){
 if(!bin.selector?.previous)return {status:'requires-two-builds'};
 const transition=evidence('portable-transition'),setup=evidence('offline-setup','manage-win'),component=evidence('components');
 a.equal(bin.selector.current,bin.tag);a.notEqual(bin.selector.previous,bin.tag);
 a.equal(transition.release,bin.tag);a.equal(setup.release,bin.tag);a.equal(component.release,bin.tag);
 a.equal(transition.previous,bin.selector.previous);a.equal(setup.old,transition.previous);
 a.deepEqual(transition.transition,[transition.previous,bin.tag,transition.previous]);
 a.deepEqual(transition.counts.map(x=>x.tag),[transition.previous,bin.tag]);a.equal(transition.counts[1].verifiedFiles,bin.files);
 a.ok(transition.wrongSignerRefused&&transition.interruptedUpdateKeptPrevious&&transition.signedButInconsistentManifestRefused);
 a.ok(transition.realSelectorUntouched&&transition.fixtureDataIdentical&&!transition.projectSigned);
 a.equal(setup.versionCount,2);a.equal(setup.files,bin.files);a.equal(setup.bytes,component.package.totalBytes);
 a.deepEqual(setup.health,{packaged:true,renderer:true,views:1});a.equal(setup.checks.length,11);
 a.equal(new Set(setup.checks).size,11);
 return {status:'isolated-only',checks:setup.checks.length,older:transition.previous,files:setup.files};
}
function hosts(){
 const skill=evidence('host-discovery'),wire=evidence('host-protocol','host-readonly'),app=evidence('host-application','host-readonly');
 a.deepEqual(wire.hosts.map(h=>h.host),['codex','opencode']);
 for(const item of wire.hosts){
  const row=skill.tests.find(s=>s.host===item.host);
  a.ok(row.pass&&row.discovered&&row.removed&&row.version===item.version);
  a.ok(item.pass&&item.handshakes>0&&item.ready&&item.lists>0&&item.calls===0);
 }
 a.deepEqual(app.observed.map(x=>[x.state,x.total]),[['none',0],['running',1],['waiting',1],['manual',1],['cancelled',1]]);
 for(const flag of ['otherClientHidden','personalHidden','unpairedDenied','revocationDenied','defaultBuildOnly','oversizeRejected','unknownOperationDenied'])a.equal(app[flag],true,flag);
 a.equal(app.views,0);a.equal(app.mutationCount,0);
 return {hostDiscovery:wire.hosts.length,hostToolInvocations:0,independentSummarySamples:app.observed.length,modelCalls:0};
}
module.exports={access,maintenance,hosts};
