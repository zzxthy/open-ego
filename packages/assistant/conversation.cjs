'use strict';
const {id,check,redact}=require('../policy/index.cjs');
const {EXTRACT,extract}=require('./local.cjs');
const {models,chat}=require('./index.cjs');
const validModel=x=>typeof x==='string'&&/^[A-Za-z0-9_./:-]{1,96}$/.test(x);
// One local conversation per Space. A new request can only use the text,
// model and prior turns shown in the short-lived preview. Never execute output.
class Conversation{
 constructor(){this.names=[];this.clear()}
 clear(){
  this.controller?.abort();this.controller=null;this.quoted=null;this.unread=0;
  this.model='';this.messages=[];this.reply='';this.error='';this.version=id();
 }
 stop(){
  this.quoted=null;if(!this.controller)return;
  this.controller.abort();this.controller=null;this.reply='';this.error='已停止';
 }
 view(){return {messages:this.messages,model:this.model,models:this.names,reply:this.reply,error:this.error,busy:!!this.controller,unread:this.unread}}
 async discover(transport){
  const v=this.version,names=(await models(transport)).filter(x=>x!==EXTRACT);
  if(v!==this.version)return [];
  this.names=names;this.quoted=null;return names;
 }
 preview({model,text,context=false,retry=false}){
  check(!this.controller&&validModel(model)&&(model===EXTRACT||this.names.includes(model)),'CHAT_NOT_READY');
  const last=this.messages.at(-1);
  if(retry)check(this.error&&last?.role==='user','CHAT_NOT_READY');
  const content=redact(retry?last.content:text,4000);check(content,'EMPTY_MESSAGE');
  const history=retry?this.messages.slice(0,-1):this.messages;
  const items=context===true?history.slice(-15).map(m=>({role:m.role,content:redact(m.content,4000)})):[];
  items.push({role:'user',content});
  this.quoted={model,messages:items,retry:!!retry,ticket:id('chat_'),until:Date.now()+90000};
  return structuredClone(this.quoted);
 }
 async send({ticket,confirm},transport,notify,reading){
  const p=this.quoted;check(!this.controller&&p&&confirm===true&&ticket===p.ticket&&p.until>Date.now(),'CHAT_PREVIEW_REQUIRED');
  this.quoted=null;const controller=new AbortController();this.controller=controller;
  this.model=p.model;this.reply='';this.error='';this.unread=0;
  if(!p.retry)this.messages=[...this.messages,p.messages.at(-1)].slice(-32);
  notify();
  try{
   const answer=p.model===EXTRACT?extract(p.messages).text:await chat({model:p.model,messages:p.messages,signal:controller.signal,onToken:val=>{
    if(this.controller===controller){this.reply=val;notify()}
   }},transport);
   if(this.controller!==controller)return;
   check(answer.trim(),'LOCAL_MODEL_FAILED');
   this.messages=[...this.messages,{role:'assistant',content:answer}].slice(-32);
   if(!reading())this.unread++;
  }catch{
   if(this.controller===controller)this.error=p.model===EXTRACT?'无法整理这段原文。请检查内容后再试。':'本机模型连接中断。请检查服务后再试。';
  }finally{
   if(this.controller===controller){this.reply='';this.controller=null;notify()}
  }
 }
 backup(){
  check(!this.controller&&this.messages.length,'CHAT_NOT_READY');
  return {schema:'open-ego/chat/1',model:this.model,messages:this.messages.map(m=>({role:m.role,content:redact(m.content,32000)}))};
 }
 restore(data){
  check(!this.controller&&!this.messages.length,'CHAT_NOT_EMPTY');
  check(data?.schema==='open-ego/chat/1'&&validModel(data.model)&&Array.isArray(data.messages)&&data.messages.length>0&&data.messages.length<=32,'BAD_BACKUP');
  const clean=data.messages.map(m=>{
   check(m&&(m.role==='assistant'||m.role==='user')&&typeof m.content==='string'&&m.content.length<=32000,'BAD_BACKUP');
   return {role:m.role,content:redact(m.content,m.role==='user'?4000:32000)};
  });
  this.clear();this.model=data.model;this.messages=clean;return {count:clean.length};
 }
}
module.exports={Conversation};