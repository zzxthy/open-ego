'use strict';
// Read-only, local-only. Seven Mozilla Places public regression inputs are
// pinned by name, size and digest; no existing browser profile is accepted.
// We never open a bookmark URL or bundle a third-party executable or sample.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),{createHash}=require('node:crypto');
const {root,dev}=require('./runtime.cjs'),{verify}=require('./inputs.cjs');
const {fileHash}=require('../packages/storage/releases.cjs');
const {bookmarkBackup}=require('../packages/storage/firefox-bookmarks.cjs');
const {Store}=require('../packages/storage/index.cjs');
const source='https://raw.githubusercontent.com/mozilla-firefox/firefox/main/toolkit/components/places/tests/unit/';
const reference='0b0c03e0c5e32fe05750ddb5c7813bb3590eb737d832739fb4097387e0af86d6';
const modeNames=['default','fast','HC'];
// Columns: original name, byte length, SHA-256, leaf nodes, allowed pages.
const publicCases=[
 ["bookmarks.json",13139,"9ae43fce899ff8de570e3fb91ce9a22fd11bdf2c2f0b159655f9a9130ef7eb04",14,9],
 ["bookmarks_corrupt.json",1936,"b75bcb8794311b24586c87da00e7ad15ad72e2621097beea3342fd2387f8267f",4,2],
 ["mobile_bookmarks_folder_import.json",3571,"df46ca51c55829425ea8fa04d4f03bd8dbf5be64b7599819755b93fadaafe51c",6,5],
 ["mobile_bookmarks_folder_merge.json",2615,"aa925e9593ade5d1c3361231bd1dd467b11c6a6a1fc9b92f51b358da12225fde",5,3],
 ["mobile_bookmarks_multiple_folders.json",4262,"6dd32d30c52511138f84744ffeace653364f0d9cdbe1b0a1261241fa6e57d616",7,5],
 ["mobile_bookmarks_root_import.json",2347,"a9e626e6602fe6e474693cbe4c894c789abb86d75415b314f9499f66042f6e59",5,3],
 ["mobile_bookmarks_root_merge.json",2340,"8d909a71e55c76997e7fe5d6977e7b7550a61be0eeb9282c7aa318cab676c168",5,3]
];
const encode=String.raw`import ctypes as c, hashlib, os, sys, json, base64
from pathlib import Path
lib = Path(os.environ['LOCALAPPDATA']) / r'Microsoft\WinGet\Packages\BrechtSanders.WinLibs.POSIX.UCRT_Microsoft.Winget.Source_8wekyb3d8bbwe\mingw64\bin\liblz4.dll'
if not lib.is_file() or lib.resolve() != lib or hashlib.sha256(lib.read_bytes()).hexdigest() != '0b0c03e0c5e32fe05750ddb5c7813bb3590eb737d832739fb4097387e0af86d6': raise Exception('Expected verified local liblz4')
dll = c.CDLL(str(lib), winmode=0x900)
dll.LZ4_versionNumber.argtypes = ()
dll.LZ4_versionNumber.restype = c.c_int
if dll.LZ4_versionNumber() != 11000: raise Exception('Wrong LZ4 version')
bound = dll.LZ4_compressBound
bound.argtypes, bound.restype = [c.c_int], c.c_int
args = [c.c_char_p, c.c_void_p, c.c_int, c.c_int]
decompress = dll.LZ4_decompress_safe
decompress.argtypes, decompress.restype = args, c.c_int
samples = json.loads(sys.stdin.buffer.read(85000))
if not isinstance(samples,list) or len(samples)!=7: raise Exception('Need seven public JSON samples')
result = []
for sample in samples:
    raw = base64.b64decode(sample,validate=True)
    if not (0 < len(raw) < 50000): raise Exception('Input length')
    size = bound(len(raw))
    if not 0 < size < 52000: raise Exception('Buffer size')
    encoded = {}
    for mode, extra in [('default',[]),('fast',[4]),('HC',[9])]:
        fn = getattr(dll,'LZ4_compress_'+mode)
        fn.argtypes, fn.restype = args + [c.c_int]*len(extra), c.c_int
        buffer = c.create_string_buffer(size)
        n = fn(raw,buffer,len(raw),size,*extra)
        if not 0 < n <= size: raise Exception('LZ4 compression failed')
        packed = buffer.raw[:n]
        out = c.create_string_buffer(len(raw))
        if decompress(packed,out,len(packed),len(raw)) != len(raw) or out.raw != raw: raise Exception('LZ4 reference failed')
        encoded[mode] = base64.b64encode(packed).decode('ascii')
    result.append(encoded)
print(json.dumps(result))`;
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function samples(label){
 a.match(label,/^run-mozilla-[0-9a-f]{9}$/);
 const folder=path.join(dev,'qa',label);
 a.equal(fs.realpathSync.native(folder).toLowerCase(),folder.toLowerCase());
 a.ok(fs.lstatSync(folder).isDirectory()&&!fs.lstatSync(folder).isSymbolicLink());
 a.deepEqual(fs.readdirSync(folder).sort(),publicCases.map(t=>t[0]).sort());
 return publicCases.map(([name,bytes,sha256])=>{
  const p=path.join(folder,name),info=fs.lstatSync(p);
  a.ok(info.isFile()&&!info.isSymbolicLink()&&info.nlink===1&&info.size===bytes);
  const data=fs.readFileSync(p);
  a.equal(digest(data),sha256,'Unexpected public sample');
  return data;
 });
}
function native(files){
 const options={windowsHide:true,timeout:30000,maxBuffer:1024*1024,encoding:'ascii',
  input:JSON.stringify(files.map(b=>b.toString('base64')))};
 const r=spawnSync('python',['-I','-B','-X','utf8','-c',encode],options);
 a.ok(!r.error&&r.status===0,'Need the expected local WinLibs LZ4 1.10.0 x64 and isolated Python');
 const result=JSON.parse(r.stdout);a.equal(result.length,publicCases.length);return result;
}
function checkInventory(result){
 a.equal(result.status,'passed');a.equal(result.build,verify().manifest);
 a.equal(result.source,fileHash(__filename));a.equal(result.library,reference);
 a.equal(result.upstream,source);a.equal(result.lz4Version,'1.10.0');
 a.equal(result.results.length,publicCases.length);
 for(const [i,row] of result.results.entries()){
  const [name,bytes,hash,leafs,imported]=publicCases[i];
  a.deepEqual([row.name,row.bytes,row.sha256,row.leafs,row.imported],[name,bytes,hash,leafs,imported]);
  a.equal(row.dropped,leafs-imported);a.equal(row.folders,imported);a.equal(row.dates,imported);
  a.equal(row.additionalOnRetry,0);a.equal(row.undone,imported);a.equal(row.remaining,0);
  a.deepEqual(row.blocks.map(b=>b.mode),modeNames);
  for(const b of row.blocks){a.ok(b.bytes>12&&b.bytes<bytes&&b.sameBytes&&b.truncatedRejected);a.match(b.sha256,/^[a-f0-9]{64}$/)}
 }
 return {officialPublicInputs:result.results.length,nativeBlocks:result.results.reduce((n,r)=>n+r.blocks.length,0),
  importedAcrossSeparateExamples:result.results.reduce((n,r)=>n+r.imported,0),notInstalledFirefox:true};
}
function inspect(raw,blocks,index){
 const [name,bytes,sha256,leafs,imported]=publicCases[index];
 const db=new Store(),profile='default',file=raw.toString('utf8'),tree=JSON.parse(file);
 try{
  a.equal(tree.root,'placesRoot');a.equal(tree.guid,'root________');
  const count=e=>Array.isArray(e.children)?e.children.reduce((n,x)=>n+count(x),0):1;
  a.equal(count(tree),leafs);
  const preview=db.importPreview(file,profile);a.equal(preview.format,'Firefox 书签');
  a.equal(preview.dropped,leafs-imported);a.equal(preview.items.length,imported);
  const receipts=modeNames.map(mode=>{
   const block=Buffer.from(blocks[mode],'base64');
   const prefix=Buffer.alloc(12);prefix.write('mozLz40','ascii');prefix.writeUInt32LE(bytes,8);
   const wrapped=Buffer.concat([prefix,block]);
   const text=bookmarkBackup(wrapped);a.ok(Buffer.from(text).equals(raw));
   const next=db.importPreview(text,profile);
   a.deepEqual(next.items,preview.items);a.equal(next.dropped,preview.dropped);
   a.throws(()=>bookmarkBackup(wrapped.subarray(0,wrapped.length-1)),{code:'BAD_FIREFOX_BOOKMARKS'});
   return {mode,bytes:wrapped.length,sha256:digest(wrapped),sameBytes:true,truncatedRejected:true};
  });
  a.equal(db.list('bookmark',profile).length,0);
  const before=preview.items.slice(),countWritten=db.importCommit(preview,profile).count;
  a.equal(countWritten,imported);a.equal(db.list('bookmark',profile).length,imported);
  for(const item of before){
   const url=new URL(item.url);a.ok(['http:','https:'].includes(url.protocol));
   a.ok(!url.username&&!url.password&&!url.hash&&!url.search);
  }
  const again=db.importPreview(file,profile),undone=db.undoImport(profile);
  return {name,bytes,sha256,leafs,imported:countWritten,dropped:preview.dropped,blocks:receipts,
   folders:before.filter(v=>v.folder).length,dates:before.filter(v=>v.ts).length,
   additionalOnRetry:again.items.length,undone,remaining:db.list('bookmark',profile).length};
 }finally{db.close()}
}
function run(arg){
 const target=path.join(root,'reports','mozilla-interop.json');
 if(arg==='--verify'){
  const st=fs.lstatSync(target);a.ok(st.isFile()&&!st.isSymbolicLink()&&st.size<=65536);
  return checkInventory(JSON.parse(fs.readFileSync(target,'utf8')));
 }
 a.ok(/^--samples=run-mozilla-[0-9a-f]{9}$/.test(arg),'Use --verify or --samples=run-mozilla-<approved 9 hex digits>');
 const label=arg.slice(10),rows=samples(label),blocks=native(rows);
 const report={build:verify().manifest,source:fileHash(__filename),upstream:source,library:reference,lz4Version:'1.10.0',
  scope:'Mozilla public JSON in isolated memory databases. LZ4 compressed independently, wrapped here. No real Firefox installation, profile, bookmarks or menu.',
  results:rows.map((r,i)=>inspect(r,blocks[i],i)),status:'passed'};
 const stats=checkInventory(report),encoded=JSON.stringify(report,null,2);
 if(fs.existsSync(target)){
  const st=fs.lstatSync(target);a.ok(st.isFile()&&!st.isSymbolicLink()&&st.size<=65536);
  a.equal(fs.readFileSync(target,'utf8'),encoded,'An earlier report exists');
 }else fs.writeFileSync(target,encoded,{flag:'wx'});
 return stats;
}
if(require.main===module){
 try{a.equal(process.argv.length,3);console.log('Mozilla compatibility:',run(process.argv[2]))}
 catch(e){console.error('Public bookmarks evidence failed',e.code,String(e.stack||'').match(/mozilla-interop\.cjs:\d+:\d+/)?.[0]);process.exitCode=1}
}
module.exports={run};
