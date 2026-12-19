// The physical-library visuals: CSS-3D books standing on wooden planks inside bookcase units.
import { useEffect, useMemo, useRef, useState, memo } from 'react';
import { Link } from './router.js';
import { Icon, Skeleton } from './ui.jsx';
import { useStore, ubOf } from './store.js';
import { useDownloads } from './downloads.js';

const hash = (n) => { let h = (n * 2654435761) >>> 0; h ^= h >>> 15; return (h % 1000) / 1000; };
export function CoverImg({ book, className = '', eager }) {
  const [bad, setBad] = useState(false); const p = book.coverPos || { x: 50, y: 50, zoom: 1 };
  if (!book.cover || bad) return <div className={'cover-fallback ' + className} style={{ background: `linear-gradient(160deg, ${book.spine || '#6b3f2a'}, #1b120c)` }}><b>{book.title}</b><i>{book.author}</i></div>;
  return <img className={className} src={book.cover} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" draggable="false" onError={() => setBad(true)} style={{ objectPosition: `${p.x}% ${p.y}%`, transform: p.zoom > 1 ? `scale(${p.zoom})` : undefined, transformOrigin: `${p.x}% ${p.y}%` }} />;
}

export const Book3D = memo(function Book3D({ book, mode = 'covers', badge, progress, offline, onClick, to, eager, tag, size }) {
  const dl = useDownloads(); const isOff = offline ?? dl[book.id]?.state === 'done';
  const r = hash(book.id), ratio = Math.min(Math.max(book.ratio || 0.68, 0.5), 1.1);
  const lean = mode === 'spines' ? 0 : 0;
  const d = Math.round(Math.min(Math.max(12 + (book.pages || 80) / 6, 16), 40));
  const hv = 0.93 + r * 0.14;
  const common = { '--h-mul': hv, '--d': d + 'px', '--spine': book.spine || '#6b3f2a', '--ratio': ratio };
  const Tag = to ? Link : 'button';
  const props = to ? { to } : { type: 'button', onClick };
  const label = `${book.title}${book.author ? ', by ' + book.author : ''}${isOff ? ' (available offline)' : ''}`;
  const extras = <>
    {badge && <span className="bk-badge">{badge}</span>}
    {isOff && <span className="bk-off" title="Available offline"><Icon n="download" size={11} /></span>}
    {tag && <span className={'bk-tag ' + tag.cls}>{tag.label}</span>}
    {progress > 0 && <span className="bk-prog" aria-hidden="true"><i style={{ width: Math.min(100, progress * 100) + '%' }} /></span>}</>;
  if (mode === 'spines') {
    const w = Math.round(Math.min(Math.max(30 + (book.pages || 80) / 3.2, 36), 62));
    return <Tag {...props} className={`bk bk-spine-mode ${tag?.cls || ''}`} style={{ ...common, '--w': w + 'px', '--lean': (hash(book.id + 7) > 0.86 ? (hash(book.id + 3) - 0.5) * 8 : 0) + 'deg' }} aria-label={label} title={label}>
      <span className="spine-face"><span className="sp-band" /><span className="sp-title">{book.title}</span><span className="sp-author">{book.author}</span><span className="sp-band b2" /></span>{extras}<span className="bk-shadow" /></Tag>;
  }
  return <Tag {...props} className={`bk bk-covers cs-${book.coverStyle || 'hardcover'} ${tag?.cls || ''}`} style={{ ...common, ...(size ? { '--bw': size + 'px' } : {}), '--lean': lean + 'deg' }} aria-label={label} title={label}>
    <span className="b3d">
      <span className="face front"><CoverImg book={book} eager={eager} /><span className="gloss" /></span>
      <span className="face back" aria-hidden="true"><span className="back-copy"><b>{book.title}</b>{book.author && <i>{book.author}</i>}<p>{book.description || "মুক্তপাতা ডিজিটাল লাইব্রেরি"}</p><small>MUKTOPATA</small></span><span className="back-mark" /></span>
      <span className="face spine-side" />
      <span className="face pages-side" />
      <span className="face top-side" /><span className="face bottom-side" />
    </span>{extras}<span className="bk-shadow" /></Tag>;
});

// A boxed set / collection shown as a leaning stack on the shelf.
export function CollectionStack({ c }) {
  return <Link to={`/collection/${c.slug}`} className="bk bk-collection" style={{ '--spine': c.color }} aria-label={`${c.kind === 'series' ? 'Series' : 'Collection'}: ${c.name}, ${c.count} books`} title={c.name}>
    <span className="stack"><i /><i /><i /><span className="box">{c.cover ? <img src={c.cover} alt="" loading="lazy" /> : null}<b>{c.name}</b><em>{c.count} {c.kind === 'series' ? 'books · in order' : 'books'}</em></span></span><span className="bk-shadow" /></Link>;
}

export function useShelfStyle(override) { const pref = useStore((s) => s.prefs.shelfStyle); const dflt = useStore((s) => s.config?.homepage?.shelfStyle); return override || pref || dflt || 'covers'; }

export function ShelfRow({ children, loading, empty }) {
  const rail = useRef(null); const [st, setSt] = useState({ l: false, r: false });
  const upd = () => { const el = rail.current; if (!el) return; setSt({ l: el.scrollLeft > 8, r: el.scrollLeft + el.clientWidth < el.scrollWidth - 8 }); };
  useEffect(() => { upd(); const el = rail.current; if (!el) return; const ro = new ResizeObserver(upd); ro.observe(el); return () => ro.disconnect(); }, [children, loading]);
  const go = (dir) => rail.current?.scrollBy({ left: dir * rail.current.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return <div className={`unit ${st.l ? 'can-l' : ''} ${st.r ? 'can-r' : ''}`}>
    <div className="rail" ref={rail} onScroll={upd} tabIndex={-1}>
      <div className="row">{loading ? Array.from({ length: 9 }, (_, i) => <span key={i} className="bk-ghost" style={{ '--h-mul': 0.94 + (i % 4) * 0.04 }}><Skeleton w="100%" h="100%" r={4} /></span>) : empty ? <div className="shelf-empty">{empty}</div> : children}</div>
    </div>
    <button className="arrow l" aria-label="Scroll shelf left" onClick={() => go(-1)} tabIndex={st.l ? 0 : -1}><Icon n="left" size={22} /></button>
    <button className="arrow r" aria-label="Scroll shelf right" onClick={() => go(1)} tabIndex={st.r ? 0 : -1}><Icon n="right" size={22} /></button>
    <div className="plank" aria-hidden="true"><i /></div>
  </div>;
}

export function BookShelf({ shelf, loading, style: styleOverride, tagFor }) {
  const mode = useShelfStyle(styleOverride); const ub = useStore((s) => s.ub);
  const isContinue = shelf?.type === 'continue';
  const items = shelf?.books || []; const cols = shelf?.collections || [];
  const empty = shelf?.needsLogin ? <><b>Sign in to pick up where you left off.</b><span>Your in-progress books will line up right here.</span></> : !items.length && !cols.length ? <><b>This shelf is empty for now.</b><span>New books will appear here as soon as they’re published.</span></> : null;
  return <section className={`case ${shelf?.featured ? 'featured' : ''}`} aria-labelledby={shelf ? 'sh-' + shelf.slug : undefined}>
    <header className="plaque"><div><h2 id={shelf ? 'sh-' + shelf.slug : undefined}>{shelf?.title || <Skeleton w={180} h={26} />}</h2>{shelf?.description && <p>{shelf.description}</p>}</div>
      {shelf && !shelf.needsLogin && shelf.total > 0 && <Link className="viewall" to={`/shelf/${shelf.slug}`}>View All <span className="count">{shelf.total}</span> <Icon n="right" size={14} /></Link>}</header>
    <ShelfRow loading={loading} empty={empty}>
      {cols.map((c) => <CollectionStack key={'c' + c.id} c={c} />)}
      {items.map((b, i) => { const u = ub[b.id]; const prog = isContinue && u?.page && b.pages ? u.page / b.pages : b.progressPage && b.pages ? b.progressPage / b.pages : 0;
        return <Book3D key={b.id} book={b} mode={mode} to={`/book/${b.id}`} progress={prog} eager={i < 4} tag={tagFor?.(b)} badge={shelf?.type === 'recent' && Date.now() - b.added < 4 * 86400000 ? 'NEW' : null} />; })}
    </ShelfRow>
  </section>;
}

// Wrapped rows of shelves for "View All" / lists / search: each row is its own plank.
export function Bookcase({ books, style: styleOverride, tagFor, empty, perRow, numbered, loading }) {
  const mode = useShelfStyle(styleOverride); const ref = useRef(null); const [n, setN] = useState(6);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const calc = () => { const cs = getComputedStyle(el); const bw = parseFloat(cs.getPropertyValue('--bw')) || 120; const gap = parseFloat(cs.getPropertyValue('--gap')) || 18; const cell = mode === 'spines' ? 62 + gap : bw + 24 + gap; setN(perRow || Math.max(2, Math.floor((el.clientWidth - 40) / cell))); };
    calc(); const ro = new ResizeObserver(calc); ro.observe(el); return () => ro.disconnect();
  }, [mode, perRow]);
  const rows = useMemo(() => { const r = []; for (let i = 0; i < books.length; i += n) r.push(books.slice(i, i + n)); return r; }, [books, n]);
  if (loading) return <div className="bookcase" ref={ref}><div className="unit"><div className="rail"><div className="row">{Array.from({ length: 8 }, (_, i) => <span key={i} className="bk-ghost" style={{ '--h-mul': 0.95 + (i % 3) * 0.04 }}><Skeleton w="100%" h="100%" r={4} /></span>)}</div></div><div className="plank"><i /></div></div></div>;
  if (!books.length) return <div className="bookcase" ref={ref}><div className="unit"><div className="rail"><div className="row"><div className="shelf-empty">{empty || <b>Nothing here yet.</b>}</div></div></div><div className="plank"><i /></div></div></div>;
  return <div className="bookcase" ref={ref}>{rows.map((row, ri) => <div className="unit static" key={ri}><div className="rail"><div className="row">
    {row.map((b, i) => <Book3D key={b.id} book={b} mode={mode} to={`/book/${b.id}`} tag={tagFor?.(b)} badge={numbered ? '#' + (b.no ?? ri * n + i + 1) : null} eager={ri === 0} />)}</div></div><div className="plank"><i /></div></div>)}</div>;
}
