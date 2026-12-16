'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {id,check,safeName,cleanUrl,fault}=require('../policy/index.cjs');
const sum=file=>new Promise((resolve,reject)=>{const h=createHash('sha256');fs.createReadStream(file).on('data',v=>h.update(v)).on('end',()=>resolve(h.digest('hex'))).on('error',reject)});
class Files{
 constructor(root){
   this.root=path.resolve(root);this.entries=new Map();this.grants=new Map();fs.mkdirSync(this.root,{recursive:true});
 }
 async approve(files,space,page,origin){
  check(Array.isArray(files)&&files.length>0&&files.length<=10,'FILE_COUNT');const result=[];
  for(const f of files){
   const stat=fs.lstatSync(f);check(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=50*1024*1024,'UNSAFE_FILE');
   const token=id('up_');this.grants.set(token,{file:f,hash:await sum(f),space:space.id,page:page.id,origin,epoch:space.epoch,until:Date.now()+120000});
   result.push({token,name:path.basename(f),size:stat.size});
  }return result;
 }
 async resolve(tokens,space,page,origin,multiple){
  check(Array.isArray(tokens)&&tokens.length&&tokens.length<=10&&(multiple||tokens.length===1),'FILE_COUNT');
  const files=[];
  for(const key of tokens){const g=this.grants.get(key);
   check(g&&g.space===space.id&&g.page===page.id&&g.epoch===space.epoch&&g.origin===origin&&g.until>=Date.now(),'FILE_DENIED');
   check(fs.lstatSync(g.file).isFile()&&await sum(g.file)===g.hash,'FILE_CHANGED');files.push(g.file);
  }
  for(const key of tokens)this.grants.delete(key);return files;
 }
 allocate(space,page,file,url='',kind='download'){
  const key=id('file_');const dir=path.join(this.root,key);fs.mkdirSync(dir);
  const name=safeName(file),entry={id:key,page:page.id,label:page.label,space:space.id,name,url:cleanUrl(url),kind,path:path.join(dir,name),status:'progress',size:0,started:Date.now()};this.entries.set(key,entry);return entry;
 }
 public(entry){const {id,page,label,space,name,url,kind,status,size,sha256,started}=entry;return {id,page,label,space,name,url,kind,status,size,sha256,started}}
 async complete(entry){
  const stat=fs.lstatSync(entry.path);check(stat.isFile()&&stat.size>0,'INCOMPLETE_DOWNLOAD');
  if(entry.expected>0)check(entry.expected===stat.size,'INCOMPLETE_DOWNLOAD');
  entry.size=stat.size;entry.sha256=await sum(entry.path);entry.status='completed';delete entry.cancel;return this.public(entry);
 }
 get(key,space,pg){const e=this.entries.get(key);check(e&&e.space===space.id&&(!pg||e.page===pg.id),'FILE_DENIED');return e}
 async save(e,pathTo){check(e.status==='completed','DOWNLOAD_NOT_READY');check((await sum(e.path))===e.sha256,'FILE_CHANGED');
  const {dir,name,ext}=path.parse(pathTo);let dest;
  for(let i=0;i<1000;i++){
   dest=path.join(dir,safeName(name+(i?' ('+i+')':'')+ext));
   try{fs.copyFileSync(e.path,dest,fs.constants.COPYFILE_EXCL);break}catch(err){if(err.code!=='EEXIST'||i===999)throw err}
  }check(await sum(dest)===e.sha256,'FILE_CHANGED');return {name:path.basename(dest),sha256:e.sha256,size:e.size};
 }
 delete(e){
  check(e.status!=='progress'&&this.entries.get(e.id)===e&&path.dirname(e.path)===path.join(this.root,e.id)&&path.dirname(path.dirname(e.path))===this.root,'FILE_DENIED');
  const folder=path.dirname(e.path);
  check(!fs.lstatSync(folder).isSymbolicLink()&&fs.realpathSync(folder)===path.join(fs.realpathSync(this.root),e.id),'FILE_DENIED');
  if(fs.existsSync(e.path)){check(!fs.lstatSync(e.path).isSymbolicLink(),'FILE_DENIED');fs.unlinkSync(e.path)}
  if(!fs.readdirSync(folder).length)fs.rmdirSync(folder);
  e.status='deleted';this.entries.delete(e.id);return true;
 }
}
module.exports={Files};
