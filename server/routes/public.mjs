// Public library API (guests allowed where settings permit) + reader/PDF delivery.
import path from 'node:path';
import fs from 'node:fs';
import { all, get, run, J, getSetting, allSettings, DIRS, now } from '../lib/db.mjs';
import { fail, json, readJson, sendFile } from '../lib/http.mjs';
import { summary, summaries, detail, searchBooks, facets, shelfBooks, collectionDetail, canRead, downloadPolicy, mergedReaderConfig, userState, record, PUBLIC_WHERE } from '../lib/books.mjs';
import { thumbDir, pdfPath } from '../lib/jobs.mjs';
import { clientIp, rateLimit } from '../lib/auth.mjs';

export function publicConfig() {
  const s = allSettings();
  return {
    general: s.general, branding: s.branding, themes: s.themes, homepage: { ...s.homepage }, access: { registrationOpen: s.access.registrationOpen, guestBrowse: s.access.guestBrowse, guestReading: s.access.guestReading },
    offline: { pwaEnabled: s.offline.pwaEnabled, downloadsEnabled: s.offline.downloadsEnabled, guestDownloads: s.offline.guestDownloads, maxFileMB: s.offline.maxFileMB, maxOfflineStorageMB: s.offline.maxOfflineStorageMB, updatePolicy: s.offline.updatePolicy },
    reader: { defaultMode: s.reader.defaultMode, modes: s.reader.modes }, contact: { email: s.general.contactEmail, phone: s.general.contactPhone, address: s.general.address },
    policy: { privacy: s.policy.privacy }, maintenance: s.maintenance, search: s.search,
  };
}

export function register(r) {
  r.get('/api/config', async (ctx) => json(ctx.res, publicConfig()));

  r.get('/api/home', async ({ res, user }) => {
    const hs = getSetting('homepage');
    const slides = all('SELECT * FROM hero_slides WHERE enabled=1 ORDER BY sort,id').map((s) => heroSlide(s)).filter(Boolean);
    const shelves = all("SELECT * FROM shelves WHERE enabled=1 ORDER BY sort,id").filter((s) => s.visibility === 'public' || user).map((s) => {
      const r = shelfBooks(s, user, { limit: 24 });
      return { id: s.id, slug: s.slug, title: s.title, description: s.description, featured: !!s.featured, kind: s.kind, type: J(s.rule, {}).type || 'manual', total: r.total, needsLogin: !!r.needsLogin, books: summaries(r.rows), collections: r.collections || [] };
    });
    json(res, { hero: { enabled: hs.heroEnabled && slides.length > 0, autoplay: hs.heroAutoplay, interval: hs.heroInterval, slides }, shelves, shelfStyle: hs.shelfStyle });
  });
  function heroSlide(s) {
    let book = null, col = null;
    if (s.kind === 'book' && s.book_id) { const b = get(`SELECT b.* FROM books b WHERE b.id=? AND ${PUBLIC_WHERE}`, s.book_id); if (!b) return null; book = summary(b); }
    if (s.kind === 'collection' && s.collection_id) { const c = get("SELECT * FROM collections WHERE id=? AND status='published'", s.collection_id); if (!c) return null; col = { id: c.id, slug: c.slug, name: c.name, cover: c.cover ? `/media/${c.cover}` : null }; }
    return { id: s.id, kind: s.kind, book, collection: col, title: s.title || book?.title || col?.name || '', description: s.description || (book ? (get('SELECT description d FROM books WHERE id=?', book.id).d || '').slice(0, 220) : ''),
      image: s.image ? `/media/${s.image}` : null, btn1: s.btn1_label ? { label: s.btn1_label, url: s.btn1_url } : (book ? { label: 'Read Now', url: `/book/${book.id}` } : null),
      btn2: s.btn2_label ? { label: s.btn2_label, url: s.btn2_url } : (col ? { label: 'Explore Collection', url: `/collection/${col.slug}` } : (book?.series ? { label: 'Explore Collection', url: `/collection/${book.series.slug}` } : null)) };
  }

  r.get('/api/shelves/:slug', async ({ res, params, query, user }) => {
    const s = get('SELECT * FROM shelves WHERE slug=? AND enabled=1', params.slug); if (!s) fail(404, 'Shelf not found');
    const limit = Math.min(+query.limit || 24, 60), offset = +query.offset || 0;
    const rr = shelfBooks({ ...s, ordering: query.sort && ['title', 'recent', 'popular'].includes(query.sort) ? query.sort : s.ordering }, user, { limit, offset });
    json(res, { id: s.id, slug: s.slug, title: s.title, description: s.description, total: rr.total, needsLogin: !!rr.needsLogin, books: summaries(rr.rows), collections: rr.collections || [], offset, limit });
  });

  r.get('/api/books', async ({ res, query }) => {
    const rr = searchBooks(query);
    json(res, { total: rr.total, items: summaries(rr.rows), offset: rr.offset, limit: rr.limit, facets: query.facets === '1' ? facets() : undefined });
  });
  r.get('/api/facets', async ({ res }) => json(res, facets()));
  r.get('/api/categories', async ({ res }) => json(res, all('SELECT id,parent_id,name,slug,description,image FROM categories ORDER BY sort,name').map((c) => ({ ...c, image: c.image ? `/media/${c.image}` : null,
    count: get(`SELECT COUNT(*) n FROM books b WHERE ${PUBLIC_WHERE} AND (b.category_id=? OR b.subcategory_id=?)`, c.id, c.id).n }))));

  r.get('/api/books/:id', async ({ res, params, user }) => {
    const b = get('SELECT * FROM books WHERE id=?', params.id);
    if (!b || !canView(user, b)) fail(404, 'Book not found');
    const d = detail(b);
    const dl = downloadPolicy(user, b);
    const related = all(`SELECT b.* FROM books b WHERE ${PUBLIC_WHERE} AND b.id<>? AND (b.category_id=? OR b.author=?) ORDER BY b.views DESC LIMIT 12`, b.id, b.category_id || 0, b.author);
    let series = null;
    if (d.series) { const c = get('SELECT * FROM collections WHERE id=?', d.series.id); series = collectionDetail(c); }
    json(res, { book: d, download: dl, canRead: canRead(user, b), user: user ? userState(user.id, b.id) : null, related: summaries(related), series });
  });
  function canView(user, b) {
    if (b.status === 'published' && b.processing_state === 'ready') return true;
    return !!user && user.role !== 'user';
  }

  r.post('/api/books/:id/view', async ({ req, res, params, user }) => {
    const b = get(`SELECT b.* FROM books b WHERE b.id=? AND ${PUBLIC_WHERE}`, params.id); if (!b) fail(404, 'Book not found');
    if (rateLimit(`view:${clientIp(req)}:${b.id}`, 3, 60000)) { run('UPDATE books SET views=views+1 WHERE id=?', b.id); record(user?.id, b.id, 'view'); }
    if (user) {
      run(`INSERT INTO user_books(user_id,book_id,last_viewed_at) VALUES(?,?,?) ON CONFLICT(user_id,book_id) DO UPDATE SET last_viewed_at=excluded.last_viewed_at`, user.id, b.id, now());
    }
    json(res, { ok: true });
  });

  r.get('/api/collections', async ({ res }) => {
    const rows = all("SELECT * FROM collections WHERE status='published' ORDER BY kind DESC,name");
    json(res, rows.map((c) => { const d = collectionDetail(c); return { id: c.id, slug: c.slug, name: c.name, kind: c.kind, description: c.description, cover: d.cover, count: d.count, previews: d.books.slice(0, 4) }; }).filter((c) => c.count > 0));
  });
  r.get('/api/collections/:slug', async ({ res, params }) => {
    const c = get("SELECT * FROM collections WHERE slug=? AND status='published'", params.slug); if (!c) fail(404, 'Collection not found');
    json(res, collectionDetail(c));
  });

  // ---- reader ----
  r.get('/api/books/:id/reader', async ({ res, params, user }) => {
    const b = get('SELECT * FROM books WHERE id=?', params.id);
    if (!b || !b.active_version) fail(404, 'Book not found');
    if (!canRead(user, b)) fail(user ? 403 : 401, user ? 'You do not have access to this book.' : 'Please sign in to read this book.');
    const cfg = mergedReaderConfig(b), dl = downloadPolicy(user, b), v = get('SELECT * FROM book_versions WHERE id=?', b.active_version);
    cfg.controls = { ...cfg.controls, download: cfg.controls.download && dl.ok };
    const overlays = all('SELECT * FROM overlays WHERE book_id=? ORDER BY page,id', b.id).map((o) => ({ id: o.id, page: o.page, type: o.type, x: o.x, y: o.y, w: o.w, h: o.h, ...J(o.data, {}) }));
    json(res, { book: detail(b), config: cfg, version: { id: v.id, no: v.version_no, size: v.size, pages: v.pages, w: v.page_w, h: v.page_h }, pdf: `/api/books/${b.id}/pdf?v=${v.id}`, overlays, download: dl,
      user: user ? userState(user.id, b.id) : null, preview: b.status !== 'published' });
  });

  r.get('/api/books/:id/pdf', async ({ req, res, params, query, user }) => {
    const b = get('SELECT * FROM books WHERE id=?', params.id); if (!b) fail(404, 'Not found');
    if (!canRead(user, b)) fail(user ? 403 : 401, 'Access denied');
    const vid = query.v ? +query.v : b.active_version;
    const v = get('SELECT * FROM book_versions WHERE id=? AND book_id=?', vid, b.id); if (!v) fail(404, 'Not found');
    if (vid !== b.active_version && (!user || user.role === 'user')) fail(403, 'Access denied');
    if (query.dl === '1') {
      const pol = downloadPolicy(user, b); if (!pol.ok) fail(403, pol.reason);
      if ((!req.headers.range || /^bytes=0-/.test(req.headers.range)) && user) {
        const max = getSetting('offline').maxDownloadsPerDay;
        const n = get("SELECT COUNT(*) n FROM events WHERE user_id=? AND kind='download' AND ts>?", user.id, now() - 86400000).n;
        if (n >= max) fail(429, `Daily download limit (${max}) reached. Try again tomorrow.`);
        record(user.id, b.id, 'download', v.id);
      } else if (!req.headers.range || /^bytes=0-/.test(req.headers.range)) record(null, b.id, 'download', v.id);
    }
    sendFile(req, res, pdfPath(v), { type: 'application/pdf', cache: 'private, max-age=0, must-revalidate', download: query.save === '1' ? `${b.title}.pdf` : undefined });
  });
  r.get('/api/books/:id/cover-auto', async ({ req, res, params, user }) => {
    const b = get('SELECT * FROM books WHERE id=?', params.id);
    if (!b || !b.active_version || !canRead(user, b)) fail(404, 'Not found');
    // Covers can belong to unpublished/private books; never put authorized responses in a shared cache.
    sendFile(req, res, path.join(thumbDir(b.id, b.active_version), 'cover.jpg'), { cache: 'private, max-age=0, must-revalidate' });
  });
  r.get('/api/books/:id/thumb/:n', async ({ req, res, params, user }) => {
    const b = get('SELECT * FROM books WHERE id=?', params.id); if (!b || !b.active_version || !canRead(user, b)) fail(404, 'Not found');
    sendFile(req, res, path.join(thumbDir(b.id, b.active_version), `${+params.n}.jpg`), { cache: 'public, max-age=86400' });
  });
  r.get('/api/books/:id/info', async ({ res, params, user }) => {   // lightweight version check used by offline update detection
    const b = get('SELECT * FROM books WHERE id=?', params.id);
    if (!b || !canRead(user, b)) fail(404, 'Not found');
    json(res, { id: b.id, version: b.active_version, updatedAt: b.updated_at });
  });
  r.post('/api/versions', async ({ req, res, user }) => {   // batch version check: {ids:[...]}
    const { ids = [] } = await readJson(req);
    const out = ids.slice(0, 200).map((id) => {
      const b = get('SELECT * FROM books WHERE id=?', +id);
      // Do not disclose draft status, version IDs, or download settings for unreadable books.
      return b && canRead(user, b)
        ? { id: b.id, version: b.active_version, updatedAt: b.updated_at, available: b.status === 'published' }
        : { id: +id, removed: true };
    });
    json(res, out);
  });
}
