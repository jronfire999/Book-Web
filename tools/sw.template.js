/* মুক্তপাতা service worker — app shell + reader engine precache, runtime image cache. Build id: __BUILD__ */
const BUILD = '__BUILD__';
const SHELL = `lib-shell-${BUILD}`, IMAGES = 'lib-covers', RUNTIME = 'lib-runtime';
const PRECACHE = __PRECACHE__;
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('lib-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
  if (e.data === 'clear-private') { caches.delete(RUNTIME); }
});
self.addEventListener('sync', (e) => {
  if (e.tag === 'lib-sync') e.waitUntil(self.clients.matchAll().then((cs) => cs.forEach((c) => c.postMessage('sync-now'))));
});
const isImg = (u) => u.pathname.startsWith('/media/') || /\/(cover-auto|thumb\/\d+)$/.test(u.pathname);
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== location.origin) return;
  // Never cache PDFs or private API data: downloads live in OPFS/IndexedDB, not in HTTP caches.
  if (url.pathname.endsWith('/pdf')) return;
  if (url.pathname === '/api/config') { e.respondWith(netFirst(req, RUNTIME)); return; }
  if (url.pathname.startsWith('/api/')) return;
  if (isImg(url)) { e.respondWith(cacheFirst(req, IMAGES)); return; }
  if (url.pathname.startsWith('/pdfjs/') || url.pathname.startsWith('/icons/')) { e.respondWith(cacheFirst(req, SHELL)); return; }
  if (req.mode === 'navigate') { e.respondWith(navigate(req)); return; }
  if (url.pathname.startsWith('/assets/') || url.pathname === '/manifest.webmanifest') { e.respondWith(cacheFirst(req, SHELL, true)); }
});
async function cacheFirst(req, name, revalidate) {
  const c = await caches.open(name); const hit = await c.match(req, { ignoreSearch: name === IMAGES ? false : true });
  if (hit) { if (revalidate && name !== SHELL) fetch(req).then((r) => r.ok && c.put(req, r)).catch(() => {}); return hit; }
  try { const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r; } catch { return hit || Response.error(); }
}
async function netFirst(req, name) {
  const c = await caches.open(name);
  try { const r = await fetch(req); if (r.ok) c.put(req, r.clone()); return r; } catch { return (await c.match(req)) || Response.error(); }
}
async function navigate(req) {
  try { const r = await fetch(req); const c = await caches.open(SHELL); c.put('/index.html', r.clone()); return r; }
  catch { return (await caches.match('/index.html')) || new Response('Offline', { status: 503 }); }
}
