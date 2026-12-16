#!/usr/bin/env node
'use strict';
// Local MCP over stdio, no port. Not a remote browser or a tool proxy.
// The optional summary is an operator decision at launch, not an MCP input.
// Never return a task ID, name, origin, URL, tab, user label or raw error.
const path=require('node:path'),{execFile}=require('node:child_process');
const {promisify}=require('node:util');
const root=path.resolve(__dirname,'..');
const version=require('../package.json').version;
const methods=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'];
const states=['running','waiting','manual','review','cancelled','finished','failed','archived'];
const isObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const empty=x=>x===undefined||isObj(x)&&Object.keys(x).length===0;
function total(rows){
 if(!Array.isArray(rows)||rows.length>128||rows.some(x=>!isObj(x)||!states.includes(x.state)))throw Error('Unavailable');
 const counts=Object.fromEntries(states.map(s=>[s,0]));
 for(const row of rows)counts[row.state]++;
 return {total:rows.length,counts};
}
async function taskSummary(){
 if(process.platform!=='win32'||!path.isAbsolute(process.env.LOCALAPPDATA||''))throw Error('Unavailable');
 const opts={cwd:root,windowsHide:true,encoding:'utf8',maxBuffer:128*1024,timeout:6000,
  env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,LOCALAPPDATA:process.env.LOCALAPPDATA}};
 // The ordinary CLI authenticates. Only its fixed status operation is reachable.
 const r=await promisify(execFile)(process.execPath,[path.join(root,'apps/cli/index.cjs'),'status'],opts);
 return total(JSON.parse(r.stdout));
}
function catalog(paired){
 const tool=(name,description)=>({name,description,inputSchema:{type:'object',properties:{},additionalProperties:false},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}});
 const tools=[tool('open_ego_runtime','Check the local Open Ego build and SDK revision, without opening any page or reading a user profile.')];
 if(paired)tools.push(tool('open_ego_task_summary','Count states of tasks already approved for this paired local CLI. No identities, pages, contents or task handles.'));
 return tools;
}
function connection({paired=false,signal=()=>{}}={}){
 let handshake=false,initialized=false;
 const tools=catalog(paired);
 return async input=>{
  let request;
  const err=(code,message,id=null)=>({jsonrpc:'2.0',id,error:{code,message}});
  try{request=JSON.parse(input)}catch{return err(-32700,'Parse error')}
  if(!isObj(request)||request.jsonrpc!=='2.0'||typeof request.method!=='string')return err(-32600,'Invalid request');
  const {id,method,params={}}=request;
  if(id===undefined){
   if(method==='notifications/initialized'&&handshake){initialized=true;signal('ready')}
   return;
  }
  if(!(typeof id==='string'&&id.length<=256||Number.isSafeInteger(id)))return err(-32600,'Invalid request');
  const ok=result=>({jsonrpc:'2.0',id,result}),invalid=()=>err(-32602,'Invalid parameters',id);
  if(!isObj(params))return invalid();
  if(method==='initialize'){
   if(handshake||typeof params.protocolVersion!=='string'||!isObj(params.capabilities)||!isObj(params.clientInfo))return invalid();
   const protocolVersion=methods.includes(params.protocolVersion)?params.protocolVersion:methods[0];
   handshake=true;signal('initialize');
   return ok({protocolVersion,capabilities:{tools:{listChanged:false}},serverInfo:{name:'open-ego-readonly',version}});
  }
  if(method==='ping')return ok({});
  if(!initialized)return err(-32002,'Not initialized',id);
  if(method==='tools/list'){signal('list');return ok({tools})}
  if(method!=='tools/call')return err(-32601,'Method not found',id);
  if(!tools.some(t=>t.name===params.name)||!empty(params.arguments)||Object.keys(params).some(k=>!['name','arguments','_meta'].includes(k)))return invalid();
  try{
   const proof=require('./inputs.cjs').verify();
   const value=params.name==='open_ego_runtime'?{version,revision:proof.manifest.slice(0,10),sdk:1,readOnly:true}:await taskSummary();
   signal(params.name==='open_ego_runtime'?'build':'counts');
   return ok({content:[{type:'text',text:JSON.stringify(value)}],isError:false});
  }catch{
   return ok({content:[{type:'text',text:'Local status unavailable. Check the build and, for task counts, pair the CLI manually.'}],isError:true});
  }
 };
}
async function serve(options={}){
 const reply=connection(options);
 let line='',large=false;
 process.stdin.setEncoding('utf8');
 for await(const chunk of process.stdin){
  let cursor=0;
  do{
   const pos=chunk.indexOf('\n',cursor),token=chunk.slice(cursor,pos<0?undefined:pos);
   if(!large&&Buffer.byteLength(line)+Buffer.byteLength(token)<=65536)line+=token;
   else{large=true;line=''}
   if(pos===-1)break;
   const result=large?{jsonrpc:'2.0',id:null,error:{code:-32600,message:'Frame too large'}}:await reply(line);
   if(result&&!process.stdout.write(JSON.stringify(result)+'\n'))await new Promise(r=>process.stdout.once('drain',r));
   line='';large=false;cursor=pos+1;
  }while(cursor<chunk.length);
 }
}
module.exports={serve,connection,total};
if(require.main===module){
 const args=process.argv.slice(2);
 if(args.length>1||args.length===1&&args[0]!=='--paired-summary'){console.error('Use stdio only. Optional: --paired-summary');process.exitCode=2}
 else serve({paired:args.length===1}).catch(()=>{process.exitCode=1});
}
