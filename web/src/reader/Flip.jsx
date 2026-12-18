// Realistic page-turning engine (original implementation — no flip library).
// The turning leaf is built from N vertical strips nested with preserve-3d; each strip is hinged to the previous one,
// so bending the leaf is just a small extra rotation per strip. Shading, cast shadows, page thickness and the
// revealed page underneath all follow the same progress value `p` (0 = flat on the right, 1 = flat on the left).
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { renderPage, drawTextLayer, DPR } from './pdf.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const D2R = Math.PI / 180;

export const spreadCount = (N, double) => (double ? Math.floor(N / 2) + 1 : N);
export const leftPage = (s, N, double) => (double ? (s === 0 ? null : 2 * s <= N ? 2 * s : null) : null);
export const rightPage = (s, N, double) => (double ? (2 * s + 1 <= N ? 2 * s + 1 : null) : s + 1 <= N ? s + 1 : null);
export const spreadOfPage = (p, double) => (double ? Math.floor(p / 2) : p - 1);

export function PageView({ pdf, n, w, h, text = true, overlays, notes, onGoto, term, className = '' }) {
  const cv = useRef(null), tl = useRef(null); const [ready, setReady] = useState(false);
  useEffect(() => {
    let dead = false; setReady(false); if (!n) return;
    renderPage(pdf, n, w).then((src) => {
      if (dead || !cv.current) return; const c = cv.current, dpr = DPR(); c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      c.getContext('2d', { alpha: false }).drawImage(src, 0, 0, c.width, c.height); setReady(true);
      if (text && tl.current) drawTextLayer(pdf, n, tl.current, w).then(() => { if (!dead) { markNotes(tl.current, notes); markTerm(tl.current, term); } }).catch(() => {});
    }).catch(() => {});
    return () => { dead = true; };
  }, [pdf, n, Math.round(w), Math.round(h), text]);
  useEffect(() => { if (tl.current) markNotes(tl.current, notes); }, [notes]);
  useEffect(() => { if (tl.current) markTerm(tl.current, term); }, [term]);
  if (!n) return <div className={'pg blank ' + className} style={{ width: w, height: h }} />;
  return <div className={'pg ' + className} style={{ width: w, height: h }} data-page={n}>
    <canvas ref={cv} style={{ width: w, height: h }} className={ready ? 'ready' : ''} />{!ready && <div className="pg-load"><span className="spinner" /></div>}
    {text && <div className="textLayer" ref={tl} />}
    {overlays?.filter((o) => o.page === n).map((o) => <Overlay key={o.id} o={o} onGoto={onGoto} />)}
    <div className="paper-tint" /></div>;
}
function markTerm(layer, term) {
  layer.querySelectorAll('.hit').forEach((s) => s.classList.remove('hit')); const t = (term || '').toLocaleLowerCase(); if (!t) return;
  layer.querySelectorAll('span').forEach((s) => { if (s.textContent.toLocaleLowerCase().includes(t)) s.classList.add('hit'); });
}
function markNotes(layer, notes) {
  if (!layer) return; layer.querySelectorAll('.hl').forEach((s) => s.classList.remove('hl'));
  for (const n of notes || []) { const q = (n.quote || '').trim(); if (!q) continue; layer.querySelectorAll('span').forEach((s) => { const t = s.textContent.trim(); if (t.length > 2 && q.includes(t)) s.classList.add('hl'); }); }
}
function Overlay({ o, onGoto }) {
  const st = { left: o.x + '%', top: o.y + '%', width: o.w + '%', height: o.h + '%' };
  const yt = /youtube\.com\/watch\?v=([\w-]+)|youtu\.be\/([\w-]+)/.exec(o.url || ''), vm = /vimeo\.com\/(\d+)/.exec(o.url || '');
  if (o.type === 'link') return <a className="ov link" style={st} href={o.url} target="_blank" rel="noopener noreferrer" title={o.text || o.url} aria-label={o.text || 'External link'} />;
  if (o.type === 'pagelink') return <button className="ov link" style={st} onClick={() => onGoto?.(o.target)} title={`Go to page ${o.target}`} aria-label={`Go to page ${o.target}`} />;
  if (o.type === 'hotspot') return <button className="ov hot" style={st} title={o.text} aria-label={o.text}><span>{o.text}</span></button>;
  if (o.type === 'image') return <img className="ov media" style={st} src={o.url} alt={o.text || ''} loading="lazy" />;
  if (o.type === 'audio') return <div className="ov media" style={st}><audio controls preload="none" src={o.url} style={{ width: '100%' }} /></div>;
  if (o.type === 'video') return <div className="ov media" style={st}>{yt ? <iframe title={o.text || 'Video'} src={`https://www.youtube-nocookie.com/embed/${yt[1] || yt[2]}`} allowFullScreen loading="lazy" /> : vm ? <iframe title={o.text || 'Video'} src={`https://player.vimeo.com/video/${vm[1]}`} allowFullScreen loading="lazy" /> : <video controls preload="none" src={o.url} style={{ width: '100%', height: '100%' }} />}</div>;
  return null;
}

export const FlipBook = forwardRef(function FlipBook({ pdf, N, pw, ph, double, index, onIndex, effect = 'curl', shadow = true, dragEnabled = true, onSound, overlays, notes, onGoto, onBoundary, term }, ref) {
  const [turn, setTurn] = useState(null);                  // {t}
  const leafRef = useRef(null), root = useRef(null), shR = useRef(null), shL = useRef(null), strips = useRef([]);
  const st = useRef({ p: 0, anim: null, built: false, dir: 1, t: 0, drag: null, busy: false }).current;
  const count = spreadCount(N, double); const strips_n = effect === 'curl' ? 16 : 3; const maxBend = effect === 'curl' ? (double ? 62 : 46) : 0; const maxAngle = double ? 180 : 100;
  const dims = useRef({}); dims.current = { pw, ph, double, N, effect, shadow, strips_n, maxBend, maxAngle, count };

  const staticPages = turn ? { l: leftPage(turn.t, N, double), r: double ? rightPage(turn.t + 1, N, double) : rightPage(turn.t + 1, N, double) } : { l: leftPage(index, N, double), r: rightPage(index, N, double) };
  const frontOf = (t) => rightPage(t, N, double), backOf = (t) => (double ? leftPage(t + 1, N, double) : null);

  // ----- build leaf strips (imperative DOM — only done once per turn) -----
  const build = useCallback(async (t) => {
    const { pw, ph, strips_n: S } = dims.current; const leaf = leafRef.current; if (!leaf) return false;
    const fN = frontOf(t), bN = backOf(t); const [fc, bc] = await Promise.all([fN ? renderPage(pdf, fN, pw) : null, bN ? renderPage(pdf, bN, pw) : null]);
    if (!leafRef.current || st.t !== t) return false;
    leaf.replaceChildren(); strips.current = []; const sw = pw / S, dpr = DPR(); let parent = leaf;
    for (let i = 0; i < S; i++) {
      const s = document.createElement('div'); s.className = 'strip'; s.style.cssText = `width:${sw + 0.6}px;height:${ph}px;left:${i ? sw : 0}px;`;
      const mk = (src, back) => {
        const f = document.createElement('div'); f.className = 'sface ' + (back ? 'sback' : 'sfront'); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round((sw + 0.6) * dpr)); c.height = Math.round(ph * dpr); c.style.cssText = `width:100%;height:100%`;
        const ctx = c.getContext('2d', { alpha: false }); ctx.fillStyle = back ? '#f4efe3' : '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        if (src) { const sx = back ? src.width - ((i + 1) * src.width) / S : (i * src.width) / S, swid = src.width / S + 0.6 * (src.width / pw); ctx.drawImage(src, Math.max(0, sx), 0, Math.min(swid, src.width - Math.max(0, sx)), src.height, 0, 0, c.width, c.height); }
        f.appendChild(c); const sh = document.createElement('i'); sh.className = 'sh'; f.appendChild(sh); const tint = document.createElement('i'); tint.className = 'paper-tint'; f.appendChild(tint); return f;
      };
      const fr = mk(fc, false), bk = mk(bc, true); s.append(fr, bk); parent.appendChild(s); strips.current.push({ el: s, fr: fr.querySelector('.sh'), bk: bk.querySelector('.sh') }); parent = s;
    }
    st.built = true; return true;
  }, [pdf, double, N]);

  // ----- apply progress p to the DOM -----
  const apply = useCallback((p) => {
    const { pw, ph, double, strips_n: S, maxBend, maxAngle, shadow } = dims.current; st.p = p;
    const theta = p * maxAngle; const bend = maxBend * Math.sin((theta / maxAngle) * Math.PI);
    const delta = bend / S; const a0 = theta - bend / 2; const leaf = leafRef.current; if (!leaf) return;
    leaf.style.visibility = !double && p > 0.985 ? 'hidden' : 'visible';
    let abs = a0;
    strips.current.forEach((s, i) => {
      const rel = i === 0 ? a0 : delta; abs = i === 0 ? a0 : abs + delta; s.el.style.transform = `rotateY(${-rel}deg)`;
      const a = clamp(abs, 0, 180); const k = Math.sin(a * D2R);                         // 0 when flat, 1 when edge-on
      const light = 0.22 * k + (a > 90 ? 0.1 * (a - 90) / 90 : 0); s.fr.style.opacity = shadow ? light : 0; s.bk.style.opacity = shadow ? light * 0.9 : 0;
    });
    // cast shadows on the pages underneath
    const c = Math.cos(theta * D2R), sn = Math.sin(theta * D2R); const wide = pw * 0.55;
    if (shR.current) { const edge = clamp(c, 0, 1) * pw; shR.current.style.cssText = shadow && c > 0.02 ? `left:${double ? pw : 0}px;width:${pw}px;opacity:${0.55 * sn};background:linear-gradient(90deg,transparent ${Math.max(0, edge - 6)}px,rgba(0,0,0,.55) ${edge}px,rgba(0,0,0,.18) ${edge + wide * 0.35}px,transparent ${edge + wide}px)` : 'display:none'; }
    if (shL.current) { const edge = pw - clamp(-c, 0, 1) * pw; shL.current.style.cssText = double && shadow && c < -0.02 ? `left:0;width:${pw}px;opacity:${0.55 * sn};background:linear-gradient(270deg,transparent ${Math.max(0, pw - edge - 6)}px,rgba(0,0,0,.5) ${pw - edge}px,rgba(0,0,0,.16) ${pw - edge + wide * 0.35}px,transparent ${pw - edge + wide}px)` : 'display:none'; }
  }, []);

  const finish = useCallback((toIndex) => { st.drag = null; st.anim = null; st.busy = false; setTurn(null); st.built = false; if (toIndex !== undefined) onIndex(toIndex); }, [onIndex]);
  const startTurn = useCallback(async (t, p0) => {
    if (st.busy) return false; st.busy = true; st.t = t; st.built = false; st.p = p0; setTurn({ t }); return true;
  }, []);
  // after the turn layer mounts, build the leaf and place it at the start progress
  useLayoutEffect(() => {
    if (!turn) return; let dead = false;
    build(turn.t).then((ok) => { if (dead || !ok) return; apply(st.p); st.ready?.(); });
    return () => { dead = true; };
  }, [turn?.t]);
  const whenBuilt = () => new Promise((res) => { if (st.built) res(); else st.ready = res; });
  const animate = useCallback((from, to, dur, toIndex) => {
    cancelAnimationFrame(st.anim); const t0 = performance.now(); const d = Math.max(120, dur * Math.abs(to - from));
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tick = (now) => { const k = clamp((now - t0) / (reduce ? 1 : d), 0, 1); apply(from + (to - from) * ease(k)); if (k < 1) st.anim = requestAnimationFrame(tick); else finish(toIndex); };
    st.anim = requestAnimationFrame(tick);
  }, [apply, finish]);

  const go = useCallback(async (dir) => {
    if (st.busy) return; const next = index + dir;
    if (next < 0 || next >= count) { onBoundary?.(dir); return; }
    const t = dir > 0 ? index : index - 1; if (!(await startTurn(t, dir > 0 ? 0 : 1))) return; onSound?.(); await whenBuilt();
    animate(dir > 0 ? 0 : 1, dir > 0 ? 1 : 0, 620, dir > 0 ? index + 1 : index - 1);
  }, [index, count, animate, startTurn, onSound, onBoundary]);
  useImperativeHandle(ref, () => ({ next: () => go(1), prev: () => go(-1), busy: () => st.busy }), [go]);
  useEffect(() => () => cancelAnimationFrame(st.anim), []);
  useEffect(() => { if (st.busy) { cancelAnimationFrame(st.anim); finish(); } }, [pw, ph, double]);   // resize mid-turn: bail out cleanly

  // ----- pointer: click edges, drag corners, swipe -----
  const zoneOf = (x) => { // returns 'r' | 'l' | null for an x within the book, plus whether inside the grab zone
    const edge = pw * 0.3; if (double) { if (x >= pw) return { side: 'r', zone: x > 2 * pw - edge }; return { side: 'l', zone: x < edge }; }
    return { side: x > pw / 2 ? 'r' : 'l', zone: x > pw - edge || x < edge };
  };
  const onDown = (e) => {
    if (!dragEnabled || st.busy || e.button > 0 || e.target.closest('.ov,a,button,audio,video,iframe')) return;
    const rect = root.current.getBoundingClientRect(); const x = e.clientX - rect.left; const z = zoneOf(x); if (double && x < 0) return;
    const touch = e.pointerType !== 'mouse';
    if (!touch && !z.zone) return;                    // mouse in the text area → let the user select text
    st.drag = { x0: e.clientX, y0: e.clientY, side: z.side, t0: performance.now(), moved: false, turning: false, id: e.pointerId, hist: [[performance.now(), e.clientX]], touch, rect };
  };
  const onMove = (e) => {
    const d = st.drag; if (!d) { hover(e); return; } if (e.pointerId !== d.id) return;
    d.hist.push([performance.now(), e.clientX]); if (d.hist.length > 6) d.hist.shift();
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    if (!d.turning) {
      if (Math.abs(dx) < 7 || Math.abs(dy) > Math.abs(dx) * 1.4) { if (Math.abs(dy) > 12 && d.touch) st.drag = null; return; }
      const dir = d.side === 'r' ? (dx < 0 ? 1 : 0) : (dx > 0 ? -1 : 0); if (!dir) return; if (index + dir < 0 || index + dir >= count) { st.drag = null; onBoundary?.(dir); return; }
      d.dir = dir; d.turning = true; d.moved = true; try { root.current.setPointerCapture(e.pointerId); } catch {} const t = dir > 0 ? index : index - 1;
      startTurn(t, dir > 0 ? 0.01 : 0.99).then((ok) => { if (!ok) { st.drag = null; return; } onSound?.(); whenBuilt().then(() => d.turning && (d.ready = true)); });
    }
    if (d.ready && st.built) {
      const { maxAngle } = dims.current; const hinge = double ? pw : 0; const x = e.clientX - d.rect.left; const cos = clamp((x - hinge) / pw, -1, 1);
      const theta = Math.acos(cos) / D2R; apply(clamp(theta / maxAngle, 0.004, 0.996));
    }
  };
  const onUp = (e) => {
    const d = st.drag; if (!d || e.pointerId !== d.id && d.id !== undefined && e.type !== 'pointercancel' && false) return; st.drag = null; if (!d) return;
    if (!d.moved) { if (!d.touch || Math.abs(e.clientX - d.x0) < 6) { const z = zoneOf(d.x0 - d.rect.left); if (z.zone) go(d.side === 'r' ? 1 : -1); } return; }
    if (!d.turning) return; try { root.current.releasePointerCapture(e.pointerId); } catch {}
    const h = d.hist; const v = h.length > 1 ? (h[h.length - 1][1] - h[0][1]) / Math.max(1, h[h.length - 1][0] - h[0][0]) : 0; const { maxAngle } = dims.current;
    const theta = st.p * maxAngle; const half = maxAngle / 2;
    const complete = d.dir > 0 ? (v < -0.45 ? true : v > 0.45 ? false : theta > half * 0.62) : (v > 0.45 ? true : v < -0.45 ? false : theta < half * 1.38);
    const target = d.dir > 0 ? (complete ? 1 : 0) : (complete ? 0 : 1); const t = st.t;
    animate(st.p, target, 520, target === 1 ? t + 1 : t);
  };
  const hover = (e) => {   // peel hint when the mouse enters a grab zone
    if (st.busy || !dragEnabled || e.pointerType !== 'mouse' || !root.current) return; const rect = root.current.getBoundingClientRect(); const z = zoneOf(e.clientX - rect.left);
    root.current.dataset.zone = z.zone && (z.side === 'r' ? index < count - 1 : index > 0) ? z.side : '';
  };

  const edgeW = (frac) => Math.round(frac * Math.min(14, Math.max(4, N / 14)));
  const book = double ? 2 * pw : pw;
  const leftFrac = index / Math.max(1, count - 1), rightFrac = 1 - leftFrac;
  return <div className={`flipbook ${double ? 'double' : 'single'} ${turn ? 'turning' : ''}`} ref={root} style={{ width: book, height: ph, '--pw': pw + 'px', '--ph': ph + 'px' }} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => root.current && (root.current.dataset.zone = '')} data-zone="">
    {double && <><i className="stack-l" style={{ width: edgeW(leftFrac) * 2, left: -edgeW(leftFrac) * 2, opacity: index === 0 ? 0 : 1 }} /><i className="stack-r" style={{ width: edgeW(rightFrac) * 2, right: -edgeW(rightFrac) * 2, opacity: index >= count - 1 ? 0 : 1 }} /></>}
    {double && <div className="slot l" style={{ width: pw, height: ph }}>{staticPages.l ? <PageView pdf={pdf} n={staticPages.l} w={pw} h={ph} overlays={overlays} notes={notes} onGoto={onGoto} term={term} className="left" /> : <div className="pg blank" style={{ width: pw, height: ph }} />}</div>}
    <div className="slot r" style={{ left: double ? pw : 0, width: pw, height: ph }}>{staticPages.r ? <PageView pdf={pdf} n={staticPages.r} w={pw} h={ph} overlays={overlays} notes={notes} onGoto={onGoto} term={term} className="right" /> : <div className="pg blank" style={{ width: pw, height: ph }} />}</div>
    {double && <i className="spine-shade" style={{ left: pw - 18, opacity: index === 0 ? 0.5 : 1 }} />}
    <div className="cast cast-r" ref={shR} /><div className="cast cast-l" ref={shL} />
    {turn && <div className="leaf-root" style={{ left: double ? pw : 0, width: 0, height: ph }}><div className="leaf" ref={leafRef} style={{ height: ph }} /></div>}
  </div>;
});
