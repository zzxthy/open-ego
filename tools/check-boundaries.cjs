'use strict';
// Static guard: browser and host dependencies belong only in engines/. The UI
// depends on a local application API, not on an implementation's IPC or types.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const scoped=['packages/engine-api','packages/broker','packages/sdk','packages/policy','packages/storage','packages/observe','packages/workflow','packages/assistant','apps/cli','apps/desktop/ui'];
const banned=/(?:\b(?:electron|webContents|WebContents|WebContentsView|WebFrameMain|BrowserWindow|BrowserView|ipcRenderer|ipcMain|contextBridge|nativeImage|chromeDebugger|playwright|puppeteer|Session\.fromPartition)\b|(?:require|from|import)\s*(?:\(\s*)?['"][^'"]*\/engines\/)/i;
function scan(text){
 return text.split(/\r?\n/).flatMap((line,index)=>{
  const code=line.replace(/^\s*(?:\/\/|\/\*|\*).*/,'');
  return banned.test(code)?[{line:index+1,excerpt:code.trim().slice(0,140)}]:[];
 });
}
function checkBoundary(){
 const issues=[];const files=[];
 for(const part of scoped){
  const directory=path.join(root,part);
  for(const r of fs.readdirSync(directory,{recursive:true})){
   if(!/\.(?:cjs|mjs|ts|tsx|js)$/.test(r))continue;
   const file=path.join(directory,r),name=path.relative(root,file).replace(/\\/g,'/');files.push(name);
   for(const problem of scan(fs.readFileSync(file,'utf8')))issues.push({name,...problem});
  }
 }
 const entry=fs.readFileSync(path.join(root,'apps/desktop/main.cjs'),'utf8').split(/\r?\n/).filter(x=>x.trim()&&!x.startsWith('//'));
 if(entry.join('')!=="'use strict';require('../../engines/desktop/entry.cjs');")issues.push({name:'apps/desktop/main.cjs',line:1,excerpt:'Only a composition root belongs here.'});
 return {files,issues};
}
if(require.main===module){const {files,issues}=checkBoundary();console.log(JSON.stringify({count:files.length,issues},null,2));if(issues.length)process.exitCode=1}
module.exports={checkBoundary,scan};
