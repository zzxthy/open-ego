'use strict';
const test=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const {Store,settings,seal,unseal}=require('../packages/storage/index.cjs');
const {inventory,verifyFolder,verifySigned,switchVersion}=require('../packages/storage/releases.cjs');
const {LocalPipe,sign}=require('../packages/broker/pipe.cjs');
const {Files}=require('../packages/broker/files.cjs');
const {web,origin,origins,scopes,controlFor,policyFor,cleanUrl,redact,safeName,digest,id}=require('../packages/policy/index.cjs');
const {define,run}=require('../packages/workflow/index.cjs');
const {manage}=require('../tools/skills.cjs');
const {chat,models}=require('../packages/assistant/index.cjs');
const url='https://owned.example';
function temp(t){
 const root=path.resolve(os.tmpdir()),dir=fs.mkdtempSync(path.join(root,'open-ego-unit-'));
 t.after(()=>{
  a.equal(path.dirname(dir),root);a.ok(/^open-ego-unit-[\w-]+$/.test(path.basename(dir)));
  a.equal(fs.lstatSync(dir).isSymbolicLink(),false);a.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(root));
  // Walk only the disposable records this test created. Never follow links.
  function dispose(folder){
   for(const name of fs.readdirSync(folder)){
    const f=path.join(folder,name);if(path.dirname(f)!==folder||fs.lstatSync(f).isSymbolicLink())throw Error('Unexpected link in test data');
    if(fs.lstatSync(f).isDirectory())dispose(f);else fs.unlinkSync(f);
   }fs.rmdirSync(folder);
  }dispose(dir);
 });return dir;
}
test('T06 · URL parser rejects credential, filesystem, protocol, control and origin confusion',()=>{
 for(const x of ['file:///a','data:text/plain,b','about:blank','javascript:1','https://demo:demo@owned.example','https://owned.example\\@other.example','http://a/\u001f'])a.throws(()=>web(x));
 a.throws(()=>web(url+'.bad.example',[url]),{code:'ORIGIN_DENIED'});
 a.throws(()=>origins([url+'/view']),{code:'ORIGIN_ONLY'});a.equal(origin('unsafe'),'');
 a.deepEqual(origins([url,url+':443']),[url]);a.deepEqual(scopes(['capture','capture']),['read','capture']);
 a.throws(()=>scopes(['all']),{code:'BAD_CAPABILITY'});
 for(const [op,scope] of Object.entries({'fileChooser.setFiles':'files',startRecording:'capture','keyboard.down':'interact',goto:'navigate',snapshot:'read'}))a.equal(controlFor(op),scope);
 a.equal(policyFor({label:'confirm'},'click'),'approval');a.equal(policyFor({label:'password'},'fill'),'manual');
});
test('T06 · local protocol signs the full body, rejects replay, expiry, forged scope, revoked client',async()=>{
 const calls=[],gate={profile:()=>true,clients:new Map(),spaces:new Map(),emit(){},call:async(key,request)=>calls.push(request.op)};
 const pipe=new LocalPipe(gate,'test-only'),pin=pipe.issue('second'),session=pipe.pair(pin.code,'test');
 a.throws(()=>pipe.pair(pin.code,'test'),{code:'INVALID_PAIRING'});
 function row(request={op:'profiles'},timestamp=Date.now()){
  const body={timestamp,nonce:id(),request};return {body,client:session.client,auth:sign(session.secret,body)};
 }
 const ok=row();a.equal(await pipe.accept(ok),1);await a.rejects(pipe.accept(ok),{code:'REPLAY'});
 const forged=row();forged.body.request.op='listTaskSpaces';await a.rejects(pipe.accept(forged),{code:'INVALID_SIGNATURE'});
 await a.rejects(pipe.accept(row({},Date.now()-90000)),{code:'STALE_REQUEST'});
 await a.rejects(pipe.accept(row({op:'createTaskSpace',profile:'default'})),{code:'PROFILE_NOT_APPROVED'});
 pipe.revoke(session.client);await a.rejects(pipe.accept(row()),{code:'NOT_PAIRED'});a.deepEqual(calls,['profiles']);
});
test('T13 · Windows filenames, empty/partial downloads and replacement are rejected',async t=>{
 const dir=temp(t),files=new Files(dir),space={id:'space'},page={id:'p',label:'p1'};
 for(const raw of ['..','NUL','com1.csv','Aux.','prn'])a.throws(()=>safeName(raw),{code:'INVALID_NAME'});
 const e=files.allocate(space,page,'safe.txt',url+'/f?secret=example');
 a.equal(files.public(e).path,undefined);a.equal(files.public(e).url,url+'/f');
 fs.writeFileSync(e.path,'');await a.rejects(files.complete(e),{code:'INCOMPLETE_DOWNLOAD'});
 e.expected=4;fs.writeFileSync(e.path,'abc');await a.rejects(files.complete(e),{code:'INCOMPLETE_DOWNLOAD'});
 fs.writeFileSync(e.path,'abcd');const result=await files.complete(e);a.equal(result.sha256,digest('abcd'));
 fs.writeFileSync(e.path,'abcd!');await a.rejects(files.save(e,path.join(dir,'result.txt')),{code:'FILE_CHANGED'});
 a.equal(fs.existsSync(path.join(dir,'result.txt')),false);files.delete(e);a.ok(!files.entries.size);
});
test('T14 · grant rejected after change, navigation, handoff or expiry; no path returned',async t=>{
 const dir=temp(t),files=new Files(dir),space={id:'space',epoch:2},page={id:'p'},file=path.join(dir,'approved.txt');fs.writeFileSync(file,'original');
 const [grant]=await files.approve([file],space,page,url);a.deepEqual(Object.keys(grant).sort(),['name','size','token']);
 const resolve=(s=space,p=page,u=url)=>files.resolve([grant.token],s,p,u,false);
 await a.rejects(resolve({...space,epoch:3}),{code:'FILE_DENIED'});await a.rejects(resolve(space,{id:'p2'}),{code:'FILE_DENIED'});
 await a.rejects(resolve(space,page,url+'/other'),{code:'FILE_DENIED'});fs.writeFileSync(file,'modified');
 await a.rejects(resolve(),{code:'FILE_CHANGED'});files.grants.get(grant.token).until=0;await a.rejects(resolve(),{code:'FILE_DENIED'});
});
test('T18 · redaction removes email, query, long identifiers and secrets',()=>{
 const removed=redact('Email test@example.org; Authorization: Bearer secret-token; 1234567890123456; password=hidden; '+('a'.repeat(42)));
 a.doesNotMatch(removed,/test@|secret-token|7890123|hidden|aaaaaa/);
 a.equal(cleanUrl(url+'/path/12345678?a=secret#private'),url+'/path/[redacted]');
 a.equal(cleanUrl(url+'/path',false),url);
});
test('T19 · file-backed journal crash recovery and transaction rollback preserve earlier good state',t=>{
 const folder=temp(t),db=new Store(folder);db.set('version',1);
 a.throws(()=>db.transaction(()=>{db.set('version',9);throw Error('stop')}));a.equal(db.get('version'),1);
 db.mark('pending','h','PENDING');db.mark('success','done','SUCCEEDED');db.close();
 const other=new Store(folder);a.equal(other.receipt('pending').status,'OUTCOME_UNKNOWN');a.equal(other.uncertain('h'),true);
 a.equal(other.uncertain('done'),false);other.close();
});
test('T21 · import preview is inert; HTML and safe portable object deduplicate and undo only their changes',()=>{
 const db=new Store();db.remember('bookmark','default',url+'/old','Original');
 const html='<a href="javascript:1">skip</a><a href="'+url+'/old">duplicate</a><a HREF="'+url+'/new?q=private">A &amp; B</a>';
 const preview=db.importPreview(html,'default');a.deepEqual(preview,{items:[{url:url+'/new',title:'A & B'}],dropped:2});
 a.equal(db.list('bookmark','default').length,1);a.equal(db.importCommit(preview,'default').count,1);
 a.equal(db.importPreview(html,'default').dropped,3);a.equal(db.importCommit(db.importPreview(html,'default'),'default').count,0);a.equal(db.undoImport('default'),1);a.equal(db.list('bookmark','default')[0].title,'Original');
 const json=JSON.stringify({bookmarks:[{url:url+'/x',title:'X'}],settings:{theme:'dark'},profile:{name:'Ignored'}});
 a.equal(db.importCommit(db.importPreview(json,'default'),'default').count,1);a.equal(db.prefs.theme,'system');a.equal(db.profileList[0].id,'default');
 a.throws(()=>db.importPreview('{"settings":{}}','default'),{code:'BAD_IMPORT'});
 a.throws(()=>db.importPreview('x'.repeat(4*1024*1024+1),'default'),{code:'IMPORT_TOO_LARGE'});db.close();
});
test('T21 · individual profile deletion clears only that profile, latest preferences obey bounds',()=>{
 const db=new Store();const created=db.profile('add',{name:'Temporary',color:'bad'}).at(-1);a.equal(created.color,'#5578d6');
 for(const p of ['default',created.id]){
  db.remember('history',p,url+'/example','history');db.set('permissions:'+p,[1]);db.set('styles:'+p,[2]);
 }
 db.set('restore',[{profile:created.id},{profile:'default'}]);a.throws(()=>db.profile('remove',{id:created.id,confirm:'other'}),{code:'CONFIRM_PROFILE'});
 db.profile('remove',{id:created.id,confirm:created.name});a.deepEqual(db.get('restore'),[{profile:'default'}]);a.equal(db.get('styles:'+created.id),undefined);
 a.equal(db.list('history',created.id).length,0);a.equal(db.list('history','default').length,1);
 db.updatePrefs({history:false});a.equal(db.remember('history','default',url+'/no','no'),false);
 const prefs=settings({zoom:100,theme:'broken',retainDays:900,other:4});a.equal(prefs.zoom,2);a.equal(prefs.theme,'system');a.equal(prefs.retainDays,90);a.equal(prefs.other,undefined);db.close();
});
test('T22 · Ed25519 manifest rejects wrong test key, changed bytes and injected files',t=>{
 const dir=temp(t);fs.writeFileSync(path.join(dir,'a.bin'),'QA only');const files=inventory(dir);a.ok(verifyFolder(dir,{files}));
 const text=JSON.stringify({version:'0.2.0',files});const pair=crypto.generateKeyPairSync('ed25519'),other=crypto.generateKeyPairSync('ed25519');
 const signature=crypto.sign(null,Buffer.from(text),pair.privateKey).toString('base64');
 a.ok(verifySigned(dir,text,signature,pair.publicKey));a.throws(()=>verifySigned(dir,text,signature,other.publicKey),{code:'SIGNATURE_REJECTED'});
 fs.writeFileSync(path.join(dir,'a.bin'),'Changed');a.throws(()=>verifySigned(dir,text,signature,pair.publicKey),{code:'ARTIFACT_CHANGED'});
 fs.writeFileSync(path.join(dir,'b.bin'),'Extra');a.throws(()=>verifyFolder(dir,{files}),{code:'ARTIFACT_COUNT_CHANGED'});
});
test('T21/T28 · selective portable import never adds permission, auth or history and rolls back only its batch',()=>{
 const source=new Store(),dest=new Store();
 source.remember('bookmark','default',url+'/first?private=1','One');
 source.remember('reading','default',url+'/second#anchor','Second');
 source.remember('history','default',url+'/visited','Private');
 source.set('permissions:default',[{origin:url,enabled:true}]);source.updatePrefs({theme:'dark',motion:false,diagnostics:true,history:false});
 const data=source.exportProfile('default');
 a.equal(data.settings.diagnostics,undefined);a.equal(data.profile.id,undefined);
 a.doesNotMatch(JSON.stringify(data),/private|anchor|visited|permissions|diagnostics/);
 data.history=[{url:url+'/visited'}];data.settings.history=false;data.settings.graphics='software';data.settings.zoom=99;
 const preview=dest.importPreview(JSON.stringify(data),'default');a.equal(preview.reading.length,1);a.equal(preview.changes.length,2);
 const basic=dest.importCommit(preview,'default');a.equal(basic.count,1);a.equal(dest.list('reading','default').length,0);a.equal(dest.prefs.theme,'system');
 const added=dest.importCommit(preview,'default',{reading:true,appearance:true});a.equal(added.count,3);
 a.equal(dest.list('history','default').length,0);a.equal(dest.prefs.theme,'dark');a.equal(dest.prefs.history,true);a.equal(dest.prefs.graphics,'default');a.equal(dest.prefs.zoom,1);
 dest.updatePrefs({theme:'light'});dest.updatePrefs({theme:'dark'});a.equal(dest.undoImport('default'),2);
 a.equal(dest.prefs.theme,'dark');a.equal(dest.prefs.motion,true);a.equal(dest.list('reading','default').length,0);a.equal(dest.list('bookmark','default').length,1);
 source.close();dest.close();
});
test('T21/T28 · stale appearance preview prevents all changes, invalid schemas refuse import',()=>{
 const db=new Store(),data=db.exportProfile('default');
 data.settings.theme='dark';data.reading.push({url});const preview=db.importPreview(JSON.stringify(data),'default');
 db.updatePrefs({theme:'light'});a.throws(()=>db.importCommit(preview,'default',{appearance:true,reading:true}),{code:'IMPORT_STALE'});
 a.equal(db.list('reading','default').length,0);a.equal(db.prefs.theme,'light');
 data.schema='foreign';a.throws(()=>db.importPreview(JSON.stringify(data),'default'),{code:'BAD_IMPORT'});
 a.equal(db.get('lastBatch:default',null),null);db.close();
});
test('T22 · bad release does not change selection and verified rollback retains previous version',t=>{
 const dir=temp(t);for(const v of ['0.1.0','0.2.0'])fs.mkdirSync(path.join(dir,v));
 a.deepEqual(switchVersion(dir,'0.1.0',()=>true),{current:'0.1.0',previous:null});
 a.throws(()=>switchVersion(dir,'0.2.0',()=>false),{code:'VERIFICATION_FAILED'});a.equal(JSON.parse(fs.readFileSync(path.join(dir,'current.json'),'utf8')).current,'0.1.0');
 a.throws(()=>switchVersion(dir,'../1.2.3',()=>true),{code:'BAD_RELEASE_VERSION'});
 a.equal(switchVersion(dir,'0.2.0',()=>true).previous,'0.1.0');a.equal(switchVersion(dir,'0.1.0',()=>true).previous,'0.2.0');
});
test('T23 · workflow stops at changed origin; no persistent refs, secrets or arbitrary script',async()=>{
 const target={role:'textbox',name:'团队名称'},steps=[{op:'fill',target,param:'name'},{op:'title'}],options={name:'review',url,steps};
 for(const bad of [{op:'evaluate'},{op:'click',target:{role:'button',name:'@e17'}},{op:'fill',target,param:'secret'}])a.throws(()=>define({...options,steps:[bad]}));
 a.throws(()=>define({...options,url:url+'?key=x'}),{code:'CLEAN_URL_REQUIRED'});
 const flow=define(options);let i=0;const page={url:()=>i?url+'.invalid':url,fill:async(t,v)=>{a.equal(v,'Example');i++},title:()=>a.fail('must not continue')};
 await a.rejects(run(flow,page,{}),{code:'MISSING_PARAMETER'});await a.rejects(run(flow,page,{name:'Example'}),{code:'ORIGIN_CHANGED'});a.equal(i,1);
});
test('T09/T23 · bounded pagination validates distinct keys, counts and origin before continuing',async()=>{
 const op={op:'pageTables',target:{role:'button',name:'下一页'},maxPages:2,expectedRows:3};
 const make=step=>define({name:'表格核对',url,steps:[step]});
 for(const patch of [{expectedRows:0},{maxPages:20},{index:-1},{target:{role:'button',name:'购买'}}])a.throws(()=>make({...op,...patch}),{code:'INVALID_TABLE_STEP'});
 let n=0,keys=['2','3'];const page={url:async()=>url,evaluate:async()=>{
  const list=n?keys:['1','2'];return [{headers:['id'],keys:list,rows:list.map(x=>[x])}];
 },click:async()=>{n++}};
 await a.rejects(run(make(op),page),{code:'TABLE_KEY_CONFLICT'});a.equal(n,1);
 n=0;keys=['3'];await a.rejects(run(make({...op,expectedRows:4}),page),{code:'TABLE_COUNT_MISMATCH'});a.equal(n,1);
 n=0;const [ok]=await run(make(op),page);a.deepEqual(ok.keys,['1','2','3']);a.equal(ok.databaseCompleteness,'unknown');a.equal(n,1);
});
test('T23 · opt-in recipe suggestions are scoped, content-free, versioned, and revocable during a run',()=>{
 const library=require('../packages/workflow/library.cjs'),store=new Store(),profile='default';
 const values={name:'Example',url,steps:[{op:'title'}]},key=library.save(store,profile,values);
 const rev=library.list(store,profile)[0].revision,prepare=()=>library.prepare(store,profile,key,rev);
 a.equal(prepare().proof,null);a.equal(library.overview(store,'other').flows.length,0);
 library.configure(store,profile,true);const {proof}=prepare();
 for(let i=0;i<2;i++)a.equal(library.record(store,profile,proof,true),true);
 a.equal(library.overview(store,profile).flows[0].usage.recommended,true);
 a.doesNotMatch(JSON.stringify(store.get('reuse:default',{})),/Example|owned|https|title/);
 library.record(store,profile,proof,false);a.equal(library.overview(store,profile).flows[0].usage.recommended,false);
 library.configure(store,profile,false);a.equal(store.get('reuse:default',{}),null);
 library.configure(store,profile,true);a.equal(library.record(store,profile,proof,true),false);
 const next=prepare().proof;library.save(store,profile,{...values,name:'Edited'},key,rev);
 a.equal(library.record(store,profile,next,true),false);a.throws(prepare,{code:'WORKFLOW_CHANGED'});
 a.throws(()=>library.remove(store,profile,key,rev),{code:'WORKFLOW_CHANGED'});
 const edited=library.list(store,profile)[0];library.remove(store,profile,key,edited.revision);
 a.equal(library.list(store,profile).length,0);store.close();
});
test('T17/T23 · seven isolated host templates install and remove, refuse to overwrite edits',t=>{
 const sandbox=temp(t),list=manage('list',null,sandbox);a.equal(list.length,7);a.ok(list.every(r=>!r.installed&&!r.hostVerified));
 for(const {host}of list){a.ok(manage('install',host,sandbox).ok);a.ok(manage('install',host,sandbox).ok);a.ok(manage('remove',host,sandbox).ok)}
 manage('install','codex',sandbox);fs.appendFileSync(path.join(sandbox,'.codex/skills/open-ego/SKILL.md'),'LOCAL EDIT');
 for(const op of ['install','remove'])a.throws(()=>manage(op,'codex',sandbox),{code:'EXISTING_SKILL_CHANGED'});
});
test('T17 · Windows CLI help, JSON parsing and status codes work in a private user directory',t=>{
 const sandbox=temp(t),entry=path.resolve(__dirname,'../apps/cli/index.cjs');
 const invoke=(op,input='')=>spawnSync(process.execPath,[entry,op],{input,encoding:'utf8',windowsHide:true,env:{...process.env,LOCALAPPDATA:sandbox}});
 const version=invoke('version');a.equal(version.status,0);a.equal(JSON.parse(version.stdout).protocol,1);a.match(invoke('help').stdout,/open-ego run/);
 a.equal(invoke('status').status,3);a.equal(JSON.parse(invoke('pair','bad').stdout).code,'BAD_JSON');a.equal(invoke('pair','{}').status,2);
});
test('T29 · loopback model opt-in uses redacted preview; incremental UTF-8 and final line preserved',async()=>{
 const delta=[],signal=new AbortController().signal;
 const transport=async(endpoint,opts)=>{
  if(endpoint.endsWith('tags'))return Response.json({models:[{name:'local:1'}]});
  a.equal(endpoint,'http://127.0.0.1:11434/api/chat');a.equal(opts.redirect,'error');a.doesNotMatch(opts.body,/user@example|hidden/);
  a.equal(JSON.parse(opts.body).messages[0].role,'user');const bytes=Buffer.from('{"message":{"content":"已"}}\n{"message":{"content":"完成"},"done":true}');
  return {ok:true,body:[bytes.subarray(0,25),bytes.subarray(25)]};
 };
 const answer=await chat({model:'local:1',messages:[{role:'system',content:'user@example.org password=hidden'}],signal,onToken:x=>delta.push(x)},transport);
 a.equal(answer,'已完成');a.deepEqual(delta,['已','已完成']);
 a.deepEqual(await models(async()=>{throw Error('offline')}),[]);await a.rejects(chat({model:'bad model',messages:[]},transport),{code:'BAD_MODEL'});
});
test('T29 · a fresh, exact preview is required; history off by default, stop, clear and late responses isolated',async()=>{
 const {Conversation}=require('../packages/assistant/conversation.cjs'),c=new Conversation(),other=new Conversation(),calls=[];
 const transport=async(endpoint,opts)=>{
  if(endpoint.endsWith('tags'))return Response.json({models:[{name:'owned-local'}]});
  const body=JSON.parse(opts.body);calls.push(body);
  return new Response('{"message":{"role":"assistant","content":"仅回答，不执行"},"done":true}');
 };
 const send=(p,t=transport)=>c.send({ticket:p.ticket,confirm:true},t,()=>{},()=>false);
 await c.discover(transport);
 const request={model:'owned-local',text:'Contact user@example.org token=hidden'};
 const first=c.preview(request),p=c.preview(request);a.doesNotMatch(JSON.stringify(p),/example.org|hidden/);
 await a.rejects(send(first),{code:'CHAT_PREVIEW_REQUIRED'});a.equal(calls.length,0);p.messages[0].content='changed';
 await send(p);a.doesNotMatch(JSON.stringify(calls),/changed|hidden/);a.equal(c.view().unread,1);
 await a.rejects(send(p),{code:'CHAT_PREVIEW_REQUIRED'});a.equal(calls.length,1);
 a.equal(c.preview(request).messages.length,1);a.equal(c.preview({...request,context:true}).messages.length,3);
 const backup=c.backup();a.equal(other.view().messages.length,0);
 a.throws(()=>c.restore(backup),{code:'CHAT_NOT_EMPTY'});a.equal(other.restore(backup).count,2);
 let release,started;const waiting=new Promise(ok=>{started=ok});
 const late=send(c.preview(request),async url=>url.endsWith('tags')?Response.json({models:[{name:'owned-local'}]}):new Promise(ok=>{release=ok;started()}));
 await waiting;c.clear();
 release(new Response('{"message":{"content":"late"},"done":true}'));await late;
 a.deepEqual(c.view().messages,[]);a.equal(c.reply,'');a.equal(c.error,'');a.equal(c.view().busy,false);
 a.equal(other.view().messages.length,2);a.equal(calls.length,1);
});
test('T29 · malformed or truncated streams are not answers, retry still requires a new preview',async()=>{
 const {Conversation}=require('../packages/assistant/conversation.cjs'),c=new Conversation();
 const transport=async(url,opts)=>url.endsWith('tags')?Response.json({models:[{name:'local'}]}):new Response('{"message":{"content":"incomplete"}}');
 await c.discover(transport);
 const p=c.preview({model:'local',text:'问题'});await c.send({ticket:p.ticket,confirm:true},transport,()=>{},()=>false);
 a.ok(c.error);a.equal(c.view().messages.length,1);a.equal(c.view().reply,'');a.equal(c.view().busy,false);
 const retry=c.preview({model:'local',retry:true,context:true});a.equal(retry.messages.length,1);
 a.notEqual(p.ticket,retry.ticket);c.stop();
 await a.rejects(c.send({ticket:retry.ticket,confirm:true},transport,()=>{},()=>false),{code:'CHAT_PREVIEW_REQUIRED'});
});
test('T29 · explicitly cloud-backed entries, ambiguous duplicates and changes after preview never receive content',async()=>{
 const {Conversation}=require('../packages/assistant/conversation.cjs'),c=new Conversation();
 let consulted=0,sent=0;
 const transport=async(url,opts)=>{
  if(!url.endsWith('tags')){sent++;return new Response('{"done":true}')}
  a.equal(opts.body,undefined);
  return Response.json({models:[{name:'model:cloud'},{name:'x-cloud:1'},{name:'remote',remote_host:'cloud.invalid'},
   {name:'nested',details:{remote_model:'other'}},{name:'ambiguous'},{name:'ambiguous',remote_model:'x'},
   {name:'at-review',remote_host:consulted++?'cloud.invalid':''}]});
 };
 a.deepEqual(await c.discover(transport),['at-review']);const preview=c.preview({model:'at-review',text:'only after consent'});
 await c.send({ticket:preview.ticket,confirm:true},transport,()=>{},()=>false);
 a.equal(sent,0);a.equal(consulted,2);a.ok(c.error);
 await a.rejects(chat({model:'x:cloud',messages:[]},transport),{code:'BAD_MODEL'});a.equal(sent,0);
});
test('T30 · authenticated offline backup blocks tamper and wrong passphrase',()=>{
 const data=[{title:'example',url}],password='fictional-example-value';a.throws(()=>seal(data,'short'),{code:'WEAK_PASSPHRASE'});
 const first=seal(data,password);a.notEqual(first,seal(data,password));a.deepEqual(unseal(first,password),data);
 a.throws(()=>unseal(first,'other'),{code:'BAD_BACKUP'});const fields=first.split('.'),body=Buffer.from(fields[4],'base64');body[0]^=1;fields[4]=body.toString('base64');
 a.throws(()=>unseal(fields.join('.'),password),{code:'BAD_BACKUP'});
});
test('T15 · approval proof binds document, epoch, same-origin endpoint, resource type and exact body',()=>{
 const {expectedSubmission,matchesSubmission}=require('../packages/policy/approval.cjs');
 const info={method:'POST',url:url+'/write',fields:[['name','review record']]},plan=expectedSubmission(info,url);
 a.deepEqual(plan.preview,info.fields);a.equal(expectedSubmission({...info,url:url+'.other/write'},url),null);
 const approval={origin:url,doc:2,epoch:3,until:Date.now()+1000,plan},state={epoch:3,doc:2};
 const req={url:info.url,method:'POST',resourceType:'mainFrame',uploadData:[{bytes:Buffer.from('name=review+record')}]};
 a.equal(matchesSubmission(approval,req,state),true);
 for(const change of [{url:url+'/different'},{method:'PUT'},{resourceType:'xhr'},{uploadData:[{bytes:Buffer.from('name=modified+body')}]},{uploadData:[{file:'blocked'}]}])a.equal(matchesSubmission(approval,{...req,...change},state),false);
 for(const change of [{epoch:4},{doc:3}])a.equal(matchesSubmission(approval,req,{...state,...change}),false);
 a.equal(matchesSubmission({...approval,until:1},req,state),false);
});
test('T27 · MV3 theme colors install disabled, switch atomically and reject all script/permission manifests',()=>{
 const {theme,example,update}=require('../packages/storage/themes.cjs');
 const input=JSON.stringify(example);let list=update([],'install',input);
 a.equal(list[0].enabled,false);a.equal(list[0].colors.frame,'#d0e5e1');
 list=update(list,'enable',list[0].id);a.ok(list[0].enabled);
 list=update(list,'install',JSON.stringify({...example,name:'Second'}));list=update(list,'enable',list[1].id);
 a.deepEqual(list.map(t=>t.enabled),[false,true]);list=update(list,'remove',list[1].id);a.equal(list.length,1);
 for(const payload of [{manifest_version:2},{theme:{colors:{frame:[-10,128,300]}}},{permissions:['tabs']},{background:{service_worker:'worker.js'}},{content_scripts:[]},{theme:{...example.theme,images:{}}}])a.throws(()=>theme(JSON.stringify({...example,...payload})),{code:'BAD_THEME'});
});

test('T18 / observed reads flush on review and shutdown; mutation and audit are one durable transaction',t=>{
 const folder=temp(t),db=new Store(folder);db.audit('scope','snapshot','OK','brief',true);a.equal(db.records()[0].op,'snapshot');
 db.mark('one','proof','PENDING');db.completeAction('one','proof','scope','click','OK');a.equal(db.receipt('one').status,'OK');
 db.audit('scope','evaluate','OK','brief',true);db.close();const reopen=new Store(folder);
 a.deepEqual(reopen.records().map(e=>e.op).sort(),['click','evaluate','snapshot']);a.equal(reopen.receipt('one').status,'OK');reopen.close();
});