import { useEffect, useRef, useState } from 'react';
import { api, upload, fmtBytes } from '../api.js';
import { toast } from '../store.js';
import { Icon, Spinner, Modal, useDebounced, Skeleton } from '../ui.jsx';

export const act = async (fn, ok) => { try { const r = await fn(); if (ok) toast(ok, { kind: 'success' }); return r === undefined ? true : r; } catch (e) { toast(e.message || 'Something went wrong', { kind: 'error', ms: 7000 }); return false; } };
export const Page = ({ title, sub, actions, children, narrow }) => <div className={'ad-page ' + (narrow ? 'narrow' : '')}><div className="ad-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div><div className="ad-actions">{actions}</div></div>{children}</div>;
export const Card = ({ title, sub, actions, children, className = '' }) => <section className={'ad-card ' + className}>{(title || actions) && <header><div><h3>{title}</h3>{sub && <p>{sub}</p>}</div><div className="ad-actions">{actions}</div></header>}{children}</section>;
const KIND = { published: 'ok', ready: 'ok', done: 'ok', active: 'ok', draft: 'warn', uploaded: 'info', processing: 'info', thumbnails: 'info', preparing: 'info', running: 'info', queued: 'info', failed: 'bad', blocked: 'bad', suspended: 'warn', archived: 'mute' };
export const LABEL = { uploading: 'Uploading', uploaded: 'Uploaded', processing: 'Processing PDF', thumbnails: 'Generating thumbnails', preparing: 'Preparing flipbook', ready: 'Ready for customization', failed: 'Failed', draft: 'Draft', published: 'Published', archived: 'Archived' };
export const Badge = ({ v, children }) => <span className={'badge ' + (KIND[v] || 'mute')}>{children || LABEL[v] || v}</span>;
export function Pagination({ total, limit, offset, onChange }) {
  if (total <= limit) return total ? <div className="pgn"><small>{total} total</small></div> : null; const page = Math.floor(offset / limit) + 1, pages = Math.ceil(total / limit);
  return <div className="pgn"><button className="btn sm" disabled={page <= 1} onClick={() => onChange((page - 2) * limit)}>Previous</button><span>Page {page} of {pages} · {total} total</span><button className="btn sm" disabled={page >= pages} onClick={() => onChange(page * limit)}>Next</button></div>;
}
export function Sortable({ items, onReorder, render, keyOf = (x) => x.id }) {
  const [drag, setDrag] = useState(null); const [over, setOver] = useState(null);
  const move = (i, d) => { const a = [...items]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; onReorder(a); };
  return <ol className="sortable">{items.map((it, i) => <li key={keyOf(it)} draggable onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = 'move'; }} onDragOver={(e) => { e.preventDefault(); setOver(i); }} onDragEnd={() => { setDrag(null); setOver(null); }}
    onDrop={(e) => { e.preventDefault(); if (drag === null || drag === i) return; const a = [...items]; const [m] = a.splice(drag, 1); a.splice(i, 0, m); setDrag(null); setOver(null); onReorder(a); }} className={(over === i && drag !== null && drag !== i ? 'over ' : '') + (drag === i ? 'dragging' : '')}>
    <span className="grip" aria-hidden="true">⋮⋮</span><div className="grow">{render(it, i)}</div><div className="mv"><button className="icon-btn sm" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><Icon n="up" size={16} /></button><button className="icon-btn sm" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}><Icon n="down" size={16} /></button></div></li>)}</ol>;
}
// ---- tiny SVG charts (real data only) ----
export function Bars({ data, height = 150, fmt = (v) => v, color = 'var(--ad-accent)' }) {
  const max = Math.max(1, ...data.map((d) => d.value)); const w = Math.max(280, data.length * 22);
  if (!data.length) return <p className="muted">No data in this range.</p>;
  return <div className="chart-scroll"><svg viewBox={`0 0 ${w} ${height + 26}`} width="100%" style={{ minWidth: Math.min(w, 560) }} role="img" aria-label="Bar chart">{data.map((d, i) => { const bw = w / data.length; const h = (d.value / max) * height; return <g key={i}><rect x={i * bw + 3} y={height - h} width={Math.max(2, bw - 6)} height={h} rx="3" fill={color}><title>{`${d.label}: ${fmt(d.value)}`}</title></rect>{(data.length <= 14 || i % Math.ceil(data.length / 10) === 0) && <text x={i * bw + bw / 2} y={height + 16} textAnchor="middle" fontSize="10" fill="var(--ad-muted)">{String(d.label).slice(data.length > 14 ? 5 : 0)}</text>}</g>; })}</svg></div>;
}
export function Line({ data, height = 140, fmt = (v) => v }) {
  const max = Math.max(1, ...data.map((d) => d.value)); const w = 520; if (data.length < 2) return <Bars data={data} height={height} fmt={fmt} />;
  const pts = data.map((d, i) => [(i / (data.length - 1)) * (w - 20) + 10, height - (d.value / max) * (height - 10) + 4]);
  return <svg viewBox={`0 0 ${w} ${height + 24}`} width="100%" role="img" aria-label="Line chart"><path d={`M${pts.map((p) => p.join(',')).join('L')}L${pts.at(-1)[0]},${height + 4}L${pts[0][0]},${height + 4}Z`} fill="var(--ad-accent)" opacity=".15" /><path d={`M${pts.map((p) => p.join(',')).join('L')}`} fill="none" stroke="var(--ad-accent)" strokeWidth="2.5" strokeLinejoin="round" />
    {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="3" fill="var(--ad-accent)"><title>{`${data[i].label}: ${fmt(data[i].value)}`}</title></circle>)}{[0, Math.floor(data.length / 2), data.length - 1].map((i) => <text key={i} x={pts[i][0]} y={height + 20} fontSize="10" textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'} fill="var(--ad-muted)">{data[i].label.slice(5)}</text>)}</svg>;
}
export function HBars({ data, fmt = (v) => v }) {
  const max = Math.max(1, ...data.map((d) => d.value)); if (!data.length) return <p className="muted">No data in this range.</p>;
  return <div className="hbars">{data.map((d, i) => <div key={i}><span title={d.label}>{d.label}</span><div><i style={{ width: (d.value / max) * 100 + '%' }} /></div><b>{fmt(d.value)}</b></div>)}</div>;
}
export function ImageField({ label, value, onChange, hint, accept = 'image/png,image/jpeg,image/webp,image/gif' }) {
  const [busy, setBusy] = useState(false); const input = useRef(null);
  const pick = async (f) => { if (!f) return; setBusy(true); try { const r = await upload('/admin/assets', f); onChange(r.file); } catch (e) { toast(e.message, { kind: 'error' }); } finally { setBusy(false); } };
  return <div className="field"><span>{label}</span><div className="imgfield">{value ? <img src={`/media/${value}`} alt="" /> : <div className="ph"><Icon n="image" size={26} /></div>}<div><input ref={input} type="file" accept={accept} hidden onChange={(e) => pick(e.target.files[0])} />
    <button type="button" className="btn sm" onClick={() => input.current.click()} disabled={busy}>{busy ? <Spinner size={14} /> : value ? 'Replace' : 'Upload'}</button>{value && <button type="button" className="btn sm ghost" onClick={() => onChange('')}>Remove</button>}</div></div>{hint && <small>{hint}</small>}</div>;
}
export function BookPicker({ open, onClose, selected, onDone, title = 'Choose books', single, publishedOnly }) {
  const [q, setQ] = useState(''); const dq = useDebounced(q); const [sel, setSel] = useState(selected || []); const [res, setRes] = useState({ items: [], total: 0 }); const [loading, setLoading] = useState(false);
  useEffect(() => { if (open) setSel(selected || []); }, [open]);
  useEffect(() => { if (!open) return; setLoading(true); api(`/admin/books?q=${encodeURIComponent(dq)}&limit=40&sort=title${publishedOnly ? '&status=published' : ''}`).then(setRes).finally(() => setLoading(false)); }, [open, dq]);
  if (!open) return null;
  const toggle = (b) => setSel((s) => (single ? [b.id] : s.includes(b.id) ? s.filter((x) => x !== b.id) : [...s, b.id]));
  return <Modal title={title} wide onClose={onClose} footer={<><span className="muted" style={{ marginRight: 'auto' }}>{sel.length} selected</span><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => { onDone(sel, res.items); onClose(); }}>Done</button></>}>
    <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search books" aria-label="Search books" autoFocus style={{ marginBottom: 12 }} />
    <div className="pick-list">{loading && !res.items.length ? <Skeleton h={50} /> : res.items.map((b) => <label key={b.id} className={'pick ' + (sel.includes(b.id) ? 'on' : '')}><input type={single ? 'radio' : 'checkbox'} checked={sel.includes(b.id)} onChange={() => toggle(b)} /><img src={b.cover} alt="" loading="lazy" /><span><b>{b.title}</b><small>{b.author} · <Badge v={b.status} /></small></span></label>)}</div></Modal>;
}
export const useDirty = () => { const [dirty, setDirty] = useState(false); useEffect(() => { const h = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } }; addEventListener('beforeunload', h); return () => removeEventListener('beforeunload', h); }, [dirty]); return [dirty, setDirty]; };
export { fmtBytes };
