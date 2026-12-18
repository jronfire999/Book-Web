import { chromium } from 'playwright'; import fs from 'node:fs'; import path from 'node:path';
const dir = path.resolve(import.meta.dirname, '../web/public/icons'); const svg = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');
const b = await chromium.launch(); const p = await b.newPage();
for (const [name, size, pad] of [['icon-192.png', 192, 0], ['icon-512.png', 512, 0], ['icon-maskable-512.png', 512, 0.14]]) {
  await p.setViewportSize({ width: size, height: size });
  await p.setContent(`<body style="margin:0;background:#2b1d14"><div style="width:${size}px;height:${size}px;display:grid;place-items:center"><img style="width:${size * (1 - pad * 2)}px" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></div>`);
  await p.screenshot({ path: path.join(dir, name), omitBackground: false });
}
await b.close();
