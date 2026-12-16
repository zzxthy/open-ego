'use strict';
// A test vector encoder, not an application export API. Produce one literal
// block, or one repeated title encoded as a genuine overlapping LZ4 match.
const a=require('node:assert/strict');
function sample(url,mark='A'.repeat(520)){
 return {root:'placesRoot',type:'text/x-moz-place-container',guid:'root________',children:[
  {title:'Firefox 书签栏',children:[{title:'学习',children:[
   {type:'text/x-moz-place',uri:url,title:'压缩书签',dateAdded:1734202500000000},
   {type:'text/x-moz-place',uri:url,title:'重复'},
   {type:'text/x-moz-place-separator'},
  ]}]}],testRun:mark,suffix:'end-of-sample'};
}
function asBlock(input,match=false){
 const data=Buffer.isBuffer(input)?input:Buffer.from(JSON.stringify(input));
 const header=Buffer.alloc(12);header.write('mozLz40','ascii');header.writeUInt32LE(data.length,8);
 const field=n=>n<15?[]:[...new Array(Math.floor((n-15)/255)).fill(255),(n-15)%255];
 const part=(lit,m=0)=>Buffer.concat([Buffer.from([Math.min(15,lit.length)*16+Math.min(m,15),...field(lit.length)]),lit]);
 if(!match)return Buffer.concat([header,part(data)]);
 const pos=data.indexOf('A'.repeat(520));a.ok(pos>0&&pos<data.length-532);
 return Buffer.concat([header,part(data.subarray(0,pos+1),515),Buffer.from([1,0,...field(515)]),part(data.subarray(pos+520))]);
}
module.exports={sample,asBlock};
