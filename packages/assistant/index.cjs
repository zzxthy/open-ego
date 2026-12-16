'use strict';
// Optional local Ollama connector. Host and API path are fixed. No tools, no
// automatic page context, and no execution of a model's output.
const {check,redact,fault}=require('../policy/index.cjs');
const base='http://127.0.0.1:11434/api/';
// A loopback transport may still advertise cloud-backed aliases. Refuse
// explicit remote metadata and reserve cloud model tag syntax. An operator
// must independently disable cloud routing on the service being trusted.
function localName(value){
 return typeof value==='string'&&/^[A-Za-z0-9_./:-]{1,96}$/.test(value)&&!/(?:^|[-_.:/])cloud(?:$|[-_.:/])/i.test(value);
}
function advertised(entry){
 return !!entry&&localName(entry.name)&&![entry,entry.details,entry.model_info].some(part=>
  !!(part?.remote_host||part?.remote_model||part?.remoteHost||part?.remoteModel||part?.cloud||part?.remote));
}
async function models(transport=fetch){
 try{
  const r=await transport(base+'tags',{redirect:'error',signal:AbortSignal.timeout(1500)});check(r.ok,'LOCAL_MODEL_OFFLINE');
  const data=await r.json();const list=(data.models||[]).slice(0,512);
  const blocked=new Set(list.filter(item=>!advertised(item)).map(item=>item?.name));
  return [...new Set(list.filter(advertised).map(x=>x.name).filter(x=>!blocked.has(x)))].slice(0,40);
 }catch{return []}
}
async function chat({model,messages,signal,onToken},transport=fetch){
 check(localName(model),'BAD_MODEL');check(Array.isArray(messages)&&messages.length<=16,'BAD_CHAT');
 // Do not place the user's text on the wire when a model disappeared
 // or was replaced by an explicitly remote alias after preview.
 check(!signal?.aborted&&(await models(transport)).includes(model)&&!signal?.aborted,'LOCAL_MODEL_OFFLINE');
 const safe=messages.map(m=>({role:m.role==='assistant'?'assistant':'user',content:redact(m.content,4000)}));
 const r=await transport(base+'chat',{method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(120000)]),body:JSON.stringify({model,messages:safe,stream:true})});
 check(r.ok&&r.body,'LOCAL_MODEL_OFFLINE');const decoder=new TextDecoder();let line='',answer='',done=false;
 function consume(row){
  if(!row.trim())return;check(!done,'LOCAL_MODEL_FAILED');const event=JSON.parse(row);if(event.done===true)done=true;
  if(event.error)throw fault('LOCAL_MODEL_FAILED');
  if(event.message?.content){check(typeof event.message.content==='string','LOCAL_MODEL_FAILED');answer+=event.message.content;check(answer.length<=32000,'MODEL_OUTPUT_LIMIT');onToken(answer)}
 }
 for await(const chunk of r.body){
  line+=decoder.decode(chunk,{stream:true});check(line.length<200000,'MODEL_OUTPUT_LIMIT');
  const entries=line.split('\n');line=entries.pop();
  for(const row of entries)consume(row);
 }
 consume(line+decoder.decode());check(done,'LOCAL_MODEL_INCOMPLETE');return answer;
}
module.exports={models,chat};
