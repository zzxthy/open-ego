'use strict';
const {id,check}=require('../../packages/policy/index.cjs');
// The trusted chrome renderer owns MediaRecorder. It receives only approved page
// frames, never the desktop, system audio, microphone or user credentials.
class Recorder{
 constructor(host){this.host=host}
 visible(page){
  return [...this.host.windows].some(w=>!w.disposed&&w.win.isVisible()&&!w.win.isMinimized()&&!w.panel&&!w.drawer&&!w.welcome&&!w.activeMenu&&this.host.broker.spaces.get(w.current)?.active===page);
 }
 async start(page){
  const w=[...this.host.windows].find(w=>this.host.broker.spaces.get(w.current)?.pages.has(page));check(w&&this.visible(page),'RECORDING_VISIBLE_REQUIRED');
  const wc=w.win.webContents;const key=id('rec_');
  await wc.executeJavaScript('window.oeRecorder.start('+JSON.stringify(key)+')');return {wc,key};
 }
 async frame(rec,data){
  check(!rec.wc.isDestroyed(),'RECORDING_FAILED');
  await rec.wc.executeJavaScript('window.oeRecorder.frame('+JSON.stringify(rec.key)+','+JSON.stringify(data)+')');
 }
 async stop(rec){
  if(rec.wc.isDestroyed())return Buffer.alloc(0);
  const value=await rec.wc.executeJavaScript('window.oeRecorder.stop('+JSON.stringify(rec.key)+')');return Buffer.from(value);
 }
}
module.exports={Recorder};
