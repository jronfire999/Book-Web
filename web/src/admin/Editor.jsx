import { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { api, upload, fmtBytes, fmtDate, ago } from '../api.js';
import { can, toast } from '../store.js';
import { Link, navigate } from '../router.js';
import { Icon, Spinner, Skeleton, Empty, ErrorState, useAsync, confirmDialog, Modal, Switch, Field } from '../ui.jsx';
import { Page, Card, Badge, act, LABEL, ImageField, useDirty } from './kit.jsx';
const Reader = lazy(() => import('../reader/Reader.jsx'));
const TABS = [['info', 'Information'], ['cover', 'Cover'], ['reader', 'Reader & appearance'], ['elements', 'Interactive elements'], ['versions', 'PDF & versions'], ['publish', 'Publish']];
const BACKGROUNDS = ['walnut', 'slate', 'midnight', 'linen', 'paper', 'forest'];
const mergeCfg = (a, b) => ({ ...a, ...b, modes: { ...a.modes, ...(b?.modes || {}) }, controls: { ...a.controls, ...(b?.controls || {}) } });

export default function Editor({ id }) {
  const { data, error, loading, reload, setData } = useAsync(() => api(`/admin/books/${id}`), [id]);
  const [tab, setTab] = useState(() => location.hash.slice(1) || 'info');
  const [cats, setCats] = useState([]); const [dirty, setDirty] = useDirty();
  useEffect(() => { api('/admin/categories').then(setCats).catch(() => {}); }, []);
  useEffect(() => { history.replaceState(null, '', '#' + tab); }, [tab]);
  useEffect(() => { const b = data?.book; if (!b || !['uploaded', 'processing', 'thumbnails', 'preparing'].includes(b.state)) return; const t = setTimeout(reload, 2000); return () => clearTimeout(t); }, [data]);
  if (error) return <ErrorState error={error} retry={reload} />;
  if (loading && !data) return <Page title="Loading…"><Skeleton h={300} r={16} /></Page>;
  const b = data.book; const write = can('books.write'); const pub = can('books.publish');
  const refresh = (nb) => setData((d) => ({ ...d, book: nb || d.book }));
  const goTab = async (t) => { if (dirty && !(await confirmDialog({ title: 'Discard unsaved changes?', message: 'You have changes that haven’t been saved on this tab.', confirm: 'Discard', danger: true }))) return; setDirty(false); setTab(t); };
  const ready = b.state === 'ready';
  return <Page title={b.title} sub={<><Badge v={ready ? b.status : b.state} /> {b.author && <span> · {b.author}</span>} · {b.pages || '?'} pages · {b.language?.toUpperCase()}</>}
    actions={<><Link className="btn" to="/admin/books">← Books</Link>{ready && <Link className="btn" to={`/read/${b.id}`}>Preview in reader</Link>}</>}>
    {!ready && <div className={'banner ' + (b.state === 'failed' ? 'bad' : '')} role="status">{b.state === 'failed' ? <><Icon n="warn" size={18} /> Processing failed: {b.error || 'unknown error'}. This book stays a private draft. {write && b.job && <button className="btn sm" onClick={async () => { if (await act(() => api(`/admin/jobs/${b.job.id}/retry`, { method: 'POST', body: {} }), 'Retrying')) reload(); }}>Retry processing</button>}</> : <><Spinner size={16} /> {LABEL[b.state] || b.state}… you can edit details while this runs. Publishing unlocks when processing is ready.</>}</div>}
    <div className="ad-tabs" role="tablist">{TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => goTab(k)}>{l}</button>)}</div>
    {tab === 'info' && <InfoTab b={b} cats={cats} write={write} onSaved={reload} setDirty={setDirty} />}
    {tab === 'cover' && <CoverTab b={b} write={write} refresh={refresh} />}
    {tab === 'reader' && <ReaderTab b={b} write={write} onSaved={reload} setDirty={setDirty} />}
    {tab === 'elements' && <ElementsTab b={b} write={write} items={data.overlays} reload={reload} />}
    {tab === 'versions' && <VersionsTab b={b} write={write} versions={data.versions} jobs={data.jobs} reload={reload} />}
    {tab === 'publish' && <PublishTab b={b} pub={pub} write={write} reload={reload} refresh={refresh} />}
  </Page>;
}

function InfoTab({ b, cats, write, onSaved, setDirty }) {
  const init = () => ({ title: b.title, subtitle: b.subtitle || '', author: b.author || '', publisher: b.publisher || '', isbn: b.isbn || '', language: b.language || 'en', description: b.description || '', pubYear: b.pubYear || '', categoryId: b.categoryId || '', subcategoryId: b.subcategoryId || '', tags: (b.tags || []).join(', '), seriesName: b.seriesAdmin?.name || '', seriesNo: b.seriesAdmin?.no || '', featured: !!b.featured, downloadAllowed: b.downloadAllowed === null || b.downloadAllowed === undefined ? 'default' : b.downloadAllowed ? 'yes' : 'no' });
  const [f, setF] = useState(init); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setDirty(true); };
  const subs = cats.filter((c) => c.parentId && c.parentId === +f.categoryId);
  const save = async (e) => {
    e.preventDefault(); if (!f.title.trim()) return setErr('Title is required.'); setErr(''); setBusy(true);
    const ok = await act(() => api(`/admin/books/${b.id}`, { method: 'PATCH', body: { ...f, categoryId: f.categoryId || null, subcategoryId: f.subcategoryId || null, downloadAllowed: f.downloadAllowed === 'default' ? null : f.downloadAllowed === 'yes' } }), 'Saved'); setBusy(false);
    if (ok) { setDirty(false); onSaved(); }
  };
  return <form className="ad-form" onSubmit={save}><fieldset disabled={!write}>
    <Card title="Book information"><div className="cols2">
      <Field label="Title *"><input value={f.title} onChange={(e) => set('title', e.target.value)} required /></Field><Field label="Subtitle"><input value={f.subtitle} onChange={(e) => set('subtitle', e.target.value)} /></Field>
      <Field label="Author"><input value={f.author} onChange={(e) => set('author', e.target.value)} /></Field><Field label="Publisher"><input value={f.publisher} onChange={(e) => set('publisher', e.target.value)} /></Field>
      <Field label="Language"><select value={f.language} onChange={(e) => set('language', e.target.value)}>{[['en', 'English'], ['bn', 'Bengali (বাংলা)'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['ur', 'Urdu'], ['fr', 'French'], ['de', 'German'], ['es', 'Spanish']].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Published year"><input type="number" min="0" max="3000" value={f.pubYear} onChange={(e) => set('pubYear', e.target.value)} /></Field>
      <Field label="ISBN"><input value={f.isbn} onChange={(e) => set('isbn', e.target.value)} /></Field>
      <Field label="Tags" hint="Comma separated"><input value={f.tags} onChange={(e) => set('tags', e.target.value)} /></Field>
      <Field label="Category"><select value={f.categoryId} onChange={(e) => { set('categoryId', e.target.value); set('subcategoryId', ''); }}><option value="">— None —</option>{cats.filter((c) => !c.parentId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Subcategory"><select value={f.subcategoryId} onChange={(e) => set('subcategoryId', e.target.value)} disabled={!subs.length}><option value="">— None —</option>{subs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Series name" hint="Creates the series if it doesn’t exist yet"><input value={f.seriesName} onChange={(e) => set('seriesName', e.target.value)} /></Field><Field label="Number in series"><input type="number" min="1" value={f.seriesNo} onChange={(e) => set('seriesNo', e.target.value)} disabled={!f.seriesName} /></Field>
    </div><Field label="Description"><textarea rows="5" value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
      <div className="cols2"><Switch checked={f.featured} onChange={(v) => set('featured', v)} label="Featured book" hint="Shown on the Featured shelf" /><Field label="Offline download for this book"><select value={f.downloadAllowed} onChange={(e) => set('downloadAllowed', e.target.value)}><option value="default">Use library default</option><option value="yes">Allowed</option><option value="no">Not allowed</option></select></Field></div>
    </Card>{err && <p className="err" role="alert">{err}</p>}{write && <div className="savebar"><button className="btn primary" disabled={busy}>{busy ? <Spinner size={16} /> : 'Save information'}</button></div>}</fieldset></form>;
}

function CoverTab({ b, write, refresh }) {
  const [pos, setPos] = useState(b.coverPos); const [style, setStyle] = useState(b.coverStyle || 'hardcover'); const [mode, setMode] = useState(b.coverMode || 'auto'); const [spine, setSpine] = useState(b.spineColor || '#8a5a2b'); const input = useRef(null); const [busy, setBusy] = useState('');
  const send = async (kind, file) => { if (!file) return; setBusy(kind); try { const r = await upload(`/admin/books/${b.id}/cover?kind=${kind}`, file); if (r.book?.coverMode) setMode(r.book.coverMode); else if (kind === 'front') setMode('custom'); refresh(r.book); toast('Cover uploaded and selected', { kind: 'success' }); } catch (e) { toast(e.message, { kind: 'error' }); } finally { setBusy(''); } };
  const save = async () => { const r = await act(() => api(`/admin/books/${b.id}`, { method: 'PATCH', body: { coverPos: pos, coverStyle: style, coverMode: mode, spineColor: spine } }), 'Cover saved'); if (r) refresh({ ...b, coverPos: pos, coverStyle: style, coverMode: mode }); };
  const clear = async (kind) => { const r = await act(() => api(`/admin/books/${b.id}/cover?kind=${kind}`, { method: 'DELETE' }), 'Removed'); if (r) refresh(r.book); };
  const FileBtn = ({ kind, label }) => { const r = useRef(null); return <><input ref={r} hidden type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => send(kind, e.target.files[0])} /><button className="btn sm" disabled={!write || busy === kind} onClick={() => r.current.click()}>{busy === kind ? <Spinner size={14} /> : label}</button></>; };
  const src = mode === 'custom' && b.frontCover ? `/media/${b.frontCover}` : b.autoCover || b.cover;
  return <div className="split"><Card title="Cover customization" sub="The first page of your PDF is used automatically. Upload your own front cover for the shelf and book page.">
    <div className="radio-row">{[['auto', 'Automatic (PDF page 1)'], ['custom', 'Custom image']].map(([k, l]) => <label key={k} className={'chip ' + (mode === k ? 'on' : '')}><input type="radio" hidden name="cm" checked={mode === k} onChange={() => setMode(k)} />{l}</label>)}</div>
    <div className="row-act" style={{ margin: '12px 0' }}><FileBtn kind="front" label="Upload front cover" />{b.frontCover && <button className="btn sm ghost" disabled={!write} onClick={() => clear('front')}>Remove custom cover</button>}<FileBtn kind="back" label="Upload back cover" />{b.backCoverFile && <button className="btn sm ghost" disabled={!write} onClick={() => clear('back')}>Remove back</button>}<FileBtn kind="thumb" label="Upload thumbnail" /></div>
    <h4>Cover style</h4><div className="radio-row">{['hardcover', 'paperback', 'flat', 'embossed'].map((k) => <label key={k} className={'chip ' + (style === k ? 'on' : '')}><input type="radio" hidden name="cs" checked={style === k} onChange={() => setStyle(k)} />{k[0].toUpperCase() + k.slice(1)}</label>)}</div>
    <h4>Crop / position</h4><div className="cols2"><Field label={`Horizontal ${pos.x}%`}><input type="range" min="0" max="100" value={pos.x} onChange={(e) => setPos({ ...pos, x: +e.target.value })} /></Field><Field label={`Vertical ${pos.y}%`}><input type="range" min="0" max="100" value={pos.y} onChange={(e) => setPos({ ...pos, y: +e.target.value })} /></Field><Field label={`Zoom ${pos.zoom.toFixed(2)}×`}><input type="range" min="1" max="3" step="0.05" value={pos.zoom} onChange={(e) => setPos({ ...pos, zoom: +e.target.value })} /></Field><Field label="Spine colour"><input type="color" value={spine} onChange={(e) => setSpine(e.target.value)} /></Field></div>
    {write && <div className="savebar"><button className="btn primary" onClick={save} disabled={!!busy}>Save cover settings</button></div>}</Card>
    <Card title="Live preview"><div className="cover-prev"><div className={'cp ' + style}><span className="cp-spine" style={{ background: spine }} /><div className="cp-img"><img src={src} alt="Cover preview" style={{ objectPosition: `${pos.x}% ${pos.y}%`, transform: `scale(${pos.zoom})`, transformOrigin: `${pos.x}% ${pos.y}%` }} /></div></div></div></Card></div>;
}

function ReaderTab({ b, write, onSaved, setDirty }) {
  const [base, setBase] = useState(null); const [ov, setOv] = useState(b.readerConfig || {}); const [mode, setMode] = useState('flip'); const [dev, setDev] = useState('desktop'); const [busy, setBusy] = useState(false);
  useEffect(() => { api('/admin/settings').then((s) => setBase(s.reader)).catch(() => api(`/books/${b.id}/reader`).then((r) => setBase(r.config))); }, []);
  const cfg = useMemo(() => base && mergeCfg(base, ov), [base, ov]);
  const setO = (k, v) => { setOv((o) => ({ ...o, [k]: v })); setDirty(true); };
  const setCtl = (k, v) => { setOv((o) => ({ ...o, controls: { ...(o.controls || {}), [k]: v } })); setDirty(true); };
  const setMd = (k, v) => { setOv((o) => ({ ...o, modes: { ...(o.modes || {}), [k]: v } })); setDirty(true); };
  const reset = (k) => { setOv((o) => { const n = { ...o }; delete n[k]; return n; }); setDirty(true); };
  const save = async () => { setBusy(true); const ok = await act(() => api(`/admin/books/${b.id}`, { method: 'PATCH', body: { readerConfig: ov } }), 'Reader settings saved'); setBusy(false); if (ok) { setDirty(false); onSaved(); } };
  if (!cfg) return <Skeleton h={300} r={16} />;
  const Sel = ({ k, label, opts }) => <Field label={<>{label}{k in ov && <button type="button" className="lnk" onClick={() => reset(k)}> reset</button>}</>}><select value={cfg[k]} onChange={(e) => setO(k, e.target.value)}>{opts.map((o) => Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o[0].toUpperCase() + o.slice(1)}</option>)}</select></Field>;
  return <div className="split wide-r"><fieldset disabled={!write} className="ad-stack">
    <Card title="Appearance" sub="Overrides apply to this book only. Reset returns an option to the library default."><div className="cols2">
      <Sel k="defaultMode" label="Default mode" opts={[['flip', 'Double-page flip'], ['single', 'Single-page flip'], ['scroll', 'Continuous scroll']]} /><Sel k="pageEffect" label="Page turn effect" opts={[['curl', 'Realistic curl'], ['flat', 'Simple slide'], ['none', 'None']]} />
      <Sel k="background" label="Background" opts={BACKGROUNDS} /><Sel k="paper" label="Page colour" opts={['white', 'cream', 'sepia', 'dark']} /><Sel k="toolbar" label="Toolbar" opts={[['auto', 'Auto-hide'], ['always', 'Always visible'], ['hidden', 'Hidden']]} /><Sel k="pageNav" label="Page navigation" opts={[['arrows', 'Side arrows'], ['slider', 'Slider only'], ['both', 'Both']]} /></div>
      <div className="cols2"><Switch checked={cfg.pageShadow} onChange={(v) => setO('pageShadow', v)} label="Page shadow" /><Switch checked={cfg.pageNumbers} onChange={(v) => setO('pageNumbers', v)} label="Page numbers" /><Switch checked={cfg.sound} onChange={(v) => setO('sound', v)} label="Page-turn sound" /></div></Card>
    <Card title="Reading modes"><div className="cols2">{[['flip', 'Double-page flip'], ['single', 'Single-page flip'], ['scroll', 'Continuous scroll']].map(([k, l]) => <Switch key={k} checked={cfg.modes[k] !== false} onChange={(v) => setMd(k, v)} label={l} />)}</div></Card>
    <Card title="Reader controls" sub="Hide any tool readers shouldn’t see for this book."><div className="cols2">{Object.keys(cfg.controls).map((k) => <Switch key={k} checked={cfg.controls[k] !== false} onChange={(v) => setCtl(k, v)} label={k === 'pageNav' ? 'Page navigation' : k === 'toc' ? 'Table of contents' : k[0].toUpperCase() + k.slice(1)} />)}</div></Card>
    {write && <div className="savebar sticky"><button className="btn primary" onClick={save} disabled={busy}>{busy ? <Spinner size={16} /> : 'Save reader settings'}</button><button className="btn ghost" onClick={() => { setOv({}); setDirty(true); }}>Reset all to library defaults</button></div>}
  </fieldset>
    <Card title="Live preview" className="prev-card" actions={<div className="radio-row">{['flip', 'single', 'scroll'].map((m) => <button key={m} className={'chip ' + (mode === m ? 'on' : '')} onClick={() => setMode(m)}>{m}</button>)}<span className="sep" />{[['desktop', 'Desktop'], ['tablet', 'Tablet'], ['phone', 'Phone']].map(([k, l]) => <button key={k} className={'chip ' + (dev === k ? 'on' : '')} onClick={() => setDev(k)}>{l}</button>)}</div>}>
      {b.state === 'ready' ? <div className={'prev-frame ' + dev}><Suspense fallback={<div className="ad-center"><Spinner /></div>}><Reader key={mode + JSON.stringify(cfg.pageEffect)} id={b.id} embed configOverride={cfg} forceMode={mode} /></Suspense></div> : <Empty icon="info" title="Preview unavailable">The PDF must finish processing first.</Empty>}</Card></div>;
}

function ElementsTab({ b, write, items, reload }) {
  const [f, setF] = useState({ page: 1, type: 'link', x: 10, y: 10, w: 20, h: 8, url: '', text: '', target: 1 }); const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const add = async (e) => { e.preventDefault(); setBusy(true); const ok = await act(() => api(`/admin/books/${b.id}/overlays`, { method: 'POST', body: f }), 'Element added'); setBusy(false); if (ok) reload(); };
  const del = async (o) => { if (await act(() => api(`/admin/overlays/${o.id}`, { method: 'DELETE' }), 'Removed')) reload(); };
  const needUrl = ['link', 'image', 'video', 'audio'].includes(f.type);
  return <div className="split"><Card title="Add interactive element" sub="Stored separately from the PDF — your original file is never modified. Positions are percentages of the page."><form className="ad-form" onSubmit={add}><fieldset disabled={!write}>
    <div className="cols2"><Field label="Type"><select value={f.type} onChange={(e) => set('type', e.target.value)}><option value="link">Link (URL)</option><option value="pagelink">Go to page</option><option value="image">Image popup</option><option value="video">Video</option><option value="audio">Audio</option><option value="hotspot">Note hotspot</option></select></Field><Field label={`Page (1–${b.pages})`}><input type="number" min="1" max={b.pages} value={f.page} onChange={(e) => set('page', +e.target.value)} /></Field>
      {['x', 'y', 'w', 'h'].map((k) => <Field key={k} label={{ x: 'Left %', y: 'Top %', w: 'Width %', h: 'Height %' }[k]}><input type="number" min="0" max="100" step="0.5" value={f[k]} onChange={(e) => set(k, +e.target.value)} /></Field>)}</div>
    {needUrl && <Field label="Address (https://…)"><input value={f.url} onChange={(e) => set('url', e.target.value)} placeholder="https://" required /></Field>}
    {f.type === 'pagelink' && <Field label="Target page"><input type="number" min="1" max={b.pages} value={f.target} onChange={(e) => set('target', +e.target.value)} /></Field>}
    {['hotspot', 'image', 'link'].includes(f.type) && <Field label="Label / note text"><input value={f.text} onChange={(e) => set('text', e.target.value)} /></Field>}
    <button className="btn primary" disabled={busy}>{busy ? <Spinner size={16} /> : 'Add element'}</button></fieldset></form></Card>
    <Card title={`Elements (${items.length})`}>{items.length ? <ul className="mini">{items.map((o) => <li key={o.id}><span className="pill">p.{o.page}</span><span className="grow"><b>{o.type}</b><small>{o.url || o.text || (o.target ? `→ page ${o.target}` : '')} · {o.x}%, {o.y}% · {o.w}×{o.h}</small></span>{write && <button className="icon-btn sm" aria-label="Delete element" onClick={() => del(o)}><Icon n="trash" size={17} /></button>}</li>)}</ul> : <p className="muted">No interactive elements yet.</p>}</Card></div>;
}

function VersionsTab({ b, write, versions, jobs, reload }) {
  const input = useRef(null); const [pct, setPct] = useState(null); const [note, setNote] = useState('');
  const replace = async (file) => {
    if (!file) return; if (!(await confirmDialog({ title: 'Replace the PDF?', message: 'The current version is kept safely and stays live until the new one is processed successfully. If processing fails, nothing changes for readers.', confirm: 'Upload replacement' }))) return;
    setPct(0); try { const r = await upload(`/admin/books/${b.id}/replace-pdf?name=${encodeURIComponent(file.name)}&note=${encodeURIComponent(note)}`, file, { onProgress: setPct }); toast(`Version ${r.versionNo} uploaded — processing`, { kind: 'success' }); r.warnings.forEach((w) => toast(w, { kind: 'info', ms: 12000 })); reload(); } catch (e) { toast(e.message, { kind: 'error' }); } finally { setPct(null); }
  };
  const restore = async (v) => { if (!(await confirmDialog({ title: `Restore version ${v.version_no}?`, message: 'It becomes the live version. The current version is kept.', confirm: 'Restore' }))) return; const r = await act(() => api(`/admin/books/${b.id}/restore-version/${v.id}`, { method: 'POST', body: {} }), 'Version restored'); if (r) { (r.warnings || []).forEach((w) => toast(w, { ms: 12000 })); reload(); } };
  const ocr = async () => { if (await act(() => api(`/admin/books/${b.id}/ocr`, { method: 'POST', body: {} }), 'OCR started in the background')) reload(); };
  return <div className="split"><Card title="PDF versions" actions={write && <><input hidden ref={input} type="file" accept="application/pdf" onChange={(e) => { replace(e.target.files[0]); e.target.value = ''; }} /><button className="btn sm primary" onClick={() => input.current.click()} disabled={pct !== null}>{pct !== null ? `Uploading ${Math.round(pct * 100)}%` : 'Replace PDF'}</button></>}>
    {write && <Field label="Version note (optional)"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Corrected typos in chapter 3" /></Field>}
    <table className="tbl compact"><thead><tr><th>Version</th><th>File</th><th>Pages</th><th>Size</th><th>Added</th><th /></tr></thead><tbody>{versions.map((v) => <tr key={v.id}><td>v{v.version_no} {v.active && <Badge v="ready">Live</Badge>}</td><td>{v.original_name}<small className="block">{v.note}</small></td><td>{v.pages || '—'}</td><td>{fmtBytes(v.size)}</td><td>{ago(v.created_at)}</td><td>{write && !v.active && v.pages ? <button className="btn sm" onClick={() => restore(v)}>Restore</button> : null}</td></tr>)}</tbody></table></Card>
    <div className="ad-stack"><Card title="Processing"><p className="muted">{b.pageW && b.pageH ? `Page size ${Math.round(b.pageW)}×${Math.round(b.pageH)} pt · ` : ''}{b.isScanned ? 'Scanned PDF detected (little selectable text).' : 'Selectable text layer available.'}</p>{write && <button className="btn sm" onClick={ocr}>Run OCR for in-book search</button>}<ul className="mini jobs">{jobs.map((j) => <li key={j.id}><span className="grow"><b>{j.type}</b><small>{ago(j.created_at)}{j.error ? ' · ' + j.error.slice(0, 80) : ''}</small></span><Badge v={j.state} />{j.state === 'failed' && write && <button className="btn sm" onClick={async () => { if (await act(() => api(`/admin/jobs/${j.id}/retry`, { method: 'POST', body: {} }), 'Retrying')) reload(); }}>Retry</button>}</li>)}</ul></Card></div></div>;
}

function PublishTab({ b, pub, write, reload, refresh }) {
  const [shelves, setShelves] = useState([]); const [chosen, setChosen] = useState([]); const [busy, setBusy] = useState(false);
  useEffect(() => { if (can('library.manage')) api('/admin/shelves').then((s) => setShelves(s.filter((x) => x.kind === 'manual'))).catch(() => {}); }, []);
  const ready = b.state === 'ready'; const checks = [[!!b.title?.trim(), 'Title set'], [ready, 'Processing finished'], [!!b.author, 'Author set (recommended)'], [!!b.categoryId, 'Category chosen (recommended)'], [!!b.description, 'Description written (recommended)']];
  const run = async (action) => {
    if (['unpublish', 'archive'].includes(action) && !(await confirmDialog({ title: action === 'archive' ? 'Archive this book?' : 'Unpublish this book?', message: 'Readers will no longer see it. Reading progress and bookmarks are kept.', confirm: action === 'archive' ? 'Archive' : 'Unpublish' }))) return;
    setBusy(true); const r = await act(() => api(`/admin/books/${b.id}/${action}`, { method: 'POST', body: { shelfIds: chosen } }), action === 'publish' ? 'Published — it now appears on the homepage' : 'Done'); setBusy(false); if (r) { refresh(r.book); reload(); }
  };
  const del = async () => { if (!(await confirmDialog({ title: `Permanently delete “${b.title}”?`, message: 'All versions, files, bookmarks and notes for this book will be removed. This cannot be undone.', confirm: 'Delete forever', danger: true, type: 'DELETE' }))) return; if (await act(() => api(`/admin/books/${b.id}`, { method: 'DELETE' }), 'Deleted')) navigate('/admin/books'); };
  return <div className="split"><Card title="Publish" sub={`Current status: ${b.status}`}><ul className="checks">{checks.map(([ok, l], i) => <li key={i} className={ok ? 'ok' : i < 2 ? 'bad' : 'warn'}><Icon n={ok ? 'check' : 'warn'} size={16} />{l}</li>)}</ul>
    {pub && b.status !== 'published' && ready && shelves.length > 0 && <><h4>Also add to shelves</h4><div className="radio-row">{shelves.map((s) => <label key={s.id} className={'chip ' + (chosen.includes(s.id) ? 'on' : '')}><input type="checkbox" hidden checked={chosen.includes(s.id)} onChange={() => setChosen((c) => c.includes(s.id) ? c.filter((x) => x !== s.id) : [...c, s.id])} />{s.title}</label>)}</div><p className="muted">Automatic shelves (Recently Added, category shelves…) include it on their own.</p></>}
    <div className="row-act" style={{ marginTop: 16 }}>{pub && b.status !== 'published' && b.status !== 'archived' && <button className="btn primary" disabled={!ready || busy} onClick={() => run('publish')}>{busy ? <Spinner size={16} /> : 'Publish book'}</button>}{pub && b.status === 'published' && <button className="btn" onClick={() => run('unpublish')}>Unpublish</button>}{pub && b.status === 'archived' && <button className="btn" onClick={() => run('restore')}>Restore to draft</button>}{pub && b.status !== 'archived' && <button className="btn ghost" onClick={() => run('archive')}>Archive</button>}{write && <button className="btn ghost" onClick={() => run(b.featured ? 'unfeature' : 'feature')}>{b.featured ? 'Remove from Featured' : 'Mark as Featured'}</button>}{b.status === 'published' && <Link className="btn ghost" to={`/book/${b.id}`}>View public page</Link>}</div>
    {!pub && <p className="muted">Your role can’t publish. Ask an Admin to publish this book.</p>}</Card>
    {can('books.delete') && <Card title="Danger zone"><p className="muted">Deleting is permanent. Prefer Archive if you might need the book again.</p><button className="btn danger" onClick={del}>Delete book…</button></Card>}</div>;
}
