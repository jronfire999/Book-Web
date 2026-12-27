// Accounts, personal library, and conflict-aware offline synchronisation.
import crypto from 'node:crypto';
import { all, get, run, tx, now, J, getSetting } from '../lib/db.mjs';
import { fail, json, readJson } from '../lib/http.mjs';
import { hashPassword, verifyPassword, createSession, cookieHeader, clearCookie, destroySession, publicUser, rateLimit, clientIp, audit, isStaff } from '../lib/auth.mjs';
import { summary, summaries, record, PUBLIC_WHERE } from '../lib/books.mjs';

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const needUser = (u) => { if (!u) fail(401, 'Please sign in.'); return u; };

export function register(r) {
  r.post('/api/auth/register', async ({ req, res, secure }) => {
    if (!getSetting('access').registrationOpen) fail(403, 'Registration is currently closed.');
    if (!rateLimit('reg:' + clientIp(req), 6, 3600000)) fail(429, 'Too many sign-ups from this address. Try again later.');
    const b = await readJson(req); const name = String(b.name || '').trim().slice(0, 80), email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
    if (name.length < 2) fail(400, 'Please enter your name.');
    if (!emailRe.test(email)) fail(400, 'Please enter a valid email address.');
    if (pw.length < 8) fail(400, 'Password must be at least 8 characters.');
    if (get('SELECT id FROM users WHERE email=?', email)) fail(409, 'An account with this email already exists.');
    const info = run('INSERT INTO users(name,email,password_hash,created_at,last_login_at) VALUES(?,?,?,?,?)', name, email, await hashPassword(pw), now(), now());
    const id = Number(info.lastInsertRowid), s = createSession(id, req);
    json(res, { user: publicUser(get('SELECT * FROM users WHERE id=?', id)) }, 201, { 'Set-Cookie': cookieHeader(s.token, s.ttl, secure) });
  });

  r.post('/api/auth/login', async ({ req, res, secure }) => {
    const ip = clientIp(req);
    if (!rateLimit('login:' + ip, 15, 600000)) fail(429, 'Too many attempts. Please wait a few minutes.');
    const b = await readJson(req); const email = String(b.email || '').trim().toLowerCase();
    const u = get('SELECT * FROM users WHERE email=?', email);
    if (u && u.locked_until > now()) fail(429, 'This account is temporarily locked after repeated failed sign-ins. Try again later.');
    if (!u || !(await verifyPassword(String(b.password || ''), u.password_hash))) {
      if (u) { const f = u.failed_logins + 1; run('UPDATE users SET failed_logins=?, locked_until=? WHERE id=?', f >= 8 ? 0 : f, f >= 8 ? now() + 900000 : 0, u.id); if (isStaff(u)) audit(req, u, 'admin.login_failed', u.email); }
      fail(401, 'Incorrect email or password.');
    }
    if (u.status !== 'active') fail(403, u.status === 'blocked' ? 'This account has been blocked. Contact support.' : 'This account is suspended. Contact support.');
    run('UPDATE users SET failed_logins=0, locked_until=0, last_login_at=? WHERE id=?', now(), u.id);
    const s = createSession(u.id, req);
    if (isStaff(u)) audit(req, u, 'admin.login', u.email);
    json(res, { user: publicUser(u) }, 200, { 'Set-Cookie': cookieHeader(s.token, s.ttl, secure) });
  });
  r.post('/api/auth/logout', async ({ req, res }) => { destroySession(req); json(res, { ok: true }, 200, { 'Set-Cookie': clearCookie() }); });
  r.get('/api/me', async ({ res, user }) => json(res, { user: publicUser(user) }));
  r.patch('/api/me', async ({ req, res, user }) => {
    needUser(user); const b = await readJson(req);
    if (b.name != null) { const n = String(b.name).trim().slice(0, 80); if (n.length < 2) fail(400, 'Name is too short.'); run('UPDATE users SET name=? WHERE id=?', n, user.id); }
    if (b.prefs && typeof b.prefs === 'object') { const p = { ...J(user.prefs, {}), ...b.prefs }; run('UPDATE users SET prefs=? WHERE id=?', JSON.stringify(p).slice(0, 4000), user.id); }
    if (b.newPassword) {
      if (!(await verifyPassword(String(b.currentPassword || ''), user.password_hash))) fail(400, 'Current password is incorrect.');
      if (String(b.newPassword).length < 8) fail(400, 'New password must be at least 8 characters.');
      run('UPDATE users SET password_hash=? WHERE id=?', await hashPassword(b.newPassword), user.id);
      run('DELETE FROM sessions WHERE user_id=? AND token_hash<>?', user.id, user._session);
    }
    json(res, { user: publicUser(get('SELECT * FROM users WHERE id=?', user.id)) });
  });

  // ---- personal library lists ----
  const listBooks = (user, where, order, limit = 200) => all(`SELECT b.*, ub.progress_page, ub.last_read_at, ub.completed_at, ub.last_viewed_at FROM user_books ub JOIN books b ON b.id=ub.book_id
      WHERE ub.user_id=? AND ${PUBLIC_WHERE} AND ${where} ORDER BY ${order} LIMIT ?`, user.id, limit).map((b) => ({ ...summary(b), progressPage: b.progress_page, lastRead: b.last_read_at, completedAt: b.completed_at, lastViewed: b.last_viewed_at }));
  r.get('/api/me/library', async ({ res, user }) => {
    needUser(user);
    json(res, {
      favorites: listBooks(user, 'ub.favorite=1', 'ub.fav_ts DESC'), readlist: listBooks(user, 'ub.readlist=1', 'ub.list_ts DESC'),
      continue: listBooks(user, 'ub.completed=0 AND ub.progress_page>0', 'ub.last_read_at DESC'), completed: listBooks(user, 'ub.completed=1', 'ub.completed_at DESC'),
      recent: listBooks(user, 'ub.last_viewed_at IS NOT NULL', 'ub.last_viewed_at DESC', 40),
      history: listBooks(user, 'ub.last_read_at IS NOT NULL', 'ub.last_read_at DESC', 100),
    });
  });
  r.get('/api/me/stats', async ({ res, user }) => {
    needUser(user);
    const t = get('SELECT COUNT(*) opened, COALESCE(SUM(completed),0) done, COALESCE(SUM(seconds),0) secs, COALESCE(SUM(favorite),0) favs FROM user_books WHERE user_id=? AND (progress_page>0 OR completed=1)', user.id);
    const pages = get('SELECT COALESCE(SUM(progress_page),0) p FROM user_books WHERE user_id=?', user.id).p;
    const dayStart = new Date(); dayStart.setHours(0,0,0,0); const todaySeconds = get("SELECT COALESCE(SUM(value),0) s FROM events WHERE user_id=? AND kind='read' AND ts>=?", user.id, dayStart.getTime()).s;
    const days = all(`SELECT strftime('%Y-%m-%d', ts/1000, 'unixepoch') d, SUM(value) s FROM events WHERE user_id=? AND kind='read' AND ts>? GROUP BY d ORDER BY d`, user.id, now() - 30 * 86400000);
    const cats = all(`SELECT c.name, COUNT(*) n FROM user_books ub JOIN books b ON b.id=ub.book_id JOIN categories c ON c.id=b.category_id WHERE ub.user_id=? AND (ub.progress_page>0 OR ub.completed=1) GROUP BY c.id ORDER BY n DESC LIMIT 6`, user.id);
    const marks = get('SELECT COUNT(*) n FROM bookmarks WHERE user_id=? AND deleted=0', user.id).n, notes = get('SELECT COUNT(*) n FROM notes WHERE user_id=? AND deleted=0', user.id).n;
    json(res, { opened: t.opened, completed: t.done, seconds: t.secs, favorites: t.favs, pagesRead: pages, todaySeconds, days, categories: cats, bookmarks: marks, notes });
  });

  // ---- full sync snapshot (used on login / reconnect) ----
  r.get('/api/me/state', async ({ res, user }) => {
    needUser(user);
    const books = all('SELECT * FROM user_books WHERE user_id=?', user.id).map((r2) => ({ bookId: r2.book_id, fav: !!r2.favorite, favTs: r2.fav_ts, list: !!r2.readlist, listTs: r2.list_ts, done: !!r2.completed, doneTs: r2.done_ts, page: r2.progress_page, progTs: r2.progress_ts, lastRead: r2.last_read_at, seconds: r2.seconds }));
    const bookmarks = all('SELECT id,book_id bookId,page,label,deleted,updated_at ts FROM bookmarks WHERE user_id=?', user.id);
    const notes = all('SELECT id,book_id bookId,page,text,quote,deleted,updated_at ts FROM notes WHERE user_id=?', user.id);
    json(res, { books, bookmarks, notes, serverTime: now() });
  });

  // ---- conflict-aware batch sync ----
  // Each op: {opId, type, bookId, ts, ...payload}. Per-field timestamps decide winners: an op older than what the
  // server already holds is rejected as a conflict and the server value is returned so the device can adopt it.
  r.post('/api/sync', async ({ req, res, user }) => {
    needUser(user);
    const { ops = [] } = await readJson(req, 4 * 1024 * 1024);
    if (!Array.isArray(ops) || ops.length > 500) fail(400, 'Bad batch');
    const results = [];
    const ensure = (b) => run('INSERT OR IGNORE INTO user_books(user_id,book_id) VALUES(?,?)', user.id, b);
    for (const op of ops) {
      const res1 = { opId: op.opId, status: 'applied' };
      try {
        const bookId = +op.bookId; const ts = Math.min(+op.ts || now(), now() + 60000);
        if (!get('SELECT id FROM books WHERE id=?', bookId)) { res1.status = 'rejected'; res1.reason = 'book_missing'; results.push(res1); continue; }
        ensure(bookId);
        const ub = get('SELECT * FROM user_books WHERE user_id=? AND book_id=?', user.id, bookId);
        switch (op.type) {
          case 'fav': if (ts >= ub.fav_ts) run('UPDATE user_books SET favorite=?, fav_ts=? WHERE user_id=? AND book_id=?', op.value ? 1 : 0, ts, user.id, bookId); else { res1.status = 'conflict'; res1.server = { fav: !!ub.favorite, ts: ub.fav_ts }; } break;
          case 'list': if (ts >= ub.list_ts) run('UPDATE user_books SET readlist=?, list_ts=? WHERE user_id=? AND book_id=?', op.value ? 1 : 0, ts, user.id, bookId); else { res1.status = 'conflict'; res1.server = { list: !!ub.readlist, ts: ub.list_ts }; } break;
          case 'done': if (ts >= ub.done_ts) { run('UPDATE user_books SET completed=?, done_ts=?, completed_at=? WHERE user_id=? AND book_id=?', op.value ? 1 : 0, ts, op.value ? ts : null, user.id, bookId); if (op.value) record(user.id, bookId, 'complete'); } else { res1.status = 'conflict'; res1.server = { done: !!ub.completed, ts: ub.done_ts }; } break;
          case 'progress': {
            const page = Math.max(0, Math.min(+op.page || 0, 100000));
            if (ts >= ub.progress_ts) run('UPDATE user_books SET progress_page=?, progress_ts=?, last_read_at=MAX(COALESCE(last_read_at,0),?) WHERE user_id=? AND book_id=?', page, ts, ts, user.id, bookId);
            else { res1.status = 'conflict'; res1.server = { page: ub.progress_page, ts: ub.progress_ts }; }
            break;
          }
          case 'readtime': { const s = Math.max(0, Math.min(+op.seconds || 0, 4 * 3600)); run('UPDATE user_books SET seconds=seconds+?, last_read_at=MAX(COALESCE(last_read_at,0),?) WHERE user_id=? AND book_id=?', s, ts, user.id, bookId); run('INSERT INTO events(user_id,book_id,kind,value,ts) VALUES(?,?,?,?,?)', user.id, bookId, 'read', s, ts); break; }
          case 'bookmark': {
            const id = String(op.id || '').slice(0, 64); if (!id) throw new Error('id');
            const ex = get('SELECT * FROM bookmarks WHERE id=? AND user_id=?', id, user.id);
            if (ex && ex.updated_at > ts) { res1.status = 'conflict'; res1.server = { id, deleted: !!ex.deleted, page: ex.page, label: ex.label, ts: ex.updated_at }; break; }
            run(`INSERT INTO bookmarks(id,user_id,book_id,page,label,deleted,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET page=excluded.page,label=excluded.label,deleted=excluded.deleted,updated_at=excluded.updated_at WHERE bookmarks.user_id=excluded.user_id`,
              id, user.id, bookId, +op.page || 1, String(op.label || '').slice(0, 200), op.deleted ? 1 : 0, ts); break;
          }
          case 'note': {
            const id = String(op.id || '').slice(0, 64); if (!id) throw new Error('id');
            const ex = get('SELECT * FROM notes WHERE id=? AND user_id=?', id, user.id);
            if (ex && ex.updated_at > ts) { res1.status = 'conflict'; res1.server = { id, deleted: !!ex.deleted, text: ex.text, page: ex.page, ts: ex.updated_at }; break; }
            run(`INSERT INTO notes(id,user_id,book_id,page,text,quote,deleted,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET page=excluded.page,text=excluded.text,quote=excluded.quote,deleted=excluded.deleted,updated_at=excluded.updated_at WHERE notes.user_id=excluded.user_id`,
              id, user.id, bookId, +op.page || 1, String(op.text || '').slice(0, 5000), String(op.quote || '').slice(0, 1000), op.deleted ? 1 : 0, ts); break;
          }
          default: res1.status = 'rejected'; res1.reason = 'unknown_type';
        }
      } catch (e) { res1.status = 'rejected'; res1.reason = String(e.message).slice(0, 80); }
      results.push(res1);
    }
    json(res, { results, serverTime: now() });
  });
  // ---- book requests from readers ----
  r.post('/api/me/book-requests', async ({ req, res, user }) => {
    needUser(user);
    const b = await readJson(req);
    const title = String(b.title || '').trim().slice(0, 180);
    const author = String(b.author || '').trim().slice(0, 120);
    const edition = String(b.edition || '').trim().slice(0, 120);
    const details = String(b.details || '').trim().slice(0, 1200);
    if (title.length < 2 || author.length < 2) fail(400, 'Please provide a book title and author.');
    run(`CREATE TABLE IF NOT EXISTS book_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT NOT NULL,
      author TEXT NOT NULL, edition TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL
    )`);
    run('INSERT INTO book_requests(user_id,title,author,edition,details,status,created_at) VALUES(?,?,?,?,?,?,?)',
      user.id, title, author, edition, details, 'pending', now());
    json(res, { ok: true }, 201);
  });
  r.get('/api/me/book-requests', async ({ res, user }) => {
    needUser(user);
    run(`CREATE TABLE IF NOT EXISTS book_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT NOT NULL,
      author TEXT NOT NULL, edition TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL
    )`);
    const items = all('SELECT id,title,author,status,created_at FROM book_requests WHERE user_id=? ORDER BY created_at DESC LIMIT 100', user.id);
    json(res, { items });
  });
  r.get('/api/me/notifications', async ({ res, user }) => {
    needUser(user);
    run(`CREATE TABLE IF NOT EXISTS book_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT NOT NULL,
      author TEXT NOT NULL, edition TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL
    )`);
    const requests = all('SELECT id,title,status,created_at FROM book_requests WHERE user_id=? ORDER BY created_at DESC LIMIT 20', user.id);
    json(res, { items: requests.map((r) => ({ id: 'request-' + r.id, kind: 'request', title: r.title, status: r.status, createdAt: r.created_at })) });
  });
  r.get('/api/me/recommendations', async ({ res, user }) => {
    needUser(user);
    const rows = all(`SELECT b.* FROM books b
      WHERE ${PUBLIC_WHERE}
        AND b.id NOT IN (SELECT book_id FROM user_books WHERE user_id=? AND (progress_page>0 OR favorite=1 OR completed=1))
        AND b.category_id IN (
          SELECT b2.category_id FROM user_books ub JOIN books b2 ON b2.id=ub.book_id
          WHERE ub.user_id=? AND b2.category_id IS NOT NULL
          GROUP BY b2.category_id ORDER BY MAX(COALESCE(ub.last_read_at,ub.last_viewed_at,0)) DESC LIMIT 4
        )
      ORDER BY b.views DESC, b.created_at DESC LIMIT 12`, user.id, user.id);
    json(res, { items: summaries(rows) });
  });
  r.get('/api/admin/book-requests', async ({ res, user }) => {
    needUser(user);
    if (!isStaff(user)) fail(403, 'Staff access required.');
    run(`CREATE TABLE IF NOT EXISTS book_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT NOT NULL,
      author TEXT NOT NULL, edition TEXT NOT NULL DEFAULT '', details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL
    )`);
    const items = all(`SELECT br.*, u.name requester_name, u.email requester_email
      FROM book_requests br JOIN users u ON u.id=br.user_id ORDER BY br.created_at DESC LIMIT 300`);
    json(res, { items });
  });

}
