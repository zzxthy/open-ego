'use strict';
// Read user-selected exported TEXT only. No browser database, process,
// session file, password material, native keyring or remote fetch is used.
const {fault,check,redact}=require('../policy/index.cjs');
const LIMIT=5000,MAX_DEPTH=16;
function folder(value){
 const list=Array.isArray(value)?value:String(value||'').split(' › ');
 return list.slice(0,MAX_DEPTH).map(x=>redact(String(x??''),48).replace(/[\/\\›]/g,'·')).filter(Boolean).join(' › ').slice(0,384);
}
function timestamp(value,source){
 const num=Number(value);if(!Number.isFinite(num))return;
 const ms=source==='chromium'?num/1000-11644473600000:source==='firefox'||source==='takeout'?num/1000:source==='netscape'?num*1000:num;
 if(ms>=315532800000&&ms<=Date.now()+60000)return Math.min(Date.now(),Math.round(ms));
}
function entities(text){
 return text.replace(/&(amp|quot|lt|gt|apos|nbsp|#x[0-9a-f]{1,6}|#\d{1,7});/gi,(_,v)=>{
  if(v[0]!=='#')return {amp:'&',quot:'"',lt:'<',gt:'>',apos:"'",nbsp:' '}[v.toLowerCase()];
  const n=v[1].toLowerCase()==='x'?parseInt(v.slice(2),16):+v.slice(1);
  return n>0&&n<=0x10ffff&&(n<0xd800||n>0xdfff)?String.fromCodePoint(n):'�'
 });
}
function listing(){
 const items=[];let visited=0;
 return {items,step(depth){
  check(depth<=MAX_DEPTH&&++visited<=20000,'IMPORT_SIZE')
 },add(url,title,path,date,format){
  check(items.length<LIMIT,'IMPORT_SIZE');
  items.push({url,title:typeof title==='string'?title:'',folder:folder(path),ts:timestamp(date,format)});
 }};
}
function parseJSON(data,kind){
 const list=listing();
 if(kind==='history'){
  const takeout=!!data?.['Browser History'],items=takeout?data['Browser History']:data?.history||data;
  check(Array.isArray(items),'BAD_IMPORT');
  for(const e of items)list.add(e?.url,e?.title,'',takeout?e?.time_usec:e?.ts,takeout?'takeout':'local');
  return {format:takeout?'Chromium 浏览历史导出':'历史记录 JSON',items:list.items};
 }
 let format='JSON';
 const walk=(e,path,depth,source)=>{
  list.step(depth);
  if(Array.isArray(e?.children)){
   const name=e.name||e.title,next=name&&typeof name==='string'?[...path,name]:path;
   for(const child of e.children)walk(child,next,depth+1,source);
   return;
  }
  list.add(e?.url??e?.uri,e?.title??e?.name,path.length?path:e?.folder,source==='chromium'?e?.date_added:source==='firefox'?e?.dateAdded:e?.ts,source);
 };
 if(data?.roots&&typeof data.roots==='object'){
  format='Chromium 书签';for(const root of Object.values(data.roots))walk(root,[],0,'chromium');
 }else if(Array.isArray(data?.children)){
  format='Firefox 书签';for(const node of data.children)walk(node,[],0,'firefox');
 }else{
  const rows=Array.isArray(data)?data:data?.bookmarks;check(Array.isArray(rows),'BAD_IMPORT');
  for(const item of rows)walk(item,[],0,'local');
 }
 return {format,items:list.items};
}
function parseHTML(text){
 const list=listing(),stack=[];
 // A bounded tokeniser, not a document parser. It never instantiates markup,
 // runs JS, follows URLs or decodes embedded objects/icons.
 let next='',ignore='',at=0,open=null;
 const tag=/<(\/?)([A-Za-z][A-Za-z0-9:-]{0,32})(?=[\s>])[^<>]{0,65534}>/g;
 for(const match of text.matchAll(tag)){
  const [raw,closing,name]=match,key=name.toLowerCase();
  if(ignore){if(closing&&key===ignore)ignore='';at=match.index+raw.length;continue}
  if(!closing&&['script','style','template'].includes(key)){ignore=key;open=null;continue}
  if(open&&match.index>at&&open.title.length<1024)open.title+=text.slice(at,Math.min(at+1024,match.index));
  at=match.index+raw.length;
  if(key==='dl'){
   if(closing)stack.pop();else{list.step(stack.length);stack.push(next);next=''}
  }
  if(!['h3','a'].includes(key))continue;
  if(!closing){list.step(stack.length);open={key,tag:raw,title:''};continue}
  if(!open||key!==open.key)continue;
  const title=entities(open.title.trim());
  if(key==='h3')next=title;
  else{
   const read=key=>{
    const m=new RegExp('\\s'+key+'\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27|([^\\s>]+))','i').exec(open.tag);
    return m?entities(m[1]??m[2]??m[3]):undefined;
   };
   list.add(read('href'),title,stack,read('add_date'),'netscape');
  }
  open=null;
 }
 return {items:list.items,format:'Netscape HTML'};
}
function parse(text,kind){
 check(typeof text==='string'&&Buffer.byteLength(text)<=4*1024*1024,'IMPORT_TOO_LARGE');
 if(/^[\[{]/.test(text.trim())){
  let data;try{data=JSON.parse(text)}catch{throw fault('BAD_IMPORT')}
  if(data?.schema){check(kind==='bookmark','BAD_IMPORT');return {portable:data}}
  return parseJSON(data,kind);
 }
 check(kind==='bookmark','BAD_IMPORT');return parseHTML(text);
}
module.exports={parse,folder,timestamp};
