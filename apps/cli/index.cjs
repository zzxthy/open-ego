#!/usr/bin/env node
'use strict';
const {connect,defaultFolder,SDK_VERSION}=require('../../packages/sdk/index.cjs');
const {shortText,safeError,check,fault}=require('../../packages/policy/index.cjs');
const fs=require('node:fs'),path=require('node:path');
const usage='Open Ego 0.2.0 / protocol '+SDK_VERSION+'\n'+
 '  open-ego doctor | help | version\n  open-ego pair          从 stdin 接收 {"code":"...","label":"Codex"}\n'+
 '  open-ego run           从 stdin 接收 JSON 操作；不执行脚本\n  open-ego status        仅列举该客户端获批的任务\n'+
 '  open-ego cancel <id>   停止指定任务\n  open-ego skill list | install <host> | remove <host>\n'+
 '授权从桌面版「设置 / 本机客户端」发起。不要将令牌写到仓库或聊天。';
const out=v=>process.stdout.write(JSON.stringify(v)+'\n');
async function input(){
 let text='';process.stdin.setEncoding('utf8');for await(const chunk of process.stdin){text+=chunk;check(text.length<200000,'REQUEST_LIMIT')}
 try{return JSON.parse(text.replace(/^\uFEFF/,''))}catch{throw fault('BAD_JSON')}
}
let roundTask;
async function main(){
 const [, ,op,arg,host]=process.argv;
 if(!op||['help','--help','-h'].includes(op)){console.log(usage);return}
 if(['version','--version','-v'].includes(op))return out({version:'0.2.0',protocol:SDK_VERSION});
 if(op==='doctor')return require('../../tools/doctor.cjs').run();
 if(op==='skill')return out(require('../../tools/skills.cjs').manage(arg,host));
 const folder=defaultFolder(),file=path.join(folder,'client.json');
 if(op==='pair'){
  const {code,label}=await input();check(typeof code==='string','INVALID_PAIRING');
  const api=await connect({folder,code,label:shortText(label,48)});fs.writeFileSync(file,JSON.stringify({credentials:api.credentials,handles:{}}),{mode:0o600});
  return out({ok:true,expires:api.credentials.expires});
 }
 check(fs.existsSync(file),'NOT_PAIRED');const data=JSON.parse(fs.readFileSync(file,'utf8'));
 const api=await connect({folder,credentials:data.credentials});
 if(op==='status')return out(await api.listTaskSpaces());
 if(op==='cancel'){check(Object.hasOwn(data.handles,arg),'ACCESS_DENIED');const task=await api.useTaskSpace(data.handles[arg]);roundTask=task;return out(await task.cancel())}
 check(op==='run','UNKNOWN_COMMAND');const req=await input();
 if(req.op==='createTaskSpace'||req.op==='claimTaskSpace'){
  const task=await api[req.op](req);roundTask=task;data.handles[task.spaceId]=task.handle();
  fs.writeFileSync(file,JSON.stringify(data),{mode:0o600});return out({spaceId:task.spaceId,name:task.name,ownership:task.ownership});
 }
 if(['hello','profiles','listTaskSpaces'].includes(req.op))return out(await api[req.op]());
 check(Object.hasOwn(data.handles,req.spaceId),'ACCESS_DENIED');
 const task=await api.useTaskSpace(data.handles[req.spaceId]);roundTask=task;
 if(req.op==='batch')return out(await task.batch(req.steps));
 return out(await task.send(req.op,{page:req.page,args:req.args,url:req.url,keep:req.keep,timeout:req.timeout,requestId:req.requestId}));
}
main().catch(error=>{const err=safeError(error);out({ok:false,...err});process.exitCode=err.code==='OUTCOME_UNKNOWN'?4:['NOT_PAIRED','ACCESS_DENIED','APP_NOT_RUNNING'].includes(err.code)?3:2}).finally(async()=>{
 if(roundTask){
  const row=await roundTask.roundStatus();process.stderr.write(JSON.stringify({taskStatus:row})+'\n');
 }
});
