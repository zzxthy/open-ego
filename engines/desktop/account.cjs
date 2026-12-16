'use strict';
const {dialog,safeStorage,nativeTheme}=require('electron');
const {Vault}=require('../../packages/storage/vault.cjs');
const {check,fault}=require('../../packages/policy/index.cjs');
const {encodePhoto}=require('./avatar.cjs');
const device={
 async protect(value){
  check(process.platform==='win32'&&await safeStorage.isAsyncEncryptionAvailable(),'VAULT_DEVICE');
  try{return (await safeStorage.encryptStringAsync(value)).toString('base64')}catch{throw fault('VAULT_DEVICE')}
 },
 async reveal(value){
  check(process.platform==='win32'&&await safeStorage.isAsyncEncryptionAvailable(),'VAULT_DEVICE');
  try{return (await safeStorage.decryptStringAsync(Buffer.from(value,'base64'))).result}catch{throw fault('VAULT_DEVICE')}
 },
 photo(value){return encodePhoto(Buffer.from(value.split(',')[1],'base64'))}
};
function attach(host){
 host.vault=new Vault(host.store,device);
 host.vaultInterval=setInterval(()=>host.vault.expire(),10000);host.vaultInterval.unref();
}
async function account(host,w,s,a){
 check(host.vault&&!s.guest&&s.personal&&host.store.prefs.vaultEnabled&&w.drawer==='vault'&&w.current===s.id,'VAULT_DISABLED');
 const p=s.profile,command=a.action,fields={pin:a.pin,nextPin:a.nextPin,recovery:a.recovery,ticket:a.ticket,confirm:a.confirm,
  label:a.label,direction:a.direction,types:a.types,acknowledge:a.acknowledge};
 if(command==='create'||command==='bind'){
  const chosen=await dialog.showOpenDialog(w.win,{title:command==='create'?'选择专用本地目录，用于保存加密版本':'选择已有 Open Ego 加密目录',properties:['openDirectory','createDirectory']});
  if(chosen.canceled)return {canceled:true};
  check(!w.disposed&&w.current===s.id&&w.drawer==='vault'&&host.store.prefs.vaultEnabled,'WRONG_WINDOW');fields.dir=chosen.filePaths[0];
 }
 const result=await host.vault.action(p,command,fields);
 if(command==='commit')nativeTheme.themeSource=host.store.prefs.theme;
 check(!w.disposed&&w.current===s.id&&w.drawer==='vault','WRONG_WINDOW');return result;
}
module.exports={attach,account,device};
