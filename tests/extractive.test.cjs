'use strict';
const t=require('node:test'),a=require('node:assert/strict');
const {EXTRACT,extract}=require('../packages/assistant/local.cjs'),{Conversation}=require('../packages/assistant/conversation.cjs');
const user=content=>({role:'user',content});
t('Reader: English and Chinese questions rank literal passages',()=>{
 const cn=extract([user('项目验收日期是什么？团队上周完成评审。项目验收日期是五月二十日。之后发总结。')]);
 a.deepEqual(cn.items[0],{source:1,number:2,snippet:'项目验收日期是五月二十日。'});
 const en=extract([user('Where is the venue? Food is provided. The venue is in Berlin. Be early.')]);
 a.equal(en.items[0].snippet,'The venue is in Berlin.');
});
t('Reader: no answer is invented; no assistant-generated context is quoted',()=>{
 const r=extract([user('报告在周五发布。'),{role:'assistant',content:'模型预测房价会下降。'},user('房价如何变化？')]);
 a.deepEqual(r.items,[]);a.match(r.text,/没有找到/);
 a.equal(extract([user('交付日期？')]).items.length,0);
 a.equal(extract([user('节点一。节点一。')]).items.length,1);
});
t('Reader: no network request or automatic context; single-use preview and privacy scrubbing',async()=>{
 let network=0;const off=()=>{network++;throw Error('Unexpected transport')};
 const c=new Conversation(),confirm=p=>c.send({ticket:p.ticket,confirm:true},off,()=>{},()=>true);
 const p=c.preview({model:EXTRACT,text:'验收日期是哪天？验收日期在周五。联系 test@example.org token=abc'});
 a.doesNotMatch(p.messages[0].content,/example|abc/);await confirm(p);await a.rejects(confirm(p),{code:'CHAT_PREVIEW_REQUIRED'});
 a.match(c.messages[1].content,/周五/);a.doesNotMatch(c.messages[1].content,/example|abc/);
 const next=c.preview({model:EXTRACT,text:'验收日期是哪天？'});a.equal(next.messages.length,1);await confirm(next);
 a.doesNotMatch(c.messages.at(-1).content,/周五/);
 const more=c.preview({model:EXTRACT,text:'验收日期？',context:true});a.ok(more.messages.length>1);await confirm(more);
 a.match(c.messages.at(-1).content,/周五/);a.equal(network,0);
});
t('Reader: reserved engine name is never shadowed by a local provider',async()=>{
 const c=new Conversation(),models=await c.discover(async()=>({ok:true,json:async()=>({models:[{name:EXTRACT},{name:'local/app'}]})}));
 a.deepEqual(models,['local/app']);a.throws(()=>c.preview({model:'arbitrary',text:'test'}),{code:'CHAT_NOT_READY'});
});
