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

## First administrator (current SQLite runtime)

For a fresh, empty self-hosted database, set these server-only environment variables before the first start:

- `BOOTSTRAP_ADMIN_EMAIL` — the administrator's email address.
- `BOOTSTRAP_ADMIN_PASSWORD` — a unique password with at least 16 characters.
- `BOOTSTRAP_ADMIN_NAME` — optional display name.

The server creates one `super_admin` only when the `users` table is empty. It never logs the password and will not overwrite an existing account. Remove the bootstrap variables after the first successful start.

## Production deployment status

The current API runtime still uses SQLite and local disk paths. The asynchronous PostgreSQL adapter and Railway worker are foundations only; the upload pipeline, session/auth layer, and all API routes are not yet migrated to Supabase. Do not deploy this branch to Vercel or expose it publicly until that migration and the production checks are complete. Never expose a Supabase service-role key in browser code.
