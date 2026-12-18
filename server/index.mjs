
// Athenaeum server — zero runtime dependencies (Node >= 22.13: http + node:sqlite).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ROOT, DIRS, db, getSetting, get, run, now } from './lib/db.mjs';
import { Router, HttpError, json, sendFile, MIME } from './lib/http.mjs';
import { sessionUser, effectivePerms, rateLimit, clientIp, hashPassword } from './lib/auth.mjs';
import { recoverJobs, toolAvailable } from './lib/jobs.mjs';
import { register as regPublic, publicConfig } from './routes/public.mjs';
import { register as regUser } from './routes/user.mjs';
import { register as regAdmin } from './routes/admin.mjs';

const PORT = +process.env.PORT || 3000;
const PUB = path.join(ROOT, 'web/public');
const router = new Router();
regPublic(router);
regUser(router);
regAdmin(router);

const esc = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;'
  })[c]);

const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; worker-src 'self' blob:; connect-src 'self' blob:; font-src 'self' data:; frame-src https://www.youtube-nocookie.com https://player.vimeo.com; object-src 'none'; base-uri 'self'; form-action 'self'",
};

function indexHtml() {
  const g = getSetting('general');
  const seo = getSetting('seo');
  const br = getSetting('branding');

  let html = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');

  const title = seo.title || `${g.siteName} — ${g.tagline}`;
  const desc = seo.description || g.description;

  html = html.replace(
    '<!--SEO-->',
    `<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><meta name="robots" content="${esc(seo.robots)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">${seo.ogImage ? `<meta property="og:image" content="${esc(seo.ogImage)}">` : ''}${br.favicon ? `<link rel="icon" href="/media/${esc(br.favicon)}">` : '<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">'}`
  );

  return html;
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const query = Object.fromEntries(url.searchParams);

  for (const [k, v] of Object.entries(SECURITY)) {
    res.setHeader(k, v);
  }

  const secure = req.headers['x-forwarded-proto'] === 'https';

  if (secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }

  if (p.startsWith('/media/')) {
    return sendFile(
      req,
      res,
      path.join(DIRS.assets, path.basename(p)),
      { cache: 'public, max-age=604800' }
    );
  }

  if (p === '/manifest.webmanifest') {
    const g = getSetting('general');
    const br = getSetting('branding');

    return json(res, {
      name: g.siteName + ' Digital Library',
      short_name: g.siteName.slice(0, 12),
      description: g.description,
      start_url: '/?source=pwa',
      scope: '/',
      display: 'standalone',
      orientation: 'any',
      background_color: '#2b1d14',
      theme_color: '#2b1d14',
      categories: ['books', 'education'],
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml' }
      ],
      shortcuts: [
        { name: 'My Downloads', url: '/me/downloads' },
        { name: 'Continue Reading', url: '/me/continue' }
      ]
    }, 200, {
      'Cache-Control': 'no-cache',
      'Content-Type': 'application/manifest+json'
    });
  }

  if (p === '/api/health' && ['GET', 'HEAD'].includes(req.method)) {
    const [metadata, textExtraction, thumbnails] = await Promise.all([
      toolAvailable('pdfinfo', ['-v']),
      toolAvailable('pdftotext', ['-v']),
      toolAvailable('pdftoppm', ['-v'])
    ]);
    const pdfProcessing = metadata && textExtraction && thumbnails;
    return json(res, { ok: pdfProcessing, service: 'muktopata', pdfProcessing }, pdfProcessing ? 200 : 503, { 'Cache-Control': 'no-store' });
  }

  if (p.startsWith('/api/')) {
    const user = sessionUser(req);
    const m = router.match(req.method, p);

    if (!m) {
      throw new HttpError(404, 'Not found');
    }

    if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-lib'] !== '1') {
      throw new HttpError(403, 'Missing request header');
    }

    if (!rateLimit('api:' + clientIp(req), 900, 60000)) {
      throw new HttpError(429, 'Too many requests. Slow down a little.');
    }

    const maint = getSetting('maintenance');

    if (
      maint.enabled &&
      !(user && user.role !== 'user') &&
      !['/api/config', '/api/auth/login', '/api/me', '/api/auth/logout'].includes(p)
    ) {
      throw new HttpError(503, maint.message);
    }

    if (
      !user &&
      !getSetting('access').guestBrowse &&
      !['/api/config', '/api/auth/login', '/api/auth/register', '/api/me'].includes(p)
    ) {
      throw new HttpError(401, 'Please sign in to browse the library.');
    }

    return m.handler({
      req,
      res,
      params: m.params,
      query,
      user,
      secure,
      url
    });
  }

  // Static files from web/public
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    throw new HttpError(405, 'Method not allowed');
  }

  const safe = path.normalize(decodeURIComponent(p))
    .replace(/^(\.\.[/\\])+/, '');

  const file = path.join(PUB, safe);

  if (
    file.startsWith(PUB) &&
    fs.existsSync(file) &&
    fs.statSync(file).isFile() &&
    path.basename(file) !== 'index.html'
  ) {
    const noCache = /sw\.js$/.test(file) || /\.webmanifest$/.test(file);

    return sendFile(req, res, file, {
      cache: noCache
        ? 'no-cache'
        : /\.(js|css)$/.test(file)
          ? 'public, max-age=3600'
          : 'public, max-age=86400'
    });
  }

  if (path.extname(p) && !p.endsWith('.html')) {
    throw new HttpError(404, 'Not found');
  }

  const html = indexHtml();

  res.writeHead(200, {
    'Content-Type': MIME['.html'],
    'Cache-Control': 'no-cache'
  });

  res.end(html);
}

export const server = http.createServer(async (req, res) => {
  try {
    await handle(req, res);
  } catch (e) {
    const status = e.status || 500;

    if (status === 500) {
      console.error('[error]', req.method, req.url, e);
    }

    if (res.headersSent) {
      return res.destroy();
    }

    if (!req.url.startsWith('/api/')) {
      res.writeHead(status, { 'Content-Type': 'text/plain' });
      return res.end(status === 404 ? 'Not found' : 'Error');
    }

    json(
      res,
      { error: status === 500 ? 'Something went wrong on the server.' : e.message },
      status
    );
  }
});

server.requestTimeout = 0;
server.headersTimeout = 30000;

// Start server (Windows + Linux compatible)
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  const bootstrapEmail = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  const bootstrapPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  // Promote exactly one first self-registered reader to Admin. A durable flag prevents later sign-ups
  // from being promoted again after the first account's role changes from user to admin.
  db.exec('CREATE TABLE IF NOT EXISTS system_flags(key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  // If a reader account predates this bootstrap rule, promote the earliest one once and lock the flag.
  const firstExistingReader = get("SELECT id FROM users WHERE role='user' ORDER BY created_at,id LIMIT 1");
  if (firstExistingReader && !get("SELECT 1 FROM system_flags WHERE key='first_reader_promoted'")) {
    run("UPDATE users SET role='admin' WHERE id=?", firstExistingReader.id);
    run("INSERT OR IGNORE INTO system_flags(key,value) VALUES('first_reader_promoted','1')");
  }
  db.exec(`DROP TRIGGER IF EXISTS promote_first_reader_to_admin;
    CREATE TRIGGER promote_first_reader_to_admin AFTER INSERT ON users
      WHEN NEW.role='user' AND NOT EXISTS (SELECT 1 FROM system_flags WHERE key='first_reader_promoted')
      BEGIN
        UPDATE users SET role='admin' WHERE id=NEW.id;
        INSERT OR IGNORE INTO system_flags(key,value) VALUES('first_reader_promoted','1');
      END;`);
  if (bootstrapEmail || bootstrapPassword) {
    if (!bootstrapEmail || !bootstrapPassword || bootstrapPassword.length < 16 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bootstrapEmail)) {
      throw new Error('Set a valid BOOTSTRAP_ADMIN_EMAIL and a BOOTSTRAP_ADMIN_PASSWORD of at least 16 characters.');
    }
    if (!get('SELECT id FROM users LIMIT 1')) {
      const name = (process.env.BOOTSTRAP_ADMIN_NAME || 'Athenaeum Administrator').trim().slice(0, 100);
      run("INSERT INTO users(name,email,password_hash,role,status,created_at) VALUES(?,?,?,'super_admin','active',?)", name, bootstrapEmail, await hashPassword(bootstrapPassword), now());
      console.log('Initial administrator account provisioned.');
    }
  }
  recoverJobs();

  server.listen(PORT, () => {
    console.log(`Athenaeum running on http://localhost:${PORT}`);
  });
}
