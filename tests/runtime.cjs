'use strict';
const path=require('node:path'),fs=require('node:fs'),{spawn}=require('node:child_process');
const {dependency,dev,root,env}=require('../tools/runtime.cjs');
function launch(script,args=[]){
 const folder=path.join(dev,'qa');fs.mkdirSync(folder,{recursive:true});const temp=fs.mkdtempSync(path.join(folder,'run-'));
 const vars={...env(),OPEN_EGO_QA_DIR:temp,OPEN_EGO_NODE_EXE:process.execPath};delete vars.ELECTRON_RUN_AS_NODE;delete vars.NODE_OPTIONS;
 const proc=spawn(dependency('electron'),[path.join(root,script),...args],{cwd:root,env:vars,stdio:'inherit',windowsHide:true});
 proc.on('exit',status=>{process.exitCode=status??1});return proc;
}
module.exports={launch};
if(require.main===module)launch(process.argv[2],process.argv.slice(3));
