# Athenaeum — Digital Library

Athenaeum is an empty-by-default digital library with a React reader, admin control center, and offline-first PWA interface.

## Important: no sample content

This repository intentionally contains **no sample books, PDFs, book covers, categories, demo users, or seeded activity**. A fresh deployment starts with an empty catalogue. Do not run a demo-data seed in production.

## Current application architecture

- React 19 front end and PDF.js reader.
- Node.js API server and admin/user/public routes.
- Existing SQLite implementation remains in the application code and must not be treated as production-ready on serverless storage.
- Supabase PostgreSQL adapter foundation is present on the migration branch; the API and PDF pipeline still require full asynchronous PostgreSQL + Supabase Storage integration before production deployment.
- PDF processing currently depends on Poppler and optional Tesseract. The separate Railway worker is not yet connected to the upload pipeline.

## Local development

```bash
npm install
npm run build
node server/index.mjs
```

The app should be migrated to Supabase-backed persistence and object storage before public production use. Never use predictable demo passwords or expose a Supabase service-role key in browser code.
