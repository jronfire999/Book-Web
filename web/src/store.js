// Global app store: config, session, theme, preferences, local-first personal data and the sync engine.
// Personal data (favorites, progress, bookmarks, notes …) is ALWAYS written locally first, queued, and then synced.
import { useSyncExternalStore, useRef } from 'react';
import { api, ApiError } from './api.js';
import { idb, kv } from './idb.js';

const listeners = new Set();
const PREF_DEFAULTS = { shelfStyle: null, wifiOnly: false, autoUpdate: false, downloadQuality: 'original', readerMode: null, sound: true, reducedMotion: null };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
let S = {
  config: null, configError: null, ready: false, user: load('lib.user', null), online: navigator.onLine, theme: localStorage.getItem('lib.theme') || null,
  prefs: { ...PREF_DEFAULTS, ...load('lib.prefs', {}) }, ub: {}, marks: [], notes: [], pending: 0, sync: { state: 'idle', last: load('lib.lastSync', 0), error: null }, toasts: [], authOpen: null, menuOpen: false, searchOpen: false, searchQuery: '',
};
export const getState = () => S;
export function setState(p) { S = { ...S, ...(typeof p === 'function' ? p(S) : p) }; listeners.forEach((l) => l()); }
export function useStore(sel = (s) => s) {
  const last = useRef({ s: null, v: undefined });
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => {
    if (last.current.s === S) return last.current.v;
    const v = sel(S); last.current = { s: S, v: shallowSame(v, last.current.v) ? last.current.v : v }; return last.current.v;
  });
}
const shallowSame = (a, b) => a === b || (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]));

// ---- toasts ----
let tid = 0;
export function toast(msg, { kind = 'info', action, ms = 4200 } = {}) {
  const id = ++tid; setState((s) => ({ toasts: [...s.toasts, { id, msg, kind, action }] }));
  if (ms) setTimeout(() => dismissToast(id), ms);
  return id;
}
export const dismissToast = (id) => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));

// ---- themes / prefs ----
export const THEMES = [
  { id: 'classic', name: 'Classic Library', blurb: 'Warm wooden shelves and a traditional reading-room glow.', swatch: ['#3a2517', '#8a5a33', '#e8c78a'] },
  { id: 'midnight', name: 'Midnight', blurb: 'Deep navy with soft lamplight and polished dark wood.', swatch: ['#0c1424', '#22335a', '#f2c879'] },
  { id: 'minimal', name: 'Minimal White', blurb: 'Clean, bright and quiet — white shelves, ink-black type.', swatch: ['#ffffff', '#dcdcdc', '#222222'] },
  { id: 'vintage', name: 'Vintage', blurb: 'Cream paper, beige oak and classic bookbinding.', swatch: ['#f1e6cf', '#c9a978', '#6b4a2b'] },
  { id: 'emerald', name: 'Emerald', blurb: 'Deep green walls, brass fittings, an old club library.', swatch: ['#0d2a21', '#1d5a46', '#d8b66a'] },
];
export function effectiveTheme(s = S) {
  const t = s.config?.themes; const enabled = (id) => !t || t.enabled[id] !== false;
  if (s.theme && THEMES.some((x) => x.id === s.theme) && enabled(s.theme)) return s.theme;      // user choice wins while it stays available
  const d = t?.default || 'classic'; return enabled(d) ? d : THEMES.find((x) => enabled(x.id))?.id || 'classic';
}
export function applyTheme() {
  const s = S, id = effectiveTheme(s), root = document.documentElement;
  root.dataset.theme = id;
  const ov = s.config?.themes?.overrides?.[id] || {}; const br = s.config?.branding;
  for (const k of ['--bg', '--bg2', '--panel', '--text', '--muted', '--accent', '--wood', '--wood2', '--back']) root.style.removeProperty(k);
  for (const [k, v] of Object.entries(ov)) if (/^--[a-z0-9-]+$/.test(k) && /^[#a-z0-9(),.% -]+$/i.test(v)) root.style.setProperty(k, v);
  if (br?.brandColor && !ov['--accent']) root.style.setProperty('--accent', br.brandColor);
  const FONTS = { 'Classic Serif': "'Iowan Old Style','Palatino Linotype',Palatino,Georgia,serif", 'Modern Serif': "'Charter','Bitstream Charter','Sitka Text',Cambria,serif", 'Humanist Sans': "'Seravek','Gill Sans','Trebuchet MS','Segoe UI',system-ui,sans-serif", 'Geometric Sans': "'Avenir Next',Avenir,'Century Gothic',system-ui,sans-serif", 'System Sans': 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif' };
  root.style.setProperty('--font-head', FONTS[br?.headingFont] || FONTS['Classic Serif']); root.style.setProperty('--font-body', FONTS[br?.bodyFont] || FONTS['Humanist Sans']);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim() || '#2b1d14');
  const style = s.prefs.reducedMotion; root.dataset.motion = style === true ? 'reduce' : style === false ? 'full' : '';
}
export function setTheme(id) { localStorage.setItem('lib.theme', id); setState({ theme: id }); applyTheme(); if (S.user) api('/me', { method: 'PATCH', body: { prefs: { theme: id } } }).catch(() => {}); }
export function setPref(k, v) {
  const prefs = { ...S.prefs, [k]: v }; localStorage.setItem('lib.prefs', JSON.stringify(prefs)); setState({ prefs }); if (k === 'reducedMotion') applyTheme();
  if (S.user && ['shelfStyle', 'wifiOnly', 'autoUpdate'].includes(k)) api('/me', { method: 'PATCH', body: { prefs: { [k]: v } } }).catch(() => {});
}

// ---- config / session ----
export async function loadConfig() {
  try { const c = await api('/config'); setState({ config: c, configError: null }); applyTheme(); return c; }
  catch (e) { setState({ configError: e.message }); throw e; }
}
export const isStaff = () => !!S.user?.isStaff;
export const can = (p) => !!S.user?.perms?.includes(p);
function setUser(u) {
  if (u) localStorage.setItem('lib.user', JSON.stringify(u)); else localStorage.removeItem('lib.user');
  setState({ user: u });
  if (u?.prefs) { if (u.prefs.theme && !localStorage.getItem('lib.theme')) { localStorage.setItem('lib.theme', u.prefs.theme); setState({ theme: u.prefs.theme }); } for (const k of ['shelfStyle', 'wifiOnly', 'autoUpdate']) if (u.prefs[k] !== undefined && localStorage.getItem('lib.prefs') == null) S.prefs[k] = u.prefs[k]; applyTheme(); }
}
export async function init() {
  const onNet = () => { setState({ online: navigator.onLine }); if (navigator.onLine) { refreshSession(); flush(); } };
  addEventListener('online', onNet); addEventListener('offline', () => setState({ online: false }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && navigator.onLine) { flush(); } });
  navigator.serviceWorker?.addEventListener('message', (e) => e.data === 'sync-now' && flush());
  setInterval(() => navigator.onLine && flush(), 60000);
  try { await loadConfig(); } catch {}
  await refreshSession();
  setState({ ready: true });
}
export async function refreshSession() {
  if (!navigator.onLine) { if (S.user) await loadLocal(); return; }
  try {
    const { user } = await api('/me');
    if (!user && S.user) {           // session expired / account blocked while we were away
      const pend = await idb.count('queue'); setUser(null);
      if (pend) toast('You have been signed out. Unsynced changes are kept on this device — sign in again to sync them.', { kind: 'warn', ms: 9000 });
    } else if (user) setUser(user);
    if (user) { await loadLocal(); flush(true); }
  } catch (e) { if (S.user) await loadLocal(); }
}
export async function login(email, password) { const { user } = await api('/auth/login', { method: 'POST', body: { email, password } }); setUser(user); await loadLocal(); flush(true); return user; }
export async function register(name, email, password) { const { user } = await api('/auth/register', { method: 'POST', body: { name, email, password } }); setUser(user); await loadLocal(); return user; }
export async function logout() {
  if (navigator.onLine && S.user) await flushNow().catch(() => {});
  const uid = S.user?.id; const pend = uid ? (await idb.all('queue')).filter((o) => o.uid === uid).length : 0;
  try { await api('/auth/logout', { method: 'POST' }); } catch {}
  if (uid && !pend) await wipeLocal(uid);
  navigator.serviceWorker?.controller?.postMessage('clear-private');
  setUser(null); setState({ ub: {}, marks: [], notes: [], pending: 0 });
  if (pend) toast(`${pend} unsynced change(s) stay on this device and will sync when you sign in again.`, { kind: 'warn', ms: 7000 });
}
async function wipeLocal(uid) {
  for (const o of await idb.all('ubooks')) if (o.uid === uid) await idb.del('ubooks', o.key);
  for (const m of await idb.byIndex('marks', 'u', uid)) await idb.del('marks', m.id);
  for (const n of await idb.byIndex('notes', 'u', uid)) await idb.del('notes', n.id);
}

// ---- local-first personal data ----
const ubKey = (uid, b) => `${uid}:${b}`;
async function loadLocal() {
  const uid = S.user?.id; if (!uid) return;
  const ub = {}; for (const o of await idb.all('ubooks')) if (o.uid === uid) ub[o.bookId] = o;
  const marks = (await idb.byIndex('marks', 'u', uid)).filter((m) => !m.deleted), notes = (await idb.byIndex('notes', 'u', uid)).filter((m) => !m.deleted);
  const pending = (await idb.all('queue')).filter((o) => o.uid === uid).length;
  setState({ ub, marks, notes, pending });
}
let skew = 0; const nowTs = () => Date.now() + skew;
async function patchUb(bookId, patch) {
  const uid = S.user.id; const cur = S.ub[bookId] || { key: ubKey(uid, bookId), uid, bookId };
  const next = { ...cur, ...patch }; await idb.put('ubooks', next); setState((s) => ({ ub: { ...s.ub, [bookId]: next } })); return next;
}
async function enqueue(op) {
  await idb.put('queue', { ...op, uid: S.user.id, opId: crypto.randomUUID?.() || String(Math.random()), ts: op.ts || nowTs() });
  setState((s) => ({ pending: s.pending + 1 })); scheduleFlush();
}
export const ubOf = (s, id) => s.ub[id] || { fav: false, list: false, done: false, page: 0 };
export function requireUser(msg = 'Sign in to save books to your personal library.') { if (S.user) return true; toast(msg, { kind: 'info', action: { label: 'Sign in', run: () => setState({ authOpen: 'login' }) } }); return false; }
export async function setFlag(bookId, kind, value) {   // kind: fav | list | done
  if (!requireUser()) return; const ts = nowTs();
  await patchUb(bookId, { [kind]: value, [kind + 'Ts']: ts, ...(kind === 'done' && value ? { page: S.ub[bookId]?.page || 0 } : {}) });
  await enqueue({ type: kind, bookId, value, ts });
}
export async function setProgress(bookId, page) {
  if (!S.user) return; const ts = nowTs(); await patchUb(bookId, { page, progTs: ts, lastRead: ts }); await enqueue({ type: 'progress', bookId, page, ts });
}
export async function addReadTime(bookId, seconds) { if (!S.user || seconds < 2) return; await enqueue({ type: 'readtime', bookId, seconds: Math.round(seconds) }); }
export async function addBookmark(bookId, page, label = '') {
  if (!requireUser('Sign in to save bookmarks.')) return; const ts = nowTs(); const m = { id: crypto.randomUUID?.() || 'm' + Date.now(), uid: S.user.id, bookId, page, label, ts, deleted: false };
  await idb.put('marks', m); setState((s) => ({ marks: [...s.marks, m] })); await enqueue({ type: 'bookmark', bookId, id: m.id, page, label, ts }); return m;
}
export async function removeBookmark(m) { const ts = nowTs(); await idb.put('marks', { ...m, deleted: true, ts }); setState((s) => ({ marks: s.marks.filter((x) => x.id !== m.id) })); await enqueue({ type: 'bookmark', bookId: m.bookId, id: m.id, page: m.page, deleted: true, ts }); }
export async function saveNote(bookId, page, text, quote = '', id) {
  if (!requireUser('Sign in to take notes.')) return; const ts = nowTs(); const n = { id: id || crypto.randomUUID?.() || 'n' + Date.now(), uid: S.user.id, bookId, page, text, quote, ts, deleted: false };
  await idb.put('notes', n); setState((s) => ({ notes: [...s.notes.filter((x) => x.id !== n.id), n] })); await enqueue({ type: 'note', bookId, id: n.id, page, text, quote, ts }); return n;
}
export async function removeNote(n) { const ts = nowTs(); await idb.put('notes', { ...n, deleted: true, ts }); setState((s) => ({ notes: s.notes.filter((x) => x.id !== n.id) })); await enqueue({ type: 'note', bookId: n.bookId, id: n.id, page: n.page, deleted: true, ts }); }

// ---- sync engine ----
let timer, flushing = false, backoff = 0;
const scheduleFlush = () => { clearTimeout(timer); timer = setTimeout(() => flush(), 900); };
export const flush = (pull = false) => flushNow(pull).catch(() => {});
export async function flushNow(pull = false) {
  if (flushing || !S.user || !navigator.onLine) return; flushing = true; const uid = S.user.id;
  setState((s) => ({ sync: { ...s.sync, state: 'syncing' } }));
  try {
    for (;;) {
      const ops = (await idb.all('queue')).filter((o) => o.uid === uid).slice(0, 100); if (!ops.length) break;
      const t0 = Date.now();
      const r = await api('/sync', { method: 'POST', body: { ops: ops.map(({ seq, uid: _u, ...o }) => o) } });
      skew = r.serverTime - Math.round((t0 + Date.now()) / 2);
      for (const res of r.results) {
        const op = ops.find((o) => o.opId === res.opId); if (!op) continue;
        if (res.status === 'conflict' && res.server) await applyServer(op, res.server);
        await idb.del('queue', op.seq);   // only removed after the server answered — never before a successful sync
      }
      await loadQueueCount();
    }
    if (pull || !S.sync.last) await pullState();
    localStorage.setItem('lib.lastSync', String(Date.now())); backoff = 0;
    setState((s) => ({ sync: { state: 'idle', last: Date.now(), error: null } }));
  } catch (e) {
    if (e.status === 401) { setState((s) => ({ sync: { ...s.sync, state: 'idle', error: 'Signed out — sign in again to sync.' } })); refreshSession(); }
    else { backoff = Math.min(backoff ? backoff * 2 : 5000, 120000); setTimeout(() => flush(), backoff); setState((s) => ({ sync: { ...s.sync, state: 'error', error: e.message } })); }
    throw e;
  } finally { flushing = false; await loadQueueCount(); }
}
async function loadQueueCount() { const uid = S.user?.id; const n = uid ? (await idb.all('queue')).filter((o) => o.uid === uid).length : 0; setState({ pending: n }); }
async function applyServer(op, srv) {
  if (op.type === 'bookmark') { const m = await idb.get('marks', srv.id); if (m) { await idb.put('marks', { ...m, deleted: srv.deleted, page: srv.page, label: srv.label, ts: srv.ts }); } }
  else if (op.type === 'note') { const n = await idb.get('notes', srv.id); if (n) await idb.put('notes', { ...n, deleted: srv.deleted, text: srv.text, page: srv.page, ts: srv.ts }); }
  else if (op.type === 'fav') await patchUb(op.bookId, { fav: srv.fav, favTs: srv.ts });
  else if (op.type === 'list') await patchUb(op.bookId, { list: srv.list, listTs: srv.ts });
  else if (op.type === 'done') await patchUb(op.bookId, { done: srv.done, doneTs: srv.ts });
  else if (op.type === 'progress') await patchUb(op.bookId, { page: srv.page, progTs: srv.ts });
}
export async function pullState() {
  const uid = S.user.id; const st = await api('/me/state');
  for (const b of st.books) {
    const cur = (await idb.get('ubooks', ubKey(uid, b.bookId))) || { key: ubKey(uid, b.bookId), uid, bookId: b.bookId };
    const q = (await idb.all('queue')).filter((o) => o.uid === uid && o.bookId === b.bookId);
    const pend = (t) => q.some((o) => o.type === t);
    const next = { ...cur }; // adopt server values unless a newer local change is still queued
    if (!pend('fav') && b.favTs >= (cur.favTs || 0)) { next.fav = b.fav; next.favTs = b.favTs; }
    if (!pend('list') && b.listTs >= (cur.listTs || 0)) { next.list = b.list; next.listTs = b.listTs; }
    if (!pend('done') && b.doneTs >= (cur.doneTs || 0)) { next.done = b.done; next.doneTs = b.doneTs; }
    if (!pend('progress') && b.progTs >= (cur.progTs || 0)) { next.page = b.page; next.progTs = b.progTs; next.lastRead = b.lastRead; }
    await idb.put('ubooks', next);
  }
  const qIds = new Set((await idb.all('queue')).filter((o) => o.uid === uid).map((o) => o.id));
  for (const m of st.bookmarks) { const loc = await idb.get('marks', m.id); if (!qIds.has(m.id) && (!loc || m.ts >= loc.ts)) await idb.put('marks', { id: m.id, uid, bookId: m.bookId, page: m.page, label: m.label, ts: m.ts, deleted: !!m.deleted }); }
  for (const n of st.notes) { const loc = await idb.get('notes', n.id); if (!qIds.has(n.id) && (!loc || n.ts >= loc.ts)) await idb.put('notes', { id: n.id, uid, bookId: n.bookId, page: n.page, text: n.text, quote: n.quote, ts: n.ts, deleted: !!n.deleted }); }
  await loadLocal();
}
export const syncNow = () => flushNow(true);
