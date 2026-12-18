// pdf.js wrapper: document loading, a shared LRU render cache and text layers. One engine for readers AND admin previews.
import * as pdfjs from 'pdfjs-dist';
pdfjs.GlobalWorkerOptions.workerSrc = '/assets/pdf.worker.mjs';
export { pdfjs };
export const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);

export async function openPdf(url, { onProgress } = {}) {
  const task = pdfjs.getDocument({ url, cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/', withCredentials: true, httpHeaders: { 'X-Lib': '1' }, enableXfa: false });
  if (onProgress) task.onProgress = ({ loaded, total }) => onProgress(loaded, total);
  const doc = await task.promise;
  const first = await doc.getPage(1); const vp = first.getViewport({ scale: 1 });
  return { doc, task, numPages: doc.numPages, ratio: vp.width / vp.height, w: vp.width, h: vp.height, pages: new Map([[1, first]]), cache: new Map(), inflight: new Map() };
}
export async function getPage(pdf, n) { if (pdf.pages.has(n)) return pdf.pages.get(n); const p = await pdf.doc.getPage(n); pdf.pages.set(n, p); return p; }

// Render page n so its CSS width is `cssW` — returns a cached <canvas> (do not mutate; drawImage from it).
export function renderPage(pdf, n, cssW) {
  const bucket = Math.round(cssW / 16) * 16, key = n + '@' + bucket; const hit = pdf.cache.get(key);
  if (hit) { pdf.cache.delete(key); pdf.cache.set(key, hit); return Promise.resolve(hit); }
  if (pdf.inflight.has(key)) return pdf.inflight.get(key);
  const p = (async () => {
    const page = await getPage(pdf, n); const base = page.getViewport({ scale: 1 }); const scale = (bucket * DPR()) / base.width;
    const vp = page.getViewport({ scale }); const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    const ctx = c.getContext('2d', { alpha: false }); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    pdf.cache.set(key, c); while (pdf.cache.size > 18) pdf.cache.delete(pdf.cache.keys().next().value);
    return c;
  })().finally(() => pdf.inflight.delete(key));
  pdf.inflight.set(key, p); return p;
}
export async function drawTextLayer(pdf, n, container, cssW) {
  const page = await getPage(pdf, n); const base = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: cssW / base.width });
  container.replaceChildren(); container.style.setProperty('--total-scale-factor', String(vp.scale)); container.style.setProperty('--scale-factor', String(vp.scale));
  const tl = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container, viewport: vp }); await tl.render(); return tl;
}
const textCache = new WeakMap();
// Lazily extracts and caches the text of every page (used for in-book search — works offline, supports Bengali).
export async function pageText(pdf, n) {
  let m = textCache.get(pdf); if (!m) textCache.set(pdf, (m = new Map())); if (m.has(n)) return m.get(n);
  const page = await getPage(pdf, n); const tc = await page.getTextContent(); const t = tc.items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join(' ').replace(/[ \t]+/g, ' ');
  m.set(n, t); return t;
}
export async function outline(pdf) {
  const o = await pdf.doc.getOutline().catch(() => null); if (!o) return [];
  const walk = async (items, depth) => { const out = []; for (const it of items) { let page = null; try { let dest = it.dest; if (typeof dest === 'string') dest = await pdf.doc.getDestination(dest); if (dest) page = (await pdf.doc.getPageIndex(dest[0])) + 1; } catch {} out.push({ title: it.title, page, depth }); if (it.items?.length) out.push(...(await walk(it.items, depth + 1))); } return out; };
  return (await walk(o, 0)).filter((x) => x.page);
}
