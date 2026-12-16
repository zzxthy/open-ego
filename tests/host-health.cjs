'use strict';
// Offline native diagnostic, independent of all Open Ego application modules.
// It records only local child milestones and aggregate available memory.
const {app,BrowserWindow}=require('electron'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
const base=process.env.OPEN_EGO_QA_DIR;
if(!base||!/^run-[a-z0-9_-]+$/i.test(path.basename(base))||path.dirname(base)!==path.join(process.env.LOCALAPPDATA,'OpenEgoDev','qa'))throw Error('Use tests/runtime.cjs');
const started=Date.now(),file=path.join(__dirname,'../reports/host-health.json');
const report={started:new Date().toISOString(),engine:process.versions.chrome,software:process.argv.includes('--software-rendering'),events:[],status:'running'};
const save=()=>fs.writeFileSync(file,JSON.stringify(report,null,2));
const mark=(event,values={})=>{const m={event,ms:Date.now()-started,freeMiB:Math.round(os.freemem()/1048576),...values};report.events.push(m);save();console.log(JSON.stringify(m))};
app.setPath('userData',base);if(report.software)app.disableHardwareAcceleration();mark('initial');
app.on('child-process-gone',(_e,d)=>mark('child-exit',{type:d.type,reason:d.reason}));
const guard=setTimeout(()=>{report.status='timeout';mark('timeout');app.exit(1)},180000);
app.whenReady().then(async()=>{
 mark('ready');const page=path.join(base,'offline.html');
 fs.writeFileSync(page,'<!doctype html><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;"><title>Open Ego</title><h1>本地测试</h1>',{flag:'wx'});
 const w=new BrowserWindow({show:false,focusable:false,skipTaskbar:true,x:-20000,y:-20000,width:890,height:650,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 mark('created');const wc=w.webContents;
 for(const name of ['did-start-loading','did-start-navigation','did-navigate','dom-ready','did-finish-load','did-stop-loading','unresponsive'])wc.on(name,()=>mark(name));
 wc.on('did-fail-load',(_e,code)=>mark('fail',{code}));
 wc.on('render-process-gone',(_e,d)=>mark('gone',{reason:d.reason}));
 const log=setInterval(()=>mark('waiting',{processes:app.getAppMetrics().map(x=>x.type)}),10000);
 await w.loadFile(page);w.showInactive();const ready=await wc.executeJavaScript('document.readyState');
 mark('script',{ready});
 const img=await wc.capturePage();mark('image',{empty:img.isEmpty()});
 const pdf=await wc.printToPDF({pageSize:'A4'});mark('pdf',{bytes:pdf.length});
 if(ready!=='complete'||img.isEmpty()||pdf.subarray(0,4).toString()!=='%PDF')throw Error('Invalid artifact');
 clearTimeout(guard);clearInterval(log);report.status='passed';mark('done');w.destroy();app.exit(0);
}).catch(e=>{report.status='failed';mark('failed',{code:e.code||'native failure'});app.exit(1)});