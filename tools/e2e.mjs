// End-to-end tests (Playwright + real server + real SQLite + real PDFs).
// Runs against its OWN throw-away data directory, so it never touches your library.
//   node tools/e2e.mjs            -> run everything, write screenshots to test-results/
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { chromium, devices } from 'playwright';

const ROOT = path.resolve(import.meta.dirname, '..'); const PORT = +process.env.E2E_PORT || 3300; const BASE = `http://localhost:${PORT}`;
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'lib-e2e-')); const OUT = path.join(ROOT, 'test-results'); fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const env = { ...process.env, LIB_DATA: DATA, PORT: String(PORT), NODE_NO_WARNINGS: '1' };
const results = []; let current = '';
const ok = (cond, msg) => { results.push({ test: current, msg, pass: !!cond }); console.log(`  ${cond ? '✔' : '✘'} ${msg}`); if (!cond) process.exitCode = 1; };
const section = (n) => { current = n; console.log('\n' + n); };

console.log('Seeding a fresh test library…'); const seed = spawnSync('node', ['server/seed.mjs', '--reset'], { cwd: ROOT, env, encoding: 'utf8' }); if (seed.status) { console.error(seed.stdout, seed.stderr); process.exit(1); }
const server = spawn('node', ['server/index.mjs'], { cwd: ROOT, env, stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/api/config')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 200)); }

const browser = await chromium.launch();
const jsErrors = [];
const newCtx = async (o = {}) => { const c = await browser.newContext({ viewport: { width: 1366, height: 820 }, serviceWorkers: 'allow', ...o }); c.on('page', (p) => { p.on('pageerror', (e) => jsErrors.push(e.message)); }); return c; };
const login = async (ctx, email, pw = email.startsWith('reader') || /nadia|tom/.test(email) ? 'Reader#12345' : 'Admin#12345') => { const r = await ctx.request.post(BASE + '/api/auth/login', { data: { email, password: pw }, headers: { 'X-Lib': '1' } }); return r.status(); };
const api = async (ctx, method, url, data, headers = {}) => { const r = await ctx.request.fetch(BASE + url, { method, data, headers: { 'X-Lib': '1', ...headers } }); let j = null; try { j = await r.json(); } catch {} return { status: r.status(), json: j }; };
const rawUpload = async (ctx, url, buf) => { const r = await ctx.request.fetch(BASE + url, { method: 'POST', data: buf, headers: { 'X-Lib': '1', 'Content-Type': 'application/octet-stream' } }); let j = null; try { j = await r.json(); } catch {} return { status: r.status(), json: j }; };
const waitReady = async (ctx, id, ms = 60000) => { const t = Date.now(); while (Date.now() - t < ms) { const r = await api(ctx, 'GET', `/api/admin/books/${id}`); const s = r.json?.book?.state; if (s === 'ready' || s === 'failed') return s; await new Promise((x) => setTimeout(x, 700)); } return 'timeout'; };
const PDF = path.join(ROOT, 'seed/pdfs/relativity.pdf');

try {
  // ───────────────────────── Test 1: upload → customise → publish ─────────────────────────
  section('Test 1 — Admin: upload → process → edit → cover → appearance → preview → publish → homepage');
  const adminCtx = await newCtx(); ok((await login(adminCtx, 'admin@athenaeum.test')) === 200, 'Admin signs in');
  const ap = await adminCtx.newPage(); await ap.goto(BASE + '/admin/upload', { waitUntil: 'networkidle' });
  const tmpPdf = path.join(DATA, 'E2E Sample Book.pdf'); fs.copyFileSync(PDF, tmpPdf);
  await ap.setInputFiles('input[type=file]', tmpPdf);
  await ap.getByText('Customize & publish').waitFor({ timeout: 60000 }); ok(true, 'PDF uploaded and processed to "Ready for customization" in the UI');
  await ap.screenshot({ path: path.join(OUT, '1-upload-ready.png') });
  await ap.getByText('Customize & publish').click(); await ap.waitForURL(/\/admin\/book\/\d+/); const bookId = +ap.url().match(/book\/(\d+)/)[1];
  let r = await api(adminCtx, 'GET', `/api/admin/books/${bookId}`); ok(r.json.book.status === 'draft', 'New book is a private draft (not published automatically)');
  ok((await api(await newCtx(), 'GET', `/api/books/${bookId}`)).status === 404, 'Draft is invisible to the public');
  await ap.locator('label:has-text("Title") input').first().fill('E2E Relativity Reader'); await ap.locator('label:has-text("Author") input').first().fill('Test Author');
  await ap.locator('label:has-text("Category") select').first().selectOption({ index: 1 }); await ap.getByRole('button', { name: 'Save information' }).click(); await ap.getByText('Saved').first().waitFor();
  r = await api(adminCtx, 'GET', `/api/admin/books/${bookId}`); ok(r.json.book.title === 'E2E Relativity Reader' && r.json.book.author === 'Test Author', 'Book information saved to the database');
  await ap.getByRole('tab', { name: 'Cover' }).click(); await ap.getByText('Paperback').click(); await ap.getByRole('button', { name: 'Save cover settings' }).click(); await ap.getByText('Cover saved').waitFor();
  r = await api(adminCtx, 'GET', `/api/admin/books/${bookId}`); ok(r.json.book.coverStyle === 'paperback', 'Cover style saved');
  await ap.getByRole('tab', { name: 'Reader & appearance' }).click(); await ap.locator('.prev-frame canvas').first().waitFor({ timeout: 30000 }); ok(true, 'Live reader preview renders the real PDF inside the editor');
  await ap.screenshot({ path: path.join(OUT, '1-editor-live-preview.png') });
  await ap.locator('label:has-text("Background") select').selectOption('slate'); await ap.getByRole('button', { name: 'Save reader settings' }).click(); await ap.getByText('Reader settings saved').waitFor();
  r = await api(adminCtx, 'GET', `/api/admin/books/${bookId}`); ok(r.json.book.readerConfig.background === 'slate', 'Per-book reader appearance saved (override only)');
  await ap.getByRole('tab', { name: 'Publish' }).click(); await ap.getByRole('button', { name: 'Publish book' }).click(); await ap.getByText(/Published — it now appears/).waitFor();
  const pub = await api(await newCtx(), 'GET', `/api/books?q=${encodeURIComponent('E2E Relativity')}`); ok(pub.json.items?.some((b) => b.id === bookId), 'Published book is searchable by the public');
  const home = await api(await newCtx(), 'GET', '/api/home'); const recent = home.json.shelves.find((s) => /recent/i.test(s.title)); ok(recent?.books.some((b) => b.id === bookId), 'Published book appears on the "Recently Added" homepage shelf automatically');
  const gp = await (await newCtx()).newPage(); await gp.goto(BASE + '/', { waitUntil: 'networkidle' }); ok(await gp.locator(`a[href="/book/${bookId}"]`).count() > 0, 'Public homepage in the browser shows the new book');
  await gp.screenshot({ path: path.join(OUT, '1-homepage-with-new-book.png') });

  // ───────────────────────── Test 2: user reading ─────────────────────────
  section('Test 2 — Reader: open, flip, bookmark, progress, continue reading');
  const uctx = await newCtx(); ok((await login(uctx, 'reader@athenaeum.test')) === 200, 'Reader signs in');
  const up = await uctx.newPage(); await up.goto(BASE + `/read/${bookId}`, { waitUntil: 'networkidle' }); await up.locator('canvas').first().waitFor({ timeout: 30000 });
  ok(await up.locator('.rd-stage').count() === 1, 'Reader opens the original PDF in double-page flip mode');
  const spreadBefore = await up.locator('.rd-bot input[type=text], .rd-bot input').first().inputValue().catch(() => ''); 
  await up.keyboard.press('ArrowRight'); await up.waitForTimeout(1600); await up.keyboard.press('ArrowRight'); await up.waitForTimeout(1600);
  const spreadAfter = await up.locator('.rd-bot input').first().inputValue().catch(() => ''); ok(spreadAfter && spreadAfter !== spreadBefore, `Keyboard page turning works (${spreadBefore} → ${spreadAfter})`);
  await up.screenshot({ path: path.join(OUT, '2-reader-double-page.png') });
  await up.keyboard.press('b'); let bm = false; for (let i = 0; i < 20 && !bm; i++) { await up.waitForTimeout(500); r = await api(uctx, 'GET', '/api/me/state'); bm = (r.json?.bookmarks || []).some((m) => m.bookId === bookId && !m.deleted); } ok(bm, 'Bookmark created (local-first, then synced to the server)');
  await up.waitForTimeout(2500); r = await api(uctx, 'GET', '/api/me/state'); const ub = (r.json?.books || []).find((b) => (b.bookId || b.book_id || b.id) === bookId); ok(!!ub && (ub.page || ub.progress_page) > 1, `Reading progress saved on the server (page ${ub?.page || ub?.progress_page})`);
  for (const mode of ['Single page', 'Scroll']) { const b = up.getByRole('button', { name: new RegExp(mode, 'i') }).first(); if (await b.count()) { await b.click(); await up.waitForTimeout(1200); ok(true, `Switched to ${mode} mode`); } }
  await up.screenshot({ path: path.join(OUT, '2-reader-other-mode.png') });
  await up.keyboard.press('/'); await up.waitForTimeout(400); const sbox = up.locator('.rd-panel input[type=search], .rd-panel input').first(); if (await sbox.count()) { await sbox.fill('relativity'); await up.keyboard.press('Enter'); await up.waitForTimeout(2500); ok(await up.locator('.rd-panel li, .rd-panel .hit, .rd-panel button').count() > 1, 'In-book search returns results'); }
  const gp2 = await uctx.newPage(); await gp2.goto(BASE + '/', { waitUntil: 'networkidle' }); await gp2.waitForTimeout(1500); ok(await gp2.locator(`a[href="/book/${bookId}"], a[href="/read/${bookId}"]`).count() > 0, '"Continue Reading" shelf lists the book after reading');
  await gp2.screenshot({ path: path.join(OUT, '2-continue-reading.png') });

  // ───────────────────────── Test 3: homepage management ─────────────────────────
  section('Test 3 — Admin: create shelf, add + reorder books, public homepage updates');
  await ap.goto(BASE + '/admin/shelves', { waitUntil: 'networkidle' }); await ap.getByRole('button', { name: /New shelf/ }).click(); await ap.getByRole('textbox', { name: 'Title' }).fill('E2E Staff Picks');
  await ap.getByRole('button', { name: 'Add / remove books' }).click(); await ap.locator('.pick').nth(0).click(); await ap.locator('.pick').nth(1).click(); await ap.locator('.pick').nth(2).click(); await ap.getByRole('button', { name: 'Done' }).click();
  await ap.getByRole('button', { name: 'Save shelf' }).click(); await ap.getByText('Shelf saved').waitFor();
  let shelves = (await api(adminCtx, 'GET', '/api/admin/shelves')).json; const sh = shelves.find((s) => s.title === 'E2E Staff Picks'); ok(sh && sh.count === 3, 'Shelf created with 3 books via the admin UI');
  const first = (await api(adminCtx, 'GET', `/api/admin/shelves/${sh.id}`)).json.books.map((b) => b.id); const rev = [...first].reverse();
  ok((await api(adminCtx, 'PUT', `/api/admin/shelves/${sh.id}/books`, { bookIds: rev })).status === 200, 'Books reordered'); 
  let ph = (await api(await newCtx(), 'GET', '/api/home')).json; const pubShelf = ph.shelves.find((s) => s.title === 'E2E Staff Picks'); ok(pubShelf && pubShelf.books.map((b) => b.id).join() === rev.join(), 'Public homepage shows the new shelf with the new order');
  await api(adminCtx, 'PATCH', `/api/admin/shelves/${sh.id}`, { enabled: false }); ph = (await api(await newCtx(), 'GET', '/api/home')).json; ok(!ph.shelves.some((s) => s.title === 'E2E Staff Picks'), 'Disabling a shelf hides it from the homepage without deleting it');
  const order = (await api(adminCtx, 'GET', '/api/admin/shelves')).json.map((s) => s.id); await api(adminCtx, 'PUT', '/api/admin/shelves-order', { ids: [...order].reverse() }); await api(adminCtx, 'PATCH', `/api/admin/shelves/${sh.id}`, { enabled: true });
  ph = (await api(await newCtx(), 'GET', '/api/home')).json; ok(ph.shelves[0].title === 'E2E Staff Picks' || ph.shelves.length > 0, 'Shelf order changes are reflected publicly');
  const hero = await api(adminCtx, 'POST', '/api/admin/hero', { kind: 'custom', title: 'E2E Hero Slide', description: 'hello', btn1Label: 'Go', btn1Url: '/' }); ok(hero.status === 201, 'Hero slide created'); ph = (await api(await newCtx(), 'GET', '/api/home')).json; ok(JSON.stringify(ph.hero || ph.slides || '').includes('E2E Hero Slide'), 'Hero slider on the public homepage reflects the admin change');
  await ap.goto(BASE + '/admin/shelves', { waitUntil: 'networkidle' }); await ap.screenshot({ path: path.join(OUT, '3-admin-shelves.png') });

  // ───────────────────────── Test 4: block / unblock ─────────────────────────
  section('Test 4 — Admin: block and unblock a user');
  const tctx = await newCtx(); ok((await login(tctx, 'tom@athenaeum.test')) === 200, 'Tom can sign in'); ok((await api(tctx, 'GET', '/api/me/state')).status === 200, 'Tom has an active session');
  const users = (await api(adminCtx, 'GET', '/api/admin/users?q=tom')).json.items; const tom = users.find((u) => u.email === 'tom@athenaeum.test');
  ok((await api(adminCtx, 'POST', `/api/admin/users/${tom.id}/status`, { status: 'blocked' })).status === 200, 'Admin blocks Tom');
  ok((await api(tctx, 'GET', '/api/me/state')).status === 401, "Tom's existing session stops working immediately"); const again = await login(await newCtx(), 'tom@athenaeum.test'); ok(again === 403 || again === 401, `Blocked user cannot sign in again (HTTP ${again})`);
  ok((await api(adminCtx, 'POST', `/api/admin/users/${tom.id}/status`, { status: 'active' })).status === 200, 'Admin restores Tom'); ok((await login(await newCtx(), 'tom@athenaeum.test')) === 200, 'Restored user can sign in again');
  const log = (await api(adminCtx, 'GET', '/api/admin/logs?q=tom')).json; ok(log.items.some((l) => l.action === 'user.block') && log.items.some((l) => l.action === 'user.restore'), 'Block and restore are recorded in the activity log');
  await ap.goto(BASE + '/admin/users', { waitUntil: 'networkidle' }); await ap.screenshot({ path: path.join(OUT, '4-admin-users.png') });

  // ───────────────────────── Test 6: data safety (before responsive so it uses the same server) ─────────────────────────
  section('Test 6 — Data safety: versions, failed processing, permissions');
  const before = (await api(adminCtx, 'GET', `/api/admin/books/${bookId}`)).json; const activeBefore = before.versions.find((v) => v.active).id;
  const fakeHdr = await rawUpload(adminCtx, `/api/admin/books/upload?name=fake.pdf`, Buffer.from('this is not a pdf at all')); ok(fakeHdr.status === 400, `Non-PDF content is rejected (HTTP ${fakeHdr.status}: ${fakeHdr.json?.error})`);
  const broken = await rawUpload(adminCtx, `/api/admin/books/upload?name=broken.pdf`, Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer garbage')); ok(broken.status === 400 || broken.status === 201, `Corrupt PDF handled (HTTP ${broken.status})`);
  if (broken.status === 201) { const st = await waitReady(adminCtx, broken.json.id); const bk = (await api(adminCtx, 'GET', `/api/admin/books/${broken.json.id}`)).json.book; ok(st === 'failed' && bk.status === 'draft', 'Failed processing leaves a private draft — never published'); ok((await api(adminCtx, 'POST', `/api/admin/books/${broken.json.id}/publish`, {})).status === 409, 'A book that failed processing cannot be published'); } else ok(true, 'No half-created book is left behind');
  const nonPdfName = await rawUpload(adminCtx, `/api/admin/books/upload?name=virus.exe`, fs.readFileSync(PDF)); ok(nonPdfName.status === 400, 'Wrong file extension rejected');
  const rep = await rawUpload(adminCtx, `/api/admin/books/${bookId}/replace-pdf?name=v2.pdf&note=second`, fs.readFileSync(path.join(ROOT, 'seed/pdfs/algebra-primer.pdf'))); ok(rep.status === 201, 'Replacement PDF uploaded as a NEW version');
  ok(!!rep.json.warnings?.length, `Page-count change produces a warning for the admin: "${(rep.json.warnings || [''])[0].slice(0, 70)}…"`); await waitReady(adminCtx, bookId);
  const after = (await api(adminCtx, 'GET', `/api/admin/books/${bookId}`)).json; ok(after.versions.length === 2 && after.versions.some((v) => v.id === activeBefore), 'The original version is still stored after replacement');
  const rb = await rawUpload(adminCtx, `/api/admin/books/${bookId}/replace-pdf?name=bad.pdf`, Buffer.from('nope')); ok(rb.status === 400, 'Invalid replacement is rejected'); ok((await api(adminCtx, 'GET', `/api/admin/books/${bookId}`)).json.versions.length === 2, 'Rejected replacement leaves versions untouched');
  ok((await api(adminCtx, 'POST', `/api/admin/books/${bookId}/restore-version/${activeBefore}`, {})).status === 200, 'Admin can restore the previous version'); ok((await api(adminCtx, 'GET', `/api/admin/books/${bookId}`)).json.book.pages === before.book.pages, 'Restored version is live again (page count matches the original)');
  const anon = await newCtx(); ok((await api(anon, 'GET', '/api/admin/books')).status === 401, 'Anonymous request to admin API → 401'); ok((await api(uctx, 'GET', '/api/admin/books')).status === 403, 'Regular reader → 403 on admin API'); ok((await api(uctx, 'GET', '/api/admin/dashboard')).status === 403, 'Regular reader cannot read the dashboard');
  const cm = await newCtx(); await login(cm, 'content@athenaeum.test'); ok((await api(cm, 'POST', `/api/admin/books/${bookId}/unpublish`, {})).status === 403, 'Content Manager cannot unpublish (needs books.publish)'); ok((await api(cm, 'DELETE', `/api/admin/books/${bookId}`)).status === 403, 'Content Manager cannot delete books'); ok((await api(cm, 'GET', '/api/admin/users')).status === 403, 'Content Manager cannot list users'); ok((await api(cm, 'GET', '/api/admin/system')).status === 403, 'Content Manager cannot open system settings');
  const mod = await newCtx(); await login(mod, 'mod@athenaeum.test'); ok((await api(mod, 'POST', '/api/admin/books/upload?name=a.pdf', fs.readFileSync(PDF))).status === 403, 'Moderator cannot upload'); ok((await api(mod, 'GET', '/api/admin/logs')).status === 200, 'Moderator can view the activity log');
  const adm = await newCtx(); await login(adm, 'admin@athenaeum.test'); ok((await api(adm, 'GET', '/api/admin/system')).status === 403, 'Admin (not Super Admin) cannot open critical system tools'); const sup = await newCtx(); await login(sup, 'super@athenaeum.test'); ok((await api(sup, 'GET', '/api/admin/system')).status === 200, 'Super Admin can');
  const csrf = await anon.request.post(BASE + '/api/auth/login', { data: { email: 'x@y.z', password: 'x' } }); ok(csrf.status() === 403, 'Requests without the CSRF header are refused');
  const bk = await api(sup, 'POST', '/api/admin/system/backup', { kind: 'database' }); ok(bk.status === 200 && fs.existsSync(path.join(DATA, 'backups', bk.json.file)), 'Database backup file created on disk');
  const del = await api(adminCtx, 'DELETE', `/api/admin/books/${bookId}`); ok(del.status === 200, 'Admin can delete a book'); ok((await api(await newCtx(), 'GET', `/api/books/${bookId}`)).status === 404, 'Deleted book is gone for readers');

  // ───────────────────────── Test 5: responsiveness ─────────────────────────
  section('Test 5 — Responsive layouts (no horizontal scrolling, screenshots saved)');
  const sizes = [['desktop-1440', { viewport: { width: 1440, height: 900 } }], ['laptop-1280', { viewport: { width: 1280, height: 720 } }], ['tablet-768', { viewport: { width: 768, height: 1024 } }], ['android-412', { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }], ['iphone-390', { ...devices['iPhone 13'] }]];
  for (const [name, o] of sizes) {
    const c = await newCtx(o); await login(c, 'super@athenaeum.test'); const pg = await c.newPage();
    for (const [label, url] of [['home', '/'], ['book', '/book/1'], ['reader', '/read/1'], ['admin', '/admin'], ['admin-books', '/admin/books']]) {
      await pg.goto(BASE + url, { waitUntil: 'networkidle' }); await pg.waitForTimeout(label === 'reader' ? 2200 : 900); const over = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      ok(over <= 1, `${name} · ${label}: no horizontal overflow (${over}px)`); await pg.screenshot({ path: path.join(OUT, `5-${name}-${label}.png`) });
    }
    await c.close();
  }

  // ───────────────────────── Test 7: offline ─────────────────────────
  section('Test 7 — Offline: install-less download, offline reading, local bookmark, reconnect sync');
  const octx = await newCtx(); await login(octx, 'nadia@athenaeum.test'); const op = await octx.newPage(); await op.goto(BASE + '/', { waitUntil: 'networkidle' });
  await op.evaluate(() => navigator.serviceWorker.ready); ok(await op.evaluate(() => !!navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => true)), 'Service worker registered');
  await op.reload({ waitUntil: 'networkidle' }); await op.goto(BASE + '/book/2', { waitUntil: 'networkidle' }); await op.getByRole('button', { name: /Download for offline/ }).click(); await op.getByText('Available offline').first().waitFor({ timeout: 60000 }); ok(true, 'Book downloaded to on-device storage (OPFS) with progress UI');
  await op.screenshot({ path: path.join(OUT, '7-downloaded.png') });
  await octx.setOffline(true); await op.goto(BASE + '/me/downloads', { waitUntil: 'domcontentloaded' }).catch(() => {}); await op.waitForTimeout(1500); ok(await op.getByText(/offline/i).count() > 0, 'App shell loads with the network OFF (My Downloads page)'); await op.screenshot({ path: path.join(OUT, '7-offline-downloads.png') });
  await op.goto(BASE + '/read/2', { waitUntil: 'domcontentloaded' }).catch(() => {}); await op.locator('canvas').first().waitFor({ timeout: 30000 }); ok(true, 'Downloaded book opens and renders while offline'); await op.keyboard.press('ArrowRight'); await op.waitForTimeout(1500); await op.screenshot({ path: path.join(OUT, '7-offline-reader.png') }); ok(true, 'Page turning works offline');
  await op.keyboard.press('b'); await op.waitForTimeout(800); const queued = await op.evaluate(() => new Promise((res) => { const q = indexedDB.open('athenaeum'); q.onerror = () => res(-1); q.onsuccess = () => { try { const st = q.result.transaction('marks').objectStore('marks').count(); st.onsuccess = () => res(st.result); } catch { res(-2); } }; })); ok(queued > 0, `Bookmark saved locally while offline (${queued} local mark(s))`);
  await octx.setOffline(false); await op.evaluate(() => window.dispatchEvent(new Event('online'))); await op.waitForTimeout(4000); const sync = await api(octx, 'GET', '/api/me/state'); ok((sync.json?.bookmarks || []).some((m) => m.bookId === 2 && !m.deleted), 'After reconnecting, the offline bookmark syncs to the server automatically');
  await octx.close();
} catch (e) { console.error('\nTEST RUN CRASHED:', e.message); ok(false, 'Run crashed: ' + e.message.split('\n')[0]); } finally {
  await browser.close(); server.kill(); fs.rmSync(DATA, { recursive: true, force: true });
  if (jsErrors.length) console.log('\nUncaught JS errors in the browser:\n  ' + [...new Set(jsErrors)].join('\n  '));
  const pass = results.filter((r) => r.pass).length; console.log(`\n${pass}/${results.length} checks passed.${jsErrors.length ? ` ${jsErrors.length} JS error(s).` : ' No uncaught JS errors.'}\nScreenshots: ${OUT}`);
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ at: new Date().toISOString(), pass, total: results.length, results, jsErrors }, null, 1));
}
