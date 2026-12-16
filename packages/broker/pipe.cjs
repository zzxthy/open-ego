'use strict';
const net=require('node:net'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {id,equal,shortText,check,safeError,fault}=require('../policy/index.cjs');
function sign(key,body){return crypto.createHmac('sha256',key).update(JSON.stringify(body)).digest('base64url')}
const pipeAddress=name=>String.raw({raw:['\\\\.\\pipe\\open-ego-']})+name;
class LocalPipe {
 constructor(broker,folder){
  this.broker=broker;this.folder=folder;this.descriptor=path.join(folder,'active.json');this.endpoint=pipeAddress(id());this.sessions=new Map();this.pins=new Map();this.replays=new Map();this.sockets=new Set();
 }
 issue(profile='default'){
  check(this.broker.profile(profile),'PROFILE_NOT_FOUND');
  const code=id('oe_');this.pins.set(code,{profile,expires:Date.now()+90000});return {code,seconds:90};
 }
 pair(code,label){
  const pin=this.pins.get(code);check(pin&&pin.expires>Date.now(),'INVALID_PAIRING');
  this.pins.delete(code);
  const client=id('client_'),secret=id()+id(),expires=Date.now()+3600000;
  this.sessions.set(client,{secret,expires,profile:pin.profile});
  this.broker.clients.set(client,{label:shortText(label,48)||'Local SDK',profiles:[pin.profile],expires});this.broker.emit('change');return {client,secret,expires,endpoint:this.endpoint};
 }
 revoke(client){
  this.sessions.delete(client);this.broker.clients.delete(client);
  for(const s of this.broker.spaces.values())if(s.owner===client&&['running','review','manual','waiting'].includes(s.state))this.broker.cancel(s,'CLIENT_REVOKED');
  this.broker.emit('change');
 }
 async accept(row){
  if(row?.pair)return this.pair(row.pair,row.label);
  const {client,auth,body}=row||{},cred=this.sessions.get(client);check(cred&&cred.expires>Date.now(),'NOT_PAIRED');
  check(body?.nonce&&typeof body.nonce==='string'&&body.nonce.length<=64&&Math.abs(Date.now()-body.timestamp)<30000,'STALE_REQUEST');
  check(equal(sign(cred.secret,body),auth),'INVALID_SIGNATURE');
  check(!this.replays.has(body.nonce),'REPLAY');this.replays.set(body.nonce,Date.now());
  if(['createTaskSpace','taskSpace','claimTaskSpace','takeOverTaskSpace'].includes(body.request?.op)){
   check((body.request.profile||'default')===cred.profile,'PROFILE_NOT_APPROVED');
  }
  return this.broker.call(client,body.request);
 }
 handle(socket){
  if(this.sockets.size>=32)return socket.destroy();this.sockets.add(socket);socket.once('close',()=>this.sockets.delete(socket));
  socket.on('error',()=>{});socket.setTimeout(130000,()=>socket.destroy());
  socket.setEncoding('utf8');let data='',done=false;
  socket.on('data',async part=>{
   if(done)return;data+=part;if(Buffer.byteLength(data)>262144){done=true;socket.destroy();return}
   if(!data.includes('\n'))return;done=true;
   try{
    const result=await this.accept(JSON.parse(data.trim()));const payload=JSON.stringify({ok:true,result});
    check(Buffer.byteLength(payload)<3*1024*1024,'RESPONSE_LIMIT');socket.end(payload+'\n');
   }catch(e){socket.end(JSON.stringify({ok:false,...safeError(e)})+'\n')}
  });
 }
 start(){
  check(process.platform==='win32','WINDOWS_REQUIRED');const server=net.createServer(socket=>this.handle(socket));this.server=server;
  this.timer=setInterval(()=>{
   for(const [k,t]of this.replays)if(Date.now()-t>65000)this.replays.delete(k);
   for(const [k,p]of this.pins)if(Date.now()>p.expires)this.pins.delete(k);
   for(const [k,v]of this.sessions)if(Date.now()>v.expires)this.revoke(k);
  },10000);this.timer.unref();
  return new Promise((resolve,reject)=>{server.on('error',reject);server.listen(this.endpoint,()=>{
   fs.mkdirSync(this.folder,{recursive:true});fs.writeFileSync(this.descriptor,JSON.stringify({endpoint:this.endpoint,version:1}),{mode:0o600});resolve();
  })});
 }
 close(){
  clearInterval(this.timer);for(const s of this.sockets)s.destroy();this.server?.close();
  try{if(JSON.parse(fs.readFileSync(this.descriptor)).endpoint===this.endpoint)fs.unlinkSync(this.descriptor)}catch{}
 }
}
module.exports={LocalPipe,sign,pipeAddress};
