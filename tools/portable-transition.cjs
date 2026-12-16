'use strict';
// A non-installing rehearsal: read the two already installed release trees,
// keep the selection and every intentional fault exclusively in a QA root.
// No app registration, user profile, code signing credential or live selector
// is modified. The throwaway keys certify only this test's own manifests.
const {root,dev}=require('./runtime.cjs');
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict'),crypto=require('node:crypto');
const {fileHash,verifyFolder,verifySigned,switchVersion}=require('../packages/storage/releases.cjs');
const current=require('./inputs.cjs').verify(),load=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const reportDir=path.join(root,'reports'),release=load(path.join(reportDir,'package-win.json'));
const base=path.join(dev,'releases'),selection=path.join(base,'current.json');
const selectionBefore=fileHash(selection),old=release.selector.previous,next=release.tag;
for(const tag of [old,next])a.match(tag,/^\d+\.\d+\.\d+-[a-f0-9]{10}$/);
a.notEqual(old,next);a.equal(next.slice(-10),current.manifest.slice(0,10));
const qa=path.join(dev,'qa');a.equal(fs.lstatSync(qa).isSymbolicLink(),false);
const work=fs.mkdtempSync(path.join(qa,'run-transition-')),sandbox=path.join(work,'版本切换演练');
fs.mkdirSync(sandbox);
const placeholder=path.join(work,'资料保留样本.txt');
fs.writeFileSync(placeholder,'仅用于对账的合成测试记录',{flag:'wx'});const previousData=fileHash(placeholder);
const keys=crypto.generateKeyPairSync('ed25519'),wrong=crypto.generateKeyPairSync('ed25519');
const sign=body=>crypto.sign(null,Buffer.from(body),keys.privateKey).toString('base64');
const out={started:new Date().toISOString(),build:current.manifest,release:next,previous:old,scope:'Isolated selector only. Ephemeral Ed25519 test keys. Never a formal project signature or an installer removal test.',counts:[]};
const stage=(tag)=>{
 const location=path.join(base,tag),dir=path.join(location,'Open Ego');
 a.equal(fs.lstatSync(location).isSymbolicLink(),false);a.equal(fs.lstatSync(dir).isSymbolicLink(),false);
 const manifest=load(path.join(location,'release.json'));a.equal(manifest.tag,tag);a.equal(manifest.projectSigned,false);
 a.equal(manifest.files['resources/app/manifest.json'].slice(0,10),tag.slice(-10));a.equal(verifyFolder(dir,manifest),true);
 const body=JSON.stringify(manifest),signature=sign(body),metadata=path.join(sandbox,tag);fs.mkdirSync(metadata);
 fs.writeFileSync(path.join(metadata,'descriptor.json'),body,{flag:'wx'});
 out.counts.push({tag,verifiedFiles:Object.keys(manifest.files).length});
 return {metadata,dir,body,signature};
};
const a1=stage(old),a2=stage(next),selected=()=>load(path.join(sandbox,'current.json')).current;
const select=(tag,src,key=keys.publicKey)=>switchVersion(sandbox,tag,location=>{
 a.equal(location,src.metadata);
 const body=fs.readFileSync(path.join(location,'descriptor.json'),'utf8');
 return verifySigned(src.dir,body,src.signature,key);
});
select(old,a1);a.equal(selected(),old);
a.throws(()=>select(next,a2,wrong.publicKey),{code:'SIGNATURE_REJECTED'});a.equal(selected(),old);out.wrongSignerRefused=true;
const metadata=path.join(a2.metadata,'descriptor.json');
fs.writeFileSync(metadata,a2.body.slice(0,42));
a.throws(()=>select(next,a2),{code:'SIGNATURE_REJECTED'});a.equal(selected(),old);out.interruptedUpdateKeptPrevious=true;
const altered=JSON.parse(a2.body);altered.files['resources/app/manifest.json']='f'.repeat(64);
const wrongBytes=JSON.stringify(altered);fs.writeFileSync(metadata,wrongBytes);
a.throws(()=>select(next,{...a2,signature:sign(wrongBytes)}),{code:'ARTIFACT_CHANGED'});a.equal(selected(),old);
out.signedButInconsistentManifestRefused=true;
fs.writeFileSync(metadata,a2.body);
const updated=select(next,a2);a.deepEqual(updated,{current:next,previous:old});
const rolled=select(old,a1);a.deepEqual(rolled,{current:old,previous:next});
out.transition=[old,next,old];a.equal(fileHash(placeholder),previousData);a.equal(fileHash(selection),selectionBefore);
out.fixtureDataIdentical=true;out.realSelectorUntouched=true;out.projectSigned=false;out.completed=new Date().toISOString();out.status='passed';
fs.writeFileSync(path.join(reportDir,'portable-transition.json'),JSON.stringify(out,null,2));
console.log('Isolated transition PASS',out.transition.join(' -> '),out.counts);
