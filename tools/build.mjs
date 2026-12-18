// Bundles the React app with esbuild (code-split: the Reader and Admin are lazy chunks), copies pdf.js assets,
// and stamps the service worker with the exact list of files to precache for offline use.
import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const ROOT = path.resolve(import.meta.dirname, '..'), PUB = path.join(ROOT, 'web/public'), OUT = path.join(PUB, 'assets');
const watch = process.argv.includes('--watch');
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const pdfjs = path.join(ROOT, 'node_modules/pdfjs-dist');
fs.copyFileSync(path.join(pdfjs, 'build/pdf.worker.min.mjs'), path.join(OUT, 'pdf.worker.mjs'));
for (const d of ['cmaps', 'standard_fonts', 'wasm']) fs.cpSync(path.join(pdfjs, d), path.join(PUB, 'pdfjs', d), { recursive: true });

const opts = { entryPoints: { main: path.join(ROOT, 'web/src/main.jsx') }, outdir: OUT, bundle: true, splitting: true, format: 'esm', minify: !watch, sourcemap: watch ? 'inline' : false,
  target: ['es2022', 'chrome100', 'safari15'], jsx: 'automatic', loader: { '.svg': 'dataurl' }, metafile: true, entryNames: '[name]', chunkNames: 'chunk-[name]-[hash]', define: { 'process.env.NODE_ENV': watch ? '"development"' : '"production"' }, logLevel: 'warning' };
async function stamp(meta) {
  const files = Object.keys(meta.outputs).filter((f) => !f.endsWith('.map')).map((f) => '/' + path.relative(PUB, path.join(ROOT, f)));
  files.push('/assets/pdf.worker.mjs', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png');
  const build = crypto.createHash('sha1').update(files.map((f) => f.startsWith('/assets/') && fs.existsSync(path.join(PUB, f)) ? fs.readFileSync(path.join(PUB, f)) : f).join('|')).digest('hex').slice(0, 10);
  const sw = fs.readFileSync(path.join(ROOT, 'tools/sw.template.js'), 'utf8').replaceAll('__BUILD__', build).replace('__PRECACHE__', JSON.stringify(['/', '/theme-init.js', ...files], null, 1));
  fs.writeFileSync(path.join(PUB, 'sw.js'), sw);
  console.log(`built ${files.length} files, build ${build}`);
}
if (watch) { const ctx = await esbuild.context({ ...opts, plugins: [{ name: 's', setup: (b) => b.onEnd((r) => r.metafile && stamp(r.metafile)) }] }); await ctx.watch(); }
else { const r = await esbuild.build(opts); await stamp(r.metafile); }
