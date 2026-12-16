'use strict';
// Extractive reader. Only literal spans of explicitly supplied text can become
// citations. No browser references, prompts to a hosted model or tool calls.
const {check}=require('../policy/index.cjs');
const EXTRACT='open-ego/extract-v1';
const ignored=new Set('我们 你们 他们 这些 但是 什么 为什么 如何 哪些 关于 这个 可以 就是 目前 请问 请帮 里面 怎么 多少 什么样 the a an and in or i on to of for is are was were who why what how when where can will by as with this that does do did which would please from at it'.split(' '));
function terms(value){
 const out=[];for(const part of value.toLowerCase().normalize('NFKC').match(/[\p{Script=Han}]+|[\p{L}\p{N}]+/gu)||[]){
  if(!/[\p{Script=Han}]/u.test(part)){if(!ignored.has(part))out.push(part);continue}
  const chars=Array.from(part);
  if(chars.length===1){out.push(part);continue}
  for(let i=1;i<chars.length;i++){const t=chars[i-1]+chars[i];if(!ignored.has(t))out.push(t)}
 }
 return out;
}
function split(text){
 const parts=text.split(/(?<=[。！？；!?])|(?<=\.)\s+(?=\p{Lu})|\n+/u);
 const chunks=[];
 for(const s of parts){
  const chars=Array.from(s.trim());
  while(chars.length&&chunks.length<200)chunks.push(chars.splice(0,400).join(''));
  if(chunks.length===200)break;
 }
 return chunks;
}
function extract(messages){
 check(Array.isArray(messages)&&messages.length&&messages.length<=16,'BAD_CHAT');
 const supplied=messages.filter(x=>x.role==='user').map(x=>x.content).filter(Boolean);
 check(supplied.length>0&&supplied.every(x=>typeof x==='string'&&x.length<=4000),'BAD_CHAT');
 const last=supplied.pop(),question=last.match(/^(.{1,180}?[?？])\s*(.*)$/u);
 const query=question?question[1]:'',context=question?question[2]:last;
 const sources=supplied.map((x,i)=>({turn:i+1,text:x.replace(/^.{1,180}?[?？]\s*/u,'')}));sources.push({turn:sources.length+1,text:context});
 const rows=[],seen=new Set();
 for(const source of sources.reverse()){
  let n=0;
  for(const snippet of split(source.text)){
   n++;
   const normalized=snippet.toLowerCase();
   if(!snippet||seen.has(normalized)||rows.length>=300)continue;
   seen.add(normalized);const counts=new Map(),tokens=terms(snippet);
   for(const t of tokens)counts.set(t,(counts.get(t)||0)+1);
   rows.push({source:source.turn,number:n,snippet,counts,len:tokens.length});
  }
 }
 const plain='请在问题后附上原文，或选择附带本空间的历史消息。离线摘录只引用你提供的文字。';
 if(!rows.length)return {items:[],text:plain};
 const frequencies=new Map();
 for(const row of rows)for(const key of row.counts.keys())frequencies.set(key,(frequencies.get(key)||0)+1);
 const q=new Set(terms(query));
 const mean=Math.max(1,rows.reduce((a,r)=>a+r.len,0)/rows.length),size=rows.length;
 for(const row of rows){
  let score=0;
  if(query){
   for(const k of q){
    const tf=row.counts.get(k)||0,df=frequencies.get(k)||0;
    score+=Math.log(1+(size-df+.5)/(df+.5))*tf*2.2/(tf+1.2*(.25+.75*row.len/mean));
   }
  }else{
   for(const k of row.counts.keys())score+=Math.log(1+frequencies.get(k));
   score=(score/Math.sqrt(1+row.len)+1)/(1+.07*(row.number-1));
  }
  row.score=score;
 }
 const picked=[];
 for(const row of rows.sort((a,b)=>b.score-a.score)){
  if(row.score<=0)break;
  if(picked.some(r=>{
   let common=0;for(const x of row.counts.keys())if(r.counts.has(x))common++;
   return common/Math.max(1,row.counts.size+r.counts.size-common)>.72;
  }))continue;
  picked.push(row);if(picked.length===3)break;
 }
 const items=picked.map(({source,number,snippet})=>({source,number,snippet}));
 const line=items.map(({source,number,snippet})=>'['+source+'·'+number+'] '+snippet).join('\n\n');
 return {items,text:items.length?(query?'与问题匹配的原句':'材料摘录')+'（材料序号·句序）\n\n'+line:'所选文字里没有找到匹配的原句。请补充相关材料或换个关键词。'};
}
module.exports={EXTRACT,extract,terms};
