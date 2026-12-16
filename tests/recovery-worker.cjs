'use strict';
// Extra isolated browser behavior checks. No system clipboard, screen, or
// physical keyboard access; all signals are synthetic and fixture-local.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {app,BrowserWindow}=require('electron');
const {Broker}=require('../packages/broker/index.cjs'),{Store}=require('../packages/storage/index.cjs');
const {DesktopEngine}=require('../engines/desktop/index.cjs'),{privateState}=require('../engines/desktop/private.cjs');
const {Client}=require('../packages/sdk/index.cjs'),{fixture}=require('../fixtures/site.cjs');
const {sleep}=require('../packages/policy/index.cjs'),{root,dev}=require('../tools/runtime.cjs');
const folder=process.env.OPEN_EGO_QA_DIR;
if(!folder||path.dirname(folder)!==path.join(dev,'qa')||!/^run-[\w-]+$/.test(path.basename(folder)))throw Error('Use tests/runtime.cjs');
app.setPath('userData',folder);
const proof=require('../tools/inputs.cjs').verify(),target=path.join(root,'reports/read-recovery.json');
const record={started:new Date().toISOString(),build:proof.manifest,inputs:proof.inputs,status:'running',tests:[]};
const save=()=>fs.writeFileSync(target,JSON.stringify(record,null,2));
async function until(fn,ms=5000){
 const end=Date.now()+ms;
 do{if(await fn())return true;await sleep(25)}while(Date.now()<end);
 throw Error('Condition timed out: '+fn.toString().slice(0,90));
}
async function run(){
 const site=await fixture(),store=new Store(folder),base=site.base;
 const windows=[0,1].map(i=>new BrowserWindow({show:false,width:1210,height:820,x:-20000,y:-20000-i*900,skipTaskbar:true,focusable:false}));
 const engine=new DesktopEngine({folder,allowedDemo:site.origins,guestScript:path.join(root,'dist/guest.cjs'),notify:()=>{}});
 const broker=new Broker(store,engine),client=new Client(r=>broker.call('checks',r)),person=broker.addSpace({name:'Primary'});
 const mount=(p,n)=>{const v=engine.views.get(p.id);windows[n].contentView.addChildView(v);v.setVisible(true);return engine.wc(p)};
 const own=mount(await broker.newPage(person,{url:base,openedBy:'user'}),0);
 await own.executeJavaScript("document.querySelector('#query').value='独立输入区';document.querySelector('#query').focus()");
 windows.forEach(w=>w.showInactive());
 async function check(name,run,route='/'){
  const row={name};record.tests.push(row);let s;
  try{
   s=broker.addSpace({personal:false,name:'Probe '+record.tests.length,owner:'checks',allowed:site.origins,capabilities:['read','interact','navigate','capture']});
   const p=await broker.newPage(s,{url:new URL(route,base).href}),wc=mount(p,1),task=await client.useTaskSpace({spaceId:s.id,token:s.token}),page=task.page();
   // Drop a single reply, never a request. The actual renderer and
   // guest handler still execute. No challenge is solved by this probe.
   const frame=wc.mainFrame,send=frame.send.bind(frame),seen={};
   let hook=()=>false;
   frame.send=(channel,...args)=>{
    if(channel==='oe:observe'){
     const [reply,request]=args;seen[request.op]=(seen[request.op]||0)+1;
     const next=hook(request.op,seen[request.op]);
     if(next==='delay'){
      // Hold a real result after dispatch. Do not make a second request.
      const existing=frame.ipc.listeners(reply);a.equal(existing.length,1);frame.ipc.removeAllListeners(reply);
      frame.ipc.once(reply,(event,data)=>{
       const senderFrame=event.senderFrame;setTimeout(()=>existing[0]({senderFrame},data),3950);
      });
     }else if(next==='stale')request.issuedAt=Date.now()-120000;
     else if(next)frame.ipc.removeAllListeners(reply);
    }
    return send(channel,...args);
   };
   try{row.evidence=await run({p,wc,s,task,page,seen,drop:fn=>{hook=fn}})}
   finally{delete frame.send}
   a.equal(broker.active,person.id);a.equal(await own.executeJavaScript("document.querySelector('#query').value"),'独立输入区');row.pass=true;
  }catch(e){row.pass=false;row.code=e.code||'ASSERTION';console.error('FAIL',name,e.stack)}
  finally{if(s)await broker.removeSpace(s);save();console.log(row.name,row.pass,JSON.stringify(row.evidence||{}))}
 }

 await check('R01 Interrupted read: re-verify and recover only once',async({page,p,s,seen,drop})=>{
  drop((op,n)=>op==='snapshot'&&n===1);
  const data=await page.snapshot();a.ok(data.count>0);a.equal(seen.snapshot,2);a.equal(seen.verify,2);a.equal(seen.act,undefined);
  a.equal(p.events.history.filter(x=>x.type==='observation.retry').length,1);a.equal(s.state,'running');
  return {attempts:seen.snapshot,verification:seen.verify,actions:0};
 });
 await check('R02 Persistent timeout: stop without a verification prompt',async({page,p,s,seen,drop})=>{
  drop(op=>op==='verify');
  await a.rejects(page.snapshot(),{code:'UNOBSERVABLE'});a.equal(seen.verify,2);a.equal(s.state,'running');a.equal(seen.snapshot,undefined);
  a.equal(p.events.history.filter(x=>x.type==='observation.retry').length,1);
  return {attempts:seen.verify,failedClosed:true,manualPrompt:false};
 });
 await check('R03 Manual control between replies: no second observation',async({page,s,seen,drop})=>{
  drop(op=>{if(op!=='snapshot')return false;setTimeout(()=>broker.manual(s),120);return true});
  await a.rejects(page.snapshot(),{code:'CONTROL_LOST'});a.equal(seen.snapshot,1);a.equal(s.state,'manual');return {attempts:seen.snapshot,owner:s.state};
 });
 await check('R04 Lost acknowledgement after live counter click: never replay',async({page,wc,s,task,seen,drop})=>{
  drop(op=>op==='act');
  await a.rejects(page.click('#inc'),{code:'OUTCOME_UNKNOWN'});a.equal(s.state,'waiting');a.equal(s.reason,'OUTCOME_UNKNOWN');
  a.equal(seen.act,1);a.equal(await wc.executeJavaScript("document.getElementById('counter').textContent"),'1');
  broker.manual(s);await broker.resume(s);await task.waitForControl();drop(()=>false);
  await a.rejects(page.click('#inc'),{code:'OUTCOME_UNKNOWN'});a.equal(seen.act,1);
  a.equal(await wc.executeJavaScript("document.getElementById('counter').textContent"),'1');return {dispatched:seen.act,counter:1,repeated:false};
 });
 await check('R05 Challenge appears during timeout: stop in original page',async({page,wc,p,s,seen,drop})=>{
  const target=p.id;
  drop((op,n)=>{if(op!=='snapshot'||n!==1)return false;setTimeout(()=>{wc.executeJavaScript("document.body.insertAdjacentHTML('afterbegin','<section data-oe-challenge>请本人确认</section>');true")},100);return true});
  await a.rejects(page.snapshot(),e=>['HUMAN_REQUIRED','CONTROL_LOST'].includes(e.code));a.equal(s.state,'waiting');a.equal(s.active,target);a.equal(seen.snapshot,1);a.equal(seen.act,undefined);
  a.equal(p.events.history.filter(x=>x.type==='control'&&x.state==='waiting').length,1);
  return {attempts:seen.snapshot,notices:1,dispatches:0,samePage:true};
 });
 await check('R06 Grid table response lost: re-verify before one more read, no second advance',async({page,p,seen,drop})=>{
  drop((op,n)=>op==='extract'&&n===1);
  const data=await page.evaluate('tables');a.equal(data[0].kind,'aria-grid');
  a.deepEqual(data[0].keys,['LX-1','LX-2','LX-3']);a.equal(seen.verify,2);a.equal(seen.extract,2);a.equal(seen.act,undefined);
  a.equal(p.events.history.filter(x=>x.type==='observation.retry').length,1);
  return {reads:seen.extract,checks:seen.verify,gestures:0,firstPageKeys:data[0].keys};
 },'/grid');
 await check('R07 Named fetch preflight lost: no network dispatch, single local extraction',async({page,p,seen,drop})=>{
  drop((op,n)=>op==='verify'&&n===1);const links=await page.fetch('links');
  a.ok(Array.isArray(links));a.equal(seen.extract,1);a.equal(seen.verify,2);a.equal(seen.act,undefined);
  a.equal(p.events.history.filter(x=>x.type==='observation.retry').length,1);
  return {reads:seen.extract,checks:seen.verify,gestures:0};
 });
 await check('R08 Handoff invalidates in-flight table result; no read after takeover',async({page,s,seen,drop})=>{
  drop(op=>{if(op!=='extract')return false;setTimeout(()=>broker.manual(s),120);return true});
  await a.rejects(page.evaluate('tables'),{code:'CONTROL_LOST'});a.equal(s.state,'manual');a.equal(seen.extract,1);a.equal(seen.act,undefined);
  return {reads:seen.extract,gestures:0,owner:s.state};
 },'/grid');
 await check('R09 Repeated loss of the same table response stops without user alert',async({page,s,p,seen,drop})=>{
  drop(op=>op==='extract');await a.rejects(page.evaluate('tables'),{code:'UNOBSERVABLE'});
  a.equal(seen.verify,2);a.equal(seen.extract,2);a.equal(seen.act,undefined);a.equal(s.state,'running');
  a.equal(p.events.history.filter(x=>x.type==='observation.retry').length,1);
  return {reads:seen.extract,checks:seen.verify,gestures:0,manualPrompt:false};
 },'/grid');
 await check('R10 A late acknowledgement to a submitted click must not trigger a repeat',async({page,wc,s,seen,drop})=>{
  drop(op=>op==='act'?'delay':false);
  const start=Date.now();await page.click('#inc');const elapsed=Date.now()-start;
  a.ok(elapsed>=3800);a.equal(seen.act,1);a.equal(s.state,'running');
  a.equal(await wc.executeJavaScript("document.getElementById('counter').textContent"),'1');
  return {dispatched:seen.act,counter:1,elapsed,manualPrompt:false};
 });
 await check('R11 An expired input envelope is refused inside its isolated renderer before dispatch',async({page,wc,s,seen,drop})=>{
  drop(op=>op==='act'?'stale':false);
  await a.rejects(page.click('#inc'),{code:'STALE_ACTION'});a.equal(s.state,'running');a.equal(seen.act,1);
  a.equal(await wc.executeJavaScript("document.getElementById('counter').textContent"),'0');
  return {received:seen.act,counter:0,manualPrompt:false};
 });
 await engine.close(person,broker.getPage(person));broker.shutdown();store.close();site.close();windows.forEach(w=>w.destroy());
 a.equal(engine.views.size,0);a.equal(engine.windows.size,0);a.equal(require('../tools/inputs.cjs').verify().manifest,proof.manifest);
 record.passed=record.tests.filter(x=>x.pass).length;record.total=record.tests.length;
 record.status=record.passed===record.total?'passed':'failed';record.completed=new Date().toISOString();save();app.exit(record.status==='passed'?0:1);
}
app.whenReady().then(run).catch(e=>{record.status='failed';record.failure=e.code||'UNHANDLED';save();console.error(e);app.exit(1)});
setTimeout(()=>{record.status='timeout';save();app.exit(1)},200000).unref();
