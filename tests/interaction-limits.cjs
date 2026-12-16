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
const proof=require('../tools/inputs.cjs').verify(),target=path.join(root,'reports/interaction-checks.json');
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
 await check('Dialog / synthetic click then ordinary prompt',async({wc,p,s,task,page})=>{
  const replies=[];
  for(const answer of ['acceptDialog','dismissDialog']){
  let clickDone=false;const click=page.click('#alert');click.then(()=>clickDone=true,()=>clickDone=true);
  await until(()=>p.dialog?.type==='alert');
  let completed=false;const accept=page[answer]();accept.then(()=>completed=true,()=>completed=true);
  await Promise.race([Promise.allSettled([click,accept]),sleep(2500)]);
  const probe={clickDone,completed,stillOpen:!!p.dialog};
  if(p.dialog)await engine.dialog(s,p,true,true);
  const result=await Promise.allSettled([click,accept]);probe.result=result.map(x=>x.status==='fulfilled'?'OK':x.reason.code||'ERROR');
  a.deepEqual(probe,{clickDone:true,completed:true,stillOpen:false,result:['OK','OK']});replies.push({answer,...probe});
  }
  return {replies};
 });
 await check('Input / three zoom levels, rich text, pointer and takeover',async({wc,p,s,task,page})=>{
  const rows=[];
  for(const zoom of [0.8,1,1.5]){
   wc.setZoomFactor(zoom);await sleep(100);
   await wc.executeJavaScript("window.resetCounts={press:0,release:0,down:0,up:0,hit:0};if(!window.bound){window.bound=1;for(const [event,k]of Object.entries({keydown:'press',keyup:'release',mousedown:'down',mouseup:'up'}))document.addEventListener(event,()=>window.resetCounts[k]++,true);document.querySelector('#old').addEventListener('click',()=>window.resetCounts.hit++)}");
   await page.fill('#rich','本地编辑');await page.focus('#rich');await page.keyboard.press('Control+b');await page.keyboard.insertText('完成');
   a.equal(await page.evaluate('text',{target:'#rich'}),'本地编辑完成');
   await wc.executeJavaScript("(()=>{document.querySelector('#dragCanvas')?.remove();const target=document.createElement('canvas');target.id='dragCanvas';target.width=120;target.height=65;document.querySelector('#dest').after(target);target.ondragover=e=>e.preventDefault();target.ondrop=e=>{e.preventDefault();const c=target.getContext('2d');c.fillStyle='#005555';c.fillRect(0,0,16,16)}})()");
   await page.dragAndDrop('#source','#dragCanvas');a.equal(await wc.executeJavaScript("document.querySelector('#dragCanvas').getContext('2d').getImageData(0,0,1,1).data[3]"),255);
   const pt=await wc.executeJavaScript("(()=>{const e=document.querySelector('#old');e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
   await page.mouse.click(...pt);await page.mouse.move(...pt);await page.mouse.down();await page.keyboard.down('Shift');
   a.equal(privateState(p).keys.size,1);a.ok(privateState(p).held);
   const before=await wc.executeJavaScript('({...window.resetCounts})');a.equal(before.hit,1);
   broker.manual(s);a.equal(privateState(p).keys.size,0);a.equal(privateState(p).held,null);
   await until(()=>wc.executeJavaScript('window.resetCounts.release===2&&window.resetCounts.up===2'));
   const after=await wc.executeJavaScript('({...window.resetCounts})');
   a.equal(after.hit,before.hit);a.equal(after.press,after.release);a.equal(after.down,after.up);
   a.equal(before.up+1,after.up);a.equal(before.release+1,after.release);
   await a.rejects(page.click('#old'),{code:'CONTROL_LOST'});await broker.resume(s);await task.waitForControl();
   await sleep(90);a.deepEqual(await wc.executeJavaScript('({...window.resetCounts})'),after);
   rows.push({zoom,canvasDropPixel:true,before,after,heldAfter:!!privateState(p).held,keysAfter:privateState(p).keys.size});
  }
  return rows;
 });
 await check('Privacy / fake markers, URL, text, audit, screenshot refusal',async({wc,p,s,task,page})=>{
  await page.goto(base+'/?extra=QA_ONLY_QUERY#QA_ONLY_FRAGMENT');
  await wc.executeJavaScript("document.body.insertAdjacentHTML('afterbegin','<p id=\"qaNote\">token=QA_ONLY_TEXT sample@example.test 1234567890123456</p>')");
  const data=JSON.stringify([await page.info(),await page.url(),await page.snapshot(),await page.events(),await page.evaluate('text',{target:'#qaNote'})]);
  a.doesNotMatch(data,/QA_ONLY_|sample@example\.test|1234567890123456/);
  await wc.executeJavaScript("document.body.insertAdjacentHTML('beforeend','<a id=\"longLink\" href=\"/items/abcdefghijklmnopqrstuvwxyz123456?extra=QA_ONLY_LINK\">本地条目</a>')");
  const links=await page.evaluate('links');a.equal(links.find(x=>x.name==='本地条目').url,base+'/items/[redacted]');
  a.doesNotMatch(JSON.stringify(links),/QA_ONLY_|abcdefghijklmnopqrstuvwxyz123456/);
  const baseCount=engine.files.entries.size;
  await wc.executeJavaScript("document.body.insertAdjacentHTML('afterbegin','<p data-private>QA_ONLY_AREA</p>')");
  await until(()=>s.state==='waiting');a.equal(s.reason,'PROTECTED_CONTENT');
  await a.rejects(page.screenshot(),{code:'CONTROL_LOST'});
  await a.rejects(page.pdf(),{code:'CONTROL_LOST'});a.equal(engine.files.entries.size,baseCount);
  broker.manual(s);await a.rejects(broker.resume(s),{code:'HUMAN_REQUIRED'});
  await wc.executeJavaScript("document.querySelector('[data-private]').remove()");await broker.resume(s);await task.waitForControl();
  const audit=store.db.prepare('SELECT * FROM audit').all();a.doesNotMatch(JSON.stringify(audit),/QA_ONLY_|sample@example\.test|1234567890123456/);
  return {queryAndFragmentOmitted:true,textMasks:true,privateCaptureDenied:true,protectedArtifacts:0,refusedEarlyResume:true,auditRows:audit.length};
 });
 await check('Controls / ordinary errors and visible verification independently',async({wc,p,s,task,page})=>{
  await page.goto(base+'/ordinary-error');a.equal(s.state,'running');
  await wc.executeJavaScript("document.body.insertAdjacentHTML('beforeend','<section hidden id=\"check-zone\"><h2>登录验证</h2><label>验证码<input autocomplete=\"one-time-code\"></label></section>')");
  await sleep(200);a.equal(s.state,'running');
  await wc.executeJavaScript("document.getElementById('check-zone').hidden=false");await until(()=>s.state==='waiting');
  const epoch=s.epoch;a.equal(s.reason,'HUMAN_REQUIRED');
  for(let i=0;i<4;i++){await wc.executeJavaScript("document.getElementById('check-zone').append(document.createElement('i'))");await sleep(120)}
  a.equal(s.epoch,epoch);a.equal(s.state,'waiting');
  broker.manual(s);await a.rejects(task.waitForControl({timeout:150}),{code:'TIMEOUT'});
  await wc.executeJavaScript("document.getElementById('check-zone').remove()");await broker.resume(s);await task.waitForControl();a.equal(wc,engine.wc(p));
  return {ordinaryErrorPrompt:false,hiddenFormPrompt:false,verifiedPrompts:1,mutations:4,resumeRequired:true,originalPage:true};
 });
 await check('Frames / dynamic challenge confined to its original tab',async({wc,p,s,task,page})=>{
  const shot=await page.snapshot({frame:1,mode:'full'});
  a.equal(shot.frames.length,1);a.equal(shot.frames[0].index,1);a.equal(shot.frames[0].origin,site.other);a.ok(shot.frames[0].items.some(x=>x.name==='框架操作'));
  await a.rejects(page.snapshot({frame:80}),{code:'UNOBSERVABLE'});
  const before=await page.info();const frame=wc.mainFrame.framesInSubtree.find(f=>f.url===site.other+'/frame');a.ok(frame);
  await frame.executeJavaScript("document.body.insertAdjacentHTML('afterbegin','<section data-oe-challenge>仅本地人工确认</section>')");
  await until(()=>s.state==='waiting');const epoch=s.epoch;a.equal(s.active,p.id);
  await a.rejects(page.evaluate('text',{target:'#result'}),{code:'CONTROL_LOST'});
  broker.manual(s);await a.rejects(broker.resume(s),{code:'HUMAN_REQUIRED'});
  await frame.executeJavaScript("document.querySelector('[data-oe-challenge]').remove()");await broker.resume(s);await task.waitForControl();
  const after=await page.info();a.equal(after.targetId,before.targetId);a.equal(after.document,before.document);a.ok(s.epoch>epoch);
  return {childFrame:true,selectedFrames:shot.frames.length,invalidFrameRefused:true,topDocumentUnchanged:true,explicitReturn:true};
 });
 await check('Scrolling / nested target, preventDefault and containment',async({wc,page})=>{
  wc.setZoomFactor(1);await page.goto(base+'/');
  await wc.executeJavaScript("document.body.insertAdjacentHTML('afterbegin','<div id=\"wheelBox\" style=\"position:fixed;z-index:200;top:110px;left:80px;width:200px;height:120px;overflow-y:auto;overscroll-behavior:contain;background:#fff\"><div style=\"height:1000px\">Synthetic panel</div></div>');document.body.style.height='2500px';scrollTo(0,0)");
  await wc.executeJavaScript("document.getElementById('wheelBox').addEventListener('click',e=>window.lastPoint=[e.clientX,e.clientY]);true");
  await page.mouse.click(150,160);a.deepEqual(await wc.executeJavaScript('window.lastPoint'),[150,160]);
  await page.mouse.move(150,160);const first=await page.mouse.wheel(0,71);
  a.equal(first.container.y,71);a.equal(first.y,0);a.equal(first.prevented,false);
  await wc.executeJavaScript("document.getElementById('wheelBox').addEventListener('wheel',e=>e.preventDefault(),{once:true,passive:false});true");
  const blocked=await page.mouse.wheel(0,33);a.equal(blocked.prevented,true);a.equal(await wc.executeJavaScript("document.getElementById('wheelBox').scrollTop"),71);
  await wc.executeJavaScript("document.getElementById('wheelBox').scrollTop=9999");
  const last=await page.mouse.wheel(0,50);a.equal(last.contained,true);a.equal(last.y,0);
  return {clicked:[150,160],scrolledContainer:first.container.y,prevented:blocked.prevented,contained:last.contained,windowMoved:false};
 });
 await check('Verification / CSS visibility and continuous mutations',async({wc,page,s,task})=>{
  await page.goto(base+'/article');
  await wc.executeJavaScript("document.body.insertAdjacentHTML('beforeend','<div id=\"opaque\" style=\"opacity:0\"><input autocomplete=\"one-time-code\"></div>');true");
  await sleep(300);a.equal(s.state,'running');await page.snapshot();
  await wc.executeJavaScript("window.pulse=setInterval(()=>{const el=document.querySelector('#opaque');el.className=el.className?'':'changed'},25);document.querySelector('#opaque').style.opacity='1';true");
  await until(()=>s.state==='waiting',3500);const epoch=s.epoch;
  await sleep(300);a.equal(s.epoch,epoch);a.equal(s.reason,'HUMAN_REQUIRED');
  broker.manual(s);await wc.executeJavaScript("clearInterval(window.pulse);document.querySelector('#opaque').remove();true");
  await broker.resume(s);await task.waitForControl();return {invisiblePrompt:false,visiblePrompt:true,oneInterruption:true};
 });
 await check('Observation / authored roles, labels and semantic states',async({wc,page})=>{
  await page.goto(base+'/');await wc.executeJavaScript(`document.body.insertAdjacentHTML('afterbegin','<div id="semantics"><span id="ownerLine">本机复核</span><h3>已选资料</h3><div role="checkbox" aria-checked="mixed" aria-labelledby="ownerLine">选择</div><div role="tab" aria-selected="true">最近</div><div role="button" aria-pressed="false" aria-expanded="true">更多</div><div aria-disabled="true"><button>暂不可用</button></div><input required readonly aria-label="申请人"></div>');true`);
  const view=await page.snapshot({target:'#semantics'}),items=view.frames[0].items,find=name=>items.find(x=>x.name===name);
  a.equal(view.mode,'subtree');a.equal(view.truncated,false);a.equal(find('本机复核').indeterminate,true);a.equal(find('本机复核').role,'checkbox');
  a.equal(find('最近').selected,true);a.equal(find('更多').pressed,false);a.equal(find('更多').expanded,true);a.equal(find('已选资料').level,3);
  a.equal(find('暂不可用').disabled,true);a.equal(find('申请人').required,true);a.equal(find('申请人').readOnly,true);
  const cut=await page.snapshot({target:'#semantics',limit:2});a.equal(cut.truncated,true);a.equal(cut.frames[0].reason,'node-budget');
  return {indeterminate:true,selected:true,pressed:false,expanded:true,level:3,disabledByGroup:true,required:true,readOnly:true,cutReason:cut.frames[0].reason};
 });
 await engine.close(person,broker.getPage(person));broker.shutdown();store.close();site.close();windows.forEach(w=>w.destroy());
 a.equal(engine.views.size,0);a.equal(engine.windows.size,0);a.equal(require('../tools/inputs.cjs').verify().manifest,proof.manifest);
 record.passed=record.tests.filter(x=>x.pass).length;record.total=record.tests.length;
 record.status=record.passed===record.total?'passed':'failed';record.completed=new Date().toISOString();save();app.exit(record.status==='passed'?0:1);
}
app.whenReady().then(run).catch(e=>{record.status='failed';record.failure=e.code||'UNHANDLED';save();console.error(e);app.exit(1)});
setTimeout(()=>{record.status='timeout';save();app.exit(1)},200000).unref();
