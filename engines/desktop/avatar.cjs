'use strict';
const fs=require('node:fs');
const {nativeImage}=require('electron');
const {check,fault}=require('../../packages/policy/index.cjs');
const maximum=2*1024*1024;
// Limit source dimensions before invoking the image decoder. Native Image
// produces a new, metadata-free PNG; neither source file nor path is persisted.
function dimensions(bytes){
 if(bytes.length<30)throw fault('BAD_PHOTO');
 if(bytes.readUInt32BE(0)===0x89504e47&&bytes.readUInt32BE(4)===0x0d0a1a0a&&bytes.toString('ascii',12,16)==='IHDR')
  return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
 if(bytes.readUInt16BE(0)===0xffd8){
  for(let pos=2;pos+10<bytes.length;){
   if(bytes[pos++]!==0xff)break;
   while(pos<bytes.length&&bytes[pos]===0xff)pos++;
   const marker=bytes[pos++];if(pos+8>bytes.length)break;
   const length=bytes.readUInt16BE(pos);if(length<2||pos+length>bytes.length)break;
   if([0xc0,0xc1,0xc2].includes(marker)&&length>=8)return [bytes.readUInt16BE(pos+5),bytes.readUInt16BE(pos+3)];
   if(marker===0xda||marker===0xd9)break;pos+=length;
  }
 }
 if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'){
  const codec=bytes.toString('ascii',12,16);
  if(codec==='VP8X'&&!(bytes[20]&2))return [bytes.readUIntLE(24,3)+1,bytes.readUIntLE(27,3)+1];
  if(codec==='VP8 ')return [bytes.readUInt16LE(26)&0x3fff,bytes.readUInt16LE(28)&0x3fff];
  if(codec==='VP8L'&&bytes[20]===0x2f){const v=bytes.readUInt32LE(21);return [(v&16383)+1,((v>>14)&16383)+1]}
 }
 throw fault('BAD_PHOTO');
}
function encodePhoto(bytes){
 check(Buffer.isBuffer(bytes)&&bytes.length<=maximum,'BAD_PHOTO');
 const [width,height]=dimensions(bytes);check(width>0&&height>0&&width<=4096&&height<=4096,'BAD_PHOTO');
 const image=nativeImage.createFromBuffer(bytes),size=image.getSize();
 check(!image.isEmpty()&&size.width>0&&size.height>0&&size.width<=4096&&size.height<=4096,'BAD_PHOTO');
 const side=Math.min(size.width,size.height);
 const photo=image.crop({width:side,height:side,x:Math.floor((size.width-side)/2),y:Math.floor((size.height-side)/2)})
  .resize({width:72,height:72,quality:'best'}).toPNG();
 check(photo.length>0&&photo.length<=28000,'BAD_PHOTO');return 'data:image/png;base64,'+photo.toString('base64');
}
function readPhoto(file){
 const stat=fs.lstatSync(file);check(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=maximum,'BAD_PHOTO');
 return encodePhoto(fs.readFileSync(file));
}
module.exports={readPhoto,encodePhoto,dimensions};
