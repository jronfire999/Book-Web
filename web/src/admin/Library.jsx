import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { toast } from '../store.js';
import { Link } from '../router.js';
import { Icon, Spinner, Skeleton, Empty, ErrorState, useAsync, confirmDialog, Modal, Switch, Field } from '../ui.jsx';
import { Page, Card, Badge, act, Sortable, ImageField, BookPicker } from './kit.jsx';

export default function Library({ page }) {
  return page === 'shelves' ? <Shelves /> : page === 'hero' ? <Hero /> : page === 'categories' ? <Categories /> : <Collections />;
}

// ---------- Shelves ----------
const RULES = [['featured', 'Featured books'], ['popular', 'Most viewed'], ['recent', 'Recently added'], ['category', 'A category'], ['continue', 'Continue reading (per user)'], ['recommended', 'Recommended'], ['collections', 'Collections & series']];
function Shelves() {
  const { data, error, loading, reload, setData } = useAsync(() => api('/admin/shelves'), []); const [edit, setEdit] = useState(null); const [cats, setCats] = useState([]);
  useEffect(() => { api('/admin/categories').then(setCats).catch(() => {}); }, []);
  if (error) return <ErrorState error={error} retry={reload} />;
  const reorder = async (a) => { setData(a); await act(() => api('/admin/shelves-order', { method: 'PUT', body: { ids: a.map((s) => s.id) } }), 'Order saved'); };
  const toggle = async (s, v) => { setData((d) => d.map((x) => (x.id === s.id ? { ...x, enabled: v } : x))); await act(() => api(`/admin/shelves/${s.id}`, { method: 'PATCH', body: { enabled: v } })); };
  const del = async (s) => { if (!(await confirmDialog({ title: `Delete shelf “${s.title}”?`, message: 'Books are not deleted — only the homepage section.', confirm: 'Delete', danger: true }))) return; if (await act(() => api(`/admin/shelves/${s.id}`, { method: 'DELETE' }), 'Shelf deleted')) reload(); };
  return <Page title="Shelves & homepage sections" sub="Drag to reorder how shelves appear on the homepage. Turn a shelf off to hide it without deleting it." actions={<button className="btn primary" onClick={() => setEdit({ new: true })}><Icon n="plus" size={18} />New shelf</button>}>
    {loading && !data ? <Skeleton h={300} r={16} /> : <Card><Sortable items={data} onReorder={reorder} render={(s) => <div className="row-line"><div className="grow"><b>{s.title}</b><small>{s.kind === 'manual' ? 'Manual shelf' : 'Automatic · ' + (RULES.find((r) => r[0] === s.rule.type)?.[1] || s.rule.type)} · {s.count} book{s.count === 1 ? '' : 's'}{s.visibility === 'users' ? ' · signed-in only' : ''}</small></div>
      <Switch checked={s.enabled} onChange={(v) => toggle(s, v)} label="" aria-label={`Show ${s.title}`} /><button className="btn sm" onClick={() => setEdit(s)}>Edit</button><button className="icon-btn sm" aria-label={`Delete ${s.title}`} onClick={() => del(s)}><Icon n="trash" size={17} /></button></div>} /></Card>}
    {edit && <ShelfEditor shelf={edit} cats={cats} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
  </Page>;
}
function ShelfEditor({ shelf, cats, onClose, onSaved }) {
  const isNew = !!shelf.new; const [f, setF] = useState(isNew ? { title: '', kind: 'manual', visibility: 'public', ordering: 'manual', description: '', rule: { type: 'featured' } } : { title: shelf.title, kind: shelf.kind, visibility: shelf.visibility, ordering: shelf.ordering, description: shelf.description || '', rule: shelf.rule });
  const [books, setBooks] = useState([]); const [loaded, setLoaded] = useState(isNew); const [pick, setPick] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { if (!isNew && shelf.kind === 'manual') api(`/admin/shelves/${shelf.id}`).then((r) => { setBooks(r.books); setLoaded(true); }); }, []);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    if (!f.title.trim()) return setErr('A title is required.'); setErr(''); setBusy(true);
    const ok = await act(async () => { let id = shelf.id; if (isNew) { const r = await api('/admin/shelves', { method: 'POST', body: f }); id = r.shelf.id; } else await api(`/admin/shelves/${id}`, { method: 'PATCH', body: f }); if (f.kind === 'manual') await api(`/admin/shelves/${id}/books`, { method: 'PUT', body: { bookIds: books.map((b) => b.id) } }); }, 'Shelf saved'); setBusy(false); if (ok) onSaved();
  };
  return <Modal title={isNew ? 'New shelf' : `Edit “${shelf.title}”`} wide onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save} disabled={busy}>{busy ? <Spinner size={16} /> : 'Save shelf'}</button></>}>
    <div className="cols2"><Field label="Title"><input value={f.title} onChange={(e) => set('title', e.target.value)} autoFocus /></Field><Field label="Who can see it"><select value={f.visibility} onChange={(e) => set('visibility', e.target.value)}><option value="public">Everyone</option><option value="users">Signed-in readers only</option></select></Field>
      <Field label="Type"><select value={f.kind} disabled={!isNew} onChange={(e) => set('kind', e.target.value)}><option value="manual">Manual — I choose the books</option><option value="auto">Automatic — rule based</option></select></Field>
      {f.kind === 'auto' ? <Field label="Rule"><select value={f.rule.type} onChange={(e) => set('rule', { ...f.rule, type: e.target.value })}>{RULES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field> : <Field label="Order"><select value={f.ordering} onChange={(e) => set('ordering', e.target.value)}><option value="manual">My order</option><option value="title">Title</option><option value="recent">Newest</option><option value="popular">Most viewed</option></select></Field>}
      {f.kind === 'auto' && f.rule.type === 'category' && <Field label="Category"><select value={f.rule.category || ''} onChange={(e) => set('rule', { ...f.rule, category: e.target.value })}><option value="">Choose…</option>{cats.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}</select></Field>}</div>
    <Field label="Description (optional)"><input value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
    {f.kind === 'manual' && <><div className="row-act" style={{ justifyContent: 'space-between', margin: '8px 0' }}><h4 style={{ margin: 0 }}>Books on this shelf ({books.length})</h4><button className="btn sm" onClick={() => setPick(true)}>Add / remove books</button></div>
      {!loaded ? <Skeleton h={80} /> : books.length ? <Sortable items={books} onReorder={setBooks} render={(b) => <div className="row-line"><img className="thumb" src={b.cover} alt="" /><div className="grow"><b>{b.title}</b><small>{b.author} · <Badge v={b.status} /></small></div><button className="icon-btn sm" aria-label={`Remove ${b.title}`} onClick={() => setBooks(books.filter((x) => x.id !== b.id))}><Icon n="close" size={16} /></button></div>} /> : <p className="muted">No books yet.</p>}
      <BookPicker open={pick} onClose={() => setPick(false)} selected={books.map((b) => b.id)} onDone={(ids, items) => setBooks((cur) => ids.map((id) => cur.find((b) => b.id === id) || items.find((b) => b.id === id)).filter(Boolean))} title="Choose books for this shelf" /></>}
    {err && <p className="err" role="alert">{err}</p>}</Modal>;
}

// ---------- Hero ----------
function Hero() {
  const { data, error, loading, reload, setData } = useAsync(() => api('/admin/hero'), []); const [edit, setEdit] = useState(null); const [hs, setHs] = useState(null); const [idx, setIdx] = useState(0);
  useEffect(() => { if (data && !hs) setHs(data.settings); }, [data]);
  if (error) return <ErrorState error={error} retry={reload} />; if (loading && !data) return <Page title="Hero slider"><Skeleton h={300} r={16} /></Page>;
  const slides = data.slides; const live = slides.filter((s) => s.enabled); const cur = live[idx % Math.max(1, live.length)];
  const reorder = async (a) => { setData((d) => ({ ...d, slides: a })); await act(() => api('/admin/hero-order', { method: 'PUT', body: { ids: a.map((s) => s.id) } }), 'Order saved'); };
  const toggle = async (s, v) => { await act(() => api(`/admin/hero/${s.id}`, { method: 'PATCH', body: { ...s, enabled: v } })); reload(); };
  const del = async (s) => { if (!(await confirmDialog({ title: 'Delete this slide?', confirm: 'Delete', danger: true }))) return; if (await act(() => api(`/admin/hero/${s.id}`, { method: 'DELETE' }), 'Slide deleted')) reload(); };
  const saveS = async () => { const r = await act(() => api('/admin/settings/homepage', { method: 'PUT', body: hs }), 'Slider settings saved'); if (r) reload(); };
  return <Page title="Hero slider" sub="The large banner at the top of the homepage. Slides can feature a book, a collection or a custom message." actions={<button className="btn primary" onClick={() => setEdit({ new: true })}><Icon n="plus" size={18} />New slide</button>}>
    <div className="split"><Card title="Slides"><Sortable items={slides} onReorder={reorder} render={(s) => <div className="row-line">{s.imageUrl ? <img className="thumb wide" src={s.imageUrl} alt="" /> : <span className="thumb wide ph"><Icon n="image" size={18} /></span>}<div className="grow"><b>{s.title || s.bookTitle || s.collectionName || 'Untitled slide'}</b><small>{s.kind}{s.bookTitle ? ` · ${s.bookTitle}` : ''}</small></div><Switch checked={s.enabled} onChange={(v) => toggle(s, v)} label="" aria-label="Show slide" /><button className="btn sm" onClick={() => setEdit(s)}>Edit</button><button className="icon-btn sm" aria-label="Delete slide" onClick={() => del(s)}><Icon n="trash" size={17} /></button></div>} />{!slides.length && <p className="muted">No slides. The homepage will show no banner.</p>}</Card>
      <div className="ad-stack"><Card title="Slider behaviour">{hs && <><Switch checked={hs.heroEnabled} onChange={(v) => setHs({ ...hs, heroEnabled: v })} label="Show hero slider on the homepage" /><Switch checked={hs.heroAutoplay} onChange={(v) => setHs({ ...hs, heroAutoplay: v })} label="Autoplay" hint="Always paused for visitors who prefer reduced motion" /><Field label={`Seconds per slide: ${(hs.heroInterval / 1000).toFixed(1)}`}><input type="range" min="3000" max="15000" step="500" value={hs.heroInterval} onChange={(e) => setHs({ ...hs, heroInterval: +e.target.value })} /></Field><button className="btn primary" onClick={saveS}>Save behaviour</button></>}</Card>
        <Card title="Preview" sub={live.length ? `Slide ${(idx % live.length) + 1} of ${live.length}` : ''} actions={live.length > 1 && <button className="btn sm" onClick={() => setIdx(idx + 1)}>Next</button>}>{cur ? <div className="hero-prev" style={cur.imageUrl ? { backgroundImage: `url(${cur.imageUrl})` } : undefined}><div><h4>{cur.title || cur.bookTitle || cur.collectionName}</h4><p>{cur.description}</p><span className="btn sm primary">{cur.btn1Label || 'Open'}</span></div></div> : <p className="muted">No active slides.</p>}</Card></div></div>
    {edit && <SlideEditor slide={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}</Page>;
}
function SlideEditor({ slide, onClose, onSaved }) {
  const isNew = !!slide.new; const [f, setF] = useState(isNew ? { kind: 'custom', title: '', description: '', image: '', btn1Label: '', btn1Url: '', btn2Label: '', btn2Url: '', enabled: true, bookId: null, collectionId: null } : { ...slide }); const [pick, setPick] = useState(false); const [cols, setCols] = useState([]); const [busy, setBusy] = useState(false); const [bt, setBt] = useState(slide.bookTitle || '');
  useEffect(() => { api('/admin/collections').then(setCols).catch(() => {}); }, []); const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => { setBusy(true); const ok = await act(() => api(isNew ? '/admin/hero' : `/admin/hero/${slide.id}`, { method: isNew ? 'POST' : 'PATCH', body: f }), 'Slide saved'); setBusy(false); if (ok) onSaved(); };
  return <Modal title={isNew ? 'New slide' : 'Edit slide'} wide onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? <Spinner size={16} /> : 'Save slide'}</button></>}>
    <div className="radio-row">{[['custom', 'Custom message'], ['book', 'Featured book'], ['collection', 'Collection / series']].map(([k, l]) => <label key={k} className={'chip ' + (f.kind === k ? 'on' : '')}><input type="radio" hidden name="sk" checked={f.kind === k} onChange={() => set('kind', k)} />{l}</label>)}</div>
    {f.kind === 'book' && <div className="row-act" style={{ margin: '12px 0' }}><button className="btn sm" onClick={() => setPick(true)}>{f.bookId ? 'Change book' : 'Choose book'}</button>{f.bookId && <span>{bt || `Book #${f.bookId}`}</span>}<BookPicker open={pick} single publishedOnly onClose={() => setPick(false)} selected={f.bookId ? [f.bookId] : []} onDone={(ids, items) => { set('bookId', ids[0] || null); setBt(items.find((b) => b.id === ids[0])?.title || ''); }} title="Choose a book" /></div>}
    {f.kind === 'collection' && <Field label="Collection"><select value={f.collectionId || ''} onChange={(e) => set('collectionId', +e.target.value || null)}><option value="">Choose…</option>{cols.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.kind})</option>)}</select></Field>}
    <Field label="Title" hint={f.kind !== 'custom' ? 'Leave blank to use the book / collection name' : ''}><input value={f.title} onChange={(e) => set('title', e.target.value)} /></Field><Field label="Description"><textarea rows="3" value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
    <ImageField label="Background image" value={f.image} onChange={(v) => set('image', v)} hint="Wide landscape images work best (about 1600×700)." />
    <div className="cols2"><Field label="Button 1 label"><input value={f.btn1Label} onChange={(e) => set('btn1Label', e.target.value)} /></Field><Field label="Button 1 link" hint="/path or https://…"><input value={f.btn1Url} onChange={(e) => set('btn1Url', e.target.value)} /></Field><Field label="Button 2 label"><input value={f.btn2Label} onChange={(e) => set('btn2Label', e.target.value)} /></Field><Field label="Button 2 link"><input value={f.btn2Url} onChange={(e) => set('btn2Url', e.target.value)} /></Field></div>
    <Switch checked={f.enabled !== false} onChange={(v) => set('enabled', v)} label="Slide is active" /></Modal>;
}

// ---------- Categories ----------
function Categories() {
  const { data, error, loading, reload } = useAsync(() => api('/admin/categories'), []); const [edit, setEdit] = useState(null);
  if (error) return <ErrorState error={error} retry={reload} />;
  const top = (data || []).filter((c) => !c.parentId);
  const del = async (c) => { if (!(await confirmDialog({ title: `Delete “${c.name}”?`, message: c.books ? `${c.books} book(s) use this category; they will become uncategorised.` : 'This category is not used by any book.', confirm: 'Delete', danger: true }))) return; if (await act(() => api(`/admin/categories/${c.id}`, { method: 'DELETE' }), 'Deleted')) reload(); };
  const reorder = async (a) => { await act(() => api('/admin/categories-order', { method: 'PUT', body: { ids: [...a.map((c) => c.id), ...(data || []).filter((c) => c.parentId).map((c) => c.id)] } })); reload(); };
  return <Page title="Categories" sub="Categories and subcategories used for browsing and filtering." actions={<button className="btn primary" onClick={() => setEdit({ new: true })}><Icon n="plus" size={18} />New category</button>}>
    {loading && !data ? <Skeleton h={240} r={16} /> : !top.length ? <Empty icon="list" title="No categories yet" /> : <Card><Sortable items={top} onReorder={reorder} render={(c) => <div><div className="row-line"><div className="grow"><b>{c.name}</b><small>/{c.slug} · {c.books} book(s)</small></div><button className="btn sm" onClick={() => setEdit(c)}>Edit</button><button className="btn sm ghost" onClick={() => setEdit({ new: true, parentId: c.id })}>+ Sub</button><button className="icon-btn sm" aria-label={`Delete ${c.name}`} onClick={() => del(c)}><Icon n="trash" size={17} /></button></div>
      {data.filter((s) => s.parentId === c.id).map((s) => <div key={s.id} className="row-line sub"><div className="grow">↳ {s.name}<small>{s.books} book(s)</small></div><button className="btn sm" onClick={() => setEdit(s)}>Edit</button><button className="icon-btn sm" aria-label={`Delete ${s.name}`} onClick={() => del(s)}><Icon n="trash" size={17} /></button></div>)}</div>} /></Card>}
    {edit && <CatEditor c={edit} tops={top} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}</Page>;
}
function CatEditor({ c, tops, onClose, onSaved }) {
  const isNew = !!c.new; const [f, setF] = useState({ name: c.name || '', slug: c.slug || '', description: c.description || '', image: c.image || '', parentId: c.parentId || '' }); const [busy, setBusy] = useState(false); const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => { setBusy(true); const body = { ...f, parentId: f.parentId || null }; if (!body.slug) delete body.slug; const ok = await act(() => api(isNew ? '/admin/categories' : `/admin/categories/${c.id}`, { method: isNew ? 'POST' : 'PATCH', body }), 'Saved'); setBusy(false); if (ok) onSaved(); };
  return <Modal title={isNew ? 'New category' : 'Edit category'} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>Save</button></>}>
    <Field label="Name"><input value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus /></Field><Field label="URL slug" hint="Letters, numbers and dashes. Leave blank to generate."><input value={f.slug} onChange={(e) => set('slug', e.target.value)} /></Field>
    <Field label="Parent category"><select value={f.parentId} onChange={(e) => set('parentId', e.target.value)}><option value="">— Top level —</option>{tops.filter((t) => t.id !== c.id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field><Field label="Description"><textarea rows="2" value={f.description} onChange={(e) => set('description', e.target.value)} /></Field><ImageField label="Image (optional)" value={f.image} onChange={(v) => set('image', v)} /></Modal>;
}

// ---------- Collections & series ----------
function Collections() {
  const { data, error, loading, reload } = useAsync(() => api('/admin/collections'), []); const [edit, setEdit] = useState(null);
  if (error) return <ErrorState error={error} retry={reload} />;
  const del = async (c) => { if (!(await confirmDialog({ title: `Delete “${c.name}”?`, message: 'Books are kept; only the grouping is removed.', confirm: 'Delete', danger: true }))) return; if (await act(() => api(`/admin/collections/${c.id}`, { method: 'DELETE' }), 'Deleted')) reload(); };
  const Group = ({ kind, title }) => <Card title={title}>{(data || []).filter((c) => c.kind === kind).map((c) => <div key={c.id} className="row-line"><div className="grow"><b>{c.name}</b><small>{c.count} book(s) · <Badge v={c.status === 'draft' ? 'draft' : 'published'} /></small></div><button className="btn sm" onClick={() => setEdit(c)}>Edit</button><button className="icon-btn sm" aria-label={`Delete ${c.name}`} onClick={() => del(c)}><Icon n="trash" size={17} /></button></div>)}{!(data || []).some((c) => c.kind === kind) && <p className="muted">None yet.</p>}</Card>;
  return <Page title="Collections & series" sub="A series is an ordered set (book 1, 2, 3…). A collection is a themed group." actions={<><button className="btn" onClick={() => setEdit({ new: true, kind: 'collection' })}>New collection</button><button className="btn primary" onClick={() => setEdit({ new: true, kind: 'series' })}>New series</button></>}>
    {loading && !data ? <Skeleton h={240} r={16} /> : <div className="grid2"><Group kind="series" title="Series" /><Group kind="collection" title="Collections" /></div>}
    {edit && <CollEditor c={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}</Page>;
}
function CollEditor({ c, onClose, onSaved }) {
  const isNew = !!c.new; const [f, setF] = useState({ name: c.name || '', kind: c.kind, description: c.description || '', cover: c.coverFile || '', banner: c.bannerFile || '', status: c.status || 'published' }); const [books, setBooks] = useState([]); const [loaded, setLoaded] = useState(isNew); const [pick, setPick] = useState(false); const [busy, setBusy] = useState(false); const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => { if (!isNew) api(`/admin/collections/${c.id}`).then((r) => { setBooks(r.books || []); setLoaded(true); }); }, []);
  const save = async () => { if (!f.name.trim()) return toast('A name is required', { kind: 'error' }); setBusy(true); const ok = await act(async () => { let id = c.id; if (isNew) id = (await api('/admin/collections', { method: 'POST', body: f })).id; else await api(`/admin/collections/${id}`, { method: 'PATCH', body: f }); await api(`/admin/collections/${id}/books`, { method: 'PUT', body: { bookIds: books.map((b) => b.id) } }); }, 'Saved'); setBusy(false); if (ok) onSaved(); };
  return <Modal title={isNew ? `New ${f.kind}` : `Edit ${f.kind}`} wide onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? <Spinner size={16} /> : 'Save'}</button></>}>
    <div className="cols2"><Field label="Name"><input value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus /></Field><Field label="Status"><select value={f.status} onChange={(e) => set('status', e.target.value)}><option value="published">Published</option><option value="draft">Draft (hidden)</option></select></Field></div>
    <Field label="Description"><textarea rows="3" value={f.description} onChange={(e) => set('description', e.target.value)} /></Field><div className="cols2"><ImageField label="Cover image" value={f.cover} onChange={(v) => set('cover', v)} /><ImageField label="Banner image" value={f.banner} onChange={(v) => set('banner', v)} /></div>
    <div className="row-act" style={{ justifyContent: 'space-between', margin: '8px 0' }}><h4 style={{ margin: 0 }}>{f.kind === 'series' ? 'Books in reading order' : 'Books'} ({books.length})</h4><button className="btn sm" onClick={() => setPick(true)}>Add / remove books</button></div>
    {!loaded ? <Skeleton h={80} /> : books.length ? <Sortable items={books} onReorder={setBooks} render={(b, i) => <div className="row-line"><span className="pill">{f.kind === 'series' ? `#${i + 1}` : i + 1}</span><img className="thumb" src={b.cover} alt="" /><div className="grow"><b>{b.title}</b><small>{b.author}</small></div><button className="icon-btn sm" aria-label={`Remove ${b.title}`} onClick={() => setBooks(books.filter((x) => x.id !== b.id))}><Icon n="close" size={16} /></button></div>} /> : <p className="muted">No books yet.</p>}
    <BookPicker open={pick} onClose={() => setPick(false)} selected={books.map((b) => b.id)} onDone={(ids, items) => setBooks((cur) => ids.map((id) => cur.find((b) => b.id === id) || items.find((b) => b.id === id)).filter(Boolean))} title="Choose books" /></Modal>;
}
