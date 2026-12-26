/* The only door from the private folder into the repo.
   Re-encodes every image from decoded pixels (no EXIF/XMP/ICC), caps the size, writes a 1-bit
   three-ink "twin" for the develop effect, and copies the photo EXIF whitelist.
   Usage: node tools/ingest/ingest.mjs [project ...]   (no names: everything; private folder: see tools/lib/private.mjs) */
import sharp from 'sharp';
import { readdirSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privateDir } from '../lib/private.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PRIVATE = privateDir();
const CAP = path.join(PRIVATE, 'captures');
const INK = [15, 31, 22], LIME = [197, 221, 106], CREAM = [233, 227, 207];

const blue = await sharp(path.join(root, 'public/gl/bluenoise.png')).greyscale().raw().toBuffer({ resolveWithObject: true });
const bn = (x, y) => (blue.data[(y % blue.info.height) * blue.info.width + (x % blue.info.width)] + 0.5) / 256;

async function twin(src, dst, width = 360) {
  const { data, info } = await sharp(src).resize({ width }).greyscale().normalise().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(info.width * info.height * 3);
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const t = data[y * info.width + x] / 255;
    const q = Math.min(2, Math.floor(t * 2 + bn(x, y)));
    const c = q === 0 ? INK : q === 1 ? LIME : CREAM;
    out.set(c, (y * info.width + x) * 3);
  }
  await sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } }).png({ palette: true, colours: 3, compressionLevel: 9 }).toFile(dst);
}

async function master(src, dst, maxW = 2400) {
  await sharp(src).rotate().resize({ width: maxW, withoutEnlargement: true }).toColourspace('srgb').webp({ quality: 82, effort: 5 }).toFile(dst);
}

const PROJECTS = { 'never-touch-grass': 'never-touch-grass', 'clipping-suite': 'clipping-suite', bertstechguy: 'bertstechguy', bertsbank: 'bertsbank', poketrader: 'poketrader' };
const only = process.argv.slice(2);
for (const [capId, slug] of Object.entries(PROJECTS)) {
  if (only.length && !only.includes(slug)) continue;
  const dir = path.join(CAP, capId);
  if (!existsSync(dir)) continue;
  const dest = path.join(root, 'src/content/projects', slug);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const f of readdirSync(dir).filter((f) => /^\d\d-.*\.(png|jpe?g|webp)$/i.test(f)).sort()) {
    const base = `${slug}-${f.replace(/\.(png|jpe?g|webp)$/i, '')}`;
    await master(path.join(dir, f), path.join(dest, `${base}.webp`));
    await twin(path.join(dir, f), path.join(dest, `${base}-twin.png`));
    console.log(slug, base);
  }
}

const pdir = path.join(CAP, 'photography');
if (!only.length && existsSync(path.join(pdir, 'photos.json'))) {
  const dest = path.join(root, 'src/assets/photos');
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  const raw = JSON.parse(readFileSync(path.join(pdir, 'photos.json'), 'utf8'));
  const keep = ['category', 'camera', 'lens', 'focal', 'aperture', 'shutter', 'iso', 'alt'];
  const out = [];
  for (const p of raw) {
    const base = `photo-${p.file.replace(/\.(png|jpe?g|webp)$/i, '')}`;
    await master(path.join(pdir, p.file), path.join(dest, `${base}.webp`), 1800);
    await twin(path.join(pdir, p.file), path.join(dest, `${base}-twin.png`), 300);
    const e = { file: `${base}.webp` };
    for (const k of keep) if (p[k] != null && p[k] !== '') e[k] = String(p[k]).trim();
    out.push(e);
  }
  writeFileSync(path.join(root, 'src/data/photos.json'), JSON.stringify(out, null, 2) + '\n');
  console.log('photos', out.length);
}
