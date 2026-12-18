// Tiny HTTP toolkit: router, JSON helpers, streaming uploads, Range file serving, static files.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';

export const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.wasm': 'application/wasm', '.map': 'application/json' };

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
export const fail = (status, msg) => { throw new HttpError(status, msg); };

export function json(res, data, status = 200, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
export async function readJson(req, limit = 2 * 1024 * 1024) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) fail(413, 'Request too large'); chunks.push(c); }
  if (!n) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail(400, 'Invalid JSON'); }
}
// Stream a request body to disk with a hard size cap; returns {size, sha256, head}.
export async function saveBody(req, dest, maxBytes) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const hash = crypto.createHash('sha256'); let size = 0; let head = Buffer.alloc(0);
  const out = fs.createWriteStream(dest);
  try {
    await pipeline(req, async function* (src) {
      for await (const c of src) {
        size += c.length;
        if (size > maxBytes) throw new HttpError(413, `File is larger than the allowed ${Math.round(maxBytes / 1048576)} MB`);
        if (head.length < 16) head = Buffer.concat([head, c]).subarray(0, 16);
        hash.update(c); yield c;
      }
    }, out);
  } catch (e) { fs.rmSync(dest, { force: true }); throw e; }
  return { size, sha256: hash.digest('hex'), head };
}

export function sendFile(req, res, file, { type, cache = 'public, max-age=3600', download, etag = true } = {}) {
  let st; try { st = fs.statSync(file); } catch { return fail(404, 'Not found'); }
  if (!st.isFile()) fail(404, 'Not found');
  const tag = `W/"${st.size}-${Math.floor(st.mtimeMs)}"`;
  const h = { 'Content-Type': type || MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': cache, 'Last-Modified': st.mtime.toUTCString() };
  if (etag) h.ETag = tag;
  if (download) h['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(download)}`;
  if (etag && req.headers['if-none-match'] === tag) { res.writeHead(304, h); return res.end(); }
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range) {
    let start = range[1] === '' ? st.size - parseInt(range[2], 10) : parseInt(range[1], 10);
    let end = range[1] === '' || range[2] === '' ? st.size - 1 : parseInt(range[2], 10);
    end = Math.min(end, st.size - 1);
    if (!(start >= 0) || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    res.writeHead(206, { ...h, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...h, 'Content-Length': st.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

export class Router {
  constructor() { this.routes = []; }
  add(method, pattern, handler) {
    const keys = []; const re = new RegExp('^' + pattern.replace(/:([a-z]+)/gi, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    this.routes.push({ method, re, keys, handler });
  }
  get(p, h) { this.add('GET', p, h); } post(p, h) { this.add('POST', p, h); } put(p, h) { this.add('PUT', p, h); }
  patch(p, h) { this.add('PATCH', p, h); } del(p, h) { this.add('DELETE', p, h); }
  match(method, pathname) {
    for (const r of this.routes) {
      if (r.method !== method && !(method === 'HEAD' && r.method === 'GET')) continue;
      const m = r.re.exec(pathname); if (!m) continue;
      const params = {}; r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { handler: r.handler, params };
    }
    return null;
  }
}
