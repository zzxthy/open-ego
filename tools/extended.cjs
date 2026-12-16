'use strict';
// Shared inventory of the Windows delta suites. A title or a count alone is
// never evidence: bind each record to the same runtime, row ids and files.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {root}=require('./runtime.cjs');
const common=(file,flags=' --demo --qa')=>'tests/runtime.cjs tests/'+file+'.cjs'+flags;
const rows=[
 ['Desktop interactions and import',common('desktop-alignment'),'desktop-alignment','W',1,9,
  [['25-switcher','悬停切换','独立浮层、分组与隐私占位'],['26-reopened','重新打开固定页','同一标签标识，重新创建网页视图'],['27-profile-manager','资料管理','独立窗口，仅开放资料管理操作'],['28-migration','迁移前预览','导出文件、资料归属与去重']]],
 ['Local encrypted account',common('vault-worker'),'vault-e2e','W',10,3,
  [['29-sync-data','同步范围','已明确授权的数据类型；没有上传云端'],['30-sync-review','版本冲突','未确认新版本前禁止写入'],['39-library-groups','资料分区','已关联与本地资料分离，锁定时显示 PIN 入口']]],
 ['First-party MV3 extension','tests/extensions.e2e.cjs','extensions-e2e','W',13,3,
  [['31-extension','扩展管理','首方、仅样式、逐资料授权'],['32-reading','阅读效果','仅本机演练文章生效']]],
 ['Local assistance',common('assistance-worker'),'assistance','W',16,3,
  [['33-offline-preview','选区草稿','邮箱与敏感文本在草稿中已遮盖'],['34-offline-result','本机摘录','逐字显示原文，不是生成模型回答']]],
 ['Tab consent and transfer',common('tabs-worker'),'tab-consent','W',19,6,
  [['35-user-page','指定页授权','只读、确认后共享、换页失效'],['36-tab-chrome','彩色标签组','激活阴影与地址栏空白拖动区'],['37-pinned-rail','多行固定标签','窄窗口仍可点到最后一行，方向键后显式激活'],['38-add-or-import','选择资料','只打开目标书签面板，不立即写入']]],
 ['Read recovery and no replay',common('recovery-worker',''),'read-recovery','R',1,11,[]],
 ['Current SDK operations',common('sdk-generation',''),'sdk-current','G',1,4,[]],
 ['Installed hosts, stdio discovery and isolated task status','tests/host-gate.cjs','host-discovery','H',1,2,[]]
];
const gallery=rows.flatMap(r=>r[6]);
const reportFiles=rows.map(r=>r[2]);
function validate(build){
 const summary={},samples={},read=name=>JSON.parse(fs.readFileSync(path.join(root,'reports',name+'.json'),'utf8'));
 for(const [title,,name,prefix,start,count,images] of rows){
  const item=read(name);assert.equal(item.status,'passed',title);assert.equal(item.build,build,'Mismatched build: '+name);
  assert.equal(item.total,count);assert.equal(item.passed,count);assert.equal(item.tests.length,count);
  for(const [i,t] of item.tests.entries()){
   assert.equal(t.pass,true,title);
   const id=prefix+String(start+i).padStart(2,'0');assert.ok(!Object.hasOwn(samples,id));
   if(prefix==='H'){
    assert.equal(t.host,['codex','opencode'][i]);assert.ok(t.discovered&&t.removed);
    assert.match(t.version,/^\d+\.\d+\.\d+$/);samples[id]={host:t.host,version:t.version};
   }else{
    assert.equal(t.name.slice(0,3),id);samples[id]=t.proof||t.evidence;
    assert.ok(samples[id]&&Object.keys(samples[id]).length,'Missing facts for '+id);
   }
  }
  for(const [image] of images){
   const png=fs.readFileSync(path.join(root,'reports','ui',image+'.png'));
   assert.equal(png.readUInt32BE(0),0x89504e47);assert.ok(png.readUInt32BE(16)>=420&&png.readUInt32BE(20)>=300,image);
  }
  summary[name]=[item.passed,item.total];
 }
 assert.ok(samples.W01.hiddenAfterFinish&&samples.W02.protectedPreviewsHidden&&samples.W04.sameTab);
 const migration=samples.W08;
 assert.ok(migration.firefoxJSONLZ4&&migration.fixturePicker&&migration.malformedReplacementDenied&&migration.cancelledReplacementRevoked&&migration.latePickerIgnored);
 assert.deepEqual([migration.compressedImported,migration.compressedDropped,migration.compressedUndone],[1,2,1]);
 assert.ok(samples.W13.sameGuestAndDocument&&[0,1].includes(samples.W13.captureRecoveries));
 assert.ok(samples.W10.dpapi&&samples.W12.preventedBlindWrite&&samples.W14.secondaryInstalled===false&&samples.W15.remaining===0);
 assert.equal(samples.W17.realRightClick,true);assert.equal(samples.W17.injectedEvent,false);assert.equal(samples.W17.sent,0);
 assert.equal(samples.W17.physicalPopupShown,false);assert.equal(samples.W17.source,'webContents.sendInputEvent');
 assert.equal(samples.W17.blockedContexts,5);assert.equal(samples.W17.blockedDrafts,0);
 assert.deepEqual(samples.W17.pointerDOM.map(e=>e.type),['mousedown','mouseup','contextmenu']);
 assert.deepEqual(samples.W17.pointerEvents,[{mainFrame:true,selected:true,editable:false}]);
 assert.ok(samples.W18.noEarlyAction&&samples.W19.revoked&&samples.W19.routeInvalidates&&samples.W20.unsavedEdit&&samples.W20.replayBlocked&&samples.W21.taskDragRefused);
 assert.ok(samples.W22.shadow&&samples.W22.tail==='drag'&&samples.W22.width>0);
 assert.ok(samples.W11.grouped&&samples.W11.correctProfile&&samples.W11.pinButton);
 assert.ok(samples.W23.cases.length===2&&samples.W23.visiblePins===8&&samples.W23.keyboardActivated);
 assert.ok(samples.W24.writes===0&&samples.W24.noEmptyGroup&&samples.W24.selectedSymbol&&samples.W24.correctProfile);
 assert.deepEqual(samples.R01,{attempts:2,verification:2,actions:0});assert.equal(samples.R02.manualPrompt,false);
 assert.equal(samples.R03.owner,'manual');assert.deepEqual(samples.R04,{dispatched:1,counter:1,repeated:false});
 assert.deepEqual(samples.R05,{attempts:1,notices:1,dispatches:0,samePage:true});
 assert.deepEqual(samples.R06,{reads:2,checks:2,gestures:0,firstPageKeys:['LX-1','LX-2','LX-3']});
 assert.deepEqual(samples.R07,{reads:1,checks:2,gestures:0});assert.deepEqual(samples.R08,{reads:1,gestures:0,owner:'manual'});
 assert.deepEqual(samples.R09,{reads:2,checks:2,gestures:0,manualPrompt:false});
 assert.ok(samples.R10.dispatched===1&&samples.R10.counter===1&&samples.R10.elapsed>=3800&&!samples.R10.manualPrompt);
 assert.deepEqual(samples.R11,{received:1,counter:0,manualPrompt:false});
 assert.equal(samples.G02.requestURLs,false);assert.ok(samples.G03.oldDraftIntact&&samples.G04.noFocusChange);
 return {suites:summary,interactionCount:Object.keys(samples).filter(x=>x.startsWith('W')).length,
  rightClickInjected:samples.W17.injectedEvent,hosts:[samples.H01,samples.H02],screenshots:gallery.map(x=>x[0])};
}
module.exports={rows,gallery,reportFiles,validate};
