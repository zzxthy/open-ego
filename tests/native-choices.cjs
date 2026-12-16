'use strict';
// The preference worker exercises first use, while the next worker checks
// independent native UI Automation state and keyboard behavior. The latter
// needs a fresh process so accessibility mode never changes the main run.
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {root,env}=require('../tools/runtime.cjs'),a=require('node:assert/strict');
for(const [script,args,timeout] of [
 ['tests/preferences-worker.cjs',[],245000],
 ['tools/accessibility-window.cjs',['--demo','--qa'],370000]
]){
 const run=spawnSync(process.execPath,[path.join(root,'tests/runtime.cjs'),script,...args],
  {cwd:root,env:env(),stdio:'inherit',windowsHide:true,timeout});
 a.ifError(run.error);a.equal(run.status,0,script);
}
console.log('Verified Windows accessibility:',require('../tools/supplement.cjs').access());
