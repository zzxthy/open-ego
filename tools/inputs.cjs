'use strict';
// Content-address the app, both adapters, fixtures and public integration
// sources. No paths from the developer's home, checkout metadata or QA state.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {root}=require('./runtime.cjs'),{fileHash}=require('../packages/storage/releases.cjs'),{check}=require('../packages/policy/index.cjs');
function inputs(){
 const list=['package-lock.json','package.json','.gitignore','OpenEgo.cmd','OpenEgo-Demo.cmd','open-ego.cmd'];
 for(const dir of ['apps','engines','packages','fixtures','examples','skills']){
  const src=path.join(root,dir);check(!fs.lstatSync(src).isSymbolicLink(),'LINK_DENIED');
  for(const name of fs.readdirSync(src,{recursive:true})){
   const f=path.join(src,name),st=fs.lstatSync(f);check(!st.isSymbolicLink(),'LINK_DENIED');
   if(st.isFile())list.push(path.relative(root,f).replaceAll('\\','/'));
  }
 }
 const digest=crypto.createHash('sha256');
 for(const f of list.sort()){
  const filename=path.join(root,f);check(fs.realpathSync(filename).startsWith(fs.realpathSync(root)+path.sep),'UNSAFE_PATH');
  digest.update(f+'\t'+fileHash(filename)+'\n');
 }
 return {count:list.length,sha256:digest.digest('hex')};
}
function verify(){
 const file=path.join(root,'dist/manifest.json'),manifest=JSON.parse(fs.readFileSync(file,'utf8')),current=inputs();
 check(manifest.inputs?.sha256===current.sha256&&manifest.inputs?.count===current.count,'SOURCE_CHANGED_REBUILD_REQUIRED');
 for(const [name,hash]of Object.entries(manifest.files)){
  check(name===path.basename(name)&&fileHash(path.join(root,'dist',name))===hash,'OUTPUT_CHANGED_REBUILD_REQUIRED');
 }
 return {manifest:fileHash(file),inputs:current};
}
module.exports={inputs,verify};