# Supabase Storage + PDF worker

Private bucket: `athenaeum-private`. The API upload route must upload original PDFs to object keys like `originals/<book-id>/v<version-id>.pdf`, store that key in `book_versions.file`, and create a `jobs` row with `type='process'`, `state='queued'`, `book_id`, `version_id`, and `created_at=Date.now()`.

The Railway worker claims queued jobs with PostgreSQL row locks, downloads originals using the Supabase service-role client, extracts page text, uploads a cover to `processed/<book-id>/v<version-id>/cover.jpg`, and updates `book_text`, `book_versions`, `books`, and `jobs`.

Railway variables: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (secret; Railway only), `DATABASE_URL` (Supabase PostgreSQL connection string), and optional `SUPABASE_BUCKET` (defaults to `athenaeum-private`). Never expose the service-role key to browser code.

**Integration warning:** The current Admin upload endpoint still writes to local disk and the app still uses synchronous SQLite. This worker is not production-connected until that endpoint and all database call sites are migrated. Do not deploy the current web app to Vercel yet.
