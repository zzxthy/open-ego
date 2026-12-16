import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Context,AppState,Args,Action,errors,Icon,Mark,useApp,terminal,Avatar,Badge,status,hostName,Space,Tab,reasons} from './model';
import {ChevronDown,ChevronLeft,ChevronRight,Plus,X,Square,Minus,Copy,Pin,PinOff,Search,ArrowRight,ArrowLeft,RotateCw,Globe2,ShieldCheck,SlidersHorizontal,Star,Download,EllipsisVertical,MessageSquare,PanelLeft,PanelTop,Layers2,BookOpen,History,Settings,MonitorPlay,Sun,Moon,ArrowUpRight,Play,Shield,FileText,UserRound,Clock4,Activity,FolderOpen,PanelRightClose,ChevronUp,AppWindow,Maximize,RefreshCw,CheckCircle2,TriangleAlert,Hand,Check,ArrowUpFromLine,FolderPlus,ClipboardList,ExternalLink,Keyboard,ZoomIn,ZoomOut,Terminal,Bookmark,Send,StopCircle,Command,FolderInput,Link2} from 'lucide-react';
import {Panels,Welcome,SideChat} from './panels';
import {recorder} from './recorder';
import './style.css';
declare global{interface Window{
 openEgo:{invoke:Action;subscribe:(listener:(s:AppState)=>void)=>()=>void;shortcut:(listener:(s:string)=>void)=>()=>void};
 oeRecorder:typeof recorder
}}
window.oeRecorder=recorder;
const api=window.openEgo;
function App(){
 const [state,setState]=useState<AppState>(),[error,setError]=useState('');
 const timeout=useRef<number|undefined>(undefined);
 const notice=(msg:string)=>{setError(msg);window.clearTimeout(timeout.current);timeout.current=window.setTimeout(()=>setError(''),4800)};
 const act:Action=async(op,args={})=>{try{return await api.invoke(op,args)}catch(err){const code=String((err as Error).message||err).split(': ').pop()||'';notice(errors[code]||'未完成：'+code);return undefined}};
 useEffect(()=>{const off=api.subscribe(setState);api.invoke('initial').then(setState);return off},[]);
 const space=state?.spaces.find(s=>s.id===state.current);
 useEffect(()=>{if(state){document.documentElement.dataset.theme=state.theme;document.documentElement.classList.toggle('reduce',!state.preferences.motion);document.documentElement.classList.toggle('contrast',state.preferences.highContrast)}},[state]);
 if(!state||!space)return <div className="boot"><Mark/>Open Ego</div>;
 const page=space.pages.find(p=>p.id===space.active),profile=state.profiles.find(p=>p.id===space.profile);
 const setPref=(values:Args)=>{act('settingsUpdate',{values})};
 if(state.manager)return <Context.Provider value={{state,space,page,profile,act,setPref,notice}}><div className="app managerWindow"><Panels/>{(error||state.toast)&&<div className="toast" role="status">{error||state.toast}</div>}</div></Context.Provider>;
 const colors=space.personal&&!state.preferences.highContrast?state.themes.find(t=>t.enabled)?.colors:undefined;
 const tone=(hex?:string)=>{
  if(!hex||!/^#[0-9a-f]{6}$/i.test(hex))return undefined;
  const luminance=[1,3,5].map(k=>parseInt(hex.slice(k,k+2),16)/255).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
  if((state.theme==='dark'&&luminance>.4)||(state.theme==='light'&&luminance<.73))return undefined;
  return hex;
 };
 const palette={'--title':tone(colors?.frame),'--customToolbar':tone(colors?.toolbar),'--home':tone(colors?.ntp_background)} as React.CSSProperties;
 const classes=['app',state.preferences.vertical?'vertical':'',space.status==='running'?'agent':'',state.preferences.bookmarksBar?'withBookmarks':'',state.sidebar?'withSidebar':''].join(' ');
 return <Context.Provider value={{state,space,page,profile,act,setPref,notice}}>
  <div className={classes} style={palette}>
  {state.panel==='overview'?<Overview/>:<><Chrome/><main className="page">
  {!page?.hasUrl&&!terminal(space)?<Home/>:page?.error?<div className="issue"><TriangleAlert/><h2>暂时无法显示这个页面</h2><p>{page.error} · {hostName(page.url)}</p><button className="primary" onClick={()=>act('reload')}>重新加载</button></div>:!page?<div className="issue"><CheckCircle2/><h2>{status[space.status]}</h2><p>临时标签已安全关闭。</p><button onClick={()=>act('overview')}>所有空间</button></div>:<div className="pageBackdrop"><Globe2/><span>{hostName(page.url)}</span></div>}
  </main>{state.sidebar&&<SideChat key={space.id}/>}</>}
  {state.drawer&&<Panels key={state.drawer}/>}
  {state.welcome&&<Welcome/>}
  {(error||state.toast)&&<div key={error||state.toast} className="toast" role="status">{error||state.toast}</div>}
  </div>
 </Context.Provider>
}
function WindowButtons(){
 const {state,act}=useApp();return <div className="winBtns"><Icon icon={Minus} label="最小化" onClick={()=>act('windowMin')} size={15}/>
 <Icon icon={state.maximized?Copy:Square} label={state.maximized?'向下还原':'最大化'} onClick={()=>act('windowMax')} size={12}/>
 <Icon icon={X} label="关闭窗口" onClick={()=>act('windowClose')} size={17} className="winClose"/></div>
}
function SpaceButton(){
 const {state,act}=useApp();const waiting=state.spaces.filter(x=>['waiting','review'].includes(x.status)).length+state.requests.length;
 const running=state.spaces.filter(x=>x.status==='running').length;
 const hover=useRef<number|undefined>(undefined);
 const cancel=()=>window.clearTimeout(hover.current);
 useEffect(()=>()=>cancel(),[]);
 return <button id="spaces" aria-haspopup="menu" onPointerEnter={e=>{
  if(state.panel||state.drawer||state.isGuest||e.pointerType==='touch')return;
  cancel();act('peekHold');const bounds=e.currentTarget.getBoundingClientRect();
  hover.current=window.setTimeout(()=>act('peekOpen',{anchor:bounds.right}),230);
 }} onPointerLeave={()=>{cancel();act('peekLeave')}} onPointerDown={()=>cancel()}
 onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();act('peekOpen',{anchor:e.currentTarget.getBoundingClientRect().right,keyboard:true})}}}
 className={'spaceBtn '+(waiting?'attention':running?'live':'')} aria-label="所有空间" title="所有空间 · Ctrl+Shift+S" onClick={()=>act('toggleOverview')}><span>{waiting||running||state.spaces.length}</span>{waiting>0&&<i/>}</button>
}
const tabColors=['#4378d1','#25865e','#9663cd','#bd563c','#ae468a','#9b760d'];
const toneNames=['蓝色','绿色','紫色','橙色','粉色','金色'];
function Tabs(){
 const {space,act,state,notice}=useApp();const [tabMenu,setTabMenu]=useState<{page:Tab;x:number;y:number}|null>(null);
 const [groupColor,setGroupColor]=useState(0),[group,setGroup]=useState(''),[collapsed,setCollapsed]=useState<string[]>([]);
 const [selection,selectRows]=useState<string[]>([]),[drag,setDrag]=useState('');
 const selected=selection.filter(id=>space.pages.some(p=>p.id===id));
 const moveToken=useRef<string>('');
 const moves=state.spaces.filter(s=>s.id!==space.id&&s.personal&&space.personal&&!s.guest&&space.profile===s.profile);
 const choose=(e:React.MouseEvent,p:Tab)=>{
  if(e.ctrlKey||e.metaKey){selectRows(selected.includes(p.id)?selected.filter(id=>id!==p.id):[...(selected.length?selected:[space.active]).filter(id=>id!==p.id),p.id]);return}
  if(e.shiftKey){
   const anchor=space.pages.findIndex(t=>t.id===space.active),target=space.pages.indexOf(p);
   selectRows(space.pages.slice(Math.min(anchor,target),Math.max(anchor,target)+1).map(t=>t.id));return
  }
  selectRows([]);act('switchTab',{page:p.id});
 };
 const copy=(id:string)=>act('copyLinks',{pages:selected.includes(id)?selected:[id]});
 useEffect(()=>api.shortcut(key=>{if(key==='copyLinks'&&space.active&&!state.drawer)copy(space.active)}));
 const drop=(e:React.DragEvent,index:number,pin:boolean)=>{
  e.preventDefault();e.stopPropagation();setDrag('');
  const page=e.dataTransfer.getData('application/x-oe-tab');
  if(page){
   if(space.pages.some(p=>p.id===page))act('moveTab',{page,index,pin});
   else{
    const token=e.dataTransfer.getData('application/x-oe-transfer');
    if(token&&space.personal&&!space.guest)act('dropWindowTab',{sourcePage:page,token,index,pin,spaceId:space.id});
   }
   return
  }
  const text=e.dataTransfer.getData('text/uri-list').split(/\r?\n/).find(a=>a&&!a.startsWith('#'))||e.dataTransfer.getData('text/plain').trim();
  if(text&&space.personal)act('dropText',{text});
 };
 const close=()=>{setTabMenu(null);act('overlay',{open:false})};
 const select=(op:string,args:Args={})=>{if(!tabMenu)return;act(op,{page:tabMenu.page.id,...args});close()};
 const vertical=state.preferences.vertical;
 return <>
 <div className="tabs" role="tablist" aria-multiselectable="true" onDragOver={e=>e.preventDefault()} onDrop={e=>drop(e,space.pages.length,false)} aria-orientation={vertical?'vertical':'horizontal'}>
 {drag&&!space.pages.some(x=>x.pinned)&&<button className="pinTarget" onDragOver={e=>e.preventDefault()} onDrop={e=>drop(e,0,true)}><Pin size={13}/>拖到这里固定</button>}
 {space.pages.map((p,index)=>{
  const first=p.group&&space.pages[index-1]?.group!==p.group;
  const groupStyle={'--group-color':tabColors[p.groupColor]||tabColors[0]} as React.CSSProperties;
  return <React.Fragment key={p.id}>
   {first&&<button className="groupMarker" style={groupStyle} aria-expanded={!collapsed.includes(p.group)} onClick={()=>setCollapsed(g=>g.includes(p.group)?g.filter(x=>x!==p.group):[...g,p.group])}>{p.group}</button>}
   {(!p.group||!collapsed.includes(p.group)||p.id===space.active)&&<div tabIndex={0} role="tab" aria-label={p.title||'新标签页'} aria-selected={selected.length?selected.includes(p.id):p.id===space.active} title={p.title+(p.suspended?' · 已卸载，点击重新打开':'')} data-tab={p.id} style={groupStyle}
    className={'tab '+(p.suspended?'asleep ':'')+(selected.includes(p.id)?'multi ':'')+(p.id===space.active?'active ':'')+(p.pinned?'pinned ':'')+(p.group?'grouped':'')}
    draggable onDragStart={e=>{
      setDrag(p.id);e.dataTransfer.setData('application/x-oe-tab',p.id);e.dataTransfer.effectAllowed='move';
      if(space.personal&&!space.guest&&p.openedBy==='user'&&!p.suspended){
       const token=moveToken.current=crypto.randomUUID();e.dataTransfer.setData('application/x-oe-transfer',token);
       act('beginWindowTab',{token,page:p.id,spaceId:space.id,document:p.document});
      }
     }}
    onDragEnd={e=>{
     setDrag('');const token=moveToken.current;moveToken.current='';if(!token)return;
     const outside=e.dataTransfer.dropEffect==='none'&&!!(e.screenX||e.screenY)&&
      (e.clientX < -24||e.clientY < -24||e.clientX>innerWidth+24||e.clientY>innerHeight+24);
     act('endWindowTab',{page:p.id,token,outside});
    }}
    onDragOver={e=>e.preventDefault()} onDrop={e=>drop(e,index,p.pinned)}
    onContextMenu={e=>{e.preventDefault();if(!selected.includes(p.id))selectRows([]);setTabMenu({page:p,x:Math.min(e.clientX,innerWidth-248),y:Math.min(e.clientY,innerHeight-370)});setGroup(p.group);setGroupColor(p.groupColor||0);act('overlay',{open:true})}}
    onAuxClick={e=>{if(e.button===1)act('closeTab',{page:p.id})}} onKeyDown={e=>{
     if(e.target!==e.currentTarget||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
     if(e.key==='Enter'||e.key===' '){e.preventDefault();act('switchTab',{page:p.id});return}
     if(!['Home','End','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return;
     const tabs=Array.from(e.currentTarget.parentElement!.querySelectorAll<HTMLElement>('[role=tab]'));
     let ix=tabs.indexOf(e.currentTarget),step=1;
     if(vertical&&p.pinned&&(e.key==='ArrowUp'||e.key==='ArrowDown')){
      const pins=tabs.filter(t=>t.classList.contains('pinned'));step=pins.filter(t=>t.offsetTop===pins[0]?.offsetTop).length||1;
     }
     const pos=e.key==='Home'?0:e.key==='End'?tabs.length-1:(ix+(e.key==='ArrowDown'||e.key==='ArrowRight'?step:-step)+tabs.length)%tabs.length;
     e.preventDefault();tabs[pos]?.focus();tabs[pos]?.scrollIntoView({block:'nearest',inline:'nearest'});
    }}
    onClick={e=>choose(e,p)}>
    {p.loading?<RefreshCw className="spin" size={14}/>:p.hasUrl?<Globe2 size={15}/>:<Mark small/>}
    <span>{p.title||'新标签页'}</span>{p.pinned&&<Pin className="pinSign" size={12}/>}<Icon className={p.pinned?'pinX':''} icon={X} label={'关闭 '+p.title} size={13} onClick={e=>{e.stopPropagation();act('closeTab',{page:p.id})}}/>
   </div>}
  </React.Fragment>
 })}
 <Icon icon={Plus} label="新建标签页" size={18} onClick={()=>act('newTab')} className="newTab"/>{vertical&&<span className="smallText">Ctrl+T</span>}</div>
 {tabMenu&&<div className="menuLayer" onMouseDown={e=>{if(e.currentTarget===e.target)close()}}><div className="popup tabPopup" style={{left:Math.max(8,tabMenu.x),top:Math.max(8,tabMenu.y)}}>
  <button onClick={()=>select('pinTab')}><Pin size={16}/>{tabMenu.page.pinned?'取消固定':'固定标签页'}</button>
  <button className="copyLinks" onClick={()=>{copy(tabMenu.page.id);close()}} disabled={!tabMenu.page.hasUrl&&selected.length<2}><Copy size={16}/>{selected.length>1?'复制 '+selected.length+' 个链接':'复制链接'}</button>
  {moves.length>0&&!tabMenu.page.suspended&&tabMenu.page.openedBy==='user'&&<label className="moveSpaces">移动到空间<select aria-label="移动到空间" value="" onChange={e=>{if(e.target.value)select('moveToSpace',{target:e.target.value})}}><option value="">选择空间</option>{moves.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
  <button onClick={()=>select('detachTab')} disabled={tabMenu.page.suspended||!space.personal||tabMenu.page.openedBy!=='user'||space.guest}><AppWindow size={16}/>移动到新窗口</button>
  <div className="inline"><input value={group} placeholder="标签组名称" onChange={e=>setGroup(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')select('groupTab',{group,color:groupColor})}}/><Icon icon={Check} label="确定分组" onClick={()=>select('groupTab',{group,color:groupColor})}/></div>
  <div className="groupColors" aria-label="标签组颜色">{tabColors.map((color,i)=><button key={color} className="pickColor" aria-label={toneNames[i]} aria-pressed={groupColor===i} title={toneNames[i]} style={{backgroundColor:color}} onClick={()=>setGroupColor(i)}>{i===groupColor&&<Check size={14}/>}</button>)}</div>
  {tabMenu.page.group&&<button onClick={()=>select('groupTab',{group:''})}>移出标签组</button>}
  <button disabled={tabMenu.page.suspended&&tabMenu.page.pinned} onClick={()=>select('closeTab')}><X size={16}/>{tabMenu.page.pinned&&space.personal?'卸载固定标签页':'关闭标签页'}</button>
 </div></div>}
 </>
}
function Chrome(){
 const {state,space,profile,act,page,setPref}=useApp();
 const [address,setAddress]=useState(page?.url||''),[focused,setFocused]=useState(false);
 const input=useRef<HTMLInputElement>(null);
 const [menu,setMenu]=useState(false);
 const toggleMenu=(next:boolean)=>{setMenu(next);act('overlay',{open:next})};
 useEffect(()=>{if(!focused)setAddress(page?.url||'')},[page?.url,page?.id,focused]);
 useEffect(()=>api.shortcut(key=>{if(key==='address'){input.current?.focus();input.current?.select()}}),[]);
 const prefs=state.preferences;const bookmark=state.bookmarks.some(x=>x.url===page?.url?.split(/[?#]/)[0]);
 const submit=(e:React.FormEvent)=>{e.preventDefault();if(address.trim()){act('navigate',{text:address});input.current?.blur()}};
 const hits=Array.from(new Map([...state.bookmarks,...state.history].map(x=>[x.url,x])).values()).filter(x=>(x.title+x.url).toLowerCase().includes(address.toLowerCase())).slice(0,6);
 const drop=focused&&prefs.suggestions&&address!==page?.url&&hits.length>0;
 useEffect(()=>{if(drop){act('overlay',{open:true});return()=>{act('overlay',{open:false})}}},[drop]);
 return <>
 <header className="top">
 <div className="titleLine"><Icon icon={prefs.vertical?PanelTop:ChevronDown} label="切换标签栏方向" onClick={()=>setPref({vertical:!prefs.vertical})} className="layoutButton"/>
 <Tabs key={space.id}/>{prefs.vertical&&<span className="appTitle">{space.name} · Open Ego</span>}<div className="draggable"/>
 {state.requests.length>0&&<button className="request" onClick={()=>act('requests')}>{state.requests.length} 项请求</button>}
 {state.demo&&<span className="testTag">本机演练</span>}<SpaceButton/><WindowButtons/></div>
 <div className="toolbar">
 <Icon icon={ArrowLeft} label="后退" disabled={!page?.canBack} onClick={()=>act('back')}/>
 <Icon icon={ArrowRight} label="前进" disabled={!page?.canForward} onClick={()=>act('forward')}/>
 <Icon icon={page?.loading?X:RotateCw} label={page?.loading?'停止加载':'刷新'} disabled={!page?.hasUrl} onClick={()=>act(page?.loading?'stopLoading':'reload')}/>
 <form className="omni" onSubmit={submit}>
 <Icon icon={page?.hasUrl?SlidersHorizontal:Search} size={15} label="站点与任务" onClick={()=>act(space.personal?'permissions':'task')}/>
 <input ref={input} id="address" aria-label="地址栏" autoCapitalize="off" autoComplete="off" placeholder={state.demo?'输入本机演练地址':'搜索或输入网址'} value={address} spellCheck={false}
  onFocus={e=>{setFocused(true);e.target.select()}} onBlur={()=>setFocused(false)} onKeyDown={e=>{if(e.key==='Escape')e.currentTarget.blur()}}
  onChange={e=>setAddress(e.target.value)}/>
 {!focused&&page?.hasUrl&&address===page.url&&<div className="dragTail" aria-hidden="true"/>}
 {page?.recording&&<span className="recordMark">● 录制中</span>}
 {page?.hasUrl&&address===page.url&&<Icon icon={Copy} label="复制地址" onClick={()=>act('copy')} size={15}/>}
 <Icon icon={Star} label="收藏此页" className={bookmark?'bookmarked':''} disabled={!page?.hasUrl||space.guest} onClick={()=>act('bookmark')}/>
 {drop&&<div className="suggest">{hits.map(item=><button key={item.url} onMouseDown={ev=>{ev.preventDefault();act('navigate',{text:item.url});input.current?.blur()}}><Clock4 size={15}/><b>{item.title}</b><small>{item.url}</small></button>)}</div>}
 </form>
 {!space.personal&&<button className={'chipButton '+space.status} onClick={()=>act('task')}><Badge item={space}/></button>}
 <Icon icon={Download} label="下载内容" onClick={()=>act('downloads')} className="optional"/>
 <Icon icon={MessageSquare} label="本机助手" disabled={state.isGuest} active={state.sidebar} onClick={()=>act('sidebar')}>{!!state.chat.unread&&<i className="unreadCount" aria-label={state.chat.unread+' 条未读'}>{Math.min(state.chat.unread,99)}</i>}</Icon>
 <button className="profileButton" aria-label="切换资料" title={profile?.name||'访客资料'} onClick={()=>act('profiles')}><Avatar profile={profile} guest={space.guest}/></button>
 <Icon icon={EllipsisVertical} label="更多选项" onClick={()=>toggleMenu(!menu)}/>
 </div>
 {prefs.bookmarksBar&&<div className="bookbar"><Icon icon={FolderOpen} label="书签管理" size={15} onClick={()=>act('bookmarks')}/>{state.bookmarks.slice(0,12).map(r=><button key={r.url} onClick={()=>act('navigate',{text:r.url})}>{r.title}</button>)}</div>}
 </header>
 {menu&&<Menu close={()=>toggleMenu(false)}/>}
 </>
}
function Menu({close}:{close:()=>void}){
 const {act,state,space,page,setPref}=useApp();
 const items:[any,string,string,string?][]=[
  [Plus,'新建标签页','newTab','Ctrl+T'],[AppWindow,'新建窗口','newWindow','Ctrl+N'],[Shield,'新建访客窗口','guestWindow','Ctrl+Shift+N'],
  [Layers2,'所有空间','overview','Ctrl+Shift+S'],[ClipboardList,'任务详情','task'],[History,'历史记录','history','Ctrl+H'],[Download,'下载内容','downloads','Ctrl+J'],
  [Bookmark,'书签与导入','bookmarks'],[BookOpen,'阅读清单','reading'],[FolderInput,'保存到阅读清单','readLater'],[Play,'本机工作流','workflow'],[Settings,'设置','settings','Ctrl+,'],[Keyboard,'快捷键','shortcuts']
 ];
 return <div className="menuLayer" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}><div className="popup menu" role="menu" onKeyDown={e=>{if(e.key==='Escape')close()}}>
 {items.map(([Glyph,title,op,key],i)=><React.Fragment key={op}>
 {[3,5,10].includes(i)&&<hr/>}<button role="menuitem" onClick={()=>{close();act(op)}}><Glyph size={16}/>{title}<kbd>{key}</kbd></button></React.Fragment>)}
 <hr/><div className="zoom"><span>缩放</span><Icon icon={Minus} label="缩小" onClick={()=>act('zoomOut')}/><button onClick={()=>act('zoomReset')}>{Math.round((page?.zoom||1)*100)}%</button><Icon icon={Plus} label="放大" onClick={()=>act('zoomIn')}/><Icon icon={Maximize} label="全屏" onClick={()=>{close();act('fullscreen')}}/></div>
 <button onClick={()=>{setPref({theme:state.theme==='dark'?'light':'dark'});close()}}>{state.theme==='dark'?<Sun size={16}/>:<Moon size={16}/>}切换到{state.theme==='dark'?'浅':'深'}色</button>
 </div></div>
}
function Home(){
 const {state,act,space}=useApp();const [q,setQ]=useState('');
 const links=Array.from(new Map([...state.bookmarks,...state.history].map(x=>[hostName(x.url),x])).values()).slice(0,6);
 const open=(e:React.FormEvent)=>{e.preventDefault();if(q.trim())act('navigate',{text:q})};
 return <section className="home">
 <div className="homeTop">
 {space.guest?<span className="privacy"><Shield size={14}/>访客空间 · 关闭后不保留站点数据</span>:<button onClick={()=>act('bookmarks')}>书签</button>}
 <button onClick={()=>act('history')}>历史记录</button><Icon icon={Settings} label="自定义新标签页" onClick={()=>act('settings')}/>
 </div>
 <div className="homeMain">
 <h1><Mark/>Open Ego</h1>
 <form className="searchBox" onSubmit={open}><Search size={20}/><input id="home-search" aria-label="搜索或输入网址" value={q} onChange={e=>setQ(e.target.value)} placeholder={state.demo?'打开本机资料库，或选择下方演练':'搜索或输入网址'} autoComplete="off"/><Icon icon={ArrowRight} label="打开" onClick={()=>{if(q.trim())act('navigate',{text:q});else if(state.demo)act('navigate',{text:state.base})}}/></form>
 <div className="shortcuts">
 {state.demo?<><button onClick={()=>act('navigate',{text:state.base})}><span><BookOpen/></span>资料库</button><button id="demo-run" onClick={()=>act('demoTask',{mode:'library'})}><span><Play/></span>后台任务</button><button id="demo-handoff" onClick={()=>act('demoTask',{mode:'verify'})}><span><Hand/></span>接管演练</button><button onClick={()=>act('demoTask',{mode:'lab'})}><span><MonitorPlay/></span>交互实验室</button></>:
 links.map(item=><button key={item.url} onClick={()=>act('navigate',{text:item.url})} title={item.title}><span>{hostName(item.url)[0]?.toUpperCase()}</span>{item.title}</button>)}
 {!space.guest&&!state.demo&&<><button onClick={()=>act('taskCreate')}><span><Plus/></span>新建任务</button><button onClick={()=>act('overview')}><span><Layers2/></span>所有空间</button></>}
 </div>
 </div>
 {!state.demo&&!space.guest&&state.recovery>0&&<div className="recovery"><History size={17}/><span>上次的个人标签可以恢复</span><button onClick={()=>act('recovery',{restore:true})}>恢复</button><Icon icon={X} size={14} label="不恢复" onClick={()=>act('recovery',{restore:false})}/></div>}
 <div className="homeBottom"><button onClick={()=>act('overview')}><Layers2 size={16}/>{state.spaces.length} 个空间</button><span>{state.demo?'仅本机示例站点':'Open Ego · Windows'}</span></div>
 </section>
}
function Overview(){
 const {state,space,act}=useApp();
 const [remove,setRemove]=useState<Space>(),[rename,setRename]=useState<Space>(),[name,setName]=useState('');
 const [filter,setFilter]=useState('all'),[menu,setMenu]=useState(false),[clean,setClean]=useState<string[]>([]),[muted,setMuted]=useState(false);
 const spaces=[...state.spaces].filter(s=>filter==='all'||(filter==='tasks'?!s.personal:s.profile===filter));
 return <section className="overview" aria-label="空间概览">
 <header className="overviewTop"><Icon icon={ChevronLeft} label="回到当前空间" onClick={()=>act('escape')}/><div className="draggable"/>
 <button className="spaceCount" aria-expanded={menu} onClick={()=>setMenu(!menu)}>{spaces.length} 个空间<ChevronDown size={15}/></button>
 {state.cleanIds.length>0&&<button id="clean-done" title="保留当前、固定和用户标签" onMouseEnter={()=>setMuted(true)} onMouseLeave={()=>setMuted(false)} onClick={()=>setClean(state.cleanIds)}>清理已完成</button>}
  {menu&&<div className="popup filterMenu">{[['all','全部空间'],['tasks','仅任务空间'],...state.profiles.map(p=>[p.id,p.name])].map(([key,label])=><button key={key} onClick={()=>{setFilter(key);setMenu(false)}}>{filter===key?<Check size={15}/>:<span className="checkSpacer"/>}{label}</button>)}</div>}
 {state.requests.length>0&&<button className="request" onClick={()=>act('requests')}>{state.requests.length} 项授权请求</button>}
 <SpaceButton/><WindowButtons/></header>
 <div className="overviewScroll">
 <div className="cards">{spaces.map((item,index)=>{
  const tab=item.pages.find(p=>p.id===item.active),owner=state.profiles.find(p=>p.id===item.profile);
  const current=space.id===item.id,waiting=item.status==='waiting'||item.status==='review';
  return <article key={item.id} draggable onDragStart={e=>{e.dataTransfer.setData('application/x-oe-space',item.id);e.dataTransfer.effectAllowed='move'}}
   onDragOver={e=>{if(e.dataTransfer.types.includes('application/x-oe-space'))e.preventDefault()}}
   onDrop={e=>{e.preventDefault();const key=e.dataTransfer.getData('application/x-oe-space');if(key&&key!==item.id){const source=spaces.find(s=>s.id===key);if(source?.pinned===item.pinned)act('reorderSpace',{spaceId:key,target:item.id})}}}
   className={'card '+(current?'current ':'')+item.status+(muted&&state.cleanIds.includes(item.id)?' tidy':'')} style={{animationDelay:Math.min(index*30,180)+'ms'}} data-space={item.id}>
   <button className="thumb" onClick={()=>act('switchSpace',{spaceId:item.id})} aria-label={'打开 '+item.name}>
    <div className="miniChrome"><span className="miniTab"><i/>{tab?.title||item.name}</span><span>＋</span><span className="miniCount">{item.pages.length}</span></div>
    <div className="miniOmni"><span>←　→　↻</span><i>{tab?.url||'搜索或输入网址'}</i><span>☆　⋮</span></div>
    <div className="miniBody">
    {item.preview?<img draggable={false} src={item.preview} alt={'受控预览：'+item.name}/>:waiting?<div className="shieldThumb"><span><Hand size={27}/></span><strong>{item.status==='review'?'有操作需要你确认':'需要你在原页面接管'}</strong><small>{hostName(tab?.url||'')}</small></div>:!tab?.hasUrl&&item.personal?<div className="miniHome"><strong><Mark small/>Open Ego</strong><i/><div><b/><b/><b/></div></div>:
    <div className="shieldThumb">{terminal(item)?<CheckCircle2 size={31}/>:item.personal?<Globe2 size={31}/>:<Shield size={31}/>}<strong>{tab?.title||item.name}</strong><small>{item.personal?'个人内容不生成截图':item.status==='running'?'仅显示授权页面预览':status[item.status]}</small></div>}
    {item.status==='running'&&<div className="miniGlow"/>}
    </div>
   </button>
   <div className="cardTools">
    <Icon icon={item.pinned?PinOff:Pin} size={14} label={item.pinned?'取消固定空间':'固定空间'} onClick={()=>act('pinSpace',{spaceId:item.id})}/>
    <Icon icon={FileText} size={14} label="重命名空间" onClick={()=>{setRename(item);setName(item.name)}}/>
    {state.spaces.length>1&&<Icon icon={ArrowUpRight} size={14} label="移动至新窗口" onClick={()=>act('detachSpace',{spaceId:item.id})}/>}
    {state.spaces.length>1&&!item.pinned&&<Icon icon={X} label="关闭空间" size={15} onClick={()=>setRemove(item)}/>}
   </div>
   <div className="caption">{!item.personal&&<Badge item={item}/>}<b title={item.name}>{item.name}</b>{item.pinned&&<Pin size={12}/>}<small>{item.guest?'访客':owner?.name}</small></div>
   {waiting&&<button className="cardAction" onClick={()=>{act('switchSpace',{spaceId:item.id});if(item.status==='review')act('review')}}>{item.status==='review'?'查看确认':'打开原页面'}<ChevronRight size={13}/></button>}
  </article>
 })}
 <button className="addSpace" aria-label="添加空间" onClick={()=>act('spaceCreate')}><Plus size={45} strokeWidth={2.3}/><span>添加空间</span></button>
 </div></div>
 {clean.length>0&&<div className="veil"><section role="dialog" aria-modal="true" className="dialog miniDialog"><h2>清理 {clean.length} 个已完成空间？</h2><p>当前、固定、用户标签和仍需处理的空间不会关闭。</p><div className="actions"><button onClick={()=>setClean([])}>取消</button><button className="danger" onClick={()=>{act('clearDone',{ids:clean});setClean([])}}>确认清理</button></div></section></div>}
  {(remove||rename)&&<div className="veil"><section role="dialog" aria-modal="true" className="dialog miniDialog"><h2>{remove?'关闭此空间？':'重命名空间'}</h2>
 {remove?<p>“{remove.name}”中的 {remove.pages.length} 个标签将关闭。正在执行的任务会停止，不会自动重放。</p>:<input aria-label="空间名称" value={name} onChange={e=>setName(e.target.value)} autoFocus/>}
 <div className="actions"><button onClick={()=>{setRemove(undefined);setRename(undefined)}}>取消</button><button className={remove?'danger':'primary'} onClick={()=>{if(remove)act('removeSpace',{spaceId:remove.id,confirm:remove.name});else act('renameSpace',{spaceId:rename?.id,name});setRemove(undefined);setRename(undefined)}}>{remove?'关闭空间':'保存'}</button></div></section></div>}
 </section>
}
createRoot(document.getElementById('root')!).render(<App/>);
