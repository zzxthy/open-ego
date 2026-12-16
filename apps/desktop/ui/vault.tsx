import React,{useEffect,useState} from 'react';
import {Lock,FolderOpen,ShieldCheck,CheckCircle2,ArrowUp,ArrowDown,} from 'lucide-react';
import {LinkRow,Toggle,when,useApp} from './model';
type Preview={direction:'pull'|'push';ticket:string;revision:number;counts:Record<string,number>;changes:{identity?:{before:string;after:string;photo:boolean};settings?:{key:string;before:unknown;after:unknown}[]};conflict:boolean};
const names:Record<string,string>={bookmarks:'书签',reading:'阅读清单',identity:'资料名称与头像',settings:'外观、搜索与标签偏好',history:'保留期内的浏览历史',themes:'离线颜色主题'};
const hints:Record<string,string>={identity:'仅此资料。恢复前显示名称变化。',settings:'应用于所有窗口，不含权限和诊断。',themes:'只合并颜色，新主题默认不启用。',history:'默认关闭，仅地址、标题与访问日期。'};
const fields:Record<string,string>={theme:'主题',vertical:'竖向标签',motion:'动效',bookmarksBar:'书签栏',highContrast:'对比度',zoom:'缩放',search:'搜索引擎',lastTab:'最后一个标签'};
const value=(x:unknown)=>typeof x==='boolean'?x?'开启':'关闭':({dark:'深色',light:'浅色',system:'跟随系统',window:'关闭窗口',blank:'新标签',overview:'空间概览'} as Record<string,string>)[String(x)]||String(x);
function Pin({label,input,set}:{label:string;input:string;set:(v:string)=>void}){
 return <label>{label}<input type="password" aria-label={label} value={input} inputMode="numeric" maxLength={12} autoComplete="new-password" onChange={e=>set(e.target.value.replace(/[^0-9]/g,''))} placeholder="6 至 12 位，不能全部相同"/></label>
}
export function VaultPanel(){
 const {state,act,profile}=useApp(),v=state.vault;
 const [mode,setMode]=useState('create'),[alias,setAlias]=useState(''),[pin,setPin]=useState(''),[again,setAgain]=useState(''),[nextPin,setNext]=useState('');
 const [busy,setBusy]=useState(false),[saved,setSaved]=useState(''),[recovery,setRecovery]=useState(''),[confirmation,setConfirmation]=useState('');
 const [review,setReview]=useState<Preview>(),[ack,setAck]=useState(false),[note,setNote]=useState('');
 const [types,setTypes]=useState<string[]>(v?.types||['bookmarks','reading']);
 const reset=()=>{setPin('');setAgain('');setRecovery('');setNext('');setConfirmation('');setReview(undefined);setAck(false)};
 useEffect(()=>{setTypes(v?.types||[]);if(v?.locked){reset();setSaved('')}},[JSON.stringify(v?.types),v?.locked]);
 const call=async(action:string,more:Record<string,unknown>={})=>{
  if(busy)return;setBusy(true);setNote('');
  try{
   const r=await act('vaultAction',{action,...more});
   if(!r||r.canceled){if(action==='commit')setReview(undefined);return}
   reset();setMode('create');
   if(r.recovery)setSaved(r.recovery);
   if(action==='preview')setReview(r);
   if(action==='types')setNote('已保存本机选择。不会删除目录中以前的版本。');
   if(action==='changePin')setNote('本机 PIN 已更新。恢复密钥不变。');
   if(action==='commit')setNote((r.direction==='push'?'已保存加密版本 ':'已应用版本 ')+r.revision+'。');
   if(action==='unlink')setNote('已解除关联。本机资料和加密目录均已保留。');
  }finally{setBusy(false)}
 };
 if(!v)return <p>请先在个人空间的设置中启用加密目录同步。</p>;
 const binding=!v.enabled||mode==='recover',newVault=mode==='create'&&!v.enabled;
 const ready=pin.length>=6&&pin===again&&(newVault?!!alias.trim():recovery.length===32);
 const changed=types.slice().sort().join(',')!==v.types.slice().sort().join(',');
 const recoveryBox=<label>恢复密钥<input aria-label="恢复密钥" type="password" value={recovery} autoComplete="off" onChange={e=>setRecovery(e.target.value.trim())} placeholder="创建时保管的 32 个字符"/></label>;
 const restore=()=>call(mode,{pin,label:alias,recovery});
 return <div className="vaultPanel" aria-busy={busy}>
  <div className="taskHead"><span className="vaultIcon">{v.locked?<Lock size={20}/>:<ShieldCheck size={21}/>}</span><div className="grow"><strong>{v.enabled?v.label:'为「'+profile?.name+'」关联加密目录'}</strong>
   <small>{v.enabled?(v.paused?'已暂停':v.locked?'需要本机 PIN':'已解锁')+' · 版本 '+v.revision+(v.lastSync?' · 上次同步 '+when(v.lastSync):''):'由你选择目录和资料类型。不会自动上传。'}</small></div>
   {v.enabled&&!v.locked&&!saved&&<button className="soft" onClick={()=>call('lock')}>锁定</button>}
  </div>
  {note&&<div role="status" className="vaultNote"><CheckCircle2 size={16}/>{note}</div>}
  {busy&&<div className="vaultBusy" role="status">正在核对本机资料…</div>}
  {saved&&!v.locked?<div className="warning"><strong>请立即离线保管恢复密钥</strong><p>仅显示这一次。换设备、重置 PIN 时都需要它。不要发给他人，或与加密目录放在一起。</p>
   <code id="recovery-key" className="recoveryKey">{saved}</code><div className="actions"><button id="key-noted" className="primary" onClick={()=>setSaved('')}>我已安全保存</button></div></div>:
  binding?<><div className="pane padded">
    {!v.enabled&&<div className="methodGroup">{[['create','新建资料库'],['bind','关联已有目录']].map(([k,t])=><button key={k} className={'soft '+(mode===k?'methodSelected':'')} onClick={()=>{reset();setMode(k)}}>{t}</button>)}</div>}
    {newVault?<label>资料库名称<input aria-label="资料库名称" value={alias} maxLength={32} onChange={e=>setAlias(e.target.value)} placeholder="例如：工作资料"/></label>:recoveryBox}
    <div className="pinPair"><Pin label="设置本机 PIN" input={pin} set={setPin}/><Pin label="再次输入 PIN" input={again} set={setAgain}/></div>
    <small className="muted">密钥由 Windows 与本机 PIN 共同保护。关闭面板或 5 分钟无操作后自动锁定。</small>
    <div className="actions">{v.enabled&&<button onClick={()=>{reset();setMode('create')}}>取消</button>}
    <button id="vault-connect" className="primary" disabled={!ready||busy} onClick={restore}><FolderOpen size={15}/>{mode==='recover'?'重设本机 PIN':'选择本地目录'}</button></div></div>
    <p>使用专用本地 NTFS 目录。每次写入生成独立的加密版本，旧版本仍保留。若需在别处恢复，请自行传输整个目录。不会复制站点 Cookie、密码、会话或信用卡。</p></>:
   v.locked?<div className="pane padded"><Pin label="本机 PIN" input={pin} set={setPin}/>
    {v.retrySeconds>0&&<p>输入错误次数过多，约 {v.retrySeconds} 秒后重试。</p>}
    <div className="actions"><button onClick={()=>{reset();setMode('recover')}}>使用恢复密钥</button>
    <button id="unlock-vault" className="primary" disabled={busy||v.retrySeconds>0||pin.length<6} onClick={()=>call('unlock',{pin})}>解锁</button></div></div>:
   v.paused?<div className="actions"><button className="primary" onClick={()=>call('resume')}>继续同步</button></div>:
   review?<div className="pane padded">
    <h3>{review.direction==='push'?'将以下内容写入新的加密版本':'从版本 '+review.revision+' 合并以下内容'}</h3>
    {Object.entries(review.counts).map(([k,count])=><LinkRow key={k} title={names[k]}><b>{count} 项</b></LinkRow>)}
    {review.changes.identity&&<p>名称：{review.changes.identity.before} → {review.changes.identity.after}，{review.changes.identity.photo?'使用目录中的头像':'使用字符头像'}。</p>}
    {review.changes.settings?.map(x=><p key={x.key}>{fields[x.key]}：{value(x.before)} → {value(x.after)}</p>)}
    <p>书签和清单按地址合并，不删除本机原有项目。选择的名称与偏好可能更新。</p>
    {review.conflict&&<div className="warning"><LinkRow title="目录中有较新的版本" hint="请核对变更。确认后以勾选的类型继续，其他类型不写入本机。"><Toggle label="我已核对较新版本" on={ack} change={setAck}/></LinkRow></div>}
    <div className="actions"><button onClick={reset}>取消</button><button id="vault-commit" className="primary" disabled={busy||review.conflict&&!ack} onClick={()=>call('commit',{ticket:review.ticket,confirm:true,acknowledge:ack})}>确认{review.direction==='push'?'写入':'合并'}</button></div>
   </div>:<>
    <div className="actions start"><button id="vault-push" disabled={busy||changed} onClick={()=>call('preview',{direction:'push'})}><ArrowUp size={15}/>写入目录</button>
     <button id="vault-pull" disabled={busy||changed} onClick={()=>call('preview',{direction:'pull'})}><ArrowDown size={15}/>从目录合并</button>
     <button disabled={busy} onClick={()=>call('pause')}>暂停</button></div>
    <h3>同步哪些内容</h3>
    <div className="pane">{Object.keys(names).map(k=><LinkRow key={k} title={names[k]} hint={hints[k]}><Toggle label={'同步'+names[k]} on={types.includes(k)} change={on=>setTypes(on?[...types,k]:types.filter(x=>x!==k))}/></LinkRow>)}</div>
    {changed&&<div className="actions"><button onClick={()=>setTypes(v.types)}>重置选择</button><button className="primary" disabled={busy||!types.length} onClick={()=>call('types',{types})}>保存选择</button></div>}
    <details><summary>更换本机 PIN</summary><Pin label="旧 PIN" input={pin} set={setPin}/>
     <div className="pinPair"><Pin label="新的 PIN" input={nextPin} set={setNext}/><Pin label="重复新 PIN" input={again} set={setAgain}/></div>
     <div className="actions"><button disabled={busy||!pin||nextPin!==again||again.length<6} onClick={()=>call('changePin',{pin,nextPin})}>确认更换</button></div></details>
   </>}
  {v.enabled&&!saved&&<details><summary>解除此资料的同步关联</summary><p>保留本机资料和全部加密版本。下次关联需要恢复密钥。</p>
    <label>输入资料库名称确认<input value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label>
    <button className="dangerText" disabled={busy||confirmation!==v.label} onClick={()=>call('unlink',{confirm:confirmation})}>解除关联</button></details>}
 </div>
}
