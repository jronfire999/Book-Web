// Shared book/shelf/collection query logic used by public, user and admin routes.
import { all, get, run, J, getSetting, mergeDeep, now } from './db.mjs';
import { effectivePerms } from './auth.mjs';

export const PUBLIC_WHERE = "b.status='published' AND b.processing_state='ready'";

export function coverUrl(b) {
  const v = b.updated_at;
  if (b.cover_mode === 'custom' && b.front_cover) return `/media/${b.front_cover}?v=${v}`;
  if (b.cover_mode === 'thumb' && b.thumb) return `/media/${b.thumb}?v=${v}`;
  if (b.auto_cover) return b.auto_cover + (b.auto_cover.includes('?') ? '&' : '?') + `u=${v}`;
  if (b.front_cover) return `/media/${b.front_cover}?v=${v}`;
  return null;
}
const seriesOf = (id) => get(`SELECT c.id,c.name,c.slug,cb.position AS no,(SELECT COUNT(*) FROM collection_books x WHERE x.collection_id=c.id) AS total
  FROM collection_books cb JOIN collections c ON c.id=cb.collection_id WHERE cb.book_id=? AND c.kind='series' AND c.status='published' ORDER BY c.id LIMIT 1`, id);

export function summary(b, withSeries = true) {
  if (!b) return null;
  const cat = b.category_id ? get('SELECT id,name,slug FROM categories WHERE id=?', b.category_id) : null;
  return {
    id: b.id, title: b.title, subtitle: b.subtitle, author: b.author, language: b.language, pages: b.pages,
    cover: coverUrl(b), coverStyle: b.cover_style, coverPos: J(b.cover_pos, { x: 50, y: 50, zoom: 1 }), spine: b.spine_color,
    category: cat, series: withSeries ? seriesOf(b.id) : undefined, featured: !!b.featured, added: b.created_at,
    status: b.status, orientation: b.orientation, ratio: b.page_w && b.page_h ? +(b.page_w / b.page_h).toFixed(3) : 0.68, year: b.pub_year, views: b.views,
  };
}
export const summaries = (rows) => rows.map((r) => summary(r));

export function detail(b) {
  const s = summary(b);
  const cat2 = b.subcategory_id ? get('SELECT id,name,slug FROM categories WHERE id=?', b.subcategory_id) : null;
  const v = b.active_version ? get('SELECT version_no,size,created_at FROM book_versions WHERE id=?', b.active_version) : null;
  return { ...s, description: b.description, publisher: b.publisher, year: b.pub_year, isbn: b.isbn, tags: J(b.tags, []), subcategory: cat2,
    pdfSize: v?.size || 0, version: b.active_version, versionNo: v?.version_no || 0, backCover: b.back_cover ? `/media/${b.back_cover}?v=${b.updated_at}` : null,
    publishedAt: b.published_at, scanned: !!b.is_scanned };
}

export function mergedReaderConfig(b) {
  const g = getSetting('reader');
  const o = J(b.reader_config, {});
  return mergeDeep(g, o);
}

export function canRead(user, b) {
  if (!b) return false;
  if (b.status === 'published' && b.processing_state === 'ready') return !!user || getSetting('access').guestReading;
  if (!user) return false;
  const p = effectivePerms(user);
  return p.has('books.view') || p.has('books.write');
}
export function downloadPolicy(user, b) {
  const off = getSetting('offline'), pol = getSetting('policy');
  if (!off.downloadsEnabled || !off.offlineReading || !pol.download) return { ok: false, reason: 'Downloads are turned off for the library.' };
  const per = b.download_allowed == null ? !!off.defaultBookDownload : !!b.download_allowed;
  if (!per) return { ok: false, reason: 'The publisher has not allowed this book to be downloaded.' };
  if (!user && !off.guestDownloads) return { ok: false, reason: 'Sign in to download books for offline reading.' };
  return { ok: true };
}

export function sortClause(sort) {
  return ({
    title: 'b.title COLLATE NOCASE ASC', author: 'b.author COLLATE NOCASE ASC, b.title COLLATE NOCASE ASC',
    recent: 'b.created_at DESC', oldest: 'b.created_at ASC', popular: 'b.views DESC, b.created_at DESC', year: 'b.pub_year DESC',
  })[sort] || 'b.created_at DESC';
}

// ---- search / listing -------------------------------------------------------
export function searchBooks(q, { admin = false } = {}) {
  const where = [admin ? '1=1' : PUBLIC_WHERE], p = [];
  const text = String(q.q || '').trim().slice(0, 120);
  if (text) {
    const content = q.content === '1' && getSetting('search').contentSearch && text.length >= 3;
    for (const tok of text.split(/\s+/).slice(0, 6)) {
      const like = `%${tok.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
      const parts = [`b.title LIKE ? ESCAPE '\\'`, `b.subtitle LIKE ? ESCAPE '\\'`, `b.author LIKE ? ESCAPE '\\'`, `b.tags LIKE ? ESCAPE '\\'`, `b.language LIKE ? ESCAPE '\\'`, `b.publisher LIKE ? ESCAPE '\\'`,
        `EXISTS(SELECT 1 FROM categories c WHERE (c.id=b.category_id OR c.id=b.subcategory_id) AND c.name LIKE ? ESCAPE '\\')`,
        `EXISTS(SELECT 1 FROM collection_books cb JOIN collections c ON c.id=cb.collection_id WHERE cb.book_id=b.id AND c.name LIKE ? ESCAPE '\\')`];
      p.push(like, like, like, like, like, like, like, like);
      if (content) { parts.push(`EXISTS(SELECT 1 FROM book_text t WHERE t.book_id=b.id AND t.version_id=b.active_version AND t.text LIKE ? ESCAPE '\\')`); p.push(like); }
      where.push('(' + parts.join(' OR ') + ')');
    }
  }
  if (q.category) { where.push('(b.category_id=(SELECT id FROM categories WHERE slug=?) OR b.subcategory_id=(SELECT id FROM categories WHERE slug=?) OR b.category_id IN (SELECT id FROM categories WHERE parent_id=(SELECT id FROM categories WHERE slug=?)))'); p.push(q.category, q.category, q.category); }
  if (q.language) { where.push('b.language=? COLLATE NOCASE'); p.push(q.language); }
  if (q.author) { where.push('b.author=? COLLATE NOCASE'); p.push(q.author); }
  if (q.series) { where.push('EXISTS(SELECT 1 FROM collection_books cb JOIN collections c ON c.id=cb.collection_id WHERE cb.book_id=b.id AND c.slug=?)'); p.push(q.series); }
  if (q.ids) { const ids = String(q.ids).split(',').map(Number).filter(Boolean).slice(0, 200); where.push(`b.id IN (${ids.map(() => '?').join(',') || 'NULL'})`); p.push(...ids); }
  if (admin) {
    if (q.status) { where.push('b.status=?'); p.push(q.status); } else if (q.includeArchived !== '1') where.push("b.status<>'archived'");
    if (q.state) { where.push('b.processing_state=?'); p.push(q.state); }
  }
  const limit = Math.min(parseInt(q.limit || '24', 10) || 24, 100), offset = Math.max(parseInt(q.offset || '0', 10) || 0, 0);
  let order = sortClause(q.sort);
  if (text && (!q.sort || q.sort === 'relevance')) { order = `CASE WHEN b.title LIKE ? THEN 0 WHEN b.title LIKE ? THEN 1 WHEN b.author LIKE ? THEN 2 ELSE 3 END, b.views DESC`; }
  const orderP = text && (!q.sort || q.sort === 'relevance') ? [`${text}%`, `%${text}%`, `%${text}%`] : [];
  const W = where.join(' AND ');
  const total = get(`SELECT COUNT(*) n FROM books b WHERE ${W}`, ...p).n;
  const rows = all(`SELECT b.* FROM books b WHERE ${W} ORDER BY ${order} LIMIT ? OFFSET ?`, ...p, ...orderP, limit, offset);
  return { total, rows, limit, offset };
}

export function facets() {
  return {
    categories: all(`SELECT c.name,c.slug,COUNT(b.id) n FROM categories c JOIN books b ON (b.category_id=c.id OR b.subcategory_id=c.id) WHERE ${PUBLIC_WHERE} GROUP BY c.id ORDER BY c.name`),
    languages: all(`SELECT language name,COUNT(*) n FROM books b WHERE ${PUBLIC_WHERE} GROUP BY language ORDER BY n DESC`),
    authors: all(`SELECT author name,COUNT(*) n FROM books b WHERE ${PUBLIC_WHERE} AND author<>'' GROUP BY author ORDER BY n DESC, author LIMIT 40`),
  };
}

// ---- shelves ----------------------------------------------------------------
export function shelfBooks(shelf, user, { limit = 30, offset = 0 } = {}) {
  const rule = J(shelf.rule, {}), ord = shelf.ordering || 'manual';
  let rows = [], total = 0;
  const orderFor = (o) => ({ title: 'b.title COLLATE NOCASE', recent: 'b.created_at DESC', popular: 'b.views DESC' })[o];
  if (shelf.kind === 'manual') {
    const o = orderFor(ord) || 'sb.position';
    const base = `FROM shelf_books sb JOIN books b ON b.id=sb.book_id WHERE sb.shelf_id=? AND ${PUBLIC_WHERE}`;
    total = get(`SELECT COUNT(*) n ${base}`, shelf.id).n;
    rows = all(`SELECT b.* ${base} ORDER BY ${o} LIMIT ? OFFSET ?`, shelf.id, limit, offset);
  } else {
    const t = rule.type; let from = `FROM books b WHERE ${PUBLIC_WHERE}`, p = [], order = orderFor(ord);
    if (t === 'popular') order = 'b.views DESC, b.created_at DESC';
    else if (t === 'recent') order = 'b.created_at DESC';
    else if (t === 'featured') { from += ' AND b.featured=1'; order = order || 'b.created_at DESC'; }
    else if (t === 'category') { from += ' AND (b.category_id IN (SELECT id FROM categories WHERE slug=? OR parent_id=(SELECT id FROM categories WHERE slug=?)) OR b.subcategory_id IN (SELECT id FROM categories WHERE slug=?))'; p = [rule.slug, rule.slug, rule.slug]; order = order || 'b.title COLLATE NOCASE'; }
    else if (t === 'continue') {
      if (!user) return { rows: [], total: 0, needsLogin: true };
      from = `FROM user_books ub JOIN books b ON b.id=ub.book_id WHERE ub.user_id=? AND ub.completed=0 AND ub.progress_page>0 AND ${PUBLIC_WHERE}`; p = [user.id]; order = 'ub.last_read_at DESC';
    } else if (t === 'recommended') {
      if (user) {
        const cats = all(`SELECT DISTINCT b.category_id id FROM user_books ub JOIN books b ON b.id=ub.book_id WHERE ub.user_id=? AND (ub.favorite=1 OR ub.completed=1 OR ub.progress_page>0) AND b.category_id IS NOT NULL`, user.id).map((r) => r.id);
        from += ` AND b.id NOT IN (SELECT book_id FROM user_books WHERE user_id=? AND (completed=1 OR progress_page>0))`; p = [user.id];
        if (cats.length) { from += ` AND b.category_id IN (${cats.map(() => '?').join(',')})`; p.push(...cats); }
      }
      order = 'b.featured DESC, b.views DESC';
    } else if (t === 'collections') {
      const cols = all(`SELECT c.*,(SELECT COUNT(*) FROM collection_books x JOIN books bb ON bb.id=x.book_id WHERE x.collection_id=c.id AND bb.status='published') n FROM collections c WHERE c.status='published' ORDER BY c.id LIMIT ? OFFSET ?`, limit, offset)
        .filter((c) => c.n > 0);
      return { collections: cols.map((c) => ({ type: 'collection', id: c.id, slug: c.slug, name: c.name, kind: c.kind, cover: c.cover ? `/media/${c.cover}` : null, count: c.n, ...collectionPalette(c) })), total: get("SELECT COUNT(*) n FROM collections WHERE status='published'").n, rows: [] };
    }
    total = get(`SELECT COUNT(*) n ${from}`, ...p).n;
    rows = all(`SELECT b.* ${from} ORDER BY ${order || 'b.created_at DESC'} LIMIT ? OFFSET ?`, ...p, limit, offset);
  }
  return { rows, total };
}
function collectionPalette(c) {
  const b = get('SELECT b.spine_color s FROM collection_books cb JOIN books b ON b.id=cb.book_id WHERE cb.collection_id=? ORDER BY cb.position LIMIT 1', c.id);
  return { color: b?.s || '#5b3a29' };
}

export function collectionDetail(c, { admin = false } = {}) {
  const where = admin ? "b.status<>'archived'" : PUBLIC_WHERE;
  const rows = all(`SELECT b.*,cb.position FROM collection_books cb JOIN books b ON b.id=cb.book_id WHERE cb.collection_id=? AND ${where} ORDER BY cb.position`, c.id);
  const books = rows.map((r, i) => ({ ...summary(r, false), no: r.position, role: rows.length > 1 ? (i === 0 ? 'first' : i === rows.length - 1 ? 'final' : 'middle') : 'only' }));
  return { id: c.id, name: c.name, slug: c.slug, kind: c.kind, description: c.description, status: c.status, cover: c.cover ? `/media/${c.cover}` : null, banner: c.banner ? `/media/${c.banner}` : null, books, count: books.length };
}

export function userState(userId, bookId) {
  const r = get('SELECT * FROM user_books WHERE user_id=? AND book_id=?', userId, bookId);
  return r ? { fav: !!r.favorite, list: !!r.readlist, done: !!r.completed, page: r.progress_page, lastRead: r.last_read_at, favTs: r.fav_ts, listTs: r.list_ts, doneTs: r.done_ts, progTs: r.progress_ts } : { fav: false, list: false, done: false, page: 0 };
}
export const record = (userId, bookId, kind, value = 0) => run('INSERT INTO events(user_id,book_id,kind,value,ts) VALUES(?,?,?,?,?)', userId ?? null, bookId ?? null, kind, value, now());
