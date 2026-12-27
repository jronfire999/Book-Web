import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { navigate, Link } from '../router.js';
import { api, fmtBytes } from '../api.js';
import { kv } from '../idb.js';
import { useStore, setProgress, addReadTime, addBookmark, removeBookmark, saveNote, removeNote, setFlag, toast, setState, ubOf, requireUser } from '../store.js';
import { useDownloads, localPdfUrl, offlineMeta, startDownload } from '../downloads.js';
import { Icon, Spinner, useEscape, Empty } from '../ui.jsx';
import { openPdf, pageText, outline } from './pdf.js';
import { FlipBook, PageView, spreadCount, spreadOfPage, leftPage, rightPage } from './Flip.jsx';
import { ScrollView } from './Scroll.jsx';

const DEFAULT_CFG = { defaultMode: 'flip', modes: { flip: true, single: true, scroll: true }, mobileMode: 'single', pageEffect: 'curl', background: 'walnut', backgroundColor: '', backgroundImage: '', pageShadow: true, paper: 'white', pageNumbers: true, toolbar: 'auto', pageNav: 'arrows', defaultZoom: 1, sound: true, fullscreen: true, controls: { download: false, print: false, share: true, fullscreen: true, search: true, zoom: true, bookmarks: true, pageNav: true, sound: true, toc: true, notes: true } };

// synthesised paper-rustle (no audio asset needed, works offline)
let actx;
function pageSound() {
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume();
    const len = actx.sampleRate * 0.32, buf = actx.createBuffer(1, len, actx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) { const t = i / len; d[i] = (Math.random() * 2 - 1) * Math.pow(Math.sin(Math.PI * t), 1.4) * (0.55 + 0.45 * Math.random()) * (1 - t * 0.6); }
    const src = actx.createBufferSource(); src.buffer = buf; const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.7; f.frequency.setValueAtTime(2400, actx.currentTime); f.frequency.exponentialRampToValueAtTime(900, actx.currentTime + 0.3);
    const g = actx.createGain(); g.gain.value = 0.22; src.connect(f).connect(g).connect(actx.destination); src.start();
  } catch {}
}

export default function Reader({ id, q = {}, embed = false, configOverride, forceMode }) {
  const { online, user } = useStore((s) => ({ online: s.online, user: s.user })); const ub = useStore((s) => ubOf(s, id)); const allMarks = useStore((s) => s.marks); const allNotes = useStore((s) => s.notes); const dls = useDownloads();
  const [load, setLoad] = useState({ state: 'loading', error: null, info: null, pdf: null, local: false, pct: 0 });
  const [page, setPage] = useState(1); const [mode, setMode] = useState(null); const [zoom, setZoom] = useState(1); const [panel, setPanel] = useState(null); const [ui, setUi] = useState(true);
  const [size, setSize] = useState({ w: 0, h: 0 }); const [sound, setSound] = useState(() => localStorage.getItem('lib.rsound') !== '0'); const [toc, setToc] = useState(null); const [term, setTerm] = useState('');
  const stage = useRef(null), flip = useRef(null), root = useRef(null), jump = useRef(null); const pageRef = useRef(1); pageRef.current = page; const startPage = useRef(null);

  // ---- load document: local copy first (works offline), else network ----
  useEffect(() => {
    let dead = false, url = null; setLoad({ state: 'loading', error: null, info: null, pdf: null, local: false, pct: 0 });
    (async () => {
      const d = dls[id]; const hasLocal = d?.state === 'done'; let info = null;
      if (hasLocal && d.revoked) throw Object.assign(new Error('This book is no longer available in the library, so the offline copy can’t be opened. You can remove it from My Downloads.'), { code: 'revoked' });
      if (navigator.onLine) { try { info = await api(`/books/${id}/reader`); if (hasLocal) kv.set('reader:' + id, info); } catch (e) { if (!hasLocal || e.status === 401 || e.status === 403 || e.status === 404) throw e; } }
      if (!info && hasLocal) info = (await kv.get('reader:' + id)) || { book: await offlineMeta(id), config: DEFAULT_CFG, overlays: [], download: { ok: false }, version: { pages: d.meta?.pages } };
      if (!info) throw Object.assign(new Error('This book isn’t downloaded, so it can’t be opened offline.'), { status: 0 });
      let local = false;
      if (hasLocal && (!navigator.onLine || !info.version || info.version.id === d.version)) { url = await localPdfUrl(id); local = !!url; }
      if (!url) url = info.pdf; if (!url) throw new Error('This book can’t be opened right now.');
      const pdf = await openPdf(url, { onProgress: (l, t) => !dead && setLoad((s) => ({ ...s, pct: t ? l / t : 0 })) });
      if (dead) return; if (info.preview && !embed) toast('Preview — this book isn’t published yet.', { kind: 'info' });
      setLoad({ state: 'ready', error: null, info, pdf, local, pct: 1 });
    })().catch((error) => !dead && setLoad({ state: 'error', error, info: null, pdf: null }));
    return () => { dead = true; if (url?.startsWith('blob:')) URL.revokeObjectURL(url); };
  }, [id, online && !dls[id] ? 'on' : 'x', dls[id]?.state === 'done', dls[id]?.revoked]);

  const info = load.info, pdf = load.pdf; const cfg = useMemo(() => ({ ...DEFAULT_CFG, ...(configOverride || info?.config || {}), controls: { ...DEFAULT_CFG.controls, ...((configOverride || info?.config)?.controls || {}) } }), [info, configOverride]);
  const N = pdf?.numPages || 0; const C = cfg.controls;

  // ---- stage size & responsive mode ----
  useEffect(() => { const el = stage.current; if (!el) return; const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight })); ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight }); return () => ro.disconnect(); }, [load.state, ui]);
  const portraitPhone = size.w < 700 || size.w < size.h * 0.85;
  useEffect(() => {
    if (!pdf || mode || !size.w) return; const allowed = Object.keys(cfg.modes).filter((k) => cfg.modes[k] !== false); let m = forceMode || localStorage.getItem('lib.rmode'); if (!allowed.includes(m)) m = portraitPhone ? cfg.mobileMode : cfg.defaultMode; if (!allowed.includes(m)) m = allowed[0] || 'scroll'; setMode(m);
  }, [pdf, size.w > 0]);
  useEffect(() => { if (pdf) setZoom(cfg.defaultZoom || 1); }, [pdf]);
  const ratio = pdf?.ratio || 0.7; const padX = ui ? 36 : 12, padY = 24;
  const aw = Math.max(120, size.w - padX * 2), ah = Math.max(120, size.h - padY * 2);
  const canDouble = mode === 'flip' && aw >= 520 && aw / ah > ratio * 1.25;
  const fitW = canDouble ? Math.min(aw / 2, ah * ratio) : Math.min(aw, ah * ratio); const pw = Math.round(fitW * zoom), ph = Math.round((fitW / ratio) * zoom);

  // ---- resume position ----
  useEffect(() => {
    if (!pdf || startPage.current !== null) return; const p = +q.page || (embed ? 1 : ub.page) || 1; const start = clampPage(p, N); startPage.current = start; setPage(start);
  }, [pdf]);
  function clampPage(p, n) { return Math.max(1, Math.min(n, p || 1)); }
  const index = canDouble ? spreadOfPage(page, true) : page - 1; const count = spreadCount(N, canDouble);
  const firstOfSpread = (s) => (canDouble ? (s === 0 ? 1 : 2 * s) : s + 1);
  const onIndex = useCallback((s) => setPage(firstOfSpread(s)), [canDouble]);
  const shown = canDouble ? [leftPage(index, N, true), rightPage(index, N, true)].filter(Boolean) : [page];
  useEffect(() => { if (canDouble) { const s = spreadOfPage(page, true); const f = firstOfSpread(s); if (f !== page) setPage(f); } }, [canDouble]);

  const gotoPage = useCallback((p) => { p = clampPage(p, N); setPage(canDouble ? firstOfSpread(spreadOfPage(p, true)) : p); jump.current?.(p); }, [N, canDouble]);
  const next = () => (mode === 'scroll' ? gotoPage(Math.min(N, page + 1)) : flip.current?.next()); const prev = () => (mode === 'scroll' ? gotoPage(Math.max(1, page - 1)) : flip.current?.prev());
  const changeMode = (m) => { setMode(m); if (!embed) localStorage.setItem('lib.rmode', m); };

  // ---- persistence: progress, reading time ----
  useEffect(() => { if (!pdf || embed || !user) return; const t = setTimeout(() => setProgress(id, Math.max(...shown)), 1200); return () => clearTimeout(t); }, [page, pdf, canDouble]);
  useEffect(() => { if (pdf && !embed && user && Math.max(...shown) >= N && N > 1 && !ub.done) { toast('You’ve reached the end. Finished this book?', { action: { label: 'Mark completed', run: () => setFlag(id, 'done', true) }, ms: 9000 }); } }, [page, pdf]);
  useEffect(() => {
    if (!pdf || embed || !user) return; let secs = 0, last = Date.now(); const tick = setInterval(() => { if (document.visibilityState === 'visible') secs += 1; if (secs >= 30) { addReadTime(id, secs); secs = 0; } }, 1000);
    const flushT = () => { if (secs) { addReadTime(id, secs); secs = 0; } }; addEventListener('pagehide', flushT); return () => { clearInterval(tick); removeEventListener('pagehide', flushT); flushT(); };
  }, [pdf, user?.id]);

  // ---- keyboard ----
  useEffect(() => {
    const h = (e) => {
      if (/input|textarea|select/i.test(e.target.tagName)) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && mode !== 'scroll')) { e.preventDefault(); next(); } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); prev(); }
      else if (e.key === 'Home') gotoPage(1); else if (e.key === 'End') gotoPage(N);
      else if ((e.key === '+' || e.key === '=') && C.zoom) setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2))); else if (e.key === '-' && C.zoom) setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)));
      else if (e.key === 'f' && C.fullscreen) toggleFs(); else if (e.key === 'b' && C.bookmarks) toggleMark(); else if (e.key === 'h') setUi((v) => !v); else if (e.key === '/' && C.search) { e.preventDefault(); setPanel('search'); }
    };
    addEventListener('keydown', h); return () => removeEventListener('keydown', h);
  }, [mode, page, N, canDouble, C, allMarks]);
  useEscape(() => setPanel(null), !!panel);

  const toggleFs = () => { const el = root.current; if (!document.fullscreenEnabled) return; document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.(); };
  const marks = allMarks.filter((m) => m.bookId === id); const notes = allNotes.filter((n) => n.bookId === id);
  const marked = marks.find((m) => shown.includes(m.page));
  const toggleMark = () => { if (embed) return; if (marked) { removeBookmark(marked); toast('Bookmark removed'); } else addBookmark(id, page, `Page ${page}`).then((m) => m && toast(`Bookmarked page ${page}`, { kind: 'success' })); };
  const print = async () => { try { const r = await fetch(info.pdf, { credentials: 'same-origin' }); const b = await r.blob(); const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0'; f.src = URL.createObjectURL(b); document.body.appendChild(f); f.onload = () => { f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }; } catch { toast('Printing failed.', { kind: 'error' }); } };
  useEffect(() => { if (panel === 'toc' && toc === null && pdf) outline(pdf).then(setToc).catch(() => setToc([])); }, [panel, pdf]);
  useEffect(() => { if (pdf && toc === null && C.toc) outline(pdf).then(setToc).catch(() => setToc([])); }, [pdf]);

  // ---- render ----
  if (load.state === 'loading') return <div className="reader-root loading" ref={root}><div className="rd-center"><Spinner size={38} /><p>{load.pct ? `Opening book… ${Math.round(load.pct * 100)}%` : 'Opening book…'}</p></div></div>;
  if (load.state === 'error') {
    const e = load.error; return <div className="reader-root loading"><div className="rd-center"><Empty icon={e.status === 0 ? 'cloudoff' : e.status === 401 || e.status === 403 ? 'lock' : 'warn'} title={e.status === 401 ? 'Sign in to read this book' : e.status === 0 || e.code === 'revoked' ? 'Can’t open this book' : e.status === 403 ? 'You don’t have access' : 'This book couldn’t be opened'}
      action={<div style={{ display: 'flex', gap: 8 }}>{e.status === 401 && <button className="btn primary" onClick={() => setState({ authOpen: 'login' })}>Sign in</button>}{!embed && <Link className="btn" to={e.status === 0 ? '/me/downloads' : `/book/${id}`}>{e.status === 0 ? 'My Downloads' : 'Back to book'}</Link>}</div>}>{e.message}</Empty></div></div>;
  }
  const book = info.book; const bg = cfg.backgroundImage ? { backgroundImage: `url(${cfg.backgroundImage})`, backgroundSize: 'cover' } : cfg.backgroundColor ? { background: cfg.backgroundColor } : null;
  const label = canDouble && shown.length === 2 ? `${shown[0]}–${shown[1]}` : String(page);
  const pct = N > 1 ? (Math.max(...shown) - 1) / (N - 1) : 1;
  const Btn = ({ icon, label, on, onClick, hide, dis }) => hide ? null : <button className={'rb ' + (on ? 'on' : '')} aria-label={label} title={label} aria-pressed={on === undefined ? undefined : !!on} disabled={dis} onClick={onClick}><Icon n={icon} size={20} /></button>;
  return <div className={`reader-root env-${cfg.background} paper-${cfg.paper} tb-${cfg.toolbar} ${ui ? '' : 'noui'} ${embed ? 'embed' : ''}`} ref={root} style={bg}>
    {ui && <header className="rd-top"><div className="l">{!embed && <button className="rb" aria-label="Back to library" title="Back to library" onClick={() => (history.length > 1 ? history.back() : navigate(`/book/${id}`))}><Icon n="left" size={20} /></button>}<div className="ttl"><b>{book.title}</b>{book.author && <span>{book.author}</span>}{load.local && <span className="pill"><Icon n="download" size={11} />offline copy</span>}{info.preview && <span className="pill">Preview</span>}</div></div>
      <div className="r"><Btn icon="search" label="Search inside book (/)" on={panel === 'search'} onClick={() => setPanel(panel === 'search' ? null : 'search')} hide={!C.search} />
        <Btn icon="toc" label="Table of contents" on={panel === 'toc'} onClick={() => setPanel(panel === 'toc' ? null : 'toc')} hide={!C.toc} /><Btn icon="bookmark" label={marked ? 'Remove bookmark (B)' : 'Bookmark this page (B)'} on={!!marked} onClick={toggleMark} hide={!C.bookmarks} />
        <Btn icon="note" label="Bookmarks and notes" on={panel === 'marks'} onClick={() => setPanel(panel === 'marks' ? null : 'marks')} hide={!C.bookmarks && !C.notes} />
        <details className="more"><summary className="rb" aria-label="More options"><Icon n="dots" size={20} /></summary><div className="more-menu">
          {C.print && <button onClick={print}><Icon n="print" size={16} />Print</button>}{C.download && !embed && <a href={`/api/books/${id}/pdf?dl=1&save=1`}><Icon n="download" size={16} />Download PDF</a>}
          {!embed && info.download?.ok && !dls[id] && <button onClick={() => startDownload({ ...book, size: book.pdfSize }, { download: info.download, book })}><Icon n="download" size={16} />Download for offline</button>}
          <button onClick={() => setUi(false)}><Icon n="eye" size={16} />Hide controls (H)</button>{!embed && <Link to={`/book/${id}`}><Icon n="info" size={16} />Book details</Link>}</div></details></div></header>}
    <div className="rd-stage" ref={stage} style={{ overflow: zoom > 1.02 && mode !== 'scroll' ? 'auto' : 'hidden' }} onClick={(e) => { if (e.detail === 1 && e.target === e.currentTarget && !ui) setUi(true); }}>
      {mode && size.w > 0 && (mode === 'scroll' ? <ScrollView pdf={pdf} N={N} pw={Math.round(Math.min(size.w - 24, (size.h - 20) * ratio * 1.1, 980) * zoom)} ratio={ratio} page={page} onPage={(p) => { pageRef.current = p; setPage(p); }} overlays={info.overlays} notes={notes} jump={jump} term={term} onGoto={gotoPage} />
        : <div className="book-wrap" style={{ minWidth: (canDouble ? 2 : 1) * pw + 40, minHeight: ph + 30 }}><FlipBook key={canDouble ? 'd' : 's'} ref={flip} pdf={pdf} N={N} pw={pw} ph={ph} double={canDouble} index={index} onIndex={onIndex} effect={cfg.pageEffect} shadow={cfg.pageShadow} dragEnabled={zoom <= 1.05} onSound={sound && C.sound ? pageSound : undefined} overlays={info.overlays} notes={notes} onGoto={gotoPage} term={term} onBoundary={(d) => d > 0 && toast('This is the last page.')} /></div>)}
      {mode !== 'scroll' && cfg.pageNav === 'arrows' && C.pageNav && <><button className="nav-arrow l" aria-label="Previous page" onClick={prev} disabled={index <= 0}><Icon n="left" size={26} /></button><button className="nav-arrow r" aria-label="Next page" onClick={next} disabled={index >= count - 1}><Icon n="right" size={26} /></button></>}
      {!ui && <button className="show-ui" aria-label="Show controls" onClick={() => setUi(true)}><Icon n="menu" size={18} /></button>}
    </div>
    {panel && <aside className="rd-panel" role="dialog" aria-label={panel}><header><div className="tabs sm">{[['toc', 'Contents', C.toc], ['search', 'Search', C.search], ['marks', 'Saved', C.bookmarks || C.notes]].filter((x) => x[2]).map(([k, l]) => <button key={k} className={panel === k ? 'on' : ''} onClick={() => setPanel(k)}>{l}</button>)}</div><button className="rb" aria-label="Close panel" onClick={() => setPanel(null)}><Icon n="close" size={18} /></button></header>
      <div className="pbody">{panel === 'toc' && <Toc toc={toc} page={page} go={(p) => { gotoPage(p); if (size.w < 800) setPanel(null); }} />}
        {panel === 'search' && <SearchPanel pdf={pdf} N={N} go={(p, t) => { setTerm(t); gotoPage(p); if (size.w < 800) setPanel(null); }} onClear={() => setTerm('')} scanned={book.scanned} />}
        {panel === 'marks' && <Saved id={id} marks={marks} notes={notes} page={page} go={gotoPage} showNotes={C.notes} embed={embed} />}</div></aside>}
    {ui && <footer className="rd-bot">
      <div className="prog-line"><input type="range" min={1} max={Math.max(1, N)} value={Math.max(...shown)} aria-label="Reading progress — drag to jump to a page" onChange={(e) => gotoPage(+e.target.value)} style={{ '--pct': pct * 100 + '%' }} /></div>
      <div className="bar"><div className="g"><Btn icon="left" label="Previous page" onClick={prev} hide={!C.pageNav} dis={mode === 'scroll' ? page <= 1 : index <= 0} />
        <form className="pg-in" onSubmit={(e) => { e.preventDefault(); gotoPage(+e.currentTarget.elements.p.value); }}><input name="p" key={label} defaultValue={label} aria-label="Go to page" inputMode="numeric" size={label.length + 1} /> <span>/ {N}</span></form>
        <Btn icon="right" label="Next page" onClick={next} hide={!C.pageNav} dis={mode === 'scroll' ? page >= N : index >= count - 1} /></div>
        <div className="g">{C.zoom && <><Btn icon="zoomout" label="Zoom out (−)" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))} dis={zoom <= 0.5} /><button className="zl" onClick={() => setZoom(1)} aria-label="Reset zoom">{Math.round(zoom * 100)}%</button><Btn icon="zoomin" label="Zoom in (+)" onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))} dis={zoom >= 3} /></>}</div>
        <div className="g"><div className="modes" role="group" aria-label="Reading mode">{[['flip', 'book', 'Book — realistic page flip'], ['single', 'note', 'Single page'], ['scroll', 'list', 'Continuous scroll']].filter(([k]) => cfg.modes[k] !== false).map(([k, ic, l]) => <button key={k} className={'rb ' + (mode === k ? 'on' : '')} aria-pressed={mode === k} aria-label={l} title={l} onClick={() => changeMode(k)}><Icon n={ic} size={19} /></button>)}</div>
          <Btn icon={sound ? 'sound' : 'mute'} label={sound ? 'Page sound on' : 'Page sound off'} on={sound} onClick={() => { setSound(!sound); localStorage.setItem('lib.rsound', sound ? '0' : '1'); }} hide={!C.sound || mode === 'scroll'} />
          <Btn icon="fullscreen" label="Fullscreen (F)" onClick={toggleFs} hide={!C.fullscreen || !document.fullscreenEnabled} /><Btn icon="eye" label="Hide controls (H)" onClick={() => setUi(false)} /></div></div>
      {mode === 'flip' && !canDouble && <div className="hint">Showing one page — this screen is too narrow for a two-page spread.</div>}</footer>}
    {!ui && cfg.pageNumbers && <div className="num-badge">{label} / {N}</div>}
    {ui && cfg.pageNumbers === false ? null : null}
  </div>;
}

function Toc({ toc, go, page }) {
  if (toc === null) return <div className="rd-center"><Spinner /></div>;
  if (!toc.length) return <p className="muted-p">This PDF has no built-in table of contents (bookmarks). Use search or the page slider to navigate.</p>;
  return <ul className="toc">{toc.map((t, i) => <li key={i} style={{ paddingLeft: t.depth * 16 }}><button onClick={() => go(t.page)}><span>{t.title}</span><em>{t.page}</em></button></li>)}</ul>;
}
function SearchPanel({ pdf, N, go, onClear, scanned }) {
  const [q, setQ] = useState(''); const [res, setRes] = useState([]); const [prog, setProg] = useState(null); const run = useRef(0);
  const search = async (e) => {
    e?.preventDefault(); const term = q.trim(); const my = ++run.current; setRes([]); if (term.length < 2) { onClear(); return; }
    const out = []; const lo = term.toLocaleLowerCase();
    for (let p = 1; p <= N; p++) {
      if (my !== run.current) return; setProg(p / N); const t = await pageText(pdf, p); const i = t.toLocaleLowerCase().indexOf(lo);
      if (i >= 0) { let c = 0, j = i; while (j >= 0 && c < 20) { c++; j = t.toLocaleLowerCase().indexOf(lo, j + lo.length); } const s = Math.max(0, i - 40); out.push({ page: p, snippet: (s ? '…' : '') + t.slice(s, i + term.length + 70).replace(/\s+/g, ' '), n: c, term }); setRes([...out]); }
    }
    setProg(null); if (!out.length) setRes(null);
  };
  return <div><form onSubmit={search} className="search-box" style={{ marginBottom: 12 }}><input type="search" value={q} autoFocus onChange={(e) => setQ(e.target.value)} placeholder="Search words or phrases" aria-label="Search inside this book" style={{ flex: 1 }} /><button className="icon-btn" aria-label="Search"><Icon n="search" /></button></form>
    {scanned && <div className="note" style={{ marginBottom: 10 }}>This looks like a scanned book, so it has little or no searchable text. An administrator can run OCR to enable full search.</div>}
    {prog !== null && <div className="prog"><i style={{ width: prog * 100 + '%' }} /></div>}
    {res === null ? <p className="muted-p">No matches for “{q}”.</p> : <ul className="toc">{res.map((r) => <li key={r.page}><button onClick={() => go(r.page, r.term)}><span>{r.snippet}</span><em>p. {r.page}{r.n > 1 ? ` · ${r.n}×` : ''}</em></button></li>)}</ul>}</div>;
}
function Saved({ id, marks, notes, page, go, showNotes, embed }) {
  const [text, setText] = useState(''); const user = useStore((s) => s.user);
  const exportNotes = () => {
    const rows = [...notes].filter((n) => !n.deleted).sort((a, b) => a.page - b.page);
    if (!rows.length) return;
    const content = rows.map((n) => [`Page ${n.page}`, n.quote ? `Highlight: “${n.quote}”` : '', n.text || ''].filter(Boolean).join('\\n')).join('\\n\\n---\\n\\n');
    const blob = new Blob([`Muktopata — Reading Notes\\n\\n${content}\\n`], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `muktopata-notes-${id}.txt`; a.click(); URL.revokeObjectURL(url);
  };
  const add = async () => { const quote = window.getSelection()?.toString().trim().slice(0, 600) || ''; if (!text.trim() && !quote) return; await saveNote(id, page, text.trim(), quote); setText(''); toast('Note saved', { kind: 'success' }); };
  if (embed) return <p className="muted-p">Bookmarks and notes are disabled in previews.</p>;
  if (!user) return <Empty icon="user" title="Sign in to save bookmarks and notes" action={<button className="btn primary" onClick={() => setState({ authOpen: 'login' })}>Sign in</button>} />;
  return <div><h4 className="ph">Bookmarks</h4>{!marks.length ? <p className="muted-p">No bookmarks yet. Press <kbd>B</kbd> or tap the bookmark icon.</p> : <ul className="toc">{[...marks].sort((a, b) => a.page - b.page).map((m) => <li key={m.id}><button onClick={() => go(m.page)}><span>{m.label || `Page ${m.page}`}</span><em>p. {m.page}</em></button><button className="x" aria-label="Delete bookmark" onClick={() => removeBookmark(m)}><Icon n="trash" size={15} /></button></li>)}</ul>}
    {showNotes && <><div className="ph-row"><h4 className="ph">Highlights & notes</h4>{notes.length > 0 && <button className="btn sm" type="button" onClick={exportNotes}>Export notes</button>}</div><div className="note-form"><textarea placeholder={`Add a note on page ${page}. Select text on the page first to save it as a highlight with your note.`} value={text} onChange={(e) => setText(e.target.value)} rows={3} /><button className="btn sm primary" onClick={add}>Save note</button></div>
      <ul className="toc notes">{[...notes].sort((a, b) => a.page - b.page).map((n) => <li key={n.id}><button onClick={() => go(n.page)}>{n.quote && <blockquote>{n.quote}</blockquote>}<span>{n.text}</span><em>p. {n.page}</em></button><button className="x" aria-label="Delete note" onClick={() => removeNote(n)}><Icon n="trash" size={15} /></button></li>)}</ul></>}</div>;
}
