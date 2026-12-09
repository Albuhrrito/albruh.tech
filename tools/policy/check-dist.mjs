/* Committed policy check over dist/. Runs as part of `npm run build`, locally and in CI.
   It contains only rules that are safe to publish. Output names the rule and the file, never the match. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dist = path.join(root, 'dist');
const FUNDING = 'R&D funded by AFRL, DARPA, ONR and the U.S. Army';
const LABELS = ['CUI program · public summary only', 'Sensitive · details generalized'];
const fails = [];
const fail = (rule, file) => fails.push(`${rule}  ${path.relative(dist, file) || file}`);

const fold = (s) =>
  s.normalize('NFKC').replace(/[­​-‍⁠﻿]/g, '').replace(/[‐-―−]/g, '-')
    .replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');

const walk = (d) => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(dist);
const TEXT = /\.(html|js|mjs|css|xml|txt|json|svg|webmanifest)$/i;

const EMPLOYER = /ai\s*-?\s*sensation/i;
const AGENCY = /\b(afrl|darpa|onr|sbir|sttr)\b|u\.?\s?s\.?\s*army|air force research|office of naval research/i;
const PHONE = /(?<![\w.])(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)/;
const LOCALPATH = /(?<![A-Za-z0-9])[A-Za-z]:[\\/][A-Za-z0-9 _.-]+[\\/]|\/(?:Users|home)\/[A-Za-z0-9._-]+\//;

let fundingCount = 0;
for (const f of files) {
  if (/\.map$/i.test(f)) fail('no-sourcemaps', f);
  if (!TEXT.test(f)) continue;
  let raw = readFileSync(f, 'utf8');
  if (/sourceMappingURL=/.test(raw)) fail('no-sourcemap-urls', f);
  if (LOCALPATH.test(raw)) fail('no-local-paths', f);
  let t = fold(raw);

  if (f.endsWith('.html')) {
    if (raw.includes('<!--')) fail('no-html-comments', f);
    // the employer may appear only inside the experience zone of the home page
    const isHome = path.relative(dist, f) === 'index.html';
    let outside = t;
    if (isHome) outside = t.replace(/<section[^>]*data-zone="experience"[\s\S]*?<\/section>/, '');
    if (EMPLOYER.test(outside)) fail('employer-outside-experience', f);
    // the funding sentence: exactly once, in the experience zone; agencies nowhere else
    const n = t.split(FUNDING).length - 1;
    fundingCount += n;
    if (n && !isHome) fail('funding-line-outside-home', f);
    if (AGENCY.test(t.split(FUNDING).join(' '))) fail('agency-name-outside-funding-line', f);
    // labels never in title, meta, alt, aria, JSON-LD or URLs
    const head = (t.match(/<head[\s\S]*?<\/head>/) || [''])[0];
    const attrs = [...t.matchAll(/\s(?:alt|title|aria-label|content|href|src)="([^"]*)"/g)].map((m) => m[1]).join(' | ');
    for (const L of LABELS) {
      if (head.includes(L) || attrs.includes(L)) fail('label-in-metadata', f);
      if (/<h[1-6][^>]*>[^<]*CUI/.test(t)) fail('label-in-heading', f);
    }
    if (/\bCUI\b/.test(head)) fail('cui-in-head', f);
    if (PHONE.test(t.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' '))) fail('phone-number', f);

    // work case studies: label present, noindex, no media except generated specimens, no external links in <main>
    if (/^work[\\/]\d\d[\\/]index\.html$/.test(path.relative(dist, f))) {
      if (!LABELS.some((L) => t.includes(L))) fail('work-missing-label', f);
      if (!/<meta name="robots" content="noindex, noarchive"/.test(t)) fail('work-missing-noindex', f);
      const main = (t.match(/<main[\s\S]*?<\/main>/) || [''])[0];
      for (const m of main.matchAll(/<img[^>]*src="([^"]+)"/g)) if (!m[1].startsWith('/gl/specimens/')) fail('work-non-specimen-image', f);
      if (/<(video|picture|iframe|object|embed)\b/.test(main)) fail('work-media-element', f);
      if (/href="https?:/.test(main)) fail('work-external-link', f);
    }
  } else if (!/\.(xml|txt)$/i.test(f)) {
    if (EMPLOYER.test(t)) fail('employer-in-asset', f);
    if (AGENCY.test(t)) fail('agency-in-asset', f);
  }
}
if (fundingCount !== 1) fails.push(`funding-line-count=${fundingCount} (expected 1)`);

/* image containers: allowlist of chunks / segments (no EXIF, XMP, text, ICC or C2PA) */
const PNG_OK = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'pHYs', 'cHRM', 'bKGD']);
const WEBP_OK = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF']);
for (const f of files) {
  const ext = path.extname(f).toLowerCase();
  if (!['.png', '.webp', '.jpg', '.jpeg', '.avif', '.gif'].includes(ext)) continue;
  const b = readFileSync(f);
  if (ext === '.png') {
    let o = 8;
    while (o < b.length) {
      const len = b.readUInt32BE(o), type = b.toString('latin1', o + 4, o + 8);
      if (!PNG_OK.has(type)) { fail(`png-chunk-${type}`, f); break; }
      o += 12 + len;
    }
  } else if (ext === '.webp') {
    let o = 12;
    while (o + 8 <= b.length) {
      const type = b.toString('latin1', o, o + 4), len = b.readUInt32LE(o + 4);
      if (!WEBP_OK.has(type)) { fail(`webp-chunk-${type.trim()}`, f); break; }
      o += 8 + len + (len & 1);
    }
  } else if (ext === '.jpg' || ext === '.jpeg') {
    let o = 2;
    while (o + 4 <= b.length && b[o] === 0xff) {
      const m = b[o + 1];
      if (m === 0xda) break;
      const len = b.readUInt16BE(o + 2);
      if ((m >= 0xe1 && m <= 0xef) || m === 0xfe) { fail(`jpeg-segment-${m.toString(16)}`, f); break; }
      o += 2 + len;
    }
  } else fail('unexpected-image-format', f);
}

/* the resume: no hidden document metadata */
const pdf = path.join(dist, 'AlbertYoussefResume.pdf');
try {
  const b = readFileSync(pdf, 'latin1');
  for (const k of ['/Author', '/Keywords', '/Creator', '/Producer (Canva', 'ns.adobe.com/xap']) if (b.includes(k)) fail(`pdf-metadata ${k}`, pdf);
} catch {
  fail('resume-missing', pdf);
}

if (fails.length) {
  console.error(`policy check failed (${fails.length}):\n  ` + fails.join('\n  '));
  process.exit(1);
}
console.log(`policy check passed: ${files.length} files, funding line once, labels and metadata clean`);
