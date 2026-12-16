'use strict';
// Offline review attachment for two own, already recorded app revisions.
// No account data, screen capture, third-party images, external pages or server.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {root,dev}=require('./runtime.cjs');
const {fileHash}=require('../packages/storage/releases.cjs');
const {verifyArchive}=require('./visual-check.cjs');
const labels=['首页','概览','运行','等待','人工接管','提前交还','恢复','完成'];
const notes=[
 '地址栏可聚焦。启动任务后个人窗口保持原空间。',
 '核对三张卡的顺序、活动边线与新增卡。等待中的页使用占位，不暴露验证内容。',
 '蓝色角标、点阵与控制条可见。确认接管、停止和拖动手柄的中心点。',
 '页面标记为等待。自动操作暂停，由本人决定何时接管。',
 '全页遮罩已撤去，底部保留交还和停止。确认仍是原来的标签。',
 '提前交还被拒绝，提示不盖住操作条。演练页确认之后，仍需本人交还。',
 '显式交还后重新核实当前页。原提示应清除，不重发先前操作。',
 '任务结束后控制层退出，保留原页面，不能再次触发旧控件。'
];
const base=path.join(root,'reports');
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const names=['overview','cardin','open','sweep','rise','depart'];
function file(name,limit=3*1024*1024){
 const f=path.join(base,name);
 assert.match(name,/^[a-z0-9./-]+$/);assert.ok(!name.includes('..')&&f.startsWith(base+path.sep));
 assert.equal(fs.realpathSync.native(f).toLowerCase(),f.toLowerCase());
 const st=fs.lstatSync(f);assert.ok(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<=limit);
 return f;
}
const read=n=>JSON.parse(fs.readFileSync(file(n),'utf8'));
function evidence(){
 const archive=verifyArchive(),now=archive.build.slice(0,10);
 const history='visual-history-'+now+'.json',record=read(history);
 assert.equal(record.build,archive.build);assert.equal(record.status,'measured-not-approved');
 assert.equal(record.kind,'open-ego-previous-only');assert.equal(record.officialReference,'not-available');
 assert.equal(record.matchedRetake,true);assert.match(record.previous,/^[0-9a-f]{64}$/);
 assert.deepEqual(record.runs.map(x=>x.dpi),[100,125,150,200]);
 assert.equal(fileHash(file('visual-check.json')),record.currentSha256);
 assert.equal(record.comparator,fileHash(path.join(root,'tools/compare-reference.cjs')));
 const before=record.previous.slice(0,10),folder='paired-'+before+'/';
 const previous=read(folder+'visual-check.json');
 assert.equal(previous.build,read('visual-previous-'+before+'.json').build);
 assert.equal(fileHash(file(folder+'visual-check.json')),record.manifestSha256);
 assert.deepEqual(archive.inputs,previous.inputs);assert.equal(record.previous,previous.build);
 assert.equal(previous.status,'passed');assert.equal(previous.officialReference,'not-available');
 const links=[history,'visual-check.json',folder+'visual-check.json'];
 const rows=record.runs.map((run,i)=>{
  const prior=folder+'visual-'+before+'/'+run.dpi+'/',current='visual-'+now+'/'+run.dpi+'/';
  const previousRun=read(prior+'visual.json'),currentRun=read(current+'visual.json');
  assert.equal(fileHash(file(prior+'visual.json')),previous.runs[i].sha256);
  assert.equal(fileHash(file(current+'visual.json')),archive.runs[i].sha256);
  assert.equal(previousRun.build,previous.build);assert.equal(currentRun.build,archive.build);
  assert.deepEqual(run.frames.map(x=>x.id),archive.states);
  const nav=[previousRun,currentRun].map(r=>{
   const h=r.handoffLoad;assert.ok(h.sameNativePage&&h.manualBeforeReturn&&h.completedLoads===1);
   return [h.commitMs,h.finishedMs,h.observedMs];
  });
  const motion=names.map(name=>{
   const check=run.motion.find(r=>r.animation===name);
   const details=[previousRun,currentRun].map(r=>Object.values(r.motion).flat().filter(x=>x.animation===name&&x.kind==='animationend'));
   return {name,observed:details.map(list=>list.length),
    duration:details.map(list=>[...new Set(list.map(x=>x.elapsedMs))].join(' / ')||'未记录'),
    easing:details.map(list=>[...new Set(list.map(x=>x.easing))].join(' / ')||'未记录'),
    equivalent:check?.state==='measured'&&check.sameEasing&&check.deltasMs.every(n=>n===0)};
  });
  const frames=run.frames.map((frame,j)=>{
   const {metric,geometry}=frame;
   const refs=[prior+frame.id+'.png',current+frame.id+'.png'];
   for(const [t,link] of refs.entries()){
    const target=file(link,25*1024*1024),shot=(t?currentRun:previousRun).states[j];
    assert.equal(shot.id,frame.id);assert.equal(fileHash(target),shot.sha256);
    assert.equal(shot.sha256,t?frame.current:frame.previous);assert.equal(shot.width*shot.height,metric.pixels);
    links.push(link);
   }
   const measured=geometry.filter(t=>t.state==='measured');
   assert.equal(metric.atLeast12,metric.regions6x4.reduce((s,x)=>s+x,0));
   return {key:frame.id,label:labels[j],note:notes[j],refs,width:currentRun.states[j].width,height:currentRun.states[j].height,
    percent:metric.percentAtLeast12,pixels:metric.pixels,count:metric.atLeast12,regions:metric.regions6x4,
    targets:measured.length,missing:geometry.length-measured.length,
    max:measured.length?Math.max(...measured.map(t=>t.maxAbsDip)):null,hits:measured.filter(t=>!t.sameHit).length};
  });
  return {dpi:run.dpi,frames,motion,nav};
 });
 assert.equal(links.length,67);
 return {now,before,history,summary:fileHash(file(history)),rows,links};
}
function client(data){
 'use strict';
 const el=name=>document.getElementById(name);
 const n=x=>x.toLocaleString('zh-CN'),pct=x=>x.toFixed(3)+'%';
 const worst=data.rows.flatMap((r,i)=>r.frames.map((f,j)=>({i,j,p:f.percent}))).sort((a,b)=>b.p-a.p)[0];
 const frame=()=>data.rows[el('dpi').selectedIndex].frames[el('state').selectedIndex];
 function show(){
  const row=data.rows[el('dpi').selectedIndex],f=frame();
  for(const [i,id] of ['before','after'].entries()){
   const shot=el(id);
   shot.alt=(i?'当前 ':'上版 ')+f.label+' '+row.dpi+'%';
   shot.src=f.refs[i];el(id+'Link').href=f.refs[i];
  }
  el('context').textContent=f.label+' · '+row.dpi+'% · '+f.width+' × '+f.height+' px';
  el('note').textContent=f.note;
  el('pixels').textContent=pct(f.percent);
  el('amount').textContent=n(f.count)+' / '+n(f.pixels)+' 像素';
  el('position').textContent=f.max===null?'未测量':f.max+' DIP';
  el('geometry').textContent='已测 '+f.targets+' 个，缺少 '+f.missing+' 个';
  el('hits').textContent=f.hits+' 项';
  el('where').replaceChildren();
  const peak=Math.max(...f.regions,1);
  f.regions.forEach((size,i)=>{
   const block=document.createElement('span');
   block.style.setProperty('--shade',.05+size/peak*.80);
   block.title='第 '+(Math.floor(i/6)+1)+' 行第 '+(i%6+1)+' 列：'+n(size)+' 像素';
   block.setAttribute('aria-label',block.title);block.setAttribute('role','img');
   el('where').append(block);
  });
  el('motion').replaceChildren();
  for(const move of row.motion){
   const line=document.createElement('tr');
   for(const value of [move.name,move.duration[0],move.duration[1],move.equivalent?'时长与缓动相同':'有差异或缺项',move.easing[0]===move.easing[1]?move.easing[1]:move.easing.join(' → ')]){
    const c=document.createElement('td');c.textContent=value;line.append(c);
   }
   el('motion').append(line);
  }
  el('navigation').textContent='同页确认时间（ms）：上版 '+row.nav[0].join(' / ')+'，当前 '+row.nav[1].join(' / ')+'。依次为网址提交、加载结束、测试端观察就绪，不是动画时长。';
  el('board').style.setProperty('--aspect',f.width+' / '+f.height);
  let k=el('dpi').selectedIndex*8+el('state').selectedIndex;el('counter').textContent=(k+1)+' / 32';
  el('prev').disabled=k===0;el('next').disabled=k===31;
 }
 function jump(index){
  const k=Math.min(31,Math.max(0,index));
  el('dpi').selectedIndex=Math.floor(k/8);el('state').selectedIndex=k%8;show();
 }
 function mode(){
  const m=document.querySelector('input[name=mode]:checked').value;
  el('board').dataset.mode=m;el('slider').hidden=m!=='wipe';
  el('blade').hidden=m!=='wipe';
  el('legend').textContent=m==='wipe'?'左侧上版，右侧当前。拖动下方滑杆，或在滑杆上按方向键。':
   m==='difference'?'黑色表示显示值接近。差值层只辅助定位；下方数值来自原始图片，不从屏幕缩放图计算。':'先看上版，再看当前；窄窗为上下排列。点击版本号可打开对应 PNG。';
 }
 function slide(){
  const ratio=el('split').value+'%';el('board').style.setProperty('--ratio',ratio);el('ratio').textContent=ratio;
 }
 for(const id of ['state','dpi'])el(id).addEventListener('change',show);
 for(const b of document.querySelectorAll('input[name=mode]'))b.addEventListener('change',mode);
 el('split').addEventListener('input',slide);
 for(const [id,delta] of [['prev',-1],['next',1]])el(id).addEventListener('click',()=>jump(el('dpi').selectedIndex*8+el('state').selectedIndex+delta));
 el('worst').addEventListener('click',()=>jump(worst.i*8+worst.j));
 show();mode();slide();
}
function page(data){
 const {rows,before,now,history}=data;
 const script='('+client.toString()+')('+JSON.stringify({rows}).replaceAll('<','\\u003c')+');';
 const integrity=crypto.createHash('sha256').update(script).digest('base64');
 return `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; script-src 'sha256-${integrity}'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>Open Ego · 双版本视图核验</title>
<style>
:root {color-scheme:light;--blue:#195fca;--ink:#153452;--muted:#51687c;--teal:#007667;--rule:#d3dee6}
* {box-sizing:border-box}
body {margin:0;background:#f3f6f8;font:14px/1.6 'Segoe UI Variable Text','Microsoft YaHei UI',sans-serif;color:var(--ink)}
main {width:min(1380px,96%);margin:24px auto 60px}
a {color:var(--blue);text-decoration-thickness:1px;text-underline-offset:4px}
a:hover {color:#003776}
h1,h2,p {margin:0}
h1 {font-size:clamp(21px,2.4vw,29px);line-height:1.3;margin-top:7px}
h2 {font-size:17px}
small {font-size:12px;letter-spacing:.12em;font-weight:680;color:var(--teal)}
header,.row,nav,.versions,.footer,fieldset,.stat {display:flex;align-items:center;flex-wrap:wrap;gap:10px}
header,.row,.versions,.footer {justify-content:space-between}
header {margin-bottom:16px}
aside {border-left:3px solid #a65b09;color:#814b13;background:#fff5e1;padding:9px 15px;margin-bottom:14px}
section {background:white;border:1px solid var(--rule);border-radius:14px;padding:18px}
nav {gap:8px}
button,select {font:inherit;color:inherit;padding:7px 12px;border:1px solid #b8cad8;border-radius:7px;background:white;cursor:pointer}
select {padding-right:10px}
button:hover,select:hover {border-color:#3274c7;color:var(--blue)}
button:disabled {opacity:.5;cursor:default}
button:focus-visible,select:focus-visible,input:focus-visible,a:focus-visible {outline:3px solid #e88717;outline-offset:3px}
#worst {background:var(--blue);border-color:var(--blue);color:white}
#counter {min-width:58px;text-align:center;color:var(--muted);font-variant-numeric:tabular-nums}
fieldset {border:0;margin:0;padding:0;gap:12px}
fieldset label {display:inline-flex;align-items:center;gap:4px;cursor:pointer}
input {accent-color:var(--blue)}
.versions {border-top:1px solid var(--rule);margin:16px 0 8px;padding-top:13px;gap:5px}
#context {font-size:13px;font-weight:650}
#board {position:relative;display:grid;grid-template-columns:1fr 1fr;gap:10px;isolation:isolate}
#board img {width:100%;height:auto;display:block;outline:1px solid var(--rule);outline-offset:-1px}
#board:not([data-mode=side]) {display:block;width:min(100%,1040px);margin:auto;aspect-ratio:var(--aspect);background:black}
#board:not([data-mode=side]) img {position:absolute;inset:0;height:100%;outline:0}
#board[data-mode=wipe] #before {clip-path:inset(0 calc(100% - var(--ratio)) 0 0);z-index:1}
#board[data-mode=difference] #after {mix-blend-mode:difference}
#blade {position:absolute;top:0;bottom:0;left:var(--ratio);width:2px;transform:translateX(-1px);background:#1b76f2;box-shadow:0 0 1px white;z-index:2;pointer-events:none}
#slider {width:min(100%,1040px);margin:12px auto 0}
#slider label {display:flex;align-items:center;gap:15px}
#split {flex:1;min-width:100px}
#ratio {min-width:46px;font-variant-numeric:tabular-nums}
[hidden] {display:none!important}
#legend,#navigation,.footer {color:var(--muted);font-size:13px}
#legend {margin-top:12px}
#note {font-size:15px;font-weight:600;padding-top:4px}
#results {display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:14px 0}
.stat {display:block;background:white;border:1px solid var(--rule);border-radius:12px;padding:14px;min-width:0}
.stat strong {display:block;font-size:24px;color:var(--teal);font-variant-numeric:tabular-nums}
.stat p {font-size:12px;color:var(--muted)}
#where {display:grid;grid-template-columns:repeat(6,1fr);gap:2px;height:60px;margin-top:5px}
#where span {border-radius:2px;background:rgba(25,95,202,var(--shade))}
details summary {font-size:16px;cursor:pointer;font-weight:600}
table {border-collapse:collapse;width:100%;table-layout:fixed;text-align:left;margin:10px 0 14px}
th,td {padding:8px 5px;border-bottom:1px solid var(--rule);overflow-wrap:anywhere;font-size:13px}
th:last-child {width:37%}
.footer {margin:15px 2px;align-items:flex-start}
@media(max-width:780px){
 main {width:95%;margin-top:14px}section {padding:12px}
 #results {grid-template-columns:repeat(2,1fr);gap:8px}
 #board[data-mode=side] {grid-template-columns:1fr}
 .versions #context {order:-1;width:100%}
 th,td {font-size:12px;padding:5px 2px}th:last-child {width:27%}
 .stat {padding:9px}.stat strong {font-size:21px}
}
</style>
<main>
 <header><div><small>OPEN EGO　 /　 WINDOWS x64　 ·　 32 对原始画面</small>
 <h1>同机双版本 · 交互复核</h1></div><a href="${history}">查看原始测量 JSON</a></header>
 <aside>仅对照本项目的两次内部构建。没有授权的 EgoLite 实机基准，不能据此认定与官方产品一致。</aside>
 <section aria-label="图像对照">
 <div class="row">
 <nav aria-label="缩放与状态">
 <select id="dpi" aria-label="显示缩放">${rows.map(r=>'<option>'+r.dpi+'%</option>').join('')}</select>
 <select id="state" aria-label="操作状态">${labels.map(t=>'<option>'+t+'</option>').join('')}</select>
 <button id="prev" type="button">上一张</button><span id="counter"></span><button id="next" type="button">下一张</button>
 <button id="worst" type="button">查看最大差异</button>
 </nav>
 <fieldset aria-label="查看方式">
 <label><input type="radio" id="side" name="mode" value="side" checked>并排</label>
 <label><input type="radio" id="wipe" name="mode" value="wipe">划线对照</label>
 <label><input type="radio" id="difference" name="mode" value="difference">差值层</label>
 </fieldset>
 </div>
 <div class="versions"><a id="beforeLink">上版 · ${before} ↗</a><span id="context" aria-live="polite"></span><a id="afterLink">当前 · ${now} ↗</a></div>
 <div id="board" data-mode="side"><img id="before" alt="上版"><img id="after" alt="当前"><i id="blade" hidden></i></div>
 <div id="slider" hidden><label>分隔位置<input id="split" type="range" min="0" max="100" value="50"><span id="ratio">50%</span></label></div>
 <p id="legend"></p><p id="note"></p>
 </section>
 <div id="results" aria-live="polite">
 <div class="stat">达到差异阈值<strong id="pixels"></strong><p id="amount"></p></div>
 <div class="stat">最大位置或尺寸差<strong id="position"></strong><p id="geometry"></p></div>
 <div class="stat">中心命中结果有变化<strong id="hits"></strong><p>仅覆盖已测控件</p></div>
 <div class="stat">差异位置 · 6 × 4 分区<div id="where"></div></div>
 </div>
 <section><details open><summary>所选缩放下的动效与交还</summary>
 <table><thead><tr><th>事件</th><th>上版 ms</th><th>当前 ms</th><th>核对</th><th>缓动</th></tr></thead><tbody id="motion"></tbody></table>
 <p id="navigation"></p></details></section>
 <div class="footer"><span>同一采集器和本机样例 · 内容区 1120 × 760 DIP · 原始图像任一通道绝对差 ≥ 12 / 255</span><span>图中临时端口和缩略图可能变化，未裁剪或排除区域。</span></div>
</main>
<script>${script}</script>
</html>\n`;
}
function materials(){
 const data=evidence(),html=page(data),file='visual-review-'+data.now+'.html',receipt='visual-review-'+data.now+'.json';
 return {data,html,file,receipt};
}
function verifyReport(){
 const item=materials(),result=read(item.receipt);
 assert.equal(fs.readFileSync(file(item.file),'utf8'),item.html);
 assert.equal(result.build,verifyArchive().build);assert.equal(result.source,fileHash(__filename));
 assert.equal(result.html,sha(item.html));assert.equal(result.comparison,item.data.summary);
 assert.equal(result.status,'passed');assert.equal(result.officialReference,false);
 assert.deepEqual(result.measurement,{pairs:32,images:64,modeCount:3,slider:[0,50,100],wrapping:3,loadErrors:0});
 return {report:item.file,sha256:result.html,images:64,officialReference:false};
}
async function preview(){
 const {app,BrowserWindow}=require('electron');
 const {fileURLToPath}=require('node:url');
 const qa=process.env.OPEN_EGO_QA_DIR;
 assert.equal(process.argv.filter(k=>k==='--preview'||k==='--build').length,1);
 assert.ok(qa&&path.dirname(qa)===path.join(dev,'qa')&&/^run-[a-zA-Z0-9]{6}$/.test(path.basename(qa)));
 assert.equal(fs.realpathSync.native(qa).toLowerCase(),qa.toLowerCase());app.setPath('userData',qa);
 const item=materials(),folder=path.join(qa,'review');
 const bundle=path.join(folder,item.file);
 fs.mkdirSync(folder);fs.writeFileSync(bundle,item.html,{flag:'wx'});
 const allowed=new Set([bundle.toLowerCase()]);
 for(const link of item.data.links){
  const input=file(link,25*1024*1024),output=path.join(folder,link);
  assert.ok(output.startsWith(folder+path.sep));fs.mkdirSync(path.dirname(output),{recursive:true});
  fs.copyFileSync(input,output,fs.constants.COPYFILE_EXCL);assert.equal(fileHash(input),fileHash(output));allowed.add(output.toLowerCase());
 }
 await app.whenReady();
 const win=new BrowserWindow({width:1280,height:950,useContentSize:true,frame:false,x:-20000,y:-20000,focusable:false,skipTaskbar:true,show:false,
  webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false,backgroundThrottling:false}});
 const wc=win.webContents;const errors=[];
 wc.session.setPermissionRequestHandler((_w,_p,reply)=>reply(false));
 wc.session.webRequest.onBeforeRequest((input,reply)=>{
  let ok=false;try{ok=input.url.startsWith('file:')&&allowed.has(fileURLToPath(input.url).toLowerCase())}catch{}
  if(!ok)errors.push('request');reply({cancel:!ok});
 });
 wc.setWindowOpenHandler(()=>({action:'deny'}));wc.on('will-navigate',event=>event.preventDefault());
 wc.on('console-message',line=>{if(line.level==='error'){errors.push('console');console.log('Console',line.message.slice(0,130))}});
 const evaluate=(fn,...args)=>wc.executeJavaScript('('+fn.toString()+')(...'+JSON.stringify(args)+')');
 const shot=async name=>{
  await wc.executeJavaScript('document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))');
  const image=await wc.capturePage();assert.ok(!image.isEmpty());fs.writeFileSync(path.join(qa,name+'.png'),image.toPNG(),{flag:'wx'});
 };
 try{
  await win.loadFile(bundle);win.showInactive();
  const measurement={pairs:0,images:0,modeCount:0,slider:[],wrapping:0,loadErrors:0};
  const first=await evaluate(()=>[document.getElementById('prev').disabled,document.getElementById('counter').textContent]);
  assert.deepEqual(first,[true,'1 / 32']);
  for(let k=0;k<32;k++){
   const row=item.data.rows[Math.floor(k/8)],frame=row.frames[k%8];
   const actual=await evaluate(async index=>{
    const $=x=>document.getElementById(x);
    if(index)$('next').click();
    const pics=[$('before'),$('after')];await Promise.all(pics.map(x=>x.decode()));
    return {title:$('context').textContent,sizes:pics.map(x=>[x.naturalWidth,x.naturalHeight]),
     urls:pics.map(x=>x.getAttribute('src')),value:$('pixels').textContent,motion:$('motion').rows.length,
     areas:$('where').children.length,last:$('next').disabled,overflow:document.documentElement.scrollWidth-innerWidth};
   },k);
   assert.deepEqual(actual.sizes,[[frame.width,frame.height],[frame.width,frame.height]]);
   assert.deepEqual(actual.urls,frame.refs);assert.equal(actual.value,frame.percent.toFixed(3)+'%');
   assert.ok(actual.title.startsWith(frame.label+' · '+row.dpi+'%'));assert.equal(actual.motion,6);assert.equal(actual.areas,24);
   assert.equal(actual.last,k===31);assert.ok(actual.overflow<=0);measurement.pairs++;measurement.images+=2;
  }
  const top=read(item.data.history).worstFrame;
  const chosen=await evaluate(async()=>{
   const $=x=>document.getElementById(x);$('prev').click();
   const rewind=$('counter').textContent;$('worst').click();
   await Promise.all([$('before').decode(),$('after').decode()]);
   return [rewind,$('state').selectedIndex,$('dpi').selectedIndex];
  });
  assert.equal(chosen[0],'31 / 32');assert.equal(item.data.rows[chosen[2]].dpi,top.dpi);
  assert.equal(item.data.rows[chosen[2]].frames[chosen[1]].key,top.id);
  for(const mode of ['side','wipe','difference']){
   const result=await evaluate(async mode=>{
    const $=x=>document.getElementById(x);$(mode).click();await new Promise(r=>requestAnimationFrame(r));
    const [a,b]=[$('before'),$('after')].map(t=>t.getBoundingClientRect());
    return [$('board').dataset.mode,$('slider').hidden,getComputedStyle($('after')).mixBlendMode,a.x===b.x,a.y===b.y];
   },mode);
   assert.deepEqual(result,[mode,mode!=='wipe',mode==='difference'?'difference':'normal',mode!=='side',true]);
   if(mode==='wipe'){
    for(const amount of [0,50,100]){
     const value=await evaluate(n=>{
      const $=x=>document.getElementById(x);$('split').value=n;$('split').dispatchEvent(new Event('input'));
      const pos=($('blade').getBoundingClientRect().x+1-$('board').getBoundingClientRect().x)/$('board').offsetWidth;
      return [Math.round(pos*100),$('ratio').textContent,getComputedStyle($('before')).clipPath];
     },amount);
     assert.equal(value[0],amount);assert.equal(value[1],amount+'%');assert.match(value[2],/^inset\(/);measurement.slider.push(amount);
    }
    await evaluate(()=>{const r=document.getElementById('split');r.value=50;r.dispatchEvent(new Event('input'));return true});
   }
   measurement.modeCount++;
   if(mode==='side')await shot('wide');
  }
  for(const width of [1280,820,432]){
   win.setContentSize(width,900);
   const metrics=await evaluate(async()=>{
    const $=x=>document.getElementById(x);$('side').click();
    $('dpi').selectedIndex=3;$('dpi').dispatchEvent(new Event('change'));
    $('state').selectedIndex=5;$('state').dispatchEvent(new Event('change'));
    await Promise.all([$('before').decode(),$('after').decode()]);
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return {width:innerWidth,height:innerHeight,overflow:document.documentElement.scrollWidth-innerWidth,dpi:$('context').textContent,
     displayed:[$('before'),$('after')].every(img=>img.clientWidth>100&&img.clientHeight>80)};
   });
   assert.ok(Math.abs(metrics.width-width)<=24&&metrics.overflow<=0&&metrics.displayed&&metrics.dpi.includes('200%'),JSON.stringify(metrics));
   measurement.wrapping++;if(width===432)await shot('narrow');
  }
  assert.deepEqual(errors,[]);console.log('Preview',path.basename(qa));
  const receipt={status:'passed',source:fileHash(__filename),html:sha(item.html),comparison:item.data.summary,
   build:verifyArchive().build,officialReference:false,measurement};
  if(process.argv.includes('--build')){
   for(const [p,contents] of [[item.file,item.html],[item.receipt,JSON.stringify(receipt,null,2)]]){
    const f=path.join(base,p);if(fs.existsSync(f))assert.equal(fs.readFileSync(file(p),'utf8'),contents);
    else fs.writeFileSync(f,contents,{flag:'wx'});
   }
   console.log('Verified final',verifyReport());
  }else console.log('Isolated layout preview only',measurement);
 }finally{win.destroy()}
}
module.exports={verifyReport};
// Electron's CommonJS launcher in this build is not require.main; argv[1]
// names the exact .cjs entry point. Importing this module never opens a page.
if(require.main===module||process.versions.electron&&process.argv[1]===__filename){
 if(process.versions.electron){
  const {app}=require('electron');
  const timer=setTimeout(()=>{console.error('Review timed out');app.exit(1)},90000);
  preview().then(()=>{clearTimeout(timer);app.exit(0)},e=>{clearTimeout(timer);console.error(e);app.exit(1)});
 }else{assert.equal(process.argv[2],'--verify');console.log('Verified paired review',verifyReport())}
}
