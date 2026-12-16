'use strict';
// Windows x64 only. Keep all dependency writes in a product-owned directory.
// No global install, npm lifecycle scripts, background browser downloads or user settings.
const fs = require('node:fs'), path = require('node:path'), {spawnSync} = require('node:child_process');
const {runtime,root,env,home,dev,dependency} = require('./runtime.cjs');
const {fileHash} = require('../packages/storage/releases.cjs');
const meta = require('../package.json');
const min = 2 * 1024 ** 3, stat = fs.statfsSync(home), source=fs.statfsSync(root);
if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('当前仅验证 Windows x64');
const [major,minor]=process.versions.node.split('.').map(Number);
if (major<22 || (major===22&&minor<13)) throw Error('需要 Node 22.13+');
if (stat.bavail * stat.bsize < min || source.bavail*source.bsize<64*1024**2) throw Error('用户数据盘至少需要 2 GiB，源码盘至少需要 64 MiB 余量');
for(const dir of [dev,runtime,path.join(runtime,'node_modules')]){
 if(fs.existsSync(dir)&&(!fs.lstatSync(dir).isDirectory()||fs.lstatSync(dir).isSymbolicLink()))throw Error('依赖目录存在重定向，请人工核对。');
}
function run(exe,args,cwd=runtime) {
 const r = spawnSync(exe,args,{env:env(),stdio:'inherit',cwd,windowsHide:true});
 if (r.error || r.status) throw r.error || Error('依赖准备失败，未更改其他安装。');
}
const dependenciesMatch=()=>Object.entries(meta.dependencies).every(([name,expected])=>{
 const file=path.join(runtime,'node_modules',name,'package.json');
 return fs.existsSync(file)&&JSON.parse(fs.readFileSync(file,'utf8')).version===expected;
});
fs.mkdirSync(runtime,{recursive:true});
if(!dependenciesMatch()){
 if(fs.existsSync(path.join(runtime,'node_modules')))throw Error('构建目录已有其他版本，未覆盖。请先关掉 Open Ego，将 '+runtime+' 备份后重试。');
 const manifest=path.join(runtime,'package.json');
 if(fs.existsSync(manifest))throw Error('构建目录存在未完成的安装。请将 '+runtime+' 备份后重试。');
 fs.copyFileSync(path.join(root,'package-lock.json'),path.join(runtime,'package-lock.json'),fs.constants.COPYFILE_EXCL);
 fs.copyFileSync(path.join(root,'package.json'),manifest,fs.constants.COPYFILE_EXCL);
 const npm = process.env.npm_execpath || path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
 run(process.execPath,[npm,'ci','--ignore-scripts','--no-audit','--no-fund','--prefer-offline','--maxsockets=4','--fetch-retries=2','--registry=https://registry.npmjs.org']);
 if(!dependenciesMatch())throw Error('依赖版本未达到锁文件要求。');
}
const version=meta.dependencies.electron, name='electron-v'+version+'-win32-x64.zip';
const hash='911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82';
const pkg=path.join(runtime,'node_modules/electron'),zip=path.join(runtime,name),target=path.join(pkg,'dist');
if(JSON.parse(fs.readFileSync(path.join(pkg,'checksums.json'),'utf8'))[name]!==hash)throw Error('Electron 哈希与锁定版本不一致。');
if(!fs.existsSync(path.join(target,'electron.exe'))){
 if(fs.existsSync(target))throw Error('发现不完整的引擎目录，未覆盖。请先备份 '+runtime);
 if(!fs.existsSync(zip)){
  const partial=zip+'.'+require('node:crypto').randomUUID()+'.part';
  run('curl.exe',['-q','--fail','--location','--proto','=https','--proto-redir','=https','--retry','2','--connect-timeout','30','--max-time','900','--output',partial,'https://github.com/electron/electron/releases/download/v'+version+'/'+name]);
  if(fileHash(partial)!==hash)throw Error('Electron 存档校验失败，拒绝解压。');
  fs.renameSync(partial,zip);
 }
 if(fileHash(zip)!==hash)throw Error('Electron 存档损坏，拒绝解压。');
 fs.mkdirSync(target);run('tar.exe',['-xf',zip,'-C',target]);
}
const entry=path.join(pkg,'path.txt');
if(!fs.existsSync(entry))fs.writeFileSync(entry,'electron.exe',{flag:'wx'});
if(fs.readFileSync(entry,'utf8').trim()!=='electron.exe'||!fs.existsSync(dependency('electron')))throw Error('引擎路径异常。');
console.log('Ready:',meta.name,meta.version,'/ Electron',version,'· npm 依赖已锁定');