'use strict';
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {spawn,spawnSync}=require('node:child_process'),{once}=require('node:events');
const {isolated}=require('../tests/isolated-hosts.cjs');
// A separate trace from the discovery-only gate. The tested service is the
// unmodified shipping entry point. Never start a turn, supply credentials,
// load a user's host profile, or approve a request from another host.
const {root}=require('./runtime.cjs'),{verify}=require('./inputs.cjs');
const {fileHash}=require('../packages/storage/releases.cjs');
const service=path.join(root,'tools','host-readonly.cjs');
const runtime='open_ego_runtime',summary='open_ego_task_summary',scope='open_ego_qa';
const node=process.env.OPEN_EGO_NODE_EXE||process.execPath;
const build=verify().manifest,{dev}=require('./runtime.cjs'),name='host-codex-'+build.slice(0,10)+'.json';
const output=path.join(root,'reports',name),version=require('../package.json').version;
const stages=['running','waiting','manual','review','cancelled','finished','failed','archived'];
const expected=['none','running','waiting','manual','cancelled'];
function verifyReport(r){
 a.equal(r.status,'passed');a.equal(r.build,verify().manifest);a.equal(r.build,build);
 a.equal(r.driver,fileHash(__filename));a.equal(r.source,fileHash(service));
 a.equal(r.environment,fileHash(path.join(root,'tests/isolated-hosts.cjs')));
 a.equal(r.input,fileHash(path.join(root,'tests/runtime.cjs')));
 a.equal(r.host,'codex');a.match(r.version,/^\d+\.\d+\.\d+$/);a.equal(r.name,name);
 a.deepEqual(r.defaultTools,[runtime]);a.deepEqual(r.pairedTools,[runtime,summary]);
 a.deepEqual(r.replies,Array.from({length:2},()=>({version,revision:build.slice(0,10),sdk:1,readOnly:true})));
 a.deepEqual(r.observations,expected.map(state=>({state,total:state==='none'?0:1})));
 a.deepEqual(r.toolCalls,{runtime:2,summary:7,denied:2});
 for(const flag of ['revoked','samePage','ownerOnly','unpairedDenied','isolated','ephemeral','exited'])a.equal(r[flag],true);
 for(const n of ['providerRequests','modelTurns','mutations','views','queued'])a.equal(r[n],0);
 a.ok(Date.parse(r.completed)>Date.parse(r.started));
 return {host:r.host,version:r.version,runtimeCalls:r.toolCalls.runtime,counts:r.observations.length,expectedDenials:r.toolCalls.denied,modelTurns:r.modelTurns,providerRequests:r.providerRequests};
}
function receipt(){
 a.equal(fs.realpathSync(output),output);return verifyReport(JSON.parse(fs.readFileSync(output,'utf8')));
}
module.exports={receipt};
function host(){
 const blank=isolated(),{home,cwd,env}=blank;
 const bin=path.dirname(node);
 a.equal(path.basename(node).toLowerCase(),'node.exe');
 // The Electron launcher supplies the path to the ordinary Node executable.
 const exe=path.join(bin,path.relative(blank.bin,blank.codex));a.ok(fs.existsSync(exe));
 env.Path=bin+';'+path.join(process.env.SystemRoot,'System32');
 const options={cwd,env,windowsHide:true,encoding:'utf8',timeout:18000};
 const version=spawnSync(exe,['--version'],options).stdout?.match(/\b\d+\.\d+\.\d+\b/)?.[0];a.ok(version);
 return {exe,version,env,cwd,home};
}
async function start(local){
 const {exe,version,env,cwd,home}=host(),paired=Boolean(local);
 if(!paired)local=env.LOCALAPPDATA;
 else {a.equal(local,path.join(process.env.OPEN_EGO_QA_DIR,'profile','local'));a.equal(fs.realpathSync(local),local)}
 // No prompt or model turn. A reject-only listener counts any accidental
 // provider request; a nonzero count fails the run. No body or headers logged.
 let requests=0;
 const listener=require('node:http').createServer((req,res)=>{requests++;res.writeHead(403);res.end()});
 await new Promise((resolve,reject)=>listener.once('error',reject).listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+listener.address().port+'/v1';
 const data=['check_for_update_on_startup = false','model_provider = "isolated"','model = "not-called"',
    '[analytics]','enabled=false','[feedback]','enabled=false','[model_providers.isolated]','name = "Isolated QA"','base_url = '+JSON.stringify(url),
    'wire_api = "responses"','requires_openai_auth = false','[mcp_servers.'+scope+']',
    'command = '+JSON.stringify(node),'args = '+JSON.stringify(paired?[service,'--paired-summary']:[service]),
    'env = { LOCALAPPDATA = '+JSON.stringify(local)+' }','startup_timeout_sec = 18','enabled = true',''].join('\n');
 fs.writeFileSync(path.join(env.CODEX_HOME,'config.toml'),data,{flag:'wx'});
 const child=spawn(exe,['app-server','--listen','stdio://'],{env,cwd,windowsHide:true,stdio:['pipe','pipe','ignore']});
 const closed=once(child,'close'),timer=setTimeout(()=>child.kill(),47000);
 let n=0,thread=null,stage='init',turns=0;
 const calls={runtime:0,summary:0,denied:0};
 const lines=require('node:readline').createInterface({input:child.stdout})[Symbol.asyncIterator]();
 child.stdin.on('error',()=>{});
 const send=m=>child.stdin.write(JSON.stringify(m)+'\n');
 async function rpc(method,params){
  a.ok(['initialize','thread/start','mcpServerStatus/list','mcpServer/tool/call','thread/unsubscribe'].includes(method));
  stage=method;const id=++n;send({id,method,params});
  while(true){
   const row=await lines.next();a.ok(!row.done&&row.value.length<2*1024*1024);
   const msg=JSON.parse(row.value);
   if(msg.id===undefined){
    if(msg.method==='turn/started')turns++;
    continue;
   }
   if(msg.method)throw Error('UNEXPECTED_HOST_REQUEST');
   a.equal(msg.id,id);
   if(msg.error){console.error('Protocol failure',stage,Number(msg.error.code),['permission','thread','tool','unsupported','server','initializ','status','invalid','configuration','unknown','not found'].filter(k=>String(msg.error.message||'').toLowerCase().includes(k)));throw Error('RPC_ERROR')}
   a.ok(msg.result);return msg.result;
  }
 }
 async function close(){
  child.stdin.end();setTimeout(()=>{if(child.exitCode===null)child.kill()},1500).unref();
  await closed;clearTimeout(timer);listener.close();a.equal(requests,0);a.equal(turns,0);
 }
 async function call(tool){
  a.ok(tool===runtime||paired&&tool===summary);
  const result=await rpc('mcpServer/tool/call',{server:scope,threadId:thread,tool,arguments:{}});
  calls[tool===runtime?'runtime':'summary']++;if(result.isError===true)calls.denied++;
  a.equal(result.content.length,1);a.equal(result.content[0].type,'text');
  return result;
 }
 try{
  await rpc('initialize',{clientInfo:{name:'open_ego_call_qa',title:'Open Ego local read-only test',version:'0.2.0'},capabilities:{experimentalApi:true}});
  send({method:'initialized',params:{}});
  const result=await rpc('thread/start',{ephemeral:true,cwd,sandbox:'read-only',approvalPolicy:'on-request',model:'not-called',modelProvider:'isolated',allowProviderModelFallback:false});
  a.equal(result.thread.ephemeral,true);a.equal(result.thread.turns.length,0);a.equal(result.modelProvider,'isolated');
  thread=result.thread.id;
  const list=await rpc('mcpServerStatus/list',{serverName:scope,detail:'toolsAndAuthOnly',threadId:thread});
  const item=list.data.find(row=>row.name===scope);a.ok(item);
  const names=Object.values(item.tools).map(x=>x.name).sort();a.deepEqual(names,paired?[runtime,summary]:[runtime]);
  const localProof=await call(runtime);a.equal(localProof.isError,false);
  const observed=JSON.parse(localProof.content[0].text);
  a.deepEqual(observed,{version:require('../package.json').version,revision:build.slice(0,10),sdk:1,readOnly:true});
  return {version,observed,names,call,calls,async stop(){
   try{const result=await rpc('thread/unsubscribe',{threadId:thread});a.equal(result.status,'unsubscribed')}
   finally{await close()}
   return {requests,turns};
  }};
 }catch(e){await close();throw e}
}
async function run(){
 const {Store}=require('../packages/storage/index.cjs'),{app,BrowserWindow}=require('electron');
 const {Broker}=require('../packages/broker/index.cjs'),{LocalPipe}=require('../packages/broker/pipe.cjs');
 const {DesktopEngine}=require('../engines/desktop/index.cjs'),{fixture}=require('../fixtures/site.cjs');
 const {sleep}=require('../packages/policy/index.cjs');
 const folder=process.env.OPEN_EGO_QA_DIR,cli=path.join(root,'apps/cli/index.cjs');
 const home=path.join(folder,'profile'),local=path.join(home,'local'),ipc=path.join(local,'OpenEgo','ipc');
 fs.mkdirSync(home);fs.mkdirSync(local);
 a.equal(fs.realpathSync(local),local);a.equal(fs.existsSync(ipc),false);
 const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,HOME:home,USERPROFILE:home,
 TMP:home,TEMP:home,LOCALAPPDATA:local,APPDATA:home},opt={cwd:home,env,windowsHide:true,stdio:['pipe','pipe','ignore']};
 const result={name,status:'running',build,host:'codex',driver:fileHash(__filename),source:fileHash(service),
  environment:fileHash(path.join(root,'tests/isolated-hosts.cjs')),input:fileHash(path.join(root,'tests/runtime.cjs')),
  started:new Date().toISOString(),scope:'Two temporary empty Codex app-server contexts; no user prompt or model turn. Real read-only MCP runtime and aggregate calls through the local app, not model reasoning or a shipping EXE task. A loopback provider listener always rejects. Only synthetic task counts and version are recorded.',observations:[],replies:[]};
 async function command(operation,value){
 a.ok(['pair','run'].includes(operation));
 const child=spawn(node,[cli,operation],{...opt,timeout:18000});
 let text='';child.stdout.setEncoding('utf8');child.stdout.on('data',s=>{text+=s;if(text.length>32768)child.kill()});
 const closed=once(child,'close');child.stdin.end(JSON.stringify(value)+'\n');
 const [code]=await closed;a.equal(code,0);return JSON.parse(text);
}

 const site=await fixture(),store=new Store(folder);
 const win=new BrowserWindow({show:false,skipTaskbar:true,focusable:false,x:-20000,y:-20000});
 const engine=new DesktopEngine({folder,allowedDemo:site.origins,guestScript:path.join(root,'dist/guest.cjs'),notify:()=>{}});
 const broker=new Broker(store,engine),pipe=new LocalPipe(broker,ipc);await pipe.start();
 let active,mutations=0;
 try{
  const personal=broker.addSpace({name:'Private sample'}),page=await broker.newPage(personal,{url:site.base,openedBy:'user'});
  win.contentView.addChildView(engine.views.get(page.id));win.showInactive();
  const first=await start(null),end1=await first.stop();a.equal(pipe.sessions.size,0);
  result.defaultTools=first.names;result.version=first.version;result.replies.push(first.observed);
  console.log('Real host build response and default catalog: OK');
  active=await start(local);
  result.pairedTools=active.names;result.replies.push(active.observed);a.equal(active.version,first.version);
  async function denied(){
   const r=await active.call(summary);a.equal(r.isError,true);a.equal(r.content[0].text,'Local status unavailable. Check the build and, for task counts, pair the CLI manually.');
  }
  await denied();a.equal(pipe.sessions.size,0);result.unpairedDenied=true;
  const paired=await command('pair',{code:pipe.issue('default').code,label:'Codex summary QA'});a.equal(paired.ok,true);
  a.equal(pipe.sessions.size,1);const id=[...pipe.sessions.keys()][0];
  const other=broker.addSpace({personal:false,owner:'isolated-other',name:'Not visible',allowed:site.origins});
  const count=async state=>{
   const r=await active.call(summary);a.equal(r.isError,false);
   const data=JSON.parse(r.content[0].text);
   a.deepEqual(data,{total:state==='none'?0:1,counts:Object.fromEntries(stages.map(s=>[s,Number(s===state)]))});
   a.equal(broker.active,personal.id);a.equal(other.state,'running');
   result.observations.push({state,total:data.total});
  };
  await count('none');
  // Browser creation and every change of state come from this test harness,
  // not from the host. Only this fixed loopback read action can be approved.
  const pending=command('run',{op:'createTaskSpace',name:'Local counts only',url:site.base+'/lab',allowed:site.origins,capabilities:['read'],timeout:11000});
  pending.catch(()=>{});let ticket;const before=Date.now();
  while(!ticket&&Date.now()-before<9000){ticket=[...broker.pending.values()].find(t=>t.agent===id&&!t.done);if(!ticket)await sleep(35)}
  a.ok(ticket);a.equal(ticket.name,'Local counts only');a.deepEqual(ticket.allowed,site.origins);
  a.deepEqual(ticket.capabilities,['read']);await broker.decide(ticket.ticket,true);
  const task=broker.getSpace((await pending).spaceId),original=task.active;
  a.equal(task.owner,id);a.equal(task.state,'running');
  const check=async state=>{
   const n=task.trace.length,epoch=task.epoch;a.equal(task.state,state);a.equal(task.active,original);
   await count(state);
   mutations+=Math.abs(task.trace.length-n)+Number(task.epoch!==epoch)+Number(task.active!==original)+Number(task.state!==state);
   a.equal(mutations,0);a.equal(task.trace.length,n);a.equal(task.epoch,epoch);a.equal(task.active,original);a.equal(task.state,state);
  };
  await check('running');broker.waitHuman(task,'REQUESTED_BY_AGENT');await check('waiting');
  broker.manual(task);await check('manual');broker.cancel(task);await check('cancelled');
  pipe.revoke(id);await denied();a.equal(pipe.sessions.size,0);
  const seen=active;active=null;const end2=await seen.stop();
  result.toolCalls=Object.fromEntries(['runtime','summary','denied'].map(k=>[k,first.calls[k]+seen.calls[k]]));
  for(const s of [task,other])await broker.removeSpace(s);
  await engine.close(personal,page);a.equal(engine.views.size,0);a.equal(broker.queues.count,0);
  Object.assign(result,{status:'passed',revoked:true,samePage:true,ownerOnly:true,isolated:true,ephemeral:true,exited:true,
   providerRequests:end1.requests+end2.requests,modelTurns:end1.turns+end2.turns,mutations,views:engine.views.size,queued:broker.queues.count,completed:new Date().toISOString()});
  console.log('Verified',verifyReport(result));
  if(process.argv.includes('--build')){
   a.equal(fs.realpathSync(path.dirname(output)),path.dirname(output));
   fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});receipt();
  }
 }finally{
  if(active)await active.stop().catch(()=>{});
  pipe.close();broker.shutdown();store.close();win.destroy();site.close();
 }
}
if(require.main===module||process.argv[1]&&path.resolve(process.argv[1])===__filename){
 if(process.argv.includes('--preview')||process.argv.includes('--build')){
  a.ok(process.versions.electron);a.equal(process.argv.includes('--preview'),!process.argv.includes('--build'));
  if(process.argv.includes('--build'))a.ok(!fs.existsSync(output),'Different records may not overwrite existing evidence');
  const folder=process.env.OPEN_EGO_QA_DIR;
  a.ok(folder&&path.dirname(folder)===path.join(dev,'qa')&&/^run-[\w-]+$/.test(path.basename(folder)));
  a.equal(fs.realpathSync(folder),folder);
  const {app}=require('electron');app.setPath('userData',folder);
  app.whenReady().then(run).then(()=>app.exit(0),e=>{
   const point=String(e.stack||'').match(/host-codex\.cjs:\d+:\d+/)?.[0]||'check';
   console.error('Host proof failed',e.name,e.code||'TEST_REJECTED',point);app.exit(1)
  });
  setTimeout(()=>app.exit(1),145000).unref();
 }else{a.equal(process.argv[2],'--verify');console.log('Verified',receipt())}
}
