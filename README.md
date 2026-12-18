# Athenaeum — Premium Realistic Digital Library

Phase 1 (library site), Phase 2 (flipbook reader), Phase 3 (admin control center) and the offline-first PWA layer, in one project.
Node 22 + built-in SQLite (no runtime dependencies) · React 19 front end · PDF.js reader.

## Run it
```bash
npm install            # only needed to REBUILD the front end / run tests (esbuild, react, pdfjs-dist, playwright)
node server/seed.mjs   # 34 sample PDFs, shelves, hero slides, demo accounts (processed through the real pipeline)
node server/index.mjs  # http://localhost:3000   (PORT=… to change)
```
The compiled front end is already in `web/public/assets`, so running the server needs no install. Rebuild with `npm run build`. Run the tests with `npm test` (uses its own temporary database).

Demo accounts: staff password `Admin#12345` — `super@`, `admin@`, `content@`, `mod@`, `analyst@athenaeum.test`; readers password `Reader#12345` — `reader@`, `nadia@`, `tom@athenaeum.test`. **Change these before any real use.**

## Architecture
- `server/` API + static server. `lib/db.mjs` schema/settings, `auth.mjs` sessions + RBAC, `jobs.mjs` PDF pipeline (poppler: integrity, thumbnails, text extraction, scanned detection; tesseract OCR if installed), `routes/{public,user,admin}.mjs`. Every admin route is permission-checked on the server.
- `web/src/` site (`App`, `Pages`, `Shelf` 3D shelves), `reader/` (own page-curl engine, PDF.js text layer, scroll mode), `admin/` control center, `store.js` local-first state + sync, `downloads.js` OPFS download manager, `pwa.js` honest install UX, `tools/sw.template.js` service worker.
- Uploads are streamed, validated (`%PDF-` header + integrity), processed in a background queue. Failed processing leaves a private draft with Retry. Replacing a PDF creates a new version; the live version only changes on success; old versions can be restored.

## How the references shaped each phase
- **Phase 1 — Open Library / Internet Archive:** shelves are discovery rows with fast search, facets and "continue reading"; metadata-first book pages.
- **Phase 2 — Heyzine, FlippingBook, Publuu, IA BookReader:** Heyzine's double-page spread, corner/edge turning, bottom page bar, zoom, fullscreen and hide-UI; Publuu/FlippingBook's per-publication appearance and control toggles (our per-book overrides); BookReader's table of contents, in-book search and single/scroll fallbacks. The original PDF is rendered, so Bengali, equations and tables are preserved.
- **Phase 3 — the supplied admin screenshots:** maroon collapsible sidebar with tooltips, card dashboard, table + bulk actions, Heyzine-style editor with live preview.
(References were taken from the supplied spec and screenshots; no live web research was possible in the build environment.)

## Honest limitations
- The page curl is a multi-strip bend simulation, not full corner-fold geometry (a flip library could not be installed offline).
- Scroll mode assumes uniform page size. Note highlights use text-quote matching.
- "Wi-Fi only" downloads can't be enforced where `navigator.connection` is missing.
- No 2FA / email verification. Full database restore is manual (config snapshots restore in-app).
- Sample PDFs contain generated filler text. Real iOS/Android installs and HTTPS-only features (install prompt, service worker off localhost) must be verified on your deployment — serve behind HTTPS.
