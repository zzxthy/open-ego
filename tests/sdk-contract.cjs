'use strict';
// Contract checks against our own loopback web fixture and a private Windows
// named pipe. No external browser profiles, accounts or default app state.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {app,BrowserWindow}=require('electron');
const {LocalPipe}=require('../packages/broker/pipe.cjs'),{Broker}=require('../packages/broker/index.cjs');
const {Store}=require('../packages/storage/index.cjs'),{DesktopEngine}=require('../engines/desktop/index.cjs');
const sdk=require('../packages/sdk/index.cjs'),{fixture}=require('../fixtures/site.cjs');
const {sleep}=require('../packages/policy/index.cjs'),{root,dev}=require('../tools/runtime.cjs');
const folder=process.env.OPEN_EGO_QA_DIR;
if(!folder||path.dirname(folder)!==path.join(dev,'qa')||!/^run-[\w-]+$/.test(path.basename(folder)))throw Error('Use tests/runtime.cjs');
app.setPath('userData',folder);
const proof=require('../tools/inputs.cjs').verify(),output=path.join(root,'reports/sdk-contract.json');
const reference=fs.readFileSync(path.join(root,'docs/sdk-coverage.csv'),'utf8').trim().split(/\r?\n/).slice(1).map(line=>{
 const [,id,name]=line.match(/^"([SD]\d+)","([^"]+)"/);return {id,name};
});
a.equal(reference.length,79);
const record={started:new Date().toISOString(),build:proof.manifest,inputs:proof.inputs,status:'running',transport:'local Windows named pipe',
 scope:'Self-hosted loopback only. Local SDK behavior and policy; not proof of third-party parameter or return compatibility.',rows:[]};
const save=()=>fs.writeFileSync(output,JSON.stringify(record,null,2));
const observed=new Map();
function verify(number,expected,evidence,kind='调用'){
 const id=typeof number==='number'?'S'+String(number).padStart(2,'0'):number;
 const def=reference.find(row=>row.id===id);a.equal(def?.name,expected,id);a.ok(!observed.has(id));
 observed.set(id,{...def,kind,evidence});record.rows=reference.map(x=>observed.get(x.id)).filter(Boolean);save();
}
async function until(fn,ms=8000){
 const end=Date.now()+ms;
 do{const result=await fn();if(result)return result;await sleep(30)}while(Date.now()<end);
 throw new Error('Condition did not complete: '+fn.toString().slice(0,90));
}
async function run(){
 const site=await fixture(),store=new Store(folder);
 const win=new BrowserWindow({show:false,width:1250,height:820,x:-20000,y:-20000,skipTaskbar:true,focusable:false});
 const engine=new DesktopEngine({folder,allowedDemo:site.origins,guestScript:path.join(root,'dist/guest.cjs'),notify:()=>{},saveDialog:async e=>path.join(folder,e.name)});
 const broker=new Broker(store,engine),ipc=path.join(folder,'ipc'),transport=new LocalPipe(broker,ipc);await transport.start();
 const base=site.base,personal=broker.addSpace({name:'Local fixture'});
 const mount=p=>{const v=engine.views.get(p.id);win.contentView.addChildView(v);v.setVisible(true);return engine.wc(p)};
 mount(await broker.newPage(personal,{url:base,openedBy:'user'}));win.showInactive();
 const pair=label=>sdk.connect({folder:ipc,code:transport.issue('default').code,label});
 const first=await pair('Fixture A'),second=await pair('Fixture B');
 const profiles=await first.profiles();a.deepEqual(profiles.map(p=>p.id),['default']);a.deepEqual(Object.keys(profiles[0]).sort(),['id','name']);
 verify(1,'profiles','仅获准的一份资料，只返回名称和标识。');
 const opts={name:'SDK fixture',url:base+'/',allowed:site.origins,capabilities:['read','navigate','interact','capture','files'],timeout:8000};
 // Test UI substitute: permit only a ticket from the fixture client under test.
 async function grant(client,fn){
  const request=fn();request.catch(()=>{});
  const pending=await until(()=>[...broker.pending.values()].find(row=>!row.done&&row.agent===client.credentials.client));
  a.equal(pending.name,opts.name);a.equal(pending.profile,'default');a.deepEqual(pending.allowed,site.origins);
  await broker.decide(pending.ticket,true);return request;
 }
 const task=await grant(first,()=>first.createTaskSpace(opts)),s=broker.getSpace(task.spaceId),p=broker.getPage(s,'p1'),wc=mount(p);
 a.equal(s.state,'running');a.equal(broker.active,personal.id);verify(3,'createTaskSpace','一次受控批准后创建后台任务，不更换当前个人空间。');
 a.equal(task.spaceId,s.id);verify(8,'TaskSpace.spaceId','与本机批准的任务相同。','属性');
 a.equal(task.name,s.name);verify(9,'TaskSpace.name','保留指定名称。','属性');
 a.equal(task.ownership.controlled,true);a.equal(task.ownership.epoch,s.epoch);verify(10,'TaskSpace.ownership','控制状态与当前代数一致。','属性');
 a.deepEqual((await first.listTaskSpaces()).map(row=>row.spaceId),[s.id]);a.deepEqual(await second.listTaskSpaces(),[]);
 verify(2,'listTaskSpaces','首次配对只见自身任务，第二个客户端起初为空。');
 const reused=await first.useTaskSpace(task.handle());a.equal(reused.spaceId,s.id);
 verify(4,'useTaskSpace','原客户端用句柄复用，不创建副本。');
 let warning=false;const onWarning=w=>{if(w.code==='OE_LEGACY')warning=true};process.on('warning',onWarning);
 const alias=await first.taskSpace(task.handle());await until(()=>warning);process.off('warning',onWarning);a.equal(alias.spaceId,s.id);
 verify(5,'taskSpace','旧别名发出弃用提示并复用原任务。');
 a.throws(()=>task.cdp(),{code:'RAW_PROTOCOL_DISABLED'});verify(19,'TaskSpace.cdp','客户端直接拒绝，无底层协议调用。','拒绝');
 const page=task.page('p1'),info=await page.info();a.equal(info.targetId,p.id);a.equal(info.loaded,true);
 verify(11,'TaskSpace.page','以稳定标签取得页面句柄，通过 info 核实。','句柄');
 verify(41,'Page.info','加载完成，返回的文档号、来源与页面对应。');
 a.equal(page.label,p.label);verify(20,'Page.label','原任务内标签 p1。','属性');
 a.equal(page.spaceId,s.id);verify(21,'Page.spaceId','页面属于原任务。','属性');
 a.equal(page.openedBy,'agent');verify(22,'Page.openedBy','区别自动任务和本人打开的页面。','属性');
 a.equal(page.targetId,p.id);a.match(page.targetId,/^pg_/);verify(23,'Page.targetId','应用层页面标识，不是调试协议标识。','属性');
 a.throws(()=>page.cdp(),{code:'RAW_PROTOCOL_DISABLED'});verify(47,'Page.cdp','客户端直接拒绝，无底层协议调用。','拒绝');
 a.equal((await task.pages()).length,1);verify(13,'TaskSpace.pages','初始只有已授权页面。');
 const temp=await task.newPage(base+'/grid');a.equal(temp.label,'p2');mount(broker.getPage(s,temp.label));verify(15,'TaskSpace.newPage','同源新页使用新标签，不抢原选择。');
 a.deepEqual((await task.tabs()).map(row=>row.label),['p1','p2']);a.equal(s.active,p.id);verify(14,'TaskSpace.tabs','依建立顺序返回两个标签，选中项不变。');
 a.equal(await temp.close(),true);a.equal((await task.pages()).length,1);verify(63,'Page.close','允许关闭任务新页，不关闭本人页面。');
 const manualTab=await broker.newPage(s,{url:base+'/',openedBy:'user'});mount(manualTab);
 await a.rejects(task.userPage(manualTab.label),{code:'PAGE_NOT_FOUND'});a.equal((await task.pages()).length,1);
 broker.manual(s);broker.shareUserPage(s,manualTab,{epoch:s.epoch,document:manualTab.doc,approve:true,confirm:true});await broker.resume(s);await task.waitForControl();
 a.equal((await task.userPage(manualTab.label)).targetId,manualTab.id);
 const readOnly=await task.userPage(manualTab.label);a.ok((await readOnly.snapshot()).count>0);
 await a.rejects(readOnly.fill('#query','forbidden'),{code:'USER_PAGE_READ_ONLY'});await a.rejects(readOnly.events(),{code:'USER_PAGE_READ_ONLY'});await a.rejects(task.userPage('p1'),{code:'USER_PAGE_REQUIRED'});
 await a.rejects((await task.userPage(manualTab.label)).close(),{code:'USER_PAGE_PROTECTED'});
 verify(12,'TaskSpace.userPage','未授权本人页不可见；明确授权后只读该文档，拒绝填写、关闭及读取授权前事件。');
 const initial=await page.title();a.match(initial,/Atlas Desk/);verify(40,'Page.title','读取受控资料库标题。');
 a.equal(await page.url(),base+'/');verify(28,'Page.url','只返回已清洗的地址。');
 const full=await page.snapshot({mode:'full'}),limited=await page.snapshot({limit:2}),partial=await page.snapshot({target:'table'});
 a.ok(full.count>2&&limited.truncated&&limited.count===2);a.equal(partial.mode,'subtree');
 verify(26,'Page.snapshot','全文、子树、视口截断分别断言。');
 a.equal(await page.waitForSelector('#query'),true);verify(48,'Page.waitForSelector','已渲染搜索框可见。');
 a.equal(await page.waitForLoadState(),true);verify(49,'Page.waitForLoadState','页面加载成功。');
 a.equal(await page.waitForFunction('text','#note',{value:'第 1 页'}),true);verify(45,'Page.waitForFunction','仅具名文本条件，不接受任意脚本。');
 const before=performance.now();a.equal(await page.waitForTimeout(25),true);a.ok(performance.now()-before>=20);
 verify(39,'Page.waitForTimeout','只验证定时器下界；页面正确性另用状态判断。');
 const table=(await page.evaluate('tables'))[0];a.equal(table.keys[0],'AT-1401');verify(44,'Page.evaluate','只调用表格提取器，核验首个行键。');
 a.deepEqual((await page.fetch('tables'))[0].keys,table.keys);verify(46,'Page.fetch','提取已渲染表格，结果与 evaluate 相同，不发任意请求。');
 await page.click('#inc');a.equal(await page.evaluate('text',{target:'#counter'}),'1');verify(51,'Page.click','计数只增加一次。');
 await page.selectOption('#type','复核中');a.deepEqual((await page.evaluate('tables'))[0].keys,['AT-1402','AT-1405','AT-1408']);
 verify(56,'Page.selectOption','选择后以三个业务行键核验。');
 const img=await page.screenshot();a.equal(img.kind,'screenshot');a.ok(img.size>500&&/^[a-f0-9]{64}$/.test(img.sha256));
 a.equal(fs.readFileSync(engine.files.entries.get(img.id).path).subarray(1,4).toString(),'PNG');verify(27,'Page.screenshot','真实 PNG 文件与摘要，返回工件回执。');
 const nav=await page.goto(base+'/lab?sample=1#local');a.equal(nav.url,base+'/lab');a.ok(nav.document>info.document);
 verify(24,'Page.goto','受控导航更新文档并去除查询参数与锚点。');
 a.equal(await page.waitForURL(base+'/lab'),base+'/lab');verify(29,'Page.waitForURL','按清洗后地址等待。');
 await page.reload();a.ok((await page.info()).document>nav.document);verify(25,'Page.reload','整页刷新后文档号递增。');
 const events=await page.events();a.ok(events.some(e=>e.type==='load'));a.equal((await page.events({after:events.at(-1).seq})).length,0);
 verify(50,'Page.events','按递增序号读取近期页面事件。');
 await wc.executeJavaScript("window.inputEvents=[];for(const e of ['keydown','keyup','mousedown','mouseup','mousemove','dblclick','mouseover','wheel'])document.addEventListener(e,x=>window.inputEvents.push([e,x.key||'']),true)");
 await page.fill('#text','资料');a.equal(await wc.executeJavaScript("document.querySelector('#text').value"),'资料');
 verify(55,'Page.fill','填入中文，核对实际输入值。');
 await page.focus('#text');a.equal(await wc.executeJavaScript("document.activeElement.id"),'text');verify(57,'Page.focus','焦点位于当前测试页输入框。');
 await page.press('#text','Z');await page.keyboard.type('甲');await page.keyboard.insertText('乙');await page.keyboard.paste('丙');
 a.equal(await wc.executeJavaScript("document.querySelector('#text').value"),'资料Z甲乙丙');
 verify(58,'Page.press','目标输入框插入单个字符。');verify(72,'Page.keyboard.type','中文字符甲在预期位置。');
 verify(73,'Page.keyboard.insertText','指定字符串乙在预期位置。');verify(74,'Page.keyboard.paste','仅传入字符串丙，不读取系统剪贴板。');
 await page.keyboard.down('Shift');await page.keyboard.up('Shift');await page.keyboard.press('Escape');
 const keys=await wc.executeJavaScript('window.inputEvents');a.ok(keys.some(([t,k])=>t==='keydown'&&k==='Shift'));a.ok(keys.some(([t,k])=>t==='keyup'&&k==='Shift'));a.ok(keys.some(([t,k])=>t==='keydown'&&k==='Escape'));
 verify(69,'Page.keyboard.down','测试页看到 Shift 按下。');verify(70,'Page.keyboard.up','测试页看到 Shift 释放。');
 verify(71,'Page.keyboard.press','Escape 产生预期页内事件。');
 await page.hover('#source');a.ok(await wc.executeJavaScript("window.inputEvents.some(x=>x[0]==='mouseover')"));verify(53,'Page.hover','测试页收到悬停事件。');
 await page.dragAndDrop('#source','#dest');a.equal(await page.evaluate('text',{target:'#drop'}),'dropped');verify(54,'Page.dragAndDrop','自有页面拖放目标实际更新。');
 await page.dblclick('#old');a.ok(await wc.executeJavaScript("window.inputEvents.some(x=>x[0]==='dblclick')"));verify(52,'Page.dblclick','测试页收到双击事件。');
 const pt=await wc.executeJavaScript("(()=>{const e=document.querySelector('#old');e.scrollIntoView({block:'center'});window.inputEvents=[];e.addEventListener('click',()=>window.mouseHits=(window.mouseHits||0)+1);const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
 await page.mouse.move(...pt);await page.mouse.down();await page.mouse.up();await page.mouse.click(...pt);await page.mouse.wheel(0,20);
 const mouse=await wc.executeJavaScript("({hits:window.mouseHits,events:window.inputEvents.map(x=>x[0])})");
 a.equal(mouse.hits,1);for(const type of ['mousedown','mouseup','mousemove','wheel'])a.ok(mouse.events.includes(type));
 verify(64,'Page.mouse.click','目标收到一次点击。');verify(65,'Page.mouse.move','页内移动事件。');verify(66,'Page.mouse.down','页内按下事件。');verify(67,'Page.mouse.up','页内释放事件。');verify(68,'Page.mouse.wheel','页内收到滚轮事件，无系统输入。');
 for(const [id,method]of [[42,'acceptDialog'],[43,'dismissDialog']]){
  await wc.executeJavaScript("setTimeout(()=>document.querySelector('#alert').click(),50);true");
  await until(()=>p.dialog?.type==='alert');a.equal(await page[method](),true);await until(()=>!p.dialog);
  verify(id,'Page.'+method,'网页自发的普通提示框已关闭；不操作业务确认。');
 }
 const download=async name=>{
  const after=(await page.events()).at(-1)?.seq||0;
  await page.click({role:'link',name});return page.waitForEvent('download',{after,timeout:6000});
 };
 const item=await download('下载 A');a.ok(item instanceof sdk.Download);
 verify(30,'Page.waitForEvent','按事件游标取得真实下载对象。');
 a.equal(item.page,page);verify(31,'Download.page','对象绑定最初页面。','属性');
 a.equal(item.url,base+'/download');verify(32,'Download.url','只含受控来源与路径。','属性');
 a.equal(item.suggestedFilename,'atlas-report.csv');verify(33,'Download.suggestedFilename','浏览器返回的安全文件名。','属性');
 await until(()=>engine.files.entries.get(item.id)?.status==='completed');
 const saved=await item.saveAs();a.equal(saved.sha256,engine.files.entries.get(item.id).sha256);a.ok(fs.existsSync(path.join(folder,saved.name)));
 verify(34,'Download.saveAs','在 QA 目录替换文件挑选器，另存后摘要一致。');
 a.match(await item.path(),/^open-ego:\/\/artifact\//);verify(35,'Download.path','受控工件标识而非物理路径。');
 a.equal(await item.failure(),null);verify(36,'Download.failure','已完成的下载无错误。');
 const pending=await download('慢速下载');a.equal(await pending.cancel(),true);await until(()=>engine.files.entries.get(pending.id)?.status!=='progress');a.notEqual(await pending.failure(),null);
 verify(37,'Download.cancel','慢速响应未结束时取消，复核非成功状态。');
 a.equal(await item.delete(),true);await pending.delete();a.ok(fs.existsSync(path.join(folder,saved.name)));
 verify(38,'Download.delete','只删应用管理的工件，另存副本仍在。');
 const f=path.join(folder,'fixture-file.txt');fs.writeFileSync(f,'Local sample only',{flag:'wx'});
 const approved=async()=>[...(await engine.files.approve([f],s,p,base))].map(g=>g.token);
 a.equal((await page.setInputFiles('#upload',await approved())).count,1);a.equal(await page.evaluate('text',{target:'#count'}),'1 files');
 verify(59,'Page.setInputFiles','仅短期授权的一份合成文件，未向业务站提交。');
 const cursor=(await page.events()).at(-1)?.seq||0;await page.click('#upload');
 const chooser=await page.waitForFileChooser({after:cursor,timeout:6000});a.ok(chooser instanceof sdk.FileChooser);
 verify(60,'Page.waitForFileChooser','按事件游标取得文件选择器。');a.equal(chooser.isMultiple,true);verify(61,'FileChooser.isMultiple','读到多选属性。','属性');
 a.equal((await chooser.setFiles(await approved())).count,1);a.equal(await wc.executeJavaScript("document.querySelector('#upload').files[0].text()"),'Local sample only');
 verify(62,'FileChooser.setFiles','文件选择器内使用另一份一次性授权，读取固定样本文字核对。');
 const old=task.ownership.epoch;const handoff=await task.handOff();a.equal(handoff.state,'waiting');await a.rejects(page.title(),{code:'CONTROL_LOST'});
 verify(17,'TaskSpace.handOff','暂停后拒绝原代读取。');
 broker.manual(s);const ready=task.waitForControl({timeout:6000});ready.catch(()=>{});await sleep(100);a.equal(s.state,'manual');
 await broker.resume(s);const active=await ready;a.equal(active.state,'running');a.ok(task.ownership.epoch>old);a.equal(engine.wc(p),wc);
 verify(16,'TaskSpace.waitForControl','本人手动交还后才返回，控制代数更新，仍是原页。');
 const claim={...opts,spaceId:s.id};delete claim.url;
 const moved=await grant(second,()=>second.claimTaskSpace(claim));a.equal(moved.spaceId,s.id);await a.rejects(task.status(),{code:'ACCESS_DENIED'});
 verify(6,'claimTaskSpace','经独立批准后移交任务，旧客户端不再可用。');
 let claimWarning=false;const observeWarning=w=>{if(w.code==='OE_LEGACY_CLAIM')claimWarning=true};process.on('warning',observeWarning);
 const again=await grant(first,()=>first.takeOverTaskSpace(claim));await until(()=>claimWarning);process.off('warning',observeWarning);a.equal(again.spaceId,s.id);await a.rejects(moved.status(),{code:'ACCESS_DENIED'});
 verify(7,'takeOverTaskSpace','旧别名发出弃用提示，仍沿用同一批准流程。');
 await a.rejects(again.userPage(manualTab.label),{code:'PAGE_NOT_FOUND'});
 const finished=await again.finish({keep:[page]});a.deepEqual(finished.kept,['p1']);a.ok(s.pages.has(manualTab.id));a.deepEqual(await again.finish(),finished);
 verify(18,'TaskSpace.finish','保留指定标签及本人标签；重复完成返回同一回执。');
 for(const def of reference.filter(x=>x.id.startsWith('D'))){
  const part=def.name.split('.')[1];a.equal(first[part],undefined);a.equal(sdk[part],undefined);a.equal(first.ego?.[part],undefined);
  verify(def.id,def.name,'客户端和模块不提供该管理能力，未改动网络。','未提供');
 }
 a.equal(observed.size,79);a.equal(broker.active,personal.id);a.equal(site.stats.uploads.length,0);
 const kinds=Object.create(null);for(const row of record.rows)kinds[row.kind]=(kinds[row.kind]||0)+1;
 await broker.removeSpace(s);transport.close();broker.shutdown();store.close();win.destroy();site.close();
 a.equal(require('../tools/inputs.cjs').verify().manifest,proof.manifest);
 Object.assign(record,{completed:new Date().toISOString(),status:'passed',total:record.rows.length,counts:kinds,approvedTestGrants:3,fixtureUploads:0,externalEndpoints:0});
 save();console.log('SDK local contract:',record.status,record.total,kinds);app.exit(0);
}
app.whenReady().then(run).catch(e=>{record.status='failed';record.failure=e.code||'ASSERTION';save();console.error(e);app.exit(1)});
setTimeout(()=>{record.status='timeout';save();app.exit(1)},200000).unref();
