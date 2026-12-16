'use strict';
const api=window.openEgo,$=id=>document.getElementById(id);
let state,asking=null,generation=-1;const rows=new Map();
const commands={switchSpace:'打开',pinSpace:'固定或取消固定',detachSpace:'移动至新窗口',removeSpace:'关闭空间'};
const groups=['需要你处理','已完成','运行中','其他空间'];
const statuses={manual:'由你控制',waiting:'等待接管',review:'等待确认',finished:'已完成',cancelled:'已停止',running:'运行中',personal:'个人'};
const section=groups.map((title,i)=>{
 const box=document.createElement('section'),h=document.createElement('h3');
 h.textContent=title;box.id='section-'+i;box.append(h);$('groups').append(box);return box;
});
async function call(op,data={}){
 try{return await api.invoke(op,{...data,generation})}catch{if(state?.visible){$('note').textContent='列表有变化，请重新打开菜单。';$('note').hidden=false}}
}
function ask(row){
 asking=row||{cleanup:state.cleanIds.slice()};$('ask').hidden=false;
 $('question').textContent=row?'关闭“'+row.name+'”？':'关闭 '+asking.cleanup.length+' 个已完成空间？';
 $('explain').textContent=row?'将关闭其中的 '+row.pages+' 个标签。未完成任务会停止。':'保留当前、固定、用户标签或仍需处理的空间。';
 $('cancel').focus();call('peekHold');
}
function reset(){$('ask').hidden=true;asking=null;$('note').hidden=true}
function button(label,value,fn){const b=document.createElement('button');b.title=label;b.setAttribute('aria-label',label);b.textContent=value;b.onclick=fn;return b}
function build(id){
 const el=document.createElement('article'),tools=document.createElement('div'),main=button('切换空间','',()=>call('switchSpace',{spaceId:id}));
 const thumb=document.createElement('span'),image=document.createElement('img'),caption=document.createElement('div'),name=document.createElement('b'),sub=document.createElement('small'),mark=document.createElement('span');
 thumb.className='thumb';caption.className='text';main.className='pick';tools.className='tools';image.alt='';image.hidden=true;
 thumb.append(mark,image);caption.append(name,sub);main.append(thumb,caption);el.append(main,tools);el.dataset.id=id;
 const action=(op)=>{const item=state?.items.find(x=>x.id===id);if(!item)return;if(op==='removeSpace')ask(item);else call(op,{spaceId:id,expectedEpoch:item.epoch})};
 const buttons=['pinSpace','detachSpace','removeSpace'].map((op,i)=>{const el=button(commands[op],['◇','↗','×'][i],()=>action(op));tools.append(el);return el});
 buttons[2].className='close';return {el,main,thumb,name,sub,image,mark,buttons};
}
function render(s){
 document.body.inert=document.body.hidden=!s?.visible;
 if(!s||!s.visible){state=s;reset();for(const r of rows.values()){r.image.removeAttribute('src');r.el.remove()}rows.clear();return}
 if(s.generation!==generation){
  generation=s.generation;reset();document.body.classList.remove('appear');void document.body.offsetHeight;document.body.classList.add('appear');
 }
 state=s;document.documentElement.className=(s.dark?'dark ':'')+(s.motion?'':'reduce');
 $('count').textContent=s.items.length;$('clean').hidden=!s.cleanIds.length;
 const seen=new Set(),index=[1,1,1,1];
 for(const item of s.items){
  const r=rows.get(item.id)||build(item.id),bucket=section[item.bucket];seen.add(item.id);rows.set(item.id,r);
  const next=bucket.children[index[item.bucket]++];if(next!==r.el)bucket.insertBefore(r.el,next||null);
  const cl='row '+item.state+(s.current===item.id?' current':'');if(r.el.className!==cl)r.el.className=cl;
  r.main.setAttribute('aria-label','打开 '+item.name);
  const label=(item.pinned?'◆ ':'')+item.name,subtitle=(statuses[item.state]||'个人')+' · '+item.profile+' · '+item.pages+' 个标签';
  if(r.name.textContent!==label)r.name.textContent=label;if(r.sub.textContent!==subtitle)r.sub.textContent=subtitle;
  if(item.preview){if(r.image.getAttribute('src')!==item.preview)r.image.src=item.preview;r.image.hidden=false}
  else{r.image.removeAttribute('src');r.image.hidden=true}
  r.mark.textContent=item.bucket===0?'!':item.bucket===1?'✓':item.personal?'○':'↗';
  r.buttons[0].textContent=item.pinned?'◆':'◇';r.buttons[1].disabled=s.items.length<2;r.buttons[2].disabled=s.items.length<2||item.pinned;
 }
 for(const [id,r] of rows)if(!seen.has(id)){r.el.remove();rows.delete(id)}
 for(const block of section)block.hidden=block.childElementCount<2;
}
$('all').onclick=()=>call('overview');$('new').onclick=()=>call('spaceCreate');$('clean').onclick=()=>ask();
$('cancel').onclick=()=>{reset();$('all').focus()};
$('confirm').onclick=async()=>{const q=asking;if(!q)return;reset();if(q.cleanup)await call('clearDone',{ids:q.cleanup});else await call('removeSpace',{spaceId:q.id,expectedEpoch:q.epoch,confirm:q.name})};
window.addEventListener('keydown',e=>{
 if(e.key==='Escape'){e.preventDefault();if(asking)reset();else call('peekClose');return}
 if(asking&&e.key==='Tab'){e.preventDefault();(document.activeElement===$('cancel')?$('confirm'):$('cancel')).focus();return}
 if(asking||!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
 const picks=[...document.querySelectorAll('.pick')];if(!picks.length)return;const active=document.activeElement.closest('.row')?.querySelector('.pick'),index=picks.indexOf(active);e.preventDefault();
 picks[e.key==='Home'?0:e.key==='End'?picks.length-1:(index+(e.key==='ArrowDown'?1:-1)+picks.length)%picks.length].focus();
});
document.addEventListener('mouseenter',()=>call('peekHold'));document.addEventListener('mouseleave',()=>{if(!asking)call('peekLeave')});
api.shortcut(key=>{if(key==='first')document.querySelector('.pick')?.focus()});
api.subscribe(render);api.invoke('initial').then(render);
