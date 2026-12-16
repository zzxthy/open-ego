'use strict';
const {ipcRenderer}=require('electron');
const {probe,releaseInputs}=require('../../packages/observe/probe.cjs');
// Loaded in the isolated, sandboxed guest. No contextBridge, host objects or
// scripting endpoint; requests originate only in the trusted main process.
ipcRenderer.on('oe:observe',(_,channel,request)=>{
 if(!/^oe:answer:[a-z0-9_-]{16}$/i.test(channel))return;
 try{ipcRenderer.send(channel,probe(request))}catch{ipcRenderer.send(channel,{ok:false,error:'UNOBSERVABLE'})}
});
ipcRenderer.on('oe:release-input',()=>releaseInputs());
let timer,flagged=false;
function checkPage(){
 // Coalesce changes without starving verification on continuously updating
 // pages. The action path also checks synchronously before every gesture.
 if(timer)return;timer=setTimeout(()=>{
  timer=null;
  const status=probe({op:'verify'}).value;
  const flaggedNow=!!(status?.sensitive||status?.protected);
  if(flaggedNow&&!flagged)ipcRenderer.send('oe:needs-user',status.protected?'PROTECTED_CONTENT':'HUMAN_REQUIRED');
  flagged=flaggedNow;
 },90);
}
window.addEventListener('DOMContentLoaded',()=>{
 checkPage();new MutationObserver(checkPage).observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['type','hidden','aria-hidden','inert','class','style','autocomplete','role','title','src','name','data-oe-challenge','data-sensitive','data-private','data-protected']});
},{once:true});
