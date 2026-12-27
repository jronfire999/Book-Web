import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, navigate } from './router.js';
import { api, fmtBytes, fmtDate, fmtDur, ago, ApiError } from './api.js';
import { useStore, getState, setState, setFlag, ubOf, THEMES, setTheme, effectiveTheme, setPref, syncNow, requireUser, toast, logout } from './store.js';
import { Icon, Spinner, Skeleton, Empty, ErrorState, Switch, useAsync, useDebounced, Modal, useEscape, confirmDialog, Field } from './ui.jsx';
import { BookShelf, Bookcase, Book3D, ShelfRow, CoverImg, CollectionStack } from './Shelf.jsx';
import { useDownloads, startDownload, pauseDownload, resumeDownload, cancelDownload, removeDownload, storageInfo, downloadedBooks, startUpdate, offlineMeta } from './downloads.js';
import { usePwa, pwaStatus, install, instructions, platform, isStandalone } from './pwa.js';
import { idb } from './idb.js';

export const NotFound = () => <div className="wrap page"><Empty icon="search" title="This page isn’t on our shelves" action={<Link className="btn primary" to="/">Back to the library</Link>}>The link may be old, or the book may have been moved.</Empty></div>;
const Title = ({ children, sub, right }) => <div className="page-title"><div><h1>{children}</h1>{sub && <p>{sub}</p>}</div>{right}</div>;

/* ---------- offline helpers ---------- */
function useOfflineBooks() {
  const dl = useDownloads(); const [list, set] = useState([]);
  useEffect(() => { downloadedBooks().then((l) => set(l.filter((b) => dl[b.id]?.state === 'done'))); }, [dl]);
  return list;
}

/* ---------- Hero ---------- */
function Hero({ hero }) {
  const slides = hero.slides; const [i, setI] = useState(0); const [paused, setPaused] = useState(false); const [user, setUser] = useState(false); const touch = useRef(null);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce';
  const n = slides.length; const go = (d) => { setI((x) => (x + d + n) % n); setUser(true); };
  useEffect(() => { if (!hero.autoplay || paused || user || reduce || n < 2) return; const t = setTimeout(() => setI((x) => (x + 1) % n), Math.max(2500, hero.interval || 6500)); return () => clearTimeout(t); }, [i, paused, user, hero.autoplay, hero.interval, n, reduce]);
  if (!n) return null;
  return <section className="hero wrap-none" aria-roledescription="carousel" aria-label="Featured" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
    onTouchStart={(e) => (touch.current = e.touches[0].clientX)} onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - touch.current; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); }}
    onKeyDown={(e) => { if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); }}>
    {slides.map((s, k) => { const art = s.book || null; const bg = s.image || s.book?.cover || s.collection?.cover;
      return <article key={s.id} className={`slide ${k === i ? 'on' : ''} ${s.image ? 'has-img' : ''}`} style={{ '--sl-bg': bg ? `url(${bg})` : (s.gradient || 'linear-gradient(120deg,#162d35,#18283d 55%,#3a2540)') }} aria-hidden={k !== i} role="group" aria-roledescription="slide" aria-label={`${k + 1} of ${n}`}>
        <div><div className="eyebrow">{s.kind === 'book' ? 'Featured book' : s.kind === 'collection' ? 'Featured collection' : 'From the library'}</div><h2>{s.title}</h2>
          {art?.author && <div className="by">by {art.author}</div>}<p className="d">{s.description}</p>
          <div className="cta">{s.btn1 && <Link className="btn primary lg" to={s.btn1.url} tabIndex={k === i ? 0 : -1}>{s.btn1.label}</Link>}{s.btn2 && <Link className="btn ghost lg" to={s.btn2.url} tabIndex={k === i ? 0 : -1}>{s.btn2.label}</Link>}</div></div>
        {art && <div className="art"><Book3D book={art} to={`/book/${art.id}`} eager={k === 0} /></div>}{s.visual && <div className={`hero-visual ${s.visual}`} aria-hidden="true"><div className="hero-visual-glow" /><div className="hero-visual-book book-back"><span>{s.visualLabel || 'মুক্তপাতা'}</span></div><div className="hero-visual-book book-front"><span className="visual-mark">✦</span><b>{s.visualTitle || 'জ্ঞান'}</b><small>{s.visualCaption || 'READ · DISCOVER · GROW'}</small></div><div className="hero-visual-orbit orbit-one" /><div className="hero-visual-orbit orbit-two" /></div>}
      </article>; })}
    {n > 1 && <><button className="hero-arrow l" aria-label="Previous slide" onClick={() => go(-1)}><Icon n="left" /></button><button className="hero-arrow r" aria-label="Next slide" onClick={() => go(1)}><Icon n="right" /></button>
      <div className="hero-nav" role="tablist" aria-label="Choose slide">{slides.map((s, k) => <button key={s.id} role="tab" aria-selected={k === i} aria-label={`Slide ${k + 1}`} className={k === i ? 'on' : ''} onClick={() => { setI(k); setUser(true); }} />)}</div></>}
  </section>;
}
export { Hero };

const DEFAULT_HERO_SLIDES = [
  { id: 'muktopata-welcome-01', kind: 'custom', title: 'বইয়ের পাতায় খুলে যাক নতুন দিগন্ত', description: 'বাংলা ও বিশ্বের বই—আপনার প্রিয় পাঠের ঠিকানা এখন এক জায়গায়। খুঁজে নিন, আবিষ্কার করুন, আর শুরু করুন নতুন এক পাঠযাত্রা।', btn1: { label: 'লাইব্রেরি ঘুরে দেখুন', url: '/library' }, btn2: { label: 'বই খুঁজুন', url: '/library' }, enabled: true, visual: 'visual-discovery', visualTitle: 'আবিষ্কার', visualLabel: 'মুক্তপাতা', visualCaption: 'A WORLD OF BOOKS', gradient: 'linear-gradient(118deg,#142e35 0%,#1c3540 48%,#46314a 100%)' },
  { id: 'muktopata-welcome-02', kind: 'custom', title: 'আপনার পরবর্তী প্রিয় বইটি অপেক্ষায়', description: 'নতুন লেখক, নতুন ভাবনা, আর অসংখ্য গল্পের ভেতর থেকে বেছে নিন আপনার পরের বই। পছন্দের বই না পেলে আমাদের জানান।', btn1: { label: 'বইয়ের অনুরোধ দিন', url: '/request' }, btn2: { label: 'লাইব্রেরি দেখুন', url: '/library' }, enabled: true, visual: 'visual-stories', visualTitle: 'গল্প', visualLabel: 'STORIES', visualCaption: 'FIND YOUR NEXT READ', gradient: 'linear-gradient(118deg,#34243a 0%,#55334a 48%,#263b4c 100%)' },
  { id: 'muktopata-welcome-03', kind: 'custom', title: 'যেখানেই থাকুন, পড়া থাকুক সঙ্গে', description: 'নিজের গতিতে পড়ুন, প্রিয় বই সংরক্ষণ করুন, আর সুবিধামতো অফলাইনে পড়ার জন্য বই ডাউনলোড করে রাখুন।', btn1: { label: 'পড়া শুরু করুন', url: '/library' }, btn2: { label: 'ডাউনলোড দেখুন', url: '/me/downloads' }, enabled: true, visual: 'visual-reading', visualTitle: 'পড়ুন', visualLabel: 'READ ANYWHERE', visualCaption: 'YOUR LIBRARY · YOUR WAY', gradient: 'linear-gradient(118deg,#172b42 0%,#244c57 52%,#665039 100%)' }
];
/* ---------- Home ---------- */
export function InstallPromo() {
  const pwa = usePwa(); const st = pwaStatus(pwa); const config = useStore((s) => s.config);
  if (config?.offline?.pwaEnabled === false || st === 'installed' || !config?.homepage?.showInstallBanner) return null;
  return <section className="install-sec" aria-label="Install the app"><div><h3>Take the library with you</h3><p>Install মুক্তপাতা as an app, then download books to read offline. Bookmarks and progress sync when you’re back online.</p></div>
    <button className="btn primary lg" onClick={() => (st === 'available' ? install() : setState({ installOpen: true }))}><Icon n="install" />{st === 'requested' ? 'Waiting for your choice…' : 'Install app'}</button></section>;
}
export function Home() {
  const { online, user, config } = useStore((s) => ({ online: s.online, user: s.user, config: s.config }));
  const { data, loading, error, reload } = useAsync(() => (online ? api('/home') : Promise.resolve(null)), [online, user?.id]);
  const off = useOfflineBooks(); const ub = useStore((s) => s.ub); const hp = config?.homepage;
  const recommendations = useAsync(() => user && online ? api('/me/recommendations') : Promise.resolve(null), [user?.id, online]);
  if (!online || (error && error.status === 0)) {
    const cont = off.filter((b) => ub[b.id]?.page && !ub[b.id]?.done);
    return <div className="wrap page"><Title sub="You’re offline — here are the books saved on this device.">Offline library</Title>
      <div className="shelves"><BookShelf shelf={{ slug: 'cont', title: 'Continue Reading', type: 'continue', books: cont, total: 0 }} />
        <BookShelf shelf={{ slug: 'off', title: 'Downloaded on this device', books: off, total: 0, description: 'Everything else in the library needs an internet connection.' }} />
        {!off.length && <Empty icon="download" title="No downloaded books yet">Next time you’re online, open a book and tap “Download for offline”.</Empty>}</div></div>;
  }
  if (error) return <div className="wrap page"><ErrorState error={error} retry={reload} /></div>;
  return <div className="wrap">
    {loading ? <div className="hero" style={{ background: 'var(--panel)' }}><Skeleton w="100%" h="100%" r={0} /></div> : <Hero hero={{ ...(data.hero || {}), enabled: true, autoplay: true, interval: data.hero?.interval || 6500, slides: [...(data.hero?.slides || []), ...DEFAULT_HERO_SLIDES.filter((fallback) => !(data.hero?.slides || []).some((slide) => slide.id === fallback.id))] }} />}
    {hp?.promoEnabled && hp.promoText && <div className="promo"><span>{hp.promoText}</span>{hp.promoLink && <Link className="btn sm primary" to={hp.promoLink}>Learn more</Link>}</div>}
    <div className="shelves">{user && recommendations.data?.items?.length > 0 && <BookShelf shelf={{ slug: 'personal-recommendations', title: 'Recommended for you', description: 'Based on the books you have been reading.', books: recommendations.data.items, total: recommendations.data.items.length }} />}{loading ? Array.from({ length: 3 }, (_, k) => <BookShelf key={k} loading />) : data.shelves.map((s) => <BookShelf key={s.id} shelf={s} />)}
      {!loading && <InstallPromo />}</div></div>;
}

/* ---------- Book details ---------- */
const needsDetail = (b) => b && b.pdfSize !== undefined;
export function BookPage({ id }) {
  const { online, user } = useStore((s) => ({ online: s.online, user: s.user })); const ub = useStore((s) => ubOf(s, id)); const dls = useDownloads(); const d = dls[id];
  const { data, loading, error, reload } = useAsync(async () => { if (!navigator.onLine) { const m = await offlineMeta(id); if (m) return { offline: true, book: m, download: { ok: false }, canRead: true, series: null, related: [] }; throw new ApiError(0, 'This book isn’t downloaded, so it can’t be opened offline.'); } return api('/books/' + id); }, [id, online]);
  useEffect(() => { if (data && !data.offline) api(`/books/${id}/view`, { method: 'POST', body: {} }).catch(() => {}); }, [data?.book?.id]);
  if (loading) return <div className="wrap page"><div className="bookpage"><Skeleton w="100%" h={380} r={12} /><div><Skeleton w="70%" h={40} /><br /><br /><Skeleton w="40%" h={20} /><br /><br /><Skeleton w="100%" h={140} /></div></div></div>;
  if (error) return <div className="wrap page"><ErrorState error={error} retry={reload} /><div style={{ textAlign: 'center' }}><Link to="/" className="btn">Back to library</Link></div></div>;
  const b = data.book, series = data.series, pct = b.pages ? Math.min(1, (ub.page || 0) / b.pages) : 0;
  const started = ub.page > 0 && !ub.done; const offlineOK = d?.state === 'done'; const canDownload = data.download?.ok;
  return <div className="wrap page">
    <nav className="crumbs" aria-label="Breadcrumb"><Link to="/">Library</Link><Icon n="right" size={12} />{b.category && <><Link to={`/shelf/${b.category.slug}`}>{b.category.name}</Link><Icon n="right" size={12} /></>}<span>{b.title}</span></nav>
    <div className="bookpage">
      <div className="bigcover"><Book3D book={b} eager offline={offlineOK} /></div>
      <div className="bookinfo">
        <h1>{b.title}</h1>{b.subtitle && <div className="sub">{b.subtitle}</div>}
        <div className="au">by <b style={{ color: 'var(--accent)' }}>{b.author || 'Unknown author'}</b></div>
        <div className="meta">{b.category && <span className="chip">{b.category.name}</span>}{b.subcategory && <span className="chip">{b.subcategory.name}</span>}<span className="chip">{b.language}</span>{b.series && <span className="chip on">{b.series.name} · Book {b.series.no}</span>}{offlineOK && <span className="chip"><Icon n="download" size={13} />Offline</span>}{(b.tags || []).slice(0, 4).map((t) => <span key={t} className="chip">#{t}</span>)}</div>
        <div className="actions">
          {data.canRead ? <Link className="btn primary lg" to={`/read/${b.id}`}><Icon n="book" />{started ? 'Continue Reading' : 'Start Reading'}</Link> : <button className="btn primary lg" onClick={() => setState({ authOpen: 'login' })}><Icon n="lock" />Sign in to read</button>}
          {!data.offline && <button className={'btn lg ' + (ub.fav ? 'on' : '')} aria-pressed={!!ub.fav} onClick={() => setFlag(b.id, 'fav', !ub.fav)}><Icon n="heart" />{ub.fav ? 'Favorited' : 'Favorite'}</button>}
          {!data.offline && <button className={'btn lg ' + (ub.list ? 'on' : '')} aria-pressed={!!ub.list} onClick={() => setFlag(b.id, 'list', !ub.list)}><Icon n="bookmark" />{ub.list ? 'In reading list' : 'Add to reading list'}</button>}
          {(started || ub.done) && <button className="btn lg ghost" onClick={() => setFlag(b.id, 'done', !ub.done)}><Icon n="check" />{ub.done ? 'Completed ✓' : 'Mark completed'}</button>}</div>
        {started && <><div className="prog" role="progressbar" aria-valuenow={Math.round(pct * 100)} aria-valuemin="0" aria-valuemax="100"><i style={{ width: pct * 100 + '%' }} /></div><small className="muted">Page {ub.page} of {b.pages} · {Math.round(pct * 100)}%</small></>}
        {!data.offline && <DownloadBox book={b} detail={data} d={d} canDownload={canDownload} />}
        <dl className="facts">{[['Pages', b.pages], ['Language', b.language], ['Published', b.year ? (b.year < 0 ? `${-b.year} BCE` : b.year) : null], ['Publisher', b.publisher], ['ISBN', b.isbn], ['File size', b.pdfSize ? fmtBytes(b.pdfSize) : null]].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <h2 className="sec-title" style={{ marginTop: 8 }}>About this book</h2><p className="desc">{b.description || 'No description has been added yet.'}</p>
      </div></div>
    {series && series.books.length > 1 && <SeriesBox series={series} current={b.id} />}
    {data.related?.length > 0 && <div style={{ marginTop: 40 }}><BookShelf shelf={{ slug: 'rel', title: 'You might also like', books: data.related, total: 0 }} /></div>}
  </div>;
}
function useNext(series) { const ub = useStore((s) => s.ub); return series.books.find((x) => !ub[x.id]?.done); }
function SeriesBox({ series, current }) {
  const next = useNext(series); const ub = useStore((s) => s.ub);
  return <div className="seriesbox"><div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}><div><h3>{series.name}</h3><span className="muted">{series.kind === 'series' ? `Book ${series.books.find((x) => x.id === current)?.no} of ${series.books.length} — read in order` : `${series.count} books in this collection`}</span></div><Link className="btn sm" to={`/collection/${series.slug}`}>Open {series.kind === 'series' ? 'series' : 'collection'}</Link></div>
    <div className="order-list">{series.books.map((x) => <Link key={x.id} to={`/book/${x.id}`} style={x.id === current ? { borderColor: 'var(--accent)' } : null}><span className="n">{x.no}</span><span style={{ flex: 1 }}><b>{x.title}</b></span>
      {x.role === 'first' && <span className="pill">First</span>}{next?.id === x.id && x.id !== current && <span className="pill" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>Next</span>}{x.role === 'final' && <span className="pill">Final</span>}{ub[x.id]?.done && <Icon n="check" />}</Link>)}</div></div>;
}
function DownloadBox({ book, detail, d, canDownload }) {
  const pwa = usePwa();
  if (!canDownload && !d) return <div className="note" style={{ marginTop: 10, maxWidth: 520 }}><Icon n="download" size={14} /> {detail.download?.reason || 'Offline download is not available for this book.'}{!getState().user && detail.download?.reason?.startsWith('Sign in') && <> <button className="btn sm" onClick={() => setState({ authOpen: 'login' })}>Sign in</button></>}</div>;
  const pct = d?.total ? Math.min(100, Math.round((d.received / d.total) * 100)) : 0;
  if (!d) return <div style={{ marginTop: 6 }}><button className="btn" onClick={() => startDownload({ ...book, size: book.pdfSize }, detail)}><Icon n="download" />Download for offline <span className="muted">({fmtBytes(book.pdfSize)})</span></button></div>;
  return <div className="dlbar" role="group" aria-label="Offline download">
    {d.state === 'done' ? <><Icon n="check" /><span style={{ flex: 1 }}><b>Available offline</b><br /><small className="muted">{fmtBytes(d.total)} saved on this device{d.update ? ' · newer edition available' : ''}</small></span>
      {d.update && <button className="btn sm primary" onClick={() => startUpdate(book.id, d.meta)}>Update</button>}<button className="btn sm ghost" onClick={async () => { if (await confirmDialog({ title: 'Remove download?', message: 'The book stays in your online library; only the offline copy on this device is deleted.', confirm: 'Remove', danger: true })) removeDownload(book.id); }}>Remove</button></>
      : <><div style={{ flex: 1 }}><div style={{ fontSize: '.88rem' }}>{d.state === 'downloading' ? `Downloading… ${pct}%` : d.state === 'paused' ? `Paused at ${pct}%` : `Failed: ${d.error}`}</div><div className="prog" style={{ margin: '6px 0 0' }}><i style={{ width: pct + '%', background: d.state === 'failed' ? 'var(--danger)' : undefined }} /></div></div>
        {d.state === 'downloading' && <button className="btn sm" onClick={() => pauseDownload(book.id)}><Icon n="pause" size={14} />Pause</button>}{d.state === 'paused' && <button className="btn sm primary" onClick={() => resumeDownload(book.id)}><Icon n="play" size={14} />Resume</button>}
        {d.state === 'failed' && !d.fatal && <button className="btn sm primary" onClick={() => resumeDownload(book.id)}><Icon n="refresh" size={14} />Retry</button>}<button className="btn sm ghost" onClick={() => cancelDownload(book.id)}>Cancel</button></>}</div>;
}

/* ---------- Collections ---------- */
export function CollectionsIndex() {
  const { data, loading, error, reload } = useAsync(() => api('/collections'), []);
  return <div className="wrap page"><Title sub="Complete series in reading order, and hand-picked collections.">Collections & Book Series</Title>
    {error ? <ErrorState error={error} retry={reload} /> : loading ? <Skeleton h={200} /> : !data.length ? <Empty title="No collections yet" /> : <div className="col-grid">{data.map((c) => <Link key={c.id} to={`/collection/${c.slug}`} className="col-card"><span className="pill">{c.kind === 'series' ? 'Series' : 'Collection'}</span>
      <div className="mini">{c.previews.slice(0, 4).map((b) => <img key={b.id} src={b.cover} alt="" loading="lazy" />)}</div><h3>{c.name}</h3><p className="muted" style={{ margin: '4px 0 0', fontSize: '.88rem' }}>{c.count} books</p></Link>)}</div>}</div>;
}
export function CollectionPage({ slug }) {
  const { data: c, loading, error, reload } = useAsync(() => api('/collections/' + slug), [slug]); const next = c && useNextBook(c);
  if (error) return <div className="wrap page"><ErrorState error={error} retry={reload} /></div>;
  if (loading) return <div className="wrap page"><Skeleton h={260} r={20} /></div>;
  const tagFor = (b) => (next?.id === b.id ? { label: 'Next', cls: 'next' } : b.role === 'first' ? { label: 'First', cls: 'first' } : b.role === 'final' ? { label: 'Final', cls: 'final' } : null);
  return <div className="wrap page"><nav className="crumbs"><Link to="/">Library</Link><Icon n="right" size={12} /><Link to="/collections">Collections</Link></nav>
    <section className="col-hero" style={c.banner ? { backgroundImage: `linear-gradient(90deg,var(--panel) 30%,transparent),url(${c.banner})`, backgroundSize: 'cover' } : null}>
      <div className="collage">{c.cover ? <img src={c.cover} alt="" style={{ width: 170 }} /> : c.books.slice(0, 4).map((b, i) => <img key={b.id} src={b.cover} alt="" style={{ left: `calc(50% - 65px + ${(i - 1.5) * 44}px)`, zIndex: i, transform: `rotate(${(i - 1.5) * 5}deg)` }} />)}</div>
      <div><span className="pill">{c.kind === 'series' ? 'Book series — read in order' : 'Collection'}</span><h1 style={{ margin: '10px 0' }}>{c.name}</h1><p className="muted-p" style={{ maxWidth: '60ch' }}>{c.description}</p><p>{c.count} books</p>
        {c.books[0] && <Link className="btn primary lg" to={`/book/${(next || c.books[0]).id}`}>{next && next.id !== c.books[0].id ? `Continue with Book ${next.no}` : 'Start with Book ' + c.books[0].no}</Link>}</div></section>
    <h2 className="sec-title" style={{ marginTop: 0 }}>{c.kind === 'series' ? 'In reading order' : 'The books'}</h2>
    <Bookcase books={c.books} numbered tagFor={tagFor} /><div className="order-list" style={{ marginTop: 28 }}>{c.books.map((b) => <Link key={b.id} to={`/book/${b.id}`}><span className="n">{b.no}</span><span style={{ flex: 1 }}><b>{b.title}</b><br /><small className="muted">{b.pages} pages</small></span>{tagFor(b) && <span className="pill">{tagFor(b).label}</span>}</Link>)}</div></div>;
}
function useNextBook(c) { const ub = useStore((s) => s.ub); return c.books.find((b) => !ub[b.id]?.done); }

/* ---------- Shelf "View All" ---------- */
export function ShelfPage({ slug }) {
  const [sort, setSort] = useState(''); const [items, setItems] = useState([]); const [off, setOff] = useState(0); const [more, setMore] = useState(false);
  const first = useAsync(async () => { const r = await loadShelf(slug, sort, 0); setItems(r.books); setOff(r.books.length); setMore(r.books.length < r.total); return r; }, [slug, sort]);
  const [busy, setBusy] = useState(false);
  const loadMore = async () => { setBusy(true); try { const r = await loadShelf(slug, sort, off); setItems((x) => [...x, ...r.books]); setOff(off + r.books.length); setMore(off + r.books.length < r.total); } finally { setBusy(false); } };
  const d = first.data; if (first.error) return <div className="wrap page"><ErrorState error={first.error} retry={first.reload} /></div>;
  return <div className="wrap page"><nav className="crumbs"><Link to="/">Library</Link></nav>
    <Title sub={d && `${d.total} books${d.description ? ' · ' + d.description : ''}`} right={<select aria-label="Sort" style={{ width: 'auto' }} value={sort} onChange={(e) => setSort(e.target.value)}><option value="">Shelf order</option><option value="title">Title A–Z</option><option value="recent">Newest first</option><option value="popular">Most popular</option></select>}>{d?.title || <Skeleton w={260} h={34} />}</Title>
    {d?.collections?.length ? <div className="col-grid">{d.collections.map((c) => <Link key={c.id} to={`/collection/${c.slug}`} className="col-card"><h3>{c.name}</h3><p className="muted">{c.count} books</p></Link>)}</div> : <Bookcase books={items} loading={first.loading} empty={d?.needsLogin ? <b>Sign in to see this shelf.</b> : undefined} />}
    {more && <div className="pager"><button className="btn" onClick={loadMore} disabled={busy}>{busy ? <Spinner size={16} /> : 'Load more books'}</button></div>}</div>;
}
async function loadShelf(slug, sort, offset) {
  const catSlug = await resolveSlug(slug);
  if (catSlug.type === 'category') { const r = await api(`/books?category=${slug}&sort=${sort || 'title'}&limit=24&offset=${offset}`); return { title: catSlug.name, total: r.total, books: r.items, description: catSlug.description }; }
  return api(`/shelves/${slug}?limit=24&offset=${offset}${sort ? '&sort=' + sort : ''}`);
}
let catCache; async function resolveSlug(slug) {
  catCache ||= await api('/categories'); const c = catCache.find((x) => x.slug === slug);
  if (c && !(await api('/shelves/' + slug).then(() => true, () => false))) return { type: 'category', name: c.name, description: c.description }; return { type: 'shelf' };
}

/* ---------- My library ---------- */
const SECTIONS = [['library', 'Overview', 'library'], ['favorites', 'Favorites', 'heart'], ['readlist', 'Reading List', 'bookmark'], ['continue', 'Continue Reading', 'book'], ['completed', 'Completed', 'check'], ['history', 'History', 'history'], ['recent', 'Recently Viewed', 'eye'], ['requests', 'Book Requests', 'book-open'], ['notifications', 'Notifications', 'bell'], ['stats', 'Statistics', 'chart'], ['downloads', 'My Downloads', 'download']];
export function MePage({ section }) {
  const { user, online } = useStore((s) => ({ user: s.user, online: s.online })); const ub = useStore((s) => s.ub); const off = useOfflineBooks();
  const needsData = !['stats', 'downloads', 'requests', 'notifications'].includes(section);
  const { data, loading, error, reload } = useAsync(async () => (user && needsData && navigator.onLine ? api('/me/library') : null), [user?.id, online, section, Object.keys(ub).length]);
  if (!user && section !== 'downloads') return <div className="wrap page"><Empty icon="user" title="Sign in to see your library" action={<button className="btn primary" onClick={() => setState({ authOpen: 'login' })}>Sign in</button>}>Favorites, reading lists, progress and statistics are saved to your account and sync across your devices.</Empty></div>;
  const title = SECTIONS.find((s) => s[0] === section)?.[1] || 'My Library';
  let body;
  if (section === 'downloads') body = <Downloads />;
  else if (section === 'stats') body = <Stats />;
  else if (section === 'requests') body = <ActivityPage mode="requests" />;
  else if (section === 'notifications') body = <ActivityPage mode="notifications" />;
  else if (!online) {   // offline: derive from local state + downloaded metadata only
    const pick = { favorites: (u) => u.fav, readlist: (u) => u.list, continue: (u) => u.page > 0 && !u.done, completed: (u) => u.done, history: (u) => u.lastRead, recent: (u) => u.lastRead, library: (u) => u.page > 0 || u.fav || u.list }[section] || (() => false);
    const books = off.filter((b) => ub[b.id] && pick(ub[b.id])); body = <><div className="note" style={{ marginBottom: 16 }}>Offline: only books downloaded on this device are listed.</div><Bookcase books={books} empty={<b>Nothing downloaded here yet.</b>} /></>;
  } else if (error) body = <ErrorState error={error} retry={reload} />;
  else if (loading || !data) body = <Bookcase books={[]} loading />;
  else if (section === 'library') body = <div className="shelves" style={{ paddingTop: 0 }}>{[['Continue Reading', 'continue'], ['Favorite Books', 'favorites'], ['Reading List', 'readlist'], ['Completed', 'completed'], ['Recently Viewed', 'recent']].map(([t, k]) => <BookShelf key={k} shelf={{ slug: 'me-' + k, title: t, books: data[k] || [], total: 0, type: k === 'continue' ? 'continue' : '' }} />)}</div>;
  else {
    const books = data[section] || []; const msgs = { favorites: 'Tap the heart on any book to keep it here.', readlist: 'Add books you want to read later.', continue: 'Books you start reading appear here.', completed: 'Mark a book as completed to build your shelf of finished reads.', history: 'Books you open will be listed here.', recent: 'Books you look at will be listed here.' };
    body = <Bookcase books={books} empty={<><b>Nothing here yet</b><span>{msgs[section]}</span></>} tagFor={section === 'history' ? (b) => ({ label: ago(b.lastRead), cls: '' }) : null} />;
  }
  return <div className="wrap page"><Title sub={user ? `Signed in as ${user.name}` : 'Downloads on this device'}>{title}</Title>
    <nav className="me-nav" aria-label="My library sections">{SECTIONS.map(([k, l, i]) => <Link key={k} to={k === 'library' ? '/me/library' : '/me/' + k} className={section === k ? 'on' : ''} aria-current={section === k ? 'page' : undefined}><Icon n={i} size={16} />{l}</Link>)}</nav>{body}</div>;
}
function ActivityPage({ mode }) {
  const endpoint = mode === 'requests' ? '/me/book-requests' : '/me/notifications';
  const { data, loading, error, reload } = useAsync(() => api(endpoint), [endpoint]);
  if (loading) return <Skeleton h={150} />;
  if (error) return <ErrorState error={error} retry={reload} />;
  const items = data?.items || [];
  if (!items.length) return <Empty icon={mode === 'requests' ? 'book-open' : 'bell'} title={mode === 'requests' ? 'No book requests yet' : 'You’re all caught up'}>{mode === 'requests' ? 'Your submitted book requests and their latest status will appear here.' : 'Updates about your book requests will appear here.'}</Empty>;
  return <div className="activity-list">{items.map((item) => <article className="card activity-item" key={item.id}>
    <div><b>{item.title}</b><p className="muted-p">{mode === 'requests' ? (item.author ? 'Requested by ' + item.author : 'Book request') : 'Book request update'}</p></div>
    <span className={'chip status-' + String(item.status || 'pending').toLowerCase()}>{String(item.status || 'pending').replace(/_/g, ' ')}</span>
    <small className="muted">{fmtDate(item.created_at ?? item.createdAt)}</small>
  </article>)}</div>;
}
function Stats() {
  const { data, loading, error, reload } = useAsync(() => api('/me/stats'), []); const online = useStore((s) => s.online); const goal = useStore((s) => s.prefs.dailyGoalMinutes || 30);
  if (!online) return <Empty icon="cloudoff" title="Statistics need a connection">They’re calculated on the server from your synced reading activity.</Empty>;
  if (error) return <ErrorState error={error} retry={reload} />; if (loading) return <Skeleton h={160} />;
  const max = Math.max(1, ...data.days.map((d) => d.s));
  const goalPct = Math.min(100, Math.round((data.todaySeconds / Math.max(1, goal * 60)) * 100));
  return <><div className="card reading-goal-card"><div><h3>Today’s reading goal</h3><p className="muted-p">{fmtDur(data.todaySeconds)} of {goal} minutes</p></div><b>{goalPct}%</b><div className="prog" style={{ maxWidth: 'none' }}><i style={{ width: goalPct + '%' }} /></div></div><div className="stats-grid">{[['Books opened', data.opened], ['Completed', data.completed], ['Time reading', fmtDur(data.seconds)], ['Pages reached', data.pagesRead], ['Favorites', data.favorites], ['Bookmarks / notes', `${data.bookmarks} / ${data.notes}`]].map(([k, v]) => <div className="stat" key={k}><b>{v}</b><span>{k}</span></div>)}</div>
    <div className="card"><h3>Reading time — last 30 days</h3>{data.days.length ? <div style={{ display: 'flex', alignItems: 'flex-end', gap: 4, height: 120 }} role="img" aria-label="Daily reading time bar chart">{data.days.map((d) => <div key={d.d} title={`${d.d}: ${fmtDur(d.s)}`} style={{ flex: 1, height: Math.max(4, (d.s / max) * 100) + '%', background: 'var(--accent)', borderRadius: '4px 4px 0 0' }} />)}</div> : <p className="muted">No reading time recorded yet. Open a book and it will show up here.</p>}</div>
    {data.categories.length > 0 && <div className="card"><h3>What you read</h3>{data.categories.map((c) => <div key={c.name} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0' }}><span>{c.name}</span><b>{c.n}</b></div>)}</div>}</>;
}
export function Downloads() {
  const dls = useDownloads(); const list = Object.values(dls).sort((a, b) => (b.finishedAt || b.startedAt) - (a.finishedAt || a.startedAt)); const [info, setInfo] = useState(null); const online = useStore((s) => s.online);
  useEffect(() => { storageInfo().then(setInfo); }, [dls]);
  const total = list.filter((d) => d.state === 'done').reduce((s, d) => s + d.total, 0);
  const counts = { done: list.filter((d) => d.state === 'done').length, failed: list.filter((d) => d.state === 'failed').length, pending: list.filter((d) => ['downloading', 'paused'].includes(d.state)).length, updates: list.filter((d) => d.update).length };
  return <><div className="stats-grid">{[['Downloaded books', counts.done], ['Offline data', fmtBytes(total)], ['Pending', counts.pending], ['Failed', counts.failed], ['Updates available', counts.updates]].map(([k, v]) => <div className="stat" key={k}><b>{v}</b><span>{k}</span></div>)}</div>
    {info && <div className="card"><h3>Device storage</h3>{info.supported ? <><div className="prog" style={{ maxWidth: 'none' }}><i style={{ width: Math.max(1, (info.usage / info.quota) * 100) + '%' }} /></div><small className="muted">{fmtBytes(info.usage)} used of {fmtBytes(info.quota)} available to this app · Books: {fmtBytes(info.books)}</small></> : <p className="muted">This browser doesn’t report storage quota.</p>}
      <p className="muted" style={{ fontSize: '.85rem', marginBottom: 0 }}>Stored with: {info.mode}. Persistent storage: {info.persisted === null ? 'unknown' : info.persisted ? 'granted' : 'not granted — the browser may clear data if the device runs low on space'}. Downloads exist only on this device.</p></div>}
    {!list.length ? <Empty icon="download" title="No downloaded books" action={<Link className="btn primary" to="/">Browse the library</Link>}>Open any book and choose “Download for offline”. Downloaded books can be read without an internet connection.</Empty> :
      list.map((d) => { const pct = d.total ? Math.round((d.received / d.total) * 100) : 0; const m = d.meta;
        return <div className="dl-row" key={d.bookId}><CoverImg book={{ ...m, cover: m.cover }} className="" /><div className="grow"><h4>{m.title}</h4><small className="muted">{m.author} · {fmtBytes(d.total)}{d.update ? ' · update available' : ''}</small>
          {d.revoked && <div className="note" style={{ marginTop: 6 }}>This book is no longer available in the library, so it can’t be opened. You can remove it.</div>}
          {d.state !== 'done' && <><div className="prog" style={{ margin: '8px 0 2px' }}><i style={{ width: pct + '%', background: d.state === 'failed' ? 'var(--danger)' : undefined }} /></div><small>{d.state === 'downloading' ? `Downloading ${pct}%` : d.state === 'paused' ? `Paused at ${pct}%` : `Failed — ${d.error}`}</small></>}</div>
          <div className="acts">{d.state === 'done' && !d.revoked && <Link className="btn sm primary" to={`/read/${d.bookId}`}>Read</Link>}{d.state === 'downloading' && <button className="btn sm" onClick={() => pauseDownload(d.bookId)}>Pause</button>}{d.state === 'paused' && <button className="btn sm primary" onClick={() => resumeDownload(d.bookId)}>Resume</button>}{d.state === 'failed' && !d.fatal && <button className="btn sm primary" onClick={() => resumeDownload(d.bookId)}>Retry</button>}
            {d.update && online && <button className="btn sm primary" onClick={() => startUpdate(d.bookId, d.meta)}>Update</button>}
            <button className="btn sm ghost" onClick={async () => { if (await confirmDialog({ title: `Remove “${m.title}”?`, message: 'This deletes the offline copy from this device only. The book stays in your online library and your bookmarks and progress are kept.', confirm: 'Remove download', danger: true })) removeDownload(d.bookId); }}><Icon n="trash" size={14} />Remove</button></div></div>; })}</>;
}

/* ---------- Settings / themes / install ---------- */
export function InstallDialog() {
  const open = useStore((s) => s.installOpen); const pwa = usePwa(); const st = pwaStatus(pwa); const ins = instructions();
  if (!open) return null;
  return <Modal title="Install মুক্তপাতা" onClose={() => setState({ installOpen: false })}>
    {st === 'installed' ? <p><Icon n="check" /> মুক্তপাতা is installed on this device.</p> : st === 'available' || st === 'requested' ? <><p className="muted-p">Install the library as an app: it opens in its own window and works offline for downloaded books.</p><button className="btn primary lg" disabled={st === 'requested'} onClick={async () => { const ok = await install(); if (ok) setState({ installOpen: false }); }}>{st === 'requested' ? 'Waiting for your choice…' : 'Install now'}</button></> :
      st === 'unavailable' ? <div className="note">{pwa.swError || 'This browser can’t install web apps here. Installation needs HTTPS (or localhost) and a modern browser.'}</div> : <><h3 style={{ marginBottom: 6 }}>{ins.title}</h3><ol className="steps">{ins.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>{ins.note && <div className="note">{ins.note}</div>}<p className="note" style={{ marginTop: 12 }}>Detected: {platform.os} · {platform.browser}. Your browser hasn’t offered a one-tap install, so these manual steps apply.</p></>}</Modal>;
}
export function SettingsPage() {
  const { user, prefs, config, sync, pending } = useStore((s) => ({ user: s.user, prefs: s.prefs, config: s.config, sync: s.sync, pending: s.pending })); const pwa = usePwa(); const st = pwaStatus(pwa);
  const [name, setName] = useState(user?.name || ''); const [pw, setPw] = useState({ cur: '', next: '' }); const [info, setInfo] = useState(null); const [goalMinutes, setGoalMinutes] = useState(prefs.dailyGoalMinutes || 30); const online = useStore((s) => s.online);
  useEffect(() => { storageInfo().then(setInfo); }, []);
  const saveName = async () => { try { await api('/me', { method: 'PATCH', body: { name } }); toast('Name updated.', { kind: 'success' }); const { user: u } = await api('/me'); setState({ user: u }); localStorage.setItem('lib.user', JSON.stringify(u)); } catch (e) { toast(e.message, { kind: 'error' }); } };
  const savePw = async (e) => { e.preventDefault(); try { await api('/me', { method: 'PATCH', body: { currentPassword: pw.cur, newPassword: pw.next } }); setPw({ cur: '', next: '' }); toast('Password changed. Other devices were signed out.', { kind: 'success' }); } catch (x) { toast(x.message, { kind: 'error' }); } };
  return <div className="wrap page"><Title>Settings</Title>
    <div className="card"><h3>Appearance</h3><Field label="Bookshelf style"><select value={prefs.shelfStyle || ''} onChange={(e) => setPref('shelfStyle', e.target.value || null)}><option value="">Library default</option><option value="covers">Covers facing out</option><option value="spines">Spines (like a real shelf)</option></select></Field>
      <Switch label="Reduce motion" hint="Turns off most animations. Your device setting is respected by default." checked={prefs.reducedMotion === true} onChange={(v) => setPref('reducedMotion', v ? true : null)} /><Link className="btn" to="/themes"><Icon n="palette" />Choose a theme</Link></div>
    <div className="card" id="downloads"><h3>Download</h3>
      <div className="mi" style={{ cursor: 'default' }}><Icon n="install" /><span style={{ flex: 1 }}><b>Install Library app</b><br /><small className="muted">{{ installed: 'Installed on this device', available: 'Ready to install', requested: 'Waiting for your confirmation…', manual: 'Manual steps needed in this browser', unavailable: 'Not available here' }[st]}</small></span>
        {st !== 'installed' && st !== 'unavailable' && <button className="btn sm primary" onClick={() => (st === 'available' ? install() : setState({ installOpen: true }))}>{st === 'available' ? 'Install' : 'How to install'}</button>}{st === 'unavailable' && <button className="btn sm" onClick={() => setState({ installOpen: true })}>Why?</button>}</div>
      <Link className="mi" to="/me/downloads"><Icon n="download" /><span style={{ flex: 1 }}><b>My Downloads</b><br /><small className="muted">Books saved on this device{info ? ` · ${fmtBytes(info.books)}` : ''}</small></span><Icon n="right" size={16} /></Link>
      <h4 style={{ margin: '18px 0 6px', fontFamily: 'var(--font-head)' }}>Download preferences</h4>
      <Switch label="Download using Wi-Fi only" hint={navigator.connection?.type !== undefined || 'connection' in navigator ? 'Blocks new downloads on mobile data.' : 'This browser can’t tell Wi-Fi from mobile data, so this can’t be enforced here.'} checked={prefs.wifiOnly} onChange={(v) => setPref('wifiOnly', v)} />
      <Switch label="Update downloaded books automatically" hint="Only when a newer edition exists, and never against the Wi-Fi setting. Off = you’ll be notified instead." checked={prefs.autoUpdate} onChange={(v) => setPref('autoUpdate', v)} />
      <Field label="Download quality" hint="Books are always downloaded as the original PDF, so quality is never reduced."><select value="original" disabled><option>Original PDF</option></select></Field>
      {info && <><div className="prog" style={{ maxWidth: 'none' }}><i style={{ width: info.supported ? Math.max(1, (info.usage / info.quota) * 100) + '%' : '0%' }} /></div><small className="muted">{info.supported ? `${fmtBytes(info.usage)} of ${fmtBytes(info.quota)} in use · books ${fmtBytes(info.books)}` : 'Storage quota not reported by this browser'} · {info.mode}</small></>}</div>
    {user && <div className="card reading-goal-settings"><h3>Reading goal</h3><p className="muted-p">Set a daily reading target. Your progress appears in Statistics.</p><Field label="Daily target (minutes)"><input type="number" min="5" max="600" step="5" value={goalMinutes} onChange={(e) => setGoalMinutes(Math.max(5, Math.min(600, Number(e.target.value) || 5)))} /></Field><button className="btn primary" disabled={!online} onClick={async () => { try { await api('/me', { method: 'PATCH', body: { prefs: { dailyGoalMinutes: goalMinutes } } }); setState((x) => ({ prefs: { ...x.prefs, dailyGoalMinutes: goalMinutes } })); toast('Reading goal saved.', { kind: 'success' }); } catch (e) { toast(e.message, { kind: 'error' }); } }}>Save reading goal</button></div>}
    {user && <><div className="card"><h3>Sync</h3><p className="muted-p" style={{ marginTop: 0 }}>{pending ? `${pending} change(s) waiting to sync.` : 'Everything is synced.'} {sync.last ? `Last sync ${ago(sync.last)}.` : ''} {sync.error && <b style={{ color: 'var(--danger)' }}>{sync.error}</b>}</p><button className="btn" disabled={!online || sync.state === 'syncing'} onClick={() => syncNow().then(() => toast('Synced.', { kind: 'success' })).catch((e) => toast(e.message, { kind: 'error' }))}><Icon n="sync" />{sync.state === 'syncing' ? 'Syncing…' : 'Sync now'}</button></div>
      <div className="card"><h3>Account</h3><Field label="Name"><input type="text" value={name} onChange={(e) => setName(e.target.value)} /></Field><button className="btn" onClick={saveName} disabled={!online}>Save name</button>
        <form onSubmit={savePw} style={{ marginTop: 22 }}><h4 style={{ margin: '0 0 8px' }}>Change password</h4><Field label="Current password"><input type="password" autoComplete="current-password" value={pw.cur} onChange={(e) => setPw({ ...pw, cur: e.target.value })} /></Field><Field label="New password"><input type="password" autoComplete="new-password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field><button className="btn" disabled={!online || !pw.cur || pw.next.length < 8}>Update password</button></form></div></>}
    {!user && <div className="card"><h3>Account</h3><p className="muted-p">Sign in to sync favorites, reading progress and notes across devices.</p><button className="btn primary" onClick={() => setState({ authOpen: 'login' })}>Sign in</button></div>}</div>;
}
export function ThemesPage() {
  const { config, theme } = useStore((s) => ({ config: s.config, theme: s.theme })); const cur = effectiveTheme(); const en = config?.themes?.enabled || {};
  return <div className="wrap page"><Title sub="Your choice is remembered on this device and with your account.">Themes</Title>
    <div className="theme-grid">{THEMES.filter((t) => en[t.id] !== false).map((t) => <button key={t.id} className={'theme-card ' + (cur === t.id ? 'on' : '')} aria-pressed={cur === t.id} onClick={() => setTheme(t.id)}>
      <div className="sw" style={{ background: t.swatch[0] }}>{[0.9, 0.7, 1, 0.8, 0.6, 0.95].map((h, i) => <i key={i} style={{ height: 50 * h, background: i % 2 ? t.swatch[2] : t.swatch[1] }} />)}</div><div className="tx"><b>{t.name} {cur === t.id && '✓'}</b><small>{t.blurb}</small></div></button>)}</div></div>;
}
export function StaticPage({ kind }) {
  const config = useStore((s) => s.config); const g = config?.general || {}; const c = config?.contact || {};
  if (kind === 'about') return <div className="wrap page"><Title>About {g.siteName}</Title><div className="prose"><p>{g.aboutText}</p><h2>Privacy</h2><p>{config?.policy?.privacy}</p><h2>Contact</h2><p>{c.email && <>Email: <a href={`mailto:${c.email}`}>{c.email}</a><br /></>}{c.phone && <>Phone: {c.phone}<br /></>}{c.address}</p></div></div>;
  return <div className="wrap page"><Title>Help & Support</Title><div className="prose">
    {[['Do I need an account?', 'No. You can browse and search the whole public library as a guest. An account lets you save favorites, a reading list, bookmarks, notes and your progress, and syncs them between devices.'], ['How do I read a book?', 'Open any book and choose Start Reading. Use the arrows, keys, or drag the page corner to turn pages. Switch between Book, Single page and Scroll modes at the bottom.'], ['How do offline downloads work?', 'On a book’s page choose “Download for offline”. The original PDF is saved on this device only. Downloaded books open without internet, and bookmarks and progress sync when you reconnect. Each device needs its own download.'], ['How do I install the app?', 'Use “Install app” in the menu. On iPhone and iPad use Safari → Share → Add to Home Screen.'], ['Something isn’t working', c.email ? `Write to ${c.email} and tell us what you were doing.` : 'Contact the library administrator.']].map(([q, a]) => <section key={q}><h2>{q}</h2><p>{a}</p></section>)}</div></div>;
}

/* ---------- Search ---------- */
export function SearchOverlay() {
  const open = useStore((s) => s.searchOpen); const searchQuery = useStore((s) => s.searchQuery); const online = useStore((s) => s.online); const config = useStore((s) => s.config);
  const [q, setQ] = useState(''); const [f, setF] = useState({ category: '', language: '', author: '', sort: '', content: false, offlineOnly: false }); const [items, setItems] = useState([]); const [total, setTotal] = useState(0); const [facets, setFacets] = useState(null);
  const [state, setS] = useState({ loading: false, error: null }); const dq = useDebounced(q, 250); const off = useOfflineBooks(); const input = useRef(null);
  const close = () => setState({ searchOpen: false }); useEscape(close, open);
  useEffect(() => { if (open) { setQ(searchQuery || ''); setTimeout(() => input.current?.focus(), 50); document.body.style.overflow = 'hidden'; if (online && !facets) api('/facets').then(setFacets).catch(() => {}); } return () => { document.body.style.overflow = ''; }; }, [open, searchQuery]);
  const runSearch = async (offset = 0) => {
    setS({ loading: true, error: null });
    try {
      if (!navigator.onLine || f.offlineOnly) {
        const t = dq.trim().toLowerCase(); let r = off.filter((b) => !t || [b.title, b.author, b.subtitle, b.language, b.category?.name, b.series?.name, ...(b.tags || [])].some((x) => String(x || '').toLowerCase().includes(t)));
        if (f.language) r = r.filter((b) => b.language === f.language); r = [...r].sort((a, b) => f.sort === 'author' ? a.author.localeCompare(b.author) : a.title.localeCompare(b.title)); setItems(r); setTotal(r.length);
      } else {
        const p = new URLSearchParams({ q: dq, limit: String(config?.search?.pageSize || 24), offset: String(offset) }); for (const k of ['category', 'language', 'author', 'sort']) if (f[k]) p.set(k, f[k]); if (f.content) p.set('content', '1');
        const r = await api('/books?' + p); setItems(offset ? (x) => [...x, ...r.items] : r.items); setTotal(r.total);
      }
      setS({ loading: false, error: null });
    } catch (e) { setS({ loading: false, error: e }); }
  };
  useEffect(() => { if (open) runSearch(0); }, [open, dq, f, online, off.length]);
  if (!open) return null;
  const offlineMode = !online || f.offlineOnly; const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return <div className="search-ov" role="dialog" aria-modal="true" aria-label="Search the library">
    <div className="search-top"><div className="wrap"><div className="search-box"><Icon n="search" /><input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, author, series, category or language" aria-label="Search" /><button className="icon-btn" aria-label="Close search" onClick={close}><Icon n="close" /></button></div>
      <div className="filters">
        {!offlineMode && <><select aria-label="Category" value={f.category} onChange={set('category')}><option value="">All categories</option>{facets?.categories.map((c) => <option key={c.slug} value={c.slug}>{c.name} ({c.n})</option>)}</select>
          <select aria-label="Author" value={f.author} onChange={set('author')}><option value="">All authors</option>{facets?.authors.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}</select></>}
        <select aria-label="Language" value={f.language} onChange={set('language')}><option value="">All languages</option>{(facets?.languages || [...new Set(off.map((b) => b.language))].map((name) => ({ name }))).map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}</select>
        <select aria-label="Sort by" value={f.sort} onChange={set('sort')}><option value="">Relevance</option><option value="title">Title A–Z</option><option value="author">Author A–Z</option><option value="recent">Date added</option>{!offlineMode && <option value="popular">Most popular</option>}</select>
        {online && config?.search?.contentSearch !== false && <label className="chip" style={{ cursor: 'pointer' }}><input type="checkbox" checked={f.content} onChange={set('content')} style={{ width: 'auto', minHeight: 0 }} />Search inside books</label>}
        <label className="chip" style={{ cursor: 'pointer' }}><input type="checkbox" checked={f.offlineOnly || !online} disabled={!online} onChange={set('offlineOnly')} style={{ width: 'auto', minHeight: 0 }} />Available offline only</label>
        {(f.category || f.language || f.author || f.sort || f.content) && <button className="chip" onClick={() => setF({ category: '', language: '', author: '', sort: '', content: false, offlineOnly: false })}>Clear filters</button>}</div></div></div>
    <div className="results"><div className="wrap">
      {offlineMode && <div className="note" style={{ marginBottom: 14 }}>Searching books downloaded on this device. The rest of the library needs an internet connection.</div>}
      {state.error ? <ErrorState error={state.error} retry={() => runSearch(0)} /> : state.loading && !items.length ? <div className="res-grid">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} h={116} r={14} />)}</div> : !items.length ? <Empty icon="search" title={dq ? `No books match “${dq}”` : 'No books found'}>Try a different spelling, remove a filter, or search by author.</Empty> : <>
        <p className="muted" aria-live="polite">{total} {total === 1 ? 'result' : 'results'}</p>
        <div className="res-grid">{items.map((b, i) => <Link key={b.id} className="res" to={`/book/${b.id}`} onClick={close} style={{ animationDelay: Math.min(i, 10) * 25 + 'ms' }}><CoverImg book={b} /><div style={{ minWidth: 0 }}><h3>{b.title}</h3><p>{b.author}</p><p>{b.pages} pages</p><div className="tags">{b.category && <span className="chip">{b.category.name}</span>}<span className="chip">{b.language}</span>{b.series && <span className="chip on">{b.series.name} #{b.series.no}</span>}</div></div></Link>)}</div>
        {items.length < total && !offlineMode && <div className="pager"><button className="btn" onClick={() => runSearch(items.length)} disabled={state.loading}>{state.loading ? <Spinner size={16} /> : 'Show more'}</button></div>}</>}</div></div></div>;
}


/* ---------- Book request ---------- */
export function RequestPage() {
  const user = useStore((s) => s.user);
  const online = useStore((s) => s.online);
  const [lang, setLang] = useState('bn');
  const [form, setForm] = useState({ title: '', username: '' });
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const bn = lang === 'bn';
  const submit = async (e) => {
    e.preventDefault();
    if (!user) { setState({ authOpen: 'login' }); return; }
    setBusy(true); setError('');
    try {
      await api('/me/book-requests', { method: 'POST', body: { title: form.title, author: form.username } });
      setSent(true); setForm({ title: '', username: '' });
    } catch (x) { setError(x.message || (bn ? 'অনুরোধ পাঠানো যায়নি। আবার চেষ্টা করুন।' : 'Your request could not be sent. Please try again.')); }
    finally { setBusy(false); }
  };
  return <div className="wrap page request-page">
    <section className="request-shell">
      <div className="request-topline">
        <div className="request-heading-icon"><Icon n="book-open" size={25} /></div>
        <div className="request-lang" role="group" aria-label="Choose language">
          <button type="button" className={bn ? 'selected' : ''} onClick={() => setLang('bn')}>বাংলা</button>
          <button type="button" className={!bn ? 'selected' : ''} onClick={() => setLang('en')}>English</button>
        </div>
      </div>
      <div className="request-intro">
        <span className="request-kicker">{bn ? 'মুক্তপাতা · পাঠকের অনুরোধ' : 'MUKTOPATA · READER REQUEST'}</span>
        <h1>{bn ? 'কোন বইটি খুঁজছেন?' : 'Which book are you looking for?'}</h1>
        <p>{bn ? 'আপনার পছন্দের বইটি আমাদের জানান। আমরা সেটি লাইব্রেরিতে যুক্ত করার চেষ্টা করব।' : 'Tell us which book you would love to see in the library. We’ll do our best to add it.'}</p>
      </div>
      {sent && <div className="request-success" role="status"><Icon n="check" /><div><b>{bn ? 'অনুরোধ জমা হয়েছে' : 'Request submitted'}</b><span>{bn ? 'আপনার অনুরোধটি লাইব্রেরি টিমের কাছে পৌঁছে গেছে।' : 'Your request has been sent to the library team.'}</span></div><button type="button" onClick={() => setSent(false)} aria-label={bn ? 'বন্ধ করুন' : 'Dismiss'}><Icon n="close" size={18} /></button></div>}
      {!user && <div className="request-signin"><Icon n="info" size={17} />{bn ? 'অনুরোধ পাঠাতে আগে আপনার অ্যাকাউন্টে লগইন করুন।' : 'Please sign in to submit your request.'}</div>}
      {error && <div className="err-msg" role="alert">{error}</div>}
      <form className="request-form request-form-modern" onSubmit={submit}>
        <label className="request-field"><span>{bn ? 'আপনার ইউজার নাম' : 'Your username'} <i>*</i></span><div className="request-input-wrap"><Icon n="user-round" size={18} /><input required minLength={2} maxLength={80} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder={bn ? 'ইউজার নাম লিখুন' : 'Enter your username'} /></div></label>
        <label className="request-field"><span>{bn ? 'বইয়ের নাম' : 'Book title'} <i>*</i></span><div className="request-input-wrap"><Icon n="book" size={18} /><input required minLength={2} maxLength={180} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={bn ? 'যে বইটি চান তার নাম লিখুন' : 'Enter the book title'} /></div></label>
        <button className="request-submit" disabled={busy || !online || !form.title.trim() || !form.username.trim()}>{busy ? <Spinner size={18} /> : <><span>{bn ? 'অনুরোধ জমা দিন' : 'Send book request'}</span><Icon n="arrow-up-right" size={19} /></>}</button>
        {!online && <small className="muted">{bn ? 'অনুরোধ পাঠাতে ইন্টারনেট সংযোগ প্রয়োজন।' : 'An internet connection is required to send your request.'}</small>}
      </form>
      <div className="request-footnote"><Icon n="shield-check" size={15} />{bn ? 'আপনার অনুরোধটি সরাসরি লাইব্রেরি টিমের কাছে যাবে।' : 'Your request goes directly to the library team.'}</div>
    </section>
  </div>;
}