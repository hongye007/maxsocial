'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {useI18n} from '../../lib/i18n/i18n-provider';
import {getCurrentUser,logout} from '../../lib/api/client';
import {Button} from '../../ui/primitives';
import {getMaxSocialDesktop} from '../../lib/desktop/client';
import {useWorkspaceAssistant} from '../workspace-assistant/workspace-assistant';
import {DesktopToolbar,ToolbarActions,ToolbarIcon} from './desktop-toolbar';
import {AppVersionFooter} from '../settings/app-update-provider';
export function CreatorIcon({name}:{name:string}){const paths:Record<string,string>={assistant:'M4 4h16v12H9l-5 4zM8 8h8M8 12h5',home:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',discovery:'m15 9-3 6-3-3 3-6zM21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',inbox:'M3 6h7l2 3h9v11H3z',projects:'M5 3h14v18H5zM8 3v18M11 7h5M11 11h5',assets:'M3 3h18v18H3zM3 16l6-6 4 4 3-3 5 5',swap:'M16 3l4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16',calendar:'M4 5h16v16H4zM4 10h16M8 2v6M16 2v6',settings:'M3 6h18M3 12h18M3 18h18M8 3v6M16 9v6M10 15v6',analytics:'M4 19h16M6 15v-4M12 15V5M18 15V8',queue:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l4 2',publish:'m3 11 18-8-8 18-2-8zM11 13 21 3',messages:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',panel:'M3 4h18v16H3zM15 4v16',plus:'M12 4v16M4 12h16',menu:'M4 6h16M4 12h16M4 18h16'};return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]??paths.projects}/></svg>;}
const groups = [
 [['/','创作首页','Creator Home','home'], ['/discovery','灵感洞察','Inspiration Insights','discovery'],
  ['/projects','作品创作','Creation','projects']],
 [['/assets','资产库','Asset Library','assets'], ['/character-swap','工具库','Tool Library','swap']],
 [['/publishing','发布中心','Publishing','publish'],
  ['/analytics','数据复盘','Analytics','analytics'],
  ['/queue','生产任务','Production Queue','queue']]
] as const;
const settings = ['/settings','设置','Settings','settings'] as const;
const sidebarIcons = new Set(['assets', 'calendar', 'publish', 'queue', 'settings', 'logout']);

function SidebarIcon({name}:{name:string}) {
 return sidebarIcons.has(name)
  ? <span className="cw-sidebar-glyph" data-icon={name} aria-hidden="true"/>
  : <CreatorIcon name={name}/>;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function CreatorShell({children,activeHref,topbarActions,rightPanel}:{children:ReactNode;activeHref?:string;topbarActions?:ReactNode;rightPanel?:ReactNode}){
 const {locale}=useI18n(),zh=locale==='zh-CN',path=usePathname();const[mobile,setMobile]=useState(false),[name,setName]=useState(''),[sessionError,setSessionError]=useState('');
 const {open:assistantOpen,setOpen:setAssistantOpen}=useWorkspaceAssistant();
 const assistantTrigger=useRef<HTMLButtonElement>(null);
 const [desktop,setDesktop]=useState(false);
 const [sidebarOpen,setSidebarOpen]=useState(true);
 useIsomorphicLayoutEffect(()=>{
   const desktopApi = getMaxSocialDesktop();
   if (!desktopApi) return;
   document.documentElement.dataset.maxsocialDesktop = desktopApi.platform || 'macos';
   const collapsed = sessionStorage.getItem('maxsocial-desktop-sidebar')==='collapsed';
   if (collapsed) document.documentElement.dataset.maxsocialDesktopSidebar = 'collapsed';
   else delete document.documentElement.dataset.maxsocialDesktopSidebar;
   setDesktop(true);
   setSidebarOpen(!collapsed);
 },[]);
 function toggleSidebar() {
   const nextCollapsed = sidebarOpen;
   sessionStorage.setItem('maxsocial-desktop-sidebar',nextCollapsed?'collapsed':'expanded');
   if (nextCollapsed) document.documentElement.dataset.maxsocialDesktopSidebar = 'collapsed';
   else delete document.documentElement.dataset.maxsocialDesktopSidebar;
   setSidebarOpen(!sidebarOpen);
 }
 useEffect(()=>{let current=true;void getCurrentUser().then(u=>{if(current){setName(u.user.name);}}).catch(()=>{});return()=>{current=false;};},[]);
 const resolved=path.startsWith('/projects')?'/projects':path==='/trend-radar'?'/discovery':path==='/calendar'?'/publishing':activeHref??path;const title=[...groups.flat(),settings].find(n=>n[0]===resolved);const messages=resolved==='/messages'||path==='/notifications';
 const label=messages?(zh?'消息':'Messages'):title?(zh?title[1]:title[2]):path==='/start'?(zh?'开始创作':'Start creating'):zh?'创作工作区':'Creator Workspace';
 const sidebarCollapsed=desktop&&!sidebarOpen;
 useEffect(()=>{
  const onKeyDown=(event:KeyboardEvent)=>{
   if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'&&!event.shiftKey&&!event.altKey){
    event.preventDefault();
    setAssistantOpen(!assistantOpen);
   }
  };
  window.addEventListener('keydown',onKeyDown);
  return()=>window.removeEventListener('keydown',onKeyDown);
 },[assistantOpen,setAssistantOpen]);
 const assistantButton=<button ref={assistantTrigger} type="button" className="cw-assistant-toggle" aria-label={zh?'工作区管家 (⌘K)':'Workspace manager (⌘K)'}
  title={zh?'工作区管家 (⌘K)':'Workspace manager (⌘K)'} aria-expanded={assistantOpen} aria-controls={assistantOpen?'cw-global-assistant':undefined}
  onClick={()=>setAssistantOpen(!assistantOpen)}><CreatorIcon name="assistant"/></button>;
 const shellClass=['cw-shell',mobile&&'is-menu-open',desktop&&'cw-shell--desktop',
  sidebarCollapsed&&'cw-shell--sidebar-collapsed'].filter(Boolean).join(' ');
 return <div className={shellClass}>
 {desktop?<DesktopToolbar label={label} tabIcon={resolved==='/'?<ToolbarIcon name="home"/>:<CreatorIcon name={messages?'messages':title?.[3]??(path==='/start'?'plus':'projects')}/>}
  sidebarOpen={sidebarOpen} onToggleSidebar={toggleSidebar} assistant={assistantButton}>{topbarActions}</DesktopToolbar>:null}
 <aside id="cw-desktop-sidebar" className="cw-sidebar" aria-label={zh?'主导航':'Main navigation'}>
  <Link href="/" className="cw-brand" aria-label="MaxSocial" title={sidebarCollapsed?'MaxSocial':undefined}>
   <img className="cw-brand-icon" width={28} height={28} src="/maxsocial-icon.png?v=2" alt=""/>
   <strong>MaxSocial</strong>
  </Link>
  <nav className="cw-sidebar-nav">
   {groups.map(items=><div className="cw-sidebar-group" key={items[0][0]}>
    {items.map(([href,cn,en,icon])=><Link key={href} prefetch={true} className="cw-sidebar-action" href={href}
      aria-label={zh?cn:en} title={sidebarCollapsed?(zh?cn:en):undefined}
      aria-current={resolved===href?'page':undefined} onClick={()=>setMobile(false)}>
     <SidebarIcon name={icon}/><span className="cw-sidebar-label">{zh?cn:en}</span>
    </Link>)}
   </div>)}
  </nav>
  <footer className="cw-sidebar-footer">
   <Link href={settings[0]} prefetch={true} className="cw-sidebar-action" aria-label={zh?settings[1]:settings[2]}
    title={sidebarCollapsed?(zh?settings[1]:settings[2]):undefined}
    aria-current={resolved===settings[0]?'page':undefined} onClick={()=>setMobile(false)}>
    <SidebarIcon name="settings"/><span className="cw-sidebar-label">{zh?settings[1]:settings[2]}</span>
   </Link>
   {name?<button type="button" className="cw-sidebar-action"
    aria-label={zh?'退出登录':'Sign out'} title={sidebarCollapsed?(zh?'退出登录':'Sign out'):undefined}
    onClick={()=>void logout().then(()=>{location.href='/login';}).catch(e=>setSessionError((e as Error).message))}>
    <SidebarIcon name="logout"/><span className="cw-sidebar-label">{zh?'退出登录':'Sign out'}</span>
   </button>:<Link href="/login" className="cw-sidebar-action" aria-label={zh?'登录工作区':'Sign in'}
    title={sidebarCollapsed?(zh?'登录工作区':'Sign in'):undefined}>
    <SidebarIcon name="logout"/><span className="cw-sidebar-label">{zh?'登录工作区':'Sign in'}</span>
   </Link>}
   <AppVersionFooter/>
   {sessionError?<p className="cw-sidebar-error" role="alert">{sessionError}</p>:null}
  </footer>
 </aside>{mobile?<button className="cw-backdrop" aria-label={zh?'关闭导航':'Close navigation'} onClick={()=>setMobile(false)}/>:null}<div className="cw-surface">{!desktop?<header className="cw-header"><Button className="cw-mobile-menu" size="icon" variant="ghost" aria-label={zh?'打开导航':'Open navigation'} onClick={()=>setMobile(true)}><CreatorIcon name="menu"/></Button><span>MaxSocial <span aria-hidden="true">/</span> <strong>{label}</strong></span><ToolbarActions assistant={assistantButton}>{topbarActions}</ToolbarActions></header>:null}<main className={`cw-main${(path.startsWith('/projects')||path==='/start')?' cw-main--studio':''}`}>{children}{rightPanel?<details className="cw-supplement"><summary>{zh?'相关信息':'Related information'}</summary>{rightPanel}</details>:null}</main>
 </div></div>;
}
