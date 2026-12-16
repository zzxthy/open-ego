'use strict';
// Track aggregate progress for explicitly approved task pages. Never capture
// URL, headers, bodies, request timing lists, system traffic or personal pages.
const {check}=require('../../packages/policy/index.cjs');
class Readiness{
 constructor(clock=()=>performance.now()){this.clock=clock;this.pages=new WeakMap();this.pending=new Map()}
 bind(p){
  this.pages.set(p,{requests:new Map(),last:this.clock(),dom:-1,uncertain:false});
 }
 domReady(p){const row=this.pages.get(p);if(row){row.dom=p.doc;row.last=this.clock()}}
 start(p,request){
  const row=this.pages.get(p);if(!row)return;
  const id=request.id,kind=['mainFrame','subFrame','script','xhr','stylesheet','image','font','media','ping','webSocket'].includes(request.resourceType)?request.resourceType:'other';
  if(this.pending.has(id))this.end(request);
  if(row.requests.size>=1024){row.uncertain=true;return}
  row.requests.set(id,kind);row.last=this.clock();this.pending.set(id,row);
 }
 end(request){
  const row=this.pending.get(request.id);if(!row)return;
  this.pending.delete(request.id);row.requests.delete(request.id);row.last=this.clock();
 }
 state(p,required){
  const row=this.pages.get(p);check(row,'UNOBSERVABLE');
  const pending=row.requests.size,quiet=Math.floor(this.clock()-row.last);
  if(required==='domcontentloaded')return {ready:row.dom===p.doc&&p.doc>0,pending};
  check(required==='networkidle','UNSUPPORTED_LOAD_STATE');
  check(!row.uncertain,'UNOBSERVABLE');
  const kinds={};
  for(const k of row.requests.values())kinds[k]=(kinds[k]||0)+1;
  return {ready:!pending&&quiet>=500&&p.loaded&&!p.loading&&p.doc>0,pending,kinds};
 }
 drop(p){
  const row=this.pages.get(p);if(!row)return;
  for(const id of row.requests.keys())this.pending.delete(id);
  row.requests.clear();this.pages.delete(p);
 }
}
module.exports={Readiness};
