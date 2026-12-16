'use strict';
const {DatabaseSync}=require('node:sqlite');
const {createHash,randomBytes,createCipheriv,createDecipheriv,scryptSync}=require('node:crypto');
const fs = require('node:fs'),path=require('node:path');
const {id,cleanUrl,web,redact,shortText,check,fault}=require('../policy/index.cjs');
const portable=require('./portable.cjs'),migration=require('./migration.cjs');
const defaults=Object.freeze({theme:'system',vertical:false,zoom:1,search:'bing',motion:true,diagnostics:false,home:true,history:true,
  idleMinutes:30,stayInTray:false,retainDays:7,suggestions:true,firstRun:true,bookmarksBar:false,profileWindow:false,vaultEnabled:false,lastTab:'overview',copyShortcut:'Ctrl+Shift+C',graphics:'default',highContrast:false});
function settings(input={}) {
 const r={...defaults};
 for(const k of Object.keys(defaults)) if(typeof input[k]===typeof defaults[k])r[k]=input[k];
 if(!['light','dark','system'].includes(r.theme))r.theme='system';
 if(!['bing','google','duckduckgo','baidu'].includes(r.search))r.search='bing';
 if(!['overview','window','blank'].includes(r.lastTab))r.lastTab='overview';
  if(!['','Ctrl+Shift+C','Ctrl+Alt+C','Ctrl+Shift+Y','Ctrl+Alt+L'].includes(r.copyShortcut))r.copyShortcut=defaults.copyShortcut;
  if(!['default','software'].includes(r.graphics))r.graphics='default';
 r.zoom=Math.max(.5,Math.min(2,Number(r.zoom)||1));r.idleMinutes=Math.min(1440,Math.max(1,Math.floor(r.idleMinutes||30)));r.retainDays=Math.min(90,Math.max(1,Math.floor(r.retainDays||7)));
 return r;
}
class Store {
 constructor(folder=':memory:'){
  this.folder=folder;this.pendingDeletion=new Set();
  if(folder!==':memory:')fs.mkdirSync(folder,{recursive:true});
  this.db=new DatabaseSync(folder===':memory:'?folder:path.join(folder,'workspace.sqlite'));
  this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2000;');
  this.db.exec('CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL); CREATE TABLE IF NOT EXISTS audit(ts INTEGER,scope TEXT,op TEXT,status TEXT,ref TEXT); CREATE TABLE IF NOT EXISTS receipts(k TEXT PRIMARY KEY,h TEXT NOT NULL,status TEXT NOT NULL,ts INTEGER NOT NULL);CREATE INDEX IF NOT EXISTS receipts_hash ON receipts(h); CREATE TABLE IF NOT EXISTS pages(kind TEXT,profile TEXT,url TEXT,title TEXT,ts INTEGER,batch TEXT,PRIMARY KEY(kind,profile,url));');
  if(!this.db.prepare('PRAGMA table_info(pages)').all().some(f=>f.name==='folder'))this.db.exec("ALTER TABLE pages ADD COLUMN folder TEXT NOT NULL DEFAULT ''");
  this.db.exec("UPDATE receipts SET status='OUTCOME_UNKNOWN' WHERE status='PENDING'");
  this.readAudit=[];this.stmtAudit=this.db.prepare('INSERT INTO audit VALUES(?,?,?,?,?)');
  this.stmtMark=this.db.prepare('INSERT OR REPLACE INTO receipts VALUES(?,?,?,?)');
  this.stmtUncertain=this.db.prepare("SELECT 1 FROM receipts WHERE h=? AND status IN ('PENDING','OUTCOME_UNKNOWN') LIMIT 1");
  this.stmtReceipt=this.db.prepare('SELECT h,status FROM receipts WHERE k=?');
  this.profileList=this.get('profiles',[{id:'default',name:'默认资料',color:'#5578d6',avatar:'O'}]);
  this.prefs=settings(this.get('settings',{}));this.prune();
 }
 transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const r=fn();this.db.exec('COMMIT');return r}catch(e){this.db.exec('ROLLBACK');throw e}}
 get(k,or){const row=this.db.prepare('SELECT v FROM kv WHERE k=?').get(k);return row?JSON.parse(row.v):or}
 set(k,v){this.db.prepare('INSERT OR REPLACE INTO kv VALUES(?,?)').run(k,JSON.stringify(v));return v}
 updatePrefs(p){
  const next=settings({...this.prefs,...p}),owners=this.get('importedAppearance',{});
  for(const k of Object.keys(p))delete owners[k];
  this.transaction(()=>{this.set('importedAppearance',owners);this.set('settings',next)});
  this.prefs=next;this.prune();return next;
 }
 impact(profile){
  check(this.profileList.some(p=>p.id===profile),'PROFILE_NOT_FOUND');
  const counts={bookmark:0,history:0,reading:0};
  for(const row of this.db.prepare('SELECT kind,COUNT(*) as n FROM pages WHERE profile=? GROUP BY kind').all(profile))if(Object.hasOwn(counts,row.kind))counts[row.kind]=row.n;
  const length=key=>this.get(key,[]).length;
  return {...counts,permissions:length('permissions:'+profile),themes:length('styles:'+profile),workflows:length(profile==='default'?'workflows':'workflows:'+profile)};
 }
 profile(action,values){
  const i=this.profileList.findIndex(x=>x.id===values.id);
  if(action==='add'||action==='edit'){
   const name=shortText(values.name,32);check(name,'NAME_REQUIRED');check(!this.profileList.some((x,j)=>x.name===name&&(action==='add'||i!==j)),'NAME_CONFLICT');
   if(action==='edit')check(i>=0,'PROFILE_NOT_FOUND');
   const p={id:action==='add'?id('pf_'):this.profileList[i].id,name,avatar:Array.from(shortText(values.avatar||name,6))[0]||'O',color:/^#[0-9a-fA-F]{6}$/.test(values.color)?values.color:'#5578d6'};
   const photo=values.photo===undefined&&action==='edit'?this.profileList[i]?.photo:values.photo;
   if(photo){check(typeof photo==='string'&&photo.length<38000&&/^data:image\/png;base64,[a-zA-Z0-9+/=]+$/.test(photo),'BAD_PHOTO');p.photo=photo}
   if(action==='add')this.profileList.push(p);else this.profileList[i]=p;
  }else if(action==='remove'){
   check(i>=0&&values.id!=='default'&&this.profileList[i].name===values.confirm,'CONFIRM_PROFILE');this.profileList.splice(i,1);
   this.db.prepare('DELETE FROM pages WHERE profile=?').run(values.id);for(const key of ['permissions:','lastBatch:','vault:','extension:','styles:','approval:','workflows:','reuse:'])this.db.prepare('DELETE FROM kv WHERE k=?').run(key+values.id);
   this.set('restore',this.get('restore',[]).filter(r=>r.profile!==values.id));
  }else if(action==='move'){
   check(i>=0,'PROFILE_NOT_FOUND');const [p]=this.profileList.splice(i,1);this.profileList.splice(Math.max(0,Math.min(this.profileList.length,values.order|0)),0,p);
  }else throw fault('UNKNOWN_PROFILE_ACTION');
  this.set('profiles',this.profileList);return this.profileList;
 }
 remember(kind,profile,raw,title='',batch='',meta={}){
  if(!this.profileList.some(x=>x.id===profile)||kind==='history'&&!this.prefs.history)return false;
  check(['bookmark','history','reading'].includes(kind),'INVALID_COLLECTION');const u=web(raw);
  const url=cleanUrl(u.href),name=redact(title,96)||u.hostname;
  const insert=kind==='history'&&!batch?'INSERT OR REPLACE':'INSERT OR IGNORE';
  const dt=migration.timestamp(meta.ts,'local')||Date.now();
  if(kind==='history'&&batch&&dt<Date.now()-this.prefs.retainDays*86400000)return false;
  return this.db.prepare(insert+' INTO pages(kind,profile,url,title,ts,batch,folder) VALUES(?,?,?,?,?,?,?)').run(kind,profile,url,name,dt,batch,kind==='history'?'':migration.folder(meta.folder)).changes>0;
 }
 list(kind,profile,query='',limit=250){
  return this.db.prepare('SELECT title,url,ts,folder FROM pages WHERE kind=? AND profile=? AND (instr(lower(title),lower(?)) OR instr(lower(url),lower(?)) OR instr(lower(folder),lower(?))) ORDER BY ts DESC,rowid DESC LIMIT ?').all(kind,profile,query,query,query,Math.max(1,Math.min(limit,5000))).map(r=>{if(!r.folder)delete r.folder;return r});
 }
 remove(kind,profile,url){return url?this.db.prepare('DELETE FROM pages WHERE kind=? AND profile=? AND url=?').run(kind,profile,url).changes:this.db.prepare('DELETE FROM pages WHERE kind=? AND profile=?').run(kind,profile).changes}
 importPreview(text,profile,kind='bookmark'){
  check(['bookmark','reading','history'].includes(kind),'INVALID_COLLECTION');
  check(kind!=='history'||this.prefs.history,'HISTORY_OFF');
  const input=migration.parse(text,kind);if(input.portable)return portable.preview(this,input.portable,profile);
  const {items,format}=input;check(items.length<=5000&&items.length>0,'IMPORT_SIZE');
  const set=new Set(),safe=[],present=this.db.prepare('SELECT 1 FROM pages WHERE kind=? AND profile=? AND url=?');
  let dropped=0;
  const stale=Date.now()-this.prefs.retainDays*86400000;
  for(const {url,title,ts,folder} of items){
   try{
    const clean=cleanUrl(web(url).href);
    if(set.has(clean)||present.get(kind,profile,clean)||(kind==='history'&&(!ts||ts<stale))||clean.includes('/[redacted]')){dropped++;continue}
    set.add(clean);safe.push({url:clean,title:redact(title,96),...(folder?{folder}:{}),...(ts?{ts}:{})});
   }catch{dropped++}
  }
  const summary={items:safe,dropped};
  if(kind==='history')return {items:[],history:safe,dropped,format};
  if(format!=='JSON'&&(format!=='Netscape HTML'||safe.some(v=>v.folder)))summary.format=format;
  return summary;
 }
 importCommit(preview,profile,options){return portable.commit(this,preview,profile,options)}
 undoImport(profile){return portable.undo(this,profile)}
 exportProfile(profile){return portable.build(this,profile)}
 audit(scope,op,status,ref='',readOnly=false){
  const row=[Date.now(),shortText(scope,40),shortText(op,40),shortText(status,40),String(ref).slice(0,12)];
  if(!readOnly){this.stmtAudit.run(...row);return}
  // Aggregate only success traces of observations. Control transitions, failures
  // and durable intent/receipt records are never buffered.
  this.readAudit.push(row);
  if(this.readAudit.length>=64)this.flushReads();
  else if(!this.flushTimer){this.flushTimer=setTimeout(()=>this.flushReads(),120);this.flushTimer.unref()}
 }
 flushReads(){
  clearTimeout(this.flushTimer);this.flushTimer=null;if(!this.readAudit.length)return;
  this.transaction(()=>{for(const row of this.readAudit)this.stmtAudit.run(...row)});this.readAudit.length=0;
 }
 records(){this.flushReads();return this.db.prepare('SELECT * FROM audit ORDER BY ts DESC LIMIT 150').all()}
 uncertain(hash){return !!this.stmtUncertain.get(hash)}
 receipt(key){return this.stmtReceipt.get(key)}
 mark(key,h,status){this.stmtMark.run(key,h,status,Date.now())}
 completeAction(key,hash,scope,op,status){
  this.transaction(()=>{this.mark(key,hash,status);this.audit(scope,op,status,hash)});
 }
 prune(){const t=Date.now()-this.prefs.retainDays*86400000;this.db.prepare('DELETE FROM audit WHERE ts<?').run(t);this.db.prepare("DELETE FROM pages WHERE kind='history' AND ts<?").run(t);this.db.prepare("DELETE FROM receipts WHERE ts<? AND status!='OUTCOME_UNKNOWN' AND status!='PENDING'").run(t)}
 close(){this.flushReads();this.db.close()}
}
// Portable, user-requested data only. No identity material, page content or credentials.
function seal(payload,password){
 check(typeof password==='string'&&password.length>=12,'WEAK_PASSPHRASE');
 const salt=randomBytes(16),nonce=randomBytes(12),key=scryptSync(password,salt,32),cipher=createCipheriv('aes-256-gcm',key,nonce);
 const data=Buffer.concat([cipher.update(JSON.stringify(payload),'utf8'),cipher.final()]);
 return ['OE1',salt,nonce,cipher.getAuthTag(),data].map(x=>typeof x==='string'?x:x.toString('base64')).join('.');
}
function unseal(envelope,password){
 try{
  check(typeof envelope==='string'&&envelope.length<6000000,'BAD_BACKUP');
  const [v,...fields]=envelope.split('.');check(v==='OE1'&&fields.length===4,'BAD_BACKUP');
  const [salt,nonce,tag,raw]=fields.map(x=>Buffer.from(x,'base64'));
  check(salt.length===16&&nonce.length===12&&tag.length===16,'BAD_BACKUP');
  const cipher=createDecipheriv('aes-256-gcm',scryptSync(password,salt,32),nonce);cipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([cipher.update(raw),cipher.final()]).toString('utf8'));
 }catch{throw fault('BAD_BACKUP')}
}
module.exports={Store,defaults,settings,seal,unseal};
