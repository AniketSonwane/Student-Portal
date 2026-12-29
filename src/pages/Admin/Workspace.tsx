import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Activity, Shield, Armchair, Bell, BookOpen, CalendarDays, CalendarCheck, ChartColumn,
  ChevronRight, ClipboardList, Clock3, Database, FileCheck2, FileText, FolderOpen, GraduationCap, History,
  LayoutDashboard, LockKeyhole, LogOut, Megaphone, Menu, PanelTop, RefreshCw, Search,
  ShieldBan, Sparkles, UserRound, Users, X, type LucideIcon
} from 'lucide-react';
import { InteractiveGridBackground } from '../../components/common/InteractiveGridBackground';
import { ThemeToggle } from '../../components/common/ThemeToggle';
import type { AdminStats } from '../../types/admin';
import './workspace.css';

const groups = ['Academics','Calendar','Community','Administration'] as const;
type Group = typeof groups[number];
type Tool = { action:string; id:string; title:string; detail:string; group:Group; icon:LucideIcon };
const tools = [
  {action:'Manage Timetable',id:'classes',title:'Class timetable',detail:'Weekly lecture schedule',group:'Calendar',icon:Clock3},
  {action:'Manage Exam Dates',id:'exams',title:'Exam dates',detail:'Dates, times and venues',group:'Calendar',icon:CalendarCheck},
  {action:'Upload Seating',id:'seating',title:'Exam seating',detail:'Rooms and seat allocations',group:'Academics',icon:Armchair},
  {action:'Manage Assignments',id:'assignments',title:'Assignments',detail:'Tasks and deadlines',group:'Academics',icon:ClipboardList},
  {action:'Manage Forms',id:'forms',title:'Forms',detail:'Create forms and view analysis',group:'Academics',icon:FileText},
  {action:'Find Marks',id:'marks',title:'Marks finder',detail:'Results and subject toppers',group:'Academics',icon:FileCheck2},
  {action:'Switch Sheet',id:'attendance',title:'Attendance',detail:'Database and format',group:'Academics',icon:Database},
  {action:'Manage Files',id:'files',title:'Semester files',detail:'Upload and organize resources',group:'Academics',icon:FolderOpen},
  {action:'Manage Calendar',id:'calendar',title:'Academic calendar',detail:'Term dates and holidays',group:'Calendar',icon:CalendarDays},
  {action:'Manage Classes',id:'schedule',title:'Class status',detail:'Breaks and schedule changes',group:'Calendar',icon:BookOpen},
  {action:'Manage Notices',id:'notices',title:'Notice board',detail:'Notices and documents',group:'Community',icon:Megaphone},
  {action:'Manage Alerts',id:'notifications',title:'Notifications',detail:'Send student alerts',group:'Community',icon:Bell},
  {action:'Manage Events',id:'events',title:'Events',detail:'Activities and competitions',group:'Community',icon:Sparkles},
  {action:'Manage Faculty',id:'faculty',title:'Faculty directory',detail:'Staff and contact details',group:'Community',icon:UserRound},
  {action:'Review Requests',id:'requests',title:'Change requests',detail:'Review student corrections',group:'Administration',icon:ClipboardList},
  {action:'Manage Users',id:'blocked',title:'Blocked users',detail:'Manage account access',group:'Administration',icon:ShieldBan},
  {action:'Manage Sections',id:'sections',title:'Portal sections',detail:'Control section visibility',group:'Administration',icon:PanelTop},
  {action:'View Statistics',id:'analytics',title:'Portal analytics',detail:'Usage and activity statistics',group:'Administration',icon:ChartColumn},
  {action:'Check Connectivity',id:'health',title:'System health',detail:'Check service connections',group:'Administration',icon:Activity},
] as const satisfies readonly Tool[];
type Key = typeof tools[number]['id'];
type View = 'Dashboard' | 'Login history' | Group;
interface Props {
  email:string; semester:number; year:string; locked:boolean; reason?:string; busy:boolean;
  stats:AdminStats; students:number; pending:number; children:ReactNode;
  actions:Record<Key | 'student' | 'semester' | 'lock' | 'refresh' | 'logout',()=>void>;
  labels:Partial<Record<Key,string>>;
  warning:string;
}
const nav: [View,LucideIcon][] = [['Dashboard',LayoutDashboard],['Login history',History],
  ['Academics',GraduationCap],['Calendar',CalendarDays],['Community',Users],['Administration',PanelTop]];

export function Workspace(p:Props) {
  const [view,setView] = useState<View>('Dashboard');
  const [query,setQuery] = useState('');
  const [drawer,setDrawer] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  const side = useRef<HTMLElement>(null);
  const go = (v:View) => {setView(v);setQuery('');setDrawer(false);window.scrollTo(0,0)};
  const q = query.toLowerCase().trim();
  const shown = tools.filter(t=>q ? (t.title+' '+t.action+' '+t.detail+' '+t.group).toLowerCase().includes(q) : view==='Dashboard'||view===t.group);
  useEffect(()=>{
    const key = (e:KeyboardEvent)=>{
      if (document.querySelector('.aw-shell ~ .fixed, [role="dialog"]')) return;
      if (e.key==='Escape') {setDrawer(false);setQuery('');input.current?.blur()}
      if ((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k') {
        e.preventDefault();setDrawer(false);setView('Dashboard'); requestAnimationFrame(()=>input.current?.focus());
      }
      if (drawer && e.key==='Tab') {
        const controls=Array.from(side.current!.querySelectorAll('button'));
        const first=controls[0],last=controls[controls.length-1];
        if(e.shiftKey && document.activeElement===first){e.preventDefault();last.focus()}
        else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first.focus()}
      }
    };
    window.addEventListener('keydown',key);
    const timer=drawer ? requestAnimationFrame(()=>side.current?.querySelector('button')?.focus()):0;
    return ()=>{cancelAnimationFrame(timer);window.removeEventListener('keydown',key);if(drawer)menu.current?.focus()};
  },[drawer]);
  const a=p.actions;
  const metrics:[string,number,LucideIcon,()=>void][]=[
    ['Students',p.students,Users,a.student],["Today’s logins",p.stats.today_logins,History,()=>go('Login history')],
    ['Pending requests',p.pending,ClipboardList,a.requests],['Total logins',p.stats.total_logins,ChartColumn,a.analytics]
  ];
  return <div className="aw-shell">
    <div className="fixed inset-0 -z-10 pointer-events-none"><InteractiveGridBackground /></div>
    {drawer && <button className="aw-dim" aria-label="Dismiss navigation" onClick={()=>setDrawer(false)}/>}
    <aside id="admin-sidebar" ref={side} className={'aw-side'+(drawer?' open':'')}>
      <div className="aw-brand"><span><GraduationCap size={26}/></span>Student Portal<button className="aw-mobile" aria-label="Close menu" onClick={()=>setDrawer(false)}><X/></button></div>
      <nav aria-label="Admin workspace">
        {nav.map(([name,Icon],i)=><div key={name}>
          {i===2 && <small>Tool groups</small>}
          <button aria-current={view===name?'page':undefined} onClick={()=>go(name)}><Icon/>{name}</button>
        </div>)}
        <small>Shortcuts</small>
        <button onClick={()=>{setDrawer(false);a.student()}}><Users/>Student directory</button>
        <button onClick={()=>{setDrawer(false);a.requests()}}><FileCheck2/>Requests{p.pending>0&&<b>{p.pending}</b>}</button>
        <button onClick={()=>{setDrawer(false);a.health()}}><Activity/>System health</button>
      </nav>
      <div className="aw-account"><strong>{p.email.charAt(0).toUpperCase()||'A'}</strong><div>Administrator<span title={p.email}>{p.email}</span></div><button title="Sign out" aria-label="Sign out" onClick={a.logout}><LogOut size={18}/></button></div>
    </aside>
    <main className="aw-main">
      <header className="aw-bar">
        <button ref={menu} className="aw-mobile" aria-label="Open menu" aria-controls="admin-sidebar" aria-expanded={drawer} onClick={()=>setDrawer(true)}><Menu/></button>
        <span className="aw-crumb"><button onClick={()=>go('Dashboard')}>Admin</button><ChevronRight size={15}/>{view}</span>
        <span className="aw-date">{new Date().toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'long',year:'numeric'})}</span>
        <button className="aw-refresh" title="Refresh data" aria-label="Refresh data" disabled={p.busy} onClick={a.refresh}><RefreshCw className={p.busy?'animate-spin':''} size={17}/></button>
        <ThemeToggle/>
      </header>
      <div className="aw-content" key={view}>
        {p.warning&&<div role="status" className="aw-warning">{p.warning} <button onClick={a.refresh}>Retry</button></div>}
        {p.locked&&<div role="status" className="aw-warning">Portal locked. {p.reason} <button onClick={a.lock}>Review lock</button></div>}
        {view==='Dashboard' && <>
          <section className="aw-overview">
            <h1><span><Shield size={21}/></span>Admin Portal</h1>
            <div className="aw-controls">
              <button className="aw-term" title="Change semester" onClick={a.semester}>Semester {p.semester} · {p.year} <ChevronRight size={15}/></button>
              <button className="aw-state" onClick={a.lock}><LockKeyhole size={14}/>{p.locked?'Unlock Portal':'Lock Portal'}</button>
            </div>
          </section>
          <div className="aw-metrics">{metrics.map(([label,value,Icon,open])=><button key={label} onClick={open}>
            <span className="aw-symbol"><Icon/></span><span>{label}<strong>{p.busy&&!value?'…':value.toLocaleString()}</strong></span></button>)}</div>
        </>}
        {view==='Login history'? <div className="aw-history">{p.children}</div>:<>
          <section className="aw-panel shadow-card dark:shadow-card-dark"><div className="aw-head"><h2>{q?'Search results':view==='Dashboard'?'Management tools':view}<span aria-live="polite">{shown.length}</span></h2>
            <label className="aw-search"><Search size={17}/><input ref={input} aria-label="Search tools" placeholder="Search all tools" value={query} onChange={e=>setQuery(e.target.value)}/>
              {query?<button aria-label="Clear search" onClick={()=>{setQuery('');input.current?.focus()}}><X size={15}/></button>:<kbd>Ctrl K</kbd>}</label>
          </div>
          <div className="aw-grid" aria-label="Tools">{shown.map(tool=>{
            const {id,title,action,icon:Icon}=tool;
            return <article key={id}>
              <div className="aw-tool-heading">
                <Icon size={18} aria-hidden="true"/>
                <h3>{title}</h3>
                {p.labels[id] && <span className="aw-badge" title={p.labels[id]}>{p.labels[id]}</span>}
              </div>
              <button onClick={a[id]}>{action}</button>
            </article>
          })}</div>
          {!shown.length&&<div className="aw-empty">No matching tools. <button onClick={()=>setQuery('')}>Clear search</button></div>}
          </section>
        </>}
      </div>
    </main>
  </div>
}