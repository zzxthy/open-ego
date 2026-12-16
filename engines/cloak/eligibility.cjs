'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),os=require('node:os');
// Diagnostic only: reads no credentials, never downloads/logs in or weakens
// security controls. Runtime identity and ordinary browser entitlement require
// separate verification before a native adapter can become selectable.
function probeCloak(env=process.env){
 const exe=env.CLOAKBROWSER_BINARY_PATH,keyPresent=Boolean(env.CLOAKBROWSER_LICENSE_KEY||fs.existsSync(path.join(os.homedir(),'.cloakbrowser','license.key')));
 let binaryPresent=false,hashMatches=false;
 if(exe&&path.isAbsolute(exe)&&!exe.startsWith('\\\\')&&/\.exe$/i.test(exe)){
  try{
   const st=fs.lstatSync(exe);binaryPresent=st.isFile()&&!st.isSymbolicLink();
   if(binaryPresent&&st.size<1024**3&&/^[a-f0-9]{64}$/i.test(env.OPEN_EGO_APPROVED_SHA256||'')){
    const fd=fs.openSync(exe,'r');const h=crypto.createHash('sha256');const buf=Buffer.alloc(65536);
    try{let n;while((n=fs.readSync(fd,buf,0,buf.length,null)))h.update(buf.subarray(0,n));hashMatches=h.digest('hex')===env.OPEN_EGO_APPROVED_SHA256.toLowerCase()}finally{fs.closeSync(fd)}
   }
  }catch{}
 }
 const reasons=[];
 if(!binaryPresent)reasons.push('NO_CONFIGURED_OFFICIAL_BINARY');if(!keyPresent)reasons.push('NO_CONFIGURED_ENTITLEMENT');if(!hashMatches)reasons.push('DIGEST_NOT_VERIFIED');
 reasons.push('STANDARD_MODE_NOT_CERTIFIED','NATIVE_EMBEDDING_NOT_VERIFIED');
 return {wrapperVersion:'0.8.1',wrapperCommit:'539bc64cf89e90658f4b145e3abc9a1f80fea6fc',license:'Binary License v1.3',binaryPresent,keyPresent,hashMatches,enabled:false,reasons};
}
module.exports={probeCloak};
