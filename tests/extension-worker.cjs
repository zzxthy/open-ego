'use strict';
const {run}=require('./native-driver.cjs'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {session}=require('electron');
const stage=process.argv.includes('--stage=write')?'write':'read',report={stage,tests:[]};
const pass=(name,proof)=>{report.tests.push({name,pass:true,proof});console.log('PASS',name)};
run(async({win,state,invoke,locate,wait,wc,evaluate,nativeClick,errors,snap,qa})=>{
 const base=(await state()).base,registry=session.fromPartition('persist:oe-default').extensions;
 const live=()=>registry.getAllExtensions().filter(x=>x.name==='Open Ego Local Reader');
 const css=async expected=>{
  await invoke('navigate',{text:base+'/reader',newTab:true});
  const pages=require('electron').webContents.getAllWebContents().filter(w=>w.getURL()===base+'/reader'),guest=pages.sort((a,b)=>b.id-a.id)[0];
  a.ok(guest&&!guest.isDestroyed());
  const query=()=>guest.executeJavaScript("['reader','outside'].map(k=>getComputedStyle(document.getElementById(k)).getPropertyValue('--oe-reader-active').trim())");
  await wait(async()=> (await query())[0]===expected,12000);a.deepEqual(await query(),[expected,'']);return guest;
 };
 const ui=async action=>{
  const selector='#reader-'+action;
  await wait(()=>evaluate(s=>!!document.querySelector(s),selector));await nativeClick(wc,selector);
  if(!['install','disable'].includes(action)){
   await wait(()=>evaluate(()=>!!document.querySelector('#reader-confirm')));await nativeClick(wc,'#reader-confirm');
  }
 };
 await invoke('themes');
 if(stage==='write'){
  a.equal((await state()).reader.installed,false);a.equal(live().length,0);
  await ui('install');await wait(async()=> (await state()).reader.installed);
  a.equal((await state()).reader.enabled,false);a.equal(live().length,0);
  await a.rejects(invoke('readerExtension',{action:'enable'}),/CONFIRM_REQUIRED/);
  await ui('enable');await wait(async()=> (await state()).reader.loaded);
  a.equal(live().length,1);const manifest=live()[0].manifest;
  a.equal(manifest.manifest_version,3);a.equal(manifest.permissions,undefined);
  a.deepEqual(manifest.content_scripts[0].matches,['http://127.0.0.1/*']);a.equal(manifest.content_scripts[0].js,undefined);
  await snap('31-extension');
  const consent=(await state()).reader;a.ok(consent?.enabled&&consent.loaded);
  const registered=live()[0].id;
  const reader=await css('1.0'),readerId=reader.id,current=(await state()).current;
  const previous=reader.getBackgroundThrottling();let captureRecoveries=0,moved=false;
  const navigation=()=>{moved=true};
  reader.on('did-start-navigation',navigation);
  // An offscreen renderer may not have painted after its content script.
  // Prove the same authorised guest, document and real CSS before capture.
  // A lost synthetic capture never replays a product command or navigation.
  const inspect=async()=>{
   const row=await state();a.equal(row.current,current);a.equal(live()[0]?.id,registered);
   a.equal(live().length,1);a.ok(!reader.isDestroyed()&&!reader.isLoadingMainFrame());
   a.equal(reader.id,readerId);a.equal(reader.getURL(),base+'/reader');
   const view=win.contentView.children.find(x=>x.webContents===reader&&x.getVisible());
   a.ok(view&&view.getBounds().width>0&&view.getBounds().height>0);
   const proof=await reader.executeJavaScript(`(async()=>{
    await document.fonts.ready;
    for(let n=0;n<3;n++)await new Promise(r=>requestAnimationFrame(r));
    return [performance.timeOrigin,document.readyState,...['reader','outside'].map(k=>getComputedStyle(document.getElementById(k)).getPropertyValue('--oe-reader-active').trim())];
   })()`);
   a.deepEqual(proof.slice(1),['complete','1.0','']);a.equal(moved,false);return proof[0];
  };
  try{
   reader.setBackgroundThrottling(false);await wait(()=>!reader.isLoadingMainFrame());
   const original=await inspect();
   for(;;){
    try{
     const file=await snap('32-reading');a.equal(await inspect(),original);
     const layers=JSON.parse(fs.readFileSync(file.replace(/\.png$/,'.json'),'utf8'));
     a.ok(layers.some(layer=>layer.role==='page'&&layer.width>0&&layer.height>0));break;
    }catch(e){
     if(!/^32-reading: page \{[^\n]*\} capture failed: UnknownVizError$/.test(e.message)||captureRecoveries>=1)throw e;
     captureRecoveries++;a.equal(await inspect(),original);
    }
   }
  }finally{
   if(!reader.isDestroyed()){reader.off('did-start-navigation',navigation);reader.setBackgroundThrottling(previous)}
  }
  pass('W13 • native Chromium MV3 register, explicit consent and real CSS at document end',{captureRecoveries,sameGuestAndDocument:true,script:false,requestedPermissions:0,version:manifest.version,unmarkedArticleUnaffected:true});
  const home=(await state()).current,rows=await invoke('profile',{action:'add',values:{name:'未安装'}}),id=rows.find(x=>x.name==='未安装').id;
  await invoke('newSpace',{name:'另一份资料',profile:id});await invoke('themes');
  a.equal((await state()).reader.installed,false);await css('');
  a.equal(session.fromPartition('persist:oe-'+id).extensions.getAllExtensions().filter(v=>v.name==='Open Ego Local Reader').length,0);
  await invoke('switchSpace',{spaceId:home});
  pass('W14 • independent persistent profile does not acquire extension or styles',{secondaryInstalled:false});
 }else{
  const old=(await state()).reader;a.equal(old.loaded,true);a.equal(live().length,1);a.equal(old.version,'1.0');
  await css('1.0');await invoke('themes');await ui('update');
  await wait(async()=> (await state()).reader.version==='1.1');a.equal(live().length,0);
  await css('');await invoke('themes');await ui('enable');await wait(async()=> (await state()).reader.loaded);
  await css('1.1');await invoke('themes');await ui('disable');await wait(async()=> !(await state()).reader.enabled);
  await css('');await invoke('themes');await ui('rollback');await wait(async()=> (await state()).reader.version==='1.0');
  a.equal(live().length,0);await ui('enable');await wait(async()=> (await state()).reader.loaded);
  await css('1.0');await invoke('themes');await ui('remove');await wait(async()=> !(await state()).reader.installed);
  a.equal(live().length,0);await css('');
  pass('W15 • next process restores, update disables until approved, disable, rollback, removal',{restored:true,activatedVersions:['1.0','1.1','1.0'],remaining:0});
 }
 a.deepEqual(errors,[]);fs.writeFileSync(path.join(qa,'extension-'+stage+'.json'),JSON.stringify(report));
},180000);
