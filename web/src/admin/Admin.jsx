import { useEffect, useMemo, useRef, useState, Suspense, lazy } from 'react';
import { api, upload, fmtBytes, fmtDate, fmtDur, ago } from '../api.js';
import { useStore, can, toast, setState } from '../store.js';
import { Link, match, navigate } from '../router.js';
import { Icon, Spinner, Skeleton, Empty, ErrorState, useAsync, useDebounced, confirmDialog, Modal, Switch } from '../ui.jsx';
import { Page, Card, Badge, Pagination, act, LABEL, Bars, Line, HBars } from './kit.jsx';
const Editor = lazy(() => import('./Editor.jsx'));
const Library = lazy(() => import('./Library.jsx'));
const Manage = lazy(() => import('./Manage.jsx'));

const NAV = [
  ['Overview', [['/admin', 'Dashboard', 'home', 'dashboard.view']]],
  ['Content', [['/admin/books', 'Books', 'book', 'books.view'], ['/admin/upload', 'Upload', 'upload', 'books.write'], ['/admin/shelves', 'Shelves', 'library', 'library.manage'], ['/admin/hero', 'Hero slider', 'image', 'library.manage'], ['/admin/categories', 'Categories', 'list', 'taxonomy.manage'], ['/admin/collections', 'Collections & series', 'layers', 'taxonomy.manage']]],
  ['Experience', [['/admin/design', 'Branding & themes', 'palette', 'design.manage'], ['/admin/reader', 'Reader defaults', 'toc', 'reader.manage'], ['/admin/offline', 'Offline & downloads', 'cloudoff', 'offline.manage']]],
  ['People', [['/admin/users', 'Users & roles', 'users', 'users.view'], ['/admin/requests', 'Book requests', 'book', 'users.view']]],
  ['Insights', [['/admin/analytics', 'Analytics', 'chart', 'analytics.view'], ['/admin/logs', 'Activity log', 'history', 'logs.view']]],
  ['System', [['/admin/system', 'Storage & backups', 'database', 'system.manage'], ['/admin/settings', 'Settings', 'gear', 'settings.manage']]],
];

export default function Admin({ path }) {
  const user = useStore((s) => s.user); const ready = useStore((s) => s.ready);
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('ad.collapsed') === '1'; } catch { return false; } });
  const [drawer, setDrawer] = useState(false);
  useEffect(() => { setDrawer(false); window.scrollTo(0, 0); }, [path]);
  useEffect(() => { document.title = 'Admin · মুক্তপাতা'; try { localStorage.setItem('ad.collapsed', collapsed ? '1' : '0'); } catch {} }, [collapsed]);
  if (!user && !ready) return <div className="ad-center"><Spinner /></div>;
  if (!user) return <div className="ad-center"><Empty icon="lock" title="Sign in required" action={<button className="btn primary" onClick={() => setState({ authOpen: 'login' })}>Sign in</button>}>Staff accounts can open the Admin Control Center after signing in.</Empty></div>;
  if (!user.isStaff) return <div className="ad-center"><Empty icon="shield" title="No access" action={<Link className="btn" to="/">Back to the library</Link>}>Your account does not have admin permissions.</Empty></div>;
  const nav = NAV.map(([g, items]) => [g, items.filter((i) => can(i[3]))]).filter(([, i]) => i.length);
  const isActive = (to) => (to === '/admin' ? path === '/admin' || path === '/admin/' : path === to || path.startsWith(to + '/') || (to === '/admin/books' && path.startsWith('/admin/book/')));
  return <div className={'ad ' + (collapsed ? 'collapsed' : '')}>
    <a className="skip" href="#ad-main">Skip to content</a>
    <aside className={'ad-side ' + (drawer ? 'open' : '')} aria-label="Admin navigation">
      <div className="ad-brand"><span className="logo-mark"><Icon n="library" size={20} /></span><b>মুক্তপাতা<small>Control Center</small></b></div>
      <nav>{nav.map(([g, items]) => <div key={g}><h6>{g}</h6>{items.map(([to, label, ic]) => <Link key={to} to={to} className={isActive(to) ? 'on' : ''} data-tip={label} aria-current={isActive(to) ? 'page' : undefined}><Icon n={ic} size={19} /><span>{label}</span></Link>)}</div>)}</nav>
      <div className="ad-side-foot"><Link to="/" data-tip="View website"><Icon n="globe" size={19} /><span>View website</span></Link><button className="collapse-btn" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} data-tip="Collapse"><Icon n="left" size={19} /><span>Collapse</span></button></div>
    </aside>
    {drawer && <div className="ad-scrim" onClick={() => setDrawer(false)} />}
    <div className="ad-body">
      <header className="ad-top"><button className="icon-btn ad-burger" onClick={() => setDrawer(true)} aria-label="Open navigation"><Icon n="menu" /></button><span className="ad-crumb">{crumb(path)}</span>
        <div className="grow" /><span className="pill">{user.roleLabel}</span><span className="avatar" title={user.email}>{user.name?.[0]?.toUpperCase()}</span></header>
      <main id="ad-main" tabIndex={-1}><Suspense fallback={<div className="ad-center"><Spinner /></div>}><Route path={path} /></Suspense></main>
    </div></div>;
}
const crumb = (p) => { const x = p.replace('/admin', '').replace(/^\//, '').split('/')[0]; return x ? x[0].toUpperCase() + x.slice(1) : 'Dashboard'; };
const Deny = () => <Empty icon="lock" title="Not permitted" >Your role doesn’t include access to this section. Server-side checks enforce this too.</Empty>;
function Route({ path }) {
  let m;
  const g = (perm, el) => (can(perm) ? el : <Deny />);
  if (path === '/admin' || path === '/admin/') return g('dashboard.view', <Dashboard />);
  if (path.startsWith('/admin/books')) return g('books.view', <Books />);
  if (path === '/admin/upload') return g('books.write', <UploadPage />);
  if (path === '/admin/requests') return g('users.view', <BookRequests />);
  if ((m = match('/admin/book/:id', path))) return g('books.view', <Editor id={+m.id} />);
  if (path === '/admin/shelves' || path === '/admin/hero' || path === '/admin/categories' || path === '/admin/collections') return g('library.manage', <Library page={path.slice(7)} />);
  if (['/admin/design', '/admin/reader', '/admin/offline', '/admin/users', '/admin/analytics', '/admin/logs', '/admin/system', '/admin/settings'].includes(path)) return <Manage page={path.slice(7)} />;
  return <Empty icon="info" title="Page not found" action={<Link className="btn" to="/admin">Dashboard</Link>} />;
}

// ---------------- Dashboard ----------------
const Stat = ({ icon, label, value, sub, to }) => { const c = <><span className="ic-bg"><Icon n={icon} size={22} /></span><div><b>{value}</b><span>{label}</span>{sub && <small>{sub}</small>}</div></>; return to ? <Link to={to} className="ad-stat">{c}</Link> : <div className="ad-stat">{c}</div>; };
function Dashboard() {
  const { data: d, error, loading, reload } = useAsync(() => api('/admin/dashboard'), []);
  if (error) return <ErrorState error={error} retry={reload} />;
  if (loading || !d) return <Page title="Dashboard"><div className="stats">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} h={86} r={16} />)}</div></Page>;
  return <Page title="Dashboard" sub="Live numbers from your library database." actions={<>{can('books.write') && <Link className="btn primary" to="/admin/upload"><Icon n="upload" size={18} />Upload book</Link>}{can('library.manage') && <Link className="btn" to="/admin/shelves">Manage shelves</Link>}</>}>
    <div className="stats">
      <Stat icon="book" label="Total books" value={d.books} to="/admin/books" sub={`${d.published} published · ${d.drafts} drafts`} /><Stat icon="check" label="Published" value={d.published} to="/admin/books?status=published" /><Stat icon="edit" label="Drafts" value={d.drafts} to="/admin/books?status=draft" /><Stat icon="layers" label="Archived" value={d.archived} to="/admin/books?status=archived" />
      <Stat icon="users" label="Users" value={d.users} sub={`${d.activeUsers} active in 30 days`} to={can('users.view') ? '/admin/users' : undefined} /><Stat icon="eye" label="Book views" value={d.views.toLocaleString()} /><Stat icon="clock" label="Reading time" value={fmtDur(d.readingSeconds)} sub={`${d.readingSessions} sessions`} /><Stat icon="download" label="Offline downloads" value={d.downloads} />
      <Stat icon="list" label="Categories" value={d.categories} /><Stat icon="library" label="Collections / series" value={`${d.collections} / ${d.series}`} /><Stat icon="database" label="Storage used" value={fmtBytes(d.storage)} /><Stat icon={d.failedJobs ? 'warn' : 'refresh'} label="Processing" value={d.processing} sub={d.failedJobs ? `${d.failedJobs} failed job(s)` : 'queue idle'} />
    </div>
    <div className="grid2">
      <Card title="Recent uploads" actions={<Link to="/admin/books" className="btn sm ghost">All books</Link>}>{d.recentUploads.length ? <ul className="mini">{d.recentUploads.map((b) => <li key={b.id}><img src={b.cover} alt="" loading="lazy" /><Link to={`/admin/book/${b.id}`}><b>{b.title}</b><small>{b.author || 'Unknown author'} · {ago(b.at)}</small></Link><Badge v={b.state === 'ready' ? b.status : b.state} /></li>)}</ul> : <p className="muted">Nothing uploaded yet.</p>}</Card>
      <Card title="Recently published">{d.recentPublished.length ? <ul className="mini">{d.recentPublished.map((b) => <li key={b.id}><img src={b.cover} alt="" loading="lazy" /><Link to={`/admin/book/${b.id}`}><b>{b.title}</b><small>{b.author} · {ago(b.at)}</small></Link></li>)}</ul> : <p className="muted">No published books yet.</p>}</Card>
      {can('users.view') && <Card title="New users"><ul className="mini">{d.recentUsers.map((u) => <li key={u.id}><span className="avatar">{u.name[0]}</span><span className="grow"><b>{u.name}</b><small>{u.email} · {ago(u.created_at)}</small></span><span className="pill">{u.role}</span></li>)}</ul></Card>}
      <Card title="Quick actions"><div className="quick">{can('books.write') && <Link to="/admin/upload" className="btn"><Icon n="upload" size={18} />Upload a PDF</Link>}{can('library.manage') && <Link to="/admin/hero" className="btn"><Icon n="image" size={18} />Edit hero slider</Link>}{can('design.manage') && <Link to="/admin/design" className="btn"><Icon n="palette" size={18} />Branding & themes</Link>}{can('analytics.view') && <Link to="/admin/analytics" className="btn"><Icon n="chart" size={18} />Analytics</Link>}{can('system.manage') && <Link to="/admin/system" className="btn"><Icon n="database" size={18} />Backups</Link>}</div></Card>
    </div></Page>;
}

// ---------------- Books table ----------------
function Books() {
  const [f, setF] = useState(() => { const q = Object.fromEntries(new URLSearchParams(location.search)); return { q: q.q || '', status: q.status || '', category: '', author: '', language: '', sort: 'recent', offset: 0 }; });
  const dq = useDebounced(f.q); const [sel, setSel] = useState(new Set()); const [cats, setCats] = useState([]);
  useEffect(() => { api('/admin/categories').then(setCats).catch(() => {}); }, []);
  const key = JSON.stringify({ ...f, q: dq }); const [tick, setTick] = useState(0);
  const { data, error, loading, reload } = useAsync(() => { const p = new URLSearchParams({ q: dq, status: f.status, category: f.category, author: f.author, language: f.language, sort: f.sort, limit: 15, offset: f.offset }); for (const [k, v] of [...p]) if (!v) p.delete(k); return api('/admin/books?' + p); }, [key, tick]);
  useEffect(() => { const busy = data?.items?.some((b) => ['uploaded', 'processing', 'thumbnails', 'preparing'].includes(b.state)); if (!busy) return; const t = setTimeout(() => setTick((x) => x + 1), 2500); return () => clearTimeout(t); }, [data]);
  const set = (k, v) => { setF((x) => ({ ...x, [k]: v, offset: k === 'offset' ? v : 0 })); if (k !== 'offset') setSel(new Set()); };
  const items = data?.items || []; const all = items.length && items.every((b) => sel.has(b.id));
  const toggle = (id) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const bulk = async (action) => {
    const label = { publish: 'Publish', unpublish: 'Unpublish', archive: 'Archive', delete: 'Permanently delete', feature: 'Feature', unfeature: 'Unfeature' }[action];
    if (['delete', 'archive', 'unpublish'].includes(action) && !(await confirmDialog({ title: `${label} ${sel.size} book(s)?`, message: action === 'delete' ? 'This permanently removes the books, all versions, files, bookmarks and notes. This cannot be undone.' : 'Readers will no longer see these books on the shelves.', confirm: label, danger: action === 'delete' }))) return;
    const r = await act(() => api('/admin/bulk/books', { method: 'POST', body: { ids: [...sel], action } })); if (!r) return;
    toast(`${label}: ${r.ok} done${r.errors.length ? `, ${r.errors.length} skipped` : ''}`, { kind: r.errors.length ? 'info' : 'success' }); if (r.errors.length) toast(r.errors.slice(0, 3).join(' · '), { kind: 'error', ms: 9000 });
    setSel(new Set()); setTick((x) => x + 1);
  };
  const one = async (b, action) => { if (action === 'delete' && !(await confirmDialog({ title: `Delete “${b.title}”?`, message: 'This permanently removes the book and all of its versions. This cannot be undone.', confirm: 'Delete', danger: true }))) return; const ok = await act(() => api(action === 'delete' ? `/admin/books/${b.id}` : `/admin/books/${b.id}/${action}`, { method: action === 'delete' ? 'DELETE' : 'POST', body: {} }), 'Done'); if (ok) setTick((x) => x + 1); };
  return <Page title="Books" sub={data ? `${data.total} book${data.total === 1 ? '' : 's'}` : ''} actions={can('books.write') && <Link className="btn primary" to="/admin/upload"><Icon n="upload" size={18} />Upload</Link>}>
    <div className="ad-filters">
      <div className="search-in"><Icon n="search" size={18} /><input type="search" placeholder="Search title, author, tag…" value={f.q} onChange={(e) => set('q', e.target.value)} aria-label="Search books" /></div>
      <select value={f.status} onChange={(e) => set('status', e.target.value)} aria-label="Status"><option value="">All statuses</option><option value="published">Published</option><option value="draft">Draft</option><option value="archived">Archived</option></select>
      <select value={f.category} onChange={(e) => set('category', e.target.value)} aria-label="Category"><option value="">All categories</option>{cats.filter((c) => !c.parentId).map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}</select>
      <select value={f.author} onChange={(e) => set('author', e.target.value)} aria-label="Author"><option value="">All authors</option>{(data?.authors || []).map((a) => <option key={a}>{a}</option>)}</select>
      <select value={f.sort} onChange={(e) => set('sort', e.target.value)} aria-label="Sort"><option value="recent">Newest</option><option value="title">Title A–Z</option><option value="popular">Most viewed</option></select>
    </div>
    {sel.size > 0 && <div className="bulkbar" role="region" aria-label="Bulk actions"><b>{sel.size} selected</b>{can('books.publish') && <><button className="btn sm" onClick={() => bulk('publish')}>Publish</button><button className="btn sm" onClick={() => bulk('unpublish')}>Unpublish</button><button className="btn sm" onClick={() => bulk('archive')}>Archive</button></>}{can('books.write') && <><button className="btn sm" onClick={() => bulk('feature')}>Feature</button><button className="btn sm" onClick={() => bulk('unfeature')}>Unfeature</button></>}{can('books.delete') && <button className="btn sm danger" onClick={() => bulk('delete')}>Delete</button>}<button className="btn sm ghost" onClick={() => setSel(new Set())}>Clear</button></div>}
    {error ? <ErrorState error={error} retry={reload} /> : loading && !data ? <Skeleton h={260} r={16} /> : !items.length ? <Empty icon="book" title="No books match" action={can('books.write') && <Link className="btn primary" to="/admin/upload">Upload your first book</Link>}>Try clearing the filters, or upload a PDF.</Empty> :
      <div className="tbl-wrap"><table className="tbl"><thead><tr><th><input type="checkbox" aria-label="Select all" checked={!!all} onChange={() => setSel(all ? new Set() : new Set(items.map((b) => b.id)))} /></th><th>Book</th><th>Status</th><th className="hide-m">Category</th><th className="hide-m">Pages</th><th className="hide-m">Views</th><th className="hide-m">Updated</th><th /></tr></thead>
        <tbody>{items.map((b) => <tr key={b.id} className={sel.has(b.id) ? 'sel' : ''}><td><input type="checkbox" aria-label={`Select ${b.title}`} checked={sel.has(b.id)} onChange={() => toggle(b.id)} /></td>
          <td><Link to={`/admin/book/${b.id}`} className="bk-cell"><img src={b.cover} alt="" loading="lazy" /><span><b>{b.title}{b.featured ? ' ★' : ''}</b><small>{b.author || '—'}</small></span></Link></td>
          <td><Badge v={b.state !== 'ready' ? b.state : b.status} />{b.state === 'failed' && <small className="err" title={b.error}> {b.error?.slice(0, 40)}</small>}</td>
          <td className="hide-m">{b.category?.name || '—'}</td><td className="hide-m">{b.pages || '—'}</td><td className="hide-m">{b.views}</td><td className="hide-m">{fmtDate(b.updatedAt)}</td>
          <td className="row-act"><Link className="btn sm" to={`/admin/book/${b.id}`}>Edit</Link>{b.state === 'ready' && <Link className="btn sm ghost" to={`/read/${b.id}`} title="Open in reader">Preview</Link>}{can('books.publish') && b.state === 'ready' && (b.status === 'published' ? <button className="btn sm ghost" onClick={() => one(b, 'unpublish')}>Unpublish</button> : b.status === 'archived' ? <button className="btn sm ghost" onClick={() => one(b, 'restore')}>Restore</button> : <button className="btn sm primary" onClick={() => one(b, 'publish')}>Publish</button>)}</td></tr>)}</tbody></table></div>}
    {data && <Pagination total={data.total} limit={data.limit} offset={data.offset} onChange={(o) => set('offset', o)} />}
  </Page>;
}

// ---------------- Upload ----------------
const STEPS = ['uploading', 'uploaded', 'processing', 'thumbnails', 'preparing', 'ready'];
function UploadPage() {
  const [items, setItems] = useState([]); const [over, setOver] = useState(false); const input = useRef(null);
  const add = (files) => {
    const list = [...files].map((file) => ({ key: Math.random().toString(36).slice(2), file, state: /\.pdf$/i.test(file.name) ? 'uploading' : 'rejected', pct: 0, error: /\.pdf$/i.test(file.name) ? '' : 'Only PDF files are accepted.' }));
    setItems((x) => [...list, ...x]); list.filter((i) => i.state === 'uploading').forEach(send);
  };
  const patch = (key, p) => setItems((x) => x.map((i) => (i.key === key ? { ...i, ...p } : i)));
  const send = async (it) => {
    patch(it.key, { state: 'uploading', pct: 0, error: '' });
    try { const r = await upload(`/admin/books/upload?name=${encodeURIComponent(it.file.name)}`, it.file, { onProgress: (p) => patch(it.key, { pct: p }) }); patch(it.key, { state: 'uploaded', id: r.id, pages: r.pages, dup: r.duplicateOf, pct: 1 }); }
    catch (e) { patch(it.key, { state: 'error', error: e.message }); }
  };
  useEffect(() => { const t = setInterval(async () => { const live = items.filter((i) => i.id && !['ready', 'failed'].includes(i.state)); if (!live.length) return; for (const i of live) { try { const r = await api(`/admin/books/${i.id}`); const b = r.book; patch(i.key, { state: b.state, error: b.error, title: b.title, cover: b.cover, jobId: b.job?.id }); } catch {} } }, 1500); return () => clearInterval(t); }, [items]);
  const retry = async (i) => { if (i.state === 'error' || i.state === 'rejected') return send(i); if (await act(() => api(`/admin/jobs/${i.jobId}/retry`, { method: 'POST', body: {} }), 'Retrying…')) patch(i.key, { state: 'processing', error: '' }); };
  return <Page title="Upload books" sub="Upload a PDF, wait for processing, then customise and publish. Books stay private drafts until you publish them." narrow>
    <div className={'drop ' + (over ? 'over' : '')} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }} onClick={() => input.current.click()} role="button" tabIndex={0} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current.click()} aria-label="Choose PDF files to upload">
      <Icon n="upload" size={40} /><b>Drag & drop PDFs here</b><span>or click to browse · PDF only · multiple files allowed</span><input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} /></div>
    <ul className="uploads" aria-live="polite">{items.map((i) => { const st = i.state; const stepIdx = STEPS.indexOf(st);
      return <li key={i.key} className={'up ' + st}><div className="up-h"><Icon n="book" size={22} /><div className="grow"><b>{i.title || i.file.name}</b><small>{fmtBytes(i.file.size)}{i.pages ? ` · ${i.pages} pages` : ''}</small></div><Badge v={st === 'error' || st === 'rejected' ? 'failed' : st}>{st === 'error' ? 'Upload failed' : st === 'rejected' ? 'Rejected' : LABEL[st] || st}</Badge></div>
        {st === 'uploading' && <div className="upbar"><i style={{ width: Math.round(i.pct * 100) + '%' }} /><span>{Math.round(i.pct * 100)}%</span></div>}
        {stepIdx >= 1 && st !== 'ready' && st !== 'failed' && <div className="upbar indet"><i /></div>}
        {i.dup && <p className="warn-note"><Icon n="warn" size={16} /> This file is identical to “{i.dup.title}” (#{i.dup.id}). A new draft was still created — delete it if it’s a duplicate.</p>}
        {i.error && <p className="err">{i.error}</p>}
        <div className="row-act">{st === 'ready' && <><Link className="btn sm primary" to={`/admin/book/${i.id}`}>Customize & publish</Link><Link className="btn sm" to={`/read/${i.id}`}>Preview</Link></>}{(st === 'failed' || st === 'error' || st === 'rejected') && st !== 'rejected' && <button className="btn sm" onClick={() => retry(i)}>Retry</button>}{i.id && st !== 'ready' && <Link className="btn sm ghost" to={`/admin/book/${i.id}`}>Open draft</Link>}</div></li>; })}</ul>
    {!items.length && <p className="muted center">No uploads yet in this session. Processed books appear in <Link to="/admin/books">Books</Link>.</p>}
  </Page>;
}

function BookRequests() {
  const { data, loading, error, reload } = useAsync(() => api('/admin/book-requests'), []);
  if (loading) return <Page title="Book requests"><Skeleton h={180} /></Page>;
  if (error) return <Page title="Book requests"><ErrorState error={error} retry={reload} /></Page>;
  const items = data?.items || [];
  return <Page title="Book requests" sub="Requests submitted by readers.">
    {!items.length ? <Empty icon="book" title="No book requests yet">New reader requests will appear here.</Empty> :
      <div className="ad-card" style={{ display: 'grid', gap: 0 }}>
        {items.map((r) => <article key={r.id} style={{ padding: '16px 18px', borderBottom: '1px solid var(--ad-line, var(--line))' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div><b>{r.title}</b><div className="muted">by {r.author}{r.edition ? ' · ' + r.edition : ''}</div></div>
            <small className="muted">{new Date(r.created_at).toLocaleString()}</small>
          </div>
          {r.details && <p style={{ margin: '9px 0 0' }}>{r.details}</p>}
          <small className="muted" style={{ display: 'block', marginTop: 8 }}>Requested by {r.requester_name} · {r.requester_email}</small>
          <span className="pill" style={{ display: 'inline-flex', marginTop: 8 }}>{r.status}</span>
        </article>)}
      </div>}
  </Page>;
}
