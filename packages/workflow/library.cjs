'use strict';
// Local, opt-in feedback only. No page content, parameters, model prompts or
// generated actions are recorded. A suggested recipe is always reviewed again.
const {id,digest,check}=require('../policy/index.cjs');
const {define}=require('./index.cjs');
const flowKey=p=>p==='default'?'workflows':'workflows:'+p;
const prefKey=p=>'reuse:'+p;
function list(store,profile){
 return store.get(flowKey(profile),[]).map(flow=>({...flow,revision:flow.revision||digest(flow)}));
}
function overview(store,profile){
 const saved=store.get(prefKey(profile),null),enabled=!!saved?.enabled;
 const flows=list(store,profile).map(flow=>{
  const v=enabled&&saved.stats?.[flow.id];
  if(!v||v.revision!==flow.revision)return flow;
  return {...flow,usage:{ok:v.ok,stopped:v.stopped,consecutive:v.streak,recommended:v.streak>=2,last:v.last}};
 });
 return {enabled,flows};
}
function configure(store,profile,enable){
 store.set(prefKey(profile),enable===true?{enabled:true,nonce:id('opt_'),stats:{}}:null);
}
function save(store,profile,values,edit,revision){
 const flow=define(values),old=list(store,profile),prev=edit&&old.find(x=>x.id===edit);
 if(edit){
  check(prev,'WORKFLOW_NOT_FOUND');check(revision===prev.revision,'WORKFLOW_CHANGED');flow.id=edit;
 }else check(old.length<60,'WORKFLOW_LIMIT');
 flow.revision=id('rev_');
 store.transaction(()=>{
  store.set(flowKey(profile),[flow,...old.filter(x=>x.id!==flow.id)]);
  const prefs=store.get(prefKey(profile),null);
  if(prefs?.enabled){delete prefs.stats[flow.id];store.set(prefKey(profile),prefs)}
 });
 return flow.id;
}
function remove(store,profile,target,revision){
 const old=list(store,profile),prev=old.find(x=>x.id===target);
 check(prev,'WORKFLOW_NOT_FOUND');check(revision===prev.revision,'WORKFLOW_CHANGED');
 store.transaction(()=>{
  store.set(flowKey(profile),old.filter(x=>x.id!==target));
  const prefs=store.get(prefKey(profile),null);
  if(prefs?.enabled){delete prefs.stats[target];store.set(prefKey(profile),prefs)}
 });
}
function prepare(store,profile,target,revision){
 const flow=list(store,profile).find(x=>x.id===target);
 check(flow,'WORKFLOW_NOT_FOUND');check(revision===flow.revision,'WORKFLOW_CHANGED');
 const prefs=store.get(prefKey(profile),null);
 return {flow,proof:prefs?.enabled?{id:target,revision,nonce:prefs.nonce}:null};
}
function record(store,profile,proof,ok){
 if(!proof)return false;
 const prefs=store.get(prefKey(profile),null);
 if(!prefs?.enabled||proof.nonce!==prefs.nonce)return false;
 const flow=list(store,profile).find(x=>x.id===proof.id);
 if(!flow||proof.revision!==flow.revision)return false;
 const old=prefs.stats[proof.id]||{revision:flow.revision,ok:0,stopped:0,streak:0};
 if(ok){old.ok++;old.streak++}else{old.stopped++;old.streak=0}
 old.last=Date.now();prefs.stats[flow.id]=old;store.set(prefKey(profile),prefs);return true;
}
module.exports={list,overview,configure,save,remove,prepare,record};