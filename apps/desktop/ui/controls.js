'use strict';
const api=window.openEgo,$=id=>document.getElementById(id);
let task,drag=null,noticeTimer,flashTimer;
const meanings={
 HUMAN_REQUIRED:'需要你完成验证',PERMISSION_REQUIRED:'需要站点权限',IDENTITY_MISMATCH:'账号或组织已变化',OUTCOME_UNKNOWN:'结果不明，请先核实',
 WRITE_NEEDS_USER:'请由本人确认写入',REQUESTED_BY_AGENT:'Agent 正在等待你',ORIGIN_DENIED:'目标站点不在授权范围',DIALOG_REQUIRES_USER:'需要你处理对话框',
 PROTECTED_CONTENT:'内容受保护，已暂停',RENDERER_GONE:'页面已中断',APPROVAL_EXPIRED:'审批已过期',CONTROL_LOST:'任务控制权已变化',LEASE_EXPIRED:'本次授权已到期',
 DIALOG_OPEN:'请先处理页面提示',UNOBSERVABLE:'暂不能核实当前页面',DEVICE_SUSPENDED:'设备已恢复，请核对页面'
};
// A transient message belongs to the control grant that produced it. Render
// must never carry it across handback or a switch to another task or page.
function sameGrant(a,b){
 return !!a&&!!b&&a.id===b.id&&a.page===b.page&&a.epoch===b.epoch&&a.state===b.state&&a.visible===b.visible;
}
function clearNotice(){clearTimeout(noticeTimer);$('notice').hidden=true;$('notice').textContent=''}
function notice(text){
 clearTimeout(noticeTimer);
 if($('notice').hidden||$('notice').textContent!==text)$('notice').textContent=text;
 $('notice').hidden=!text;
 if(text)noticeTimer=setTimeout(clearNotice,4300);
}
$('sweep').addEventListener('animationend',e=>{if(e.animationName==='sweep'){clearTimeout(flashTimer);document.body.classList.remove('sweeping')}});
function done(){
 const state=task;if(state?.depart)api.invoke('fadeDone',{spaceId:state.id,epoch:state.epoch}).catch(()=>{});
}
document.body.addEventListener('animationend',e=>{if(e.animationName==='depart')done()});
function render(s){
 // Native visibility alone may leave stale controls in the Windows UIA
 // tree. Revoke keyboard/pointer input as well as painting and narration.
 document.body.inert=!s.visible||!!s.depart;document.body.hidden=!s.visible;
 if(!s.visible){
  clearNotice();clearTimeout(flashTimer);drag=null;task=s;
  $('take').disabled=$('stop').disabled=true;$('modal').hidden=true;
  for(const id of ['name','state','dialogTitle','dialogText'])$(id).textContent='';
  document.body.classList.remove('depart','sweeping');document.body.dataset.state=s.state||'hidden';return;
 }
 const previous=task,showSweep=s.visible&&s.state==='running'&&s.motion!==false&&(!previous?.visible||previous.id!==s.id||previous.state!=='running');
 if(showSweep){
  clearTimeout(flashTimer);document.body.classList.remove('sweeping');
  void $('sweep').offsetWidth;document.body.classList.add('sweeping');
  flashTimer=setTimeout(()=>document.body.classList.remove('sweeping'),1800);
 }else if(!s.visible||s.state!=='running'||s.motion===false){clearTimeout(flashTimer);document.body.classList.remove('sweeping')}
 document.body.classList.toggle('depart',!!s.depart);
 $('take').disabled=$('stop').disabled=!!s.depart;
 if(!sameGrant(previous,s)){clearNotice();drag=null}
 task=s;document.body.dataset.state=s.state;document.body.classList.toggle('reduce',s.motion===false);
 $('name').textContent=s.name||'任务空间';$('name').title=s.name||'';
 const caption=s.depart?'任务已结束':s.state==='manual'?'由你控制 · Agent 已暂停':s.state==='review'?'等待你的确认':s.state==='waiting'?'等待用户 · '+(meanings[s.reason]||'需要接管'):'Agent 正在控制';
 $('state').textContent=(s.recording?'● 录制中 · ':'')+caption;$('state').title=caption;
 $('take').textContent=s.state==='manual'?'交还并继续':s.state==='review'?'查看确认':'接管';
 $('modal').hidden=!s.dialog;if(s.dialog){$('dialogTitle').textContent=s.dialog.origin+' 提示';$('dialogText').textContent=s.dialog.message;$('dismiss').hidden=s.dialog.type==='alert'}
 const offset=s.state==='manual'?{x:0,y:0}:s.offset||{x:0,y:0};position(offset);
 if(s.depart&&matchMedia('(prefers-reduced-motion:reduce)').matches)done();
 if(s.notice&&s.state==='manual'&&s.notice!==previous?.notice)notice(s.notice);
}
function position(offset){
 const panel=$('panel'),max=Math.max(0,(innerWidth-panel.offsetWidth)/2-4);
 panel.style.left='calc(50% + '+Math.max(-max,Math.min(max,offset.x))+'px)';
 panel.style.bottom=Math.max(9,Math.min(innerHeight-panel.offsetHeight-3,(task?.state==='manual'?14:22)-offset.y))+'px';
}
async function invoke(op,extra={}){
 const grant=task;if(!grant||grant.depart||!grant.visible)return;
 try{await api.invoke(op,{spaceId:grant.id,page:grant.page,epoch:grant.epoch,...extra})}
 catch(e){
  if(!sameGrant(grant,task))return;
  const code=e.message.split(': ').pop();notice(meanings[code]||'还不能继续，请先确认当前页面。');
 }
}
$('take').onclick=()=>invoke(task.state==='manual'?'resume':task.state==='review'?'review':'take');
$('stop').onclick=()=>invoke('stop');$('accept').onclick=()=>invoke('acceptDialog');$('dismiss').onclick=()=>invoke('dismissDialog');
$('grip').onpointerdown=e=>{drag={x:e.screenX,y:e.screenY,base:task.offset||{x:0,y:0}};e.currentTarget.setPointerCapture(e.pointerId)};
$('grip').onpointermove=e=>{if(!drag)return;drag.value={x:drag.base.x+e.screenX-drag.x,y:drag.base.y+e.screenY-drag.y};if(task.state!=='manual')position(drag.value)};
$('grip').onpointerup=()=>{if(drag?.value)invoke('dragControl',drag.value);drag=null};
$('shield').onclick=()=>notice('要操作这个页面，请先在下方点“接管”。');
window.addEventListener('keydown',e=>{if(e.key==='Escape')invoke('overview')});
api.subscribe(render);api.invoke('initial').then(render);
