'use strict';
const {check,web,shortText,redact,sleep}=require('../policy/index.cjs');
// Pagination is explicit, bounded and read-oriented. No retry of a page turn.
// The first visible column is the declared row key in this workflow.
function tableStep(step){
 const {maxPages,expectedRows,index=0}=step;
 check(Number.isInteger(maxPages)&&maxPages>=1&&maxPages<=10,'INVALID_TABLE_STEP');
 check(Number.isInteger(index)&&index>=0&&index<20,'INVALID_TABLE_STEP');
 check(Number.isInteger(expectedRows)&&expectedRows>=1&&expectedRows<=1000,'INVALID_TABLE_STEP');
 const name=shortText(step.target?.name,40);
 check(step.target?.role==='button'&&/^(?:下一页|下页|next|next page)$/i.test(name),'INVALID_TABLE_STEP');
 const target={role:'button',name};return {op:'pageTables',index,maxPages,expectedRows,target};
}
async function collect(step,page,start){
 const allowed=web(start),safe=async()=>{
  const u=web(await page.url());check(u.origin===allowed.origin&&u.pathname===allowed.pathname,'ORIGIN_CHANGED');
 };
 const seen=new Set(),rows=[],pages=[];let headers=null,previous='';
 for(let i=0;i<step.maxPages;i++){
  const until=Date.now()+5000;let matched,last='';
  while(Date.now()<until){
   await safe();const data=await page.evaluate('tables'),candidate=data[step.index];await safe();
   if(candidate?.rows?.length&&!candidate.busy){
    check(!candidate.truncated&&!candidate.keyIssues,'TABLE_INCOMPLETE');
    const sig=JSON.stringify(candidate.keys);
    if(sig!==previous&&sig===last){matched=candidate;previous=sig;break}
    last=sig;
   }else last='';
   await sleep(75);
  }
  check(matched,'TABLE_UNCHANGED');
  if(!headers)headers=matched.headers;
  check(JSON.stringify(headers)===JSON.stringify(matched.headers),'TABLE_CHANGED');
  for(const [j,row] of matched.rows.entries()){
   const key=matched.keys[j];check(typeof key==='string'&&key&&redact(key,256)===key&&!seen.has(key),'TABLE_KEY_CONFLICT');
   seen.add(key);rows.push(row);
  }
  pages.push({page:i+1,keys:matched.keys,declaredRows:matched.declaredRows,missingRowCount:matched.missingRowCount});
  check(rows.length<=step.expectedRows,'TABLE_COUNT_MISMATCH');
  check(Buffer.byteLength(JSON.stringify(rows))<=512*1024,'TABLE_OUTPUT_LIMIT');
  if(rows.length===step.expectedRows)return {headers,rows,keys:[...seen],pages,verifiedCount:rows.length,expectedRows:step.expectedRows,verification:'distinct visible first-column keys vs user-provided count',databaseCompleteness:'unknown'};
  if(i+1<step.maxPages){await safe();await page.click(step.target)}
 }
 check(false,'TABLE_COUNT_MISMATCH');
}
module.exports={tableStep,collect};