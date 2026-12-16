'use strict';
// Discover our skill in each actual host's local metadata API only. The
// subprocess gets no parent credentials or writable personal config path.
// Never start a conversation, execute a skill or submit an inference request.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),{manage}=require('../tools/skills.cjs'),{verify}=require('../tools/inputs.cjs');
const {home,cwd,bin,codex,opencode,env}=require('./isolated-hosts.cjs').isolated();

const file=path.join(__dirname,'../reports/host-discovery.json');
const report={status:'running',build:verify().manifest,started:new Date().toISOString(),scope:'Standalone host skill discovery only; temporary home, no model request or personal configuration change',tests:[]};
function save(){fs.writeFileSync(file,JSON.stringify(report,null,2))}
function run(bin,args){
 const r=spawnSync(bin,args,{env,cwd,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4194304});
 assert.equal(r.error?.code,undefined);assert.equal(r.status,0);return r.stdout;
}
function verifyRecord(host,entry,expected){
 const f=path.resolve(home,host==='codex'?'.codex/skills':'.config/opencode/skills','open-ego','SKILL.md');
 if(!expected){assert.equal(entry,undefined);assert.equal(fs.existsSync(f),false);return}
 assert.ok(entry);assert.equal(path.resolve(entry.location||entry.path).toLowerCase(),f.toLowerCase());
 assert.ok(entry.description.includes('bounded browser tasks'));if(host==='codex')assert.ok(entry.enabled);
}
function scanOpenCode(){
 const skills=JSON.parse(run(opencode,['debug','skill','--pure']));
 assert.ok(Array.isArray(skills));return skills.find(x=>x.name==='open-ego');
}
function scanCodex(){
 fs.writeFileSync(path.join(env.CODEX_HOME,'config.toml'),'check_for_update_on_startup = false\n[analytics]\nenabled=false\n[feedback]\nenabled=false\n',{flag:'wx'});
 return new Promise((resolve,reject)=>{
  const child=spawn(codex,['app-server','--listen','stdio://'],{cwd,env,windowsHide:true,stdio:['pipe','pipe','ignore']});
  const send=msg=>child.stdin.write(JSON.stringify(msg)+'\n');let finished=false;
  const fail=()=>{if(!finished){child.kill();reject(new Error('Codex local discovery incomplete'))}};
  const timer=setTimeout(()=>{if(!finished)fail();else child.kill()},45000);
  child.on('error',fail);child.stdin.on('error',fail);
  child.on('exit',()=>{clearTimeout(timer);if(finished)resolve();else reject(new Error('Codex exited before discovery'))});
  require('node:readline').createInterface({input:child.stdout}).on('line',line=>{
   try{
    const r=JSON.parse(line);if(r.id===undefined)return;
    assert.ok(!r.error&&r.result);
    if(r.id===1)send({method:'initialized',params:{}});
    else{
     const entry=r.result.data[0].skills.find(x=>x.name==='open-ego');
     verifyRecord('codex',entry,r.id===2);console.log('local discovery phase',r.id);
     if(r.id===3){finished=true;child.stdin.end();setTimeout(()=>{if(child.exitCode===null)child.kill()},1400).unref();return}
     manage('remove','codex',home);
    }
    send({method:'skills/list',id:r.id+1,params:{cwds:[cwd],forceReload:true}});
   }catch{fail()}
  });
  send({method:'initialize',id:1,params:{clientInfo:{name:'open_ego_qa',title:'Open Ego local discovery',version:require('../package.json').version}}});
 });
}
(async()=>{
 save();
 for(const [host,exe] of Object.entries({codex,opencode})){
  const row={host,pass:false};report.tests.push(row);
  if(!fs.existsSync(exe)){row.unavailable=true;save();continue}
  row.version=run(exe,['--version']).match(/\b\d+\.\d+\.\d+\b/)?.[0];assert.ok(row.version);
  manage('install',host,home);
  if(host==='codex')await scanCodex();
  else{
   verifyRecord(host,scanOpenCode(),true);manage('remove',host,home);verifyRecord(host,scanOpenCode(),false);
  }
  Object.assign(row,{pass:true,discovered:true,removed:true});save();
  console.log(host,row.version,'discovery and removal: OK');
 }
 report.passed=report.tests.filter(t=>t.pass).length;report.total=report.tests.length;
 report.status=report.passed===report.total?'passed':'unavailable';report.completed=new Date().toISOString();save();
 if(report.status!=='passed'&&process.argv.includes('--require-both'))process.exitCode=1;
})().catch(e=>{console.error('Host check failed',report.tests.at(-1)?.host,e.name,e.code||'CHECK_FAILED');report.status='failed';save();process.exitCode=1});
