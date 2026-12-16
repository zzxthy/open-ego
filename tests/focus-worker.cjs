'use strict';
// Higher-level 100-loop coexistence test, separate from the stable timing workload.
const {app,BrowserWindow,clipboard}=require('electron'),fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {Store}=require('../packages/storage/index.cjs'),{Broker}=require('../packages/broker/index.cjs'),{DesktopEngine}=require('../engines/desktop/index.cjs');
const {Client}=require('../packages/sdk/index.cjs'),{fixture}=require('../fixtures/site.cjs'),{sleep}=require('../packages/policy/index.cjs');
const dir=process.env.OPEN_EGO_QA_DIR;if(!dir||!path.basename(dir).startsWith('run-'))throw Error('Use the isolated harness');
app.setPath('userData',dir);
const proof=require('../tools/inputs.cjs').verify();
const report={build:proof.manifest,started:new Date().toISOString(),status:'running',rounds:0,applicationFocusChanges:0,personalInputBlurs:0,clipboardCalls:0,popupCount:0,navigations:0,minimizeRestore:0,scope:'No system-wide keystrokes, clipboard contents, foreground title or desktop capture'};
const observationStats=require('../engines/desktop/observer.cjs').observationStats;
const stages=['initial','initial'];
const save=()=>fs.writeFileSync(path.join(__dirname,'../reports/focus.json'),JSON.stringify({...report,stages,observations:observationStats()},null,2));
app.whenReady().then(async()=>{
 const site=await fixture(),store=new Store(dir),win=new BrowserWindow({show:false,skipTaskbar:true,focusable:false,x:-20000,y:-20000,width:1120,height:730});
 const engine=new DesktopEngine({folder:dir,guestScript:path.join(__dirname,'../dist/guest.cjs'),allowedDemo:site.origins,notify:()=>{}});
 const broker=new Broker(store,engine),client=new Client(req=>broker.call('focus-fixture',req));
 const personal=broker.addSpace({name:'User'}),main=await broker.newPage(personal,{url:site.base,openedBy:'user'}),wc=engine.wc(main);
 const mount=(p,hidden)=>{const v=engine.views.get(p.id);win.contentView.addChildView(v);v.setBounds({x:hidden?1300:0,y:0,width:1050,height:680});v.setVisible(true)};
 mount(main,false);win.showInactive();await sleep(180);
 const team=[];
 for(let k=0;k<2;k++){
  const s=broker.addSpace({personal:false,name:'Task '+k,owner:'focus-fixture',allowed:site.origins,capabilities:['read','navigate','interact']});
  const p=await broker.newPage(s,{url:site.base+'/lab'}),t=await client.useTaskSpace({spaceId:s.id,token:s.token});mount(p,true);team.push({s,p,page:t.page(),k});
 }
 app.on('web-contents-created',(_event,c)=>c.on('focus',()=>report.applicationFocusChanges++));
 for(const item of team)engine.wc(item.p).on('focus',()=>report.applicationFocusChanges++);
 for(const name of ['write','writeText','writeHTML','writeImage','clear'])try{clipboard[name]=()=>{report.clipboardCalls++;throw Error('unexpected clipboard API')}}catch{}
 await wc.executeJavaScript("document.querySelector('#query').focus();window.ownBlur=0;document.querySelector('#query').addEventListener('blur',()=>window.ownBlur++)");
 save();
 for(let n=1;n<=100;n++){
  const input='前台 · '+n;
  await Promise.all([
   wc.executeJavaScript("document.querySelector('#query').value="+JSON.stringify(input)),
   ...team.map(async({s,p,page,k})=>{
    stages[k]='navigate';await page.goto(site.base+'/lab?round='+n+'&team='+k);report.navigations++;
    stages[k]='fill';const value='任务 '+k+' · '+n;await page.fill('#text',value);
    stages[k]='open-popup';const event=page.waitForEvent('popup',{timeout:15000});event.catch(()=>{});
    await page.click({role:'link',name:'新页面'});const popup=await event;report.popupCount++;
    stages[k]='inspect-popup';const info=await popup.info();a.equal(info.opener,p.label);a.equal(info.openedBy,'popup');
    a.equal(await engine.wc(p).executeJavaScript("document.querySelector('#text').value"),value);
    a.equal(s.active,p.id);stages[k]='close-popup';await popup.close();a.equal(s.pages.size,1);stages[k]='done';
   }),
  ]);
  a.equal(await wc.executeJavaScript("document.querySelector('#query').value"),input);
  a.equal(broker.active,personal.id);a.equal(engine.views.size,3);a.equal(engine.windows.size,3);
  report.rounds=n;
  if(n%10===0){
   win.minimize();await sleep(100);a.ok(win.isMinimized());win.restore();await sleep(150);a.ok(!win.isMinimized());report.minimizeRestore++;
   console.log('Coexistence',n,'rounds;',report.popupCount,'popups');save();
  }
 }
 report.personalInputBlurs=await wc.executeJavaScript('window.ownBlur');
 a.equal(report.applicationFocusChanges,0);a.equal(report.personalInputBlurs,0);a.equal(report.clipboardCalls,0);a.equal(report.popupCount,200);
 for(const item of team)await broker.removeSpace(item.s);await engine.close(personal,main);a.equal(engine.views.size,0);a.equal(engine.windows.size,0);
 a.equal(observationStats().pending,0);report.orphanViews=engine.views.size;report.pendingQueues=broker.queues.count;a.equal(report.pendingQueues,0);
 broker.shutdown();store.close();site.close();win.destroy();report.finished=new Date().toISOString();a.equal(require('../tools/inputs.cjs').verify().manifest,proof.manifest);report.status='passed';save();app.exit(0);
}).catch(e=>{report.status='failed';report.error=e.code||e.message;console.error(e);save();app.exit(1)});
setTimeout(()=>{report.status='timeout';save();app.exit(1)},210000).unref();
