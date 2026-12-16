'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const {root,dev,env}=require('./runtime.cjs'),{probeCloak}=require('../engines/cloak/eligibility.cjs');
const commit=probeCloak().wrapperCommit,dir=path.join(root,'CloakBrowser'),src=path.join(dir,'js');
const git=(...args)=>{const result=spawnSync('git',['-C',dir,...args],{encoding:'utf8',windowsHide:true});if(result.status!==0)throw Error('git checkout required');return result.stdout.trim()};
if(git('rev-parse','HEAD')!==commit||git('status','--porcelain','--','js'))throw Error('上游检出版本不匹配或存在本地改动；请先人工审核');
const build=fs.mkdtempSync(path.join(dev,'upstream-rebuild-'));const vars=env();vars.TEMP=vars.TMP=path.join(build,'tmp');fs.mkdirSync(vars.TEMP);
delete vars.NODE_PATH;delete vars.CLOAKBROWSER_LICENSE_KEY;
for(const f of ['src','tests','tsconfig.json','vitest.config.ts','package.json','package-lock.json'])fs.cpSync(path.join(src,f),path.join(build,f),{recursive:true,errorOnExist:true,force:false});
function run(exe,args){const r=spawnSync(exe,args,{cwd:build,env:vars,stdio:'inherit',windowsHide:true});if(r.status!==0)throw Error('编译或测试失败')}
run(process.execPath,[process.env.npm_execpath||path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js'),'ci','--ignore-scripts','--no-audit','--no-fund','--prefer-offline','--maxsockets=5','--registry=https://registry.npmjs.org']);
const pkg=JSON.parse(fs.readFileSync(path.join(build,'node_modules/typescript/package.json')));
const compiler=path.join(build,'node_modules/typescript',pkg.bin.tsc);
run(process.execPath,[compiler,'-p','tsconfig.json']);
run(process.execPath,['node_modules/vitest/vitest.mjs','run','tests/signature.test.ts','-t','verifySignature|parseChecksums|parseManifestVersion']);
console.log(JSON.stringify({commit,component:'MIT JavaScript wrapper only',build,sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(build,'dist/index.js'))).digest('hex')},null,2));
