'use strict';
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {root,env}=require('../tools/runtime.cjs');
const runs=process.argv.includes('--ui')?[['tests/ui-suite.cjs','--demo','--qa','--fixture-model']]:[
 ['tests/engine-scenarios.cjs'],['tests/ui-suite.cjs','--demo','--qa','--fixture-model']
];
let failed=false;
for(const args of runs){
 const result=spawnSync(process.execPath,[path.join(root,'tests/runtime.cjs'),...args],{cwd:root,env:env(),stdio:'inherit',windowsHide:true,timeout:420000});
 if(result.status!==0)failed=true;
}
if(failed)process.exitCode=1;
