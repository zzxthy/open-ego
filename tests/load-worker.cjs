'use strict';
const {app,BrowserWindow,clipboard}=require('electron'),path=require('node:path'),assert=require('node:assert/strict'),fs=require('node:fs');
const {Store}=require('../packages/storage/index.cjs'),{Broker}=require('../packages/broker/index.cjs'),{DesktopEngine}=require('../engines/desktop/index.cjs');
const {fixture}=require('../fixtures/site.cjs');const {sleep,digest,id}=require('../packages/policy/index.cjs');
const folder=process.env.OPEN_EGO_QA_DIR,quick=process.argv.includes('--quick');
if(!folder||!path.basename(folder).startsWith('run-'))throw Error('Use tests/runtime.cjs');
app.setPath('userData',folder);
const reports=path.join(__dirname,'..','reports');fs.mkdirSync(reports,{recursive:true});
const startBuild=require('../tools/inputs.cjs').verify();
const sample=process.argv.find(x=>/^--sample=[123]$/.test(x))?.slice(-1);
const panel=process.argv.find(x=>/^--memory-panel=[123]$/.test(x))?.slice(-1);
if(panel)assert.ok(quick&&!sample,'Memory panel only supports a separate short run');
const file=path.join(reports,panel?'load-memory-'+panel+'.json':quick?(sample?'load-repeat-'+sample+'.json':'load-quick.json'):'load-aligned.json');
const report={recoveries:0,maxDelayMs:0,build:startBuild.manifest,inputs:startBuild.inputs,started:new Date().toISOString(),electron:process.versions.electron,chrome:process.versions.chrome,
 mode:quick?'short':'60-minute',status:'running',focusChanges:0,clipboardCalls:0,rounds:0,invalidRefs:0,measurements:[],heartbeats:[]};
function save(){fs.writeFileSync(file,JSON.stringify(report,null,2))}
// The memory comparison only records this app's process classes, not PIDs,
 // titles or device information. Keep historical working-set definition.
function memory(){const list=app.getAppMetrics();
 const detail=panel?{
   privateMiB:list.every(row=>Number.isFinite(row.memory?.privateBytes))?+(list.reduce((n,row)=>n+row.memory.privateBytes,0)/1024).toFixed(1):null,
   parts:list.map(({type,memory})=>({kind:type,workingSetMiB:+(memory.workingSetSize/1024).toFixed(1),
    privateMiB:Number.isFinite(memory.privateBytes)?+(memory.privateBytes/1024).toFixed(1):null}))
 }:{};
 return {...detail,cpuPercent:+list.reduce((n,r)=>n+(r.cpu?.percentCPUUsage||0),0).toFixed(3),
 workingSetMiB:+(list.reduce((n,r)=>n+(r.memory?.workingSetSize||0),0)/1024).toFixed(1),processes:list.length}}
app.whenReady().then(async()=>{
 const site=await fixture(),store=new Store(folder);
 const win=new BrowserWindow({show:false,width:1250,height:820,x:-20000,y:-20000,skipTaskbar:true,focusable:false});
 const engine=new DesktopEngine({folder,allowedDemo:site.origins,guestScript:path.join(__dirname,'../dist/guest.cjs'),notify:()=>{}});
 const broker=new Broker(store,engine);save();
 const personal=broker.addSpace({name:'Personal'}),foreground=await broker.newPage(personal,{openedBy:'user',url:site.base});
 const entries=[];
 const make=async i=>{
  const s=broker.addSpace({personal:false,name:'Load '+i,owner:'qa',allowed:site.origins,capabilities:['read','navigate','interact','capture','files'],ttl:3600000});
  const start=performance.now();const p=await broker.newPage(s,{url:site.base});const end=performance.now();
  const run=(op,args={})=>broker.call('qa',{spaceId:s.id,epoch:s.epoch,token:s.token,op,page:p.id,args,requestId:id()});
  return {s,p,run,start,end};
 };
 entries.push(...await Promise.all([1,2,3,4].map(make)));
 report.navIntervals=entries.map(({start,end})=>[start,end]);report.overlap=Math.min(entries[0].end,entries[1].end)-Math.max(entries[0].start,entries[1].start);
 assert.ok(report.overlap>0);
 for(const row of [...entries,{p:foreground}]){const v=engine.views.get(row.p.id);win.contentView.addChildView(v);v.setVisible(true)}
 win.showInactive();await sleep(300);
 const wc=engine.wc(foreground);
 // Test-only instrumentation of the synthetic input; no system events are sent or read.
 await wc.executeJavaScript("document.querySelector('#query').focus();window.blurCount=0;document.querySelector('#query').addEventListener('blur',()=>window.blurCount++)");
 for(const name of ['write','writeText','writeHTML','writeImage','clear']){
  try{clipboard[name]=()=>{report.clipboardCalls++;throw Error('unexpected OS clipboard write')}}catch{}
 }
 for(const e of entries)engine.wc(e.p).on('focus',()=>report.focusChanges++);
 for(let i=0;i<100;i++){
  const target='前台-'+i;
  await Promise.all([
   wc.executeJavaScript("document.querySelector('#query').value="+JSON.stringify(target)),
   entries[0].run('fill',{target:'#query',value:'甲-'+i}),
   entries[1].run('fill',{target:'#query',value:'乙-'+i}),
  ]);
  const values=await Promise.all([wc,...entries.slice(0,2).map(e=>engine.wc(e.p))].map(w=>w.executeJavaScript("document.querySelector('#query').value")));
  assert.deepEqual(values,[target,'甲-'+i,'乙-'+i]);assert.equal(broker.active,personal.id);report.rounds++;
  if(i===49){win.minimize();await sleep(150);win.restore();await sleep(200)}
 }
 report.inputDigest=digest(await wc.executeJavaScript("document.querySelector('#query').value"));
 report.domBlur=await wc.executeJavaScript('window.blurCount');assert.equal(report.focusChanges,0);assert.equal(report.domBlur,0);assert.equal(report.clipboardCalls,0);
 console.log('FOCUS',report.rounds,report.focusChanges,report.domBlur);save();
 const fourth=entries[3];await fourth.run('goto',{url:site.base+'/lab'});
 const ref=(await fourth.run('snapshot',{mode:'full'})).frames[0].items.find(x=>x.name==='替换目标').ref;
 await fourth.run('click',{target:'#replace'});
 for(let i=0;i<100;i++){
  await assert.rejects(fourth.run('click',{target:ref}),{code:'STALE_REFERENCE'});report.invalidRefs++;
 }
 await fourth.run('goto',{url:site.base});save();
 for(const concurrency of [1,2,4]){
  const samples=[];const active=entries.slice(0,concurrency);
  for(let round=0;round<30;round++){
   const start=performance.now();
   const data=await Promise.all(active.map(async({run})=>{const r=await run('snapshot',{mode:'viewport',limit:200});await run('click',{target:'#inc'});return r}));
   samples.push({ms:+(performance.now()-start).toFixed(2),nodes:data.reduce((n,r)=>n+r.count,0),bytes:Buffer.byteLength(JSON.stringify(data)),...memory()});
  }
  const numbers=samples.map(s=>s.ms).sort((a,b)=>a-b);const row={concurrency,p50:numbers[14],p95:numbers[28],maxMiB:Math.max(...samples.map(s=>s.workingSetMiB)),samples};
  report.measurements.push(row);save();console.log('LOAD',concurrency,'p50',row.p50,'p95',row.p95,'maxMiB',row.maxMiB);
 }
 for(let i=0;i<30;i++){
  const temp=await make('cycle '+i);await temp.run('snapshot',{mode:'viewport'});await broker.finish(temp.s);await broker.removeSpace(temp.s);
  assert.equal(engine.views.size,5);assert.equal(engine.windows.size,5);report.cycles=i+1;
 }
 report.soakStart=new Date().toISOString();const start=Date.now(),target=quick?3000:3600000;
 report.preSoak=memory();save();
 // The 1-hour lease must expire, not silently renew. Stop issuing work just
 // before expiration; the final sweep must revoke all four leases.
 let due=start;
 for(let tick=0;Date.now()-start<target;tick++){
  const began=Date.now(),delayMs=Math.max(0,began-due);report.maxDelayMs=Math.max(report.maxDelayMs,delayMs);
  const before=entries.map(({p})=>p.events.seq);
  const active=entries.filter(e=>e.s.until-Date.now()>10000);
  if(active.length)await Promise.all(active.map(({run})=>run('snapshot',{mode:'viewport',limit:60})));
  const recovered=entries.reduce((n,{p},i)=>n+p.events.history.filter(e=>e.seq>before[i]&&e.type==='observation.retry').length,0);
  report.recoveries+=recovered;
  broker.sweep();
  report.heartbeats.push({elapsedMs:Date.now()-start,delayMs,probeMs:Date.now()-began,recovered,active:active.length,views:engine.views.size,queueDepth:broker.queues.count,...memory()});
  save();const pause=Math.max(1,Math.min(quick?500:15000,target-(Date.now()-start)));due=Date.now()+pause;await sleep(pause);
 }
 report.durationMs=Date.now()-start;broker.sweep();
 if(!quick)for(const e of entries)assert.equal(e.s.reason,'LEASE_EXPIRED');
 for(const e of entries)await broker.removeSpace(e.s);assert.equal(engine.views.size,1);assert.equal(broker.queues.count,0);
 await engine.close(personal,foreground);report.finalViews=engine.views.size;report.finalTracked=engine.windows.size;
 assert.equal(report.finalViews,0);assert.equal(report.finalTracked,0);assert.ok(report.heartbeats.every(row=>row.queueDepth===0&&row.views===5));
 broker.shutdown();store.close();site.close();win.destroy();assert.equal(require('../tools/inputs.cjs').verify().manifest,startBuild.manifest);
 report.completed=new Date().toISOString();report.status='passed';save();console.log('LOAD PASS',file);app.exit(0);
}).catch(e=>{report.status='failed';report.failedAt=new Date().toISOString();report.error=String(e?.stack||e).replaceAll(path.resolve(__dirname,'..'),'<project>');save();console.error(e);app.exit(1)});
setTimeout(()=>{report.status='timeout';save();app.exit(1)},quick?120000:3900000).unref();
