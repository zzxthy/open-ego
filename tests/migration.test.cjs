'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {Store}=require('../packages/storage/index.cjs');
const {parse}=require('../packages/storage/migration.cjs');
const example='https://example.invalid/',profile='default';
const firefox=require('../packages/storage/firefox-bookmarks.cjs'),vectors=require('./firefox-backup.cjs');
test('W08 • explicit Firefox bookmark backup imports folders, date, deduplication and undo; overlap and long literals',()=>{
 const sample=vectors.sample(example+'book'),db=new Store();
 a.equal(firefox.isBackup('bookmarks-2026-12-15_8_abc012+=.jsonlz4','bookmark'),true);
 a.equal(firefox.isBackup('Bookmarks','bookmark'),false);
 const packed=vectors.asBlock(sample,true),plain=vectors.asBlock(sample);
 a.ok(packed.length<plain.length);
 for(const file of [packed,plain]){
  const text=firefox.bookmarkBackup(file);a.deepEqual(JSON.parse(text),sample);
  const preview=db.importPreview(text,profile);
  a.equal(preview.dropped,2);a.equal(preview.items.length,1);
  a.equal(preview.items[0].folder,'Firefox 书签栏 › 学习');a.equal(preview.items[0].ts,1734202500000);
  a.equal(db.list('bookmark',profile).length,0);a.equal(db.importCommit(preview,profile).count,1);
  a.equal(db.importPreview(text,profile).items.length,0);a.equal(db.undoImport(profile),1);
 }
 db.close();
});
test('W08 • unrelated archives, wrong record types and non-UTF8 data fail before any bookmark is imported',()=>{
 const refused={code:'BAD_FIREFOX_BOOKMARKS'};
 for(const name of ['recovery.jsonlz4','sessionstore.jsonlz4','other.jsonlz4'])a.throws(()=>firefox.isBackup(name,'bookmark'),refused);
 a.throws(()=>firefox.isBackup('bookmarks.jsonlz4','history'),refused);
 const good=vectors.sample(example+'x');
 for(const bad of [{}, {...good,root:'other'}, {...good,guid:'other'}, {...good,type:'session'}, {...good,windows:[]}, {...good,logins:[]}, {...good,schema:1}, {...good,roots:{}},Buffer.from([255,254,253,252,251])]){
  a.throws(()=>firefox.bookmarkBackup(vectors.asBlock(bad)),refused);
 }
});
test('W08 • malformed files, truncated length, invalid overlap and oversized output rejected without allocation beyond cap',()=>{
 const file=vectors.asBlock(vectors.sample(example+'docs'),true),refused={code:'BAD_FIREFOX_BOOKMARKS'};
 for(let i=0;i<file.length;i++)a.throws(()=>firefox.bookmarkBackup(file.subarray(0,i)),refused);
 const size=Buffer.from(file);size.writeUInt32LE(4*1024*1024+1,8);
 a.throws(()=>firefox.bookmarkBackup(size),{code:'IMPORT_TOO_LARGE'});
 for(const delta of [-1,1]){
  const changed=Buffer.from(file);changed.writeUInt32LE(changed.readUInt32LE(8)+delta,8);
  a.throws(()=>firefox.bookmarkBackup(changed),refused);
 }
 const original=Buffer.from(file);original[0]=0;a.throws(()=>firefox.bookmarkBackup(original),refused);
 const head=file.subarray(0,12);
 for(const body of [[0x10,1,0,0],[0x10,1,2,0],[0xf0,255],[0x1f,65,1,0,255]]){
  const damaged=Buffer.concat([head,Buffer.from(body)]);a.throws(()=>firefox.bookmarkBackup(damaged),refused);
 }
});
test('W07 • Chromium bookmark tree retains folder/date; skips duplicates, invalid, private and unrelated data',()=>{
 const db=new Store(),date=Date.now()-60000;
 const source={roots:{bookmark_bar:{name:'收藏夹栏',children:[{name:'学习',children:[
  {name:'首页',url:example+'index?private=none',date_added:String((date+11644473600000)*1000)},{name:'重复',url:example+'index'},{url:'about:blank'},{id:'missing'},{url:example+'123456789'}
 ]}]},other:{name:'其他收藏夹',children:[{url:example+'other',name:'列表'}]}},credentials:[{url:example+'unused'}],extensions:{untrusted:{script:'ignored'}}};
 const p=db.importPreview(JSON.stringify(source),profile);
 a.equal(p.items.length,2);a.equal(p.dropped,4);a.equal(p.items[0].ts,date);
 a.equal(p.items[0].folder,'收藏夹栏 › 学习');a.doesNotMatch(JSON.stringify(p),/none|unused|untrusted/);
 a.equal(db.importCommit(p,profile).count,2);a.equal(db.list('bookmark',profile,'学习')[0].ts,date);
 const backup=db.exportProfile(profile),target=new Store();
 const item=target.importPreview(JSON.stringify(backup),profile);a.equal(target.importCommit(item,profile).count,2);
 a.equal(target.list('bookmark',profile,'学习')[0].url,example+'index');
 a.equal(db.undoImport(profile),2);a.equal(db.list('bookmark',profile).length,0);db.close();target.close();
});
test('W07 • Firefox tree and nested Netscape folders do not run scripts or request icons',()=>{
 const db=new Store(),json={children:[{title:'研究',children:[{title:'资料',uri:example+'docs',dateAdded:Date.now()*1000},{type:'separator'}]}]};
 const p=db.importPreview(JSON.stringify(json),profile);a.equal(p.format,'Firefox 书签');a.equal(p.items[0].folder,'研究');a.equal(p.dropped,1);
 const html='<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3>资料 &amp; 链接</H3><DL><DT><A HREF="'+example+'news" ICON="data:image/png;base64,abcd" ADD_DATE="1734202500">&#x56DE;顾</A><script><a href="'+example+'script">never</a></script></DL><dt><a href="'+example+'out">Outside</a></DL>';
 const h=db.importPreview(html,profile);a.equal(h.items.length,2);
 a.equal(h.items[0].folder,'资料 & 链接');a.equal(h.items[0].ts,1734202500000);a.equal(h.items[0].title,'回顾');a.equal(h.items[1].folder,undefined);
 a.ok(!JSON.stringify(h).includes('script'));db.close();
});
test('W08 • separate history requires opt-in and retention date, rollback keeps visits made later',()=>{
 const db=new Store(),now=Date.now(),source={'Browser History':[
  {title:'Before',url:example+'today?not-saved=1',time_usec:(now-1000)*1000},
  {title:'Keep',url:example+'again',time_usec:(now-2000)*1000},
  {title:'Old',url:example+'old',time_usec:(now-86400000*10)*1000},
  {title:'No date',url:example+'undated'}, {title:'Future',url:example+'invalid',time_usec:(now+86400000)*1000}
 ]};
 const text=JSON.stringify(source);a.throws(()=>db.importPreview(text,profile),{code:'BAD_IMPORT'});
 const p=db.importPreview(text,profile,'history');a.equal(p.history.length,2);a.equal(p.dropped,3);
 a.equal(db.importCommit(p,profile).count,0);a.equal(db.list('history',profile).length,0);
 db.updatePrefs({history:false});a.throws(()=>db.importCommit(p,profile,{history:true}),{code:'HISTORY_OFF'});
 a.throws(()=>db.importPreview(text,profile,'history'),{code:'HISTORY_OFF'});
 db.updatePrefs({history:true});a.equal(db.importCommit(p,profile,{history:true}).history,2);
 db.remember('history',profile,example+'again','User visited');
 a.equal(db.undoImport(profile),1);a.equal(db.list('history',profile)[0].title,'User visited');
 a.equal(db.exportProfile(profile).history,undefined);db.close();
});
test('W08 • malformed, over-deep and oversized imports fail before writes; bounded tokenizer',()=>{
 let nested={title:'leaf',uri:example};for(let i=0;i<25;i++)nested={children:[nested]};
 a.throws(()=>parse(JSON.stringify(nested),'bookmark'),{code:'IMPORT_SIZE'});
 a.throws(()=>parse(JSON.stringify(Array(5001).fill({url:example})),'bookmark'),{code:'IMPORT_SIZE'});
 a.throws(()=>parse('我'.repeat(1500000),'bookmark'),{code:'IMPORT_TOO_LARGE'});
 a.equal(parse('<a '+' '.repeat(500000),'bookmark').items.length,0);
 a.throws(()=>parse('{bad JSON','bookmark'),{code:'BAD_IMPORT'});
});

test('W08 • 5,000 distinct Chromium bookmarks: exact limit, reversible, preserve a later replacement',t=>{
 const db=new Store();t.after(()=>db.close());
 const url=i=>example+'chapter-'+i,source=JSON.stringify({roots:{other:{name:'资料夹',children:Array.from({length:5000},(_,i)=>({url:url(i),name:'样例 '+i}))}}});
 const p=db.importPreview(source,profile);a.equal(p.items.length,5000);a.equal(p.dropped,0);a.equal(db.list('bookmark',profile).length,0);
 a.equal(db.importCommit(p,profile).bookmarks,5000);
 const exported=db.exportProfile(profile);a.equal(exported.bookmarks.length,5000);
 a.ok(exported.bookmarks.every(x=>x.folder==='资料夹'));a.equal(new Set(exported.bookmarks.map(x=>x.url)).size,5000);
 const repeat=db.importPreview(source,profile);a.equal(repeat.items.length,0);a.equal(repeat.dropped,5000);a.equal(db.importCommit(repeat,profile).count,0);
 a.equal(db.remove('bookmark',profile,url(123)),1);a.ok(db.remember('bookmark',profile,url(123),'本人替换'));
 a.equal(db.undoImport(profile),4999);const kept=db.list('bookmark',profile);a.equal(kept.length,1);a.equal(kept[0].title,'本人替换');
});
test('W08 • interrupted portable import rolls back bookmarks and reading before changing preferences or replacing an earlier undo batch',t=>{
 const db=new Store();t.after(()=>db.close());
 const initial=db.importPreview(JSON.stringify([{url:example+'before'}]),profile);
 a.equal(db.importCommit(initial,profile).count,1);
 const original=db.get('lastBatch:'+profile,null),packet=db.exportProfile(profile);
 packet.bookmarks.push({url:example+'new'});packet.reading.push({url:example+'rejected'});packet.settings.theme='dark';
 const p=db.importPreview(JSON.stringify(packet),profile);
 const prepare=db.remember.bind(db);let writes=0;
 // Simulate an interrupted write after the first successful SQLite insert.
 db.remember=(kind,...args)=>{if(kind==='reading')throw Error('FIXTURE_STORAGE_INTERRUPTED');writes++;return prepare(kind,...args)};
 try{a.throws(()=>db.importCommit(p,profile,{reading:true,appearance:true}),/FIXTURE_STORAGE_INTERRUPTED/)}
 finally{db.remember=prepare}
 a.equal(writes,1);a.equal(db.prefs.theme,'system');a.deepEqual(db.get('lastBatch:'+profile,null),original);
 a.deepEqual(db.list('bookmark',profile).map(x=>x.url),[example+'before']);a.equal(db.list('reading',profile).length,0);
 a.equal(db.undoImport(profile),1);a.equal(db.list('bookmark',profile).length,0);
});
