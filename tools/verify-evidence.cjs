'use strict';
// A passing summary is not proof by itself. Check the byte digests of raw
// evidence against the completed gate, then cross-check the current rebuild,
// UI, package, and optional hour-long trial. No application or network access.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {root}=require('./runtime.cjs'),{fileHash}=require('../packages/storage/releases.cjs');
const {verify}=require('./inputs.cjs');
const read=name=>JSON.parse(fs.readFileSync(path.join(root,'reports',name+'.json'),'utf8'));
function suiteInputs(){
 const entries=fs.readdirSync(path.join(root,'tests'),{recursive:true}).map(rel=>path.join('tests',rel).replaceAll('\\','/'));
 for(const f of ['build','unit','validate','inputs','runtime','check-boundaries','components','package-win','verify-win','coverage','verify-evidence','extended','report','visual-worker','visual-check','visual-metrics','compare-reference','chromium-interop','mozilla-interop','accessibility-window','supplement','portable-transition','manage-win','host-readonly','skills'])entries.push('tools/'+f+'.cjs');
 const result={};
 for(const entry of entries.sort()){
  const f=path.join(root,entry),stat=fs.lstatSync(f);a.ok(!stat.isSymbolicLink());
  if(stat.isFile())result[entry]=fileHash(f);
 }
 return result;
}
function validate({release=false}={}){
 const proof=verify(),v=read('validation'),summary=read('summary'),portable=read('package-win'),component=read('components');
 a.equal(v.status,'passed');a.equal(v.steps.length,24);a.equal(v.buildDigest,proof.manifest);
 a.deepEqual(v.inputs,proof.inputs);a.deepEqual(v.suiteInputs,suiteInputs(),'The tests or verifier changed: run verify:all again');
 a.equal(summary.build,proof.manifest);a.equal(summary.releaseMatchesBuild,true);a.equal(summary.release,portable.tag);
 a.equal(portable.tag,v.release);a.equal(portable.upstreamBinary,false);a.ok(portable.health.packaged&&portable.health.renderer);
 a.equal(component.package.portableSha256,portable.archiveSha256);a.equal(component.package.files,portable.files);
 a.equal(component.package.lockSha256,fileHash(path.join(root,'package-lock.json')));
 const expected=new Set([...require('./extended.cjs').reportFiles,'unit','engine-e2e','ui-e2e','sdk-contract','interaction-checks','preferences','accessibility-window','host-protocol','host-application','motion','ui-software','profiles','vault-transfer','dpi','load-quick','focus','package-win','components']);
 if(portable.selector?.previous){expected.add('portable-transition');expected.add('offline-setup')}
 const checked=[];
 for(const step of v.steps){
  a.equal(step.passed,true);a.equal(step.exit,0);a.ok(Array.isArray(step.artifacts));
  for(const {file,sha256} of step.artifacts){
   a.match(file,/^(?:dist\/manifest\.json|reports\/(?:ui\/)?[a-z0-9-]+\.(?:json|csv|html|png))$/);
   // The aggregate tables are intentionally refreshed after a separate
   // long run. Do not treat their original hashes as current raw evidence.
   if(step.name==='Register audit')continue;
   const target=path.join(root,file);a.ok(!fs.lstatSync(target).isSymbolicLink());
   a.equal(fileHash(target),sha256,'Stale or changed evidence: '+file);
   checked.push(file);expected.delete(path.basename(file,'.json'));
  }
 }
 a.equal(expected.size,0,Array.from(expected).join(','));
 for(const name of ['ui-e2e','ui-software']){
  const ui=read(name);a.equal(ui.build,proof.manifest);
  const row=ui.tests.find(t=>t.name.startsWith('UI04 '));
  a.equal(row.evidence.prematureNotice.seen,1);a.ok(row.evidence.prematureNotice.ms<=3000);
  a.ok(row.pass&&row.evidence.expiredNoticeCleared&&row.evidence.sameNativePage&&row.evidence.noticeGapDip>=0);
  const dir=name==='ui-e2e'?'ui':'ui-software';
  a.ok(ui.screenshots.length>=26);
  for(const id of ui.screenshots){
   a.match(id,/^[\w-]+$/);
   const png=fs.readFileSync(path.join(root,'reports',dir,id+'.png'));a.equal(png.readUInt32BE(0),0x89504e47);
  }
 }
 const supplemental=require('./supplement.cjs');
 a.deepEqual(supplemental.access(),summary.extra.accessibility);
 a.deepEqual(supplemental.hosts(),summary.extra.hostProtocol);
 a.deepEqual(supplemental.maintenance(portable),summary.extra.maintenance);
 const transfer=read('vault-transfer');a.equal(transfer.source,fileHash(path.join(root,'tests/vault-transfer.cjs')));
 a.equal(transfer.build,proof.manifest);a.equal(transfer.status,'passed');
 a.deepEqual(transfer.transferred,[2,1,1]);
 a.deepEqual(transfer.stages.map(s=>s.revision),[2,3,4,4]);
 a.equal(transfer.stages[0].plaintextMarkers,0);
 const receiver=transfer.stages[1];a.ok(receiver.wrongRecoveryRejected&&receiver.implicitWrites===0);
 a.deepEqual([receiver.bookmarks,receiver.reading,receiver.history,receiver.permissions,receiver.theme],[2,1,0,0,'system']);
 for(const phase of transfer.stages.slice(2)){
  a.ok(phase.lockedAfterRestart&&phase.otherPinRejected&&phase.stalePushRejected&&phase.explicitApprovalRequired);
  a.equal(phase.bookmarks,3);
 }
 a.ok(transfer.stages[3].unlinkPreservedLocalAndEncryptedData&&transfer.stages[3].repeatedAdds===0);
 const extra=require('./extended.cjs').validate(proof.manifest);
 a.deepEqual(summary.extra.windows,extra);
 for(const image of extra.screenshots)assertChecked(image);
 function assertChecked(image){a.ok(checked.includes('reports/ui/'+image+'.png'))}
 const multi=read('engine-e2e').tests.find(r=>r.name.startsWith('T08 '))?.evidence;
 a.ok(multi?.overlapMs>0&&multi.pendingListeners===0&&multi.pendingQueues===0&&multi.cancelledQueuedNavigations===2&&multi.personalStayedActive);
 const motion=read('motion');
 for(const x of [motion.handoffLoad,...['ui-e2e','ui-software'].map(file=>read(file).tests.find(t=>t.name.startsWith('UI04 ')).evidence.handoffLoad)]){
  a.ok(x.manualBeforeReturn&&x.sameNativePage);a.equal(x.completedLoads,1);
  a.ok(x.observedMs>=x.finishedMs&&x.finishedMs>=x.commitMs&&x.commitMs>=0);
 }
 a.ok(motion.build===proof.manifest&&motion.status==='passed'&&motion.tests.length===5&&motion.tests.every(x=>x.pass));
 if(release){
  const archive=require('./visual-check.cjs').verifyArchive(),metrics=read('visual-metrics');
  a.equal(archive.views,32);a.equal(metrics.build,proof.manifest);a.equal(metrics.kind,'metric-self-check-only');
  a.equal(metrics.status,'passed');a.equal(metrics.officialReference,'not-available');a.equal(metrics.decoded,archive.views);
  a.equal(metrics.preconditionChecks,4);a.deepEqual(metrics.checks,require('./visual-metrics.cjs').selfTest());
  const historyName='visual-history-'+proof.manifest.slice(0,10);
  if(fs.existsSync(path.join(root,'reports',historyName+'.json'))){
   const history=read(historyName);
   a.equal(history.kind,'open-ego-previous-only');a.equal(history.officialReference,'not-available');
   a.equal(history.status,'measured-not-approved');a.equal(history.build,proof.manifest);
   a.match(history.previous,/^[a-f0-9]{64}$/);a.notEqual(history.previous,proof.manifest);
   a.equal(history.comparator,fileHash(path.join(root,'tools/compare-reference.cjs')));
   const id=history.previous.slice(0,10),base=path.join(root,'reports');
   a.equal(typeof history.matchedRetake,'boolean');
   const oldDir=history.matchedRetake?path.join(base,'paired-'+id):base;
   a.ok(!fs.lstatSync(oldDir).isSymbolicLink());
   a.equal(fs.realpathSync.native(oldDir).toLowerCase(),oldDir.toLowerCase());
   const original=read('visual-previous-'+id);a.equal(original.build,history.previous);a.equal(original.status,'passed');
   const baseline=path.join(oldDir,history.matchedRetake?'visual-check.json':'visual-previous-'+id+'.json');
   a.ok(!fs.lstatSync(baseline).isSymbolicLink());a.equal(history.manifestSha256,fileHash(baseline));
   const comparison=JSON.parse(fs.readFileSync(baseline,'utf8'));
   a.equal(comparison.build,original.build);a.equal(comparison.status,'passed');a.equal(comparison.source,archive.source);
   a.deepEqual(comparison.inputs,archive.inputs);a.deepEqual(comparison.steps,archive.steps);a.deepEqual(comparison.states,archive.states);
   a.deepEqual(comparison.runs.map(r=>r.dpi),archive.scales);
   for(const item of comparison.runs){
    const name=path.join(oldDir,'visual-'+id,String(item.dpi),'visual.json');
    a.equal(fs.realpathSync.native(name).toLowerCase(),name.toLowerCase());a.equal(fileHash(name),item.sha256);
    const run=JSON.parse(fs.readFileSync(name,'utf8')),nav=run.handoffLoad;
    a.equal(run.build,original.build);a.equal(run.status,'passed');a.equal(run.dpi,item.dpi);a.deepEqual(run.steps,archive.steps);
    a.ok(nav.manualBeforeReturn&&nav.sameNativePage&&nav.completedLoads===1&&nav.observedMs>=nav.finishedMs&&nav.finishedMs>=nav.commitMs&&nav.commitMs>=0);
   }
   a.equal(history.currentSha256,fileHash(path.join(root,'reports/visual-check.json')));
   a.equal(history.views,32);a.deepEqual(history.runs.map(x=>x.dpi),archive.scales);
   a.equal(history.measuredTimings+history.missingTimings,24);
   const geometry=[];
   for(const run of history.runs){
    a.deepEqual(run.frames.map(x=>x.id),archive.states);
    for(const frame of run.frames){
     for(const [key,digest] of [['previous',history.previous],['current',history.build]]){
      const p=path.join(key==='previous'?oldDir:base,'visual-'+digest.slice(0,10),String(run.dpi),frame.id+'.png');
       a.equal(fs.realpathSync.native(p).toLowerCase(),p.toLowerCase());
      a.ok(!fs.lstatSync(p).isSymbolicLink());a.equal(frame[key],fileHash(p));
     }
     a.equal(frame.metric.atLeast12,frame.metric.regions6x4.reduce((n,x)=>n+x,0));
     a.ok(frame.metric.changed<=frame.metric.pixels&&frame.metric.atLeast12<=frame.metric.changed);
     geometry.push(...frame.geometry);
    }
   }
   a.equal(history.targets,geometry.filter(g=>g.state==='measured').length);
   a.equal(history.missingTargets,geometry.length-history.targets);
   a.equal(history.movedTargets,geometry.filter(g=>g.maxAbsDip>0).length);
   a.equal(history.hitChanges,geometry.filter(g=>g.sameHit===false).length);
  }
  if(fs.existsSync(path.join(root,'reports','mozilla-interop.json')))require('./mozilla-interop.cjs').run('--verify');
  const interop=read('chromium-interop');
  a.equal(interop.status,'passed');a.equal(interop.build,proof.manifest);a.equal(interop.source,fileHash(path.join(root,'tools/chromium-interop.cjs')));
  a.equal(interop.product,'Chrome');a.equal(interop.normalizedByBrowser,true);a.equal(interop.localPageRequests,1);
  a.ok(interop.sha256.original!==interop.sha256.normalized);a.deepEqual([interop.imported,interop.foldersRetained,interop.datesRetained,interop.duplicatesOnRetry,interop.undone],[3,2,3,3,3]);
  const trial=read('load-aligned');a.equal(trial.status,'passed');a.equal(trial.build,proof.manifest);
  a.deepEqual(trial.inputs,proof.inputs);a.equal(summary.releaseSoak?.status,'passed');
  a.equal(summary.releaseSoak.durationMs,trial.durationMs);a.equal(summary.releaseSoak.heartbeats,trial.heartbeats.length);
  a.ok(trial.durationMs>=3600000&&trial.heartbeats.length>=200&&trial.heartbeats.every(x=>x.queueDepth===0&&x.views===5));
  a.ok(trial.heartbeats.every(x=>['probeMs','delayMs','recovered'].every(k=>Number.isFinite(x[k])&&x[k]>=0)));
  a.equal(trial.recoveries,trial.heartbeats.reduce((n,x)=>n+x.recovered,0));
  a.equal(summary.releaseSoak.recoveries,trial.recoveries);a.equal(summary.releaseSoak.maxDelayMs,trial.maxDelayMs);
  a.equal(trial.finalViews,0);a.equal(trial.finalTracked,0);a.equal(trial.focusChanges,0);a.equal(trial.domBlur,0);a.equal(trial.clipboardCalls,0);
  a.deepEqual(trial.measurements.map(x=>[x.concurrency,x.samples.length]),[[1,30],[2,30],[4,30]]);
  const review=read('review-integrity');a.deepEqual(review.rows,[67,79,32]);a.ok(review.images===21&&review.visualLinks===32&&review.docs===10&&review.overflow===0);
  a.ok(Date.parse(review.finished)>=Date.parse(summary.at),'Regenerate the offline report check after audit:plan');
 }
 const out={release:portable.tag,build:proof.manifest,steps:v.steps.length,verificationInputs:Object.keys(v.suiteInputs).length,rawChecks:checked.length,
  currentSoak:summary.releaseSoak?.status||'absent',fullReviewRequired:release,projectSigned:portable.projectSigned};
 console.log('Evidence verified:',JSON.stringify(out));return out;
}
module.exports={validate,suiteInputs};
if(require.main===module)validate({release:process.argv.includes('--release')});
