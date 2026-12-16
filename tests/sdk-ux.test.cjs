'use strict';
const test=require('node:test'),a=require('node:assert/strict');
const {Readiness}=require('../engines/desktop/readiness.cjs');
const {Client,TaskSpace}=require('../packages/sdk/index.cjs');
const {Store}=require('../packages/storage/index.cjs'),{Broker}=require('../packages/broker/index.cjs'),{FakeBrowser}=require('./fake-browser.cjs');
const {fault}=require('../packages/policy/index.cjs');
test('Readiness tracks only approved task counts, has a 500 ms quiet window and no history after drop',()=>{
 let time=0;const r=new Readiness(()=>time),p={doc:1,loaded:true,loading:false},other={doc:2,loaded:true,loading:false};
 r.bind(p);r.bind(other);r.domReady(p);
 a.equal(r.state(p,'domcontentloaded').ready,true);a.equal(r.state(other,'domcontentloaded').ready,false);
 r.start(p,{id:5,resourceType:'xhr',url:'https://sensitive.example/?nonce=secret',headers:{'X-Literal':'discard'}});
 r.start(p,{id:5,resourceType:'xhr'});time=900;
 a.deepEqual(r.state(p,'networkidle'),{ready:false,pending:1,kinds:{xhr:1}});
 a.equal(r.state(other,'networkidle').ready,true);r.end({id:5});time+=499;
 a.equal(r.state(p,'networkidle').ready,false);time++;a.equal(r.state(p,'networkidle').ready,true);
 p.doc++;a.equal(r.state(p,'domcontentloaded').ready,false);
 r.start(p,{id:7,resourceType:'xhr'});r.drop(p);a.equal(r.pending.size,0);a.throws(()=>r.state(p,'networkidle'),{code:'UNOBSERVABLE'});
});
test('Same-page addressed actions and round-end status are independent of the foreground and do not expose tokens',async t=>{
 const adapter=new FakeBrowser(),store=new Store(),broker=new Broker(store,adapter);
 t.after(()=>{broker.shutdown();store.close()});
 const user=broker.addSpace({name:'Foreground'}),space=broker.addSpace({name:'A',owner:'unit',personal:false,allowed:['https://owned.example'],capabilities:['navigate']});
 const client=new Client(r=>broker.call('unit',r)),task=await client.useTaskSpace({spaceId:space.id,token:space.token});
 const pages=[];for(let i=1;i<=5;i++)pages.push(await task.newPage('https://owned.example'));
 a.equal(pages[3].advice,undefined);a.equal(pages[4].advice,'REUSE_OPEN_PAGES');
 const page=await client.page(task.handle(),'p4');a.equal(page.label,'p4');a.equal(page.targetId,pages[3].targetId);
 await a.rejects(client.page(task.handle(),'p0'),{code:'PAGE_NOT_FOUND'});
 a.equal(broker.active,user.id);a.equal(space.active,pages[0].targetId);
 const statuses=[];await task.round(async()=>page.title(),s=>statuses.push(s));await task.handOff();
 await a.rejects(task.round(async()=>page.title(),s=>statuses.push(s)),{code:'CONTROL_LOST'});
 a.deepEqual(statuses.map(x=>x.label),['运行中','需要你']);a.equal(JSON.stringify(statuses).includes(space.token),false);
 await broker.resume(space);await task.waitForControl();await task.finish();a.equal((await task.roundStatus()).label,'已完成');
});
test('An unreachable scheduler, alien status or expired token never masquerades as completion',async()=>{
 for(const rpc of [()=>new Promise(()=>{}),()=>Promise.reject(fault('ACCESS_DENIED')),async()=>({spaceId:'other',state:'finished'})]){
  const task=new TaskSpace(new Client(rpc),{spaceId:'s1',token:'synthetic',ownership:{epoch:4}});
  a.deepEqual(await task.roundStatus(10),{spaceId:'s1',state:'unknown',label:'未知'});
 }
});
test('Read timeout has one bounded retry, rechecks identity, and cannot restart on revoked control',async t=>{
 const adapter=new FakeBrowser(),store=new Store(),broker=new Broker(store,adapter);
 t.after(()=>{broker.shutdown();store.close()});
 const s=broker.addSpace({name:'T',owner:'fake',identity:'team-a',personal:false,allowed:['https://owned.example']});
 const p=await broker.newPage(s,{url:'https://owned.example'}),client=new Client(r=>broker.call('fake',r));
 const task=await client.useTaskSpace({spaceId:s.id,token:s.token});let reads=0;
 adapter.snapshot=async()=>{reads++;adapter.data.get(p.id).identity='team-b';throw Object.assign(fault('UNOBSERVABLE'),{observationTimedOut:true})};
 await a.rejects(task.page().snapshot(),{code:'IDENTITY_MISMATCH'});a.equal(reads,1);a.equal(s.state,'waiting');
 a.equal(p.events.history.filter(x=>x.type==='observation.retry').length,1);
});
