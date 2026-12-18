// Offline book downloads: original PDFs stored in OPFS (IndexedDB chunk fallback), resumable via HTTP Range.
// Offline copies live here — completely separate from the service worker's temporary app caches.
import { useSyncExternalStore } from 'react';
import { api, fmtBytes } from './api.js';
import { idb, kv } from './idb.js';
import { getState, toast } from './store.js';

const CH = 1024 * 1024;      // IndexedDB fallback chunk size
const listeners = new Set(); let table = {}; const active = new Map();
const emit = () => { table = { ...table }; listeners.forEach((l) => l()); };
export const useDownloads = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => table);
export const dlState = (id) => table[id];

// ---- storage back-ends ----
let opfsDir; const hasOpfs = () => !!(navigator.storage?.getDirectory && self.FileSystemFileHandle?.prototype?.createWritable);
async function dir() { return (opfsDir ||= await (await navigator.storage.getDirectory()).getDirectoryHandle('athenaeum-books', { create: true })); }
const fname = (id, v) => `book-${id}-v${v}.pdf`;
const backend = {
  async write(id, v, offset, bytes) {
    if (hasOpfs()) {
      const fh = await (await dir()).getFileHandle(fname(id, v), { create: true }); const w = await fh.createWritable({ keepExistingData: true });
      await w.seek(offset); await w.write(bytes); await w.close(); return;
    }
    // fallback: fixed-size chunks (offset is always chunk-aligned for resume — see start())
    let o = 0; while (o < bytes.length) { const abs = offset + o, idx = Math.floor(abs / CH), within = abs % CH, take = Math.min(CH - within, bytes.length - o);
      const old = within ? (await idb.get('chunks', [id, v, idx]))?.data : null; const buf = new Uint8Array(within + take); if (old) buf.set(old.subarray(0, within)); buf.set(bytes.subarray(o, o + take), within);
      await idb.put('chunks', { bookId: id, version: v, idx, data: buf }); o += take; }
  },
  async blob(id, v) {
    if (hasOpfs()) { try { return await (await (await dir()).getFileHandle(fname(id, v))).getFile(); } catch { return null; } }
    const parts = (await idb.all('chunks')).filter((c) => c.bookId === id && c.version === v).sort((a, b) => a.idx - b.idx); return parts.length ? new Blob(parts.map((p) => p.data), { type: 'application/pdf' }) : null;
  },
  async size(id, v) { if (hasOpfs()) { try { return (await (await (await dir()).getFileHandle(fname(id, v))).getFile()).size; } catch { return 0; } } return (await this.blob(id, v))?.size || 0; },
  async remove(id, v) {
    if (hasOpfs()) { try { await (await dir()).removeEntry(fname(id, v)); } catch {} return; }
    for (const c of await idb.all('chunks')) if (c.bookId === id && c.version === v) await idb.del('chunks', [id, v, c.idx]);
  },
};
export const storageMode = () => (hasOpfs() ? 'OPFS (Origin Private File System)' : 'IndexedDB fallback');

export async function initDownloads() {
  for (const d of await idb.all('downloads')) { if (d.state === 'downloading') d.state = 'paused'; table[d.bookId] = d; }   // interrupted by app close → resumable
  emit();
  navigator.storage?.persist?.().catch(() => {});                 // ask the browser not to evict our data
  addEventListener('online', () => checkUpdates());
  if (navigator.onLine) checkUpdates();
}
export async function storageInfo() {
  let est = {}; try { est = await navigator.storage.estimate(); } catch {}
  let persisted = null; try { persisted = await navigator.storage.persisted(); } catch {}
  const used = Object.values(table).reduce((s, d) => s + (d.received || 0), 0);
  return { quota: est.quota || 0, usage: est.usage || 0, books: used, persisted, mode: storageMode(), supported: !!est.quota };
}
const save = async (d) => { table[d.bookId] = d; await idb.put('downloads', d); emit(); };
const patch = (id, p) => save({ ...table[id], ...p });
export const downloadedBooks = () => idb.all('books');
export const isOffline = (id) => table[id]?.state === 'done';

function wifiBlocked() {
  if (!getState().prefs.wifiOnly) return false;
  const c = navigator.connection; if (!c) return false;       // API not available (Safari/Firefox): cannot tell, so we cannot enforce
  return c.type ? c.type === 'cellular' : !!c.saveData;
}

export async function startDownload(book, detail) {
  const dlInfo = detail?.download; if (dlInfo && !dlInfo.ok) { toast(dlInfo.reason, { kind: 'warn' }); return; }
  if (!navigator.onLine) { toast('You need an internet connection to start a download.', { kind: 'warn' }); return; }
  if (wifiBlocked()) { toast('Wi-Fi only is on, and you are on a mobile connection. Change this in Settings → Downloads.', { kind: 'warn', ms: 6000 }); return; }
  const id = book.id, ver = detail?.book?.version || book.version, total = detail?.book?.pdfSize || book.size || 0;
  const cfg = getState().config?.offline; if (cfg && total > cfg.maxFileMB * 1048576) { toast(`This book (${fmtBytes(total)}) is larger than the ${cfg.maxFileMB} MB offline limit.`, { kind: 'warn' }); return; }
  const info = await storageInfo();
  if (info.supported && total && info.quota - info.usage < total * 1.15) { toast(`Not enough free storage: this book needs ${fmtBytes(total)}, only ${fmtBytes(info.quota - info.usage)} is available. Remove other downloads first.`, { kind: 'error', ms: 8000 }); return; }
  if (cfg && info.books + total > cfg.maxOfflineStorageMB * 1048576) { toast(`Offline storage limit of ${cfg.maxOfflineStorageMB} MB would be exceeded.`, { kind: 'warn', ms: 7000 }); return; }
  const prev = table[id]; if (prev && prev.version !== ver) { await backend.remove(id, prev.version); }
  const meta = { id, title: book.title, author: book.author, subtitle: book.subtitle, language: book.language, pages: book.pages, cover: book.cover, spine: book.spine, ratio: book.ratio, category: book.category, series: book.series, savedAt: Date.now(), ...(detail?.book ? { description: detail.book.description, year: detail.book.year, publisher: detail.book.publisher, isbn: detail.book.isbn, tags: detail.book.tags, coverStyle: detail.book.coverStyle } : {}) };
  await save({ bookId: id, version: ver, state: 'downloading', received: prev && prev.version === ver ? prev.received - (prev.received % CH) : 0, total, error: null, startedAt: Date.now(), meta });
  run(id);
}
async function run(id) {
  const d = table[id]; const ctl = new AbortController(); active.set(id, ctl);
  try {
    let received = d.received;
    const res = await fetch(`/api/books/${id}/pdf?v=${d.version}&dl=1`, { headers: { 'X-Lib': '1', ...(received ? { Range: `bytes=${received}-` } : {}) }, signal: ctl.signal, credentials: 'same-origin' });
    if (!res.ok && res.status !== 206) { let m = `Download failed (${res.status})`; try { m = (await res.json()).error || m; } catch {} throw Object.assign(new Error(m), { fatal: res.status >= 400 && res.status < 500 }); }
    if (res.status === 200 && received) received = 0;                    // server ignored Range → restart from scratch
    const len = +res.headers.get('Content-Length') || 0; const total = received + len || d.total;
    const reader = res.body.getReader(); let buf = [], bufLen = 0, lastEmit = 0;
    const flushBuf = async () => { if (!bufLen) return; const all = new Uint8Array(bufLen); let o = 0; for (const c of buf) { all.set(c, o); o += c.length; } buf = []; bufLen = 0; await backend.write(id, d.version, received, all); received += all.length; };
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buf.push(value); bufLen += value.length;
      if (bufLen >= CH) { await flushBuf(); if (Date.now() - lastEmit > 200) { lastEmit = Date.now(); table[id] = { ...table[id], received, total }; emit(); await idb.put('downloads', table[id]); } }
    }
    await flushBuf();
    if (total && (await backend.size(id, d.version)) < total) throw new Error('The file was cut short. Retry to resume.');
    await idb.put('books', { ...d.meta, version: d.version, size: received, downloadedAt: Date.now() });
    try { const c = await caches.open('lib-covers'); if (d.meta.cover) await c.add(d.meta.cover); } catch {}
    api('/books/'+id+'/reader').then((r) => kv.set('reader:'+id, r)).catch(() => {});
    await patch(id, { state: 'done', received, total: received, error: null, finishedAt: Date.now(), update: false });
    toast(`“${d.meta.title}” is ready to read offline.`, { kind: 'success' });
  } catch (e) {
    if (e.name === 'AbortError') return;
    const quota = e.name === 'QuotaExceededError';
    await patch(id, { state: 'failed', error: quota ? 'Your device ran out of storage. Free some space and retry.' : e.message || 'Download failed', fatal: !!e.fatal });
  } finally { active.delete(id); }
}
export async function pauseDownload(id) { active.get(id)?.abort(); await patch(id, { state: 'paused' }); }
export async function resumeDownload(id) {
  if (!navigator.onLine) return toast('Reconnect to the internet to resume.', { kind: 'warn' });
  if (wifiBlocked()) return toast('Wi-Fi only is on.', { kind: 'warn' });
  await patch(id, { state: 'downloading', error: null }); run(id);
}
export async function cancelDownload(id) { active.get(id)?.abort(); await removeDownload(id); }
export async function removeDownload(id) {
  active.get(id)?.abort(); const d = table[id]; if (!d) return;
  await backend.remove(id, d.version); await idb.del('downloads', id); await idb.del('books', id); delete table[id]; emit();
}
// Returns a Blob URL for reading a downloaded book (null if not stored).
export async function localPdfUrl(id) {
  const d = table[id] || (await idb.get('downloads', id)); if (!d || d.state !== 'done' || d.revoked) return null;
  const b = await backend.blob(id, d.version); return b ? URL.createObjectURL(b) : null;
}
export async function offlineMeta(id) { return idb.get('books', id); }

// ---- version / permission checks (runs when the device is online) ----
export async function checkUpdates() {
  const done = Object.values(table).filter((d) => d.state === 'done'); if (!done.length || !navigator.onLine) return;
  try {
    const rs = await api('/versions', { method: 'POST', body: { ids: done.map((d) => d.bookId) } });
    for (const r of rs) {
      const d = table[r.id]; if (!d) continue;
      if (r.removed || !r.available) { if (!d.revoked) await patch(d.bookId, { revoked: true }); continue; }
      if (d.revoked) await patch(d.bookId, { revoked: false });
      if (r.version !== d.version) {
        await patch(d.bookId, { update: r.version });
        if (getState().prefs.autoUpdate && !wifiBlocked()) { const meta = d.meta; await startUpdate(d.bookId, meta); }
        else toast(`A newer edition of “${d.meta.title}” is available in My Downloads.`, { kind: 'info' });
      }
    }
  } catch {}
}
export async function startUpdate(id, meta) {
  const d = table[id]; const detail = await api('/books/' + id); const old = d.version;
  await startDownload({ ...meta, id, version: detail.book.version, size: detail.book.pdfSize }, detail);
  if (table[id]?.version !== old) await backend.remove(id, old);
}
