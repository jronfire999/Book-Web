import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLocation, Link, navigate, match, qs } from './router.js';
import { useStore, setState, logout, login, register, THEMES, setTheme, effectiveTheme, can, syncNow } from './store.js';
import { Icon, Modal, Toasts, ConfirmHost, Spinner, useEscape, useFocusTrap, useDebounced, Empty, useAsync } from './ui.jsx';
import { api, ApiError } from './api.js';
import { usePwa, pwaStatus, install, isStandalone } from './pwa.js';
import { Home, BookPage, CollectionPage, CollectionsIndex, ShelfPage, MePage, SettingsPage, ThemesPage, StaticPage, SearchOverlay, InstallDialog, NotFound, RequestPage } from './Pages.jsx';
import WelcomePage from './WelcomePage.jsx';

const Reader = lazy(() => import('./reader/Reader.jsx'));
const Admin = lazy(() => import('./admin/Admin.jsx'));
const Loading = () => <div className="boot"><Spinner size={34} /></div>;

function BrandMark() {
  return <svg className="brand-mark" viewBox="0 0 48 48" aria-hidden="true"><rect x="4" y="12" width="9" height="28" rx="1.5" fill="currentColor" opacity=".85"/><rect x="15" y="6" width="10" height="34" rx="1.5" fill="var(--accent)"/><rect x="27" y="14" width="8" height="26" rx="1.5" fill="currentColor" opacity=".6"/><path d="M37 40 40 14l6 1-3 26Z" fill="var(--accent)" opacity=".75"/><rect x="2" y="40" width="44" height="3" rx="1.5" fill="currentColor"/></svg>;
}

function Header() {
  const { user, config, pending, sync, online, menuOpen } = useStore((s) => ({ user: s.user, config: s.config, pending: s.pending, sync: s.sync, online: s.online, menuOpen: s.menuOpen }));
  const [prof, setProf] = useState(false); const ref = useRef(null); const br = config?.branding;
  useEffect(() => { const h = (e) => ref.current && !ref.current.contains(e.target) && setProf(false); addEventListener('mousedown', h); return () => removeEventListener('mousedown', h); }, []);
  useEscape(() => setProf(false), prof);
  return <header className="hdr"><div className="wrap in">
    <Link to="/" className="brand" aria-label={`${br?.logoText || 'Library'} home`}>{br?.logo ? <img src={`/media/${br.logo}`} alt="" /> : <BrandMark />}<span>{br?.logoText || config?.general?.siteName || 'মুক্তপাতা'}{br?.headerTagline !== false && <small>ডিজিটাল পাঠাগার</small>}</span></Link>
    <nav className="hdr-actions" aria-label="Main controls">
      <button className="icon-btn" aria-label="Search the library" onClick={() => setState({ searchOpen: true })}><Icon n="search" size={22} /></button>
      <div style={{ position: 'relative' }} ref={ref}>
        <button className="icon-btn" aria-label="Account" aria-haspopup="menu" aria-expanded={prof} onClick={() => setProf(!prof)}>
          {user ? <span className="avatar" aria-hidden="true">{user.name[0].toUpperCase()}</span> : <Icon n="user" size={22} />}{user && pending > 0 && <span className="status-dot" title="Changes waiting to sync" />}</button>
        {prof && <div className="popover" role="menu">
          {user ? <>
            <div className="pop-head"><b>{user.name}</b><span>{user.email}</span></div>
            <Link className="pop-item" to="/me/library" onClick={() => setProf(false)} role="menuitem"><Icon n="user" />My profile & library</Link>
            <Link className="pop-item" to="/settings" onClick={() => setProf(false)} role="menuitem"><Icon n="gear" />Account settings</Link>
            {user.isStaff && <Link className="pop-item" to="/admin" onClick={() => setProf(false)} role="menuitem"><Icon n="shield" />Admin Control Center</Link>}
            <button className="pop-item" role="menuitem" onClick={async () => { setProf(false); await logout(); navigate('/'); }}><Icon n="logout" />Log out</button>
          </> : <>
            <div className="pop-head"><b>Welcome</b><span>Browse freely — sign in to save favorites, progress and notes.</span></div>
            <button className="pop-item" role="menuitem" onClick={() => { setProf(false); setState({ authOpen: 'login' }); }}><Icon n="user" />Log in</button>
            {config?.access?.registrationOpen !== false && <button className="pop-item" role="menuitem" onClick={() => { setProf(false); setState({ authOpen: 'register' }); }}><Icon n="plus" />Create account</button>}
          </>}
        </div>}
      </div>
      <button className="icon-btn" aria-label="Open menu" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => setState({ menuOpen: true })}><Icon n="dots" size={22} /></button>
    </nav></div></header>;
}

function Menu() {
  const { open, user, config } = useStore((s) => ({ open: s.menuOpen, user: s.user, config: s.config }));
  const loc = useLocation(); const pwa = usePwa(); const ref = useFocusTrap(open); const close = () => setState({ menuOpen: false });
  useEscape(close, open); useEffect(close, [loc]);
  if (!open) return null;
  const I = ({ to, icon, label, cnt, onClick }) => to ? <Link to={to} className={'mi ' + (loc.startsWith(to) ? 'act' : '')} onClick={close}><Icon n={icon} />{label}{cnt != null && <span className="cnt">{cnt}</span>}</Link> : <button className="mi" onClick={() => { close(); onClick(); }}><Icon n={icon} />{label}</button>;
  const st = pwaStatus(pwa);
  return <><div className="scrim" onClick={close} /><aside className="drawer" role="dialog" aria-modal="true" aria-label="Library menu" ref={ref} tabIndex={-1}>
    <header><b style={{ fontFamily: 'var(--font-head)', fontSize: '1.2rem' }}>Menu</b><button className="icon-btn" aria-label="Close menu" onClick={close}><Icon n="close" /></button></header>
    <div className="body">
      <h4>Your library</h4>
      <I to="/me/library" icon="library" label="My Library" /><I to="/me/favorites" icon="heart" label="Favorite Books" /><I to="/me/readlist" icon="bookmark" label="Reading List / Read Later" />
      <I to="/me/continue" icon="book" label="Continue Reading" /><I to="/me/completed" icon="check" label="Completed Books" /><I to="/me/history" icon="history" label="Reading History" />
      <I to="/me/recent" icon="eye" label="Recently Viewed" /><I to="/me/stats" icon="chart" label="Reading Statistics" /><I to="/me/downloads" icon="download" label="My Downloads" />
      <h4>Explore</h4><I to="/collections" icon="layers" label="Collections & Series" />
      <h4>Preferences</h4><I to="/themes" icon="palette" label="Themes" /><I to="/settings" icon="gear" label="Settings" />
      {config?.offline?.pwaEnabled !== false && st !== 'installed' && <I icon="install" label="Install app" onClick={() => st === 'available' ? install() : setState({ installOpen: true })} />}
      <h4>Library</h4><I to="/about" icon="info" label="About Library" /><I to="/help" icon="help" label="Help & Support" />
      {user?.isStaff && <><h4>Staff</h4><I to="/admin" icon="shield" label="Admin Control Center" /></>}
    </div></aside></>;
}

function AuthModal() {
  const mode = useStore((s) => s.authOpen); const config = useStore((s) => s.config);
  const [m, setM] = useState('login'); const [f, setF] = useState({ name: '', email: '', password: '' }); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { if (mode) { setM(mode); setErr(''); } }, [mode]);
  if (!mode) return null;
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { if (m === 'login') await login(f.email, f.password); else await register(f.name, f.email, f.password); setState({ authOpen: null }); setF({ name: '', email: '', password: '' }); }
    catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const canReg = config?.access?.registrationOpen !== false;
  return <Modal title={m === 'login' ? 'Welcome back' : 'Create your account'} onClose={() => setState({ authOpen: null })}>
    {canReg && <div className="tabs" role="tablist"><button role="tab" aria-selected={m === 'login'} className={m === 'login' ? 'on' : ''} onClick={() => setM('login')}>Log in</button><button role="tab" aria-selected={m === 'register'} className={m === 'register' ? 'on' : ''} onClick={() => setM('register')}>Create account</button></div>}
    <form onSubmit={submit}>
      {err && <div className="err-msg" role="alert">{err}</div>}
      {m === 'register' && <label className="field"><span>Name</span><input type="text" autoComplete="name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>}
      <label className="field"><span>Email</span><input type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
      <label className="field"><span>Password</span><input type="password" autoComplete={m === 'login' ? 'current-password' : 'new-password'} required minLength={m === 'register' ? 8 : 1} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />{m === 'register' && <small>At least 8 characters.</small>}</label>
      <button className="btn primary lg" style={{ width: '100%' }} disabled={busy}>{busy ? <Spinner size={18} /> : m === 'login' ? 'Log in' : 'Create account'}</button>
    </form></Modal>;
}

function Footer() {
  const { config } = useStore((s) => ({ config: s.config })); const pwa = usePwa(); const br = config?.branding; const st = pwaStatus(pwa);
  return <footer className="foot"><div className="wrap in"><div><b style={{ fontFamily: 'var(--font-head)', color: 'var(--text)' }}>{br?.logoText}</b><div>{br?.footerText}</div></div>
    <div>{(br?.footerLinks || []).map((l) => <Link key={l.url} to={l.url}>{l.label}</Link>)}{config?.offline?.pwaEnabled !== false && st !== 'installed' && <a href="#install" onClick={(e) => { e.preventDefault(); st === 'available' ? install() : setState({ installOpen: true }); }}>Install app</a>}</div></div></footer>;
}

function Routes() {
  const loc = useLocation(); const path = loc.split('?')[0]; const q = qs(loc.split('?')[1] || '');
  const R = (p) => match(p, path); let m;
  if ((m = R('/read/:id'))) return <Suspense fallback={<Loading />}><Reader id={+m.id} q={q} /></Suspense>;
  if (path === '/admin' || path.startsWith('/admin/')) return <Suspense fallback={<Loading />}><Admin path={path} q={q} /></Suspense>;
  let body;
  if (path === '/') body = isStandalone() ? <Home /> : <WelcomePage />;
  else if (path === '/library') body = <Home />;
  else if ((m = R('/book/:id'))) body = <BookPage key={m.id} id={+m.id} />;
  else if (path === '/collections') body = <CollectionsIndex />;
  else if ((m = R('/collection/:slug'))) body = <CollectionPage key={m.slug} slug={m.slug} />;
  else if ((m = R('/shelf/:slug'))) body = <ShelfPage key={m.slug} slug={m.slug} />;
  else if ((m = R('/me/:section'))) body = <MePage section={m.section} />;
  else if (path === '/me') body = <MePage section="library" />;
  else if (path === '/settings') body = <SettingsPage />;
  else if (path === '/request') body = <RequestPage />;
  else if (path === '/themes') body = <ThemesPage />;
  else if (path === '/about' || path === '/help') body = <StaticPage kind={path.slice(1)} />;
  else if (path === '/search') { body = <Home />; }
  else body = <NotFound />;
  if (path === '/' && !isStandalone()) return <main id="main">{body}</main>;
  return <><Header /><main id="main">{body}</main><Footer /></>;
}


function BottomNavigation() {
  const loc = useLocation();
  const path = loc.split('?')[0];
  const visible = !(path === '/' && !isStandalone()) && !path.startsWith('/read/') && !path.startsWith('/admin');
  if (!visible) return null;
  const items = [
    { to: '/library', icon: 'home', label: 'Home', active: path === '/' || path === '/library' },
    { to: '/me/favorites', icon: 'heart', label: 'Favorites', active: path === '/me/favorites' },
    { to: '/me/downloads', icon: 'download', label: 'Downloads', active: path === '/me/downloads' },
    { to: '/request', icon: 'upload', label: 'Request', active: path === '/request' },
    { to: '/settings', icon: 'gear', label: 'Settings', active: path === '/settings' || path === '/themes' || path === '/me' }
  ];
  return <nav className="bottom-nav" aria-label="Main navigation">
    {items.map((item) => <Link key={item.to} to={item.to} className={'bottom-nav-item' + (item.active ? ' active' : '')} aria-current={item.active ? 'page' : undefined}>
      <span className="bottom-nav-icon"><Icon n={item.icon} size={21} /></span><span className="bottom-nav-label">{item.label}</span>
    </Link>)}
  </nav>;
}

export default function App() {
  const { ready, config, configError, online, user } = useStore((s) => ({ ready: s.ready, config: s.config, configError: s.configError, online: s.online, user: s.user }));
  const loc = useLocation(); const isReader = loc.startsWith('/read/');
  useEffect(() => { if (loc.startsWith('/search')) { setState({ searchOpen: true }); navigate('/', { replace: true }); } }, [loc]);
  if (!ready) return <Loading />;
  if (config?.maintenance?.enabled && !user?.isStaff && !loc.startsWith('/admin')) return <div className="maint"><div><Icon n="gear" size={48} /><h1>Closed for housekeeping</h1><p className="muted-p">{config.maintenance.message}</p><button className="btn primary" onClick={() => setState({ authOpen: 'login' })}>Staff sign in</button></div><AuthModal /><Toasts /></div>;
  return <>
    <a href="#main" className="sr" onFocus={(e) => e.target.classList.remove('sr')}>Skip to content</a>
    {!online && !isReader && <div className="offline-bar" role="status"><Icon n="cloudoff" size={18} />You’re offline. Downloaded books are available; everything else needs a connection.</div>}
    <Routes /><BottomNavigation /><Menu /><SearchOverlay /><AuthModal /><InstallDialog /><Toasts /><ConfirmHost />
  </>;
}
