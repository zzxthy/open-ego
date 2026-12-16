'use strict';
// Clean, synthetic interoperability test for the installed Windows Chrome.
// No profile path input, no existing 'User Data', no sign-in, no CDP. Only
// an empty QA root, three purposely made test bookmarks and our own page.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict'),http=require('node:http');
const {execFile,execFileSync}=require('node:child_process'),{promisify}=require('node:util');
const {root,dev}=require('./runtime.cjs'),{verify}=require('./inputs.cjs'),{Store}=require('../packages/storage/index.cjs');
const {fileHash}=require('../packages/storage/releases.cjs');
function checked(p){
 const s=fs.lstatSync(p);a.ok(!s.isSymbolicLink());a.equal(fs.realpathSync.native(p).toLowerCase(),path.resolve(p).toLowerCase());return p;
}
const epoch=Date.UTC(2026,1,1,12),date=String((epoch+11644473600000)*1000);
const origin='https://open-ego.invalid/';
function synthetic(){
 const folder=(id,name,children=[])=>({type:'folder',id:String(id),name,children,date_added:date,date_modified:date});
 const url=(id,name,suffix)=>({type:'url',id:String(id),name,url:origin+suffix,date_added:date});
 // UUIDs are assigned by the browser on normalization. These are not real
 // browser exports. We require Chrome to re-serialize them before import.
 return {version:1,roots:{
  bookmark_bar:folder(1,'Bookmarks bar',[folder(4,'阅读目录',[url(5,'本地甲','first?sample=yes'),url(6,'本地乙','second')])]),
  other:folder(2,'Other bookmarks',[url(7,'独立项','third')]),synced:folder(3,'Mobile bookmarks')
 }};
}
function preflight(){
 a.equal(process.platform,'win32');a.equal(process.argv.length,2);
 const exe=checked('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
 const script=[
  "$ErrorActionPreference='Stop'",
  "foreach($hive in @('HKCU','HKLM')){ $key=$hive+':\\Software\\Policies\\Google\\Chrome'; if(Test-Path -LiteralPath $key){ foreach($flag in @('UserDataDir','ImportBookmarks','BrowserSignin','ForceBrowserSignin','ProfileDirectory','ImportSavedPasswords','ImportHistory','ImportAutofillFormData')){ if($null -ne (Get-Item -LiteralPath $key).GetValue($flag,$null)){ throw 'Unexpected profile policy' } } } }",
  "(Get-Item -LiteralPath 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe').VersionInfo.ProductVersion"
 ].join(';');
 const version=execFileSync('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true,timeout:15000}).trim();
 a.match(version,/^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/);
 return {exe,version};
}
async function examine(){
 const {exe,version}=preflight(),proof=verify();
 const qa=checked(path.join(checked(dev),'qa'));
 const dir=checked(fs.mkdtempSync(path.join(qa,'run-chrome-only-')));
 a.equal(path.dirname(dir),qa);const browser=path.join(dir,'Blank'),profile=path.join(browser,'Default');
 fs.mkdirSync(profile,{recursive:true});checked(profile);
 const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,SystemDrive:process.env.SystemDrive,
  Path:path.join(process.env.SystemRoot,'System32'),ComSpec:process.env.ComSpec,OS:'Windows_NT',HOME:dir,
  HOMEDRIVE:path.parse(dir).root.slice(0,2),HOMEPATH:dir.slice(2),DO_NOT_TRACK:'1'};
 for(const k of ['USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP']){
  const d=path.join(dir,k);fs.mkdirSync(d);env[k]=d;
 }
 const file=path.join(profile,'Bookmarks');fs.writeFileSync(file,JSON.stringify(synthetic()),{flag:'wx'});
 const original=fileHash(file);
 let requests=0;
 const server=http.createServer((req,res)=>{
  if(req.method!=='GET'||req.url!=='/local'){res.writeHead(404);res.end();return}
  requests++;res.writeHead(200,{'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'",'cache-control':'no-store'});
  res.write('<!DOCTYPE html><title>Open Ego interoperability fixture</title><main>');setTimeout(()=>res.end('LOCAL-BOOKMARK-CHECK</main>'),4400);
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
 try{
  const endpoint='http://127.0.0.1:'+server.address().port+'/local';
  const args=['--headless','--user-data-dir='+browser,'--no-first-run','--no-default-browser-check','--disable-sync','--disable-component-update',
    '--disable-background-networking','--disable-extensions','--disable-default-apps','--dump-dom',endpoint];
  const {stdout}=await promisify(execFile)(exe,args,{env,cwd:dir,windowsHide:true,timeout:28000,maxBuffer:1024*1024,encoding:'utf8'});
  a.ok(stdout.includes('LOCAL-BOOKMARK-CHECK'));a.equal(requests,1);
 }finally{server.closeAllConnections();server.close()}
 const out=checked(file);a.ok(fs.statSync(out).size<16384);const normalized=fileHash(file);
 a.notEqual(normalized,original,'Not a real browser rewrite: no proof');
 const contents=fs.readFileSync(file,'utf8'),tree=JSON.parse(contents);
 a.equal(tree.version,1);a.equal(typeof tree.checksum,'string');a.ok(tree.checksum.length>=32);
 const items=tree.roots.bookmark_bar.children[0].children;
 a.equal(items.length,2);a.ok(items.every(item=>typeof item.guid==='string'&&item.guid.length===36&&item.url.startsWith(origin)));
 const db=new Store();
 try{
  const preview=db.importPreview(contents,'default');
  a.equal(preview.format,'Chromium 书签');a.equal(preview.items.length,3);a.equal(preview.dropped,0);
  a.ok(preview.items.every(row=>row.ts===epoch&&row.url.startsWith(origin)&&!row.url.includes('?')));
  a.equal(preview.items.filter(row=>row.folder?.endsWith(' › 阅读目录')).length,2);
  a.equal(db.list('bookmark','default').length,0);
  a.equal(db.importCommit(preview,'default').count,3);
  a.equal(db.importPreview(contents,'default').items.length,0);
  a.equal(db.undoImport('default'),3);a.equal(db.list('bookmark','default').length,0);
 }finally{db.close()}
 a.equal(verify().manifest,proof.manifest);
 const record={status:'passed',build:proof.manifest,source:fileHash(__filename),product:'Chrome',version,
  scope:'Synthetic isolated, browser-normalized Bookmarks JSON to Open Ego. Not a consumer HTML export or private profile test.',
  localPageRequests:requests,normalizedByBrowser:true,sha256:{original,normalized},schema:tree.version,assignedUuids:items.length,
  imported:3,foldersRetained:2,datesRetained:3,duplicatesOnRetry:3,undone:3,completed:new Date().toISOString()};
 const dest=path.join(checked(path.join(root,'reports')),'chromium-interop.json');
 if(fs.existsSync(dest)){checked(dest);const prior=JSON.parse(fs.readFileSync(dest,'utf8'));a.ok(prior.product==='Chrome'&&prior.status==='passed'&&prior.scope===record.scope)}
 fs.writeFileSync(dest,JSON.stringify(record,null,2));
 console.log('PASS browser-normalized sample',version,'new records',record.imported,'undo',record.undone);
}
examine().catch(e=>{console.error('CHROME_INTEROP_FAILED',e.name,e.code||'',e.stack?.split('\n').filter(l=>l.includes('chromium-interop.cjs:')).map(l=>l.split('chromium-interop.cjs:').at(-1)),e.message?.startsWith('Not a real')?'no native rewrite':'');process.exitCode=1});