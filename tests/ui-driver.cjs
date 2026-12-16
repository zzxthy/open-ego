'use strict';
// Isolated runner for DPI and multi-process profile tests. Uses the actual
// Electron executable via local process handles, never a debugging socket.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const {dev,env,root,dependency}=require('../tools/runtime.cjs');
function scratch(){
 const parent=path.join(dev,'qa');fs.mkdirSync(parent,{recursive:true});return fs.mkdtempSync(path.join(parent,'run-'));
}
function worker(script,args=[],workspace=scratch(),extra={},success=0){
 const vars={...env(),OPEN_EGO_QA_DIR:workspace,...extra};
 delete vars.ELECTRON_RUN_AS_NODE;delete vars.NODE_OPTIONS;delete vars.CLOAKBROWSER_LICENSE_KEY;
 return new Promise((resolve,reject)=>{
  const cmd=spawn(dependency('electron'),[path.join(root,'tests',script),...args],{cwd:root,env:vars,stdio:'inherit',windowsHide:true,timeout:220000});
  cmd.on('error',reject);cmd.on('exit',status=>status===success?resolve(workspace):reject(Error(script+' exited '+status)));
 });
}
module.exports={scratch,worker};
