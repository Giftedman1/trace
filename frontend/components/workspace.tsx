'use client';

import { Bell, CalendarDays, ChevronDown, ChevronRight, ClipboardCheck, FileBarChart2, GitCompareArrows, History, LayoutDashboard, ListChecks, LogOut, Menu, PanelTop, Search, Settings2, ShieldCheck, Sparkles, Table2, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, messageOf, parameters, pretty, useApi, type Dashboard, type Filters, type Meta } from '../lib/api';
import { Overview } from './overview';
import { InvestigationDetail, Investigations } from './investigations';
import { DataSources, SampleDownloads } from './data-sources';
import { AuditLog, Evaluation, Reconciliation, Reports, Settings, Transactions } from './operations';
import { Empty, ErrorBanner, Loading, Status } from './ui';

const navigation = [
  { key: '', label: 'Overview', icon: LayoutDashboard },
  { key: 'reconciliation', label: 'Reconciliation', icon: GitCompareArrows },
  { key: 'investigations', label: 'Investigations', icon: ClipboardCheck, hiddenFor: ['viewer'] },
  { key: 'transactions', label: 'Transactions', icon: Table2, hiddenFor: ['viewer', 'investigator'] },
  { key: 'data-sources', label: 'Data Sources', icon: PanelTop, hiddenFor: ['viewer', 'investigator'] },
  { key: 'reports', label: 'Reports', icon: FileBarChart2 },
  { key: 'evaluation', label: 'AI Evaluation', icon: Sparkles },
  { key: 'audit', label: 'Audit Log', icon: History, hiddenFor: ['viewer', 'investigator'] },
  { key: 'settings', label: 'Settings', icon: Settings2 },
];

const initialFilters: Filters = { cycle: '', state: '', provider: '' };

function Logo() {
  return <span className="brand"><span className="brand-mark" aria-hidden="true"><i/><i/></span><b>Trace</b></span>;
}

export function TraceWorkspace() {
  const meta = useApi<Meta>('meta?requireSession=1');
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [hash, setHash] = useState('');
  const [mobileNav, setMobileNav] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  const [accountError, setAccountError] = useState('');
  useEffect(() => {
    const sync = () => { setHash(window.location.hash); setMobileNav(false); };
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?', 2);
  const [page, rawId] = path.split('/');
  let id: string | undefined = rawId;
  try { id = rawId ? decodeURIComponent(rawId) : rawId; } catch { id = undefined; }
  const visibleNav = navigation.filter(item => !item.hiddenFor?.includes(meta.data?.user.role ?? '') &&
    !(meta.data?.publicDemo && (item.key === 'settings' || (item.key === 'data-sources' && !meta.data.sandbox))));
  const active = visibleNav.find(item => item.key === page);
  const urlQuery = new URLSearchParams(query);

  async function signOut() {
    setAccountError('');
    try { await api('auth/logout', { body: {} }); setSignedOut(true); setFilters(initialFilters); window.location.hash = '#/'; meta.reload(); }
    catch (error) { setAccountError(messageOf(error)); }
  }

  if (signedOut || meta.status === 401) return <Landing demoEnabled={meta.demoEnabled !== false}
    publicDemo={Boolean(meta.publicDemo ?? meta.data?.publicDemo)} onEntered={() => { setSignedOut(false); meta.reload(); }}/>;
  if (meta.loading || !meta.data) return <div className="workspace-boot"><Logo/>{meta.error ? <ErrorBanner message={meta.error} retry={meta.reload}/> : <Loading/>}</div>;
  const data = meta.data;
  const properties = { meta: data, filters, setFilters };
  let screen;
  switch (active?.key) {
    case '': screen = <Overview {...properties}/>; break;
    case 'reconciliation': screen = <Reconciliation meta={data}/>; break;
    case 'investigations': screen = id ? <InvestigationDetail key={id} id={id} meta={data}/> : <Investigations key={hash} {...properties} initial={urlQuery}/>; break;
    case 'transactions': screen = <Transactions key={hash} {...properties} initial={urlQuery}/>; break;
    case 'data-sources': screen = <DataSources reloadMeta={meta.reload} sandbox={data.sandbox}/>; break;
    case 'reports': screen = <Reports {...properties}/>; break;
    case 'evaluation': screen = <Evaluation/>; break;
    case 'audit': screen = <AuditLog meta={data}/>; break;
    case 'settings': screen = <Settings meta={data}/>; break;
    default: screen = <Empty title="This page is unavailable"><a className="btn" href="#/">Go to overview</a></Empty>;
  }

  return <div className="app-shell">
    <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to content</a>
    {mobileNav && <button className="nav-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation"/>}
    <aside id="sidebar" className={`sidebar ${mobileNav ? 'mobile-open' : ''}`}>
      <div className="sidebar-brand"><a href="#/" aria-label="Trace overview" onClick={() => setMobileNav(false)}><Logo/></a><button className="mobile-close" aria-label="Close navigation menu" onClick={() => setMobileNav(false)}><X size={21}/></button></div>
      <div className="sidebar-nav-title">Workspace</div>
      <nav aria-label="Workspace">{visibleNav.map(({ key, label, icon: Icon }) => <a href={`#/${key}`} key={key} onClick={() => setMobileNav(false)} aria-current={page === key ? 'page' : undefined}><Icon size={18}/><span>{label}</span>{page === key && <span className="nav-indicator"/>}</a>)}</nav>
      <div className="sidebar-bottom"><span className="workspace-avatar"><ShieldCheck size={18}/></span><div><strong>{data.sandbox ? 'File sandbox' : data.demo ? 'Demo workspace' : 'Private workspace'}</strong><span>{data.demo ? 'Isolated session' : 'Signed in'}</span></div></div>
    </aside>
    <div className="app-main">
      <Topbar meta={data} filters={filters} setFilters={setFilters} page={active?.label ?? 'Workspace'} openNav={() => setMobileNav(true)} navOpen={mobileNav} onSignOut={signOut}/>
      <main className="content" id="main-content" tabIndex={-1}>
        {accountError && <ErrorBanner message={accountError}/>}
        {screen}
        <footer className="page-footer"><span>Trace · Every payment accounted for.</span>{data.publicDemo
          ? <a href={demoVideo}>Watch live local Qwen in the product video</a>
          : <a href="/api/docs" target="_blank" rel="noreferrer">API reference</a>}</footer>
      </main>
    </div>
  </div>;
}

function Topbar({ meta, filters, setFilters, page, openNav, navOpen, onSignOut }: { meta: Meta; filters: Filters; setFilters: (value: Filters) => void; page: string; openNav: () => void; navOpen: boolean; onSignOut: () => void }) {
  const [lookup, setLookup] = useState('');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const alerts = useApi<Dashboard>(notificationsOpen ? `dashboard?${parameters(filters)}` : null);
  const canSearch = meta.user.role !== 'viewer';
  const notifications = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && search.current) { event.preventDefault(); search.current.focus(); }
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);
  function submitSearch(event: FormEvent) {
    event.preventDefault();
    window.location.hash = `#/investigations?${parameters({ q: lookup.trim() })}`;
    search.current?.blur();
  }
  return <header className="topbar">
    <button className="btn icon-btn menu-toggle" aria-label="Open navigation" aria-expanded={navOpen} aria-controls="sidebar" onClick={openNav}><Menu size={22}/></button>
    <div className="breadcrumb"><span title={meta.organisation}>{meta.organisation}</span><ChevronRight size={14}/><strong>{page}</strong></div>
    <div className="topbar-actions">
      {canSearch && <form className="global-search" onSubmit={submitSearch}><Search size={16}/><input ref={search} aria-label="Global search" type="search" placeholder="Find a case…" value={lookup} onChange={event => setLookup(event.target.value)}/><kbd>Ctrl K</kbd></form>}
      <label className="top-period" title="Reporting period"><CalendarDays size={16}/><select aria-label="Reporting period" value={filters.cycle} onChange={event => setFilters({ ...filters, cycle: event.target.value })}><option value="">All periods</option>{meta.cycles.map(cycle => <option key={cycle}>{cycle}</option>)}</select></label>
      {meta.demo && <span className="top-demo"><i/> Demo</span>}
      <details className="top-popover notifications" ref={notifications} onToggle={event => setNotificationsOpen(event.currentTarget.open)}><summary aria-label="Notifications"><Bell size={18}/></summary><div className="popover">
        <h2>Outstanding investigations</h2>{alerts.loading && <Loading/>}{alerts.error && <ErrorBanner message={alerts.error} retry={alerts.reload}/>}
        {alerts.data && <><p>{alerts.data.metrics.open.toLocaleString()} open cases in the current view</p><ul className="notification-list">{alerts.data.cases.slice(0, 4).map(item => <li key={item.id}><a href={`#/investigations/${encodeURIComponent(item.id)}`} onClick={() => { if (notifications.current) notifications.current.open = false; }}><span><strong>{pretty(item.category)}</strong><small>{item.id}</small></span><Status value={item.priority}/></a></li>)}</ul></>}
      </div></details>
      <details className="top-popover profile"><summary aria-label="User profile"><span className="avatar">{meta.user.username.slice(0, 2).toUpperCase()}</span><ChevronDown size={13}/></summary><div className="popover">
        <h2>{meta.user.username}</h2><p>{meta.publicDemo ? 'Temporary synthetic workspace' : pretty(meta.user.role)}</p>
        {!meta.publicDemo && <a href="#/settings" onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}><Settings2 size={16}/> Workspace settings</a>}
        <button onClick={onSignOut}><LogOut size={16}/> {meta.publicDemo ? 'End demo and discard changes' : 'Sign out'}</button>
      </div></details>
    </div>
  </header>;
}

const demoVideo = 'https://github.com/Giftedman1/trace/releases/download/v1.0.2/trace-demo.mp4';

function Landing({ onEntered, demoEnabled, publicDemo }: { onEntered: () => void; demoEnabled: boolean; publicDemo: boolean }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function enter(mode: 'demo' | 'login', body: object) {
    setBusy(mode); setError('');
    try { await api(`auth/${mode}`, { body }); window.location.hash = 'mode' in body && body.mode === 'sandbox' ? '#/data-sources' : '#/'; onEntered(); }
    catch (reason) { setError(messageOf(reason)); } finally { setBusy(''); }
  }
  return <main className="landing">
    <div className="landing-intro"><Logo/><div><p className="landing-eyebrow">Disbursement reconciliation</p><h1>Every payment accounted for.</h1><p>Compare payment records, review discrepancies and keep an audit trail of each investigation.</p></div><span className="landing-privacy"><ShieldCheck size={18}/> {demoEnabled ? 'Isolated demonstration available' : 'Trace workspace sign-in'}</span></div>
    <div className="landing-access"><div className="landing-card">
      <h2>{publicDemo ? 'Try TRACE' : 'Access your workspace'}</h2><p>{publicDemo ? 'Explore 420 synthetic beneficiaries across six payment cycles. Changes are temporary. Use fictional details in any notes.' :
        demoEnabled ? 'Sign in with a configured account or explore the synthetic demonstration.' : 'Sign in with your configured account.'}</p>
      {demoEnabled && <><button className="btn primary demo-entry" disabled={Boolean(busy)} onClick={() => enter('demo', publicDemo ? { mode: 'sample' } : {})}><ListChecks size={18}/> {busy === 'demo' ? 'Opening demo…' : publicDemo ? 'Explore sample data' : 'Enter demo'}</button>
      {publicDemo && <button className="btn demo-entry" disabled={Boolean(busy)} onClick={() => enter('demo', { mode: 'sandbox' })}>Test with your own files</button>}
      {!publicDemo && <div className="landing-divider"><span/> or sign in <span/></div>}</>}
      {publicDemo && <p><a className="record-link" href={demoVideo}>Watch the product video with live local Qwen</a></p>}
      {publicDemo && <details><summary>Download sample data</summary><SampleDownloads/></details>}
      {!publicDemo && <form className="action-form" onSubmit={event => { event.preventDefault(); const form = new FormData(event.currentTarget); void enter('login', { username: form.get('username'), password: form.get('password') }); }}>
        <label className="field"><span>Username</span><input name="username" type="text" autoComplete="username" required/></label>
        <label className="field"><span>Password</span><input name="password" type="password" autoComplete="current-password" required/></label>
        <button className="btn" disabled={Boolean(busy)}>{busy === 'login' ? 'Signing in…' : 'Sign in'}</button>
      </form>}{error && <ErrorBanner message={error}/>}
    </div></div>
  </main>;
}
