'use strict';
const {root,env,dependency}=require('./runtime.cjs');
const {spawn}=require('node:child_process');
const fs=require('node:fs'), path=require('node:path'),crypto=require('node:crypto');
if(!fs.existsSync(path.join(root,'dist','manifest.json'))) require('./build.cjs');
require('./inputs.cjs').verify();
const m=require('../dist/manifest.json');
for(const [name,digest] of Object.entries(m.files)){
 const actual=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'dist',name))).digest('hex');
 if(digest!==actual) throw Error('构建产物已改变，请执行 npm run build。');
}
const args=process.argv.slice(2);
if(args.some(s=>!['--demo','--guest','--source','--cloak','--software-rendering'].includes(s)))throw Error('仅支持 --demo / --guest / --source / --cloak / --software-rendering');
const e=env();delete e.ELECTRON_RUN_AS_NODE;delete e.NODE_OPTIONS;
const proc=spawn(dependency('electron'),[root,...args],{env:e,stdio:'inherit',windowsHide:true});
proc.once('exit',status=>{process.exitCode=status??1});
