'use strict';
// Use the original planning registers as immutable inputs. Every row receives
// an individual implementation decision and an evidence path (or explicit gap).
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {root}=require('./runtime.cjs'),{check}=require('./doctor.cjs'),{checkBoundary}=require('./check-boundaries.cjs');
const {fileHash}=require('../packages/storage/releases.cjs');
const {Client,Page,TaskSpace,Download,FileChooser}=require('../packages/sdk/index.cjs');
const matrix=require('../docs/implementation-map.json');
const full=p=>path.join(root,p),folder=full('reports');
fs.mkdirSync(folder,{recursive:true});
const exists=p=>fs.existsSync(full(p)),read=p=>fs.readFileSync(full(p),'utf8'),json=p=>JSON.parse(read('reports/'+p+'.json'));
const write=(name,x)=>fs.writeFileSync(path.join(folder,name),typeof x==='string'?x:JSON.stringify(x,null,2));
function rows(file,n){
 const lines=read('docs/'+file+'.csv').replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 const split=x=>[...x.matchAll(/(?:^|,)"((?:""|[^"])*)"/g)].map(y=>y[1].replaceAll('""','"'));
 const headers=split(lines.shift());assert.equal(lines.length,n,file);assert.equal(headers[0],'编号');
 const data=lines.map(line=>{const fields=split(line);assert.equal(fields.length,headers.length,file);return Object.fromEntries(headers.map((s,i)=>[s,fields[i]]))});
 assert.equal(new Set(data.map(x=>x.编号)).size,n);return data;
}
function csv(name,items){
 const escape=v=>'"'+String(v??'').replace(/^[=+\-@]/,x=>"'"+x).replaceAll('"','""')+'"';
 const cols=Object.keys(items[0]);write(name,'\uFEFF'+[cols,...items.map(r=>cols.map(k=>r[k]))].map(r=>r.map(escape).join(',')).join('\r\n')+'\r\n');
}
function counts(items,k){return items.reduce((out,x)=>{out[x[k]]=(out[x[k]]||0)+1;return out},{})}
const code={L:'engines/cloak/eligibility.cjs',B:'tools/bootstrap.cjs',I:'packages/engine-api/index.cjs',E:'engines/desktop/index.cjs',S:'engines/desktop/shell.cjs',K:'packages/broker/index.cjs',O:'packages/observe/probe.cjs',P:'packages/broker/pipe.cjs',Q:'packages/broker/queue.cjs',U:'apps/desktop/ui/main.tsx',F:'packages/broker/files.cjs',C:'apps/cli/index.cjs',A:'packages/sdk/index.cjs',H:'tools/skills.cjs',G:'engines/desktop/guest.cjs',R:'packages/storage/index.cjs',M:'packages/assistant/index.cjs',W:'packages/workflow/index.cjs',Z:'tools/package-win.cjs',X:'packages/storage/themes.cjs',J:'packages/storage/migration.cjs',V:'packages/storage/vault.cjs',Y:'engines/desktop/extensions.cjs'};
const decisions={V:'范围内实现',P:'部分实现',R:'受限或未提供'},assessment={V:'本机验收通过',P:'部分验证',R:'受限/未验'};
assert.equal(matrix.version,2);assert.equal(matrix.features.length,67);assert.equal(matrix.tests.length,32);
const mapped=rows('feature-matrix',67).map((item,i)=>{
 const [number,state,key,note,evidence]=matrix.features[i];assert.equal('F'+number,item.编号);assert.ok(decisions[state]&&code[key]&&exists(code[key])&&note&&evidence);
 return {编号:item.编号,模块:item.模块,能力:item.能力,实施状态:decisions[state],交付说明与差距:note,主入口:code[key],本地证据标识:evidence,原计划验收:item.验收用例,原完成条件:item.实施边界与完成条件};
});
const doctor=check();write('doctor.json',doctor);
const boundary=checkBoundary();write('boundary.json',boundary);assert.deepEqual(boundary.issues,[]);
const cases=rows('test-cases',32).map((item,i)=>{
 const [number,state,files,result,next]=matrix.tests[i];assert.equal('T'+number,item.编号);assert.ok(assessment[state]&&result&&next);
 if(number==='22'&&!json('package-win').selector?.previous){
  const base='unit.json package-win.json';
  return {编号:item.编号,场景:item.场景,验收状态:assessment[state],实测或判断:'仅核验本机首个便携包、逐文件摘要及临时密钥单测。',证据:base,限制及后续:'本机没有上一版本，尚未进行真实离线目录回退演练。'+next,原判定标准:item.判定标准};
 }
 const missing=files.split(' ').filter(file=>!exists('reports/'+file));
 return {编号:item.编号,场景:item.场景,验收状态:missing.length?'缺少证据':assessment[state],实测或判断:result,证据:files,限制及后续:next,原判定标准:item.判定标准};
});
const client=new Client(()=>{throw Error('Schema check must not make calls')});
const task=new TaskSpace(client,{spaceId:'test',name:'test',ownership:{epoch:1},token:'test'}),page=new Page(task,{label:'p1',openedBy:'agent',targetId:'test'});
const objects={Page:page,TaskSpace:task,Download:new Download(page,{url:'https://fixture.invalid',name:'sample',id:'test'}),FileChooser:new FileChooser(page,{multiple:true,id:'test'})};
const changes={S04:'仅同一已配对客户端与有效任务令牌。',S05:'旧入口发出弃用提示。',S06:'只认领经人批准的现有任务，不认领个人空间。',S07:'复用认领流程；不能强制夺取。',S12:'仅已批准任务、指定用户标签和当前文档的只读授权；换页、换人或撤销即失效。',S19:'调用抛出 RAW_PROTOCOL_DISABLED。',S23:'应用级页面 ID，并非原生调试目标。',S26:'基于语义 DOM；不是平台原生 AX 树。',S27:'返回本机受控工件回执，禁采受保护页面。',S28:'返回去除查询参数、片段与敏感长路径后的 URL。',S29:'按清洗后的页面地址判断。',S32:'去掉查询参数及片段。',S34:'使用者从 Windows 对话框选择保存位置。',S35:'返回 open-ego://artifact/ 句柄，不返回绝对路径。',S42:'仅普通信息框；确认请求由人决定。',S43:'仅普通信息框；确认请求由人决定。',S44:'只执行固定提取器，不接受代码。',S45:'只接受 visible/hidden/text/enabled。',S46:'从已加载文档读取表格、文本、链接，不发任意请求。',S47:'调用抛出 RAW_PROTOCOL_DISABLED。',S50:'受限的近期页面事件，不是原生协议。',S59:'只接收来源和页绑定的单次授权令牌。',S62:'只接收用户选择文件发放的短时令牌。',S74:'显式传入文字，不读写系统剪贴板。'};
const contracts=json('sdk-contract');
assert.equal(contracts.status,'passed');assert.equal(contracts.rows.length,79);
const api=rows('sdk-coverage',79).map((r,i)=>{
 const tested=contracts.rows[i];assert.equal(tested.id,r.编号);assert.equal(tested.name,r.名称);
 assert.ok(tested.kind&&tested.evidence);
 const n=r.编号,name=r.名称,admin=n.startsWith('D'),parts=name.split('.');
 let value=Object.hasOwn(objects,parts[0])?objects[parts.shift()]:client;
 for(const part of parts)value=value?.[part];
 if(admin)assert.equal(value,undefined);else assert.notEqual(value,undefined,name);
 const blocked=['S19','S47'].includes(n);if(blocked)assert.throws(()=>name.startsWith('Page')?page.cdp():task.cdp(),{code:'RAW_PROTOCOL_DISABLED'});
 const note=admin?'未开放管理接口，未对系统网络配置做修改。':changes[n]||(Number(n.slice(1))>=64?'仅目标页内的受限事件，非系统级输入。':r.拟实现边界);
 return {编号:n,入口:name,接口状态:admin?'未提供':blocked?'显式拒绝':changes[n]||Number(n.slice(1))>=64?'限定实现':'已提供入口',检查:tested.kind,实测:tested.evidence,边界:note,参考场景:r.验收用例,参考定义:r.来源行链接};
});
const unit=json('unit'),engine=json('engine-e2e'),ui=json('ui-e2e'),dpi=json('dpi'),profiles=json('profiles'),quick=json('load-quick'),release=json('package-win');
const soak=exists('reports/load-soak.json')?json('load-soak'):null;
const transfer=json('vault-transfer');assert.equal(transfer.status,'passed');assert.deepEqual(transfer.transferred,[2,1,1]);
assert.equal(transfer.source,fileHash(full('tests/vault-transfer.cjs')));
const proof=require('./inputs.cjs').verify(),focus=json('focus'),cold=exists('reports/host-health.json')?json('host-health'):null;
const motion=json('motion'),interaction=json('interaction-checks'),prefs=json('preferences'),software=json('ui-software'),inventory=json('components');
assert.deepEqual(unit.inputs,proof.inputs);
for(const entry of [contracts,motion,interaction,prefs,software,inventory,engine,ui,profiles,dpi,transfer]){
 assert.equal(entry.build,proof.manifest,'Stale evidence: run the matching validation suite');
}
assert.ok(motion.status==='passed'&&motion.tests.length===5&&motion.tests.every(t=>t.pass));
for(const report of [interaction,prefs])assert.ok(report.status==='passed'&&report.total>0&&report.total===report.tests.length&&report.tests.every(t=>t.pass));
assert.ok(software.softwareRendering&&!ui.softwareRendering&&software.total===ui.total&&software.passed===software.total&&software.tests.every(t=>t.pass));
assert.ok(software.screenshots.every(file=>exists('reports/ui-software/'+file+'.png'))&&exists('reports/first-run.png'));
assert.equal(inventory.status,'passed');assert.equal(inventory.package.portableSha256,release.archiveSha256);
assert.equal(inventory.package.files,release.files);
for(const suite of [ui,software]){
 const handback=suite.tests.find(t=>t.name.startsWith('UI04 '))?.evidence;
 assert.ok(handback?.blockedPrematureReturn&&handback.expiredNoticeCleared&&handback.noticeGapDip>=0);
 assert.ok(handback.sameSpace&&handback.sameTab&&handback.sameNativePage&&handback.reobserved);
}
const supplemental=require('./supplement.cjs'),accessibility=supplemental.access(),maintenance=supplemental.maintenance(release);
if(maintenance.status!=='isolated-only')mapped.find(x=>x.编号==='F52').交付说明与差距='当前只验证完整便携目录和组件摘要；缺第二套可演练的完整构建。';
const windows=require('./extended.cjs').validate(proof.manifest);
const evidenceIDs=new Set(require('./extended.cjs').rows.flatMap(([,,,prefix,start,count])=>Array.from({length:count},(_,i)=>prefix+String(i+start).padStart(2,'0'))));
for(const item of mapped)for(const key of item.本地证据标识.split(' ')){
 if(/^[WRGH][0-9]+$/.test(key))assert.ok(evidenceIDs.has(key),'Unknown Windows evidence: '+key);
}
const latest=exists('reports/load-aligned.json')?json('load-aligned'):null;
const activeSoak=latest?.build===proof.manifest?latest:null;
assert.equal(quick.build,proof.manifest);assert.equal(focus.build,proof.manifest);
assert.ok(focus.status==='passed'&&focus.rounds===100&&focus.navigations===200&&focus.popupCount===200&&focus.minimizeRestore===10);
assert.ok(!focus.applicationFocusChanges&&!focus.personalInputBlurs&&!focus.clipboardCalls&&!focus.orphanViews&&!focus.pendingQueues);
assert.equal(engine.fixture.lostReceiptWrites,1);assert.ok(engine.fixture.transportAttempts>=1);
if(activeSoak?.status==='passed'){
 assert.deepEqual(activeSoak.inputs,proof.inputs);
 assert.ok(activeSoak.durationMs>=3600000&&activeSoak.finalViews===0&&activeSoak.finalTracked===0);
 assert.equal(activeSoak.rounds,100);assert.equal(activeSoak.cycles,30);assert.equal(activeSoak.invalidRefs,100);
 assert.ok(activeSoak.heartbeats.length>=200&&activeSoak.heartbeats.every(x=>!x.queueDepth&&x.views===5));
 assert.deepEqual(activeSoak.measurements.map(x=>x.concurrency),[1,2,4]);
 assert.ok(activeSoak.measurements.every(x=>x.samples.length===30&&x.samples.every(s=>Number.isFinite(s.cpuPercent)&&s.workingSetMiB>0&&s.ms>0)));
 assert.ok(!activeSoak.focusChanges&&!activeSoak.domBlur&&!activeSoak.clipboardCalls);
}
if(activeSoak?.status!=='passed'){
 const feature=mapped.find(x=>x.编号==='F53');
 feature.实施状态='部分实现';feature.交付说明与差距='限额、快测与回收已测。当前构建摘要没有已完成的 60 分钟试验，不以旧报告替代。';
}
if(matrix.tests.find(x=>x[0]==='25')?.[1]==='V'&&activeSoak?.status!=='passed'){
 const row=cases.find(x=>x.编号==='T25');row.验收状态='部分验证';row.证据='unit.json load-quick.json';row.实测或判断='快测与队列覆盖通过；当前摘要尚无完成的 60 分钟耐久证据。';
}
for(const r of [unit,engine,ui]){assert.ok(r.total>0&&r.total===r.passed&&r.tests.every(t=>t.pass===true),'Reported suite has failures.');}
assert.ok(dpi.rows.length===4&&dpi.rows.every(x=>x.sizes.every(s=>!s.overflow)));
assert.ok(profiles.after.autoActions===0&&profiles.after.secondary==='fresh'&&profiles.after.primary==='confirmed');
assert.equal(quick.status,'passed');assert.ok(!quick.focusChanges&&!quick.finalViews&&!quick.finalTracked);
assert.ok(ui.screenshots.every(file=>exists('reports/ui/'+file+'.png')));
const matched=release.tag.endsWith('-'+fileHash(full('dist/manifest.json')).slice(0,10));
const summary={at:new Date().toISOString(),version:require('../package.json').version,release:release.tag,releaseMatchesBuild:matched,
 warnings:['统计的是项目定义的实现边界，非官方产品等价性证明。','逐接口本地合约不代表上游参数和返回完全兼容。','load-aligned 才是本批候选；旧版失败样本单独保留。未安装官方对照客户端，不声明逐像素一致。'],
 features:counts(mapped,'实施状态'),sdk:counts(api,'接口状态'),scenarios:counts(cases,'验收状态'),
 suites:{unit:[unit.passed,unit.total],engine:[engine.passed,engine.total],windowsUI:[ui.passed,ui.total],dpi:dpi.rows.map(x=>x.dpr),boundary:boundary.files.length,screens:ui.screenshots.length},
 quick:{rounds:quick.rounds,focusChanges:quick.focusChanges,invalidRefs:quick.invalidRefs,cycles:quick.cycles,finalViews:quick.finalViews,latency:quick.measurements.map(({concurrency,p50,p95,maxMiB})=>({concurrency,p50,p95,maxMiB}))},
 build:proof.manifest,inputs:proof.inputs,transport:{attempts:engine.fixture.transportAttempts,writes:engine.fixture.lostReceiptWrites},
 extra:{windows,accessibility,maintenance,hostProtocol:supplemental.hosts(),vaultTransfer:{processes:transfer.stages.length,revisions:transfer.stages.map(s=>s.revision)},motion:[motion.tests.filter(t=>t.pass).length,motion.tests.length],interaction:[interaction.passed,interaction.total],preferences:[prefs.tests.filter(t=>t.pass).length,prefs.total],software:[software.passed,software.total],softwareStartupMs:software.windowReadyMs,contract:contracts.counts,componentInventory:inventory.counts},
 desktop:{windowReadyMs:ui.windowReadyMs,softwareRendering:ui.softwareRendering,focusRounds:focus.rounds,popups:focus.popupCount,blurs:focus.personalInputBlurs,restores:focus.minimizeRestore},
 hostDiagnostic:cold&&{status:cold.status,sampleFirstNavigationMs:cold.events.find(x=>x.event==='did-navigate')?.ms},
 releaseSoak:activeSoak&&{recoveries:activeSoak.recoveries,maxDelayMs:activeSoak.maxDelayMs,status:activeSoak.status,heartbeats:activeSoak.heartbeats.length,durationMs:activeSoak.durationMs,finalViews:activeSoak.finalViews,finalTracked:activeSoak.finalTracked},
 firstSoak:soak&&{status:soak.status,heartbeats:soak.heartbeats.length,durationMs:soak.durationMs,finalViews:soak.finalViews,finalTracked:soak.finalTracked}};
csv('features.csv',mapped);csv('sdk.csv',api);csv('tests.csv',cases);write('summary.json',summary);
require('./report.cjs').render({summary,release,features:mapped,api,cases,ui:{...ui,screenshots:[...ui.screenshots,...windows.screenshots]},folder});
console.log(JSON.stringify(summary,null,2));
if(!doctor.ready||!matched||cases.some(c=>c.验收状态==='缺少证据')||[soak,activeSoak].some(v=>['failed','timeout'].includes(v?.status)))process.exitCode=1;