import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

for (const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','DATABASE_URL']) {
  if (!process.env[key]) throw new Error(key + ' is required');
}
const storage = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2, ssl: { rejectUnauthorized: true } });
const bucket = process.env.SUPABASE_BUCKET || 'athenaeum-private';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

function exec(bin, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args);
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => stdout += chunk);
    child.stderr.on('data', chunk => stderr += chunk);
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(stdout) : reject(new Error(stderr.slice(0, 1200) || bin + ' exited ' + code)));
  });
}

async function claimJob() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query("SELECT id,type,book_id,version_id FROM jobs WHERE state='queued' AND type='process' ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1");
    if (!result.rowCount) { await client.query('COMMIT'); return null; }
    const job = result.rows[0];
    await client.query("UPDATE jobs SET state='running',attempts=attempts+1,started_at=$1,progress=1,error=NULL WHERE id=$2", [Date.now(), job.id]);
    await client.query('COMMIT');
    return job;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}

async function processJob(job) {
  const result = await pool.query('SELECT b.id,v.file FROM books b JOIN book_versions v ON v.book_id=b.id WHERE b.id=$1 AND v.id=$2', [job.book_id, job.version_id]);
  if (!result.rowCount) throw new Error('Book version not found');
  const objectKey = String(result.rows[0].file || '');
  if (!objectKey || objectKey.startsWith('/') || objectKey.split('/').includes('..')) throw new Error('book_versions.file must be a safe Storage object key');
  const downloaded = await storage.storage.from(bucket).download(objectKey);
  if (downloaded.error) throw downloaded.error;
  const temp = await mkdtemp(path.join(os.tmpdir(), 'athenaeum-'));
  try {
    const pdf = path.join(temp, 'source.pdf');
    await writeFile(pdf, Buffer.from(await downloaded.data.arrayBuffer()));
    const info = await exec('pdfinfo', ['-enc','UTF-8',pdf]);
    const pages = Number((info.match(/^Pages:\\s*(\\d+)/m) || [])[1] || 0);
    const dimensions = info.match(/^Page size:\\s*([\\d.]+) x ([\\d.]+)/m);
    if (!pages || !dimensions) throw new Error('PDF metadata could not be read');
    const width = Number(dimensions[1]), height = Number(dimensions[2]);
    const rawText = await exec('pdftotext', ['-enc','UTF-8','-layout',pdf,'-']);
    const pageTexts = rawText.split('\\f').slice(0, pages);
    while (pageTexts.length < pages) pageTexts.push('');
    await exec('pdftoppm', ['-f','1','-l','1','-jpeg','-scale-to','900',pdf,path.join(temp,'cover')]);
    const coverFile = (await readdir(temp)).find(name => name.startsWith('cover-') && name.endsWith('.jpg'));
    if (!coverFile) throw new Error('Cover image rendering failed');
    const coverKey = 'processed/' + job.book_id + '/v' + job.version_id + '/cover.jpg';
    const uploaded = await storage.storage.from(bucket).upload(coverKey, await readFile(path.join(temp,coverFile)), { contentType:'image/jpeg', upsert:true });
    if (uploaded.error) throw uploaded.error;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM book_text WHERE book_id=$1 AND version_id=$2',[job.book_id,job.version_id]);
      for (let i=0;i<pageTexts.length;i++) await client.query('INSERT INTO book_text(book_id,version_id,page,text) VALUES($1,$2,$3,$4)',[job.book_id,job.version_id,i+1,pageTexts[i].trim()]);
      await client.query('UPDATE book_versions SET pages=$1,page_w=$2,page_h=$3,thumbs=1 WHERE id=$4',[pages,width,height,job.version_id]);
      const scanned = pageTexts.join('').replace(/\\s/g,'').length/pages < 25;
      await client.query("UPDATE books SET pages=$1,page_w=$2,page_h=$3,orientation=$4,is_scanned=$5,active_version=$6,auto_cover=$7,processing_state='ready',processing_error=NULL,updated_at=$8 WHERE id=$9",[pages,width,height,width>height?'landscape':'portrait',scanned,job.version_id,coverKey,Date.now(),job.book_id]);
      await client.query("UPDATE jobs SET state='done',progress=100,finished_at=$1 WHERE id=$2",[Date.now(),job.id]);
      await client.query('COMMIT');
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  } finally { await rm(temp,{recursive:true,force:true}); }
}

async function main() {
  console.log('Athenaeum PDF worker online; bucket=' + bucket);
  for (;;) {
    let job;
    try {
      job = await claimJob();
      if (!job) { await pause(2500); continue; }
      await processJob(job);
      console.log('Completed PDF job', job.id);
    } catch (error) {
      console.error('PDF worker:', error.message);
      if (job) await pool.query("UPDATE jobs SET state='failed',error=$1,finished_at=$2 WHERE id=$3",[String(error.message).slice(0,2000),Date.now(),job.id]).catch(console.error);
      await pause(1500);
    }
  }
}
process.on('SIGTERM', async () => { await pool.end(); process.exit(0); });
main().catch(error => { console.error(error); process.exit(1); });
