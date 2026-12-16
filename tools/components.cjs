'use strict';
// Internal component inventory, not a publication authorization, normative
// SPDX statement, vulnerability assessment, or substitute for legal review.
const fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {root,dev,runtime}=require('./runtime.cjs');
const {fileHash,verifyFolder}=require('../packages/storage/releases.cjs');
const proof=require('./inputs.cjs').verify();
const load=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const reports=path.join(root,'reports'),binary=load(path.join(reports,'package-win.json'));
a.match(binary.tag,/^\d+\.\d+\.\d+-[a-f0-9]{10}$/);
a.equal(binary.tag.slice(-10),proof.manifest.slice(0,10));
a.equal(binary.archive,'OpenEgo-'+binary.tag+'-win-x64.zip');
const dir=path.join(dev,'releases',binary.tag),folder=path.join(dir,'Open Ego'),record=load(path.join(dir,'release.json'));
verifyFolder(folder,record);a.equal(fileHash(path.join(dir,binary.archive)),binary.archiveSha256);
a.equal(record.upstreamBinary,false);a.equal(record.projectSigned,false);
a.equal(record.files['resources/app/manifest.json'],proof.manifest);
const unknown=Object.keys(record.files).filter(f=>/cloakbrowser|\.pem$|credential|\.sqlite|(^|\/)active\.json$|client\.json$|\.env$|node_modules\/|\.pfx$|(^|\/)profile\//i.test(f));
a.deepEqual(unknown,[]);
const executableFiles=Object.keys(record.files).filter(f=>/\.exe$/i.test(f));
a.deepEqual(executableFiles,['Open Ego.exe']);
const lockPath=path.join(root,'package-lock.json'),lock=load(lockPath),meta=load(path.join(root,'package.json'));
const embedded=new Set(['electron','react','react-dom','scheduler','lucide-react']);
const dependencies=[];
for(const [key,pkg]of Object.entries(lock.packages)){
 if(!key)continue;const name=key.split('node_modules/').pop(),installed=path.join(runtime,key);
 a.match(pkg.integrity,/^sha512-/);a.equal(new URL(pkg.resolved).origin,'https://registry.npmjs.org');
 const isInstalled=fs.existsSync(path.join(installed,'package.json')),distributed=embedded.has(name);
 const row={name,version:pkg.version,declaredLicense:pkg.license,lockPath:key,
  scope:distributed?'included-runtime':isInstalled?'build-and-tooling':'uninstalled-optional',direct:!!meta.dependencies[name],
  origin:pkg.resolved,integrity:pkg.integrity};
 if(isInstalled)a.equal(load(path.join(installed,'package.json')).version,pkg.version);
 if(distributed){
  a.ok(isInstalled);const src=fs.readdirSync(installed).find(k=>/^licen[cs]e(?:\..*)?$/i.test(k));a.ok(src);
  row.notice='licenses/'+name+'.txt';row.noticeSha256=record.files[row.notice];a.equal(row.noticeSha256,fileHash(path.join(installed,src)));
  if(name==='lucide-react'){const text=fs.readFileSync(path.join(folder,row.notice),'utf8');a.match(text,/ISC License/);a.match(text,/MIT License/);row.additionalNotice='Feather-derived portions: MIT'}
 }else if(!isInstalled)a.ok(pkg.optional||pkg.os||pkg.cpu);
 dependencies.push(row);
}
a.equal(dependencies.filter(x=>x.notice).length,embedded.size);
const credits=fs.readFileSync(path.join(folder,'LICENSES.chromium.html'),'utf8');
const titles=[...credits.matchAll(/<span class="title">([^<]+)<\/span>/g)].map(x=>x[1].trim());
a.ok(titles.length>100);
const records=Object.fromEntries(Object.entries(record.files).map(([file,sha256])=>[file,{sha256,bytes:fs.statSync(path.join(folder,file)).size}]));
const totalBytes=Object.values(records).reduce((sum,x)=>sum+x.bytes,0);
const inventory={
 generated:new Date().toISOString(),digest:'SHA-256 except npm lock integrity',release:binary.tag,build:proof.manifest,inputs:proof.inputs,
 status:'passed',format:'Open Ego internal component inventory v1',scope:'Windows x64, local review only. Software identification and hash consistency, not a legal clearance or vulnerability scan.',
 package:{name:meta.name,version:meta.version,lockSha256:fileHash(lockPath),portableSha256:binary.archiveSha256,archiveBytes:binary.archiveBytes,
  totalBytes,files:Object.keys(records).length,approvedForPublication:false,projectSigned:false},
 counts:{lockEntries:dependencies.length,installed:dependencies.filter(x=>x.scope!=='uninstalled-optional').length,distributedNpmNotices:embedded.size,chromiumNoticeTitles:titles.length},
 runtime:{host:binary.engine,engine:binary.health.engine,chromiumNotices:'LICENSES.chromium.html',chromiumNoticesSha256:record.files['LICENSES.chromium.html'],titleIndex:titles},
 exclusions:['Upstream proprietary Chromium and wrapper','Official EgoLite application and brand assets','User credentials or browser profiles','Unrestricted browser debugging and network administration clients'],
 limitations:['Bundled notices list upstream titles, not a dependency graph of every native library.','External publication, warranties, commercial codec rights and formal signing require separate review.'],
 dependencies,files:records
};
fs.writeFileSync(path.join(reports,'components.json'),JSON.stringify(inventory,null,2));
const escape=s=>'"'+String(s??'').replace(/^[=+@-]/,x=>"'"+x).replaceAll('"','""')+'"';
const columns=['name','version','declaredLicense','scope','direct','notice','noticeSha256','additionalNotice','origin','integrity'];
fs.writeFileSync(path.join(reports,'components.csv'),'\uFEFF'+[columns,...dependencies.map(row=>columns.map(key=>row[key]))].map(row=>row.map(escape).join(',')).join('\r\n')+'\r\n');
console.log('Component inventory',binary.tag,inventory.counts,'files',inventory.package.files,'bytes',totalBytes);
