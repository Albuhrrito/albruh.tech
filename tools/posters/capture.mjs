/* Render static posters for every specimen, and the hero's globe, from the live engine at native cell resolution.
   Usage: (astro preview running) node tools/posters/capture.mjs [baseUrl] [--globe for the globe only]
   Writes public/gl/specimens/<ID>.png and public/gl/poster-earth.png (transparent, metadata-free PNGs). */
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
const errors = [];
const open = async (url, width = 1600) => {
  const page = await browser.newPage({ viewport: { width, height: 1000 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') errors.push(m.text()); });
  await page.goto(base + url + '?still', { waitUntil: 'load' });
  return page;
};
const save = (file, dataUrl) => {
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  writeFileSync(file, buf);
  console.log(path.basename(file), buf.length, 'bytes');
};

async function specimen(t) {
  const page = await open(t.url);
  await page.waitForSelector(`[data-gl="specimen"][data-specimen="${t.id}"][data-live]`, { timeout: 20000 });
  const dataUrl = await page.evaluate((id) => new Promise((resolve) => {
    window.__albruhStage.drawBackdrop = () => {}; // the drawing alone, on transparent
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => {
      const canvas = document.getElementById('gl-stage');
      const slot = document.querySelector(`[data-gl="specimen"][data-specimen="${id}"]`);
      const cell = parseFloat(canvas.style.width) / canvas.width;
      const r = slot.getBoundingClientRect();
      const x = Math.round(r.left / cell), y = Math.round(r.top / cell);
      const w = Math.round(r.width / cell), h = Math.round(r.height / cell);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      window.__albruhStage.draw(performance.now());
      c.getContext('2d').drawImage(canvas, x, y, w, h, 0, 0, w, h);
      resolve(c.toDataURL('image/png'));
    })));
  }), t.id);
  save(path.join(outDir, `${t.id}.png`), dataUrl);
  await page.close();
}

async function globe() {
  const page = await open('/', 2100); // wide enough that the whole globe is on screen
  await page.waitForSelector('[data-gl="bust"][data-live]', { timeout: 20000 });
  await page.waitForFunction(() => window.__albruhStage.earthTex, null, { timeout: 20000 });
  await page.waitForTimeout(600);
  const dataUrl = await page.evaluate(() => {
    const st = window.__albruhStage, canvas = document.getElementById('gl-stage');
    st.slots = [];
    st.draw(performance.now());
    // wherever the "hero" pose puts it (src/gl/earth.ts); air included, Moon and stars not
    const q = st.pose(), H = canvas.height, R = q.r * H, half = Math.round(R * 1.14), cx = q.x * canvas.width, cy = q.y * H;
    const c = document.createElement('canvas');
    c.width = c.height = half * 2;
    const g = c.getContext('2d');
    g.beginPath(); g.arc(half, half, half, 0, 7); g.clip();
    g.drawImage(canvas, Math.round(half - cx), Math.round(half - cy));
    return c.toDataURL('image/png');
  });
  save(path.join(root, 'public/gl/poster-earth.png'), dataUrl);
  await page.close();
}

const jobs = [globe, ...(process.argv.includes('--globe') ? [] : targets.map((t) => () => specimen(t)))];
await Promise.all(Array.from({ length: 4 }, async () => { for (let j; (j = jobs.shift());) await j(); }));
if (errors.length) console.log('console warnings:\n' + errors.slice(0, 20).join('\n'));
await browser.close();
