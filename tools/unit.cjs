'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {root}=require('./runtime.cjs');
const tests=fs.readdirSync(path.join(root,'tests')).filter(name=>name.endsWith('.test.cjs')).map(x=>path.join(root,'tests',x));
if(!tests.length)throw Error('No tests discovered');
const r=spawnSync(process.execPath,['--no-warnings','--test','--test-reporter=tap',...tests],{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
if(r.error)throw r.error;const data=r.stdout||'';
const item=name=>Number(data.match(new RegExp('^# '+name+' (\\d+)','m'))?.[1]||0);
const rows=[...data.matchAll(/^(not )?ok \d+ - ([^\r\n]+)/gm)].map(m=>({pass:!m[1],name:m[2]}));
const report={inputs:require('./inputs.cjs').inputs(),finished:new Date().toISOString(),node:process.versions.node,total:item('tests'),passed:item('pass'),failed:item('fail'),skipped:item('skipped'),tests:rows};
const folder=path.join(root,'reports');fs.mkdirSync(folder,{recursive:true});fs.writeFileSync(path.join(folder,'unit.json'),JSON.stringify(report,null,2));
if(r.status||report.failed||!report.total){console.error(data);console.error(r.stderr);process.exitCode=1}
else console.log('Unit tests:',report.passed+'/'+report.total,'passed,',report.skipped,'skipped across',tests.length,'test files');
