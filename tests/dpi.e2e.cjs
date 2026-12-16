'use strict';
const {worker}=require('./ui-driver.cjs'),fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
(async()=>{
 const rows=[];
 for(const scale of [1,1.25,1.5,2]){
  const folder=await worker('dpi-worker.cjs',['--demo','--qa','--force-device-scale-factor='+scale]);
  const result=JSON.parse(fs.readFileSync(path.join(folder,'dpi.json'),'utf8'));a.ok(Math.abs(result.dpr-scale)<.02);rows.push(result);
 }
 const dir=path.join(__dirname,'../reports');fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'dpi.json'),JSON.stringify({build:require('../tools/inputs.cjs').verify().manifest,finished:new Date().toISOString(),rows},null,2));
 console.log('DPI checks:',rows.length);
})().catch(e=>{console.error(e.message);process.exitCode=1});
