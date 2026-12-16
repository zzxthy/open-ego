'use strict';
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path');
const {Store}=require('../packages/storage/index.cjs'),{Broker}=require('../packages/broker/index.cjs'),{DesktopEngine}=require('../engines/desktop/index.cjs');
const {sleep,check}=require('../packages/policy/index.cjs');
const theme=require('../packages/storage/themes.cjs');
const dir=process.env.OPEN_EGO_QA_DIR;const sites=JSON.parse(process.env.OPEN_EGO_FIXTURE);
check(/^run-\w+$/i.test(path.basename(dir))&&sites.length===2&&sites.every(url=>/^http:\/\/127\.0\.0\.1:\d+$/.test(url)),'INVALID_FIXTURE');
app.setPath('userData',dir);
app.whenReady().then(async()=>{
 const first=process.argv.includes('--stage=write'),store=new Store(dir);
 const win=new BrowserWindow({show:false,width:960,height:680,x:-20000,y:-20000,skipTaskbar:true,focusable:false});
 const engine=new DesktopEngine({folder:dir,guestScript:path.join(__dirname,'../dist/guest.cjs'),allowedDemo:sites,notify:()=>{}});const broker=new Broker(store,engine);
 const open=async(url,opts={})=>{
  const s=broker.addSpace({name:'QA',...opts}),p=await broker.newPage(s,{url:sites[0]+url,openedBy:'user'});
  const view=engine.views.get(p.id);win.contentView.addChildView(view);view.setVisible(true);return {s,p,wc:engine.wc(p)};
 };
 const read=(wc,x)=>wc.executeJavaScript("document.querySelector("+JSON.stringify(x)+").textContent");
 if(first){
  store.profile('add',{name:'Profile B'});
  const installed=theme.update([],'install',JSON.stringify(theme.example));check(!installed[0].enabled,'THEME_DEFAULT');
  store.set('styles:default',theme.update(installed,'enable',installed[0].id));
  const {s,p,wc}=await open('/redirect');win.showInactive();
  await wc.executeJavaScript("document.querySelector('#human').click()");
  for(let step=0;step<90&&!(p.url===sites[0]+'/account'&&p.loaded);step++)await sleep(60);
  const primary=await read(wc,'#account');check(primary==='confirmed','FIXTURE_AUTH_FAILED');
  await engine.navigate(s,p,sites[0]+'/');await wc.executeJavaScript("document.querySelector('#session').click()");
  await wc.session.cookies.flushStore();wc.session.flushStorageData();
  const visitor=await open('/',{guest:true});await visitor.wc.executeJavaScript("document.querySelector('#session').click()");await broker.removeSpace(visitor.s);
  store.mark('simulated-restart','tx-1','PENDING');broker.save();
  fs.writeFileSync(path.join(dir,'before.json'),JSON.stringify({primary,receipt:'PENDING',controlledProcessExit:47,themeInstalledDisabled:true,themeVersion:installed[0].version}));
  await sleep(350);app.exit(47);return;
 }
 const one=await open('/account'),primary=await read(one.wc,'#account');win.showInactive();
 await engine.navigate(one.s,one.p,sites[0]+'/');const marker=await read(one.wc,'#marker');
 const two=await open('/account',{profile:store.profileList[1].id}),secondary=await read(two.wc,'#account');
 const visitor=await open('/',{guest:true}),guest=await read(visitor.wc,'#marker');
 const registry=store.get('styles:default',[]);check(registry.length===1&&registry[0].enabled,'THEME_RESTART');
 const previous=registry[0],updated=theme.update(registry,'install',JSON.stringify({...theme.example,version:'1.1'}));
 check(updated.length===2&&updated[0].enabled&&!updated[1].enabled,'THEME_SHADOWED');
 const active=theme.update(updated,'enable',updated[1].id);check(!active[0].enabled&&active[1].enabled,'THEME_NOT_EXCLUSIVE');
 const cleaned=theme.update(theme.update(active,'remove',previous.id),'remove',active[1].id);
 store.set('styles:default',cleaned);check(store.get('styles:default',[]).length===0,'THEME_RESIDUE');
 const themeUpgrade={enabledAfterRestart:true,oldVersion:previous.version,newVersion:active[1].version,
  replacementRequiresActivation:true,removed:true,secondaryUntouched:store.get('styles:'+store.profileList[1].id,[]).length===0};
 const receipt=store.receipt('simulated-restart').status;const autoActions=[...broker.spaces.values()].filter(s=>!s.personal).length;
 fs.writeFileSync(path.join(dir,'after.json'),JSON.stringify({primary,secondary,guest,marker,receipt,autoActions,themeUpgrade,recoveryMetadata:store.get('restore',[]).length}));
 broker.shutdown();store.close();app.exit(0);
}).catch(e=>{console.error(e.stack);app.exit(1)});
