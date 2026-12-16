import React,{useEffect,useState,useRef} from 'react';
import {VaultPanel} from './vault';
import {Activity,AlertTriangle,AppWindow,ArrowDown,ArrowUp,ArrowUpRight,BookOpen,Bookmark,Check,CheckCircle2,ChevronRight,Clipboard,Clock4,Copy,Database,Download,ExternalLink,Eye,FileDown,FileText,Folder,FolderOpen,Globe2,Hand,History,Keyboard,Layers2,Link2,Lock,MessageSquare,Monitor,MoreHorizontal,MousePointerClick,Pause,Play,Plus,RefreshCw,RotateCcw,Save,Search,Send,Settings,Shield,ShieldCheck,Square,Star,Terminal,Trash2,Upload,UserRound,Users,Video,X,ZoomIn} from 'lucide-react';
import {Avatar,Badge,Dialog,Empty,FileEntry,Flow,Icon,LinkRow,Mark,Setting,Toggle,byteSize,hostName,reasons,status,terminal,useApp,when} from './model';
const caps:Record<string,string>={read:'读取可见内容',navigate:'标签及导航',interact:'页面交互',capture:'截图 / PDF / 录制',files:'文件交接'};
const labels:Record<string,string>={vault:'加密目录同步',themes:'扩展与主题',settings:'设置',bookmarks:'书签',downloads:'下载内容',history:'历史记录',profiles:'浏览资料',audit:'任务记录',workflow:'本机工作流',task:'任务详情',requests:'任务授权',files:'文件授权',permissions:'站点权限',review:'确认操作',shortcuts:'键盘快捷键',reading:'阅读清单',inspect:'页面检查',taskCreate:'新建任务空间',spaceCreate:'添加空间'};
export function Panels(){
 const {state,space}=useApp();const name=state.drawer;
 const sections:Record<string,React.ReactNode>={vault:<VaultPanel/>,themes:<Themes/>,settings:<SettingsPanel/>,profiles:<Profiles/>,audit:<Audit/>,task:<Task/>,requests:<Requests/>,review:<Approval/>,downloads:<Downloads/>,files:<Files/>,permissions:<Permissions/>,workflow:<Workflows/>,shortcuts:<Keys/>,inspect:<Inspect/>,spaceCreate:<NewSpace/>,taskCreate:<NewTask/>};
 return <Dialog title={name==='task'&&space.personal?'空间详情':labels[name]||'Open Ego'} wide={['workflow','inspect','audit'].includes(name)}>{sections[name]||<Collection/>}</Dialog>
}
export function Welcome(){
 const {act}=useApp();const [history,setHistory]=useState(true),[suggest,setSuggest]=useState(true),[diagnostics,setDiagnostics]=useState(false);
 const [step,setStep]=useState(0),heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus({preventScroll:true})},[step]);
 const finish=(load=false)=>act('welcome',{history,suggestions:suggest,diagnostics,import:load});
 return <div className="veil onboarding"><section className="dialog welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title" data-step={step}>
 <div className="welcomeHead"><Mark/><div className="welcomeSteps" aria-label={'第 '+(step+1)+' 步，共 3 步'}>{[0,1,2].map(x=><i key={x} data-on={x<=step}/>)}</div></div>
 <div className="welcomePage" key={step}>
 <h1 ref={heading} tabIndex={-1} id="welcome-title">{['欢迎使用 Open Ego','隐私','带上你的书签'][step]}</h1>
 {step===0&&<><p>你在个人空间浏览，任务在旁边独立运行。随时查看进度、接管或停止。</p>
 <div className="pane"><LinkRow icon={Layers2} title="一个目标，一个空间" hint="按 Ctrl + Shift + S，查看个人页和运行中的任务。"/>
 <LinkRow icon={Hand} title="验证由你处理" hint="遇到登录或验证，任务停在原页。你完成后，点击交还并继续。"/></div></>}
 {step===1&&<><p>这些选择保存在本机，之后可在设置中更改。</p>
 <div className="pane"><LinkRow icon={History} title="在本机保留浏览历史" hint="默认仅保留 7 天，不记录查询参数。"><Toggle label="保留浏览历史" on={history} change={setHistory}/></LinkRow>
 <LinkRow icon={Search} title="根据本机书签和历史建议网址" hint="编辑时不会将输入内容发给搜索引擎。"><Toggle label="本机网址建议" on={suggest} change={setSuggest}/></LinkRow>
 <LinkRow icon={Activity} title="显示本机诊断信息" hint="只显示版本、渲染方式与资源计数，不上传。"><Toggle label="显示本机诊断" on={diagnostics} change={setDiagnostics}/></LinkRow>
 </div>
 <details className="privacyDetails"><summary>数据如何使用？</summary><p>历史记录不包含查询参数。本机建议来自书签和历史，诊断信息不上传。浏览网页或按回车搜索时，目标站点会收到请求。助手不会自动发送页面。</p></details></>}
 {step===2&&<><p>可以从本人导出的 HTML、JSON、Firefox 压缩书签或 Open Ego 资料备份开始。也可稍后从书签面板导入。</p>
 <div className="pane"><LinkRow icon={ShieldCheck} title="先预览，再确认" hint="只导入你勾选的内容，不复制其他浏览器的密码或登录状态。"/></div></>}
 </div>
 <div className="actions">{step>0&&<button id="welcome-back" onClick={()=>setStep(step-1)}>上一步</button>}
 {step===2?<><button id="welcome-import" onClick={()=>finish(true)}>从文件导入书签</button><button className="primary" onClick={()=>finish()}>开始使用</button></>:<button className="primary" onClick={()=>setStep(step+1)}>继续<ChevronRight size={15}/></button>}</div>
 </section></div>
}
function NewSpace(){
 const {state,space,act}=useApp();const [name,setName]=useState('');let n=state.nextSpaceNumber;while(state.spaces.some(x=>x.name==='Space '+n))n++;
 const [profile,setProfile]=useState(space.guest?'default':space.profile);
 return <><p>同一资料的空间共享站点会话，访客空间则单独隔离。</p>
 <label>空间名称<input placeholder={'Space '+n} value={name} onChange={e=>setName(e.target.value)} autoFocus maxLength={60}/></label>
 <label>浏览资料<select value={profile} onChange={e=>setProfile(e.target.value)}>{state.profiles.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}<option value="guest">访客 · 临时</option></select></label>
 <div className="actions"><button className="primary" onClick={()=>act('newSpace',{name,profile,guest:profile==='guest'})}>创建空间</button></div>
 <hr/>{state.demo?<div className="pane"><LinkRow title="创建后台演练任务" hint="打开本机资料库，检查分页、截图和导出。" icon={Play} onClick={()=>act('demoTask',{mode:'library'})}/>
 <LinkRow title="体验人工接管" hint="同一页面暂停、由你确认、再明确交还。" icon={Hand} onClick={()=>act('demoTask',{mode:'verify'})}/></div>:
 <LinkRow title="需要 Agent 工作？" hint="新建限定站点和操作范围的任务空间。" icon={Layers2} onClick={()=>act('taskCreate')}/>}</>
}
function NewTask(){
 const {state,profile,act}=useApp();
 const [url,setUrl]=useState(state.base||''),[name,setName]=useState(''),[scopes,setScopes]=useState(['read','navigate']),[foreground,setForeground]=useState(false);
 return <><p>仅添加你有权操作的站点。任务会使用「{profile?.name}」中的会话，不获得其他来源或任意脚本权限。</p>
 <label>任务名称<input autoFocus maxLength={60} value={name} onChange={e=>setName(e.target.value)} placeholder="例如：核对本月报表"/></label>
 <label>起始网址<input type="url" autoComplete="off" value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://…"/></label>
 <h3>允许的操作</h3><div className="pane">{Object.entries(caps).map(([k,v])=><LinkRow key={k} title={v}>{k==='read'?<span className="muted">必要</span>:<Toggle label={v} on={scopes.includes(k)} change={on=>setScopes(on?[...scopes,k]:scopes.filter(x=>x!==k))}/>}</LinkRow>)}</div>
 <LinkRow title="创建后打开任务页"><Toggle label="打开任务页" on={foreground} change={setForeground}/></LinkRow>
 <div className="actions"><button onClick={()=>act('drawerClose')}>取消</button><button className="primary" disabled={!url.trim()} onClick={()=>act('newTask',{name,url,foreground,capabilities:scopes})}>创建任务</button></div></>
}
function Reader(){
 const {state,act}=useApp(),reader=state.reader;const [confirm,C]=useState(''),[busy,B]=useState(false);
 if(!reader)return null;
 const buttons:Record<string,string>={install:'添加阅读扩展',enable:'启用',disable:'停用',update:'更新到 1.1',rollback:'回退到 1.0',remove:'移除'};
 const apply=async(action:string)=>{
  if(!['install','disable'].includes(action)&&action!==confirm){C(action);return}
  B(true);try{await act('readerExtension',{action,confirm:action===confirm});C('')}finally{B(false)}
 };
 return <><h3>本机扩展</h3><div className="pane padded readerExt">
  <div className="inline"><BookOpen size={22}/><strong className="grow">本机专注阅读 {reader.version}</strong><small>{reader.loaded?'已启用':reader.installed?'已停用':'未添加'}</small></div>
  <p>仅限 127.0.0.1 上用 data-open-ego-reader="on" 标记的文章。只注入本地 CSS，不执行脚本，不读取浏览历史。当前资料共享此设置。</p>
  {reader.error&&<p className="warning">扩展启动失败，已停用。请检查本机文件或版本。</p>}
  {confirm?<div className="warning"><strong>确认{buttons[confirm]}？</strong><p>{confirm==='enable'?'重新加载网页后，已标记的文章将采用阅读样式。':'重新读取文章后不再使用旧版样式。更换版本后请再次确认启用。'}</p>
   <div className="actions"><button onClick={()=>C('')}>取消</button><button id="reader-confirm" className="primary" disabled={busy} onClick={()=>apply(confirm)}>确认{buttons[confirm]}</button></div></div>:
   <div className="actions start">{(reader.installed?[reader.loaded?'disable':'enable',reader.version==='1.1'?'rollback':'update','remove']:['install']).map(k=><button id={'reader-'+k} key={k} className={k==='remove'?'dangerText':''} disabled={busy||reader.loading} onClick={()=>apply(k)}>{buttons[k]}</button>)}
    {state.demo&&<button onClick={()=>act('navigate',{text:state.base+'/reader',newTab:true})}>打开示例文章</button>}</div>}
 </div></>
}
function Themes(){
 const {state,act}=useApp();
 return <><Reader/><h3>本机主题</h3><p>只读取你选择的 MV3 主题清单中的颜色，不运行代码、不访问网页。主题仅用于此资料的个人空间；高对比度、任务提示和不匹配当前明暗度的颜色优先使用默认样式。</p>
 <div className="actions start"><button onClick={()=>act('themeManager',{action:'sample'})}>添加示例主题</button><button className="primary" onClick={()=>act('themeManager',{action:'install'})}>导入 manifest.json</button></div>
 {state.themes.length===0&&<Empty title="还没有本机主题" detail="示例主题适合浅色模式。导入后可预览颜色，再决定是否启用。"/>}
 {state.themes.map(item=><div key={item.id} className="pane padded"><div className="inline"><strong className="grow">{item.name} · {item.version}</strong><span className="palette">{Object.entries(item.colors).map(([name,hex])=><i key={name} title={name+' '+hex} style={{backgroundColor:hex}}/>)}</span></div>
 <div className="actions start"><button onClick={()=>act('themeManager',{action:item.enabled?'disable':'enable',id:item.id})}>{item.enabled?'停用主题':'启用主题'}</button><button className="dangerText" onClick={()=>act('themeManager',{action:'remove',id:item.id})}>移除主题</button></div></div>)}</>
}
function SettingsPanel(){
 const {state,space,act,setPref}=useApp();const prefs=state.preferences;const [token,setToken]=useState(''),[term,setTerm]=useState('');
 const match=(text:string)=>!term||text.toLowerCase().includes(term.toLowerCase());
 return <><div className="searchSmall"><Search size={16}/><input placeholder="搜索设置" aria-label="搜索设置" value={term} onChange={e=>setTerm(e.target.value)}/></div>
 {match('外观 主题 扩展 深色 浅色 动效 高对比度 标签 书签')&&<><h3>外观</h3><div className="pane">
 <LinkRow title="主题"><select aria-label="主题" value={prefs.theme} onChange={e=>setPref({theme:e.target.value})}><option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></LinkRow>
 <Setting title="垂直标签页" prop="vertical"/><Setting title="显示书签栏" prop="bookmarksBar"/><Setting title="空间切换动效" hint="系统开启减少动态效果时优先遵循系统。" prop="motion"/>
 <Setting title="增强对比度" prop="highContrast"/>
 <LinkRow title="关闭最后一个标签时" hint="有其他空间时不直接关闭整个窗口。"><select aria-label="关闭最后一个标签时" value={prefs.lastTab} onChange={e=>setPref({lastTab:e.target.value})}><option value="overview">返回空间概览</option><option value="window">关闭窗口</option><option value="blank">新建空白页</option></select></LinkRow>
 {!state.isGuest&&<LinkRow title="扩展与主题" hint="本机阅读扩展和离线颜色主题。按资料管理。" onClick={()=>act('themes')}/>} </div></>}
 {match('搜索 默认 链接 历史 隐私 站点 权限 数据 留存')&&<><h3>浏览与隐私</h3><div className="pane">
 <LinkRow title="搜索引擎"><select aria-label="搜索引擎" value={prefs.search} onChange={e=>setPref({search:e.target.value})}><option value="bing">Bing</option><option value="google">Google</option><option value="duckduckgo">DuckDuckGo</option><option value="baidu">百度</option></select></LinkRow>
 <Setting title="本机地址建议" hint="仅匹配本机历史和书签，不发送输入内容。" prop="suggestions"/><Setting title="记录浏览历史" prop="history"/>
 <LinkRow title="历史及审计保留天数"><select aria-label="保留天数" value={prefs.retainDays} onChange={e=>setPref({retainDays:+e.target.value})}>{[1,7,14,30,90].map(n=><option key={n} value={n}>{n} 天</option>)}</select></LinkRow>
 <LinkRow icon={Shield} title="站点权限" onClick={()=>act('permissions')}/><LinkRow icon={Bookmark} title="书签与导入" onClick={()=>act('bookmarks')}/>
 {!state.demo&&<LinkRow icon={ExternalLink} title="打开 Windows 默认应用设置" hint="不会自动更改默认浏览器。" onClick={()=>act('defaultBrowser')}/>}</div></>}
 {match('资料 账号 账户 PIN 加密 同步 导出')&&!state.isGuest&&<><h3>资料与同步</h3><div className="pane">
 <LinkRow title="管理本机资料" icon={Users} onClick={()=>act('profiles')}/>
 <Setting title="加密目录同步" hint="实验功能，默认关闭。每份资料单独关联本地目录。不会自动上传到云端。" prop="vaultEnabled"/>
 {prefs.vaultEnabled&&(space.personal?<LinkRow icon={Lock} title="本机资料库与 PIN" hint="选择内容、查看变更或恢复另一台设备的加密目录" onClick={()=>act('vault')}/>:<LinkRow title="请在个人空间管理同步"/>)}
 </div></>}
 {match('本机客户端 配对 Agent SDK Codex Claude 任务 授权 工作流 审计')&&<><h3>本机客户端</h3><div className="pane">
 <LinkRow icon={Terminal} title="连接本机工具" hint="一次性配对码有效 90 秒。客户端每次创建任务仍需你批准。"><button className="soft" onClick={async()=>{const r=await act('pair');if(r)setToken(r.code)}}>生成配对码</button></LinkRow>
 {token&&<div className="token"><code>{token}</code><small>仅粘贴进你信任的本机客户端，不要发到对话或仓库。</small></div>}
 {state.clients.map(r=><LinkRow key={r.id} title={r.label} hint={'有效至 '+when(r.expires)}><button className="dangerText" onClick={()=>act('unpair',{client:r.id})}>撤销</button></LinkRow>)}
 <LinkRow icon={CheckCircle2} title="待授权请求" hint={state.requests.length+' 项'} onClick={()=>act('requests')}/>
 <LinkRow icon={Play} title="本机工作流" onClick={()=>act('workflow')}/><LinkRow icon={Activity} title="查看任务记录" onClick={()=>act('audit')}/></div></>}
 {match('系统 窗口 内存 资源 图形 后台 托盘 版本 Chromium CloakBrowser')&&<><h3>系统</h3><div className="pane">
 {!state.demo&&!state.isGuest&&<Setting title="关闭最后一个窗口时驻留托盘" prop="stayInTray"/>}
 <LinkRow title="清理空的已结束空间" hint="不会清理固定空间、用户标签页或等待接管的任务。"><select aria-label="空间空闲回收" value={prefs.idleMinutes} onChange={e=>setPref({idleMinutes:+e.target.value})}>{[5,15,30,60,120].map(n=><option key={n} value={n}>{n} 分钟</option>)}</select></LinkRow>
 <LinkRow title="图形渲染" hint="重新启动后生效。"><select aria-label="图形渲染" value={prefs.graphics} onChange={e=>setPref({graphics:e.target.value})}><option value="default">系统默认</option><option value="software">软件渲染</option></select></LinkRow>
 <Setting title="独立资料管理窗口" hint="实验功能。关闭时仍可在当前窗口管理资料。" prop="profileWindow"/>
 <Setting title="显示本机诊断信息" hint="不向外发送数据。" prop="diagnostics"/>
 {prefs.diagnostics&&<LinkRow title={'当前窗口 · '+state.spaces.length+' 个空间'} hint={state.spaces.reduce((n,s)=>n+s.pages.length,0)+' 个标签 · '+state.spaces.flatMap(s=>s.pages).filter(p=>p.suspended).length+' 个已卸载 · '+(state.software?'软件渲染':'默认渲染')} />}
 <LinkRow icon={Keyboard} title="快捷键" onClick={()=>act('shortcuts')}/><LinkRow icon={Monitor} title={'Open Ego '+state.version} hint={state.engine}/>
 <LinkRow icon={Lock} title="CloakBrowser · 未启用" hint="上游封装与浏览器内核不同。专有内核未完成授权、普通模式和内嵌验证。"/></div></>}
 {term&&<div className="muted">仅显示与「{term}」相关的设置分组。</div>}</>
}
function Profiles(){
 const {state,space,act}=useApp();const [edit,setEdit]=useState(''),[name,setName]=useState(''),[color,setColor]=useState('#4c74c8'),[avatar,setAvatar]=useState(''),[confirm,setConfirm]=useState(''),[deleting,setDeleting]=useState('');
 const person=state.profiles.find(x=>x.id===deleting);
 const [photo,setPhoto]=useState<{photo:string;ticket?:string;clear?:boolean}>();
 const dragged=useRef<string>(''),[chooser,setChooser]=useState(false),[destination,setDestination]=useState(space.profile);
 const synced=state.profiles.filter(r=>r.sync?.enabled),local=state.profiles.filter(r=>!r.sync?.enabled);
 const oldRects=useRef<Map<string,DOMRect>>(new Map());
 React.useLayoutEffect(()=>{
  const next=new Map<string,DOMRect>();
  document.querySelectorAll<HTMLElement>('[data-profile],[data-profile-action]').forEach(el=>{
   const key=el.dataset.profile||el.dataset.profileAction||'';
   const box=el.getBoundingClientRect(),was=oldRects.current.get(key);next.set(key,box);
   if(!was||!state.preferences.motion||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
   const dx=was.x-box.x,dy=was.y-box.y;if(Math.abs(dx)+Math.abs(dy)<1)return;
   el.animate([{transform:'translate('+dx+'px,'+dy+'px)'},{transform:'translate(0,0)'}],{duration:200,easing:'cubic-bezier(.19,.83,.2,1)'});
  });oldRects.current=next;
 },[state.profiles.map(r=>r.id+':'+Number(!!r.sync?.enabled)).join(','),state.preferences.motion]);
 const add=()=>{setEdit('new');setPhoto(undefined);setName('');setAvatar('');setDeleting('');setChooser(false)};
 const section=(list:typeof state.profiles,paired:boolean)=>{
  if(!list.length)return null;
  const order=(id:string)=>state.profiles.findIndex(x=>x.id===id);
  return <section className={'profileSection '+(paired?'paired':'local')+(synced.length&&!paired?' revealAction':'')}>
  <div className="profileHeading"><h3>{paired?'已关联的资料库':'仅在此设备上'}</h3>
  <button className="soft addImport" data-profile-action={paired?'paired':'local'} onClick={()=>{setChooser(true);setEdit('');setDeleting('');setDestination(list.some(r=>r.id===space.profile)?space.profile:list[0].id)}}><Plus size={15}/>添加或导入</button></div>
  <div className="profileCards">{list.map((r,i)=><div className={'linkRow profileRow'+(r.id===space.profile?' currentProfile':'')} key={r.id} data-profile={r.id} draggable onDragStart={e=>{dragged.current=r.id;e.dataTransfer.setData('application/x-oe-profile',r.id);e.dataTransfer.effectAllowed='move'}}
   onDragEnd={()=>{dragged.current=''}} onDragOver={e=>{if(list.some(x=>x.id===dragged.current))e.preventDefault()}} onDrop={e=>{e.preventDefault();const id=dragged.current;dragged.current='';if(id&&id!==r.id&&list.some(x=>x.id===id)&&id===e.dataTransfer.getData('application/x-oe-profile'))act('profile',{action:'move',values:{id,order:order(r.id)}})}}>
   <Avatar profile={r}/><button className="grow textBtn" onClick={()=>act('useProfile',{id:r.id})}>{r.name}{space.profile===r.id&&<small>当前资料</small>}</button>
   {r.sync?.enabled&&<button className="soft syncFlag" onClick={()=>act('useProfile',{id:r.id,openVault:true})}>{r.sync.locked&&!r.sync.paused?<AlertTriangle size={14}/>:<Lock size={13}/>}{r.sync.paused?'同步已暂停':r.sync.locked?'需要 PIN':'已关联'}</button>}
   <div className="profileTools"><Icon icon={ArrowUp} label={'上移 '+r.name} disabled={!i} onClick={()=>act('profile',{action:'move',values:{id:r.id,order:order(list[i-1].id)}})}/>
   <Icon icon={ArrowDown} label={'下移 '+r.name} disabled={i===list.length-1} onClick={()=>act('profile',{action:'move',values:{id:r.id,order:order(list[i+1].id)}})}/>
   <button className="soft" onClick={()=>{setChooser(false);setPhoto(r.photo?{photo:r.photo}:undefined);setEdit(r.id);setName(r.name);setAvatar(r.avatar);setColor(r.color);setDeleting('')}}>编辑</button>
   {r.id!=='default'&&<Icon icon={Trash2} label={'移除 '+r.name} onClick={()=>{setChooser(false);setDeleting(r.id);setEdit('');setConfirm('')}}/>}</div></div>)}</div></section>;
 };
 return <><p>每份资料的站点数据和授权相互隔离。选择资料会在个人空间打开。</p>
 {section(synced,true)}{section(local,false)}
 {chooser&&<div className="pane padded importChoice"><h3>添加或导入</h3>
 <button className="linkRow newProfile" onClick={add}><UserRound size={18}/>添加空白资料</button>
 <label>选择导入目标<select aria-label="选择导入目标" value={destination} onChange={e=>setDestination(e.target.value)}>{state.profiles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
 <div className="actions"><button onClick={()=>setChooser(false)}>取消</button><button id="profile-import" className="primary" onClick={()=>act('useProfile',{id:destination,openImport:true})}>前往书签导入</button></div></div>}
 <div className="actions start"><button onClick={()=>act('guestWindow')}>访客窗口</button><button disabled={space.guest} onClick={()=>act('exportProfile')}>导出当前资料</button></div>
 {edit&&<div className="pane padded"><h3>{edit==='new'?'添加资料':'编辑资料'}</h3>
 <div className="inline photoEdit"><Avatar profile={{name,id:edit,avatar,color,photo:photo?.photo}}/>
  <button className="soft" id="select-photo" onClick={async()=>{const result=await act('profilePhoto',{profile:edit});if(result)setPhoto(result)}}>选择本地图片</button>
  {photo?.photo&&<button className="soft" onClick={()=>setPhoto({photo:'',clear:true})}>改用字符</button>}
  <small>只保存裁剪后的头像</small></div>
  {!photo?.photo&&<div className="avatarSymbols" role="group" aria-label="选择头像符号">{['◆','◉','★','▲','☀','☁','♬','✦'].map(symbol=><button key={symbol} className="symbol" aria-label={'头像 '+symbol} aria-pressed={avatar===symbol} onClick={()=>setAvatar(symbol)}>{symbol}</button>)}</div>}
  <div className="inline"><input type="color" aria-label="头像颜色" value={color} onChange={e=>setColor(e.target.value)}/><input className="avatarInput" aria-label="头像字符" maxLength={6} value={avatar} placeholder="头像" onChange={e=>setAvatar(Array.from(e.target.value)[0]||'')}/><input autoFocus value={name} placeholder="名称" onChange={e=>setName(e.target.value)}/><button className="primary" onClick={async()=>{const r=await act('profile',{action:edit==='new'?'add':'edit',values:{name,color,avatar,id:edit,photoTicket:photo?.ticket,clearPhoto:photo?.clear}});if(r)setEdit('')}}>保存</button></div></div>}
 {person&&<div className="warning"><div className="inline"><Avatar profile={person}/><strong>移除 {person.name}</strong></div><p>将清除此资料在 Open Ego 的站点数据和本地记录。其他资料及已另存的文件不受影响。</p>
 {person.impact&&<><p>书签 {person.impact.bookmark} · 阅读清单 {person.impact.reading} · 历史 {person.impact.history} · 权限 {person.impact.permissions} · 主题 {person.impact.themes} · 工作流 {person.impact.workflows}</p>
 {person.impact.spaces>0&&<p>请先关闭这份资料下的 {person.impact.spaces} 个空间。</p>}</>}<input placeholder="请输入资料名确认" value={confirm} onChange={e=>setConfirm(e.target.value)}/><div className="actions"><button onClick={()=>setDeleting('')}>取消</button><button className="danger" disabled={confirm!==person.name||!!person.impact?.spaces} onClick={async()=>{if(await act('profile',{action:'remove',values:{id:person.id,confirm}}))setDeleting('')}}>确认移除</button></div></div>}</>
}
function ImportChoices(){
 const {state,act}=useApp(),p=state.preview!;
 const [bookmarks,B]=useState(true),[reading,R]=useState(false),[appearance,A]=useState(false),[history,H]=useState(false);
 const labels:Record<string,string>={theme:'主题',vertical:'竖排标签',motion:'界面动画',bookmarksBar:'书签栏',highContrast:'高对比度',zoom:'缩放',search:'搜索引擎',lastTab:'末标签行为'};
 const fmt=(v:string|number|boolean)=>typeof v==='boolean'?v?'开启':'关闭':typeof v==='number'?Math.round(v*100)+'%':({system:'跟随系统',dark:'深色',light:'浅色',window:'关闭窗口',blank:'空白页',overview:'空间概览'} as Record<string,string>)[v]||v;
 const count=(bookmarks?p.count:0)+(reading?p.readingCount:0)+(appearance?p.changes.length:0)+(history?p.historyCount:0);
 return <div className="pane padded">
  <b>{p.format} · 待导入 {count} 项 · 跳过 {p.dropped} 项</b>
  <small className="block">已过滤重复、非法地址、查询参数与过期历史。只显示每类前 6 项。</small>
  {p.historyCount>0&&<><LinkRow title={'历史 · '+p.historyCount} hint="默认不导入。确认后仅在当前资料中保留。"><Toggle label="确认导入历史" on={history} change={H}/></LinkRow>
   {p.history.map(x=><small className="block" key={x.url}>{x.title} · {hostName(x.url)} · {when(x.ts)}</small>)}</>}
  {p.portable&&<LinkRow title={'书签 · '+p.count}><Toggle label="导入书签" on={bookmarks} change={B}/></LinkRow>}
  {p.items.map(x=><small className="block" key={x.url}>{x.folder?x.folder+' › ':''}{x.title} · {hostName(x.url)}</small>)}
  {p.readingCount>0&&<><LinkRow title={'阅读清单 · '+p.readingCount}><Toggle label="导入阅读清单" on={reading} change={R}/></LinkRow>
   {p.reading.map(x=><small className="block" key={x.url}>{x.folder?x.folder+' › ':''}{x.title} · {hostName(x.url)}</small>)}</>}
  {p.changes.length>0&&<><LinkRow title="外观偏好" hint="应用于全部窗口，默认不覆盖"><Toggle label="导入外观" on={appearance} change={A}/></LinkRow>
   {p.changes.map(c=><small className="block" key={c.key}>{labels[c.key]}：{fmt(c.before)} → {fmt(c.after)}</small>)}</>}
  <div className="actions"><button onClick={()=>act('importCancel')}>取消</button>
   <button className="primary" disabled={!count} onClick={()=>act('importCommit',{ticket:p.ticket,bookmarks,reading,appearance,history})}>确认导入</button></div>
 </div>
}
function Collection(){
 const {state,space,act}=useApp();const [term,setTerm]=useState(''),[password,setPassword]=useState(''),[ask,setAsk]=useState(false);const kind=state.drawer==='bookmarks'?'bookmark':state.drawer==='reading'?'reading':'history';
 const items=(kind==='bookmark'?state.bookmarks:kind==='reading'?state.reading:state.history).filter(r=>(r.url+' '+r.title+' '+(r.folder||'')).toLowerCase().includes(term.toLowerCase()));
 return <><div className="searchSmall"><Search size={16}/><input value={term} placeholder="按名称或地址查找" onChange={e=>setTerm(e.target.value)} aria-label="查找记录"/></div>
 {kind==='bookmark'&&!space.guest&&<><div className="actions start"><button onClick={()=>act('importBookmarks',{password})}><Upload size={15}/>从文件导入</button><button onClick={()=>act('exportBookmarks',{password})}><Download size={15}/>导出</button><button onClick={()=>act('undoImport')}>撤回上次导入</button></div>
  <details><summary>支持哪些导出文件？</summary><p>Chrome / Edge 书签 HTML 或 Bookmarks JSON、Firefox HTML、JSON 或 bookmarks-*.jsonlz4 书签备份、Open Ego 资料。保留文件夹路径和有效日期。不要选择数据库、Cookie、密码或标签会话文件。单次最多 5000 个地址，解压后不超过 4 MiB。</p>
  <button className="soft" disabled={!state.preferences.history} onClick={()=>act('importBookmarks',{history:true})}>单独选择本人导出的历史 JSON</button></details>
  <details><summary>加密书签或资料备份</summary><p>仅用于本地备份或手动恢复，不会上传。保留书签、阅读清单和外观，不带历史、站点权限、会话或工作流。口令至少 12 个字符；留空将导出明文 JSON。</p><input type="password" autoComplete="new-password" placeholder="一次性备份口令" value={password} onChange={e=>setPassword(e.target.value)}/><div className="actions"><button onClick={()=>act('exportProfile',{password})}>导出资料备份</button></div></details>
 {state.preview&&<ImportChoices key={state.preview.ticket}/>}</>}
 {items.length>0?<><div className="pane">{items.map(x=><div className="linkRow" key={x.url}><Globe2 size={17}/><button className="textBtn grow" onClick={()=>act('navigate',{text:x.url})}><strong>{x.title}</strong><small>{x.folder?x.folder+' › ':''}{hostName(x.url)} · {when(x.ts)}</small></button><Icon icon={X} label={'删除 '+x.title} onClick={()=>act('collectionDelete',{kind,url:x.url})}/></div>)}</div>
 {kind==='history'&&<div className="actions"><button className="dangerText" onClick={()=>ask?act('collectionDelete',{kind,confirm:true}):setAsk(true)}>{ask?'确认清空当前资料的历史':'清空当前资料的历史'}</button></div>}</>:<Empty title="暂无记录" detail={space.guest?'访客空间不会保存历史。':'当前资料中没有匹配项目。'} icon={kind==='history'?History:BookOpen}/>}</>
}
function Requests(){
 const {state,act}=useApp();return <>{state.requests.map(r=><div key={r.ticket} className="pane padded"><h3>{r.agent} · {r.name}</h3><p>{r.claim?'请求接管已有空间，原客户端会立即失去控制。':'请求新建独立任务，不切换前台。'}</p>
 <p className="mono break">{r.allowed.join(' · ')}</p><p>浏览资料：{state.profiles.find(p=>p.id===r.profile)?.name} · 有效 {Math.ceil(r.ttl/60000)} 分钟</p><div className="chips">{r.capabilities.map(x=><span key={x}>{caps[x]}</span>)}</div>
 {r.identity&&<p>预期身份：{r.identity}</p>}<div className="actions"><button onClick={()=>act('decide',{ticket:r.ticket,approve:false})}>拒绝</button><button className="primary" onClick={()=>act('decide',{ticket:r.ticket,approve:true})}>仅允许本任务</button></div></div>)}
 {!state.requests.length&&<Empty icon={ShieldCheck} title="没有待处理请求" detail="已配对客户端的访问请求会在这里由你确认。"/>}</>
}
function UserPages(){
 const {space,act}=useApp();const [selected,pick]=useState('');
 const tabs=space.pages.filter(t=>t.openedBy==='user');
 const identity=(p:typeof tabs[number])=>[p.id,p.document,p.route,space.epoch].join(':');
 if(!tabs.length||space.personal||terminal(space))return null;
 const fresh={spaceId:space.id,epoch:space.epoch};
 return <section className="userAccess"><h3>本人打开的标签页</h3>
 <p>默认不共享。只读授权仅限当前任务和当前文档，换页或更换控制者后失效。无法填写、下载、点击或关闭这些页面。</p>
 <div className="pane">{tabs.map(page=><React.Fragment key={page.id}>
 <LinkRow title={page.title} hint={(page.readShared?'已授权只读':'不共享')+' · '+(page.hasUrl?hostName(page.url):'空白页')} icon={page.readShared?Eye:Lock}>
 {space.status==='manual'&&<button className="soft sharePage" disabled={!page.hasUrl||!!page.error||page.loading}
 onClick={()=>pick(identity(page))}>{page.readShared?'撤销':'只读授权'}</button>}</LinkRow>
 {selected===identity(page)&&space.status==='manual'&&<div className="padded"><p>{page.readShared?'撤销对此页面的读取？':'确认交还后，'+space.owner+' 可读取本页当前文档的可见文字和表格。请先确认页面不含敏感资料。'}</p>
 <div className="actions"><button onClick={()=>pick('')}>取消</button><button className="primary confirmShare" onClick={async()=>{
  await act('shareUserPage',{...fresh,page:page.id,document:page.document,route:page.route,approve:!page.readShared,confirm:true});pick('')
 }}>{page.readShared?'确认撤销':'仅授权本页'}</button></div></div>}</React.Fragment>)}</div>
 {space.status!=='manual'&&<small>请先接管，再管理单页授权。</small>}</section>
}
function Task(){
 const {space,page,act,state,profile}=useApp();const fresh={epoch:space.epoch,spaceId:space.id};
 return <><div className="taskHead"><Avatar profile={profile} guest={space.guest}/><div className="grow"><strong>{space.name}</strong><small>{profile?.name||'访客'} · {space.pages.length} 个标签</small></div><Badge item={space}/></div>
 {space.reason&&<p className="warning">{reasons[space.reason]||'当前任务已暂停。请核实页面状态。'}</p>}
 {!space.personal&&<><p className="muted">允许的来源：{space.origins.join('，')}<br/>控制者：{space.owner} · 有效至 {when(space.expires)}</p><div className="chips">{space.capabilities.map(x=><span key={x}>{caps[x]}</span>)}</div>
 <div className="actions start">{space.status==='review'&&<button className="primary" onClick={()=>act('review')}>查看确认</button>}
 {['running','waiting'].includes(space.status)&&<button className="primary" onClick={()=>act('take',fresh)}>接管原页面</button>}
 {space.status==='manual'&&<button className="primary" onClick={()=>act('resume',fresh)}>交还并继续</button>}
 {!terminal(space)&&<button className="dangerText" onClick={()=>act('stop',fresh)}>停止任务</button>}
 {space.status==='running'&&<button onClick={()=>act('finish',fresh)}>完成并保留当前页</button>}</div></>}
 <div className="pane">
 {space.personal?<LinkRow icon={Layers2} title="新建任务空间" onClick={()=>act('taskCreate')}/>:<>
 <LinkRow icon={Eye} title="检查当前页面" hint="快照、已渲染表格、链接与可授权导出。" onClick={()=>act('inspect')}/>
 {space.capabilities.includes('files')&&<LinkRow icon={Folder} title="授权文件" onClick={()=>act('files')}/>}</>}
 <LinkRow icon={Download} title="下载内容与导出" onClick={()=>act('downloads')}/>
 <LinkRow icon={Layers2} title="查看所有空间" onClick={()=>act('overview')}/></div>
 <UserPages/><h3>任务轨迹</h3><div className="timeline">{space.trace.map((t,i)=><div key={t.time+':'+i}><time>{when(t.time)}</time><b>{t.op}</b><span>{t.status}</span></div>)}</div></>
}
function Approval(){
 const {space,act}=useApp(),a=space.approval;
 if(!a)return <Empty title="已无待确认操作" detail="审批已失效或控制权已变化。"/>;
 return <><p>{space.name} 请求执行以下操作。确认仅适用于此页面、此内容及这一次动作，页面有变更会再次询问。</p>
 <div className="pane padded"><strong>{a.label} · {a.op}</strong><p>{a.origin}</p>{a.submission?<><p>POST · {a.submission.endpoint}</p>{a.submission.preview.map(([key,value],n)=><p key={n}><b>{key}</b>：{value||'（空）'}</p>)}{a.submission.count>6&&<p>另有 {a.submission.count-6} 个字段，请回到网页核对。</p>}</>:<p>这次确认只允许当前页面操作。其他网络写入仍需你接管。</p>}<small>内容摘要 {a.hash} · {when(a.until)} 前有效</small></div>
 <div className="actions"><button onClick={()=>act('approveAction',{spaceId:space.id,epoch:space.epoch,approve:false})}>拒绝</button><button onClick={()=>act('take',{spaceId:space.id,epoch:space.epoch})}>由我处理</button>
 <button className="primary" onClick={()=>act('approveAction',{spaceId:space.id,epoch:space.epoch,approve:true})}>仅允许一次</button></div></>
}
function Downloads(){
 const {state,act}=useApp();
 const run=(file:FileEntry,action:string)=>act('artifact',{id:file.id,spaceId:file.space,action});
 return <>{state.downloads.length?<><p>文件先保存在本机的独立任务目录。另存时核对摘要且不会覆盖同名文件。</p><div className="pane">
 {state.downloads.map(file=><article className="downloadRow" key={file.id}>
 <div className="inline"><FileText size={19}/><strong className="grow">{file.name}</strong><small>{byteSize(file.size)}</small></div>
 <small className="block">{file.status==='completed'?'已完成':file.status==='progress'?'正在处理':file.status} · {when(file.started)} · {hostName(file.url)}</small>
 {file.sha256&&<code className="hash" title={file.sha256}>SHA-256 {file.sha256}</code>}
 <div className="actions start">{file.status==='completed'&&<><button onClick={()=>run(file,'save')}>另存为</button><button onClick={()=>run(file,'reveal')}>打开所在目录</button></>}
 {file.status==='progress'?<button onClick={()=>run(file,'cancel')}>取消</button>:<button className="dangerText" onClick={()=>run(file,'delete')}>删除暂存文件</button>}</div></article>)}
 </div></>:<Empty title="尚无下载内容" detail="当前窗口的下载、截图、PDF 和录制文件会显示在这里。" icon={Download}/>}</>
}
function Files(){
 const {state,space,page,act}=useApp();
 return <><p>仅向「{space.name}」当前页 {hostName(page?.url||'')} 授权。有效 2 分钟、限一次；页面来源改变或接管都会使授权失效。不向 Agent 提供文件路径。</p>
 <button className="primary" onClick={()=>act('fileApprove')}><Upload size={15}/>选择文件</button>
 {state.pendingFiles.map(g=><div className="pane padded" key={g.token}><strong>{g.name} · {byteSize(g.size)}</strong><code className="token">{g.token}</code></div>)}</>
}
function Inspect(){
 const {state,space,page,act}=useApp();const enabled=space.status==='running'&&!!page?.hasUrl;
 const [full,setFull]=useState(false);const run=(action:string)=>act('runBuiltin',{spaceId:space.id,epoch:space.epoch,action,full});
 return <><p>仅检查已获准的当前页。隐藏区域、第三方来源和受保护内容不会自动放行。</p>
 <LinkRow title="全文范围" hint="默认读取当前视口。"><Toggle label="全文范围" on={full} change={setFull}/></LinkRow>
 <div className="actions start">{[['snapshot','语义快照'],['tables','表格'],['links','链接'],['title','标题']].map(([key,label])=><button key={key} disabled={!enabled} onClick={()=>run(key)}>{label}</button>)}
 {space.capabilities.includes('capture')&&<><button disabled={!enabled} onClick={()=>run('screenshot')}>截图</button><button disabled={!enabled} onClick={()=>run('pdf')}>保存 PDF</button><button disabled={!enabled} onClick={()=>run(page?.recording?'stopRecording':'startRecording')}><Video size={15}/>{page?.recording?'结束录制':'录制当前页'}</button></>}
 {state.demo&&<button disabled={!enabled} onClick={()=>run('nextPage')}>演练：下一页</button>}</div>
 {page?.recording&&<p className="warning">正在录制此任务页，最长 60 秒。不会录制桌面或音频。接管即停止。</p>}
 {state.latestResult?<><h3>{state.latestResult.type} · {when(state.latestResult.at)}</h3><pre className="result">{state.latestResult.value}</pre></>:<Empty title={enabled?'选择要检查的内容':'当前任务未运行'} detail={enabled?'输出仅来自已渲染页面，若表格有分页，请按实际行键核对。':'需由本人完成当前步骤，明确交还后才可继续。'} icon={Eye}/>}
 <div className="actions"><button onClick={()=>act('downloads')}>查看文件</button><button onClick={()=>act('task')}>任务详情</button></div></>
}
function Permissions(){
 const {page,state,act}=useApp();const [confirm,setConfirm]=useState(false);
 const origin=page?.url&&page.url.startsWith('http')?new URL(page.url).origin:'';
 return <><p>通知、摄像头与麦克风、位置、全屏等权限默认拒绝。只有你正在操作的页面才能请求授权。</p>
 {origin&&<div className="pane padded"><strong>{origin}</strong><p>仅清理当前来源的网页数据库、本地存储及服务工作线程缓存；不读取密码，不操作其他浏览器。</p>
 <button className="dangerText" onClick={()=>confirm?act('clearSite',{origin,confirm:origin}):setConfirm(true)}>{confirm?'确认清理这个来源':'清理站点存储'}</button></div>}
 {state.permissions.length?<div className="pane">{state.permissions.map(x=><LinkRow key={x.origin+x.permission} title={x.origin} hint={x.permission}><button onClick={()=>act('revokePermission',x)}>撤销</button></LinkRow>)}</div>:<Empty icon={Shield} title="没有长期授权" detail="需要权限时，会在页面中由你确认。"/>}</>
}
function Audit(){
 const {state}=useApp();const [q,set]=useState('');
 const rows=state.audit.filter(x=>(x.op+' '+x.status+' '+x.scope).toLowerCase().includes(q.toLowerCase()));
 return <><p>只记录时间、匿名空间标识、动作、状态与摘要前缀。默认不记录表单、页面正文和凭据。</p><input value={q} placeholder="按动作、状态或空间筛选" onChange={e=>set(e.target.value)}/>
 <div className="timeline">{rows.map((x,i)=><div key={i}><time>{when(x.ts)}</time><b title={x.scope}>{x.op}</b><span>{x.status}</span><code>{x.ref}</code></div>)}</div>{!rows.length&&<Empty title="没有匹配记录" detail="新任务的操作状态会显示在这里。"/>}</>
}
function Workflows(){
 const {state,act,notice}=useApp();const [flow,setFlow]=useState<Partial<Flow>>({name:'',url:state.base||'',identity:''});
 const [steps,setSteps]=useState('[\n  {"op":"snapshot"},\n  {"op":"tables"}\n]');const [params,setParams]=useState('{}');const [runItem,selectRun]=useState<Flow>();
 const save=()=>{try{const values={...flow,steps:JSON.parse(steps)};act('flowSave',{id:flow.id,revision:flow.revision,values}).then(ok=>{if(ok){setFlow({name:'',url:state.base||'',identity:''});selectRun(undefined)}})}catch{notice('请检查工作流步骤的 JSON 格式。')}};
 const run=()=>{try{act('flowRun',{id:runItem?.id,revision:runItem?.revision,params:JSON.parse(params)})}catch{notice('请检查参数的 JSON 格式。')}};
 return <><p>限定单一来源，目标按语义重新识别。出现验证、页面变化、歧义或待批准动作会停下，不保存密码或临时元素引用。</p>
 <div className="pane"><LinkRow title="本机复用建议" hint="仅统计此资料中已保存工作流的成功与停止次数；连续两次成功才推荐。关闭即清除，不记录参数或网页内容。"><Toggle label="本机复用建议" on={state.flowLearning} change={enabled=>act('flowLearning',{enabled,confirm:true})}/></LinkRow></div>
 {state.workflows.length>0&&<div className="pane">{state.workflows.map(item=><LinkRow key={item.id} title={item.name+(item.usage?.recommended?' · 建议复用':'')} hint={hostName(item.url)+' · '+item.steps.length+' 步'+(item.usage?' · 成功 '+item.usage.ok+' / 停止 '+item.usage.stopped:'')}>
 <button className="soft" onClick={()=>{setFlow(item);setSteps(JSON.stringify(item.steps,null,2))}}>编辑</button><button className="soft" onClick={()=>{selectRun(item);setParams('{}')}}>预览运行</button><Icon icon={Trash2} label="移除工作流" onClick={()=>act('flowDelete',{id:item.id,revision:item.revision})}/></LinkRow>)}</div>}
 {runItem&&<div className="warning"><strong>将按此顺序执行</strong><p>{runItem.url} · {runItem.identity||'未指定组织标识'}</p><pre>{JSON.stringify(runItem.steps,null,2)}</pre>
 <label>参数<input value={params} onChange={e=>setParams(e.target.value)}/></label><div className="actions"><button onClick={()=>selectRun(undefined)}>取消</button><button className="primary" onClick={run}>确认运行</button></div></div>}
 <h3>{flow.id?'编辑工作流':'创建工作流'}</h3><div className="inline"><input aria-label="工作流名称" placeholder="名称" value={flow.name} onChange={e=>setFlow({...flow,name:e.target.value})}/><input aria-label="工作流地址" placeholder="https://…" value={flow.url} onChange={e=>setFlow({...flow,url:e.target.value})}/></div>
 <label>预期组织标识（可选）<input placeholder="站点公开的 open-ego-identity" value={flow.identity} onChange={e=>setFlow({...flow,identity:e.target.value})}/></label>
 <label>步骤 · JSON<textarea rows={6} value={steps} spellCheck={false} onChange={e=>setSteps(e.target.value)}/></label>
 <small>支持 snapshot、title、tables、links、text、wait、click、fill。分页核验用 pageTables，需填写下一页按钮、maxPages 和 expectedRows。点击和填值需要 target.role 与 target.name；填值使用 param 指定变量名。</small>
 <div className="actions"><button onClick={()=>setFlow({name:'',url:state.base||'',identity:''})}>新建</button><button className="primary" onClick={save}><Save size={15}/>保存到本机</button></div></>
}
function Keys(){
 const {state,setPref}=useApp();
 const items=[['所有空间','Ctrl+Shift+S'],['选择地址栏','Ctrl+L'],['新建 / 关闭标签','Ctrl+T / Ctrl+W'],['切换标签','Ctrl+Tab / Ctrl+Shift+Tab'],['新建 / 访客窗口','Ctrl+N / Ctrl+Shift+N'],['后退 / 前进','Alt+← / Alt+→'],['刷新','Ctrl+R'],['书签 / 下载 / 历史','Ctrl+D / Ctrl+J / Ctrl+H'],['设置','Ctrl+,'],['缩放 / 还原','Ctrl + 或 − / Ctrl+0'],['全屏 / 开发工具','F11 / F12'],['关闭面板','Esc']];
 return <div className="pane"><LinkRow title="复制页面链接" hint="可按住 Ctrl 或 Shift 多选。改键后 Ctrl+Shift+C 将打开页面检查。"><select aria-label="复制链接快捷键" value={state.preferences.copyShortcut} onChange={e=>setPref({copyShortcut:e.target.value})}>{['Ctrl+Shift+C','Ctrl+Alt+C','Ctrl+Shift+Y','Ctrl+Alt+L',''].map(k=><option key={k} value={k}>{k||'不设置'}</option>)}</select></LinkRow>{items.map(([k,v])=><LinkRow key={k} title={k}><kbd>{v}</kbd></LinkRow>)}</div>
}
type ChatPreview={ticket:string;model:string;messages:{role:string;content:string}[]};
const offlineReader='open-ego/extract-v1';
function Reply({text,animate,index}:{text:string;animate:boolean;index:number}){
 const {state,act,space}=useApp();
 // Render whole graphemes, not UTF-16 code units. Reopening old history,
 // receiving streamed output or reduced motion must not replay the effect.
 const play=useRef(animate&&text.length>35&&state.preferences.motion&&!matchMedia('(prefers-reduced-motion: reduce)').matches);
 const [shown,setShown]=useState(play.current?'':text);
 useEffect(()=>{
  if(!play.current||!state.preferences.motion){setShown(text);return}
  const parts=Array.from(new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(text),p=>p.index);
  const duration=Math.min(1900,Math.max(420,parts.length*7)),start=performance.now();let handle=0;
  const next=(now:number)=>{
   const n=Math.floor(Math.max(0,now-start)/duration*parts.length);
   if(n>=parts.length){setShown(text);play.current=false;return}
   setShown(text.slice(0,parts[n]));handle=requestAnimationFrame(next);
  };
  handle=requestAnimationFrame(next);return()=>cancelAnimationFrame(handle)
 },[text,state.preferences.motion]);
 return <div className="bubble assistant" aria-busy={shown!==text}>{shown}{shown===text&&<div className="replyActions">
  <button className="textBtn" onClick={()=>act('chatCopy',{spaceId:space.id,index,expected:text})}><Copy size={13}/>复制回复</button>
 </div>}</div>
}
export function SideChat(){
 const {state,act,space}=useApp();const chat=state.chat,connectedAllowed=!state.demo||state.fixtureModel;
 const [text,setText]=useState(''),[preview,setPreview]=useState<ChatPreview>(),[model,setModel]=useState(chat.model||(state.fixtureModel?'':offlineReader));
 const [context,setContext]=useState(false),[backup,setBackup]=useState(false),[password,setPassword]=useState('');
 const [loaded,setLoaded]=useState(false),last=useRef<HTMLDivElement>(null);
 const input=useRef<HTMLTextAreaElement>(null),seen=useRef(chat.messages.length),streaming=useRef(false);
 const invoke=(op:string,a:Record<string,unknown>={})=>act(op,{...a,spaceId:space.id});
 useEffect(()=>{input.current?.focus({preventScroll:true})},[space.id]);
 useEffect(()=>{
  if(!state.selectionDraft)return;
  let active=true;
  invoke('chatPull',{id:state.selectionDraft}).then(part=>{if(!active||!part)return;
   setPreview(undefined);setText(old=>(old?old+'\n'+part:part).slice(0,4000));requestAnimationFrame(()=>input.current?.focus({preventScroll:true}))
  });
  return()=>{active=false};
 },[state.selectionDraft]);
 useEffect(()=>{seen.current=chat.messages.length;if(chat.reply)streaming.current=true;else if(!chat.busy)streaming.current=false},[chat.reply,chat.messages.length,chat.busy]);
 const discover=async()=>{const names=await invoke('models');if(names){setPreview(undefined);setModel(names.includes(model)?model:names[0]||offlineReader);setLoaded(true)}};
 const prepare=async(retry=false)=>{const p=await invoke('chatPreview',{text,model,context,retry});if(p)setPreview(p)};
 const submit=()=>{if(!preview)return;invoke('chatSend',{ticket:preview.ticket,confirm:true});setText('');setPreview(undefined);setContext(false)};
 const persist=async(save:boolean)=>{const ok=await invoke(save?'chatBackup':'chatRestore',{confirm:true,password});setPassword('');if(ok)setBackup(false)};
 useEffect(()=>{last.current?.scrollIntoView({block:'end'})},[chat.reply,chat.messages.length]);
 return <aside className="sidebar"><header><MessageSquare size={17}/><b>本机助手</b><span className="grow"/>
 <Icon icon={Lock} label="加密备份与恢复" disabled={!connectedAllowed||chat.busy} onClick={()=>{setPassword('');setBackup(v=>!v)}}/>
 <Icon icon={Trash2} label="清除本次会话" onClick={()=>{setPreview(undefined);setText('');setContext(false);setPassword('');invoke('chatClear')}}/>
 <Icon icon={X} label="收起侧栏" onClick={()=>invoke('sidebar')}/></header>
 <div className="modelBar"><select aria-label="本机模型" value={model} disabled={chat.busy||!!preview} onChange={e=>setModel(e.target.value)}><option value="" disabled>选择本机模型</option><option value={offlineReader}>离线摘录 · 仅引用原文</option>{chat.models.map(m=><option key={m}>{m}</option>)}</select><Icon icon={RefreshCw} label="检查本机模型" disabled={!connectedAllowed||chat.busy||!!preview} onClick={discover}/></div>
 {backup&&<div className="backupBox"><small>只备份本空间最近 32 条消息。恢复仅限空白会话，不自动发送。口令至少 12 个字符。</small>
 <input type="password" autoComplete="new-password" aria-label="会话备份口令" value={password} onChange={e=>setPassword(e.target.value)}/>
 <div className="actions"><button disabled={password.length<12||chat.busy} onClick={()=>persist(!!chat.messages.length)}>{chat.messages.length?'加密保存':'选择备份并恢复'}</button></div></div>}
 <div className="messages">
 {state.fixtureModel&&<small className="block">离线测试 · 内存模拟服务</small>}
 {!chat.messages.length&&<Empty title={model===offlineReader?'从原文找答案':model?'准备好了':'选择本机模型'} detail={model===offlineReader?'在问题后附上原文，或在网页上选中文字，右键添加到聊天。只摘录匹配的句子，不联网、不生成答案。':'当前空间独立，不自动发送历史消息、文件或页面。'} icon={ShieldCheck}/>}
 {connectedAllowed&&!chat.models.length&&<button className="soft centerButton" onClick={discover}>{loaded?'未发现 Ollama · 重试':'检查本机服务'}</button>}
 {chat.messages.map((m,i)=>m.role==='assistant'?<Reply key={i+'-'+m.content.slice(-16)} text={m.content} animate={i>=seen.current&&!streaming.current&&i===chat.messages.length-1} index={i}/>:<div key={i} className="bubble user">{m.content}</div>)}{chat.reply&&<div className="bubble assistant" aria-live="polite">{chat.reply}</div>}
 {chat.error&&<div className="warning">{chat.error}<button disabled={!model||!!preview} onClick={()=>prepare(true)}>预览重试</button></div>}<div ref={last}/></div>
 <div className="composer">{preview?<><small>{preview.model===offlineReader?'留在本机，离线摘录':'将通过本机服务发送给 '+preview.model} · {preview.messages.length} 条</small>
 {preview.model!==offlineReader&&<small className="block">发送前请确认所选模型在本机运行，服务已关闭云端转发。</small>}
  <div className="chatPreview">{preview.messages.map((m,i)=><p key={i}><b>{m.role==='assistant'?'助手':'我'}：</b>{m.content}</p>)}</div>
 <div className="actions"><button onClick={()=>setPreview(undefined)}>返回编辑</button><button className="primary" onClick={submit}>{preview.model===offlineReader?'开始摘录':'确认发送'}</button></div></>:<>
 <textarea ref={input} rows={3} maxLength={4000} value={text} onChange={e=>setText(e.target.value)} placeholder={model===offlineReader?'问题？粘贴或添加原文…':'输入问题。发送前可以检查内容。'} aria-label="助手问题"
   onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing&&model&&text.trim()&&!chat.busy){e.preventDefault();void prepare()}}}/>
 {chat.messages.length>0&&<div className="inline"><small className="grow">附带最近 15 条历史</small><Toggle label="附带最近历史" on={context} change={setContext}/></div>}
 <div className="inline"><button className="textBtn" disabled={space.personal||space.status!=='running'} onClick={async()=>{const part=await invoke('selection');if(part)setText(x=>(x+'\n'+part).slice(0,4000))}}>加入授权选区</button><div className="grow"/>
 {chat.busy?<Icon icon={Square} label="停止回复" onClick={()=>invoke('chatStop')}/>:<Icon icon={Send} label="预览发送" disabled={!model||!text.trim()} onClick={()=>prepare()}/>}</div></>}
 </div></aside>
}
