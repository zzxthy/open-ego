'use strict';
// Chromium extensions are always installed per persistent session. We ship one
// CSS-only extension that applies to consenting content on a literal loopback
// origin. No script, arbitrary manifest, path, desktop integration or store.
const fs=require('node:fs'),path=require('node:path');
const {check,digest,fault}=require('../../packages/policy/index.cjs');
const versions=['1.0','1.1'];
function assets(version){
 check(versions.includes(version),'EXT_VERSION');
 const manifest={manifest_version:3,name:'Open Ego Local Reader',version,description:'Reading styles for explicitly marked local articles.',
  content_scripts:[{matches:['http://127.0.0.1/*'],css:['reader.css'],run_at:'document_end',all_frames:false}]};
 const css='article[data-open-ego-reader="on"]{--oe-reader-active:'+version+';max-width:69ch!important;margin:2em auto!important;line-height:'+(version==='1.1'?'1.85':'1.7')+'!important;font-size:18px!important;}'+
  (version==='1.1'?'article[data-open-ego-reader="on"] a{text-decoration-thickness:2px!important;text-underline-offset:.18em!important;}':'');
 return {'manifest.json':JSON.stringify(manifest),'reader.css':css};
}
function unpack(root,version){
 const files=assets(version),hash=digest(files).slice(0,16);
 const base=fs.realpathSync(root),dir=path.join(base,'local-reader-'+hash);
 if(!fs.existsSync(dir))fs.mkdirSync(dir,{mode:0o700});
 const info=fs.lstatSync(dir);
 check(info.isDirectory()&&!info.isSymbolicLink()&&fs.realpathSync(dir)===dir,'EXT_INTEGRITY');
 for(const [name,content] of Object.entries(files)){
  const file=path.join(dir,name);
  if(!fs.existsSync(file))fs.writeFileSync(file,content,{flag:'wx',mode:0o600});
  const stat=fs.lstatSync(file);
  check(stat.isFile()&&!stat.isSymbolicLink()&&stat.size===Buffer.byteLength(content)&&fs.readFileSync(file,'utf8')===content,'EXT_INTEGRITY');
 }
 // Electron can produce an internal metadata cache, never accept other files.
 check(fs.readdirSync(dir).every(name=>Object.hasOwn(files,name)||name==='_metadata'&&!fs.lstatSync(path.join(dir,name)).isSymbolicLink()),'EXT_INTEGRITY');
 return dir;
}
class ReaderExtension{
 constructor(store,folder){
  this.store=store;this.folder=folder;this.active=new Map();this.pending=new Map();this.errors=new Map();
 }
 config(p){return this.store.get('extension:'+p,null)}
 state(p){
  const config=this.config(p),active=this.active.get(p);
  return {installed:!!config,version:config?.version,enabled:!!config?.enabled,loaded:!!active?.session.extensions.getExtension(active.id),
   loading:this.pending.has(p),error:this.errors.get(p)||''};
 }
 async restore(s,session){
  const p=s.profile;if(s.guest)return;
  if(this.pending.has(p))return this.pending.get(p);
  const config=this.config(p);if(!config?.enabled||this.active.has(p))return;
  try{await this.activate(p,session,config.version)}catch(e){this.errors.set(p,e.code||'EXT_UNAVAILABLE')}
 }
 async activate(p,session,version){
  check(!this.pending.has(p)&&!this.active.has(p)&&session.isPersistent(),'EXT_UNAVAILABLE');
  const source=unpack(this.folder,version);
  const job=(async()=>{
   const ext=await session.extensions.loadExtension(source,{allowFileAccess:false});
   if(ext.manifest.version!==version||!session.extensions.getExtension(ext.id)){
    session.extensions.removeExtension(ext.id);throw fault('EXT_INTEGRITY')
   }
   this.active.set(p,{id:ext.id,session});this.errors.delete(p);
  })();this.pending.set(p,job);
  try{await job}finally{this.pending.delete(p)}
 }
 unload(p){
  check(!this.pending.has(p),'EXT_BUSY');
  const live=this.active.get(p);if(live){
   live.session.extensions.removeExtension(live.id);check(!live.session.extensions.getExtension(live.id),'EXT_BUSY');
   this.active.delete(p);
  }
  this.errors.delete(p);
 }
 async change(s,session,action){
  check(!s.guest&&s.personal&&session.isPersistent()&&this.store.profileList.some(x=>x.id===s.profile),'TASK_ISOLATION');
  const p=s.profile,current=this.config(p);check(!this.pending.has(p),'EXT_BUSY');
  let next;
  if(action==='install'){check(!current,'EXT_VERSION');unpack(this.folder,'1.0');next={version:'1.0',enabled:false}}
  else{
   check(current,'EXT_VERSION');
   if(action==='enable'){
    if(!this.active.has(p))await this.activate(p,session,current.version);
    next={version:current.version,enabled:true};
   }else{
    check(['disable','remove','update','rollback'].includes(action),'INVALID_COMMAND');
    const v=action==='update'?'1.1':action==='rollback'?'1.0':current.version;
    if(action==='update'||action==='rollback'){check(v!==current.version,'EXT_VERSION');unpack(this.folder,v)}
    this.unload(p);next=action==='remove'?null:{version:v,enabled:false};
   }
  }
  this.store.set('extension:'+p,next);return this.state(p);
 }
}
module.exports={ReaderExtension,assets,unpack};
