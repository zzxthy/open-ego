'use strict';
// Generate evidence in a fixed order. Never count a cached green JSON as a
// result of this run. Long-duration soak is deliberately separate.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {root,env}=require('./runtime.cjs'),{fileHash}=require('../packages/storage/releases.cjs');
const {check}=require('../packages/policy/index.cjs');
const pathTo=(...parts)=>path.join(root,...parts);
const report={started:new Date().toISOString(),version:require('../package.json').version,status:'running',steps:[]};
const {suiteInputs}=require('./verify-evidence.cjs');
report.suiteInputs=suiteInputs();
const output=pathTo('reports','validation.json');fs.mkdirSync(path.dirname(output),{recursive:true});
const save=()=>fs.writeFileSync(output,JSON.stringify(report,null,2));
function step(name,script,files,ms=150000){
 const [program,...args]=script.split(' '),start=Date.now();console.log('\n['+name+']',script);
 const row={name,script,started:new Date(start).toISOString(),passed:false};report.steps.push(row);save();
 const result=spawnSync(process.execPath,[pathTo(program),...args],{cwd:root,env:env(),stdio:'inherit',timeout:ms,windowsHide:true});
 row.elapsedMs=Date.now()-start;row.exit=result.status;
 check(!result.error&&result.status===0,'VALIDATION_FAILED',name+' failed: '+(result.error?.message||result.status));
 row.artifacts=files.map(rel=>{const f=pathTo(rel);check(fs.statSync(f).mtimeMs>=start-1000,'STALE_REPORT',rel);return {file:rel,sha256:fileHash(f)}});
 row.passed=true;save();
}
try{
 step('Build and typecheck','tools/build.cjs --types',['dist/manifest.json']);
 const verified=require('./inputs.cjs').verify();const compiled=verified.manifest;report.buildDigest=compiled;report.inputs=verified.inputs;
 step('Unit','tools/unit.cjs',['reports/unit.json']);
 step('Browser and window integration','tests/desktop.e2e.cjs',['reports/engine-e2e.json','reports/ui-e2e.json'],820000);
 step('Scoped SDK contract','tests/runtime.cjs tests/sdk-contract.cjs',['reports/sdk-contract.json'],285000);
 step('Handoff, input and semantic states','tests/runtime.cjs tests/interaction-limits.cjs',['reports/interaction-checks.json'],285000);
 step('Fresh user choices and native accessibility','tests/native-choices.cjs',['reports/preferences.json','reports/first-intro.png','reports/first-run.png','reports/first-import.png','reports/accessibility-window.json'],635000);
 step('Interaction timing and control hit areas','tests/runtime.cjs tests/motion-worker.cjs --qa --demo',['reports/motion.json'],285000);
 step('Software rendering','tests/runtime.cjs tests/ui-suite.cjs --demo --qa --fixture-model --software-rendering',['reports/ui-software.json'],560000);
 for(const [title,script,name,,,,images] of require('./extended.cjs').rows){
  const host=name==='host-discovery';
  step(title,script,['reports/'+name+'.json',...images.map(([file])=>'reports/ui/'+file+'.png'),
   ...(host?['reports/host-protocol.json','reports/host-application.json']:[])],host?690000:420000);
 }
 require('./extended.cjs').validate(compiled);
 step('Profile restart','tests/profiles.e2e.cjs',['reports/profiles.json','reports/vault-transfer.json'],590000);
 step('Display scaling','tests/dpi.e2e.cjs',['reports/dpi.json'],910000);
 step('Load and cleanup','tests/load.e2e.cjs --quick',['reports/load-quick.json'],290000);
 step('Two-task coexistence','tests/runtime.cjs tests/focus-worker.cjs',['reports/focus.json'],280000);
 step('Internal portable app','tools/package-win.cjs',['reports/package-win.json'],390000);
 check(require('./inputs.cjs').verify().manifest===compiled,'BUILD_CHANGED_DURING_VALIDATION');
 step('Verify portable','tools/verify-win.cjs',[]);
 const previous=JSON.parse(fs.readFileSync(pathTo('reports','package-win.json'),'utf8')).selector?.previous;
 step('Packaged components and isolated offline maintenance','tests/offline-maintenance.cjs',['reports/components.json','reports/components.csv',...(previous?['reports/portable-transition.json','reports/offline-setup.json']:[])],900000);
 step('Register audit','tools/coverage.cjs',['reports/index.html','reports/features.csv','reports/sdk.csv','reports/tests.csv','reports/summary.json']);
 const summary=JSON.parse(fs.readFileSync(pathTo('reports/summary.json'),'utf8'));
 check(summary.releaseMatchesBuild,'BUILD_MISMATCH');
 check(JSON.stringify(suiteInputs())===JSON.stringify(report.suiteInputs),'SUITE_CHANGED_DURING_VALIDATION');
 report.release=summary.release;report.status='passed';
}catch(e){report.status='failed';report.error=e.message;console.error(e);process.exitCode=1}
finally{report.finished=new Date().toISOString();save();console.log('Validation:',report.status,report.release||'')}
