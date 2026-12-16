'use strict';
// Test fixture only. A navigation commit is not the same as a loaded page.
// The caller explicitly hands back after this helper returns. No second click,
// re-navigation, corporate site or system pointer is involved.
const assert=require('node:assert/strict');
async function localHandoff({original,state,nativeClick,wait,spaceId}){
 const app=await state(),old=app.spaces.find(s=>s.id===spaceId),before=old.pages.find(p=>p.id===old.active);
 assert.equal(app.current,spaceId);assert.equal(old.status,'manual');
 assert.match(app.base,/^http:\/\/127\.0\.0\.1:\d+$/);
 assert.equal(original.getURL(),app.base+'/verify');
 const native=original.id,tab=old.active,start=Date.now();
 let committed=null,finished=null,completions=0;
 const matches=url=>url===app.base+'/verified';
 const commit=(_event,url)=>{if(matches(url))committed=Date.now()-start};
 const finish=()=>{if(matches(original.getURL())){finished=Date.now()-start;completions++}};
 original.on('did-navigate',commit);original.on('did-finish-load',finish);
 try{
  await nativeClick(original,'#human');
  await wait(async()=>{
   if(finished===null||committed===null||original.isLoadingMainFrame()||!matches(original.getURL()))return false;
   const view=await state(),current=view.spaces.find(s=>s.id===spaceId),page=current?.pages.find(p=>p.id===tab);
   return view.current===spaceId&&current?.active===tab&&current.status==='manual'&&matches(page?.url)&&
    !page.loading&&!page.error&&page.document>before.document;
  },10000);
  assert.equal(completions,1);assert.ok(finished>=committed);assert.equal(original.id,native);
  assert.equal(await original.executeJavaScript("document.readyState"),'complete');
  return {commitMs:committed,finishedMs:finished,observedMs:Date.now()-start,completedLoads:completions,manualBeforeReturn:true,sameNativePage:true};
 }finally{original.removeListener('did-navigate',commit);original.removeListener('did-finish-load',finish)}
}
module.exports={localHandoff};
