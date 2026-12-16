'use strict';
// Internal, unbranded portable build. No installer, network publishing, signing
// identities, arbitrary postinstall scripts or upstream browser binaries.
const {root,dev,runtime,dependency}=require('./runtime.cjs');
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {inventory,fileHash,verifyFolder,switchVersion}=require('../packages/storage/releases.cjs');
const {check}=require('../packages/policy/index.cjs');
const meta=require('../package.json');
check(process.platform==='win32'&&process.arch==='x64','WINDOWS_X64_REQUIRED');
require('./build.cjs');
const build=path.join(root,'dist');const tag=meta.version+'-'+fileHash(path.join(build,'manifest.json')).slice(0,10);
const releases=path.join(dev,'releases'),dock=path.join(releases,tag),stage=path.join(dock,'Open Ego');
fs.mkdirSync(releases,{recursive:true});
const stat=fs.statfsSync(dev);check(stat.bavail*stat.bsize>=2*1024**3,'NOT_ENOUGH_SPACE');
const zip=path.join(dock,'OpenEgo-'+tag+'-win-x64.zip'),record=path.join(dock,'release.json');
let manifest;
if(!fs.existsSync(dock)){
 fs.mkdirSync(dock);const source=path.dirname(dependency('electron'));
 fs.cpSync(source,stage,{recursive:true,errorOnExist:true,force:false,filter:f=>!['default_app.asar','electron.d.ts'].includes(path.basename(f))});
 fs.renameSync(path.join(stage,'electron.exe'),path.join(stage,'Open Ego.exe'));
 const app=path.join(stage,'resources','app');fs.mkdirSync(app,{recursive:true});
 const assets=JSON.parse(fs.readFileSync(path.join(build,'manifest.json')));
 for(const name of [...Object.keys(assets.files),'manifest.json'])fs.copyFileSync(path.join(build,name),path.join(app,name),fs.constants.COPYFILE_EXCL);
 fs.writeFileSync(path.join(app,'package.json'),JSON.stringify({name:'open-ego',productName:'Open Ego',version:meta.version,main:'main.cjs',private:true},null,2),{flag:'wx'});
 const notices=path.join(stage,'licenses');fs.mkdirSync(notices);
 for(const name of ['electron','react','react-dom','scheduler','lucide-react']){
  const dir=path.join(runtime,'node_modules',name);
  const license=fs.readdirSync(dir).find(k=>/^licen[cs]e(?:\..*)?$/i.test(k));check(license,'LICENSE_MISSING');
  fs.copyFileSync(path.join(dir,license),path.join(notices,name+'.txt'));
 }
 fs.writeFileSync(path.join(stage,'Read-me.txt'),'Open Ego '+meta.version+' · 内部使用，未作项目代码签名。\r\nOpen Ego.exe 启动普通浏览器；OpenEgo-Demo.cmd 只访问受控模拟页面。\r\n仅操作你有权访问的站点，安全验证必须人工接管。这里不包含 CloakBrowser 二进制、身份数据或外部客户端。\r\n',{flag:'wx'});
 fs.writeFileSync(path.join(stage,'OpenEgo-Demo.cmd'),'@echo off\r\n"%~dp0Open Ego.exe" --demo\r\n',{flag:'wx'});
 manifest={version:meta.version,tag,built:new Date().toISOString(),engine:'Electron '+meta.dependencies.electron,sourceBuilt:true,projectSigned:false,upstreamBinary:false,files:inventory(stage)};
 fs.writeFileSync(record,JSON.stringify(manifest,null,2),{flag:'wx'});
}else{
 check(fs.existsSync(record),'PARTIAL_RELEASE_REQUIRES_REVIEW');manifest=JSON.parse(fs.readFileSync(record,'utf8'));verifyFolder(stage,manifest);
}
if(!fs.existsSync(zip)){
 const tar=spawnSync('tar.exe',['-a','-c','-f',zip,'Open Ego'],{cwd:dock,windowsHide:true,stdio:'inherit'});check(tar.status===0,'PACKAGE_FAILED');
}
verifyFolder(stage,manifest);
const testDir=path.join(dev,'qa');fs.mkdirSync(testDir,{recursive:true});const qa=fs.mkdtempSync(path.join(testDir,'run-'));
const safeEnv={...process.env,OPEN_EGO_QA_DIR:qa};for(const key of ['NODE_OPTIONS','ELECTRON_RUN_AS_NODE','NODE_PATH','CLOAKBROWSER_LICENSE_KEY'])delete safeEnv[key];
const appTest=spawnSync(path.join(stage,'Open Ego.exe'),['--demo','--qa','--self-test'],{cwd:stage,env:safeEnv,timeout:200000,windowsHide:true,stdio:'inherit'});
check(appTest.status===0&&fs.existsSync(path.join(qa,'self-test.json')),'PACKAGED_APP_FAILED');
const health=JSON.parse(fs.readFileSync(path.join(qa,'self-test.json'),'utf8'));
check(health.renderer&&health.packaged&&health.viewCount===1&&health.version===meta.version,'PACKAGED_APP_FAILED');
const selector=switchVersion(releases,tag,dir=>verifyFolder(path.join(dir,'Open Ego'),manifest));
const result={tag,version:meta.version,selector,build:manifest.built,projectSigned:false,engine:manifest.engine,upstreamBinary:false,files:Object.keys(manifest.files).length,archive:path.basename(zip),archiveBytes:fs.statSync(zip).size,archiveSha256:fileHash(zip),health};
const records=path.join(root,'reports');fs.mkdirSync(records,{recursive:true});fs.writeFileSync(path.join(records,'package-win.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify(result,null,2));console.log('Internal build:',stage);
