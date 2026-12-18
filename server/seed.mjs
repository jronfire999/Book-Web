// Seeds a development database: accounts, taxonomy, 34 sample books (run through the REAL PDF pipeline),
// collections, shelves, hero slides and some sample activity.   Usage: node server/seed.mjs [--reset] [--no-activity]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, get, all, run, now, DATA, DIRS, slugify, uniqueSlug, setSetting, ROOT } from './lib/db.mjs';
import { hashPassword } from './lib/auth.mjs';
import { enqueue, kick } from './lib/jobs.mjs';
import { BOOKS, CATEGORIES, COLLECTIONS, SHELVES } from '../seed/books.mjs';

if (process.argv.includes('--reset')) {
  for (const t of ['events', 'bookmarks', 'notes', 'user_books', 'shelf_books', 'shelves', 'hero_slides', 'collection_books', 'collections', 'overlays', 'jobs', 'book_text', 'book_versions', 'books', 'categories', 'sessions', 'activity_log', 'settings', 'users']) db.exec(`DELETE FROM ${t}`);
  for (const d of [DIRS.pdf, DIRS.thumbs, DIRS.assets]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
}
if (get('SELECT COUNT(*) n FROM users').n) { console.log('Database already seeded. Use --reset to start over.'); process.exit(0); }

const PW = { staff: 'Admin#12345', reader: 'Reader#12345' };
const users = [
  ['Sarah Rahman', 'super@athenaeum.test', 'super_admin', PW.staff], ['Daniel Okafor', 'admin@athenaeum.test', 'admin', PW.staff], ['Mei Tanaka', 'content@athenaeum.test', 'content_manager', PW.staff],
  ['Omar Haddad', 'mod@athenaeum.test', 'moderator', PW.staff], ['Priya Nair', 'analyst@athenaeum.test', 'analyst', PW.staff],
  ['Alex Reader', 'reader@athenaeum.test', 'user', PW.reader], ['Nadia Khan', 'nadia@athenaeum.test', 'user', PW.reader], ['Tom Becker', 'tom@athenaeum.test', 'user', PW.reader],
];
const uid = {};
for (const [name, email, role, pw] of users) uid[email] = Number(run('INSERT INTO users(name,email,password_hash,role,created_at,last_login_at) VALUES(?,?,?,?,?,?)', name, email, await hashPassword(pw), role, now() - Math.random() * 40 * 86400000, now()).lastInsertRowid);

const cat = {};
CATEGORIES.forEach((c, i) => { cat[c.slug] = Number(run('INSERT INTO categories(parent_id,name,slug,description,sort) VALUES(?,?,?,?,?)', c.parent ? cat[c.parent] : null, c.name, c.slug, c.desc, i).lastInsertRowid); });

// ---- books through the real upload pipeline ----
const bookId = {};
for (const b of BOOKS) {
  const file = path.join(ROOT, 'seed/pdfs', b.slug + '.pdf');
  if (!fs.existsSync(file)) { console.error('Missing sample PDF — run: npm run sample-pdfs'); process.exit(1); }
  const buf = fs.readFileSync(file);
  const id = Number(run("INSERT INTO books(title,subtitle,author,description,pub_year,language,category_id,subcategory_id,tags,featured,views,cover_style,status,processing_state,created_by,created_at,updated_at,publisher,isbn) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'draft','uploaded',?,?,?,?,?)",
    b.title, b.subtitle || '', b.author, b.desc, b.year, b.lang, cat[b.cat], b.sub ? cat[b.sub] : null, JSON.stringify(b.tags || []), b.featured ? 1 : 0, b.views || 0, ['hardcover', 'paperback', 'embossed'][BOOKS.indexOf(b) % 3],
    uid['content@athenaeum.test'], now() - (BOOKS.length - BOOKS.indexOf(b)) * 3600000 * 5, now(), 'Athenaeum Sample Editions', '978-1-' + String(100000 + BOOKS.indexOf(b) * 137).padEnd(6, '0') + '-0').lastInsertRowid);
  bookId[b.slug] = id;
  fs.mkdirSync(path.join(DIRS.pdf, String(id)), { recursive: true });
  fs.writeFileSync(path.join(DIRS.pdf, `${id}/v1.pdf`), buf);
  const vid = Number(run('INSERT INTO book_versions(book_id,version_no,file,original_name,size,sha256,created_at,note) VALUES(?,?,?,?,?,?,?,?)', id, 1, `${id}/v1.pdf`, b.slug + '.pdf', buf.length, crypto.createHash('sha256').update(buf).digest('hex'), now(), 'Original upload').lastInsertRowid);
  enqueue('process', id, vid);
}
process.stdout.write('Processing PDFs');
while (get("SELECT COUNT(*) n FROM jobs WHERE state IN ('queued','running')").n) { process.stdout.write('.'); await new Promise((r) => setTimeout(r, 700)); kick(); }
const failed = all("SELECT * FROM jobs WHERE state='failed'"); if (failed.length) { console.error('\nFailed jobs:', failed); process.exit(1); }
console.log(' done');
for (const b of BOOKS) run("UPDATE books SET status='published', published_at=? WHERE id=?", now() - Math.random() * 20 * 86400000, bookId[b.slug]);

// ---- collections / series ----
const colId = {};
for (const c of COLLECTIONS) {
  colId[c.slug] = Number(run('INSERT INTO collections(name,slug,kind,description,status,created_at) VALUES(?,?,?,?,?,?)', c.name, c.slug, c.kind, c.desc, 'published', now()).lastInsertRowid);
  const members = c.books ? c.books.map((s, i) => [s, i + 1]) : BOOKS.filter((b) => b.series?.[0] === c.name).map((b) => [b.slug, b.series[1]]);
  for (const [s, pos] of members) run('INSERT INTO collection_books(collection_id,book_id,position) VALUES(?,?,?)', colId[c.slug], bookId[s], pos);
}

// ---- shelves ----
SHELVES.forEach((s, i) => run('INSERT INTO shelves(title,slug,kind,rule,sort,enabled,featured,ordering,description) VALUES(?,?,?,?,?,1,?,?,?)', s.title, uniqueSlug('shelves', s.title), 'auto', JSON.stringify(s.rule), i, s.featured ? 1 : 0, s.order || 'manual', s.desc || ''));
const staffPicks = Number(run("INSERT INTO shelves(title,slug,kind,rule,sort,enabled,description) VALUES('Librarian’s Desk','librarians-desk','manual','{}',?,1,'A hand-built shelf — order is set by the admin.')", SHELVES.length).lastInsertRowid);
['art-of-war', 'alchemy-happiness', 'time-machine', 'democracy-education'].forEach((s, i) => run('INSERT INTO shelf_books(shelf_id,book_id,position) VALUES(?,?,?)', staffPicks, bookId[s], i));
// put the manual shelf after "Recently Added"
const order = all('SELECT id FROM shelves ORDER BY sort,id').map((r) => r.id).filter((x) => x !== staffPicks); order.splice(4, 0, staffPicks); order.forEach((id, i) => run('UPDATE shelves SET sort=? WHERE id=?', i, id));

// ---- hero slides ----
const banner = (name, h1, h2, glyph) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 700" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${h1}"/><stop offset="1" stop-color="${h2}"/></linearGradient></defs><rect width="1600" height="700" fill="url(#g)"/>${Array.from({ length: 14 }, (_, i) => `<rect x="${620 + i * 70}" y="${120 + (i % 4) * 22}" width="${42 + (i % 3) * 10}" height="${430 - (i % 4) * 22}" rx="4" fill="rgba(255,255,255,${0.05 + (i % 5) * 0.03})"/>`).join('')}<circle cx="1280" cy="150" r="90" fill="rgba(255,236,190,.16)"/></svg>`;
  fs.writeFileSync(path.join(DIRS.assets, name), svg); return name;
};
const slides = [
  { kind: 'book', book_id: bookId['adventures-holmes'], btn2: ['Explore Collection', '/collection/sherlock-holmes'] },
  { kind: 'collection', collection_id: colId['the-oz-books'], title: 'The Oz Books — in order', description: 'Seven journeys to the Land of Oz, from the Wizard to the Patchwork Girl.', btn1: ['Start with Book 1', `/book/${bookId['oz-1']}`] },
  { kind: 'book', book_id: bookId['art-of-war'], btn2: ['See Biographies', '/shelf/biography'] },
  { kind: 'custom', title: 'Take your library anywhere', description: 'Install Athenaeum on your phone or computer and download books to read offline — bookmarks and progress sync when you’re back online.', image: banner('hero-offline.svg', '#3b2a1c', '#7a4a22'), btn1: ['Browse the shelves', '/search'], btn2: ['How offline works', '/help'] },
];
slides.forEach((s, i) => run('INSERT INTO hero_slides(kind,book_id,collection_id,title,description,image,btn1_label,btn1_url,btn2_label,btn2_url,sort,enabled) VALUES(?,?,?,?,?,?,?,?,?,?,?,1)',
  s.kind, s.book_id || null, s.collection_id || null, s.title || '', s.description || '', s.image || null, s.btn1?.[0] || '', s.btn1?.[1] || '', s.btn2?.[0] || '', s.btn2?.[1] || '', i));

setSetting('themes', { default: 'classic' });

// ---- sample activity (so a fresh install has something to look at; skip with --no-activity) ----
if (!process.argv.includes('--no-activity')) {
  const ids = Object.values(bookId), U = ['reader@athenaeum.test', 'nadia@athenaeum.test', 'tom@athenaeum.test'].map((e) => uid[e]);
  const ev = db.prepare('INSERT INTO events(user_id,book_id,kind,value,ts) VALUES(?,?,?,?,?)');
  let seedN = 5; const r = () => (seedN = (seedN * 16807) % 2147483647) / 2147483647;
  for (let d = 0; d < 30; d++) for (let k = 0; k < 6 + Math.floor(r() * 14); k++) {
    const b = BOOKS[Math.floor(Math.pow(r(), 1.6) * BOOKS.length)]; const t = now() - d * 86400000 - r() * 80000000;
    ev.run(r() < 0.6 ? U[Math.floor(r() * 3)] : null, bookId[b.slug], 'view', 0, t);
    if (r() < 0.45) ev.run(U[Math.floor(r() * 3)], bookId[b.slug], 'read', Math.floor(300 + r() * 2400), t + 1000);
    if (r() < 0.12) ev.run(U[Math.floor(r() * 3)], bookId[b.slug], 'download', 1, t + 2000);
    if (r() < 0.06) ev.run(U[Math.floor(r() * 3)], bookId[b.slug], 'complete', 0, t + 3000);
  }
  const ub = db.prepare('INSERT OR REPLACE INTO user_books(user_id,book_id,favorite,fav_ts,readlist,list_ts,completed,done_ts,progress_page,progress_ts,last_read_at,last_viewed_at,seconds,completed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const t = now(), h = 3600000;
  const R = uid['reader@athenaeum.test'];
  ub.run(R, bookId['pride-prejudice'], 1, t - 5 * h, 0, 0, 0, 0, 12, t - 2 * h, t - 2 * h, t - 2 * h, 5400, null);
  ub.run(R, bookId['adventures-holmes'], 1, t - 30 * h, 0, 0, 0, 0, 8, t - 20 * h, t - 20 * h, t - 20 * h, 2200, null);
  ub.run(R, bookId['art-of-war'], 0, 0, 0, 0, 1, t - 90 * h, 24, t - 90 * h, t - 90 * h, t - 90 * h, 4000, t - 90 * h);
  ub.run(R, bookId['alchemy-happiness'], 0, 0, 1, t - 10 * h, 0, 0, 0, 0, null, t - 10 * h, 0, null);
  ub.run(R, bookId['relativity'], 0, 0, 1, t - 12 * h, 0, 0, 0, 0, null, t - 12 * h, 0, null);
  run('INSERT INTO bookmarks(id,user_id,book_id,page,label,updated_at) VALUES(?,?,?,?,?,?)', 'seed-bm-1', R, bookId['pride-prejudice'], 5, 'Chapter 1 begins', t - 2 * h);
  run('INSERT INTO notes(id,user_id,book_id,page,text,updated_at) VALUES(?,?,?,?,?,?)', 'seed-note-1', R, bookId['pride-prejudice'], 7, 'Love the opening — worth re-reading slowly.', t - 2 * h);
}
console.log(`\nSeeded ${BOOKS.length} books. Accounts:\n` + users.map(([n, e, r, p]) => `  ${r.padEnd(16)} ${e.padEnd(26)} ${p}`).join('\n'));
