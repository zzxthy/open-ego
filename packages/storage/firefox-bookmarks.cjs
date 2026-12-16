'use strict';
// Accept only an explicitly selected Firefox *bookmarks* export. Never scan
// another browser's profile. No ZIP, session restore or generic LZ4 API.
const {check,fault}=require('../policy/index.cjs');
const {TextDecoder}=require('node:util');
const max=4*1024*1024;
const magic=Buffer.from('mozLz40\0','ascii');
const bad='BAD_FIREFOX_BOOKMARKS';
function bookmarkBackup(bytes){
 check(Buffer.isBuffer(bytes)&&bytes.length>=13&&bytes.length<=6*1024*1024&&bytes.subarray(0,8).equals(magic),bad);
 const total=bytes.readUInt32LE(8);
 check(total>0,bad);check(total<=max,'IMPORT_TOO_LARGE');
 const out=Buffer.alloc(total);
 let next=12,written=0;
 // Mozilla IOUtils has one raw LZ4 block. Bound both cursors and lengths
 // before copying. Overlap is part of LZ4 semantics; it is not memmove.
 function length(base){
  if(base<15)return base;
  let n=base;
  for(;;){
   check(next<bytes.length,bad);const b=bytes[next++];n+=b;check(n<=total,bad);
   if(b!==255)return n;
  }
 }
 for(;;){
  check(next<bytes.length,bad);const token=bytes[next++],literals=length(token>>>4);
  check(next+literals<=bytes.length&&written+literals<=total,bad);
  bytes.copy(out,written,next,next+literals);next+=literals;written+=literals;
  if(next===bytes.length){check(written===total&&literals>=Math.min(5,total),bad);break}
  check(next+2<=bytes.length&&written<=total-12,bad);
  const offset=bytes.readUInt16LE(next);next+=2;check(offset>0&&offset<=written,bad);
  const count=length(token&15)+4;check(written+count<=total-5,bad);
  for(let i=0;i<count;i++){out[written]=out[written-offset];written++}
 }
 let text,tree;
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(out);tree=JSON.parse(text)}
 catch{throw fault(bad)}
 check(tree?.root==='placesRoot'&&Array.isArray(tree.children)&&
  (tree.guid===undefined||tree.guid==='root________')&&
  (tree.type===undefined||tree.type==='text/x-moz-place-container')&&
  !['schema','roots','windows','cookies','logins','session'].some(k=>Object.hasOwn(tree,k)),bad);
 return text;
}
function isBackup(name,kind){
 if(!/\.jsonlz4$/i.test(name))return false;
 // Do not read recovery, session or unrelated JSONLZ4 data, even if the
 // picker was set to show all file types.
 check(kind==='bookmark'&&/^bookmarks(?:-[a-z0-9_+=-]{1,150})?\.jsonlz4$/i.test(name),bad);
 return true;
}
module.exports={bookmarkBackup,isBackup};
