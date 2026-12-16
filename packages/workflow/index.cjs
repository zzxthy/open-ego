'use strict';
const {id,shortText,web,check,fault,redact,origin}=require('../policy/index.cjs');
const {tableStep,collect}=require('./table.cjs');
function define(v){
 const name=shortText(v.name,60),url=web(v.url).href;check(name,'NAME_REQUIRED');check(!new URL(url).search&&!new URL(url).hash,'CLEAN_URL_REQUIRED');
 const identity=shortText(v.identity,100);
 check(Array.isArray(v.steps)&&v.steps.length>0&&v.steps.length<=20,'INVALID_STEPS');
 const steps=v.steps.map(step=>{
  if(step.op==='pageTables')return tableStep(step);
  check(['snapshot','title','tables','links','text','wait','click','fill'].includes(step.op),'UNSUPPORTED_STEP');
  const target=step.target&&{role:shortText(step.target.role,32),name:shortText(step.target.name,100)};
  if(['wait','click','fill'].includes(step.op))check(target?.role&&target?.name&&!target.name.startsWith('@'),'SEMANTIC_TARGET_REQUIRED');
  const param=step.op==='fill'?shortText(step.param,40):undefined;
  if(step.op==='fill')check(/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(param)&&!/token|password|pin|cookie|secret/i.test(param),'INVALID_PARAMETER');
  return {op:step.op,target,param};
 });
 return {id:id('wf_'),name,url,identity,steps,updated:Date.now(),origin:origin(url)};
}
async function run(flow,page,parameters={}){
 const results=[];
 for(const step of flow.steps){
  check(origin(await page.url())===flow.origin,'ORIGIN_CHANGED');
  if(step.op==='pageTables')results.push(await collect(step,page,flow.url));
  else if(step.op==='wait')results.push(await page.waitForSelector(step.target,{timeout:5000}));
  else if(step.op==='click')results.push(await page.click(step.target));
  else if(step.op==='fill'){check(Object.hasOwn(parameters,step.param),'MISSING_PARAMETER');results.push(await page.fill(step.target,String(parameters[step.param])))}
  else if(step.op==='snapshot'||step.op==='title')results.push(await page[step.op]());
  else results.push(await page.evaluate(step.op,step.target?{target:step.target}:{}));
 }return results;
}
module.exports={define,run};
