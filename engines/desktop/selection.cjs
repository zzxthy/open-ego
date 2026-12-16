'use strict';
const {Menu}=require('electron');
const {check,id,redact}=require('../../packages/policy/index.cjs');
const {Conversation}=require('../../packages/assistant/conversation.cjs');
// This is a fixed, data-free check in an isolated world. Personal pages
// never load the automation preload. Only the browser's explicitly selected
// text is considered; no cookies, fields, background pages or surrounding DOM.
function mayUseSelection(){
 const blocked='input[type=password],input[autocomplete="one-time-code"],input[autocomplete*="password"],input[autocomplete^="cc-"],[data-oe-challenge],[data-sensitive],[data-private],[data-protected],meta[name="open-ego-protected"],[name*="captcha" i],iframe[title*="captcha" i],iframe[src*="captcha" i]';
 const selection=getSelection();
 if(!selection?.rangeCount||selection.isCollapsed||document.querySelector(blocked))return false;
 const anchor=selection.anchorNode?.parentElement;
 return !!anchor&&anchor.getRootNode()===document&&!anchor.closest('[contenteditable],input,textarea,select')&&
  !Array.from(document.querySelectorAll('video,audio')).some(m=>m.mediaKeys)&&
  !Array.from(document.querySelectorAll('h1,h2,[role="alert"],[role="dialog"]')).some(e=>/^(?:请先登录|请登录|验证码|登录验证|安全验证|身份验证|扫码登录|captcha|verify your identity|login required|sign in to continue)(?:[：:！!.。 ]|$)/i.test(e.textContent.trim().slice(0,70)));
}
const selectionCheck='('+mayUseSelection.toString()+')()';
// The native menu is an explicit user action. Never pass the event's raw text to the shell,
// move focus for an inactive page, or send context to a service.
function selectionMenu(host,s,p,params){
 const w=[...host.windows].find(win=>win.current===s.id&&s.active===p.id);
 if(!w||w.privateWindow||s.guest||!params.selectionText?.trim()||params.isEditable||params.inputFieldType==='password')return;
 const wc=host.engine.wc(p),doc=p.doc,epoch=s.epoch,url=p.url;
 const valid=()=>!w.disposed&&!w.win.isDestroyed()&&(host.qa||w.win.isFocused())&&!w.welcome&&!w.drawer&&!w.panel&&
   w.current===s.id&&s.active===p.id&&s.pages.get(p.id)===p&&s.epoch===epoch&&p.doc===doc&&p.url===url&&!p.loading&&!p.error&&
   !wc.isDestroyed()&&params.frame===wc.mainFrame&&(s.personal||s.state==='manual');
 if(!valid())return;
 const insert=async()=>{
  if(!valid())return;
  try{
   const allowed=await wc.executeJavaScriptInIsolatedWorld(512,[{code:selectionCheck}]);
   check(allowed===true&&valid(),'SELECTION_DENIED');
   const text=redact(params.selectionText,3000);check(valid()&&text,'SELECTION_DENIED');
   const chat=host.chats.get(s.id)||new Conversation();host.chats.set(s.id,chat);chat.quoted=null;chat.unread=0;
   w.insertSelection={id:id('selection_'),text,page:p.id,space:s.id,epoch,doc,until:Date.now()+10000};
   w.sidebar=true;w.win.webContents.focus();host.notify();
  }catch{if(valid()){w.notice('当前选区不可用。请先完成验证，或重新选择普通文本。');host.notify()}}
 };
 Menu.buildFromTemplate([{role:'copy',label:'复制'},{type:'separator'},{id:'chat-selection',label:'添加到聊天',click:insert}]).popup({window:w.win});
}
module.exports={selectionMenu};
