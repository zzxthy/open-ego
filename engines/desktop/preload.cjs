'use strict';
const {ipcRenderer,contextBridge}=require('electron');
contextBridge.exposeInMainWorld('openEgo',{
 invoke:async(op,args={})=>{
  const r=await ipcRenderer.invoke('oe:call',op,args);
  if(!r.ok)throw new Error(r.code);
  return r.value;
 },
 subscribe:listener=>{const fn=(_,state)=>listener(state);ipcRenderer.on('oe:state',fn);return ()=>ipcRenderer.removeListener('oe:state',fn)},
 shortcut:listener=>{const fn=(_,key)=>listener(key);ipcRenderer.on('oe:key',fn);return ()=>ipcRenderer.removeListener('oe:key',fn)}
});
