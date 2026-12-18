export class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
export async function api(path, { method = 'GET', body, signal, raw } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, { method, signal, credentials: 'same-origin', headers: { 'X-Lib': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch (e) { if (e.name === 'AbortError') throw e; throw new ApiError(0, 'You appear to be offline.'); }
  if (raw) return res;
  let data = null; try { data = await res.json(); } catch {}
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status})`);
  return data;
}
export const get = (p, o) => api(p, o);
export const post = (p, body = {}, o) => api(p, { method: 'POST', body, ...o });
export const put = (p, body = {}) => api(p, { method: 'PUT', body });
export const patch = (p, body = {}) => api(p, { method: 'PATCH', body });
export const del = (p) => api(p, { method: 'DELETE' });
// Upload a File/Blob as a raw body with progress (XHR gives upload progress events).
export function upload(path, file, { onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(); x.open('POST', '/api' + path); x.setRequestHeader('X-Lib', '1'); x.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    x.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total, e.loaded, e.total);
    x.onload = () => { let d = null; try { d = JSON.parse(x.responseText); } catch {} x.status < 300 ? resolve(d) : reject(new ApiError(x.status, d?.error || 'Upload failed')); };
    x.onerror = () => reject(new ApiError(0, 'Network error during upload. Check your connection and try again.'));
    x.onabort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal?.addEventListener('abort', () => x.abort());
    x.send(file);
  });
}
export const fmtBytes = (n) => { if (!n) return '0 B'; const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`; };
export const fmtDate = (t, o = { day: 'numeric', month: 'short', year: 'numeric' }) => t ? new Date(t).toLocaleDateString(undefined, o) : '—';
export const fmtDur = (s) => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${m}m` : m ? `${m} min` : `${s}s`; };
export const ago = (t) => { if (!t) return '—'; const d = (Date.now() - t) / 1000; if (d < 60) return 'just now'; if (d < 3600) return `${Math.floor(d / 60)} min ago`; if (d < 86400) return `${Math.floor(d / 3600)} h ago`; if (d < 86400 * 14) return `${Math.floor(d / 86400)} d ago`; return fmtDate(t); };
