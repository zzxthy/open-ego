'use strict';
// Integration driver. Chromium and the named-pipe broker are real. The
// authorised data and both clients exist only under this temporary QA home.
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const {app,BrowserWindow}=require('electron'),{Store}=require('../packages/storage/index.cjs');
const {Broker}=require('../packages/broker/index.cjs'),{LocalPipe}=require('../packages/broker/pipe.cjs');
const {DesktopEngine}=require('../engines/desktop/index.cjs'),{fixture}=require('../fixtures/site.cjs');
const {root,dev}=require('../tools/runtime.cjs'),{verify}=require('../tools/inputs.cjs');
const {fileHash}=require('../packages/storage/releases.cjs'),{sleep}=require('../packages/policy/index.cjs');
const folder=process.env.OPEN_EGO_QA_DIR,node=process.env.OPEN_EGO_NODE_EXE;
a.ok(folder&&path.dirname(folder)===path.join(dev,'qa')&&/^run-[\w-]+$/.test(path.basename(folder))&&!fs.lstatSync(folder).isSymbolicLink());
a.ok(node&&path.basename(node).toLowerCase()==='node.exe');
app.setPath('userData',folder);
const server=path.join(root,'tools','host-readonly.cjs'),cli=path.join(root,'apps/cli/index.cjs');
const home=path.join(folder,'profile'),local=path.join(home,'local'),ipc=path.join(local,'OpenEgo','ipc');
fs.mkdirSync(home);fs.mkdirSync(local);
const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,HOME:home,USERPROFILE:home,
 TMP:home,TEMP:home,LOCALAPPDATA:local,APPDATA:home},opt={cwd:home,env,windowsHide:true,stdio:['pipe','pipe','ignore']};
const report={status:'running',build:verify().manifest,source:fileHash(server),started:new Date().toISOString(),
 scope:'A separate Node stdio client against the shipping read-only service + CLI; Windows pipe and real local Electron fixture. This is not a third-party model call.',
 observed:[]};
const save=()=>fs.writeFileSync(path.join(root,'reports/host-application.json'),JSON.stringify(report,null,2));
async function command(operation,value){
 a.ok(['pair','run'].includes(operation));
 const child=spawn(node,[cli,operation],{...opt,timeout:18000});
 let text='';child.stdout.setEncoding('utf8');child.stdout.on('data',s=>{text+=s;if(text.length>32768)child.kill()});
 const closed=once(child,'close');child.stdin.end(JSON.stringify(value)+'\n');
 const [code]=await closed;a.equal(code,0);return JSON.parse(text);
}
function connection(allowed){
 const child=spawn(node,[server,...(allowed?['--paired-summary']:[])],{...opt,timeout:85000});
 const lines=require('node:readline').createInterface({input:child.stdout})[Symbol.asyncIterator]();
 const closed=once(child,'close');let number=0;
 function send(message){child.stdin.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n')}
 async function read(){
  const row=await lines.next();a.ok(!row.done&&row.value.length<=1024*8);return JSON.parse(row.value);
 }
 async function request(method,params={}){
  const id=++number;send({method,id,params});const result=await read();a.equal(result.id,id);return result;
 }
 async function call(name,args={}){
  const result=await request('tools/call',{name,arguments:args});a.ok(result.result);return result.result;
 }
 return {
  async start(){
   child.stdin.write('x'.repeat(65540)+'\n');a.equal((await read()).error.code,-32600);
   const initial=await request('initialize',{protocolVersion:'2025-11-25',clientInfo:{name:'local-test',version:'1'},capabilities:{}});
   a.equal(initial.result.serverInfo.name,'open-ego-readonly');send({method:'notifications/initialized'});
   const names=(await request('tools/list')).result.tools.map(t=>t.name);
   a.deepEqual(names,allowed?['open_ego_runtime','open_ego_task_summary']:['open_ego_runtime']);
   const details=await call('open_ego_runtime');a.equal(details.isError,false);
   a.equal(JSON.parse(details.content[0].text).revision,report.build.slice(0,10));
   a.equal((await request('tools/call',{name:'navigate',arguments:{}})).error.code,-32602);
   a.equal((await request('tools/call',{name:'open_ego_task_summary',arguments:allowed?{spaceId:'unused'}:{}})).error.code,-32602);
  },
  async summary(state){
   const reply=await call('open_ego_task_summary');a.equal(reply.isError,false);
   const rows=JSON.parse(reply.content[0].text);
   const names=['running','waiting','manual','review','cancelled','finished','failed','archived'];
   a.deepEqual(rows,{total:state?1:0,counts:Object.fromEntries(names.map(name=>[name,Number(name===state)]))});
   report.observed.push({state:state||'none',total:rows.total});save();
  },
  async unavailable(){
   const result=await call('open_ego_task_summary');a.equal(result.isError,true);
   a.equal(result.content.length,1);a.equal(result.content[0].text,'Local status unavailable. Check the build and, for task counts, pair the CLI manually.');
  },
  async close(){child.stdin.end();a.equal((await closed)[0],0)}
 };
}
async function run(){
 save();const site=await fixture(),store=new Store(folder);
 const win=new BrowserWindow({show:false,skipTaskbar:true,focusable:false,x:-20000,y:-20000});
 const engine=new DesktopEngine({folder,allowedDemo:site.origins,guestScript:path.join(root,'dist/guest.cjs'),notify:()=>{}});
 const broker=new Broker(store,engine),pipe=new LocalPipe(broker,ipc);await pipe.start();
 try{
  const personal=broker.addSpace({name:'Private sample'}),page=await broker.newPage(personal,{url:site.base,openedBy:'user'});
  win.contentView.addChildView(engine.views.get(page.id));win.showInactive();
  const first=connection(false);await first.start();await first.close();a.equal(pipe.sessions.size,0);
  const active=connection(true);await active.start();await active.unavailable();
  const paired=await command('pair',{code:pipe.issue('default').code,label:'Summary test'});a.equal(paired.ok,true);
  a.equal(pipe.sessions.size,1);const id=[...pipe.sessions.keys()][0];
  const other=broker.addSpace({personal:false,owner:'unrelated',name:'Not visible to this client',allowed:site.origins});
  await active.summary(null);
  // Only a fixed loopback read operation issued by the test CLI can be
  // approved by this substitute for the desktop consent click.
  const pending=command('run',{op:'createTaskSpace',name:'Synthetic summary',url:site.base+'/lab',allowed:site.origins,capabilities:['read'],timeout:11000});
  pending.catch(()=>{});const before=Date.now();let ticket;
  while(!ticket&&Date.now()-before<9000){ticket=[...broker.pending.values()].find(t=>t.agent===id&&!t.done);if(!ticket)await sleep(35)}
  a.ok(ticket);a.equal(ticket.name,'Synthetic summary');a.deepEqual(ticket.allowed,site.origins);
  a.deepEqual(ticket.capabilities,['read']);await broker.decide(ticket.ticket,true);
  const created=await pending,task=broker.getSpace(created.spaceId);
  const original=task.active;
  a.equal(task.owner,id);a.equal(task.state,'running');
  const check=async state=>{
   const n=task.trace.length,epoch=task.epoch;await active.summary(state);
   a.equal(task.trace.length,n);a.equal(task.epoch,epoch);a.equal(task.active,original);a.equal(broker.active,personal.id);
  };
  await check('running');broker.waitHuman(task,'REQUESTED_BY_AGENT');await check('waiting');
  broker.manual(task);await check('manual');broker.cancel(task);await check('cancelled');
  pipe.revoke(id);await active.unavailable();await active.close();
  a.equal(pipe.sessions.size,0);a.equal(other.state,'running');
  for(const s of [task,other])await broker.removeSpace(s);
  await engine.close(personal,page);a.equal(engine.views.size,0);a.equal(broker.queues.count,0);
  a.equal(verify().manifest,report.build);a.equal(fileHash(server),report.source);
  Object.assign(report,{status:'passed',otherClientHidden:true,personalHidden:true,unpairedDenied:true,revocationDenied:true,
   defaultBuildOnly:true,oversizeRejected:true,unknownOperationDenied:true,mutationCount:0,views:0,completed:new Date().toISOString()});save();
  console.log('PASS isolated local status: paired task counts, manual transition, single page unchanged and revocation');
 }finally{pipe.close();broker.shutdown();store.close();win.destroy();site.close()}
}
app.whenReady().then(run).then(()=>app.exit(0),e=>{
 report.status='failed';save();
 const loc=String(e.stack||'').match(/mcp-app\.cjs:\d+:\d+/)?.[0]||'check';
 console.error('Isolated host application check failed',loc,e.code||'TEST_FAILED');app.exit(1);
});
setTimeout(()=>app.exit(1),160000).unref();
