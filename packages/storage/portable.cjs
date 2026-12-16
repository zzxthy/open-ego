'use strict';
// A portable profile is deliberately a data exchange format, not a browser
// database. Only user-visible bookmarks, reading items and appearance migrate.
const {id,check,digest}=require('../policy/index.cjs');
const schema='open-ego/portable/2';
const keys={
 theme:x=>['system','light','dark'].includes(x),
 vertical:x=>typeof x==='boolean', motion:x=>typeof x==='boolean',
 bookmarksBar:x=>typeof x==='boolean',highContrast:x=>typeof x==='boolean',
 zoom:x=>Number.isFinite(x)&&x>=.5&&x<=2,
 search:x=>['bing','baidu','google','duckduckgo'].includes(x),lastTab:x=>['overview','window','blank'].includes(x)
};
function build(store,profile){
 const current=store.profileList.find(x=>x.id===profile);check(current,'PROFILE_NOT_FOUND');
 const rows=kind=>{
  check(store.db.prepare('SELECT COUNT(*) AS n FROM pages WHERE kind=? AND profile=?').get(kind,profile).n<=5000,'EXPORT_TOO_LARGE');
  return store.list(kind,profile,'',5000).map(({url,title,ts,folder})=>({url,title,ts,...(folder?{folder}:{})}));
 };
 const data={schema,profile:{name:current.name,avatar:current.avatar,color:current.color},
  bookmarks:rows('bookmark'),reading:rows('reading'),settings:Object.fromEntries(Object.keys(keys).map(k=>[k,store.prefs[k]]))};
 check(Buffer.byteLength(JSON.stringify(data,null,2))<=4*1024*1024,'EXPORT_TOO_LARGE');
 return data;
}
function preview(store,data,profile){
 check(data.schema===schema&&Array.isArray(data.bookmarks)&&Array.isArray(data.reading),'BAD_IMPORT');
 const parse=(items,kind)=>items.length?store.importPreview(JSON.stringify(items),profile,kind):{items:[],dropped:0};
 const favorites=parse(data.bookmarks,'bookmark'),reading=parse(data.reading,'reading'),changes=[];
 for(const [key,validate] of Object.entries(keys)){
  const value=data.settings?.[key];
  if(validate(value)&&value!==store.prefs[key])changes.push({key,before:store.prefs[key],after:value});
 }
 return {portable:true,items:favorites.items,reading:reading.items,changes,dropped:favorites.dropped+reading.dropped};
}
function commit(store,preview,profile,options={}){
 check(store.profileList.some(x=>x.id===profile),'PROFILE_NOT_FOUND');
 const batch=id('batch_'),changes=[],next={...store.prefs};
 const markers=store.get('importedAppearance',{});let bookmarks=0,reading=0,history=0;
 const {profileBatch,themeBatch}=preview;let profiles;
 if(profileBatch){
  const before=store.profileList.find(v=>v.id===profile);
  check(profileBatch.after.id===profile&&digest(before)===digest(profileBatch.before),'IMPORT_STALE');
  profiles=store.profileList.map(v=>v.id===profile?profileBatch.after:v);
 }
 if(themeBatch)check(digest(store.get('styles:'+profile,[]))===digest(themeBatch.before),'IMPORT_STALE');
 if(options.appearance===true){
  for(const change of preview.changes||[]){
   const {key,before,after}=change;
   check(Object.hasOwn(keys,key)&&keys[key](after)&&next[key]===before,'IMPORT_STALE');
   next[key]=after;markers[key]=batch;changes.push({key,before,after});
  }
 }
 store.transaction(()=>{
  if(options.bookmarks!==false)for(const row of preview.items)if(store.remember('bookmark',profile,row.url,row.title,batch,row))bookmarks++;
  if(options.reading===true)for(const row of preview.reading||[])if(store.remember('reading',profile,row.url,row.title,batch,row))reading++;
  if(options.history===true&&preview.history?.length){
   check(store.prefs.history,'HISTORY_OFF');
   for(const row of preview.history)if(store.remember('history',profile,row.url,row.title,batch,row))history++;
  }
  if(changes.length){store.set('settings',next);store.set('importedAppearance',markers)}
  if(profiles)store.set('profiles',profiles);
  if(themeBatch)store.set('styles:'+profile,themeBatch.after);
  if(bookmarks+reading+history+changes.length||profiles||themeBatch)store.set('lastBatch:'+profile,{batch,changes,profileBatch,themeBatch});
 });
 if(changes.length)store.prefs=next;if(profiles)store.profileList=profiles;
 return {batch,bookmarks,reading,history,appearance:changes.length,count:bookmarks+reading+history+changes.length};
}
function undo(store,profile){
 const last=store.get('lastBatch:'+profile,null);check(last,'NO_BATCH');
 const {batch,changes,profileBatch,themeBatch}=typeof last==='string'?{batch:last,changes:[]}:last;
 const next={...store.prefs},markers=store.get('importedAppearance',{});let count=0;
 for(const {key,before,after} of changes)if(markers[key]===batch&&next[key]===after&&Object.hasOwn(keys,key)&&keys[key](before)){
  delete markers[key];next[key]=before;count++;
 }
 let profiles;
 if(profileBatch&&digest(store.profileList.find(x=>x.id===profile))===digest(profileBatch.after)&&!store.profileList.some(x=>x.id!==profile&&x.name===profileBatch.before.name))
  profiles=store.profileList.map(v=>v.id===profile?profileBatch.before:v);
 store.transaction(()=>{
  if(count){store.set('settings',next);store.set('importedAppearance',markers)}
  count+=store.db.prepare("DELETE FROM pages WHERE kind IN ('bookmark','reading','history') AND profile=? AND batch=?").run(profile,batch).changes;
  if(profiles){store.set('profiles',profiles);count++}
  if(themeBatch&&digest(store.get('styles:'+profile,[]))===digest(themeBatch.after)){store.set('styles:'+profile,themeBatch.before);count+=themeBatch.after.length-themeBatch.before.length}
  store.set('lastBatch:'+profile,null);
 });
 store.prefs=next;if(profiles)store.profileList=profiles;return count;
}
module.exports={schema,build,preview,commit,undo};