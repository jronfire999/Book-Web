// SQLite database (node:sqlite, built into Node 22) — schema, helpers, settings store.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DATA = process.env.LIB_DATA || path.join(ROOT, 'data');
export const DIRS = {
  pdf: path.join(DATA, 'pdf'),          // ORIGINAL uploaded PDFs (private, never served directly)
  thumbs: path.join(DATA, 'thumbs'),    // generated page thumbnails + auto covers
  assets: path.join(DATA, 'assets'),    // admin-uploaded covers, banners, logos (public)
  backups: path.join(DATA, 'backups'),
};
for (const d of Object.values(DIRS)) fs.mkdirSync(d, { recursive: true });

export const db = new DatabaseSync(path.join(DATA, 'library.db'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user', status TEXT NOT NULL DEFAULT 'active',
  account_type TEXT NOT NULL DEFAULT 'free', permissions TEXT NOT NULL DEFAULT '{}', prefs TEXT NOT NULL DEFAULT '{}',
  failed_logins INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, last_login_at INTEGER
);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_seen INTEGER NOT NULL, ua TEXT, ip TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS categories(
  id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, description TEXT DEFAULT '', image TEXT, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS books(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, subtitle TEXT DEFAULT '', author TEXT DEFAULT '', description TEXT DEFAULT '',
  publisher TEXT DEFAULT '', pub_year INTEGER, isbn TEXT DEFAULT '', language TEXT DEFAULT 'English',
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL, subcategory_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  tags TEXT DEFAULT '[]', pages INTEGER DEFAULT 0, page_w REAL DEFAULT 0, page_h REAL DEFAULT 0, orientation TEXT DEFAULT 'portrait',
  is_scanned INTEGER DEFAULT 0, status TEXT NOT NULL DEFAULT 'draft',            -- draft | published | archived
  processing_state TEXT NOT NULL DEFAULT 'uploaded',                           -- uploading|uploaded|processing|thumbnails|preparing|ready|failed
  processing_error TEXT, featured INTEGER DEFAULT 0, spine_color TEXT DEFAULT '#6b3f2a',
  cover_mode TEXT DEFAULT 'auto', cover_style TEXT DEFAULT 'hardcover', cover_pos TEXT DEFAULT '{"x":50,"y":50,"zoom":1}',
  front_cover TEXT, back_cover TEXT, thumb TEXT, auto_cover TEXT,
  active_version INTEGER, reader_config TEXT DEFAULT '{}', download_allowed INTEGER,   -- NULL = use global default
  views INTEGER DEFAULT 0, created_by INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, published_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_books_status ON books(status, processing_state);
CREATE INDEX IF NOT EXISTS idx_books_category ON books(category_id);
CREATE INDEX IF NOT EXISTS idx_books_title ON books(title COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_books_author ON books(author COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_books_created ON books(created_at);
CREATE TABLE IF NOT EXISTS book_versions(
  id INTEGER PRIMARY KEY, book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE, version_no INTEGER NOT NULL,
  file TEXT NOT NULL, original_name TEXT, size INTEGER NOT NULL, sha256 TEXT, pages INTEGER DEFAULT 0,
  page_w REAL DEFAULT 0, page_h REAL DEFAULT 0, thumbs INTEGER DEFAULT 0, note TEXT, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_versions_book ON book_versions(book_id);
CREATE TABLE IF NOT EXISTS book_text(
  book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE, version_id INTEGER NOT NULL, page INTEGER NOT NULL, text TEXT NOT NULL,
  PRIMARY KEY(book_id, version_id, page)
);
CREATE TABLE IF NOT EXISTS collections(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'series', -- series | collection
  description TEXT DEFAULT '', cover TEXT, banner TEXT, status TEXT NOT NULL DEFAULT 'published', created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS collection_books(
  collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE, book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, PRIMARY KEY(collection_id, book_id)
);
CREATE INDEX IF NOT EXISTS idx_cb_book ON collection_books(book_id);
CREATE TABLE IF NOT EXISTS shelves(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'manual',   -- manual | auto
  rule TEXT DEFAULT '{}', sort INTEGER DEFAULT 0, enabled INTEGER DEFAULT 1, visibility TEXT DEFAULT 'public',
  featured INTEGER DEFAULT 0, ordering TEXT DEFAULT 'manual', description TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS shelf_books(
  shelf_id INTEGER NOT NULL REFERENCES shelves(id) ON DELETE CASCADE, book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, PRIMARY KEY(shelf_id, book_id)
);
CREATE TABLE IF NOT EXISTS hero_slides(
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'custom', book_id INTEGER REFERENCES books(id) ON DELETE SET NULL,
  collection_id INTEGER REFERENCES collections(id) ON DELETE SET NULL, title TEXT, description TEXT, image TEXT,
  btn1_label TEXT, btn1_url TEXT, btn2_label TEXT, btn2_url TEXT, sort INTEGER DEFAULT 0, enabled INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS user_books(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  favorite INTEGER DEFAULT 0, fav_ts INTEGER DEFAULT 0, readlist INTEGER DEFAULT 0, list_ts INTEGER DEFAULT 0,
  completed INTEGER DEFAULT 0, done_ts INTEGER DEFAULT 0, progress_page INTEGER DEFAULT 0, progress_ts INTEGER DEFAULT 0,
  last_read_at INTEGER, last_viewed_at INTEGER, seconds INTEGER DEFAULT 0, completed_at INTEGER,
  PRIMARY KEY(user_id, book_id)
);
CREATE TABLE IF NOT EXISTS bookmarks(
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  page INTEGER NOT NULL, label TEXT DEFAULT '', deleted INTEGER DEFAULT 0, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bm_user ON bookmarks(user_id, book_id);
CREATE TABLE IF NOT EXISTS notes(
  id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
  page INTEGER NOT NULL, text TEXT DEFAULT '', quote TEXT DEFAULT '', deleted INTEGER DEFAULT 0, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notes_user ON notes(user_id, book_id);
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY, user_id INTEGER, book_id INTEGER, kind TEXT NOT NULL, value INTEGER DEFAULT 0, ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events(kind, ts);
CREATE INDEX IF NOT EXISTS idx_events_user ON events(user_id, ts);
CREATE TABLE IF NOT EXISTS overlays(
  id INTEGER PRIMARY KEY, book_id INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE, page INTEGER NOT NULL,
  type TEXT NOT NULL, x REAL, y REAL, w REAL, h REAL, data TEXT DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_overlays_book ON overlays(book_id);
CREATE TABLE IF NOT EXISTS jobs(
  id INTEGER PRIMARY KEY, type TEXT NOT NULL, book_id INTEGER, version_id INTEGER, state TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER DEFAULT 0, error TEXT, progress INTEGER DEFAULT 0, created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER
);
CREATE TABLE IF NOT EXISTS activity_log(
  id INTEGER PRIMARY KEY, user_id INTEGER, user_name TEXT, action TEXT NOT NULL, target TEXT, detail TEXT, ip TEXT, ts INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_log_ts ON activity_log(ts);
`);

export const now = () => Date.now();
export const all = (sql, ...p) => db.prepare(sql).all(...p);
export const get = (sql, ...p) => db.prepare(sql).get(...p);
export const run = (sql, ...p) => db.prepare(sql).run(...p);
export const tx = (fn) => {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
};
export const slugify = (s) =>
  String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ঀ-৿]+/g, '-').replace(/^-+|-+$/g, '') || 'item';
export function uniqueSlug(table, base, ignoreId = 0) {
  let s = slugify(base), i = 1, cand = s;
  while (get(`SELECT id FROM ${table} WHERE slug=? AND id<>?`, cand, ignoreId)) cand = `${s}-${++i}`;
  return cand;
}

// ---- settings -------------------------------------------------------------
export const DEFAULTS = {
  general: { siteName: 'Athenaeum', tagline: 'A library you can walk into', description: 'A premium digital library — browse the shelves, read beautifully, take your books anywhere.', contactEmail: 'help@athenaeum.example', contactPhone: '', address: '', aboutText: 'Athenaeum is a digital library built like a physical one: real shelves, real books, and a reading experience that feels like paper — online and offline.' },
  branding: { logoText: 'Athenaeum', logo: '', favicon: '', brandColor: '#b0702f', headingFont: 'Classic Serif', bodyFont: 'Humanist Sans', headerTagline: true, footerText: '© Athenaeum Library. All rights reserved.', footerLinks: [{ label: 'About', url: '/about' }, { label: 'Help & Support', url: '/help' }] },
  themes: { default: 'classic', enabled: { classic: true, midnight: true, minimal: true, vintage: true, emerald: true }, overrides: {} },
  homepage: { heroEnabled: true, heroAutoplay: true, heroInterval: 6500, shelfStyle: 'covers', promoEnabled: false, promoText: '', promoLink: '', showInstallBanner: true, nav: [] },
  reader: {
    defaultMode: 'flip', modes: { flip: true, single: true, scroll: true }, mobileMode: 'single', pageEffect: 'curl', background: 'walnut', backgroundColor: '', backgroundImage: '',
    pageShadow: true, paper: 'white', pageNumbers: true, toolbar: 'auto', pageNav: 'arrows', defaultZoom: 1, sound: true, fullscreen: true,
    controls: { download: true, print: false, share: true, fullscreen: true, search: true, zoom: true, bookmarks: true, pageNav: true, sound: true, toc: true, notes: true },
  },
  offline: { pwaEnabled: true, downloadsEnabled: true, offlineReading: true, guestDownloads: false, defaultBookDownload: true, maxFileMB: 250, maxDownloadsPerDay: 25, maxOfflineStorageMB: 2048, updatePolicy: 'notify' },
  access: { registrationOpen: true, guestBrowse: true, guestReading: true, showDraftsToStaff: true },
  search: { contentSearch: true, pageSize: 24 },
  policy: { download: true, print: false, privacy: 'We store your account details, reading progress, bookmarks and notes so they can sync between your devices. We never sell your data.' },
  seo: { title: '', description: '', ogImage: '', robots: 'index,follow' },
  maintenance: { enabled: false, message: 'The library is closed for a little housekeeping. Please come back soon.' },
};
const mergeDeep = (a, b) => {
  if (Array.isArray(a) || typeof a !== 'object' || a === null) return b === undefined ? a : b;
  const o = { ...a };
  if (b && typeof b === 'object') for (const k of Object.keys(b)) o[k] = k in a ? mergeDeep(a[k], b[k]) : b[k];
  return o;
};
export { mergeDeep };
export function getSetting(key) {
  const r = get('SELECT value FROM settings WHERE key=?', key);
  let v; try { v = r ? JSON.parse(r.value) : undefined; } catch { v = undefined; }
  const merged = mergeDeep(DEFAULTS[key], v);
  if (key === 'general' && process.env.SITE_NAME) {
    merged.siteName = process.env.SITE_NAME;
    if (typeof merged.contactEmail === 'string' && merged.contactEmail.endsWith('.example')) merged.contactEmail = '';
    merged.tagline = process.env.SITE_TAGLINE || 'সবার জন্য উন্মুক্ত ডিজিটাল পাঠাগার';
    merged.description = process.env.SITE_DESCRIPTION || 'মুক্তপাতা — বাংলা ও বিশ্বের বইয়ের ডিজিটাল পাঠাগার।';
    merged.aboutText = process.env.SITE_DESCRIPTION || merged.description;
  }
  if (key === 'branding' && process.env.SITE_NAME) {
    merged.logoText = process.env.SITE_NAME;
    merged.footerText = `© ${process.env.SITE_NAME}. All rights reserved.`;
  }
  if (key === 'seo' && process.env.SITE_NAME) {
    merged.title = `${process.env.SITE_NAME} — ${process.env.SITE_TAGLINE || 'সবার জন্য উন্মুক্ত ডিজিটাল পাঠাগার'}`;
    merged.description = process.env.SITE_DESCRIPTION || 'মুক্তপাতা — বাংলা ও বিশ্বের বইয়ের ডিজিটাল পাঠাগার।';
  }
  return merged;
}
export function setSetting(key, value) {
  if (!(key in DEFAULTS)) throw Object.assign(new Error('Unknown settings group'), { status: 400 });
  const merged = mergeDeep(DEFAULTS[key], value);
  run('INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at', key, JSON.stringify(merged), now());
  return merged;
}
export const allSettings = () => Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, getSetting(k)]));
export const J = (s, d) => { try { return JSON.parse(s); } catch { return d; } };


// ---- Muktopata data normalization (safe, idempotent) ----------------------
// Uploaded front-cover files should be used as the public cover. Older editor
// builds could leave cover_mode="auto" after a successful image upload.
run("UPDATE books SET cover_mode='custom', updated_at=? WHERE id IN (3,4) AND front_cover IS NOT NULL AND cover_mode<>'custom'", now());

// Recover author names from the explicit subtitle suffix where the old editor
// accidentally stored the uploader's name in the author field.
run("UPDATE books SET author=trim(substr(subtitle, instr(subtitle, ' - ')+3)), updated_at=? WHERE id IN (3,4) AND instr(subtitle, ' - ')>0 AND (author='' OR author='Tufan')", now());
run("UPDATE books SET author='হুমায়ূন আহমেদ', updated_at=? WHERE id=1 AND title='অপেক্ষা' AND (author='' OR author='Tufan')", now());

// Give the existing catalogue useful, grounded top-level categories.
const ensureCategory = (name, slug, description) => {
  let row = get('SELECT id FROM categories WHERE slug=?', slug);
  if (!row) {
    const result = run('INSERT INTO categories(parent_id,name,slug,description,sort) VALUES(NULL,?,?,?,(SELECT COALESCE(MAX(sort),0)+1 FROM categories))', name, slug, description);
    row = { id: Number(result.lastInsertRowid) };
  }
  return row.id;
};
const fictionCategoryId = ensureCategory('বাংলা উপন্যাস', 'bangla-novel', 'বাংলা ভাষার উপন্যাস ও কথাসাহিত্য।');
const healthCategoryId = ensureCategory('স্বাস্থ্য ও জীবনযাপন', 'health-lifestyle', 'স্বাস্থ্য, সুস্থতা ও জীবনযাপনবিষয়ক বই।');
run('UPDATE books SET category_id=?, updated_at=? WHERE id IN (1,3,4) AND category_id IS NULL', fictionCategoryId, now());
run('UPDATE books SET category_id=?, updated_at=? WHERE id=2 AND category_id IS NULL', healthCategoryId, now());
