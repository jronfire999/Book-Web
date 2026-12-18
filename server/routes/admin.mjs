// Admin Control Center API. EVERY route is authorised on the server via need(); hiding UI is never the only guard.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, get, run, tx, now, J, db, DIRS, DATA, slugify, uniqueSlug, getSetting, setSetting, allSettings, DEFAULTS } from '../lib/db.mjs';
import { fail, json, readJson, saveBody, sendFile } from '../lib/http.mjs';
import { PERMS, ROLES, effectivePerms, audit, publicUser } from '../lib/auth.mjs';
import { summary, detail, searchBooks, collectionDetail, shelfBooks } from '../lib/books.mjs';
import { enqueue, retryJob, pdfInfo, ocrStatus, thumbDir, pdfPath, toolAvailable } from '../lib/jobs.mjs';

const MAX_PDF = (+process.env.LIB_MAX_PDF_MB || 500) * 1048576;
export const need = (ctx, ...perms) => {
  if (!ctx.user) fail(401, 'Please sign in.');
  const p = effectivePerms(ctx.user);
  if (!perms.some((x) => p.has(x))) fail(403, 'You do not have permission to do this.');
};
const IMG = [[Buffer.from([0xff, 0xd8, 0xff]), 'jpg'], [Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'png'], [Buffer.from('GIF8'), 'gif'], [Buffer.from('RIFF'), 'webp']];
async function saveImage(req, max = 8 * 1048576) {
  const tmp = path.join(DIRS.assets, '_up_' + crypto.randomBytes(6).toString('hex'));
  const { head } = await saveBody(req, tmp, max);
  let ext = IMG.find(([m]) => head.subarray(0, m.length).equals(m))?.[1];
  if (ext === 'webp' && head.toString('latin1', 8, 12) !== 'WEBP') ext = null;
  if (!ext && /^\s*<svg|^<\?xml/.test(fs.readFileSync(tmp, 'utf8').slice(0, 200)) && false) ext = 'svg'; // SVG uploads disabled (script risk)
  if (!ext) { fs.rmSync(tmp, { force: true }); fail(400, 'Unsupported image. Use JPG, PNG, WebP or GIF.'); }
  const name = crypto.randomBytes(10).toString('hex') + '.' + ext;
  fs.renameSync(tmp, path.join(DIRS.assets, name));
  return name;
}
const dirSize = (d) => { let n = 0; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); n += e.isDirectory() ? dirSize(p) : fs.statSync(p).size; } } catch {} return n; };
const reorder = (table, col, ids, where = '', ...w) => tx(() => ids.forEach((id, i) => run(`UPDATE ${table} SET ${col}=? WHERE id=? ${where}`, i, id, ...w)));
const pick = (b, keys) => Object.fromEntries(keys.filter((k) => k in b).map((k) => [k, b[k]]));
function update(table, id, patch) {
  const k = Object.keys(patch); if (!k.length) return;
  run(`UPDATE ${table} SET ${k.map((x) => x + '=?').join(',')} WHERE id=?`, ...k.map((x) => (patch[x] !== null && typeof patch[x] === 'object' ? JSON.stringify(patch[x]) : typeof patch[x] === 'boolean' ? +patch[x] : patch[x])), id);
}
const str = (v, n = 500) => String(v ?? '').slice(0, n);

function adminBook(b) {
  const s = summary(b);
  const v = b.active_version ? get('SELECT * FROM book_versions WHERE id=?', b.active_version) : null;
  const ser = get(`SELECT c.id,c.name,cb.position no FROM collection_books cb JOIN collections c ON c.id=cb.collection_id WHERE cb.book_id=? AND c.kind='series' LIMIT 1`, b.id);
  const cols = all(`SELECT c.id,c.name,c.kind FROM collection_books cb JOIN collections c ON c.id=cb.collection_id WHERE cb.book_id=?`, b.id);
  const job = get('SELECT * FROM jobs WHERE book_id=? ORDER BY id DESC LIMIT 1', b.id);
  return { ...s, ...detail(b), status: b.status, state: b.processing_state, error: b.processing_error, categoryId: b.category_id, subcategoryId: b.subcategory_id, readerConfig: J(b.reader_config, {}), downloadAllowed: b.download_allowed, coverMode: b.cover_mode,
    coverStyle: b.cover_style, coverPos: J(b.cover_pos, { x: 50, y: 50, zoom: 1 }), frontCover: b.front_cover, backCoverFile: b.back_cover, thumbFile: b.thumb, autoCover: b.auto_cover, createdAt: b.created_at, updatedAt: b.updated_at, size: v?.size || 0,
    seriesAdmin: ser ? { id: ser.id, name: ser.name, no: ser.no } : null, collections: cols, job: job && { id: job.id, state: job.state, type: job.type, progress: job.progress, error: job.error }, pageW: b.page_w, pageH: b.page_h };
}
function setSeries(bookId, name, no) {
  tx(() => {
    run(`DELETE FROM collection_books WHERE book_id=? AND collection_id IN (SELECT id FROM collections WHERE kind='series')`, bookId);
    if (!name) return;
    let c = get("SELECT * FROM collections WHERE name=? COLLATE NOCASE AND kind='series'", name);
    if (!c) { const id = run("INSERT INTO collections(name,slug,kind,created_at,status) VALUES(?,?,'series',?,'published')", name, uniqueSlug('collections', name), now()).lastInsertRowid; c = { id: Number(id) }; }
    run('INSERT OR REPLACE INTO collection_books(collection_id,book_id,position) VALUES(?,?,?)', c.id, bookId, Math.max(0, Math.round(+no || 1)));
  });
}
const dropFiles = (b) => { fs.rmSync(path.join(DIRS.pdf, String(b.id)), { recursive: true, force: true }); fs.rmSync(path.join(DIRS.thumbs, String(b.id)), { recursive: true, force: true }); };

export function register(r) {
  const A = (m, p, perms, h) => r[m === 'delete' ? 'del' : m](p, async (ctx) => { need(ctx, ...perms); return h(ctx); });
  const body = (ctx) => readJson(ctx.req);

  // ---------- dashboard ----------
  A('get', '/api/admin/dashboard', ['dashboard.view'], ({ res, user }) => {
    const c = (sql, ...p) => get(sql, ...p).n;
    const d = {
      books: c('SELECT COUNT(*) n FROM books'), published: c("SELECT COUNT(*) n FROM books WHERE status='published'"), drafts: c("SELECT COUNT(*) n FROM books WHERE status='draft'"), archived: c("SELECT COUNT(*) n FROM books WHERE status='archived'"),
      categories: c('SELECT COUNT(*) n FROM categories'), collections: c("SELECT COUNT(*) n FROM collections WHERE kind='collection'"), series: c("SELECT COUNT(*) n FROM collections WHERE kind='series'"),
      users: c("SELECT COUNT(*) n FROM users"), activeUsers: c("SELECT COUNT(DISTINCT user_id) n FROM events WHERE ts>? AND user_id IS NOT NULL", now() - 30 * 86400000),
      views: c('SELECT COALESCE(SUM(views),0) n FROM books'), readingSeconds: c("SELECT COALESCE(SUM(value),0) n FROM events WHERE kind='read'"), readingSessions: c("SELECT COUNT(*) n FROM events WHERE kind='read'"),
      downloads: c("SELECT COUNT(*) n FROM events WHERE kind='download'"), storage: dirSize(DIRS.pdf) + dirSize(DIRS.thumbs) + dirSize(DIRS.assets),
      processing: c("SELECT COUNT(*) n FROM jobs WHERE state IN ('queued','running')"), failedJobs: c("SELECT COUNT(*) n FROM jobs WHERE state='failed'"),
      recentUploads: all('SELECT * FROM books ORDER BY created_at DESC LIMIT 6').map(adminBook).map((b) => ({ id: b.id, title: b.title, cover: b.cover, status: b.status, state: b.state, at: b.createdAt, author: b.author })),
      recentPublished: all("SELECT * FROM books WHERE published_at IS NOT NULL ORDER BY published_at DESC LIMIT 6").map((b) => ({ id: b.id, title: b.title, cover: summary(b).cover, at: b.published_at, author: b.author })),
      recentUsers: all("SELECT id,name,email,role,created_at FROM users ORDER BY created_at DESC LIMIT 6"),
    };
    json(res, d);
  });

  // ---------- books ----------
  A('get', '/api/admin/books', ['books.view'], ({ res, query }) => {
    const rr = searchBooks({ ...query, limit: Math.min(+query.limit || 20, 100) }, { admin: true });
    json(res, { total: rr.total, offset: rr.offset, limit: rr.limit, items: rr.rows.map(adminBook),
      authors: all("SELECT DISTINCT author FROM books WHERE author<>'' ORDER BY author").map((x) => x.author) });
  });
  A('get', '/api/admin/books/:id', ['books.view'], ({ res, params }) => {
    const b = get('SELECT * FROM books WHERE id=?', params.id); if (!b) fail(404, 'Book not found');
    json(res, { book: adminBook(b), versions: all('SELECT id,version_no,original_name,size,pages,created_at,note,sha256 FROM book_versions WHERE book_id=? ORDER BY version_no DESC', b.id).map((v) => ({ ...v, active: v.id === b.active_version })),
      jobs: all('SELECT * FROM jobs WHERE book_id=? ORDER BY id DESC LIMIT 10', b.id), overlays: all('SELECT * FROM overlays WHERE book_id=? ORDER BY page,id', b.id).map((o) => ({ id: o.id, page: o.page, type: o.type, x: o.x, y: o.y, w: o.w, h: o.h, ...J(o.data, {}) })) });
  });

  // Upload one complete PDF (raw body, streamed to disk). Validates magic bytes + integrity, then queues background processing.
  A('post', '/api/admin/books/upload', ['books.write'], async (ctx) => {
    const { req, res, query, user } = ctx;
    const orig = str(query.name || 'book.pdf', 200).replace(/[\\/]/g, '_');
    if (!/\.pdf$/i.test(orig)) fail(400, 'Only PDF files can be uploaded.');
    const tmp = path.join(DIRS.pdf, '_up_' + crypto.randomBytes(6).toString('hex'));
    let saved;
    try { saved = await saveBody(req, tmp, MAX_PDF); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
    if (!saved.size || saved.head.toString('latin1', 0, 5) !== '%PDF-') { fs.rmSync(tmp, { force: true }); fail(400, 'This file is not a valid PDF (missing PDF header).'); }
    let info; try { info = await pdfInfo(tmp); } catch (e) { fs.rmSync(tmp, { force: true }); fail(400, e.message); }
    if (info.encrypted) { fs.rmSync(tmp, { force: true }); fail(400, 'Password-protected PDFs are not supported.'); }
    const dup = get('SELECT b.id,b.title FROM book_versions v JOIN books b ON b.id=v.book_id WHERE v.sha256=? LIMIT 1', saved.sha256);
    const title = orig.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
    const out = tx(() => {
      const bid = Number(run("INSERT INTO books(title,status,processing_state,created_by,created_at,updated_at,pages) VALUES(?,'draft','uploaded',?,?,?,?)", title, user.id, now(), now(), info.pages).lastInsertRowid);
      const rel = `${bid}/v1.pdf`; fs.mkdirSync(path.join(DIRS.pdf, String(bid)), { recursive: true }); fs.renameSync(tmp, path.join(DIRS.pdf, rel));
      const vid = Number(run('INSERT INTO book_versions(book_id,version_no,file,original_name,size,sha256,pages,created_at,note) VALUES(?,?,?,?,?,?,?,?,?)', bid, 1, rel, orig, saved.size, saved.sha256, info.pages, now(), 'Original upload').lastInsertRowid);
      return { bid, vid };
    });
    enqueue('process', out.bid, out.vid);
    audit(req, user, 'book.upload', `#${out.bid} ${title}`, { size: saved.size, pages: info.pages });
    json(res, { id: out.bid, pages: info.pages, duplicateOf: dup || null }, 201);
  });

  A('patch', '/api/admin/books/:id', ['books.write'], async (ctx) => {
    const { res, params, user, req } = ctx; const b0 = get('SELECT * FROM books WHERE id=?', params.id); if (!b0) fail(404, 'Book not found');
    const b = await body(ctx); const p = {};
    for (const k of ['title', 'subtitle', 'author', 'publisher', 'isbn', 'language']) if (k in b) p[k] = str(b[k], 300).trim();
    if ('title' in p && !p.title) fail(400, 'Title is required.');
    if ('description' in b) p.description = str(b.description, 8000);
    if ('pubYear' in b) p.pub_year = b.pubYear ? Math.max(0, Math.min(3000, +b.pubYear | 0)) : null;
    if ('categoryId' in b) p.category_id = b.categoryId ? +b.categoryId : null;
    if ('subcategoryId' in b) p.subcategory_id = b.subcategoryId ? +b.subcategoryId : null;
    if ('tags' in b) p.tags = (Array.isArray(b.tags) ? b.tags : String(b.tags).split(',')).map((t) => str(t, 40).trim()).filter(Boolean).slice(0, 30);
    if ('featured' in b) p.featured = b.featured ? 1 : 0;
    if ('coverMode' in b && ['auto', 'custom', 'thumb'].includes(b.coverMode)) p.cover_mode = b.coverMode;
    if ('coverStyle' in b && ['hardcover', 'paperback', 'flat', 'embossed'].includes(b.coverStyle)) p.cover_style = b.coverStyle;
    if ('coverPos' in b) p.cover_pos = { x: Math.max(0, Math.min(100, +b.coverPos.x || 50)), y: Math.max(0, Math.min(100, +b.coverPos.y || 50)), zoom: Math.max(1, Math.min(3, +b.coverPos.zoom || 1)) };
    if ('readerConfig' in b && typeof b.readerConfig === 'object') p.reader_config = b.readerConfig;
    if ('downloadAllowed' in b) p.download_allowed = b.downloadAllowed === null ? null : b.downloadAllowed ? 1 : 0;
    if ('spineColor' in b && /^#[0-9a-f]{6}$/i.test(b.spineColor)) p.spine_color = b.spineColor;
    p.updated_at = now();
    update('books', b0.id, p);
    if ('seriesName' in b) setSeries(b0.id, str(b.seriesName, 120).trim(), b.seriesNo);
    audit(req, user, 'book.update', `#${b0.id} ${b0.title}`, Object.keys(b).join(','));
    json(res, { book: adminBook(get('SELECT * FROM books WHERE id=?', b0.id)) });
  });

  // Cover assets are stored separately from the original PDF and never modify it.
  A('post', '/api/admin/books/:id/cover', ['books.write'], async (ctx) => {
    const { req, res, params, query, user } = ctx; const b = get('SELECT * FROM books WHERE id=?', params.id); if (!b) fail(404, 'Book not found');
    const kind = query.kind; if (!['front', 'back', 'thumb'].includes(kind)) fail(400, 'kind must be front, back or thumb');
    const name = await saveImage(req);
    const col = { front: 'front_cover', back: 'back_cover', thumb: 'thumb' }[kind];
    run(`UPDATE books SET ${col}=?, ${kind === 'front' ? "cover_mode='custom'," : ''} updated_at=? WHERE id=?`, name, now(), b.id);
    audit(req, user, 'book.cover', `#${b.id} ${kind}`);
    json(res, { book: adminBook(get('SELECT * FROM books WHERE id=?', b.id)) });
  });
  A('delete', '/api/admin/books/:id/cover', ['books.write'], ({ res, params, query }) => {
    const col = { front: 'front_cover', back: 'back_cover', thumb: 'thumb' }[query.kind]; if (!col) fail(400, 'bad kind');
    run(`UPDATE books SET ${col}=NULL, ${query.kind === 'front' ? "cover_mode='auto'," : ''} updated_at=? WHERE id=?`, now(), params.id);
    json(res, { book: adminBook(get('SELECT * FROM books WHERE id=?', params.id)) });
  });

  const lifecycle = (b, action, user, shelfIds = []) => {
    if (action === 'publish') {
      if (b.processing_state !== 'ready' || !b.active_version) fail(409, 'This book has not finished processing, so it cannot be published yet.');
      if (!b.title?.trim()) fail(400, 'A title is required before publishing.');
      run("UPDATE books SET status='published', published_at=COALESCE(published_at,?), updated_at=? WHERE id=?", now(), now(), b.id);
      for (const sid of shelfIds) if (get("SELECT id FROM shelves WHERE id=? AND kind='manual'", sid)) run('INSERT OR IGNORE INTO shelf_books(shelf_id,book_id,position) VALUES(?,?,(SELECT COALESCE(MAX(position),-1)+1 FROM shelf_books WHERE shelf_id=?))', sid, b.id, sid);
    } else if (action === 'unpublish') run("UPDATE books SET status='draft', updated_at=? WHERE id=?", now(), b.id);
    else if (action === 'archive') run("UPDATE books SET status='archived', updated_at=? WHERE id=?", now(), b.id);
    else if (action === 'restore') run("UPDATE books SET status='draft', updated_at=? WHERE id=?", now(), b.id);
    else if (action === 'feature') run('UPDATE books SET featured=1 WHERE id=?', b.id);
    else if (action === 'unfeature') run('UPDATE books SET featured=0 WHERE id=?', b.id);
    else fail(400, 'Unknown action');
  };
  const ACTION_PERM = { publish: 'books.publish', unpublish: 'books.publish', archive: 'books.publish', restore: 'books.publish', feature: 'books.write', unfeature: 'books.write', delete: 'books.delete' };
  for (const act of ['publish', 'unpublish', 'archive', 'restore', 'feature', 'unfeature']) {
    A('post', `/api/admin/books/:id/${act}`, [ACTION_PERM[act]], async (ctx) => {
      const { res, params, user, req } = ctx;
      const b = get('SELECT * FROM books WHERE id=?', params.id); if (!b) fail(404, 'Book not found');
      const bd = await body(ctx);
      lifecycle(b, act, user, bd.shelfIds || []);
      audit(req, user, 'book.' + act, `#${b.id} ${b.title}`);
      json(res, { book: adminBook(get('SELECT * FROM books WHERE id=?', b.id)) });
    });
  }
  A('delete', '/api/admin/books/:id', ['books.delete'], ({ res, params, user, req }) => {
    const b = get('SELECT * FROM books WHERE id=?', params.id); if (!b) fail(404, 'Book not found');
    run('DELETE FROM books WHERE id=?', b.id); dropFiles(b);
    audit(req, user, 'book.delete', `#${b.id} ${b.title}`);
    json(res, { ok: true });
  });
  A('post', '/api/admin/bulk/books', ['books.write', 'books.publish', 'books.delete'], async (ctx) => {
    const { res, user, req } = ctx; const b = await body(ctx); const ids = (b.ids || []).map(Number).filter(Boolean).slice(0, 200);
    if (!ACTION_PERM[b.action]) fail(400, 'Unknown action'); need(ctx, ACTION_PERM[b.action]);
    let ok = 0; const errors = [];
    for (const id of ids) {
      const bk = get('SELECT * FROM books WHERE id=?', id); if (!bk) continue;
      try { if (b.action === 'delete') { run('DELETE FROM books WHERE id=?', id); dropFiles(bk); } else lifecycle(bk, b.action, user); ok++; } catch (e) { errors.push(`${bk.title}: ${e.message}`); }
    }
    audit(req, user, 'book.bulk_' + b.action, `${ok} books`);
    json(res, { ok, errors });
  });
  A('post', '/api/admin/books/:id/copy-config', ['books.write'], async (ctx) => {
    const { res, params, user, req } = ctx; const src = get('SELECT * FROM books WHERE id=?', params.id); if (!src) fail(404, 'Book not found');
    const { targets = [] } = await body(ctx);
    for (const t of targets.map(Number).filter((x) => x && x !== src.id)) run('UPDATE books SET reader_config=?, cover_style=?, download_allowed=?, updated_at=? WHERE id=?', src.reader_config, src.cover_style, src.download_allowed, now(), t);
    audit(req, user, 'book.copy_config', `#${src.id} -> ${targets.length} books`);
    json(res, { ok: targets.length });
  });

  // ---------- versions / reprocessing ----------
  A('post', '/api/admin/books/:id/replace-pdf', ['books.write'], async (ctx) => {
    const { req, res, params, query, user } = ctx; const b = get('SELECT * FROM books WHERE id=?', params.id); if (!b) fail(404, 'Book not found');
    const orig = str(query.name || 'book.pdf', 200); const no = get('SELECT COALESCE(MAX(version_no),0)+1 n FROM book_versions WHERE book_id=?', b.id).n;
    const rel = `${b.id}/v${no}.pdf`, dest = path.join(DIRS.pdf, rel);
    const saved = await saveBody(req, dest, MAX_PDF);
    if (saved.head.toString('latin1', 0, 5) !== '%PDF-') { fs.rmSync(dest, { force: true }); fail(400, 'This file is not a valid PDF.'); }
    let info; try { info = await pdfInfo(dest); } catch (e) { fs.rmSync(dest, { force: true }); fail(400, e.message); }
    if (info.encrypted) { fs.rmSync(dest, { force: true }); fail(400, 'Password-protected PDFs are not supported.'); }
    const vid = Number(run('INSERT INTO book_versions(book_id,version_no,file,original_name,size,sha256,pages,created_at,note) VALUES(?,?,?,?,?,?,?,?,?)', b.id, no, rel, orig, saved.size, saved.sha256, info.pages, now(), str(query.note || 'Replacement upload', 200)).lastInsertRowid);
    enqueue('reprocess', b.id, vid);
    const cur = get('SELECT pages FROM book_versions WHERE id=?', b.active_version);
    const warn = [];
    if (cur && info.pages !== cur.pages) warn.push(`Page count changed from ${cur.pages} to ${info.pages}. Existing bookmarks, notes and interactive elements may point to the wrong pages and need revalidation.`);
    const stale = get('SELECT COUNT(*) n FROM bookmarks WHERE book_id=? AND page>? AND deleted=0', b.id, info.pages).n + get('SELECT COUNT(*) n FROM overlays WHERE book_id=? AND page>?', b.id, info.pages).n;
    if (stale) warn.push(`${stale} bookmark(s)/interactive element(s) point beyond the new last page.`);
    audit(req, user, 'book.replace_pdf', `#${b.id} v${no}`, { size: saved.size });
    json(res, { versionId: vid, versionNo: no, warnings: warn }, 201);
  });
  A('post', '/api/admin/books/:id/restore-version/:vid', ['books.write'], ({ res, params, user, req }) => {
    const b = get('SELECT * FROM books WHERE id=?', params.id), v = get('SELECT * FROM book_versions WHERE id=? AND book_id=?', params.vid, params.id);
    if (!b || !v) fail(404, 'Version not found');
    if (!v.pages || !fs.existsSync(path.join(thumbDir(b.id, v.id), 'cover.jpg'))) fail(409, 'That version was never processed successfully, so it cannot be restored.');
    run("UPDATE books SET active_version=?, pages=?, page_w=?, page_h=?, orientation=?, auto_cover=?, updated_at=? WHERE id=?", v.id, v.pages, v.page_w, v.page_h, v.page_w > v.page_h ? 'landscape' : 'portrait', `/api/books/${b.id}/cover-auto?v=${v.id}`, now(), b.id);
    audit(req, user, 'book.restore_version', `#${b.id} v${v.version_no}`);
    const stale = get('SELECT COUNT(*) n FROM bookmarks WHERE book_id=? AND page>? AND deleted=0', b.id, v.pages).n + get('SELECT COUNT(*) n FROM overlays WHERE book_id=? AND page>?', b.id, v.pages).n;
    json(res, { ok: true, warnings: stale ? [`${stale} bookmark(s)/interactive element(s) point beyond this version's last page.`] : [] });
  });
  A('post', '/api/admin/jobs/:id/retry', ['books.write'], ({ res, params, user, req }) => {
    if (!retryJob(+params.id)) fail(409, 'Only failed jobs can be retried.'); audit(req, user, 'job.retry', '#' + params.id); json(res, { ok: true });
  });
  A('post', '/api/admin/books/:id/ocr', ['books.write'], async ({ res, params }) => {
    const st = await ocrStatus(); if (!st.available) fail(501, 'The OCR engine (Tesseract) is not installed on this server.');
    const b = get('SELECT * FROM books WHERE id=?', params.id); if (!b?.active_version) fail(404, 'Book not found');
    json(res, { jobId: enqueue('ocr', b.id, b.active_version) }, 202);
  });
  A('get', '/api/admin/jobs', ['books.view'], ({ res }) => json(res, all(`SELECT j.*, b.title FROM jobs j LEFT JOIN books b ON b.id=j.book_id ORDER BY j.id DESC LIMIT 60`)));
  A('get', '/api/admin/ocr', ['books.view'], async ({ res }) => json(res, await ocrStatus()));

  // ---------- interactive overlays (stored separately from the PDF) ----------
  const OV = ['link', 'pagelink', 'image', 'video', 'audio', 'hotspot'];
  A('post', '/api/admin/books/:id/overlays', ['books.write'], async (ctx) => {
    const { res, params } = ctx; const o = await body(ctx); if (!OV.includes(o.type)) fail(400, 'Unknown element type');
    const data = { url: str(o.url, 1000), text: str(o.text, 400), target: +o.target || undefined };
    if (['link', 'image', 'video', 'audio'].includes(o.type) && !/^(https?:\/\/|\/)/.test(data.url)) fail(400, 'Enter a valid http(s) address.');
    const id = Number(run('INSERT INTO overlays(book_id,page,type,x,y,w,h,data) VALUES(?,?,?,?,?,?,?,?)', params.id, +o.page || 1, o.type, +o.x, +o.y, +o.w, +o.h, JSON.stringify(data)).lastInsertRowid);
    json(res, { id }, 201);
  });
  A('delete', '/api/admin/overlays/:id', ['books.write'], ({ res, params }) => { run('DELETE FROM overlays WHERE id=?', params.id); json(res, { ok: true }); });

  // ---------- assets ----------
  r.post('/api/admin/assets', async (ctx) => {
    need(ctx, 'books.write', 'library.manage', 'taxonomy.manage', 'design.manage');
    json(ctx.res, { file: await saveImage(ctx.req) }, 201);
  });

  // ---------- shelves / homepage sections ----------
  const shelfOut = (s) => ({ id: s.id, title: s.title, slug: s.slug, kind: s.kind, rule: J(s.rule, {}), sort: s.sort, enabled: !!s.enabled, visibility: s.visibility, featured: !!s.featured, ordering: s.ordering, description: s.description,
    count: s.kind === 'manual' ? get('SELECT COUNT(*) n FROM shelf_books WHERE shelf_id=?', s.id).n : shelfBooks(s, null, { limit: 1 }).total });
  A('get', '/api/admin/shelves', ['library.manage'], ({ res }) => json(res, all('SELECT * FROM shelves ORDER BY sort,id').map(shelfOut)));
  A('get', '/api/admin/shelves/:id', ['library.manage'], ({ res, params }) => {
    const s = get('SELECT * FROM shelves WHERE id=?', params.id); if (!s) fail(404, 'Shelf not found');
    json(res, { shelf: shelfOut(s), books: all('SELECT b.* FROM shelf_books sb JOIN books b ON b.id=sb.book_id WHERE sb.shelf_id=? ORDER BY sb.position', s.id).map((b) => ({ ...summary(b, false), status: b.status })) });
  });
  A('post', '/api/admin/shelves', ['library.manage'], async (ctx) => {
    const b = await body(ctx); const title = str(b.title, 80).trim(); if (!title) fail(400, 'A title is required.');
    const id = Number(run('INSERT INTO shelves(title,slug,kind,rule,sort,enabled,visibility,featured,ordering,description) VALUES(?,?,?,?,(SELECT COALESCE(MAX(sort),0)+1 FROM shelves),?,?,?,?,?)',
      title, uniqueSlug('shelves', title), b.kind === 'auto' ? 'auto' : 'manual', JSON.stringify(b.rule || {}), 1, b.visibility === 'users' ? 'users' : 'public', b.featured ? 1 : 0, b.ordering || 'manual', str(b.description, 300)).lastInsertRowid);
    audit(ctx.req, ctx.user, 'shelf.create', title); json(ctx.res, { shelf: shelfOut(get('SELECT * FROM shelves WHERE id=?', id)) }, 201);
  });
  A('patch', '/api/admin/shelves/:id', ['library.manage'], async (ctx) => {
    const s = get('SELECT * FROM shelves WHERE id=?', ctx.params.id); if (!s) fail(404, 'Shelf not found'); const b = await body(ctx); const p = {};
    if ('title' in b) { p.title = str(b.title, 80).trim(); if (!p.title) fail(400, 'Title required'); }
    if ('enabled' in b) p.enabled = b.enabled ? 1 : 0; if ('featured' in b) p.featured = b.featured ? 1 : 0;
    if ('visibility' in b) p.visibility = b.visibility === 'users' ? 'users' : 'public';
    if ('ordering' in b) p.ordering = ['manual', 'title', 'recent', 'popular'].includes(b.ordering) ? b.ordering : 'manual';
    if ('description' in b) p.description = str(b.description, 300); if ('rule' in b && s.kind === 'auto') p.rule = b.rule;
    update('shelves', s.id, p); audit(ctx.req, ctx.user, 'shelf.update', s.title, Object.keys(b).join(','));
    json(ctx.res, { shelf: shelfOut(get('SELECT * FROM shelves WHERE id=?', s.id)) });
  });
  A('delete', '/api/admin/shelves/:id', ['library.manage'], ({ res, params, user, req }) => { const s = get('SELECT * FROM shelves WHERE id=?', params.id); if (!s) fail(404, 'Shelf not found'); run('DELETE FROM shelves WHERE id=?', s.id); audit(req, user, 'shelf.delete', s.title); json(res, { ok: true }); });
  A('put', '/api/admin/shelves-order', ['library.manage'], async (ctx) => { const { ids } = await body(ctx); reorder('shelves', 'sort', ids.map(Number)); audit(ctx.req, ctx.user, 'shelf.reorder', ''); json(ctx.res, { ok: true }); });
  A('put', '/api/admin/shelves/:id/books', ['library.manage'], async (ctx) => {
    const s = get("SELECT * FROM shelves WHERE id=? AND kind='manual'", ctx.params.id); if (!s) fail(404, 'Manual shelf not found');
    const { bookIds } = await body(ctx);
    tx(() => { run('DELETE FROM shelf_books WHERE shelf_id=?', s.id); [...new Set(bookIds.map(Number))].forEach((id, i) => { if (get('SELECT id FROM books WHERE id=?', id)) run('INSERT INTO shelf_books(shelf_id,book_id,position) VALUES(?,?,?)', s.id, id, i); }); });
    audit(ctx.req, ctx.user, 'shelf.books', s.title, `${bookIds.length} books`); json(ctx.res, { ok: true });
  });

  // ---------- hero slider ----------
  const slideOut = (s) => ({ id: s.id, kind: s.kind, bookId: s.book_id, collectionId: s.collection_id, title: s.title || '', description: s.description || '', image: s.image, imageUrl: s.image ? `/media/${s.image}` : null, btn1Label: s.btn1_label || '', btn1Url: s.btn1_url || '', btn2Label: s.btn2_label || '', btn2Url: s.btn2_url || '', enabled: !!s.enabled, sort: s.sort,
    bookTitle: s.book_id ? get('SELECT title FROM books WHERE id=?', s.book_id)?.title : null, collectionName: s.collection_id ? get('SELECT name FROM collections WHERE id=?', s.collection_id)?.name : null });
  A('get', '/api/admin/hero', ['library.manage'], ({ res }) => json(res, { slides: all('SELECT * FROM hero_slides ORDER BY sort,id').map(slideOut), settings: getSetting('homepage') }));
  const slideFields = (b) => ({ kind: ['book', 'collection', 'custom'].includes(b.kind) ? b.kind : 'custom', book_id: b.bookId || null, collection_id: b.collectionId || null, title: str(b.title, 160), description: str(b.description, 500), image: b.image || null,
    btn1_label: str(b.btn1Label, 40), btn1_url: str(b.btn1Url, 300), btn2_label: str(b.btn2Label, 40), btn2_url: str(b.btn2Url, 300), enabled: b.enabled === false ? 0 : 1 });
  const safeUrl = (u) => !u || /^(\/|https?:\/\/)/.test(u);
  A('post', '/api/admin/hero', ['library.manage'], async (ctx) => {
    const b = await body(ctx); if (!safeUrl(b.btn1Url) || !safeUrl(b.btn2Url)) fail(400, 'Button links must start with / or http(s)://');
    const f = slideFields(b); const k = Object.keys(f);
    const id = Number(run(`INSERT INTO hero_slides(${k.join(',')},sort) VALUES(${k.map(() => '?').join(',')},(SELECT COALESCE(MAX(sort),0)+1 FROM hero_slides))`, ...k.map((x) => f[x])).lastInsertRowid);
    audit(ctx.req, ctx.user, 'hero.create', '#' + id); json(ctx.res, { slide: slideOut(get('SELECT * FROM hero_slides WHERE id=?', id)) }, 201);
  });
  A('patch', '/api/admin/hero/:id', ['library.manage'], async (ctx) => {
    const b = await body(ctx); if (!safeUrl(b.btn1Url) || !safeUrl(b.btn2Url)) fail(400, 'Button links must start with / or http(s)://');
    update('hero_slides', +ctx.params.id, slideFields(b)); audit(ctx.req, ctx.user, 'hero.update', '#' + ctx.params.id);
    json(ctx.res, { slide: slideOut(get('SELECT * FROM hero_slides WHERE id=?', ctx.params.id)) });
  });
  A('delete', '/api/admin/hero/:id', ['library.manage'], ({ res, params, user, req }) => { run('DELETE FROM hero_slides WHERE id=?', params.id); audit(req, user, 'hero.delete', '#' + params.id); json(res, { ok: true }); });
  A('put', '/api/admin/hero-order', ['library.manage'], async (ctx) => { reorder('hero_slides', 'sort', (await body(ctx)).ids.map(Number)); json(ctx.res, { ok: true }); });

  // ---------- categories ----------
  const catOut = (c) => ({ id: c.id, parentId: c.parent_id, name: c.name, slug: c.slug, description: c.description, image: c.image, imageUrl: c.image ? `/media/${c.image}` : null, sort: c.sort, books: get('SELECT COUNT(*) n FROM books WHERE category_id=? OR subcategory_id=?', c.id, c.id).n });
  A('get', '/api/admin/categories', ['taxonomy.manage', 'books.view'], ({ res }) => json(res, all('SELECT * FROM categories ORDER BY sort,name').map(catOut)));
  A('post', '/api/admin/categories', ['taxonomy.manage'], async (ctx) => {
    const b = await body(ctx); const name = str(b.name, 80).trim(); if (!name) fail(400, 'Name is required.');
    const slug = b.slug ? slugify(b.slug) : uniqueSlug('categories', name); if (get('SELECT id FROM categories WHERE slug=?', slug)) fail(409, 'That slug is already used.');
    const id = Number(run('INSERT INTO categories(parent_id,name,slug,description,image,sort) VALUES(?,?,?,?,?,(SELECT COALESCE(MAX(sort),0)+1 FROM categories))', b.parentId || null, name, slug, str(b.description, 500), b.image || null).lastInsertRowid);
    audit(ctx.req, ctx.user, 'category.create', name); json(ctx.res, catOut(get('SELECT * FROM categories WHERE id=?', id)), 201);
  });
  A('patch', '/api/admin/categories/:id', ['taxonomy.manage'], async (ctx) => {
    const c = get('SELECT * FROM categories WHERE id=?', ctx.params.id); if (!c) fail(404, 'Not found'); const b = await body(ctx); const p = {};
    if ('name' in b) { p.name = str(b.name, 80).trim(); if (!p.name) fail(400, 'Name is required.'); }
    if ('slug' in b) { p.slug = slugify(b.slug); if (get('SELECT id FROM categories WHERE slug=? AND id<>?', p.slug, c.id)) fail(409, 'That slug is already used.'); }
    if ('description' in b) p.description = str(b.description, 500); if ('image' in b) p.image = b.image || null;
    if ('parentId' in b) { if (+b.parentId === c.id) fail(400, 'A category cannot be its own parent.'); p.parent_id = b.parentId || null; }
    update('categories', c.id, p); audit(ctx.req, ctx.user, 'category.update', c.name); json(ctx.res, catOut(get('SELECT * FROM categories WHERE id=?', c.id)));
  });
  A('delete', '/api/admin/categories/:id', ['taxonomy.manage'], ({ res, params, user, req }) => { const c = get('SELECT * FROM categories WHERE id=?', params.id); if (!c) fail(404, 'Not found'); run('DELETE FROM categories WHERE id=?', c.id); audit(req, user, 'category.delete', c.name); json(res, { ok: true }); });
  A('put', '/api/admin/categories-order', ['taxonomy.manage'], async (ctx) => { reorder('categories', 'sort', (await body(ctx)).ids.map(Number)); json(ctx.res, { ok: true }); });

  // ---------- collections & series ----------
  A('get', '/api/admin/collections', ['taxonomy.manage', 'books.view'], ({ res }) => json(res, all('SELECT * FROM collections ORDER BY kind DESC,name').map((c) => ({ ...collectionDetail(c, { admin: true }), books: undefined, count: get('SELECT COUNT(*) n FROM collection_books WHERE collection_id=?', c.id).n, coverFile: c.cover, bannerFile: c.banner }))));
  A('get', '/api/admin/collections/:id', ['taxonomy.manage', 'books.view'], ({ res, params }) => { const c = get('SELECT * FROM collections WHERE id=?', params.id); if (!c) fail(404, 'Not found'); json(res, { ...collectionDetail(c, { admin: true }), coverFile: c.cover, bannerFile: c.banner }); });
  A('post', '/api/admin/collections', ['taxonomy.manage'], async (ctx) => {
    const b = await body(ctx); const name = str(b.name, 100).trim(); if (!name) fail(400, 'Name is required.');
    const id = Number(run('INSERT INTO collections(name,slug,kind,description,cover,banner,status,created_at) VALUES(?,?,?,?,?,?,?,?)', name, uniqueSlug('collections', name), b.kind === 'collection' ? 'collection' : 'series', str(b.description, 2000), b.cover || null, b.banner || null, b.status === 'draft' ? 'draft' : 'published', now()).lastInsertRowid);
    audit(ctx.req, ctx.user, 'collection.create', name); json(ctx.res, { id }, 201);
  });
  A('patch', '/api/admin/collections/:id', ['taxonomy.manage'], async (ctx) => {
    const c = get('SELECT * FROM collections WHERE id=?', ctx.params.id); if (!c) fail(404, 'Not found'); const b = await body(ctx); const p = {};
    if ('name' in b) { p.name = str(b.name, 100).trim(); if (!p.name) fail(400, 'Name is required.'); }
    if ('description' in b) p.description = str(b.description, 2000); if ('cover' in b) p.cover = b.cover || null; if ('banner' in b) p.banner = b.banner || null;
    if ('status' in b) p.status = b.status === 'draft' ? 'draft' : 'published'; if ('kind' in b) p.kind = b.kind === 'collection' ? 'collection' : 'series';
    update('collections', c.id, p); audit(ctx.req, ctx.user, 'collection.update', c.name); json(ctx.res, { ok: true });
  });
  A('delete', '/api/admin/collections/:id', ['taxonomy.manage'], ({ res, params, user, req }) => { const c = get('SELECT * FROM collections WHERE id=?', params.id); if (!c) fail(404, 'Not found'); run('DELETE FROM collections WHERE id=?', c.id); audit(req, user, 'collection.delete', c.name); json(res, { ok: true }); });
  A('put', '/api/admin/collections/:id/books', ['taxonomy.manage'], async (ctx) => {
    const c = get('SELECT * FROM collections WHERE id=?', ctx.params.id); if (!c) fail(404, 'Not found'); const { bookIds } = await body(ctx);
    tx(() => { run('DELETE FROM collection_books WHERE collection_id=?', c.id); [...new Set(bookIds.map(Number))].forEach((id, i) => { if (get('SELECT id FROM books WHERE id=?', id)) run('INSERT INTO collection_books(collection_id,book_id,position) VALUES(?,?,?)', c.id, id, i + 1); }); });
    audit(ctx.req, ctx.user, 'collection.books', c.name, `${bookIds.length} books`); json(ctx.res, { ok: true });
  });

  // ---------- settings / design ----------
  const GROUP_PERM = { reader: 'reader.manage', offline: 'offline.manage', branding: 'design.manage', themes: 'design.manage', homepage: 'design.manage' };
  A('get', '/api/admin/settings', ['settings.manage', 'design.manage', 'reader.manage', 'offline.manage'], ({ res }) => json(res, allSettings()));
  A('put', '/api/admin/settings/:group', ['settings.manage', 'design.manage', 'reader.manage', 'offline.manage'], async (ctx) => {
    const g = ctx.params.group; if (!(g in DEFAULTS)) fail(404, 'Unknown settings group');
    need(ctx, GROUP_PERM[g] || 'settings.manage');
    if (g === 'maintenance' || g === 'access') need(ctx, 'system.manage', 'settings.manage');
    const b = await body(ctx);
    if (g === 'themes' && b.enabled && !Object.values(b.enabled).some(Boolean)) fail(400, 'At least one theme must remain enabled.');
    if (g === 'themes' && b.default && b.enabled && !b.enabled[b.default]) fail(400, 'The default theme must be enabled.');
    const out = setSetting(g, b); audit(ctx.req, ctx.user, 'settings.update', g, Object.keys(b).join(','));
    json(ctx.res, out);
  });

  // ---------- users ----------
  const rank = { super_admin: 5, admin: 4, content_manager: 3, moderator: 3, analyst: 2, user: 0 };
  const userOut = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, roleLabel: ROLES[u.role]?.label, status: u.status, accountType: u.account_type, createdAt: u.created_at, lastLoginAt: u.last_login_at, permissions: J(u.permissions, {}),
    books: get('SELECT COUNT(*) n FROM user_books WHERE user_id=? AND (progress_page>0 OR completed=1)', u.id).n, seconds: get('SELECT COALESCE(SUM(seconds),0) n FROM user_books WHERE user_id=?', u.id).n, completed: get('SELECT COUNT(*) n FROM user_books WHERE user_id=? AND completed=1', u.id).n });
  A('get', '/api/admin/users', ['users.view'], ({ res, query }) => {
    const w = ['1=1'], p = [];
    if (query.q) { w.push('(name LIKE ? OR email LIKE ?)'); p.push(`%${query.q}%`, `%${query.q}%`); }
    if (query.role) { w.push('role=?'); p.push(query.role); } if (query.status) { w.push('status=?'); p.push(query.status); }
    const limit = Math.min(+query.limit || 20, 100), offset = +query.offset || 0;
    json(res, { total: get(`SELECT COUNT(*) n FROM users WHERE ${w.join(' AND ')}`, ...p).n, items: all(`SELECT * FROM users WHERE ${w.join(' AND ')} ORDER BY created_at DESC LIMIT ? OFFSET ?`, ...p, limit, offset).map(userOut), roles: Object.entries(ROLES).map(([k, v]) => ({ id: k, label: v.label })), perms: PERMS });
  });
  A('get', '/api/admin/users/:id', ['users.view'], ({ res, params }) => {
    const u = get('SELECT * FROM users WHERE id=?', params.id); if (!u) fail(404, 'User not found');
    json(res, { user: userOut(u), effective: [...effectivePerms(u)], recent: all(`SELECT b.title,ub.progress_page page,ub.last_read_at at,ub.completed FROM user_books ub JOIN books b ON b.id=ub.book_id WHERE ub.user_id=? AND ub.last_read_at IS NOT NULL ORDER BY ub.last_read_at DESC LIMIT 8`, u.id),
      sessions: all('SELECT created_at,last_seen,ua,ip FROM sessions WHERE user_id=? ORDER BY last_seen DESC LIMIT 5', u.id) });
  });
  const target = (ctx) => {
    const u = get('SELECT * FROM users WHERE id=?', ctx.params.id); if (!u) fail(404, 'User not found');
    if (u.id === ctx.user.id) fail(400, 'You cannot change your own account here.');
    if (ctx.user.role !== 'super_admin' && (rank[u.role] || 0) >= (rank[ctx.user.role] || 0)) fail(403, 'You cannot manage an account with an equal or higher role.');
    return u;
  };
  A('post', '/api/admin/users/:id/status', ['users.moderate'], async (ctx) => {
    const u = target(ctx); const { status } = await body(ctx); if (!['active', 'blocked', 'suspended'].includes(status)) fail(400, 'Invalid status');
    run('UPDATE users SET status=? WHERE id=?', status, u.id); if (status !== 'active') run('DELETE FROM sessions WHERE user_id=?', u.id);
    audit(ctx.req, ctx.user, status === 'active' ? 'user.restore' : 'user.' + (status === 'blocked' ? 'block' : 'suspend'), `${u.email}`); json(ctx.res, { user: userOut(get('SELECT * FROM users WHERE id=?', u.id)) });
  });
  A('post', '/api/admin/users/:id/role', ['users.roles'], async (ctx) => {
    const u = target(ctx); const b = await body(ctx); if (!ROLES[b.role]) fail(400, 'Invalid role');
    if (b.role === 'super_admin' && ctx.user.role !== 'super_admin') fail(403, 'Only a Super Admin can create another Super Admin.');
    const perms = { grant: (b.grant || []).filter((x) => PERMS[x]), deny: (b.deny || []).filter((x) => PERMS[x]) };
    run('UPDATE users SET role=?, permissions=? WHERE id=?', b.role, JSON.stringify(perms), u.id); run('DELETE FROM sessions WHERE user_id=?', u.id);
    audit(ctx.req, ctx.user, 'user.role', `${u.email}: ${u.role} -> ${b.role}`, perms); json(ctx.res, { user: userOut(get('SELECT * FROM users WHERE id=?', u.id)) });
  });

  // ---------- analytics ----------
  A('get', '/api/admin/analytics', ['analytics.view'], ({ res, query }) => {
    const to = query.to ? Date.parse(query.to) + 86400000 : now(), from = query.from ? Date.parse(query.from) : to - 30 * 86400000;
    const day = (kind, agg = 'COUNT(*)') => all(`SELECT strftime('%Y-%m-%d', ts/1000,'unixepoch') d, ${agg} n FROM events WHERE kind=? AND ts>=? AND ts<? GROUP BY d ORDER BY d`, kind, from, to);
    const reg = all(`SELECT strftime('%Y-%m-%d', created_at/1000,'unixepoch') d, COUNT(*) n FROM users WHERE created_at>=? AND created_at<? GROUP BY d ORDER BY d`, from, to);
    json(res, {
      range: { from, to },
      totals: { views: get("SELECT COUNT(*) n FROM events WHERE kind='view' AND ts>=? AND ts<?", from, to).n, allTimeViews: get('SELECT COALESCE(SUM(views),0) n FROM books').n,
        readSeconds: get("SELECT COALESCE(SUM(value),0) n FROM events WHERE kind='read' AND ts>=? AND ts<?", from, to).n, completed: get("SELECT COUNT(*) n FROM events WHERE kind='complete' AND ts>=? AND ts<?", from, to).n,
        downloads: get("SELECT COUNT(*) n FROM events WHERE kind='download' AND ts>=? AND ts<?", from, to).n, registrations: get('SELECT COUNT(*) n FROM users WHERE created_at>=? AND created_at<?', from, to).n },
      viewsByDay: day('view'), readByDay: day('read', 'COALESCE(SUM(value),0)'), downloadsByDay: day('download'), registrationsByDay: reg,
      readByMonth: all(`SELECT strftime('%Y-%m', ts/1000,'unixepoch') m, COALESCE(SUM(value),0) n FROM events WHERE kind='read' GROUP BY m ORDER BY m DESC LIMIT 12`).reverse(),
      topBooks: all(`SELECT b.id,b.title,b.author,COUNT(*) n FROM events e JOIN books b ON b.id=e.book_id WHERE e.kind='view' AND e.ts>=? AND e.ts<? GROUP BY b.id ORDER BY n DESC LIMIT 10`, from, to),
      topDownloads: all(`SELECT b.id,b.title,COUNT(*) n FROM events e JOIN books b ON b.id=e.book_id WHERE e.kind='download' AND e.ts>=? AND e.ts<? GROUP BY b.id ORDER BY n DESC LIMIT 10`, from, to),
      categories: all(`SELECT COALESCE(c.name,'Uncategorised') name, COUNT(*) n FROM events e JOIN books b ON b.id=e.book_id LEFT JOIN categories c ON c.id=b.category_id WHERE e.kind='view' AND e.ts>=? AND e.ts<? GROUP BY c.id ORDER BY n DESC LIMIT 8`, from, to),
      shelves: all(`SELECT s.title name, COUNT(*) n FROM shelves s JOIN shelf_books sb ON sb.shelf_id=s.id JOIN events e ON e.book_id=sb.book_id AND e.kind='view' AND e.ts>=? AND e.ts<? GROUP BY s.id ORDER BY n DESC LIMIT 8`, from, to),
      completedBooks: all(`SELECT b.id,b.title,COUNT(*) n FROM events e JOIN books b ON b.id=e.book_id WHERE e.kind='complete' AND e.ts>=? AND e.ts<? GROUP BY b.id ORDER BY n DESC LIMIT 8`, from, to),
      processing: { done: get("SELECT COUNT(*) n FROM jobs WHERE state='done'").n, failed: get("SELECT COUNT(*) n FROM jobs WHERE state='failed'").n, running: get("SELECT COUNT(*) n FROM jobs WHERE state IN ('queued','running')").n,
        avgSeconds: Math.round(get("SELECT AVG((finished_at-started_at)/1000.0) n FROM jobs WHERE state='done' AND finished_at IS NOT NULL").n || 0), scanned: get('SELECT COUNT(*) n FROM books WHERE is_scanned=1').n },
      storage: { pdf: dirSize(DIRS.pdf), thumbs: dirSize(DIRS.thumbs), assets: dirSize(DIRS.assets) },
    });
  });

  // ---------- system ----------
  const referenced = () => {
    const used = new Set();
    for (const [sql, cols] of [['SELECT front_cover,back_cover,thumb FROM books'], ['SELECT image FROM categories'], ['SELECT cover,banner FROM collections'], ['SELECT image FROM hero_slides']])
      for (const row of all(sql)) for (const v of Object.values(row)) if (v) used.add(v);
    const blob = JSON.stringify(allSettings()); for (const f of fs.readdirSync(DIRS.assets)) if (blob.includes(f)) used.add(f);
    return used;
  };
  A('get', '/api/admin/system', ['system.manage'], async ({ res }) => {
    let disk = null; try { const s = fs.statfsSync(DATA); disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize }; } catch {}
    const used = referenced(); const unused = fs.readdirSync(DIRS.assets).filter((f) => !f.startsWith('_up_') && !used.has(f)).map((f) => ({ file: f, size: fs.statSync(path.join(DIRS.assets, f)).size }));
    const ocr = await ocrStatus();
    const oldVersions = get('SELECT COALESCE(SUM(size),0) n FROM book_versions v JOIN books b ON b.id=v.book_id WHERE v.id<>b.active_version').n;
    json(res, { storage: { pdf: dirSize(DIRS.pdf), thumbs: dirSize(DIRS.thumbs), assets: dirSize(DIRS.assets), backups: dirSize(DIRS.backups), db: fs.statSync(path.join(DATA, 'library.db')).size, oldVersions, disk },
      unused, backups: fs.readdirSync(DIRS.backups).filter((f) => !f.startsWith('.')).map((f) => ({ file: f, size: fs.statSync(path.join(DIRS.backups, f)).size, at: fs.statSync(path.join(DIRS.backups, f)).mtimeMs })).sort((a, b) => b.at - a.at),
      tools: { poppler: await toolAvailable('pdfinfo', ['-v']), ocr, node: process.version, maxPdfMB: MAX_PDF / 1048576 },
      sessions: all('SELECT s.token_hash id, u.name, u.email, u.role, s.created_at, s.last_seen, s.ua, s.ip FROM sessions s JOIN users u ON u.id=s.user_id WHERE u.role<>? ORDER BY s.last_seen DESC LIMIT 50', 'user') });
  });
  A('delete', '/api/admin/system/assets/:file', ['system.manage'], ({ res, params, user, req }) => {
    const f = path.basename(params.file); if (referenced().has(f)) fail(409, 'That file is still in use.');
    fs.rmSync(path.join(DIRS.assets, f), { force: true }); audit(req, user, 'system.delete_asset', f); json(res, { ok: true });
  });
  A('post', '/api/admin/system/backup', ['system.manage'], async (ctx) => {
    const kind = (await body(ctx)).kind || 'database'; const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let file;
    if (kind === 'database') { file = `database-${stamp}.db`; db.exec(`VACUUM INTO '${path.join(DIRS.backups, file).replace(/'/g, "''")}'`); }
    else if (kind === 'config' || kind === 'metadata') {
      file = `${kind}-${stamp}.json`;
      const cfg = { settings: allSettings(), shelves: all('SELECT * FROM shelves'), shelf_books: all('SELECT * FROM shelf_books'), hero_slides: all('SELECT * FROM hero_slides'), categories: all('SELECT * FROM categories'), collections: all('SELECT * FROM collections'), collection_books: all('SELECT * FROM collection_books') };
      if (kind === 'metadata') cfg.books = all('SELECT id,title,subtitle,author,description,publisher,pub_year,isbn,language,category_id,subcategory_id,tags,featured,status,reader_config,download_allowed,cover_style,cover_pos FROM books');
      fs.writeFileSync(path.join(DIRS.backups, file), JSON.stringify({ kind, createdAt: now(), ...cfg }, null, 1));
    } else fail(400, 'Unknown backup type');
    audit(ctx.req, ctx.user, 'system.backup', file); json(ctx.res, { file });
  });
  A('get', '/api/admin/system/backups/:file', ['system.manage'], ({ req, res, params }) => { const f = path.basename(params.file); sendFile(req, res, path.join(DIRS.backups, f), { download: f, cache: 'no-store' }); });
  A('delete', '/api/admin/system/backups/:file', ['system.manage'], ({ res, params, user, req }) => { fs.rmSync(path.join(DIRS.backups, path.basename(params.file)), { force: true }); audit(req, user, 'system.backup_delete', params.file); json(res, { ok: true }); });
  // Restore a previous configuration snapshot (settings, homepage layout, taxonomy). Book files and user data are untouched.
  A('post', '/api/admin/system/restore-config', ['system.manage'], async (ctx) => {
    const f = path.basename((await body(ctx)).file || ''); const p = path.join(DIRS.backups, f); if (!f.endsWith('.json') || !fs.existsSync(p)) fail(404, 'Backup not found');
    const c = JSON.parse(fs.readFileSync(p, 'utf8')); if (!c.settings) fail(400, 'Not a configuration backup');
    db.exec(`VACUUM INTO '${path.join(DIRS.backups, `pre-restore-${Date.now()}.db`).replace(/'/g, "''")}'`);   // safety copy first
    tx(() => {
      for (const [k, v] of Object.entries(c.settings)) if (k in DEFAULTS) setSetting(k, v);
      const bookIds = new Set(all('SELECT id FROM books').map((b) => b.id));
      for (const [table, rows, cols] of [['shelves', c.shelves, ['id', 'title', 'slug', 'kind', 'rule', 'sort', 'enabled', 'visibility', 'featured', 'ordering', 'description']], ['hero_slides', c.hero_slides, ['id', 'kind', 'book_id', 'collection_id', 'title', 'description', 'image', 'btn1_label', 'btn1_url', 'btn2_label', 'btn2_url', 'sort', 'enabled']]]) {
        if (!rows) continue; run(`DELETE FROM ${table}`);
        for (const r0 of rows) run(`INSERT OR REPLACE INTO ${table}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`, ...cols.map((k) => r0[k] ?? null));
      }
      if (c.shelf_books) { run('DELETE FROM shelf_books'); for (const r0 of c.shelf_books) if (bookIds.has(r0.book_id) && get('SELECT id FROM shelves WHERE id=?', r0.shelf_id)) run('INSERT OR REPLACE INTO shelf_books(shelf_id,book_id,position) VALUES(?,?,?)', r0.shelf_id, r0.book_id, r0.position); }
    });
    audit(ctx.req, ctx.user, 'system.restore_config', f); json(ctx.res, { ok: true });
  });
  A('delete', '/api/admin/system/sessions/:id', ['system.manage'], ({ res, params, user, req }) => { run('DELETE FROM sessions WHERE token_hash=?', params.id); audit(req, user, 'system.revoke_session', ''); json(res, { ok: true }); });
  A('get', '/api/admin/logs', ['logs.view'], ({ res, query }) => {
    const w = ['1=1'], p = [];
    if (query.q) { w.push('(user_name LIKE ? OR action LIKE ? OR target LIKE ?)'); p.push(...Array(3).fill(`%${query.q}%`)); }
    if (query.action) { w.push('action LIKE ?'); p.push(query.action + '%'); }
    const limit = Math.min(+query.limit || 50, 200), offset = +query.offset || 0;
    json(res, { total: get(`SELECT COUNT(*) n FROM activity_log WHERE ${w.join(' AND ')}`, ...p).n, items: all(`SELECT * FROM activity_log WHERE ${w.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`, ...p, limit, offset) });
  });
}
