'use strict';
const path=require('node:path'),fs=require('node:fs'),{spawnSync}=require('node:child_process');
const {runtime,dependency,root,home}=require('./runtime.cjs'),{probeCloak}=require('../engines/cloak/eligibility.cjs');
function check(){
 const free=p=>{const s=fs.statfsSync(p);return s.bavail*s.bsize};
 const manifest=require('../package.json');const info={version:manifest.version,platform:process.platform,arch:process.arch,node:process.versions.node,
  spaces:{sourceFree:free(root),runtimeFree:free(home),minSource:64*1024**2,minRuntime:2*1024**3},runtime:{},upstream:probeCloak()};
 info.spaces.ok=info.spaces.sourceFree>=info.spaces.minSource&&info.spaces.runtimeFree>=info.spaces.minRuntime;
 for(const name of Object.keys(manifest.dependencies)){
  const p=[runtime,root].map(base=>path.join(base,'node_modules',name,'package.json')).find(x=>fs.existsSync(x));
  info.runtime[name]=p?JSON.parse(fs.readFileSync(p)).version:null;
 }
 try{info.runtimeReady=fs.existsSync(dependency('electron'))}catch{info.runtimeReady=false}
 const cmd=spawnSync('git',['-C',path.join(root,'CloakBrowser'),'rev-parse','HEAD'],{encoding:'utf8',windowsHide:true});
 info.upstream.checkoutMatches=cmd.status===0&&cmd.stdout.trim()===info.upstream.wrapperCommit;
 info.ready=process.platform==='win32'&&process.arch==='x64'&&info.spaces.ok&&info.runtimeReady&&Object.keys(manifest.dependencies).every(k=>manifest.dependencies[k]===info.runtime[k]);
 info.nativeMode='Open Ego / Electron Chromium';return info;
}
function run(){const r=check();console.log(JSON.stringify(r,null,2));process.exitCode=r.ready?0:1}
if(require.main===module)run();
module.exports={check,run};
