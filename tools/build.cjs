'use strict';
const {root,runtime,dependency} = require('./runtime.cjs');
const path = require('node:path'),fs=require('node:fs'),{createHash}=require('node:crypto');
const boundary=require('./check-boundaries.cjs').checkBoundary();
if(boundary.issues.length)throw Error('Unexpected platform dependency: '+JSON.stringify(boundary.issues));
const esbuild=dependency('esbuild');
const out=path.join(root,'dist'), dev=process.argv.includes('--dev');
fs.mkdirSync(out,{recursive:true});
const base={bundle:true,absWorkingDir:root,logLevel:'warning',nodePaths:[path.join(runtime,'node_modules')],charset:'utf8',minify:!dev,sourcemap:dev?'inline':false,legalComments:'eof'};
const define={'process.env.NODE_ENV':dev?'"development"':'"production"'};
function bundle(item) {esbuild.buildSync({...base,...item})}
for(const [name,entry] of Object.entries({main:'main.cjs', preload:'preload.cjs',guest:'guest.cjs'})){
 bundle({entryPoints:[(name==='main'?'apps/desktop/':'engines/desktop/')+entry],platform:'node',target:'node22',format:'cjs',external:['electron'],outfile:path.join(out,name+'.cjs')});
}
bundle({entryPoints:['apps/desktop/ui/main.tsx'],platform:'browser',target:'chrome145',format:'iife',jsx:'automatic',outfile:path.join(out,'ui.js'),define});
for(const f of ['index.html','controls.html','controls.js','controls.css','switcher.html','switcher.js','switcher.css']) fs.copyFileSync(path.join(root,'apps/desktop/ui/',f),path.join(out,f));
const names=['main.cjs','guest.cjs','preload.cjs','ui.js','ui.css','index.html','controls.html','controls.js','controls.css','switcher.html','switcher.js','switcher.css'];
const inputs=require('./inputs.cjs').inputs();
const manifest=Object.fromEntries(names.map(file=>[file,createHash('sha256').update(fs.readFileSync(path.join(out,file))).digest('hex')]));
fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({version:require('../package.json').version,inputs,files:manifest},null,2));
console.log('Built',names.length,'assets. Renderer, sandbox preload and desktop process:', out);
if (process.argv.includes('--types')) {
 const ts=dependency('typescript');
 const program=ts.createProgram([path.join(root,'apps/desktop/ui/main.tsx'),path.join(root,'packages/sdk/index.d.ts'),path.join(root,'packages/engine-api/index.d.ts')],{
   moduleResolution:ts.ModuleResolutionKind.Bundler,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX,
   baseUrl:path.join(runtime,'node_modules'),typeRoots:[path.join(runtime,'node_modules/@types')],paths:{react:['@types/react'], 'react/*':['@types/react/*'],'react-dom/*':['@types/react-dom/*']},noEmit:true,target:ts.ScriptTarget.ES2022,skipLibCheck:true,strict:true
 });
 const consumer=ts.createProgram([path.join(root,'tests/contracts-consumer.ts')],{
   moduleResolution:ts.ModuleResolutionKind.Bundler,module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,
   lib:['lib.es2022.d.ts','lib.dom.d.ts'],types:[],noEmit:true,strict:true,skipLibCheck:false
 });
 const errors=[...ts.getPreEmitDiagnostics(program),...ts.getPreEmitDiagnostics(consumer)];
 if (errors.length){console.error(ts.formatDiagnosticsWithColorAndContext(errors,{getCurrentDirectory:()=>root,getNewLine:()=>'\n',getCanonicalFileName:x=>x}));process.exitCode=1;}
}
