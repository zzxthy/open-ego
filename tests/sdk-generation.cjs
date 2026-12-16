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
const proof=require('../tools/inputs.cjs').verify(),target=path.join(root,'reports/sdk-current.json');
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
 async function check(name,run){
  const row={name};record.tests.push(row);let s;
  try{
   s=broker.addSpace({personal:false,name:'Probe '+record.tests.length,owner:'checks',allowed:site.origins,capabilities:['read','interact','navigate','capture']});
   const p=await broker.newPage(s,{url:base+'/lab'}),wc=mount(p,1),task=await client.useTaskSpace({spaceId:s.id,token:s.token}),page=task.page();
   row.evidence=await run({p,wc,s,task,page});
   a.equal(broker.active,person.id);a.equal(await own.executeJavaScript("document.querySelector('#query').value"),'独立输入区');row.pass=true;
  }catch(e){row.pass=false;row.code=e.code||'ASSERTION';console.error('FAIL',name,e.stack)}
  finally{if(s)await broker.removeSpace(s);save();console.log(row.name,row.pass,JSON.stringify(row.evidence||{}))}
 }

 await check('G01 Multiple matches in waits, strict actions, visible nth and label',async({wc,page})=>{
  await page.waitForSelector({role:'button',name:'同名'},{minimum:2,timeout:1500});
  await page.waitForSelector({role:'button',name:'同名',nth:1},{state:'visible',timeout:1000});
  await a.rejects(page.waitForSelector({role:'button',name:'同名'},{minimum:3,timeout:150}),{code:'TIMEOUT'});
  await a.rejects(page.click({role:'button',name:'同名'}),{code:'AMBIGUOUS'});
  await wc.executeJavaScript("window.last=-1;[...document.querySelectorAll('button')].filter(e=>e.textContent==='同名').forEach((el,i)=>el.onclick=()=>window.last=i);true");
  await page.click({role:'button',name:'同名',nth:1});a.equal(await wc.executeJavaScript('window.last'),1);
  await page.goto(base+'/');await page.fill({label:'搜索资料'},'窗口测试');a.equal(await wc.executeJavaScript("document.getElementById('query').value"),'窗口测试');
  await page.waitForSelector({label:'搜索资料'},{state:'visible'});await page.waitForSelector('#absent',{state:'hidden'});
  await a.rejects(page.waitForSelector('#query',{state:'unknown'}),{code:'UNSUPPORTED_CONDITION'});
  return {visible:2,strictClick:true,index:1,label:true};
 });
 await check('G02 DOM event, load, request counts and bounded idle window',async({p,wc,page})=>{
  a.equal(await page.waitForLoadState('domcontentloaded',{timeout:1800}),true);
  a.equal(await page.waitForLoadState({state:'load',timeout:1800}),true);
  await a.rejects(page.waitForLoadState({state:'bad'}),{code:'UNSUPPORTED_LOAD_STATE'});
  const tracker=engine.readiness.get(wc.session);
  await wc.executeJavaScript("window.abortQuery=new AbortController();fetch('/slow?code=never-log-this',{signal:abortQuery.signal}).catch(()=>{});true");
  await until(()=>tracker.state(p,'networkidle').pending>=1);
  await a.rejects(page.waitForLoadState({state:'networkidle',timeout:140}),{code:'TIMEOUT'});
  const diag=(await page.events()).filter(row=>row.type==='network.timeout').at(-1);
  a.ok(diag.pending>=1);a.ok(!JSON.stringify(diag).includes('never-log-this'));
  const t=performance.now();await wc.executeJavaScript('window.abortQuery.abort();true');
  await page.waitForLoadState('networkidle',{timeout:5500});const quiet=performance.now()-t;
  a.ok(quiet>=470);a.equal(tracker.state(p,'networkidle').pending,0);
  return {pending:diag.pending,resources:diag.kinds,quietMs:Math.round(quiet),requestURLs:false};
 });
 await check('G03 Navigation timeout preserves still-committed page without automatic fallback',async({p,wc,s,page})=>{
  await page.goto(base+'/');await page.fill('#query','保持这份草稿');const doc=p.doc,tag=p.id;
  await a.rejects(page.goto(base+'/slow',{timeout:350}),{code:'LOAD_TIMEOUT'});
  const x=await page.info();a.equal(x.document,doc);a.equal(x.targetId,tag);a.equal(x.loaded,true);
  a.equal(await wc.executeJavaScript("document.getElementById('query').value"),'保持这份草稿');await page.click('#inc');
  a.equal(await wc.executeJavaScript("document.getElementById('counter').textContent"),'1');a.equal(s.state,'running');
  return {oldDocumentIntact:true,oldDraftIntact:true,interactionsAfterTimeout:1,challengePrompts:0};
 });
 await check('G04 Targeted addressing, five-page notice, fresh end-of-turn status and current-page snapshot',async({s,task,page,wc})=>{
  const selected=s.active;
  for(let i=0;i<4;i++){
   const opened=await task.newPage(base+'/');
   a.equal(opened.advice,i===3?'REUSE_OPEN_PAGES':undefined);
  }
  const target=await client.page(task.handle(),'p5');a.equal(target.label,'p5');
  const notices=(await target.events()).filter(e=>e.type==='page.advice');a.equal(notices.length,1);a.equal(notices[0].count,5);
  const lines=[];await task.round(async()=>target.fill('#query','第五页'),x=>lines.push(x.label));
  a.equal(s.active,selected);a.equal((await target.snapshot()).page,'p5');a.equal((await page.snapshot()).page,'p1');
  await wc.executeJavaScript("const extra=document.createElement('p');extra.style.marginTop='300vh';extra.textContent='页底';document.body.append(extra);true");
  const snap=await page.snapshot();a.equal(snap.moreBelow,true);a.ok(snap.frames[0].beyondViewport>0);
  await task.round(t=>t.handOff(),x=>lines.push(x.label));a.equal(s.state,'waiting');await broker.resume(s);await task.waitForControl();
  await task.round(t=>t.finish(),x=>lines.push(x.label));a.deepEqual(lines,['运行中','需要你','已完成']);
  return {lineCount:lines.length,notices:1,addressed:'p5',noFocusChange:true,moreBelow:true};
 });
 await engine.close(person,broker.getPage(person));broker.shutdown();store.close();site.close();windows.forEach(w=>w.destroy());
 a.equal(engine.views.size,0);a.equal(engine.windows.size,0);a.equal(require('../tools/inputs.cjs').verify().manifest,proof.manifest);
 record.passed=record.tests.filter(x=>x.pass).length;record.total=record.tests.length;
 record.status=record.passed===record.total?'passed':'failed';record.completed=new Date().toISOString();save();app.exit(record.status==='passed'?0:1);
}
app.whenReady().then(run).catch(e=>{record.status='failed';record.failure=e.code||'UNHANDLED';save();console.error(e);app.exit(1)});
setTimeout(()=>{record.status='timeout';save();app.exit(1)},200000).unref();
