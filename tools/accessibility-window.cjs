'use strict';
// Windows UIA review, strictly under the HWND of our own hidden demo window.
// No desktop enumeration, global input, screen reader automation or clipboard.
const fs=require('node:fs'),path=require('node:path'),{execFile}=require('node:child_process');
const a=require('node:assert/strict'),{promisify}=require('node:util');
const {app,BrowserWindow}=require('electron'),{sleep}=require('../packages/policy/index.cjs');
const {verify}=require('./inputs.cjs'),{fileHash}=require('../packages/storage/releases.cjs');
const {run}=require('../tests/native-driver.cjs');
const {localHandoff}=require('../tests/local-handback.cjs');
const report={status:'running',build:verify().manifest,source:fileHash(__filename),started:new Date().toISOString(),
 scope:'Read-only UI Automation under the synthetic QA HWND, browser-scoped input. No system keystrokes, desktop search, live account, voice output or assertion of physical focus.',
 frames:[],keyboard:[]};
const destination=path.join(__dirname,'../reports/accessibility-window.json');
const save=()=>{
 if(fs.existsSync(destination)){
  const stat=fs.lstatSync(destination);a.ok(!stat.isSymbolicLink()&&stat.isFile()&&stat.nlink===1);
 }
 fs.writeFileSync(destination,JSON.stringify(report,null,2));
};
async function inspect(win,label){
 a.ok(BrowserWindow.getAllWindows().includes(win)&&!win.isDestroyed());
 a.ok(win.webContents.getURL().endsWith('/index.html')&&!win.isFocused());
 const hwnd=win.getNativeWindowHandle().readBigUInt64LE();a.ok(hwnd>0n&&hwnd<2n**53n);
 a.equal(process.platform,'win32');a.equal(process.arch,'x64');
 // Send only predeclared product labels, roles and availability flags back to
 // this demo. Discard all values, identifiers, text nodes and coordinates.
 const script=`
 $ErrorActionPreference='Stop'
 [Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
 Add-Type -AssemblyName UIAutomationClient
 Add-Type -AssemblyName UIAutomationTypes
 $own=[System.Windows.Automation.AutomationElement]::FromHandle([IntPtr][Int64]${hwnd})
 if(!$own -or $own.Current.ProcessId -ne ${process.pid}){throw 'Wrong application'}
 $scope=[System.Windows.Automation.TreeScope]::Descendants
 $list=$own.FindAll($scope,[System.Windows.Automation.Condition]::TrueCondition)
 if($list.Count -eq 0 -or $list.Count -gt 800){throw 'Unrecognised test UI'}
 $labels=@('所有空间','地址栏','搜索或输入网址','本机助手','切换资料','后台任务','接管演练','回到当前空间','添加空间','任务控制','接管','交还并继续','停止')
 $rows=@()
 foreach($node in $list){
  $info=$node.Current
  if($info.IsPassword){continue}
  $role=$info.ControlType.ProgrammaticName
  if($role -notin @('ControlType.Button','ControlType.Edit','ControlType.ToolBar','ControlType.MenuItem','ControlType.SplitButton','ControlType.ComboBox')){continue}
  $name=$info.Name
  if($name -in $labels){
   $rows+=@{label=$name;type=$role.Substring(12);enabled=$info.IsEnabled;keyboard=$info.IsKeyboardFocusable;offscreen=$info.IsOffscreen;control=$info.IsControlElement;expand=[bool]$node.GetCurrentPropertyValue([System.Windows.Automation.AutomationElement]::IsExpandCollapsePatternAvailableProperty);invoke=[bool]$node.GetCurrentPropertyValue([System.Windows.Automation.AutomationElement]::IsInvokePatternAvailableProperty)}
  }
 }
 if($own.Current.ProcessId -ne ${process.pid}){throw 'Application ended'}
 ConvertTo-Json -Compress -Depth 4 -InputObject @{elements=$list.Count;rows=$rows}
 `;
 const shell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const {stdout}=await promisify(execFile)(shell,['-NonInteractive','-NoProfile','-Command',script],{
  env:{SystemRoot:process.env.SystemRoot,windir:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP},
  windowsHide:true,timeout:40000,encoding:'utf8',maxBuffer:65536});
 a.equal(win.getNativeWindowHandle().readBigUInt64LE(),hwnd);a.equal(win.isFocused(),false);
 const data=JSON.parse(stdout);a.ok(Array.isArray(data.rows)&&data.elements>0);
 const overlay=win.contentView.children.find(v=>v.webContents?.getURL().endsWith('/controls.html'));
 const shown=overlay?.getVisible();
 for(const row of data.rows.filter(x=>['任务控制','接管','交还并继续','停止'].includes(x.label))){
  if(row.offscreen!==!shown){report.frames.push({label,overlayVisible:shown,...data});save()}
  a.equal(row.offscreen,!shown,'Toolbar presentation differs from UIA: '+label);
 }
 report.frames.push({label,overlayVisible:shown,...data});save();
 console.log('Observed',label,data.elements,data.rows.map(c=>c.label+':'+c.type+(c.keyboard?' (K)':'')).join(', '));return data;
}
const expect=(state,buttons,edits=[],tools=[])=>{
 for(const [names,kind] of [[buttons,'Button'],[edits,'Edit'],[tools,'ToolBar']]){
  for(const label of names){
   const entries=state.rows.filter(x=>x.label===label&&x.type===kind);
   a.equal(entries.length,1,'Expected one '+kind+': '+label);
   a.equal(entries[0].enabled,true,label+' is not enabled');
   a.equal(entries[0].control,true,label+' is missing from the control tree');
   a.equal(entries[0].offscreen,false,label+' is not in the window');
   if(kind!=='ToolBar')a.equal(entries[0].keyboard,true,label+' is not keyboard available');
   if(kind==='Button'&&label==='所有空间')a.equal(entries[0].expand,true,label+' has no menu presentation');
   else if(kind==='Button')a.equal(entries[0].invoke,true,label+' has no invocation pattern');
  }
 }
};
async function press(wc,code,modifiers=[]){
 wc.sendInputEvent({type:'keyDown',keyCode:code,modifiers});
 if(code==='Enter')wc.sendInputEvent({type:'char',keyCode:'\r',modifiers});
 wc.sendInputEvent({type:'keyUp',keyCode:code,modifiers});await sleep(175);
}
async function activate(wc,selector,label,tabCheck=false){
 const focus=await wc.executeJavaScript('('+((selector)=>{
  const b=document.querySelector(selector);
  if(!b||b.disabled||!b.getBoundingClientRect().width)return false;
  b.focus();const receipt=window.keyReceipt={clicks:0,keyboard:0};
  b.addEventListener('click',e=>{receipt.clicks++;if(e.detail===0)receipt.keyboard++});
  return document.activeElement===b;
 }).toString()+')('+JSON.stringify(selector)+')');
 a.equal(focus,true,label+' missing');
 if(tabCheck){
  await press(wc,'Tab');a.equal(await wc.executeJavaScript('document.activeElement?.id'),'stop');
  await press(wc,'Tab',['shift']);a.equal(await wc.executeJavaScript('document.activeElement?.id'),'take');
 }
 await press(wc,'Enter');
 const result=await wc.executeJavaScript('window.keyReceipt');
 a.equal(result.clicks,1,label+' did not receive Enter');a.equal(result.keyboard,1);
 report.keyboard.push({label,tabCheck,keyboardActivations:result.keyboard});save();
}
run(async({win,wc,wait,state,invoke,locate,evaluate,errors})=>{
 save();app.setAccessibilitySupportEnabled(true);
 a.equal(app.accessibilitySupportEnabled,true);a.equal(win.isFocused(),false);
 const home=await state(),control=await wait(()=>locate('/controls.html'));
 a.match(home.base,/^http:\/\/127\.0\.0\.1:\d+$/);a.equal(home.spaces.length,1);
 const current=async()=>{const row=await state();return row.spaces.find(s=>s.id===row.current)};
 const at=async code=>{
  await wait(()=>control.executeJavaScript('document.body.dataset.state==='+JSON.stringify(code)));
  a.equal((await current()).status,code);await sleep(430);
 };
 try{
  await sleep(650);
  expect(await inspect(win,'home'),['所有空间','本机助手','切换资料','后台任务','接管演练'],['地址栏','搜索或输入网址']);
  const waiting=await invoke('demoTask',{mode:'verify'});
  await invoke('switchSpace',{spaceId:home.current});
  await press(wc,'S',['control','shift']);
  await wait(()=>evaluate(()=>!!document.querySelector('.card.waiting .thumb')));
  await sleep(450);expect(await inspect(win,'overview'),['回到当前空间','添加空间']);
  await activate(wc,'.card.waiting .thumb','打开等待任务');
  await at('waiting');a.equal((await current()).id,waiting);
  const original=locate('/verify'),tab=(await current()).active;
  expect(await inspect(win,'waiting'),['接管','停止'],[],['任务控制']);
  await activate(control,'#take','接管',true);await at('manual');
  expect(await inspect(win,'manual'),['交还并继续','停止'],[],['任务控制']);
  const keyConfirmation=async(target,selector)=>{
   a.equal(target,original);a.equal(selector,'#human');a.equal(target.getURL(),home.base+'/verify');
   const view=win.contentView.children.find(v=>v.webContents===target);
   a.ok(view?.getVisible()&&view.getBounds().x<win.getContentSize()[0]);
   a.equal(await target.executeJavaScript("(()=>{const b=document.querySelector('#human');b.focus();const r=b.getBoundingClientRect();return !b.disabled&&document.activeElement===b&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===b})()"),true);
   await target.executeJavaScript("(()=>{window.keyAudit=[];for(const type of ['keydown','keyup','keypress','click'])document.addEventListener(type,e=>window.keyAudit.push(type),true);return true})()");
   await press(target,'Enter');
  };
  // Offscreen document: allow its compositor to progress without bringing
  // anything to the desktop. No browser-wide setting or live profile used.
  const oldThrottle=original.getBackgroundThrottling();
  try{
   original.setBackgroundThrottling(false);
   const painted=await original.executeJavaScript("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
   a.equal(painted,true);report.guestPainting='fixture-only, original setting restored';
   report.handoff=await localHandoff({original,state,nativeClick:keyConfirmation,wait,spaceId:waiting});
  }finally{
   if(!original.isDestroyed()){
    if(original.getURL()===home.base+'/verify')console.log('Fixture events',await original.executeJavaScript('window.keyAudit'));
    original.setBackgroundThrottling(oldThrottle);
   }
  }
  await activate(control,'#take','交还并继续',true);await at('running');
  const resumed=await inspect(win,'running');expect(resumed,['接管','停止'],[],['任务控制']);
  a.ok(!resumed.rows.some(x=>x.label==='交还并继续'));
  a.equal((await current()).active,tab);a.equal(original.getURL(),home.base+'/verified');
  await activate(control,'#stop','停止');await wait(async()=> (await current()).status==='cancelled');
  a.equal((await current()).active,tab);await sleep(560);
  const final=await inspect(win,'cancelled');
  a.ok(!final.rows.some(x=>['接管','交还并继续','停止'].includes(x.label)&&!x.offscreen));
  const inactive=await control.executeJavaScript("({hidden:document.body.hidden,inert:document.body.inert,locked:[...document.querySelectorAll('#take,#stop')].every(b=>b.disabled)})");
  a.deepEqual(inactive,{hidden:true,inert:true,locked:true});
  const stale=await control.executeJavaScript("window.openEgo.invoke('initial').then(s=>window.openEgo.invoke('overview',{spaceId:s.id,page:s.page,epoch:s.epoch})).then(()=>false,e=>e.message.includes('CONTROL_LOST'))");
  a.equal(stale,true);a.equal((await current()).status,'cancelled');
  report.withdrawn={...inactive,staleDenied:stale};
  a.deepEqual(errors,[]);
  a.equal(win.isFocused(),false);a.equal(verify().manifest,report.build);
  report.completed=new Date().toISOString();report.status='passed';save();
  console.log('PASS UIA',report.frames.length,'states and',report.keyboard.length,'isolated keyboard activations');
 }catch(e){
  report.status='failed';report.category=e.code||'CHECK_FAILED';
  const active=await current(),p=active.pages.find(p=>p.id===active.active);
  const guest=locate('/verify')||locate('/verified');
  console.log('Review state:',active.status,'loaded:',!p?.loading, 'verified:',guest?.getURL()===home.base+'/verified', 'error:',p?.error?'page':'none',String(e.message).startsWith('Condition timed out')?'wait failed':'');
  save();
  const loc=String(e.stack||'').match(/accessibility-window\.cjs:\d+:\d+/)?.[0]||'unknown';
  if(e.code==='ERR_ASSERTION')throw e;
  throw Error('Isolated UI Automation at '+loc+' failed: '+report.category+' '+String(e.stderr||'').split('\n')[0].slice(0,110));
 }
},330000);
