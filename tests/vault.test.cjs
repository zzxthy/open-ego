'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {Store}=require('../packages/storage/index.cjs'),{Vault,allowed}=require('../packages/storage/vault.cjs');
const file=require('../packages/storage/vault-file.cjs'),styles=require('../packages/storage/themes.cjs');
const P='default',pin='684132',other='746531',base='https://local.example/';
function fixture(t){
 const root=fs.realpathSync(os.tmpdir()),dir=fs.mkdtempSync(path.join(root,'oe-vault-qa-'));
 const records=new Map(),device={protect:async s=>{const h=crypto.randomUUID();records.set(h,s);return h},reveal:async h=>records.get(h),photo:value=>value};
 let time=Date.now();const stores=[];
 function account(){
  const s=new Store(),v=new Vault(s,device,{now:()=>time});
  stores.push(s);return {s,v,op:(command,data)=>v.action(P,command,data)};
 }
 t.after(()=>{
  for(const s of stores)s.close();
  a.equal(path.dirname(fs.realpathSync(dir)),root);a.ok(/^oe-vault-qa-[\w-]+$/.test(path.basename(dir)));
  for(const name of fs.readdirSync(dir)){
   a.match(name,/^OpenEgo-\d{8}\.oevault$/);const f=path.join(dir,name);a.ok(fs.lstatSync(f).isFile());fs.unlinkSync(f);
  }
  fs.rmdirSync(dir);
 });
 return {dir,account,advance:ms=>{time+=ms}};
}
async function apply(client,direction,acknowledge=false){
 const preview=await client.op('preview',{direction});
 return client.op('commit',{ticket:preview.ticket,confirm:true,acknowledge});
}
test('W10 • encrypted directory: no personal credentials, default history excluded, independent profiles, undo and pause preserve data',async t=>{
 const {dir,account}=fixture(t),one=account(),two=account();
 const {recovery}=await one.op('create',{dir,pin,label:'本地资料库'});a.match(recovery,/^[\w-]{32}$/);
 one.s.remember('bookmark',P,base+'book?private=not-retained','书签');
 one.s.remember('reading',P,base+'read','阅读');one.s.remember('history',P,base+'visit','浏览行为');
 one.s.set('permissions:default',[{secret:'do-not-sync'}]);one.s.updatePrefs({theme:'dark'});
 const push=await apply(one,'push');a.equal(push.revision,2);a.equal(file.tip(dir),2);
 for(const name of fs.readdirSync(dir)){
  const text=fs.readFileSync(path.join(dir,name),'utf8');
  for(const x of ['本地资料库',base,'书签','浏览行为','do-not-sync',recovery])a.equal(text.includes(x),false);
 }
 const secret=JSON.stringify(one.v.binding(P));a.ok(!secret.includes(recovery)&&!secret.includes(pin));
 await two.op('bind',{dir,recovery,pin:other});a.equal(two.s.list('bookmark',P).length,0);
 await apply(two,'pull');a.equal(two.s.list('bookmark',P)[0].url,base+'book');a.equal(two.s.list('reading',P)[0].title,'阅读');
 a.equal(two.s.list('history',P).length,0);a.equal(two.s.prefs.theme,'system');a.deepEqual(two.s.get('permissions:default',[]),[]);
 await two.op('pause');a.ok(two.v.state(P).paused&&two.v.state(P).locked);a.equal(two.s.list('bookmark',P).length,1);
 await two.op('unlock',{pin:other});await a.rejects(two.op('preview',{direction:'push'}),{code:'VAULT_PAUSED'});
 await two.op('resume');await two.op('unlink',{confirm:'本地资料库'});a.equal(two.v.state(P).enabled,false);a.equal(file.tip(dir),2);
 a.equal(two.s.list('bookmark',P).length,1);a.equal(two.s.undoImport(P),2);
});
test('W10 • PIN backoff persists, change PIN, recovery and automatic lock',async t=>{
 const {dir,account,advance}=fixture(t),one=account();
 await a.rejects(one.op('create',{dir,pin:'111111',label:'test'}),{code:'BAD_PIN'});
 const {recovery}=await one.op('create',{dir,pin,label:'test'});
 await one.op('lock');for(let i=0;i<3;i++)await a.rejects(one.op('unlock',{pin:other}),{code:i===2?'VAULT_THROTTLED':'BAD_PIN'});
 await a.rejects(one.op('unlock',{pin}),{code:'VAULT_THROTTLED'});a.equal(one.v.binding(P).failures,3);advance(31000);
 await one.op('changePin',{pin,nextPin:other});await one.op('lock');
 await a.rejects(one.op('unlock',{pin}),{code:'BAD_PIN'});await one.op('unlock',{pin:other});
 advance(300001);a.equal(one.v.state(P).locked,true);
 await a.rejects(one.op('preview',{direction:'pull'}),{code:'VAULT_LOCKED'});
 await one.op('recover',{pin,recovery});a.equal(one.v.state(P).locked,false);
 await a.rejects(one.op('recover',{pin,recovery:'x'.repeat(32)}),{code:'VAULT_RECOVERY'});
 await one.op('lock');await one.op('unlock',{pin});
});
test('W11 • explicit categories and reversal cannot overwrite a later local edit',async t=>{
 const {dir,account}=fixture(t),one=account(),two=account();
 const {recovery}=await one.op('create',{dir,pin,label:'工作'});
 one.s.profile('edit',{name:'研究',avatar:'研',id:P,color:'#3873a8'});
 one.s.remember('history',P,base+'today?hidden=1','资料');
 one.s.set('styles:'+P,[{...styles.theme(JSON.stringify(styles.example)),enabled:true}]);
 one.s.updatePrefs({theme:'dark',search:'google'});await one.op('types',{types:allowed});await apply(one,'push');
 await two.op('bind',{dir,recovery,pin:other});await two.op('types',{types:allowed});await apply(two,'pull');
 a.equal(two.s.profileList[0].name,'研究');a.equal(two.s.prefs.search,'google');a.equal(two.s.prefs.theme,'dark');
 a.equal(two.s.list('history',P)[0].url,base+'today');a.equal(two.s.get('styles:'+P)[0].enabled,false);
 two.s.profile('edit',{id:P,name:'已再次修改'});two.s.updatePrefs({theme:'light'});
 a.equal(two.s.undoImport(P),3);a.equal(two.s.profileList[0].name,'已再次修改');a.equal(two.s.prefs.theme,'light');
 a.equal(two.s.prefs.search,'bing');a.equal(two.s.list('history',P).length,0);a.deepEqual(two.s.get('styles:'+P),[]);
});
test('W11 • second writer, stale local changes, stale ticket, tampering and missing history fail closed',async t=>{
 const {dir,account}=fixture(t),one=account(),two=account();
 const {recovery}=await one.op('create',{dir,pin,label:'notes'});await two.op('bind',{dir,pin:other,recovery});
 const first=await one.op('preview',{direction:'push'});one.s.remember('bookmark',P,base+'new','新');
 const args={ticket:first.ticket,confirm:true};
 await a.rejects(one.op('commit',args),{code:'IMPORT_STALE'});await a.rejects(one.op('commit',args),{code:'NO_PREVIEW'});
 const second=await two.op('preview',{direction:'push'});await apply(one,'push');
 await a.rejects(two.op('commit',{ticket:second.ticket,confirm:true}),{code:'VAULT_CONFLICT'});
 await a.rejects(apply(two,'push'),{code:'VAULT_NEWER'});await a.rejects(apply(two,'pull'),{code:'VAULT_NEWER'});
 await apply(two,'pull',true);a.equal(two.s.list('bookmark',P).length,1);
 await apply(two,'push');a.equal(file.tip(dir),3);
 const target=path.join(dir,'OpenEgo-00000003.oevault'),data=JSON.parse(fs.readFileSync(target,'utf8'));
 data.payload=(data.payload.startsWith('x')?'y':'x')+data.payload.slice(1);fs.writeFileSync(target,JSON.stringify(data));
 await a.rejects(one.op('preview',{direction:'pull'}),{code:'VAULT_INVALID'});
 const old=path.join(dir,'OpenEgo-00000002.oevault');a.equal(path.dirname(old),dir);fs.unlinkSync(old);
 a.throws(()=>file.tip(dir),{code:'VAULT_INCOMPLETE'});
});
