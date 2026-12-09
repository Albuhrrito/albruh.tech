/* Render static posters for every specimen from the live engine, at native cell resolution.
   Usage: (astro preview running) node tools/posters/capture.mjs [baseUrl]
   Writes public/gl/specimens/<ID>.png (transparent, metadata-free PNG). */
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const base = process.argv[2] ?? 'http://localhost:4329';
const outDir = path.join(root, 'public/gl/specimens');
mkdirSync(outDir, { recursive: true });

const targets = [
  ...Array.from({ length: 11 }, (_, i) => ({ id: `W${String(i + 1).padStart(2, '0')}`, url: `/work/${String(i + 1).padStart(2, '0')}/` })),
  { id: 'L1', url: '/projects/level-1/' },
];

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') errors.push(m.text()); });
for (const t of targets) {
  await page.goto(base + t.url + '?still', { waitUntil: 'networkidle' });
  await page.waitForSelector(`[data-gl="specimen"][data-specimen="${t.id}"][data-live]`, { timeout: 20000 });
  await page.waitForTimeout(2500);
  const dataUrl = await page.evaluate((id) => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const canvas = document.getElementById('gl-stage');
      const slot = document.querySelector(`[data-gl="specimen"][data-specimen="${id}"]`);
      const cell = parseFloat(canvas.style.width) / canvas.width;
      const r = slot.getBoundingClientRect();
      const x = Math.round(r.left / cell), y = Math.round(r.top / cell);
      const w = Math.round(r.width / cell), h = Math.round(r.height / cell);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h);
      resolve(c.toDataURL('image/png'));
    }));
  }), t.id);
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  writeFileSync(path.join(outDir, `${t.id}.png`), buf);
  console.log(t.id, buf.length, 'bytes');
}
if (errors.length) console.log('console warnings:\n' + errors.slice(0, 20).join('\n'));
await browser.close();
