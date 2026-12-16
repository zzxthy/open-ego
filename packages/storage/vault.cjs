'use strict';
const {randomBytes}=require('node:crypto');
const {id,digest,check,fault,redact,shortText}=require('../policy/index.cjs');
const {seal,unseal}=require('./index.cjs'),portable=require('./portable.cjs'),themes=require('./themes.cjs');
const directory=require('./vault-file.cjs');
const allowed=['bookmarks','reading','settings','identity','history','themes'];
const DEFAULT=['bookmarks','reading'];
const pin=x=>typeof x==='string'&&/^\d{6,12}$/.test(x)&&!/^(\d)\1+$/.test(x);
const guard=(account,profile,code)=>'OpenEgo local PIN v1:'+account+':'+profile+':'+code;
function select(input){
 check(Array.isArray(input)&&input.length>0&&input.length<=allowed.length&&input.every(x=>allowed.includes(x)),'VAULT_TYPES');
 return allowed.filter(x=>input.includes(x));
}
function themeRow(item){
 const colors={};
 for(const [k,x]of Object.entries(item?.colors||{})){
  check(/^#[0-9a-f]{6}$/i.test(x)&&['frame','toolbar','ntp_background','ntp_text','ntp_link'].includes(k),'BAD_THEME');
  colors[k]=[1,3,5].map(index=>parseInt(x.slice(index,index+2),16));
 }
 return themes.theme(JSON.stringify({manifest_version:3,name:item.name,version:item.version,theme:{colors}}));
}
function combine(rows,other,field='url'){
 const merged=new Map();for(const row of [...rows,...other])merged.set(row[field],row);
 check(merged.size<=(field==='url'?5000:12),'EXPORT_TOO_LARGE');return [...merged.values()];
}
class Vault {
 constructor(store,device,{now=Date.now,notify=()=>{}}={}){
  this.store=store;this.device=device;this.now=now;this.notify=notify;
  this.live=new Map();this.previews=new Map();this.busy=new Set();this.versions=new Map();
 }
 binding(p){return this.store.get('vault:'+p,null)}
 save(p,data){return this.store.set('vault:'+p,data)}
 profile(p){const r=this.store.profileList.find(x=>x.id===p);check(r&&!this.store.pendingDeletion.has(p),'PROFILE_NOT_FOUND');return r}
 enter(p,key){
  this.lock(p);this.live.set(p,{key:Buffer.from(key),expires:this.now()+300000});
 }
 lock(p){
  this.live.get(p)?.key.fill(0);this.live.delete(p);this.previews.delete(p);
  this.versions.set(p,(this.versions.get(p)||0)+1);
 }
 lockAll(){for(const k of new Set([...this.live.keys(),...this.busy]))this.lock(k)}
 expire(){
  for(const [p,v]of this.live)if(v.expires<=this.now())this.lock(p);
  for(const [p,v]of this.previews)if(v.until<=this.now())this.previews.delete(p);
 }
 state(p){
  this.expire();const b=this.binding(p);
  if(!b)return {enabled:false,types:DEFAULT};
  return {enabled:true,label:b.label,revision:b.revision,types:b.types,locked:!this.live.has(p),paused:b.paused,lastSync:b.lastSync,
   retrySeconds:Math.max(0,Math.ceil(((b.retry||0)-this.now())/1000))};
 }
 key(p,allowPaused=false){
  this.expire();const b=this.binding(p),entry=this.live.get(p);check(b&&entry,'VAULT_LOCKED');
  check(!b.paused||allowPaused,'VAULT_PAUSED');entry.expires=this.now()+300000;return entry.key;
 }
 async secret(p,account,key,code){
  check(pin(code),'BAD_PIN');const local=seal({account,key:key.toString('base64url')},guard(account,p,code));
  return await this.device.protect(local);
 }
 async action(p,command,a={}){
  this.profile(p);
  if(command==='lock'){this.lock(p);return true}
  check(!this.busy.has(p),'VAULT_BUSY');this.busy.add(p);
  const ticket=this.versions.get(p)||0;
  const valid=()=>{check(ticket===(this.versions.get(p)||0),'VAULT_LOCKED');this.profile(p)};
  try{
   const b=this.binding(p);
   if(command==='create'||command==='bind'||command==='recover'){
    const create=command==='create',recover=command==='recover';
    check(recover?!!b:!b,'VAULT_ACCOUNT');check(pin(a.pin),'BAD_PIN');
    const dir=directory.directory(recover?b.dir:a.dir);
    let account,key,recovery,wrapped,view,label,record;
    if(create){
     label=redact(a.label,32);check(label,'NAME_REQUIRED');check(directory.tip(dir)===0,'VAULT_CONFLICT');
     account=id('acct_');recovery=randomBytes(24).toString('base64url');key=randomBytes(32);
     wrapped=seal({account,key:key.toString('base64url')},recovery);
    }else{
     record=directory.read(dir);
     account=record.v.account;if(recover)check(b.account===account,'VAULT_ACCOUNT');
     check(typeof a.recovery==='string'&&/^[\w-]{32}$/.test(a.recovery),'VAULT_RECOVERY');
     try{
      const unlocked=unseal(record.v.wrapped,a.recovery);
      check(account===unlocked.account,'VAULT_ACCOUNT');key=Buffer.from(unlocked.key,'base64url');
      view=recover?directory.latest(b,key).view:directory.decode(record,key);
     }catch(e){key?.fill(0);if(['VAULT_ROLLBACK','VAULT_CONFLICT','VAULT_INCOMPLETE'].includes(e.code))throw e;throw fault('VAULT_RECOVERY')}
     label=redact(view.label,32);
    }
    try{
     const encrypted=await this.secret(p,account,key,a.pin);valid();
     if(create)record=directory.append(dir,key,{account,label,wrapped,data:{}});
     else check(directory.read(dir).hash===record.hash,'VAULT_CONFLICT');
     this.save(p,{dir,account,label,encrypted,revision:recover?b.revision:record.v.revision,hash:recover?b.hash:record.hash,
      types:recover?b.types:DEFAULT,paused:recover?b.paused:false,lastSync:recover?b.lastSync:0,failures:0,retry:0});
     this.enter(p,key);return {ok:true,recovery};
    }finally{key.fill(0)}
   }
   check(b,'VAULT_MISSING');
   if(command==='unlock'||command==='changePin'){
    check(this.now()>=(b.retry||0),'VAULT_THROTTLED');check(pin(a.pin),'BAD_PIN');
    const encrypted=await this.device.reveal(b.encrypted);valid();
    let material;
    try{material=unseal(encrypted,guard(b.account,p,a.pin));check(material.account===b.account,'VAULT_ACCOUNT')}
    catch{
     b.failures=(b.failures||0)+1;
     b.retry=b.failures<3?0:this.now()+Math.min(900000,30000*2**Math.min(5,b.failures-3));
     this.save(p,b);throw fault(b.retry?'VAULT_THROTTLED':'BAD_PIN');
    }
    const key=Buffer.from(material.key,'base64url');
    try{
     directory.latest(b,key);
     if(command==='changePin'){b.encrypted=await this.secret(p,b.account,key,a.nextPin);valid()}
     b.failures=0;b.retry=0;this.save(p,b);this.enter(p,key);return true;
    }finally{key.fill(0)}
   }
   if(command==='unlink'){
    check(a.confirm===b.label,'CONFIRM_REQUIRED');
    this.lock(p);this.save(p,null);return true; // never remove a folder or local data
   }
   if(command==='pause'){b.paused=true;this.lock(p);this.save(p,b);return true}
   if(command==='resume'){this.key(p,true);b.paused=false;this.save(p,b);return true}
   if(command==='types'){
    this.key(p);const types=select(a.types);
    check(!types.includes('history')||this.store.prefs.history,'HISTORY_OFF');
    this.previews.delete(p);this.save(p,{...b,types});return true;
   }
   if(command==='preview')return this.preview(p,b,a.direction);
   if(command==='commit')return this.commit(p,b,a);
   throw fault('INVALID_COMMAND');
  }finally{this.busy.delete(p)}
 }
 identity(value){
  const name=redact(value?.name,32);check(name&&/^#[0-9a-f]{6}$/i.test(value?.color),'VAULT_INVALID');
  const out={name,avatar:Array.from(shortText(value.avatar||name,6))[0],color:value.color};
  if(value.photo){
   check(typeof value.photo==='string'&&value.photo.length<38000&&/^data:image\/png;base64,[a-zA-Z0-9+/=]+$/.test(value.photo),'BAD_PHOTO');
   out.photo=this.device.photo(value.photo);
  }
  return out;
 }
 local(p,types){
  const payload={};let portableData;
  if(types.some(t=>DEFAULT.includes(t)||t==='settings'))portableData=this.store.exportProfile(p);
  for(const k of types){
   if(k==='history'){
    check(this.store.prefs.history,'HISTORY_OFF');
    const rows=this.store.list('history',p,'',5000);
    check(this.store.impact(p).history===rows.length,'EXPORT_TOO_LARGE');payload.history=rows;
   }else if(k==='identity')payload.identity=this.identity(this.profile(p));
   else if(k==='themes')payload.themes=this.store.get('styles:'+p,[]).map(themeRow);
   else payload[k]=portableData[k];
  }
  return payload;
 }
 prepare(p,b,remote,local,direction){
  const types=select(b.types),data={},counts={},changes={};
  if(direction==='push'){
   for(const k of allowed)if(Object.hasOwn(remote,k))data[k]=remote[k];
   for(const name of types){
    const value=local[name];
    if(['bookmarks','reading','history','themes'].includes(name)){
     const other=remote[name]||[];check(Array.isArray(other),'VAULT_INVALID');
     data[name]=combine(other,value,name==='themes'?'id':'url');
     counts[name]=value.length;
    }else{data[name]=value;counts[name]=name==='identity'?1:Object.keys(value).length}
   }
   return {data,counts,changes};
  }
  const source={schema:portable.schema};
  for(const key of ['bookmarks','reading','settings'])source[key]=types.includes(key)&&remote[key]?remote[key]:key==='settings'?{}:[];
  const preview=portable.preview(this.store,source,p);
  for(const key of types){
   if(key==='bookmarks')counts.bookmarks=preview.items.length;
   if(key==='reading')counts.reading=preview.reading.length;
   if(key==='settings'){
    counts.settings=preview.changes.length;
    if(preview.changes.length)changes.settings=preview.changes.map(({key,before,after})=>({key,before,after}));
   }
   if(key==='history'){
    const h=remote.history;
    const items=h?.length?this.store.importPreview(JSON.stringify(h),p,'history').history:[];
    counts.history=items.length;preview.history=items;
   }
   if(key==='themes'){
    const themes=remote.themes||[];check(Array.isArray(themes)&&themes.length<=12,'BAD_THEME');
    const before=this.store.get('styles:'+p,[]),after=combine(themes.map(themeRow),before,'id');counts.themes=after.length-before.length;
    if(counts.themes)preview.themeBatch={before,after};
   }
   if(key==='identity'){
    counts.identity=0;
    if(remote.identity){
     const other=this.identity(remote.identity);
     check(!this.store.profileList.some(x=>x.id!==p&&x.name===other.name),'NAME_CONFLICT');
     if(digest(other)!==digest(local.identity)){
      counts.identity=1;preview.profileBatch={before:this.profile(p),after:{id:p,...other}};
      changes.identity={before:local.identity.name,after:other.name,photo:!!other.photo};
     }
    }
   }
  }
  return {preview,counts,changes};
 }
 preview(p,b,direction){
  check(direction==='pull'||direction==='push','INVALID_COMMAND');const key=this.key(p);
  const {record,view}=directory.latest(b,key),conflict=record.hash!==b.hash;
  check(!conflict||direction==='pull','VAULT_NEWER');
  const local=this.local(p,b.types),{counts,changes}=this.prepare(p,b,view.data,local,direction);
  const ticket=id('review_');
  this.previews.set(p,{ticket,until:this.now()+120000,hash:record.hash,local:digest(local),direction,types:digest(b.types),conflict});
  return {ticket,direction,revision:record.v.revision,counts,changes,conflict};
 }
 commit(p,b,a){
  const key=this.key(p),item=this.previews.get(p);this.previews.delete(p);
  check(item&&a.ticket===item.ticket&&item.until>this.now()&&a.confirm===true&&item.types===digest(b.types),'NO_PREVIEW');
  check(!item.conflict||a.acknowledge===true,'VAULT_NEWER');
  const {record,view}=directory.latest(b,key);check(record.hash===item.hash,'VAULT_CONFLICT');
  const local=this.local(p,b.types);check(digest(local)===item.local,'IMPORT_STALE');
  const {data,preview,counts}=this.prepare(p,b,view.data,local,item.direction);
  let current=record;
  if(item.direction==='push'){
   current=directory.append(b.dir,key,{account:b.account,label:b.label,wrapped:record.v.wrapped,previous:record,data});
  }else this.store.importCommit(preview,p,{bookmarks:true,reading:true,history:true,appearance:true});
  const lastSync=this.now();this.save(p,{...b,lastSync,hash:current.hash,revision:current.v.revision});
  return {ok:true,direction:item.direction,revision:current.v.revision,counts,lastSync};
 }
}
module.exports={Vault,allowed};
