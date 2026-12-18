import { useEffect, useRef, useState, useId } from 'react';
import { useStore, dismissToast } from './store.js';

const P = {
  search: 'M11 4a7 7 0 1 0 4.2 12.6l4.1 4.1 1.4-1.4-4.1-4.1A7 7 0 0 0 11 4Zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z',
  user: 'M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.4 0-8 2.2-8 5v1.5h16V19c0-2.8-3.6-5-8-5Z',
  dots: 'M12 5.5a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Zm0 8.3a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Zm0 8.3a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z',
  close: 'M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6Z',
  left: 'M15.5 4.5 14 3l-9 9 9 9 1.5-1.5L8 12Z', right: 'M8.5 4.5 10 3l9 9-9 9-1.5-1.5L16 12Z', down: 'M4.5 8.5 3 10l9 9 9-9-1.5-1.5L12 16Z', up: 'M4.5 15.5 3 14l9-9 9 9-1.5 1.5L12 8Z',
  heart: 'M12 21s-7.5-4.6-9.6-9.3C.9 8.2 3 4.5 6.6 4.5c2 0 3.6 1 5.4 3 1.8-2 3.4-3 5.4-3 3.6 0 5.7 3.7 4.2 7.2C19.500 16.400 12 21 12 21Z',
  bookmark: 'M6 3h12v18l-6-4.5L6 21Z', list: 'M4 6h16v2H4Zm0 5h16v2H4Zm0 5h10v2H4Z', clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 5h-2v6l5 3 1-1.700-4-2.300Z',
  check: 'M9 16.2 4.800 12l-1.400 1.400L9 19 21 7l-1.400-1.400Z', history: 'M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2.100 5l-1.400 1.400A9 9 0 1 0 13 3Zm-1 5v5l4.300 2.500.8-1.300-3.600-2.100V8Z',
  eye: 'M12 5C6.500 5 2.700 9.200 1 12c1.700 2.800 5.500 7 11 7s9.300-4.200 11-7c-1.700-2.800-5.500-7-11-7Zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-2a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  chart: 'M4 20V4h2v14h14v2Zm4-4v-5h3v5Zm5 0V7h3v9Zm5 0v-7h3v7Z', palette: 'M12 3a9 9 0 1 0 0 18c1.400 0 2-1 1.500-2.200-.5-1.200.2-2.300 1.600-2.300H17a4 4 0 0 0 4-4c0-5-4-9.500-9-9.500ZM7.500 12a1.300 1.300 0 1 1 0-2.600 1.300 1.300 0 0 1 0 2.600Zm3-4a1.300 1.300 0 1 1 0-2.600 1.300 1.300 0 0 1 0 2.600Zm5 0a1.300 1.300 0 1 1 0-2.600 1.300 1.300 0 0 1 0 2.600Z',
  gear: 'M19.400 13a7.500 7.500 0 0 0 0-2l2.100-1.600-2-3.500-2.500 1a7.700 7.700 0 0 0-1.700-1L15 3h-4l-.4 2.800c-.6.200-1.200.6-1.700 1l-2.500-1-2 3.500L6.600 11a7.500 7.500 0 0 0 0 2l-2.100 1.600 2 3.500 2.500-1c.5.400 1.100.8 1.700 1L11 21h4l.4-2.800c.6-.2 1.200-.6 1.700-1l2.500 1 2-3.500ZM13 15.500a3.500 3.500 0 1 1 0-7 3.500 3.500 0 0 1 0 7Z',
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 15h-2v-6h2Zm0-8h-2V7h2Z', help: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 16h-2v-2h2Zm1.500-6.200c-.8.700-1.500 1.200-1.500 2.200h-2c0-1.800 1-2.600 1.800-3.300.6-.5 1.200-.9 1.200-1.700 0-.8-.7-1.500-1.700-1.500S10 8.200 10 9H8c0-2 1.600-3.500 4-3.500s3.700 1.500 3.700 3c0 1.400-.7 2.100-1.200 2.300Z',
  book: 'M5 3h12a2 2 0 0 1 2 2v14H7a2 2 0 0 0-2 2ZM7 5v11.300c.3-.2.700-.3 1-.3h9V5Z', library: 'M3 4h4v16H3Zm5 2h4v14H8Zm5-1.500 3.800-1 3.800 14.500-3.800 1Z',
  download: 'M11 3h2v9.200l3.300-3.300 1.400 1.400L12 16l-5.700-5.700 1.400-1.400L11 12.200Zm-7 14h2v2h12v-2h2v4H4Z', install: 'M5 3h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-5v2h3v2H7v-2h3v-2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm7 3-4 4h3v4h2v-4h3Z',
  play: 'M8 5v14l11-7Z', pause: 'M6 5h4v14H6Zm8 0h4v14h-4Z', trash: 'M9 3h6l1 2h4v2H4V5h4Zm-3 6h12l-1 12H7Z', plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6Z', minus: 'M5 11h14v2H5Z', edit: 'M3 17.300V21h3.700L18.300 9.400l-3.700-3.700Zm17.700-10.600a1 1 0 0 0 0-1.400l-2.300-2.300a1 1 0 0 0-1.400 0l-1.800 1.800 3.700 3.700Z',
  upload: 'M11 16V7.800L7.700 11.100 6.300 9.700 12 4l5.700 5.700-1.400 1.400L13 7.800V16Zm-7 1h2v2h12v-2h2v4H4Z', cloudoff: 'M2.800 2.800 1.400 4.200 5 7.800A6 6 0 0 0 6 20h12.200l1.600 1.600 1.400-1.400ZM19.400 10A7.500 7.500 0 0 0 9 5.400l1.500 1.500A5.500 5.500 0 0 1 17.400 11H18a4 4 0 0 1 1.600 7.600l1.500 1.500A6 6 0 0 0 19.400 10Z', sync: 'M12 4V1L8 5l4 4V6a6 6 0 0 1 5.200 9l1.500 1.500A8 8 0 0 0 12 4Zm-5.200 3.500L5.300 6A8 8 0 0 0 12 20v3l4-4-4-4v3a6 6 0 0 1-5.200-9.500Z',
  fullscreen: 'M5 5h5v2H7v3H5Zm9 0h5v5h-2V7h-3ZM5 14h2v3h3v2H5Zm12 0h2v5h-5v-2h3Z', share: 'M18 16a3 3 0 0 0-2 .8l-7-4a3 3 0 0 0 0-1.600l7-4A3 3 0 1 0 15 5l-7 4a3 3 0 1 0 0 6l7 4a3 3 0 1 0 3-3Z', print: 'M7 3h10v4H7Zm-3 5h16a1 1 0 0 1 1 1v8h-4v4H6v-4H3V9a1 1 0 0 1 1-1Zm4 7v4h8v-4Z',
  sound: 'M3 9v6h4l5 4V5L7 9Zm13.500 3a4.500 4.500 0 0 0-2.500-4v8a4.500 4.500 0 0 0 2.500-4ZM14 3.200v2.100a7 7 0 0 1 0 13.400v2.100a9 9 0 0 0 0-17.600Z', mute: 'M3 9v6h4l5 4V5L7 9Zm13.600 3 2.400-2.400-1.400-1.400L15.200 10.600 12.800 8.200l-1.400 1.400L13.800 12l-2.400 2.400 1.400 1.400 2.400-2.400 2.400 2.400L19 14.400Z',
  zoomin: 'M15.500 14h-.8l-.3-.3A6.500 6.500 0 1 0 14 15.500l.3.300v.8l5 5 1.500-1.500Zm-6 0a4.500 4.500 0 1 1 0-9 4.500 4.500 0 0 1 0 9Zm.5-7H9v2H7v1h2v2h1v-2h2V9h-2Z', zoomout: 'M15.500 14h-.8l-.3-.3A6.500 6.500 0 1 0 14 15.500l.3.300v.8l5 5 1.500-1.500Zm-6 0a4.500 4.500 0 1 1 0-9 4.500 4.500 0 0 1 0 9ZM7 9h5v1H7Z',
  toc: 'M3 5h2v2H3Zm4 0h14v2H7ZM3 11h2v2H3Zm4 0h14v2H7ZM3 17h2v2H3Zm4 0h14v2H7Z', note: 'M5 3h14a2 2 0 0 1 2 2v10l-6 6H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm9 17v-4a2 2 0 0 1 2-2h4ZM7 8h10v2H7Zm0 4h6v2H7Z', grid: 'M4 4h7v7H4Zm9 0h7v7h-7ZM4 13h7v7H4Zm9 0h7v7h-7Z', shield: 'M12 2 4 5v6c0 5 3.400 9.700 8 11 4.600-1.300 8-6 8-11V5Z',
  users: 'M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm0 2c-2.300 0-7 1.200-7 3.500V19h14v-2.500C15 14.200 10.300 13 8 13Zm8 0c-.3 0-.6 0-1 .1 1.200.8 2 2 2 3.400V19h6v-2.500c0-2.300-4.700-3.500-7-3.500Z', layers: 'M12 2 1 8l11 6 9-4.900V17h2V8ZM5 13.200v4L12 21l7-3.800v-4L12 17Z', image: 'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm2 12h12l-3.500-4.500-3 3.800L9 12Zm2-8a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3Z',
  home: 'M12 3 2 12h3v8h5v-6h4v6h5v-8h3Z', moon: 'M20 14.500A8 8 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500Z', warn: 'M12 2 1 21h22Zm1 15h-2v-2h2Zm0-4h-2V9h2Z', link: 'M10.600 13.400a4 4 0 0 1 0-5.700l3-3a4 4 0 0 1 5.700 5.700l-1.700 1.700-1.400-1.400 1.700-1.700a2 2 0 0 0-2.900-2.900l-3 3a2 2 0 0 0 0 2.900Zm2.800-2.800a4 4 0 0 1 0 5.700l-3 3a4 4 0 0 1-5.700-5.700l1.700-1.700 1.400 1.400-1.700 1.700a2 2 0 0 0 2.900 2.900l3-3a2 2 0 0 0 0-2.900Z',
  menu: 'M3 6h18v2H3Zm0 5h18v2H3Zm0 5h18v2H3Z', logout: 'M10 3h9a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-9v-2h9V5h-9Zm-.700 5.500L10.700 7.100 15.600 12l-4.900 4.900-1.400-1.400 2.500-2.500H3v-2h8.800Z', star: 'M12 2l3 6.500 7 .8-5.200 4.800 1.500 7L12 17.400 5.700 21l1.500-7L2 9.300l7-.8Z', refresh: 'M17.600 6.400A8 8 0 1 0 20 12h-2a6 6 0 1 1-1.800-4.300L13 11h8V3Z', copy: 'M8 3h11a2 2 0 0 1 2 2v12h-2V5H8Zm-3 4h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z', lock: 'M12 2a5 5 0 0 0-5 5v3H5v12h14V10h-2V7a5 5 0 0 0-5-5Zm-3 8V7a3 3 0 0 1 6 0v3Z',
  database: 'M12 3C7 3 3 4.300 3 6v12c0 1.700 4 3 9 3s9-1.300 9-3V6c0-1.700-4-3-9-3Zm0 2c4 0 7 .9 7 1s-3 1-7 1-7-.9-7-1 3-1 7-1Z', globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm6.900 9h-3a15 15 0 0 0-1.200-5.600A8 8 0 0 1 18.900 11ZM12 4c.8 1 1.700 3 2 7h-4c.3-4 1.200-6 2-7ZM9.300 5.400A15 15 0 0 0 8.100 11h-3a8 8 0 0 1 4.200-5.600ZM5.100 13h3a15 15 0 0 0 1.200 5.600A8 8 0 0 1 5.100 13ZM12 20c-.8-1-1.700-3-2-7h4c-.3 4-1.200 6-2 7Zm2.700-1.400A15 15 0 0 0 15.900 13h3a8 8 0 0 1-4.200 5.600Z',
};
export function Icon({ n, size = 20, className = '', ...p }) {
  return <svg className={'ic ' + className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false" {...p}><path d={P[n] || P.info} /></svg>;
}
export function Spinner({ size = 22 }) { return <span className="spinner" style={{ width: size, height: size }} role="status" aria-label="Loading" />; }
export const Skeleton = ({ w = '100%', h = 16, r = 6, style }) => <span className="skel" style={{ width: w, height: h, borderRadius: r, ...style }} />;

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => (
    <div key={t.id} className={'toast ' + t.kind}><span>{t.msg}</span>{t.action && <button className="btn sm ghost" onClick={() => { t.action.run(); dismissToast(t.id); }}>{t.action.label}</button>}<button className="x" aria-label="Dismiss" onClick={() => dismissToast(t.id)}><Icon n="close" size={16} /></button></div>))}</div>;
}

export function useEscape(fn, on = true) { useEffect(() => { if (!on) return; const h = (e) => e.key === 'Escape' && fn(e); addEventListener('keydown', h); return () => removeEventListener('keydown', h); }, [fn, on]); }
// Focus trap + restore for dialogs/drawers.
export function useFocusTrap(open) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open || !ref.current) return; const prev = document.activeElement, el = ref.current;
    const f = () => [...el.querySelectorAll('a[href],button:not([disabled]),input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter((x) => x.offsetParent !== null);
    (f()[0] || el).focus?.();
    const h = (e) => { if (e.key !== 'Tab') return; const l = f(); if (!l.length) return; const a = l[0], z = l[l.length - 1]; if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); } };
    el.addEventListener('keydown', h); return () => { el.removeEventListener('keydown', h); prev?.focus?.(); };
  }, [open]);
  return ref;
}
export function Modal({ open = true, onClose, title, children, wide, footer, className = '' }) {
  useEscape(() => onClose?.(), open); const ref = useFocusTrap(open); const id = useId();
  if (!open) return null;
  return <div className="modal-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
    <div className={'modal ' + (wide ? 'wide ' : '') + className} role="dialog" aria-modal="true" aria-labelledby={id} ref={ref} tabIndex={-1}>
      <header><h2 id={id}>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon n="close" /></button></header>
      <div className="modal-body">{children}</div>{footer && <footer>{footer}</footer>}</div></div>;
}
let confirmResolve; let setConfirmState;
export const confirmDialog = (o) => new Promise((res) => { confirmResolve = res; setConfirmState?.(o); });
export function ConfirmHost() {
  const [o, set] = useState(null); setConfirmState = set; const [txt, setTxt] = useState('');
  const done = (v) => { set(null); setTxt(''); confirmResolve?.(v); };
  if (!o) return null;
  return <Modal title={o.title || 'Are you sure?'} onClose={() => done(false)} footer={<><button className="btn ghost" onClick={() => done(false)}>{o.cancel || 'Cancel'}</button>
    <button className={'btn ' + (o.danger ? 'danger' : 'primary')} disabled={o.type && txt !== o.type} onClick={() => done(true)}>{o.confirm || 'Confirm'}</button></>}>
    <p className="muted-p">{o.message}</p>{o.type && <label className="field"><span>Type <b>{o.type}</b> to confirm</span><input value={txt} onChange={(e) => setTxt(e.target.value)} autoFocus /></label>}</Modal>;
}
export function Switch({ checked, onChange, label, disabled, hint }) {
  return <label className={'switch ' + (disabled ? 'dis' : '')}><input type="checkbox" role="switch" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /><i /><span>{label}{hint && <small>{hint}</small>}</span></label>;
}
export function Empty({ icon = 'book', title, children, action }) {
  return <div className="empty"><Icon n={icon} size={42} /><h3>{title}</h3>{children && <p>{children}</p>}{action}</div>;
}
export function ErrorState({ error, retry }) {
  return <div className="empty err"><Icon n={error?.status === 0 ? 'cloudoff' : 'warn'} size={42} /><h3>{error?.status === 0 ? 'You’re offline' : 'Something went wrong'}</h3><p>{error?.message || 'Please try again.'}</p>{retry && <button className="btn primary" onClick={retry}>Try again</button>}</div>;
}
// Simple async data hook with loading/error + reload.
export function useAsync(fn, deps = []) {
  const [st, set] = useState({ loading: true, data: null, error: null }); const n = useRef(0);
  const run = () => { const k = ++n.current; set((s) => ({ ...s, loading: true, error: null })); Promise.resolve().then(fn).then((data) => k === n.current && set({ loading: false, data, error: null }), (error) => k === n.current && set({ loading: false, data: null, error })); };
  useEffect(run, deps); return { ...st, reload: run, setData: (d) => set((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}
export function useDebounced(v, ms = 250) { const [d, set] = useState(v); useEffect(() => { const t = setTimeout(() => set(v), ms); return () => clearTimeout(t); }, [v, ms]); return d; }
export const Field = ({ label, hint, children, className = '' }) => <label className={'field ' + className}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
