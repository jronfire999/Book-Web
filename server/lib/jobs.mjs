// Background PDF processing queue. Runs outside the request cycle using Poppler CLI tools (async child
// processes, so the event loop — and the Admin panel — never freezes while a large PDF is processed).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { get, all, run, tx, now, DIRS, J, getSetting } from './db.mjs';

const exec = promisify(execFile);
const BIN = { maxBuffer: 512 * 1024 * 1024 };
export const pdfPath = (v) => path.join(DIRS.pdf, v.file);
export const thumbDir = (bookId, versionId) => path.join(DIRS.thumbs, String(bookId), `v${versionId}`);

export async function toolAvailable(cmd, args = ['-v']) {
  try { await exec(cmd, args, { timeout: 5000 }); return true; } catch (e) { return e.code !== 'ENOENT'; }
}

export async function pdfInfo(file) {
  let out;
  try { out = (await exec('pdfinfo', ['-enc', 'UTF-8', file], BIN)).stdout; }
  catch (e) { throw new Error('The file could not be read as a PDF (' + String(e.stderr || e.message).split('\n')[0].slice(0, 160) + ')'); }
  const f = (k) => (out.match(new RegExp('^' + k + ':\\s*(.*)$', 'm')) || [])[1]?.trim() || '';
  const size = f('Page size').match(/([\d.]+) x ([\d.]+)/);
  const rot = parseInt(f('Page rot') || '0', 10);
  let w = size ? +size[1] : 0, h = size ? +size[2] : 0;
  if (rot === 90 || rot === 270) [w, h] = [h, w];
  return { pages: parseInt(f('Pages') || '0', 10), w, h, title: f('Title'), author: f('Author'), encrypted: /^yes/i.test(f('Encrypted')), producer: f('Producer'), subject: f('Subject') };
}

async function renderPages(file, outDir, first, last, scale) {
  const prefix = path.join(outDir, `_p${first}`);
  await exec('pdftoppm', ['-jpeg', '-jpegopt', 'quality=78', '-scale-to', String(scale), '-f', String(first), '-l', String(last), file, prefix], BIN);
  for (const name of fs.readdirSync(outDir)) {
    const m = name.match(new RegExp(`^_p${first}-(\\d+)\\.jpg$`));
    if (m) fs.renameSync(path.join(outDir, name), path.join(outDir, `${parseInt(m[1], 10)}.jpg`));
  }
}

async function dominantColor(file, tmp) {
  const prefix = tmp + '_c';
  await exec('pdftoppm', ['-f', '1', '-l', '1', '-scale-to', '24', file, prefix], BIN);
  const f = fs.readdirSync(path.dirname(prefix)).find((n) => n.startsWith(path.basename(prefix)));
  if (!f) return '#5b3a29';
  const buf = fs.readFileSync(path.join(path.dirname(prefix), f)); fs.unlinkSync(path.join(path.dirname(prefix), f));
  // PPM P6: header "P6\nW H\n255\n" then RGB bytes
  let pos = 0; const tok = []; while (tok.length < 4) { while (buf[pos] <= 32) pos++; let s = pos; while (buf[pos] > 32) pos++; tok.push(buf.toString('latin1', s, pos)); }
  pos++; let r = 0, g = 0, b = 0, n = 0;
  for (let i = pos; i + 2 < buf.length; i += 3) { r += buf[i]; g += buf[i + 1]; b += buf[i + 2]; n++; }
  r /= n; g /= n; b /= n;
  // Turn the average into a pleasant spine colour: keep hue, avoid near-white paper by darkening.
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let l = (mx + mn) / 510; if (l > 0.55) { const k = 0.55 / l; r *= k; g *= k; b *= k; }
  if (mx - mn < 18) { r *= 0.8; g *= 0.8; b = b * 0.8 + 12; }
  return '#' + [r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('');
}

export async function extractText(file, pages) {
  const { stdout } = await exec('pdftotext', ['-enc', 'UTF-8', '-layout', file, '-'], BIN);
  const parts = stdout.split('\f'); if (parts.length > pages) parts.length = pages;
  while (parts.length < pages) parts.push('');
  return parts.map((t) => t.replace(/[ \t]+\n/g, '\n').trim());
}

let ocrLangs = null;
export async function ocrStatus() {
  if (!(await toolAvailable('tesseract', ['--version']))) return { available: false, langs: [] };
  if (!ocrLangs) {
    try { const o = (await exec('tesseract', ['--list-langs'])).stdout; ocrLangs = o.split('\n').slice(1).map((s) => s.trim()).filter(Boolean); } catch { ocrLangs = ['eng']; }
  }
  return { available: true, langs: ocrLangs };
}

const STAGE = { processing: 10, thumbnails: 45, preparing: 80, ready: 100 };

async function setStage(job, book, stage, initial) {
  run('UPDATE jobs SET progress=? WHERE id=?', STAGE[stage] ?? 0, job.id);
  if (initial) run('UPDATE books SET processing_state=?, updated_at=? WHERE id=?', stage, now(), book.id);
}

async function processVersion(job) {
  const v = get('SELECT * FROM book_versions WHERE id=?', job.version_id);
  const book = get('SELECT * FROM books WHERE id=?', job.book_id);
  if (!v || !book) throw new Error('Book or version no longer exists');
  const initial = job.type === 'process' && !book.active_version;
  const file = pdfPath(v);
  await setStage(job, book, 'processing', initial);
  const info = await pdfInfo(file);
  if (info.encrypted) throw new Error('Password-protected PDFs are not supported. Remove the password and upload again.');
  if (!info.pages || !info.w) throw new Error('The PDF has no readable pages.');

  await setStage(job, book, 'thumbnails', initial);
  const dir = thumbDir(book.id, v.id);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  await renderPages(file, dir, 1, 1, 900);
  fs.renameSync(path.join(dir, '1.jpg'), path.join(dir, 'cover.jpg'));
  const maxThumbs = 400, tcount = Math.min(info.pages, maxThumbs);
  for (let a = 1; a <= tcount; a += 40) await renderPages(file, dir, a, Math.min(tcount, a + 39), 300);

  await setStage(job, book, 'preparing', initial);
  const texts = await extractText(file, info.pages);
  const chars = texts.reduce((s, t) => s + t.replace(/\s/g, '').length, 0);
  const scanned = chars / info.pages < 25 ? 1 : 0;
  const spine = await dominantColor(file, path.join(dir, '_tmp'));

  tx(() => {
    run('UPDATE book_versions SET pages=?, page_w=?, page_h=?, thumbs=? WHERE id=?', info.pages, info.w, info.h, tcount, v.id);
    run('DELETE FROM book_text WHERE book_id=? AND version_id=?', book.id, v.id);
    const ins = db_prepare('INSERT INTO book_text(book_id,version_id,page,text) VALUES(?,?,?,?)');
    texts.forEach((t, i) => ins.run(book.id, v.id, i + 1, t));
    const patch = { pages: info.pages, page_w: info.w, page_h: info.h, orientation: info.w > info.h ? 'landscape' : 'portrait', is_scanned: scanned, active_version: v.id, spine_color: spine, auto_cover: `/api/books/${book.id}/cover-auto?v=${v.id}`, processing_state: 'ready', processing_error: null, updated_at: now() };
    if (initial) {
      if (info.title && (!book.title || book.title === book.__placeholder)) patch.title = info.title;
      if (info.author && !book.author) patch.author = info.author;
    }
    const keys = Object.keys(patch);
    run(`UPDATE books SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`, ...keys.map((k) => patch[k]), book.id);
  });
  run('UPDATE jobs SET progress=100 WHERE id=?', job.id);
  return { pages: info.pages, scanned };
}

import { db } from './db.mjs';
const db_prepare = (sql) => db.prepare(sql);

async function ocrBook(job) {
  const st = await ocrStatus();
  if (!st.available) throw new Error('OCR engine (Tesseract) is not installed on this server.');
  const book = get('SELECT * FROM books WHERE id=?', job.book_id);
  const v = get('SELECT * FROM book_versions WHERE id=?', book.active_version);
  const lang = st.langs.includes('ben') && /bengali|bangla/i.test(book.language) ? (st.langs.includes('eng') ? 'ben+eng' : 'ben') : 'eng';
  const tmp = path.join(thumbDir(book.id, v.id), '_ocr'); fs.mkdirSync(tmp, { recursive: true });
  const ins = db.prepare('INSERT OR REPLACE INTO book_text(book_id,version_id,page,text) VALUES(?,?,?,?)');
  for (let p = 1; p <= v.pages; p++) {
    await exec('pdftoppm', ['-f', String(p), '-l', String(p), '-r', '170', '-png', pdfPath(v), path.join(tmp, 'p')], BIN);
    const img = fs.readdirSync(tmp).find((n) => n.endsWith('.png'));
    const out = await exec('tesseract', [path.join(tmp, img), 'stdout', '-l', lang], BIN);
    fs.unlinkSync(path.join(tmp, img));
    ins.run(book.id, v.id, p, out.stdout.trim());
    if (p % 3 === 0) run('UPDATE jobs SET progress=? WHERE id=?', Math.round((p / v.pages) * 100), job.id);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  run('UPDATE books SET is_scanned=0, updated_at=? WHERE id=?', now(), book.id);
}

export function enqueue(type, bookId, versionId) {
  const r = run('INSERT INTO jobs(type,book_id,version_id,state,created_at) VALUES(?,?,?,?,?)', type, bookId, versionId, 'queued', now());
  kick();
  return Number(r.lastInsertRowid);
}
let running = false;
export function kick() { if (!running) setImmediate(loop); }
async function loop() {
  if (running) return; running = true;
  try {
    for (;;) {
      const job = get("SELECT * FROM jobs WHERE state='queued' ORDER BY id LIMIT 1");
      if (!job) break;
      run("UPDATE jobs SET state='running', started_at=?, attempts=attempts+1, error=NULL WHERE id=?", now(), job.id);
      try {
        if (job.type === 'ocr') await ocrBook(job); else await processVersion(job);
        run("UPDATE jobs SET state='done', finished_at=?, progress=100 WHERE id=?", now(), job.id);
      } catch (e) {
        const msg = String(e.message || e).slice(0, 500);
        run("UPDATE jobs SET state='failed', finished_at=?, error=? WHERE id=?", now(), msg, job.id);
        const book = get('SELECT * FROM books WHERE id=?', job.book_id);
        // A failed *first* processing run leaves the book as an unpublishable draft in state 'failed'.
        if (book && !book.active_version) run("UPDATE books SET processing_state='failed', processing_error=?, status='draft', updated_at=? WHERE id=?", msg, now(), book.id);
        console.error('[job]', job.id, job.type, 'failed:', msg);
      }
    }
  } finally { running = false; }
}
export function recoverJobs() {
  run("UPDATE jobs SET state='queued' WHERE state='running'");
  kick();
}
export function retryJob(jobId) {
  const j = get('SELECT * FROM jobs WHERE id=?', jobId);
  if (!j || j.state !== 'failed') return false;
  run("UPDATE jobs SET state='queued', error=NULL, progress=0 WHERE id=?", jobId);
  if (j.type === 'process') run("UPDATE books SET processing_state='uploaded', processing_error=NULL WHERE id=? AND active_version IS NULL", j.book_id);
  kick(); return true;
}
