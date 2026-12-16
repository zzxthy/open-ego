'use strict';
const {worker,scratch}=require('./ui-driver.cjs'),fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const verify=require('../tools/inputs.cjs').verify,dir=scratch(),file=path.join(__dirname,'../reports/extensions-e2e.json');
const report={status:'running',build:verify().manifest,started:new Date().toISOString(),tests:[],scope:'Real persistent Chromium sessions, first-party CSS-only extension, marked loopback articles and synthetic profiles; no extension store access.'};
const save=()=>fs.writeFileSync(file,JSON.stringify(report,null,2));
(async()=>{
 save();
 for(const stage of ['write','read']){
  await worker('extension-worker.cjs',['--demo','--qa','--stage='+stage],dir);
  const row=JSON.parse(fs.readFileSync(path.join(dir,'extension-'+stage+'.json'),'utf8'));
  a.equal(row.stage,stage);a.ok(row.tests.every(x=>x.pass));report.tests.push(...row.tests);save();
 }
 a.equal(report.tests.length,3);a.equal(report.build,verify().manifest);report.completed=new Date().toISOString();
 report.total=report.passed=report.tests.length;report.status='passed';save();
})().catch(e=>{console.error(e);report.status='failed';save();process.exitCode=1});
