'use strict';
// An opt-in, append-only, encrypted local directory. No network protocol,
// discovery, ambient device account or automatic upload is involved.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {id,digest,check,fault}=require('../policy/index.cjs');
const schema='open-ego/vault/1',max=6*1024*1024;
const filename=revision=>'OpenEgo-'+String(revision).padStart(8,'0')+'.oevault';
function directory(input){
 check(typeof input==='string'&&path.isAbsolute(input)&&!input.startsWith('\\\\')&&!/^\/\//.test(input),'VAULT_PATH');
 const resolved=path.resolve(input);
 check(resolved!==path.parse(resolved).root,'VAULT_PATH');
 try{
  const info=fs.lstatSync(resolved);
  check(info.isDirectory()&&!info.isSymbolicLink()&&fs.realpathSync.native(resolved).toLowerCase()===resolved.toLowerCase(),'VAULT_PATH');
 }catch{throw fault('VAULT_PATH')}
 return resolved;
}
function tip(dir){
 const files=fs.readdirSync(directory(dir));
 const ns=files.filter(v=>/^OpenEgo-\d{8}\.oevault$/i.test(v)).map(v=>Number(v.slice(8,16))).sort((a,b)=>a-b);
 check(ns.length<10000&&ns.every((n,i)=>n===i+1),'VAULT_INCOMPLETE');return ns.length;
}
function read(dir,revision=tip(dir)){
 check(Number.isSafeInteger(revision)&&revision>0&&revision<=9999,'VAULT_MISSING');
 const file=path.join(directory(dir),filename(revision));
 try{
  const stat=fs.lstatSync(file);check(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>30&&stat.size<=max,'VAULT_INVALID');
  const text=fs.readFileSync(file,'utf8'),v=JSON.parse(text);
  check(v.schema===schema&&v.revision===revision&&typeof v.wrapped==='string'&&v.wrapped.length<2048&&
   /^acct_[\w-]{16}$/.test(v.account)&&/^[0-9a-f]{64}$/.test(v.previous),'VAULT_INVALID');
  return {v,hash:digest(text)};
 }catch{throw fault('VAULT_INVALID')}
}
function aad(v){return Buffer.from(JSON.stringify([schema,v.account,v.revision,v.previous,v.wrapped]))}
function decode(record,key){
 try{
  const v=record.v,iv=Buffer.from(v.iv,'base64'),tag=Buffer.from(v.tag,'base64');
  check(iv.length===12&&tag.length===16,'VAULT_INVALID');
  const decipher=crypto.createDecipheriv('aes-256-gcm',key,iv);decipher.setAAD(aad(v));decipher.setAuthTag(tag);
  const value=JSON.parse(Buffer.concat([decipher.update(Buffer.from(v.payload,'base64')),decipher.final()]).toString('utf8'));
  check(value.account===v.account&&value.revision===v.revision&&value.data&&typeof value.data==='object','VAULT_INVALID');return value;
 }catch{throw fault('VAULT_INVALID')}
}
function latest(binding,key){
 const {dir,account}=binding,n=tip(dir);
 check(n>=binding.revision&&binding.revision>0,'VAULT_ROLLBACK');
 check(n-binding.revision<=100,'VAULT_INCOMPLETE');
 let expected=binding.hash,item;
 for(let i=binding.revision;i<=n;i++){
  item=read(dir,i);
  check(item.v.account===account,'VAULT_ACCOUNT');
  check(i===binding.revision?item.hash===expected:item.v.previous===expected,'VAULT_CONFLICT');
  expected=item.hash;
 }
 return {record:item,view:decode(item,key)};
}
function append(dir,key,{account,wrapped,previous=null,label,data}){
 dir=directory(dir);
 const revision=previous?previous.v.revision+1:1;
 check(revision<=9999&&tip(dir)===revision-1,'VAULT_CONFLICT');
 if(previous)check(read(dir,revision-1).hash===previous.hash&&previous.v.account===account,'VAULT_CONFLICT');
 const v={schema,account,revision,wrapped,previous:previous?.hash||'0'.repeat(64)};
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
 cipher.setAAD(aad(v));const dataJSON=JSON.stringify({account,revision,label,data,created:Date.now()});
 const encrypted=Buffer.concat([cipher.update(dataJSON,'utf8'),cipher.final()]);
 v.iv=iv.toString('base64');v.tag=cipher.getAuthTag().toString('base64');v.payload=encrypted.toString('base64');
 const raw=JSON.stringify(v);check(Buffer.byteLength(raw)<=max,'EXPORT_TOO_LARGE');
 // Publish only a completely written file. NTFS hard links fail rather than
 // replace a conflicting revision. No earlier version is removed or rewritten.
 const partial=path.join(dir,'.'+id('oe-')+'.tmp'),target=path.join(dir,filename(revision));
 const fd=fs.openSync(partial,'wx',0o600);const created=fs.fstatSync(fd);
 try{
  try{fs.writeFileSync(fd,raw);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  check(directory(dir)===dir,'VAULT_PATH');
  try{fs.linkSync(partial,target)}catch(e){throw fault(e.code==='EEXIST'?'VAULT_CONFLICT':'VAULT_PATH')}
 }finally{
  try{const stat=fs.lstatSync(partial);if(stat.isFile()&&!stat.isSymbolicLink()&&stat.ino===created.ino&&stat.dev===created.dev)fs.unlinkSync(partial)}catch{}
 }
 const result=read(dir,revision);check(result.hash===digest(raw),'VAULT_CONFLICT');decode(result,key);return result;
}
module.exports={tip,directory,read,decode,latest,append};
