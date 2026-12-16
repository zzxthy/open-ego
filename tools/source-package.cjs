'use strict';
// Internal review snapshot, deliberately excluding the upstream checkout,
// binary distribution, dependencies, application data and user credentials.
const {root}=require('./runtime.cjs');
const {fileHash}=require('../packages/storage/releases.cjs'),{check}=require('../packages/policy/index.cjs');
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const dirs=['apps','packages','engines','fixtures','examples','tools','skills','tests','docs','reports'];
const files=['README.md','README.plan.md','package.json','package-lock.json','.gitignore','OpenEgo.cmd','OpenEgo-Demo.cmd','open-ego.cmd'];
const readReport=n=>JSON.parse(fs.readFileSync(path.join(root,'reports',n+'.json'),'utf8'));
const summary=readReport('summary'),validation=readReport('validation'),release=readReport('package-win');
const verified=require('./inputs.cjs').verify();
require('./verify-evidence.cjs').validate({release:process.argv.includes('--release')});
if(process.argv.includes('--with-workbook')){
 const host=require('./host-codex.cjs').receipt();check(host.counts===5&&host.runtimeCalls===2&&host.expectedDenials===2&&!host.modelTurns&&!host.providerRequests,'HOST_RECEIPT_CHANGED');
 const pairedLoad=require('./paired-load.cjs').run('--verify');
 check(pairedLoad.build===verified.manifest&&pairedLoad.phases.length===2&&pairedLoad.rejections.length===5,'PAIRED_LOAD_CHECK');
 const pair=require('./review-pair.cjs').verifyReport();check(pair.images===64&&!pair.officialReference,'PAIRED_REVIEW_CHANGED');
 const interop=require('./mozilla-interop.cjs').run('--verify');
 check(interop.officialPublicInputs===7&&interop.nativeBlocks===21,'PUBLIC_IMPORT_CHECK');
 const script=path.join(root,'tools/audit-workbook.py');check(fs.lstatSync(script).isFile()&&!fs.lstatSync(script).isSymbolicLink(),'AUDIT_TOOL_INVALID');
 const w=spawnSync('python',['-I','-B','-X','utf8',script,'--verify'],{cwd:root,windowsHide:true,encoding:'utf8',timeout:60000});
 check(w.status===0,'AUDIT_REVIEW_STALE');const info=JSON.parse(w.stdout);
 check(!info.preview&&info.sheets===11&&info.supplemental===34&&info.checks===41&&info.workbook==='Open-Ego-Review-'+release.tag+'.xlsx','AUDIT_REVIEW_MISMATCH');
 check(fileHash(path.join(root,'reports',info.workbook))===info.sha256,'AUDIT_REVIEW_CHANGED');
}
check(validation.buildDigest===verified.manifest&&release.tag.endsWith('-'+verified.manifest.slice(0,10)),'BUILD_CHANGED_SINCE_VALIDATION');
check(validation.status==='passed'&&summary.release===release.tag&&validation.release===release.tag&&summary.releaseMatchesBuild,'RUN_VALIDATION_FIRST');
for(const d of dirs){
 const base=path.join(root,d);
 check(!fs.lstatSync(base).isSymbolicLink(),'LINK_DENIED');
 for(const name of fs.readdirSync(base,{recursive:true})){
  const src=path.join(base,name),stat=fs.lstatSync(src);check(!stat.isSymbolicLink(),'LINK_DENIED');if(!stat.isFile())continue;
  const r=path.relative(root,src).replaceAll('\\','/');check(/^[\w./-]+$/.test(r)&&!r.includes('..')&&(r==='tools/audit-workbook.py'||/\.(cjs|tsx?|css|js|html|md|json|csv|xlsx|png)$/.test(r)),'UNEXPECTED_FILE');
  check(!/(?:^|\/)(client|active|credentials|token|user-data|secrets)\b/i.test(r),'PRIVATE_FILE');
  if(r.startsWith('reports/')&&/\.(?:json|csv|html)$/i.test(r)){
   const text=fs.readFileSync(src,'utf8');
   check(!/(?:[a-z]:[\\/]{1,2}Users[\\/]{1,2}|-----BEGIN [^\r\n]*PRIVATE KEY-----|Authorization:\s*Bearer\s+\S+)/i.test(text),'PRIVATE_REPORT',r);
  }
  files.push(r);
 }
}
const list=files.sort(),hash=crypto.createHash('sha256');
const rawBytes=list.reduce((n,f)=>n+fs.statSync(path.join(root,f)).size,0);
check(rawBytes>0&&rawBytes<=100*1024*1024,'REVIEW_SIZE_LIMIT');
for(const file of list){const src=path.join(root,file);check(!fs.lstatSync(src).isSymbolicLink()&&fs.realpathSync(src).startsWith(fs.realpathSync(root)+path.sep),'UNSAFE_PATH');hash.update(file+'\t'+fileHash(src)+'\n')}
const label='Open-Ego-Source-'+release.tag+'-'+hash.digest('hex').slice(0,10);
const archive=path.join(root,label+'.zip'),digest=archive+'.sha256';
if(!fs.existsSync(archive)){
 const p=spawnSync('tar.exe',['-a','-c','-f',archive,...list],{cwd:root,windowsHide:true,stdio:'inherit'});check(p.status===0,'PACK_FAILED');
}
const read=spawnSync('tar.exe',['-tf',archive],{cwd:root,windowsHide:true,encoding:'utf8'});check(read.status===0,'ARCHIVE_UNREADABLE');
const actual=read.stdout.trim().split(/\r?\n/).map(p=>p.replaceAll('\\','/')).sort();check(JSON.stringify(actual)===JSON.stringify(list),'ARCHIVE_ENTRIES_CHANGED');
// Verify every decompressed file without extracting into a working tree.
const contents=spawnSync('tar.exe',['-xOf',archive],{cwd:root,windowsHide:true,maxBuffer:rawBytes+1});
check(contents.status===0&&contents.stdout,'ARCHIVE_READBACK_FAILED');let offset=0;
for(const rel of read.stdout.trim().split(/\r?\n/)){
 const bytes=fs.readFileSync(path.join(root,rel));
 check(contents.stdout.subarray(offset,offset+bytes.length).equals(bytes),'ARCHIVED_CONTENT_DIFFERS',rel);offset+=bytes.length;
}
check(offset===rawBytes&&offset===contents.stdout.length,'ARCHIVE_UNEXPECTED_BYTES');
const sha=fileHash(archive),line=sha+'  '+path.basename(archive)+'\n';
if(!fs.existsSync(digest))fs.writeFileSync(digest,line,{flag:'wx'});else check(fs.readFileSync(digest,'utf8')===line,'ARCHIVE_CHANGED');
console.log(JSON.stringify({archive:path.basename(archive),files:list.length,rawBytes,allContentsVerified:true,inputs:verified.inputs,bytes:fs.statSync(archive).size,sha256:sha},null,2));