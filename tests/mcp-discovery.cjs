'use strict';
// Empty temporary host configuration. Observe protocol names only, never
// request payloads. No thread creation, chat, prompt, inference, or login.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {spawn,spawnSync}=require('node:child_process');
const {isolated}=require('./isolated-hosts.cjs'),{verify}=require('../tools/inputs.cjs');
const {fileHash}=require('../packages/storage/releases.cjs');
const server=path.join(__dirname,'../tools/host-readonly.cjs');
const report={status:'running',build:verify().manifest,source:fileHash(server),started:new Date().toISOString(),
 scope:'Local MCP discovery only in two new host homes; no live session, conversation, model, real browser profile or application credentials.',hosts:[]};
const save=()=>fs.writeFileSync(path.join(__dirname,'../reports/host-protocol.json'),JSON.stringify(report,null,2));
function prepare(host){
 const sandbox=isolated(),{home,cwd,env}=sandbox;
 const script=path.join(home,'observer.cjs'),log=path.join(home,'events.txt');
 // Fixed, test-owned shim: pass only recognised protocol phase labels to an
 // empty test file. The actual protocol implementation is the shipping code.
 fs.writeFileSync(script,"'use strict';\n"+
  'const fs=require("node:fs"),service=require('+JSON.stringify(server)+');\n'+
  'service.serve({signal:s=>{if(["initialize","ready","list","build","counts"].includes(s))fs.appendFileSync('+JSON.stringify(log)+',s+"\\n")}}).catch(()=>{process.exitCode=1});\n',{flag:'wx'});
 const args=[process.execPath,script],tool='open_ego_qa';
 if(host==='codex'){
  const content=['check_for_update_on_startup = false','[analytics]','enabled=false','[feedback]','enabled=false',
    '[mcp_servers.'+tool+']','command = '+JSON.stringify(args[0]),'args = ['+JSON.stringify(args[1])+']',
    'startup_timeout_sec = 18','enabled = true',''].join('\n');
  fs.writeFileSync(path.join(env.CODEX_HOME,'config.toml'),content,{flag:'wx'});
 }else{
  env.OPENCODE_CONFIG=path.join(env.OPENCODE_CONFIG_DIR,'opencode.json');
  fs.writeFileSync(env.OPENCODE_CONFIG,JSON.stringify({autoupdate:false,share:'disabled',enabled_providers:[],
   mcp:{[tool]:{type:'local',command:args,enabled:true,timeout:18000}}}),{flag:'wx'});
 }
 const exe=sandbox[host];
 a.ok(fs.existsSync(exe));
 const run=spawnSync(exe,['--version'],{cwd,env,windowsHide:true,encoding:'utf8',timeout:18000});
 const version=run.stdout?.match(/\b\d+\.\d+\.\d+\b/)?.[0];a.ok(version);
 return {cwd,env,exe,tool,version,
  events:()=>fs.existsSync(log)?fs.readFileSync(log,'utf8').trim().split('\n'):[]};
}
function inspectCodex({exe,env,cwd,tool}){
 return new Promise((resolve,reject)=>{
  const child=spawn(exe,['app-server','--listen','stdio://'],{env,cwd,windowsHide:true,stdio:['pipe','pipe','ignore']});
  const send=m=>child.stdin.write(JSON.stringify(m)+'\n');
  let ready=false;
  const timer=setTimeout(()=>{child.kill();if(!ready)reject(Error('DISCOVERY_TIMEOUT'))},52000);
  const fail=()=>{if(!ready){clearTimeout(timer);child.kill();reject(Error('LOCAL_DISCOVERY_UNAVAILABLE'))}};
  child.on('error',fail);child.stdin.on('error',fail);
  child.on('exit',()=>{clearTimeout(timer);ready?resolve():reject(Error('DISCOVERY_EXIT'))});
  require('node:readline').createInterface({input:child.stdout}).on('line',line=>{
   try{
    const msg=JSON.parse(line);if(msg.id===undefined||ready)return;
    if(msg.error)console.log('Codex status code',Number(msg.error.code));
    a.ok(!msg.error&&msg.result);
    if(msg.id===1){
     send({method:'initialized',params:{}});
     send({method:'mcpServerStatus/list',id:2,params:{serverName:tool,detail:'toolsAndAuthOnly'}});
    }else if(msg.id===2){
     const result=msg.result.data.find(row=>row.name===tool);
     console.log('Codex requested server found',!!result,'tool count',Object.keys(result?.tools||{}).length);
     a.ok(result);
     const names=Object.values(result.tools).map(row=>row.name);
     a.deepEqual(names,['open_ego_runtime']);
     ready=true;child.stdin.end();setTimeout(()=>{if(child.exitCode===null)child.kill()},1600).unref();
    }
   }catch{fail()}
  });
  send({method:'initialize',id:1,params:{clientInfo:{name:'open_ego_host_qa',title:'Open Ego local MCP discovery',version:require('../package.json').version}}});
 });
}
async function main(){
 save();
 for(const host of ['codex','opencode']){
  const probe=prepare(host),{cwd,env,exe,tool,version}=probe;
  const entry={host,version,pass:false};report.hosts.push(entry);save();
  try{
   if(host==='codex')await inspectCodex(probe);
   else{
    const result=spawnSync(exe,['mcp','list','--pure'],{cwd,env,windowsHide:true,encoding:'utf8',timeout:52000,maxBuffer:65536});
    const content=String(result.stdout||'')+String(result.stderr||'');
    const decoded=require('node:util').stripVTControlCharacters(content);
    a.equal(result.status,0);
    const own=decoded.split(/\r?\n/).find(s=>s.includes(tool)&&/\bconnected\b/i.test(s));
    a.ok(own,'Local service not shown as connected');
   }
  }finally{
   const phases=probe.events();console.log(host,version,phases.length,'protocol records');
   a.ok(phases.every(v=>['initialize','ready','list','build','counts'].includes(v)));
   entry.handshakes=phases.filter(x=>x==='initialize').length;
   entry.ready=phases.includes('ready');entry.lists=phases.filter(x=>x==='list').length;
   entry.calls=phases.filter(x=>x==='build'||x==='counts').length;
   a.ok(entry.handshakes>=1&&entry.ready&&entry.lists>=1&&entry.calls===0);
  }
  entry.pass=true;save();
 }
 a.equal(verify().manifest,report.build);a.equal(fileHash(server),report.source);
 report.status='passed';report.completed=new Date().toISOString();save();
 console.log('PASS isolated MCP host protocol',report.hosts);
}
main().catch(e=>{report.status='failed';const loc=String(e.stack||'').match(/mcp-discovery\.cjs:\d+:\d+/)?.[0]||'check';
 console.error('MCP metadata check failed',report.hosts.at(-1)?.host,e.code||'TEST_FAILED',loc);save();process.exitCode=1});
