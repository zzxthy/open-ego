'use strict';
// No sockets. This synthetic Ollama-shaped transport is reachable only in
// unpackaged --demo --qa tests which explicitly request --fixture-model.
const {check,sleep}=require('../packages/policy/index.cjs');
async function fixtureTransport(url,options){
 const base='http://127.0.0.1:11434/api/';
 if(url===base+'tags')return Response.json({models:['qa-local','qa-offline','qa-stall'].map(name=>({name}))});
 check(url===base+'chat'&&options.method==='POST'&&options.redirect==='error','DEMO_ONLY');
 const {model,messages}=JSON.parse(options.body);check(model?.startsWith('qa-'),'DEMO_ONLY');
 if(model==='qa-offline')return new Response('',{status:503});
 const stream=new ReadableStream({
  async start(output){
   try{
    for(const part of ['本地测试 · ',String(messages.length)+' 条已确认消息']){
     output.enqueue(Buffer.from(JSON.stringify({message:{role:'assistant',content:part}})+'\n'));
     await sleep(model==='qa-stall'?10000:320,options.signal);
    }
    output.enqueue(Buffer.from('{"done":true}\n'));output.close();
   }catch(e){output.error(e)}
  }
 });
 return new Response(stream);
}
module.exports={fixtureTransport};