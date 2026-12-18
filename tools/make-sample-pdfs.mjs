// Generates the sample book PDFs (real, text-based, with outlines) using headless Chromium.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { BOOKS } from '../seed/books.mjs';

const OUT = path.resolve(import.meta.dirname, '../seed/pdfs'); fs.mkdirSync(OUT, { recursive: true });
let seed = 1; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const V = {
  nouns: ['lantern', 'garden', 'letter', 'river', 'carriage', 'library', 'window', 'stranger', 'harbour', 'engine', 'mountain', 'candle', 'village', 'journey', 'promise', 'lecture', 'manuscript', 'orchard', 'bridge', 'storm', 'compass', 'clock', 'meadow', 'chapel'],
  adj: ['quiet', 'ancient', 'restless', 'gentle', 'curious', 'weathered', 'luminous', 'solemn', 'hurried', 'unlikely', 'patient', 'distant', 'ordinary', 'remarkable'],
  verbs: ['considered', 'remembered', 'followed', 'described', 'questioned', 'discovered', 'abandoned', 'protected', 'measured', 'welcomed', 'resisted', 'imagined'],
  people: ['the narrator', 'her cousin', 'the old doctor', 'a young clerk', 'the captain', 'my companion', 'the schoolmaster', 'the housekeeper', 'a traveller', 'the magistrate'],
  tail: ['before the evening grew cold', 'with more care than anyone expected', 'as the lamps were being lit', 'long after the others had gone', 'though nobody said so aloud', 'in the way that people do when much depends on it', 'without once looking back'],
};
const sentence = () => {
  const f = Math.floor(rnd() * 4);
  const s = f === 0 ? `${pick(V.people)} ${pick(V.verbs)} the ${pick(V.adj)} ${pick(V.nouns)} ${pick(V.tail)}`
    : f === 1 ? `It was a ${pick(V.adj)} ${pick(V.nouns)}, and ${pick(V.people)} ${pick(V.verbs)} it ${pick(V.tail)}`
    : f === 2 ? `Between the ${pick(V.nouns)} and the ${pick(V.nouns)} there lay a ${pick(V.adj)} silence, which ${pick(V.people)} ${pick(V.verbs)}`
    : `Nothing about the ${pick(V.nouns)} seemed ${pick(V.adj)} until ${pick(V.people)} ${pick(V.verbs)} the ${pick(V.nouns)}`;
  return s[0].toUpperCase() + s.slice(1) + '.';
};
const para = () => Array.from({ length: 4 + Math.floor(rnd() * 4) }, sentence).join(' ');
const BN = ['আমাদের দেশের নাম বাংলাদেশ।', 'নদীর তীরে একটি ছোট্ট গ্রাম ছিল।', 'সকালে সূর্য উঠলে পাখিরা গান গায়।', 'বই পড়া মানুষের জ্ঞান বাড়ায়।', 'প্রতিদিন কিছুক্ষণ পড়াশোনা করা উচিত।', 'শিশুরা মাঠে খেলা করছে।', 'আমরা সবাই মিলে বিদ্যালয়ে যাই।', 'গ্রন্থাগার হলো জ্ঞানের ভাণ্ডার।', 'মা আমাদের গল্প শোনান।', 'বর্ষাকালে আকাশ মেঘে ঢেকে যায়।'];
const bnPara = () => Array.from({ length: 5 + Math.floor(rnd() * 4) }, () => pick(BN)).join(' ');

const eq = (i) => [`<math display="block"><mrow><msup><mi>a</mi><mn>2</mn></msup><mo>+</mo><msup><mi>b</mi><mn>2</mn></msup><mo>=</mo><msup><mi>c</mi><mn>2</mn></msup></mrow></math>`,
  `<math display="block"><mrow><mi>E</mi><mo>=</mo><mi>m</mi><msup><mi>c</mi><mn>2</mn></msup></mrow></math>`,
  `<math display="block"><mrow><mi>x</mi><mo>=</mo><mfrac><mrow><mo>−</mo><mi>b</mi><mo>±</mo><msqrt><mrow><msup><mi>b</mi><mn>2</mn></msup><mo>−</mo><mn>4</mn><mi>a</mi><mi>c</mi></mrow></msqrt></mrow><mrow><mn>2</mn><mi>a</mi></mrow></mfrac></mrow></math>`,
  `<math display="block"><mrow><msubsup><mo>∫</mo><mn>0</mn><mn>1</mn></msubsup><msup><mi>x</mi><mn>2</mn></msup><mi>d</mi><mi>x</mi><mo>=</mo><mfrac><mn>1</mn><mn>3</mn></mfrac></mrow></math>`][i % 4];
const table = () => `<table><thead><tr><th>Quantity</th><th>Symbol</th><th>Value</th></tr></thead><tbody>${['Length', 'Mass', 'Time', 'Speed', 'Angle'].map((q, i) => `<tr><td>${q}</td><td>${'lmtvθ'[i]}</td><td>${(rnd() * 90 + 1).toFixed(2)}</td></tr>`).join('')}</tbody></table>`;
const figure = (h) => `<figure><svg viewBox="0 0 300 120" width="100%"><rect width="300" height="120" fill="hsl(${h} 25% 94%)"/><circle cx="70" cy="60" r="38" fill="none" stroke="hsl(${h} 50% 35%)" stroke-width="3"/><path d="M140 95 L190 25 L240 95 Z" fill="hsl(${h} 45% 60%)" stroke="hsl(${h} 50% 30%)" stroke-width="3"/><line x1="20" y1="100" x2="285" y2="100" stroke="#333" stroke-width="1.5"/></svg><figcaption>Figure — a simple diagram preserved exactly as drawn.</figcaption></figure>`;

const motif = (i, h) => [
  `<circle cx="150" cy="150" r="90" fill="none" stroke="hsl(${h} 60% 80% / .55)" stroke-width="2"/><circle cx="150" cy="150" r="60" fill="none" stroke="hsl(${h} 60% 80% / .45)" stroke-width="2"/><circle cx="150" cy="150" r="28" fill="hsl(${h} 70% 82% / .5)"/>`,
  `${Array.from({ length: 9 }, (_, k) => `<line x1="${30 + k * 30}" y1="40" x2="${30 + k * 30}" y2="260" stroke="hsl(${h} 60% 82% / .45)" stroke-width="2"/>`).join('')}<circle cx="150" cy="150" r="46" fill="hsl(${h} 60% 30%)" stroke="hsl(${h} 70% 82%)" stroke-width="3"/>`,
  `<path d="M40 240 Q150 20 260 240 Z" fill="none" stroke="hsl(${h} 60% 82% / .6)" stroke-width="3"/><path d="M80 240 Q150 90 220 240 Z" fill="hsl(${h} 60% 78% / .35)"/>`,
  `<rect x="60" y="60" width="180" height="180" fill="none" stroke="hsl(${h} 60% 82% / .55)" stroke-width="3" transform="rotate(12 150 150)"/><rect x="85" y="85" width="130" height="130" fill="hsl(${h} 60% 80% / .25)" stroke="hsl(${h} 60% 82% / .55)" stroke-width="2" transform="rotate(-8 150 150)"/>`,
][i % 4];

function html(b, idx) {
  const [w, h] = b.size; const bn = b.lang === 'Bengali'; const hue = ((b.hue % 360) + 360) % 360;
  const chapters = [];
  for (let c = 1; c <= b.ch; c++) {
    const ps = [];
    const n = 5 + Math.floor(rnd() * 6);
    for (let p = 0; p < n; p++) {
      ps.push(`<p>${bn ? bnPara() : para()}</p>`);
      if (p === 1 && b.math) ps.push(`<p class="c">${eq(c + p)}</p>`);
      if (p === 2 && (b.math || c % 3 === 0)) ps.push(table());
      if (p === 3 && c % 2 === 0) ps.push(figure(hue));
    }
    chapters.push(`<section class="ch"><h1>${bn ? `অধ্যায় ${c}` : `Chapter ${c}`}</h1><h2>${bn ? 'পাঠ ও অনুশীলন' : pick(V.adj)[0].toUpperCase() + pick(V.adj).slice(1) + ' ' + pick(V.nouns)}</h2>${ps.join('')}</section>`);
  }
  return `<!doctype html><html lang="${bn ? 'bn' : 'en'}"><meta charset="utf-8"><style>
  @page { size: ${w}in ${h}in; margin: .7in .65in .8in; @bottom-center { content: counter(page); font: 9pt Georgia, serif; color: #777; } }
  @page :first { margin: 0; @bottom-center { content: none } }
  @page cover-back { margin: 0 }
  *{box-sizing:border-box} body{font:${w > 7 ? 10.5 : 11}pt/1.55 ${bn ? "'FreeSerif','Noto Serif Bengali'," : ''} Georgia,'Times New Roman',serif;color:#222;margin:0;hyphens:auto}
  .cover{width:${w}in;height:${h}in;page-break-after:always;position:relative;overflow:hidden;color:#fff;
    background:linear-gradient(160deg,hsl(${hue} 45% 28%),hsl(${hue} 55% 14%));display:flex;flex-direction:column;justify-content:space-between;padding:${h * 0.09}in ${w * 0.1}in}
  .cover svg.m{position:absolute;left:50%;top:50%;width:${Math.min(w, h) * 1.1}in;transform:translate(-50%,-38%);opacity:.9}
  .cover .a{font:600 ${w * 1.6}pt/1.1 ${bn ? "'FreeSans'," : ''} 'Helvetica Neue',Arial,sans-serif;letter-spacing:.16em;text-transform:uppercase;opacity:.8;position:relative}
  .cover h1{font:700 ${w * 6}pt/1.08 ${bn ? "'FreeSerif'," : ''} Georgia,serif;margin:0;position:relative;text-shadow:0 2px 14px rgba(0,0,0,.35);border:none;text-transform:none;letter-spacing:0}
  .cover .sub{font-style:italic;opacity:.85;font-size:${w * 2}pt;margin-top:.1in;position:relative}
  .cover .au{font:600 ${w * 2.4}pt ${bn ? "'FreeSans'," : ''} Georgia,serif;letter-spacing:.1em;position:relative;text-transform:uppercase}
  .cover .rule{width:.8in;height:3px;background:hsl(${hue} 70% 75%);margin:.14in 0;position:relative}
  .title{page-break-after:always;text-align:center;padding-top:${h * 0.22}in}.title h1{font-size:22pt;margin:0 0 .1in;border:0}.title p{color:#666;font-size:9.5pt;max-width:3.6in;margin:.15in auto}
  .toc{page-break-after:always}.toc h1{font-size:16pt;border:0} .toc li{margin:.08in 0;list-style:none;border-bottom:1px dotted #bbb}
  section.ch{page-break-before:always} section.ch:first-of-type{page-break-before:auto}
  h1{font-size:19pt;margin:.3in 0 .02in;border-bottom:2px solid hsl(${hue} 40% 45%);padding-bottom:.06in;font-weight:700} h2{font-size:11pt;font-style:italic;font-weight:400;color:#666;margin:0 0 .2in}
  p{margin:0 0 .12in;text-align:justify;text-indent:.22in} p.c{text-indent:0;text-align:center} h1+h2+p::first-letter{font-size:30pt;float:left;line-height:.9;padding:2pt 5pt 0 0;color:hsl(${hue} 45% 32%)}
  table{border-collapse:collapse;margin:.15in auto;font-size:9pt;width:80%} th,td{border:1px solid #bbb;padding:3pt 7pt;text-align:left} th{background:hsl(${hue} 25% 92%)}
  figure{margin:.15in 0;text-align:center} figcaption{font-size:8.5pt;color:#666;font-style:italic}
  math{font-size:13pt}
  </style><body>
  <div class="cover"><div><div class="a">${bn ? 'নমুনা সংস্করণ' : 'Athenaeum Library'}</div></div>
    <svg class="m" viewBox="0 0 300 300">${motif(idx, hue)}</svg>
    <div style="position:relative"><div class="rule"></div><h1>${b.title}</h1>${b.subtitle ? `<div class="sub">${b.subtitle}</div>` : ''}<div class="rule"></div><div class="au">${b.author}</div></div></div>
  <div class="title"><h1>${b.title}</h1><p>${b.author}${b.year ? ' · ' + (b.year < 0 ? Math.abs(b.year) + ' BCE' : b.year) : ''}</p><p><em>${bn ? 'এটি বিকাশের জন্য তৈরি একটি নমুনা সংস্করণ। বইয়ের লেখা কৃত্রিমভাবে তৈরি।' : 'Sample edition generated for development and demonstration. The text of this PDF is placeholder prose; the title and author are shown only to illustrate library metadata.'}</em></p></div>
  <div class="toc"><h1>${bn ? 'সূচিপত্র' : 'Contents'}</h1><ul style="padding:0">${chapters.map((_, i) => `<li>${bn ? 'অধ্যায়' : 'Chapter'} ${i + 1}</li>`).join('')}</ul></div>
  ${chapters.join('')}</body></html>`;
}

const browser = await chromium.launch();
const ctx = await browser.newContext();
let i = 0;
for (const b of BOOKS) {
  const file = path.join(OUT, b.slug + '.pdf');
  if (fs.existsSync(file) && !process.argv.includes('--force')) { i++; continue; }
  seed = 7 + i * 101;
  const page = await ctx.newPage();
  await page.setContent(html(b, i), { waitUntil: 'load' });
  await page.pdf({ path: file, preferCSSPageSize: true, printBackground: true, outline: true, tagged: true });
  await page.close(); i++;
  process.stdout.write(`${b.slug} ${(fs.statSync(file).size / 1024).toFixed(0)}KB\n`);
}
await browser.close();
