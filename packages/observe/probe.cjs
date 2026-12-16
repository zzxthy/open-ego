'use strict';
// Runs only in a private isolated world. The source is fixed at build time. All caller
// arguments are data; no script strings, page-provided callback functions, or CDP relay.
function probe(q) {
 const bad=code=>{throw Error(code)};
 const clean=(value,n=256)=>String(value||'').replace(/\s+/g,' ').trim().slice(0,n)
  .replace(/(?:token|access[_-]?key|password|cookie|secret|authorization|验证码|密码)\s*[:=]\s*\S+/gi,'[restricted]')
  .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi,'[email]')
  .replace(/\b(?:\d[- ]*){10,19}\b/g,'[number]')
  .replace(/\b[A-Za-z0-9_+/-]{32,}={0,2}\b/g,'[token]');
 const roots=[document];let truncated=false;
 for(let r=0;r<roots.length&&r<100;r++){
  const children=roots[r].querySelectorAll('*');let count=0;
  for(const node of children){if(++count>15000){truncated=true;break}if(node.shadowRoot)roots.push(node.shadowRoot)}
 }
 const all=selector=>{try{return roots.slice(0,100).flatMap(root=>Array.from(root.querySelectorAll(selector)))}catch{bad('INVALID_SELECTOR')}};
 const active=()=>{let e=document.activeElement;while(e?.shadowRoot?.activeElement)e=e.shadowRoot.activeElement;return e};
 const visible=e=>{
  if(!e?.isConnected||e.closest('[hidden],[inert],[aria-hidden=true]'))return false;
  if(typeof e.checkVisibility==='function'&&!e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))return false;
  const b=e.getBoundingClientRect(),css=getComputedStyle(e);
  return b.width>0&&b.height>0&&css.display!=='none'&&css.visibility!=='hidden'&&Number(css.opacity)>0;
 };
 const onScreen=e=>{const b=e.getBoundingClientRect();return b.bottom>0&&b.right>0&&b.top<innerHeight&&b.left<innerWidth};
 const sensitiveSelector='input[type=password], input[autocomplete="one-time-code"], input[autocomplete*="password"], input[autocomplete^="cc-"], [data-oe-challenge], [data-sensitive], [data-private], [name*="captcha" i], iframe[title*="captcha" i], iframe[src*="captcha" i]';
 const protectedMedia=all('video,audio').some(e=>e.mediaKeys||e.hasAttribute('data-protected'))||!!document.querySelector('meta[name="open-ego-protected"]')||
  all('[data-private],[data-sensitive],input[autocomplete^="cc-"]').some(visible);
 // Explicit, visible verification UI only. A help article, an HTTP status,
 // an ordinary timeout, or a hidden form template must not request handoff.
 const challenge=all('input[type=password],input[autocomplete="one-time-code"],input[autocomplete*="password"],[data-oe-challenge],[name*="captcha" i],iframe[title*="captcha" i],iframe[src*="captcha" i]').some(visible)||
  all('h1,h2,[role=alert],[role=dialog],legend,label').some(e=>visible(e)&&
  /^(?:请(?:先)?(?:完成|输入|进行)?(?:登录|身份验证|安全验证|验证码|二次验证)|扫码登录|安全验证|身份验证|两步验证|登录验证|验证码|captcha|verify (?:your )?identity|enter (?:the )?verification code|sign in to continue|two.factor authentication|login required)[：:！!。. ]*$/i.test(e.textContent.trim().slice(0,140)));
 const identity=clean(document.querySelector('meta[name="open-ego-identity"]')?.content,100);
 const meta={sensitive:challenge,protected:protectedMedia,identity};
 if(q.op==='verify'||challenge||protectedMedia)return {ok:true,value:meta};
 const saved=globalThis.__openEgoRefs||(globalThis.__openEgoRefs={map:new Map(),rev:new WeakMap(),serial:0,nonce:Math.random().toString(36).slice(2)});
 const ref=e=>{let v=saved.rev.get(e);if(v&&saved.map.has(v))return v;
  v=saved.nonce+'-'+(++saved.serial);saved.map.set(v,e);saved.rev.set(e,v);
  if(saved.map.size>6000)saved.map.delete(saved.map.keys().next().value);return v};
 const roles={A:'link',BUTTON:'button',SELECT:'combobox',OPTION:'option',TEXTAREA:'textbox',H1:'heading',H2:'heading',H3:'heading',H4:'heading',H5:'heading',H6:'heading',TABLE:'table',TH:'columnheader',TD:'cell',TR:'row',IMG:'img',P:'paragraph',SUMMARY:'button',NAV:'navigation',FORM:'form',ARTICLE:'article',DIALOG:'dialog',CANVAS:'canvas',MAIN:'main',LI:'listitem',UL:'list',OL:'list',IFRAME:'frame',LABEL:'label'};
 const inputs={button:'button',checkbox:'checkbox',email:'textbox',file:'file',password:'protected',radio:'radio',range:'slider',reset:'button',search:'searchbox',submit:'button',number:'spinbutton'};
 const role=e=>e.getAttribute('role')?.split(' ')[0]||(e.tagName==='INPUT'?inputs[e.type]||'textbox':roles[e.tagName]||(e.isContentEditable?'textbox':'generic'));
 const label=e=>{
  const labelled=e.getAttribute('aria-labelledby')?.split(/\s+/).map(k=>e.getRootNode().getElementById?.(k)?.textContent||'').join(' ');
  const implicit=e.labels?.length?Array.from(e.labels).map(x=>x.innerText).join(' '):'';
  const name=e.getAttribute('aria-label')||labelled||implicit||e.alt||e.placeholder||e.title||
   (e.tagName==='INPUT'&&['button','submit'].includes(e.type)?e.value:'')||
   (!['INPUT','TEXTAREA','SELECT','IFRAME','FORM','MAIN','NAV','ARTICLE','TABLE','UL','OL','TR'].includes(e.tagName)&&!e.isContentEditable?e.innerText:'');
  return clean(name,200);
 };
 const semantic='button,a[href],select,input:not([type=hidden]),textarea,[role],[contenteditable=true],summary,table,th,td,tr,h1,h2,h3,h4,h5,h6,p,li,iframe,img[alt],canvas,form,article,main,nav,dialog,[tabindex]';
 const find=(target,optional=false,many=false)=>{
  if(!target)return active()||document.body;
  const t=typeof target==='string'?(target.startsWith('@')?{rid:target.slice(1)}:{css:target}):target;
  let options;
  if(t.rid){const original=saved.map.get(t.rid);if(!original?.isConnected)bad('STALE_REFERENCE');return many?(visible(original)?[original]:[]):original}
  if(t.css){if(typeof t.css!=='string'||t.css.length>350||/:(?:visited|has|host|nth-child)\s*(?:\(|$)|\[\s*(?:value|nonce|token|password)\s*[*^$~|]?=/i.test(t.css))bad('INVALID_SELECTOR');options=all(t.css)}
  else if(t.role||t.text||t.name||t.label){
   options=all(semantic).filter(el=>!t.role||role(el)===t.role);
   if(t.name!==undefined)options=options.filter(el=>label(el)===t.name);
   if(t.label!==undefined)options=options.filter(el=>label(el)===t.label);
   if(t.text!==undefined)options=options.filter(el=>clean(el.innerText,512)===t.text);
  }else bad('INVALID_SELECTOR');
  options=options.filter(visible);
  if(many){if(t.nth===undefined)return options;if(!Number.isInteger(t.nth)||t.nth<0||t.nth>15000)bad('INVALID_SELECTOR');return options[t.nth]?[options[t.nth]]:[]}
  if(!options.length){if(optional)return null;bad('NO_MATCH')}
  if(t.nth!==undefined){if(!Number.isInteger(t.nth)||t.nth<0||t.nth>=options.length)bad('NO_MATCH');return options[t.nth]}
  if(options.length!==1)bad('AMBIGUOUS');return options[0];
 };
 const hit=(x,y)=>{let e=document.elementFromPoint(x,y);while(e?.shadowRoot){const inner=e.shadowRoot.elementFromPoint(x,y);if(!inner||inner===e)break;e=inner}return e};
 const bounds=e=>{const b=e.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y),width:Math.round(b.width),height:Math.round(b.height)}};
 const confirm=e=>{
  if(!visible(e))bad('NOT_VISIBLE');
  if(e.closest(':disabled,[aria-disabled=true],[inert]'))bad('DISABLED');
  // Pointer operations must use the original, visible client pixel. A long
  // child inside an overflow container may have its center outside the panel.
  // Never substitute the center or scroll the document underneath that pixel.
  let x,y;
  if(q.point){
   ({x,y}=q.point);
   if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||x>=innerWidth||y>=innerHeight)bad('BAD_ARGUMENT');
  }else{
   const clipped=()=>{
    const r=e.getBoundingClientRect();let left=Math.max(0,r.left),top=Math.max(0,r.top),right=Math.min(innerWidth,r.right),bottom=Math.min(innerHeight,r.bottom);
    for(let node=e.parentElement||e.getRootNode()?.host;node&&node!==document.body;node=node.parentElement||node.getRootNode()?.host){
     const style=getComputedStyle(node);
     if(style.overflowX==='visible'&&style.overflowY==='visible')continue;
     const box=node.getBoundingClientRect();
     if(style.overflowX!=='visible'){left=Math.max(left,box.left);right=Math.min(right,box.right)}
     if(style.overflowY!=='visible'){top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom)}
    }
    return right>left&&bottom>top?[(left+right)/2,(top+bottom)/2]:null;
   };
   let target=clipped();
   if(!target){e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});target=clipped()}
   if(!target)bad('NOT_VISIBLE');[x,y]=target;
  }
  const top=hit(x,y);if(!top||!(top===e||e.contains(top)||top.closest('label')?.control===e))bad('OCCLUDED');
  if(e.closest(sensitiveSelector))bad('UNSAFE_TARGET');return {x,y};
 };
 function submission(form,el){
  if(!form||form.method.toUpperCase()!=='POST'||form.enctype!=='application/x-www-form-urlencoded'||form.target&&form.target!=='_self'||form.elements.length>60)return;
  if(el.hasAttribute('formaction')||el.hasAttribute('formmethod')||el.hasAttribute('formtarget')||el.hasAttribute('formenctype'))return;
  const fields=[];
  for(const f of form.elements){
   if(!f.name||f.matches(':disabled')||f!==el&&['button','submit','reset'].includes(f.type))continue;
   if(!/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(f.tagName)||f.matches(sensitiveSelector)||f.closest('[data-private],[data-sensitive]')||/password|code|secret|token|card|auth|key|cookie|pin|otp|credential/i.test(f.name)||['hidden','file','image','password'].includes(f.type))return;
   if(['radio','checkbox'].includes(f.type)&&!f.checked)continue;
   if(f.multiple||f.value.length>4096||f.name.length>80)return;
   fields.push([f.name,f.value.replace(/\r?\n/g,'\r\n')]);
  }return {method:'POST',url:form.action,fields};
 }
 const info=e=>{
  const el=e.closest('button,a,input,select,textarea,[role=button]')||e,form=el.form||el.closest('form');
  const data=form?[...form.elements].filter(x=>!x.matches('input[type=hidden],input[type=password],input[type=file]')&&!x.closest('[data-private],[data-sensitive]')).slice(0,100).map(x=>[x.name,x.value?.slice(0,4096),x.checked]):[];
  return {...meta,rid:ref(el),label:label(el),role:role(el),bounds:bounds(el),submit:!!form&&(el.type==='submit'||q.key==='Enter'||q.op==='describe'&&q.action==='press'&&q.key==='Enter'),
   sensitive:!!el.closest(sensitiveSelector),multiple:!!el.multiple,plan:submission(form,el),formHash:JSON.stringify([form?.action||'',form?.method,form?.enctype,form?.target,data,el.getAttribute('href')||'',el.getAttribute('formaction')||''])};
 };
 const act=(e,action)=>{
  const point=confirm(e);
  const fire=(name,extra={})=>e.dispatchEvent(new MouseEvent(name,{bubbles:true,cancelable:true,composed:true,view:window,clientX:point.x,clientY:point.y,...extra}));
  if(action==='assignFiles'){
   if(!e.matches('input[type=file]')||!Array.isArray(q.files)||!q.files.length||!e.multiple&&q.files.length!==1)bad('FILE_COUNT');
   const transfer=new DataTransfer();
   for(const f of q.files)transfer.items.add(new File([f.data],f.name,{type:f.mime||'application/octet-stream'}));
   e.files=transfer.files;
   e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));
   return {count:e.files.length};
  }
  if(action==='click'||action==='dblclick'){
   if(e.matches('input[type=file]'))return {fileChooser:true,rid:ref(e),multiple:!!e.multiple};
   const count=action==='dblclick'?2:1;
   for(let i=1;i<=count;i++){if(!e.isConnected)break;fire('mousedown',{buttons:1,detail:i});e.focus({preventScroll:true});fire('mouseup',{detail:i});if(q.point)fire('click',{detail:i});else e.click()}
   if(count===2)fire('dblclick',{detail:2});return {clicked:count};
  }
  if(action==='focus'){e.focus({preventScroll:true});return {focused:active()===e}}
  if(action==='hover'){for(const k of ['mouseover','mouseenter','mousemove'])fire(k);return {hovered:true}}
  if(action==='fill'||action==='insert'){
   const text=q.value;if(typeof text!=='string'||text.length>32768)bad('BAD_ARGUMENT');
   if(e.readOnly||(!e.isContentEditable&&!e.matches('textarea,input:not([type=password]):not([type=hidden]):not([type=file]):not([type=submit]):not([type=checkbox]):not([type=radio])')))bad('UNSAFE_TARGET');
   e.focus({preventScroll:true});
   if(e.isContentEditable)e.textContent=(action==='insert'?e.textContent:'')+text;
   else {
    const newVal=action==='fill'?text:e.value.slice(0,e.selectionStart??e.value.length)+text+e.value.slice(e.selectionEnd??e.value.length);
    const setter=Object.getOwnPropertyDescriptor(e.tagName==='INPUT'?HTMLInputElement.prototype:HTMLTextAreaElement.prototype,'value').set;
    setter.call(e,newVal);
   }
   e.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:action==='fill'?'insertReplacementText':'insertText',data:text}));
   e.dispatchEvent(new Event('change',{bubbles:true}));return {length:text.length};
  }
  if(action==='selectOption'){
   if(e.tagName!=='SELECT')bad('NOT_SELECTABLE');
   const list=Array.isArray(q.value)?q.value:[q.value];
   if(!e.multiple&&list.length!==1)bad('NOT_SELECTABLE');
   const found=list.map(v=>[...e.options].find(x=>!x.disabled&&(typeof v==='string'?x.value===v:x.label===v?.label)));
   if(found.some(x=>!x))bad('NOT_SELECTABLE');
   for(const option of e.options)option.selected=found.includes(option);
   for(const name of ['input','change'])e.dispatchEvent(new Event(name,{bubbles:true}));return {selected:found.length};
  }
  if(action==='dragAndDrop'){
   const dest=find(q.to);confirm(dest);const dt=new DataTransfer();
   const drag=(el,name)=>el.dispatchEvent(new DragEvent(name,{bubbles:true,cancelable:true,composed:true,dataTransfer:dt}));
   drag(e,'dragstart');drag(dest,'dragenter');drag(dest,'dragover');drag(dest,'drop');drag(e,'dragend');return {dropped:true};
  }
  if(action==='wheel'){
   const accepted=e.dispatchEvent(new WheelEvent('wheel',{deltaX:q.dx,deltaY:q.dy,bubbles:true,cancelable:true,composed:true}));
   let scroller=null,contained=false;
   if(accepted){
    for(let node=e;node&&node!==document.body;node=node.parentElement||node.getRootNode()?.host){
     const css=getComputedStyle(node);
     const x=q.dx&&/(auto|scroll|overlay)/.test(css.overflowX)&&node.scrollWidth>node.clientWidth&&
      (q.dx<0?node.scrollLeft>0:node.scrollLeft+node.clientWidth<node.scrollWidth);
     const y=q.dy&&/(auto|scroll|overlay)/.test(css.overflowY)&&node.scrollHeight>node.clientHeight&&
      (q.dy<0?node.scrollTop>0:node.scrollTop+node.clientHeight<node.scrollHeight);
     if(x||y){scroller=node;break}
     if((q.dy&&node.scrollHeight>node.clientHeight&&['contain','none'].includes(css.overscrollBehaviorY))||
        (q.dx&&node.scrollWidth>node.clientWidth&&['contain','none'].includes(css.overscrollBehaviorX))){contained=true;break}
    }
    if(!contained)(scroller||window).scrollBy({left:q.dx,top:q.dy,behavior:'instant'});
   }
   return {x:scrollX,y:scrollY,prevented:!accepted,contained,container:scroller?{x:scroller.scrollLeft,y:scroller.scrollTop}:null};
  }
  if(['mousedown','mouseup','mousemove'].includes(action)){
   if(action==='mousedown')saved.heldPointer={element:e,point};
   if(action==='mouseup')saved.heldPointer=null;
   fire(action,{buttons:saved.heldPointer?1:0});return true;
  }
  if(action==='key'){
   e.focus({preventScroll:true});const {key,phase}=q;
   saved.heldKeys??=new Map();
   if(phase==='down')saved.heldKeys.set(key,e);
   if(phase==='up')saved.heldKeys.delete(key);
   const modifiers=[...(q.modifiers||[]),...[...saved.heldKeys.keys()].filter(k=>['Shift','Control','Meta','Alt'].includes(k))];
   const dispatch=type=>e.dispatchEvent(new KeyboardEvent(type,{key,code:key.length===1?'Key'+key.toUpperCase():key,bubbles:true,cancelable:true,composed:true,ctrlKey:modifiers.includes('Control'),metaKey:modifiers.includes('Meta'),altKey:modifiers.includes('Alt'),shiftKey:modifiers.includes('Shift')}));
   try{if(phase!=='up'&&dispatch('keydown')&&phase==='press'){
    if(key==='Enter'&&e.matches('button,a[href],summary'))e.click();
    else if(key==='Enter'&&e.form&&e.tagName==='INPUT')e.form.requestSubmit();
    else if(key===' '&&e.matches('button,input[type=checkbox],input[type=radio]'))e.click();
    else if(key.length===1&&!modifiers.length&&e.matches('input,textarea,[contenteditable=true]'))return act(e,'insert');
   }}finally{if(phase!=='down')dispatch('keyup')}
   return true;
  }
  bad('UNSUPPORTED_OPERATION');
 };
 const run=()=>{
  if(q.op==='snapshot'){
   const parent=q.target?find(q.target):null;const items=[],max=Math.min(1000,Math.max(1,q.limit||300));
   let skipped=0,beyondViewport=0;
   for(const e of all(semantic)){
    if(parent&&e!==parent&&!parent.contains(e)&&e.getRootNode()?.host!==parent)continue;
    if(!visible(e)){skipped++;continue}if(q.mode==='viewport'&&!onScreen(e)){skipped++;beyondViewport++;continue}
    if(items.length>=max){truncated=true;break}
    const r=role(e);const item={rid:ref(e),role:r,name:label(e),bounds:bounds(e),disabled:e.matches(':disabled')||!!e.closest('[aria-disabled=true]')};
    if('checked'in e&&['checkbox','radio'].includes(r))item.checked=!!e.checked;
    if(e.indeterminate)item.indeterminate=true;
    if(r==='option'&&'selected'in e)item.selected=!!e.selected;
    if(e.required)item.required=true;
    if(e.readOnly)item.readOnly=true;
    if(e.hasAttributes())for(const [field,attribute]of [['expanded','aria-expanded'],['checked','aria-checked'],['pressed','aria-pressed'],
      ['selected','aria-selected'],['required','aria-required'],['readOnly','aria-readonly']]){
     const value=e.getAttribute(attribute);
     if(value==='true'||value==='false')item[field]=value==='true';
     if(value==='mixed'&&['checked','pressed'].includes(field))item.indeterminate=true;
    }
    if(r==='heading'){
     const level=Number(e.getAttribute('aria-level')||e.tagName.slice(1));
     if(Number.isInteger(level)&&level>0&&level<100)item.level=level;
    }
    if(e.tagName==='CANVAS')item.evidence='visual-only';
    items.push(item);
   }
   return {items,mode:q.mode||'viewport',skipped,beyondViewport,moreBelow:innerHeight+scrollY<document.documentElement.scrollHeight-1,truncated,reason:truncated?'node-budget':null,shadowRoots:roots.length-1,height:document.documentElement.scrollHeight};
  }
  if(q.op==='extract'){
   if(q.extractor==='tables'){
    const grids='table,[role=table],[role=grid],[role=treegrid]';
    const tables=all(grids).filter(visible);
    let textBudget=250000;
    return tables.slice(0,20).map(t=>{
     const native=t.tagName==='TABLE',positive=v=>Number.isSafeInteger(+v)&&+v>0?+v:null;
     const declared=positive(t.getAttribute('aria-rowcount'));
     const rowEls=(native?Array.from(t.rows):Array.from(t.querySelectorAll('[role=row]'))).filter(r=>r.closest(grids)===t&&visible(r));
     const rows=[],rowIndexes=[],headers=[];let headerRows=0,clipped=false;
     for(const r of rowEls){
      if(rows.length>=500||textBudget<=0){clipped=true;break}
      const cells=(native?Array.from(r.cells):Array.from(r.querySelectorAll('[role=cell],[role=columnheader],[role=rowheader],[role=gridcell]')))
        .filter(c=>c.closest(grids)===t&&visible(c));
      if(!cells.length)continue;
      if(cells.length>40)clipped=true;
      const row=cells.slice(0,40).map(c=>{
       const raw=c.innerText||'';if(raw.length>256||!textBudget)clipped=true;
       const value=clean(raw,Math.min(textBudget,256));textBudget=Math.max(0,textBudget-value.length);return value;
      });
      const header=!!r.closest('thead')||(!rows.length&&cells.every(c=>c.tagName==='TH'||c.getAttribute('role')==='columnheader'));
      if(header){headerRows++;headers.splice(0,headers.length,...row);continue}
      rows.push(row);rowIndexes.push(positive(r.getAttribute('aria-rowindex')));
     }
     const keys=rows.map(row=>row[0]);
     const keyIssues=keys.length-new Set(keys.filter(k=>k&&!/\[(?:email|token|number|restricted)\]/.test(k))).size;
     return {headers,rows,keys,keyIssues,loadedOnly:true,kind:native?'table':'aria-grid',
       declaredRows:declared,headerRows,rowIndexes,renderedDataRows:rows.length,missingRowCount:declared?Math.max(0,declared-headerRows-rows.length):null,
       busy:t.getAttribute('aria-busy')==='true',truncated:clipped,moreTables:tables.length>20,sourceCompleteness:'unknown'};
    });
   }
   if(q.extractor==='links')return all('a[href]').filter(visible).slice(0,200).map(e=>{let value='';try{const u=new URL(e.href);if(/^https?:$/.test(u.protocol)&&!u.username&&!u.password)value=u.origin+u.pathname.replace(/\/(?:[0-9a-zA-Z+_%=-]{24,}|[0-9]{6,})(?=\/|$)/g,'/[redacted]')}catch{}return {name:label(e),url:value}});
   if(q.extractor==='text')return clean((q.target?find(q.target):document.body)?.innerText,8000);
   if(q.extractor==='selection')return clean(getSelection()?.toString(),2000);
   if(q.extractor==='ready')return document.readyState;
   if(q.extractor==='count')return all(q.css||'table tr').filter(visible).length;
   bad('UNSUPPORTED_EXTRACTOR');
  }
  if(q.op==='wait'){
   const matches=find(q.target,true,true);
   if(q.condition==='hidden')return matches.length===0;
   if(q.condition==='text')return matches.some(e=>clean(e.innerText,512).includes(String(q.value)));
   if(q.condition==='enabled')return matches.some(e=>!e.matches(':disabled,[aria-disabled=true]'));
   return matches.length>=(q.minimum||1);
  }
  const e=q.point?hit(q.point.x,q.point.y):find(q.target);
  if(!e)bad('NO_MATCH');
  if(q.op==='describe'){if(q.requireHit)confirm(e);return info(e)}
  if(q.op==='act'){
   // Do not dispatch an old input after temporary suspension, even when the
   // host is still listening for an acknowledgement to an earlier request.
   const age=Date.now()-q.issuedAt;
   if(!Number.isSafeInteger(q.issuedAt)||age<0||age>3500)bad('STALE_ACTION');
   if(q.expected&&ref(e.closest('button,a,input,select,textarea,[role=button]')||e)!==q.expected)bad('STALE_REFERENCE');
   if(q.formHash&&info(e).formHash!==q.formHash)bad('STALE_REFERENCE');
   return act(e,q.action);
  }
  bad('UNSUPPORTED_OPERATION');
 };
 try{return {ok:true,value:run()}}catch(e){return {ok:false,error:/^[A-Z_]{2,40}$/.test(e.message||'')?e.message:'UNOBSERVABLE'}}
}
// Used only by the trusted adapter in the same isolated preload world.
// Release state is cleared before dispatch so duplicate pause/close cannot
// generate duplicate events. Removed elements never transfer input to a new one.
function releaseInputs(){
 const state=globalThis.__openEgoRefs;if(!state)return;
 const keys=state.heldKeys,ptr=state.heldPointer;
 state.heldKeys=new Map();state.heldPointer=null;
 const target=e=>e?.isConnected&&e.ownerDocument===document?e:document;
 for(const [key,e]of keys||[]){
  target(e).dispatchEvent(new KeyboardEvent('keyup',{key,code:key.length===1?'Key'+key.toUpperCase():key,bubbles:true,cancelable:true,composed:true}));
 }
 if(ptr)target(ptr.element).dispatchEvent(new MouseEvent('mouseup',{view:window,button:0,buttons:0,clientX:ptr.point.x,clientY:ptr.point.y,bubbles:true,cancelable:true,composed:true}));
}
module.exports={probe,releaseInputs};
