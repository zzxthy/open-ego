'use strict';
// Intentionally implements only the declarative RGB subset of Chromium v3
// theme manifests. Never execute or open any file named inside a package.
const {digest,check,shortText}=require('../policy/index.cjs');
function theme(raw){
 check(typeof raw==='string'&&raw.length<=32768,'BAD_THEME');
 let obj;try{obj=JSON.parse(raw)}catch{check(false,'BAD_THEME')}
 const exact=(x,names)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).every(k=>names.includes(k));
 check(exact(obj,['manifest_version','version','name','theme','description'])&&obj.manifest_version===3,'BAD_THEME');
 check(typeof obj.name==='string'&&shortText(obj.name,64)&&typeof obj.version==='string'&&/^\d{1,5}(?:\.\d{1,5}){0,3}$/.test(obj.version),'BAD_THEME');
 check(exact(obj.theme,['colors'])&&exact(obj.theme.colors,['frame','toolbar','ntp_background','ntp_text','ntp_link']),'BAD_THEME');
 const colors={};for(const [key,v]of Object.entries(obj.theme.colors)){
  check(Array.isArray(v)&&v.length===3&&v.every(n=>Number.isInteger(n)&&n>=0&&n<=255),'BAD_THEME');
  colors[key]='#'+v.map(x=>x.toString(16).padStart(2,'0')).join('');
 }
 check(colors.frame&&colors.toolbar,'BAD_THEME');
 const name=shortText(obj.name,64),version=obj.version,signature=digest({name,version,colors});
 return {id:'theme_'+signature.slice(0,14),name,version,colors,enabled:false};
}
function update(list,action,data){
 check(Array.isArray(list),'BAD_THEME');
 if(action==='install'){
  const t=theme(data);if(list.some(item=>item.id===t.id))return list;
  check(list.length<12,'THEME_LIMIT');return [...list,t];
 }
 check(list.some(item=>item.id===data),'THEME_MISSING');
 if(action==='remove')return list.filter(item=>item.id!==data);
 check(action==='enable'||action==='disable','BAD_THEME');
 return list.map(item=>({...item,enabled:action==='enable'?item.id===data:item.id===data?false:item.enabled}));
}
const example={manifest_version:3,name:'松针青',version:'1.0',theme:{colors:{frame:[208,229,225],toolbar:[246,252,251],ntp_background:[248,252,251],ntp_text:[22,56,51],ntp_link:[27,94,84]}}};
module.exports={theme,update,example};