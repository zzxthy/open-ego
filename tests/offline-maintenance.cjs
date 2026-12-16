'use strict';
// Always rebuild the component inventory. Only perform the offline rehearsal
// when the release selector identifies a real previous build. Never issue a
// live installation or change the default browser.
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {root,env}=require('../tools/runtime.cjs'),a=require('node:assert/strict');
const bin=require('../reports/package-win.json');
const jobs=[['components.cjs']];
if(bin.selector?.previous)jobs.push(['portable-transition.cjs'],['manage-win.cjs','--test']);
for(const [file,...args] of jobs){
 const run=spawnSync(process.execPath,[path.join(root,'tools',file),...args],
  {cwd:root,env:env(),stdio:'inherit',windowsHide:true,timeout:290000});
 a.ifError(run.error);a.equal(run.status,0,file);
}
console.log('Verified offline rehearsal:',require('../tools/supplement.cjs').maintenance(bin));
