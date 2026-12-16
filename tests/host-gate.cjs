'use strict';
const a=require('node:assert/strict'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {root,env}=require('../tools/runtime.cjs');
for(const [name,...args] of [
 ['host-discovery.cjs','--require-both'],['mcp-discovery.cjs'],['runtime.cjs','tests/mcp-app.cjs']
]){
 const job=spawnSync(process.execPath,[path.join(root,'tests',name),...args],
  {cwd:root,env:env(),windowsHide:true,stdio:'inherit',timeout:220000});
 a.ifError(job.error);a.equal(job.status,0,name+' failed');
}
console.log('Verified local host integration:',require('../tools/supplement.cjs').hosts());
