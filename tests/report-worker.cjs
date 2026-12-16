'use strict';
// Only the generated static review file is allowed. No web origins or private
// user profile are touched. The report must be readable without a server.
const {app,BrowserWindow,session}=require('electron');
const {pathToFileURL,fileURLToPath}=require('node:url'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const dir=path.resolve(__dirname,'../reports'),root=path.dirname(dir),qa=process.env.OPEN_EGO_QA_DIR;
if(!qa||!path.basename(qa).startsWith('run-'))throw Error('Isolated runner required');
app.setPath('userData',qa);
app.whenReady().then(async()=>{
 const sandbox=session.fromPartition('report-view',{cache:false});
 sandbox.webRequest.onBeforeRequest((d,done)=>{
  let ok=false;try{const file=path.resolve(fileURLToPath(d.url));ok=file.startsWith(dir+path.sep)&&/\.(?:html|png)$/.test(file)}catch{}
  done({cancel:!ok});
 });
 const win=new BrowserWindow({show:false,focusable:false,skipTaskbar:true,width:1260,height:780,webPreferences:{session:sandbox,sandbox:true,webSecurity:true,contextIsolation:true,nodeIntegration:false}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));await win.loadFile(path.join(dir,'index.html'));
 const result=await win.webContents.executeJavaScript("Promise.all(Array.from(document.images,img=>{img.loading='eager';return img.decode()})).then(()=>({head:document.querySelector('h1').textContent,rows:[...document.querySelectorAll('tbody')].map(x=>x.rows.length),images:[...document.images].filter(i=>i.naturalWidth>0).length,visualLinks:document.querySelectorAll('a[data-visual]').length,links:Array.from(document.links,a=>a.href),overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth}))");
 assert.deepEqual(result.rows,[67,79,32]);assert.equal(result.images,21);assert.ok([0,32].includes(result.visualLinks));assert.equal(result.overflow,0);
 for(const href of result.links){
  const f=path.resolve(fileURLToPath(href));assert.ok(f.startsWith(root+path.sep));assert.ok(fs.existsSync(f),path.relative(root,f));
 }
 const linkCount=result.links.length;delete result.links;
 const docs=fs.readdirSync(path.join(root,'docs')).filter(x=>/^(0[6-9]|1[0-4])-.*\.md$/.test(x)).map(n=>path.join(root,'docs',n));
 docs.push(path.join(root,'README.md'));let localLinks=0;
 for(const file of docs)for(const match of fs.readFileSync(file,'utf8').matchAll(/\[[^\]]*\]\(([^)]+)\)/g)){
  if(/^https?:|^#/.test(match[1]))continue;
  const f=path.resolve(path.dirname(file),match[1].split('#')[0]);assert.ok(f.startsWith(root+path.sep));
  // This file is produced below. All other references must already exist.
  if(f!==path.join(dir,'review-integrity.json'))assert.ok(fs.existsSync(f),match[1]);
  localLinks++;
 }
 assert.equal(docs.length,10);assert.ok(localLinks>=25);
 fs.writeFileSync(path.join(dir,'review-integrity.json'),JSON.stringify({...result,linkCount,docs:docs.length,localLinks,finished:new Date().toISOString()},null,2));
 const written=JSON.parse(fs.readFileSync(path.join(dir,'review-integrity.json'),'utf8'));
 assert.equal(written.localLinks,localLinks);assert.equal(written.linkCount,linkCount);
 console.log('PASS local review: 178 rows, '+result.images+' images, '+result.visualLinks+' scaled frames, '+linkCount+' HTML and '+localLinks+' Markdown local links.');win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
setTimeout(()=>app.exit(1),65000).unref();