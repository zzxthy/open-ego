'use strict';
const {run}=require('./native-driver.cjs'),fs=require('node:fs'),path=require('node:path'),a=require('node:assert/strict');
const {sleep}=require('../packages/policy/index.cjs');
run(async t=>{
 const {qa,win,evaluate,invoke,snap}=t;
 const dpr=await evaluate(()=>devicePixelRatio),sizes=[];
 for(const [width,height,vertical] of [[1080,720,false],[790,570,true]]){
  win.setContentSize(width,height);await invoke('settingsUpdate',{values:{vertical,theme:vertical?'dark':'light',motion:true}});await sleep(450);
  const m=await evaluate(()=>{
   const box=q=>document.querySelector(q).getBoundingClientRect();
   const page=box('.page'),bar=box('.top'),tab=box('.tab'),search=box('.searchBox'),buttons=box('.winBtns');
   return {width:innerWidth,height:innerHeight,contentTop:page.top,chromeBottom:bar.bottom,tabWidth:tab.width,contentLeft:page.left,searchX:search.x,searchRight:search.right,buttonsRight:buttons.right,overflow:document.documentElement.scrollWidth-innerWidth};
  });
  a.equal(m.contentTop,m.chromeBottom);a.equal(m.overflow,0);a.ok(m.tabWidth>55&&m.searchX>m.contentLeft&&m.searchRight<=m.width+1&&m.buttonsRight<=m.width+1);
  sizes.push(m);if(vertical)await snap('dpi-'+Math.round(dpr*100)+'-vertical');
 }
 await invoke('demoTask',{mode:'library',foreground:true});await sleep(700);
 const page=await evaluate(()=>{const r=document.querySelector('.page').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}});
 const view=win.contentView.children.find(v=>v.webContents?.getURL().startsWith('http://127.0.0.1:')&&v.getBounds().x<win.getContentSize()[0]);
 const native=view.getBounds();for(const key of Object.keys(page))a.ok(Math.abs(native[key]-page[key])<2,'layout mismatch: '+key+' '+native[key]+' '+page[key]);
 const controls=t.locate('/controls.html');const strip=await controls.executeJavaScript("(()=>{const r=document.querySelector('.panel').getBoundingClientRect();return {left:r.left,right:r.right,width:innerWidth,bottom:innerHeight-r.bottom}})()");
 a.ok(strip.left>=0&&strip.right<=strip.width&&strip.bottom>=0);a.deepEqual(t.errors,[]);
 fs.writeFileSync(path.join(qa,'dpi.json'),JSON.stringify({dpr,sizes,page,native,strip},null,2));console.log('DPI',dpr,'OK');
},190000);
