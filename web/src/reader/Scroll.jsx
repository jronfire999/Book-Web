import { useEffect, useRef, useState } from 'react';
import { PageView } from './Flip.jsx';
// Continuous vertical reading. Pages are laid out at their final height immediately (so scroll position and
// numbering are stable) and only pages near the viewport are rendered — progressive loading for huge books.
const GAP = 14;
export function ScrollView({ pdf, N, pw, ratio, page, onPage, overlays, notes, jump, term, onGoto }) {
  const box = useRef(null); const ph = Math.round(pw / ratio); const row = ph + GAP; const [cur, setCur] = useState(page); const self = useRef(false); const raf = useRef(0);
  const scrollTo = (p, smooth) => { const el = box.current; if (!el) return; self.current = true; el.scrollTo({ top: (p - 1) * row, behavior: smooth ? 'smooth' : 'auto' }); setTimeout(() => (self.current = false), smooth ? 700 : 80); };
  useEffect(() => { jump.current = (p) => scrollTo(p, true); return () => { jump.current = null; }; }, [row]);
  useEffect(() => { scrollTo(page, false); }, [row === 0 ? 0 : Math.round(pw / 40)]);       // restore position on mount / zoom change
  const onScroll = () => { cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(() => { const el = box.current; if (!el) return; const p = Math.min(N, Math.max(1, Math.floor((el.scrollTop + el.clientHeight * 0.4) / row) + 1)); setCur(p); if (!self.current && p !== page) onPage(p); }); };
  const lo = Math.max(1, cur - 3), hi = Math.min(N, cur + 5); const pages = [];
  for (let p = 1; p <= N; p++) pages.push(<div key={p} className="sc-page" style={{ height: ph, marginBottom: GAP }} id={'pg' + p}>{p >= lo && p <= hi ? <PageView pdf={pdf} n={p} w={pw} h={ph} overlays={overlays} notes={notes} onGoto={onGoto} term={term} /> : <div className="pg blank" style={{ width: pw, height: ph }}><span className="pn">{p}</span></div>}</div>);
  return <div className="sc-wrap" ref={box} onScroll={onScroll} tabIndex={0} aria-label="Book pages, scroll to read"><div className="sc-col" style={{ width: pw }}>{pages}</div></div>;
}
