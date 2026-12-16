'use strict';
const {worker,scratch}=require('./ui-driver.cjs'),fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {fixture}=require('../fixtures/site.cjs');
(async()=>{
 const server=await fixture(),folder=scratch(),extra={OPEN_EGO_FIXTURE:JSON.stringify(server.origins)};
 try{
  await worker('profile-worker.cjs',['--stage=write'],folder,extra,47);
  await worker('profile-worker.cjs',['--stage=read'],folder,extra);
  const before=JSON.parse(fs.readFileSync(path.join(folder,'before.json'),'utf8')),after=JSON.parse(fs.readFileSync(path.join(folder,'after.json'),'utf8'));
  a.equal(before.themeInstalledDisabled,true);a.deepEqual(after.themeUpgrade,{enabledAfterRestart:true,oldVersion:'1.0',newVersion:'1.1',replacementRequiresActivation:true,removed:true,secondaryUntouched:true});
  a.equal(after.primary,'confirmed');a.equal(after.secondary,'fresh');a.equal(after.guest,'fresh');a.equal(after.marker,'saved');a.equal(after.receipt,'OUTCOME_UNKNOWN');a.equal(after.autoActions,0);a.equal(server.stats.manualChecks,1);
  const reports=path.join(__dirname,'../reports');fs.mkdirSync(reports,{recursive:true});fs.writeFileSync(path.join(reports,'profiles.json'),JSON.stringify({build:require('../tools/inputs.cjs').verify().manifest,finished:new Date().toISOString(),before,after,manualConfirmations:server.stats.manualChecks},null,2));console.log('PROFILE RESTART PASS',after);
 }finally{server.close()}
 await require('./vault-transfer.cjs').run();
})().catch(e=>{console.error(e);process.exitCode=1});
