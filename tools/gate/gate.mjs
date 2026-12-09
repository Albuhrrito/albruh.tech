/* Local-only sensitivity gate. Never runs in CI. Fails closed.
     node tools/gate/gate.mjs pre-commit   staged blobs + identity
     node tools/gate/gate.mjs pre-push     every outgoing commit, its blobs, identities, messages; then build + dist scan
     node tools/gate/gate.mjs self-test    proves each detector still fires
   The forbidden-term list lives OUTSIDE the repo (see tools/lib/private.mjs) and is never printed.
   Output: rule id + path only. */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { privateDir } from '../lib/private.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PRIVATE = privateDir();
const TERMS_FILE = process.env.ALBRUH_TERMS ?? path.join(PRIVATE, 'terms.txt');
const PRIVATE_NAME = path.basename(PRIVATE).toLowerCase();
const CANARY = ['albruh', 'gate', 'canary', '7f3a'].join('-'); // built at runtime so this file does not trip itself
const ALLOWED_EMAILS = new Set(['albuhrrito@users.noreply.github.com']);
const ALLOWED_TRAILERS = new Set(['albuhrrito@users.noreply.github.com', 'noreply@anthropic.com']);
const ALLOWED_TOP = /^(\.gitignore|\.gitattributes|\.github\/|\.githooks\/|src\/|public\/|tools\/|scripts\/|tests\/|package\.json|package-lock\.json|astro\.config\.mjs|tsconfig\.json|README\.md|THIRD_PARTY_NOTICES\.md)/;
const FORBIDDEN_PATH = /(^|\/)(\.env|\.claude|CLAUDE\.md|AGENTS\.md)|\.(psd|psb|onnx|blend\d*|bak|orig|har|zip|pem|key)$|DSCF\d+/i;
const TERM_EXEMPT = new Set(['public/AlbertYoussefResume.pdf']); // published as-is by the owner's decision
const MAX_BYTES = 3 * 1024 * 1024;

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).trimEnd();
const gitBuf = (...a) => execFileSync('git', a, { cwd: root, maxBuffer: 1 << 28 });
const problems = [];
const bad = (rule, where) => problems.push(`${rule}  ${where}`);

function loadTerms() {
  if (!existsSync(TERMS_FILE)) { console.error('gate: term list missing (fail closed)'); process.exit(2); }
  const t = readFileSync(TERMS_FILE, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (!t.length) { console.error('gate: term list empty (fail closed)'); process.exit(2); }
  return [...t, CANARY].map((x) => fold(x));
}
function fold(s) {
  return s.normalize('NFKC').toLowerCase()
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '').replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/&amp;/g, '&').replace(/\\u002d/g, '-').replace(/\s+/g, ' ');
}
const sep = (s) => s.replace(/[\s_-]+/g, ' ');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let termRes = null;
function termHit(text, terms) {
  // whole-word match on folded text; separators (space, dash, underscore) are interchangeable
  termRes ??= terms.map((x) => new RegExp(`(?<![a-z0-9])${esc(sep(x)).replace(/ /g, '[\\s_-]+')}(?![a-z0-9])`, 'i'));
  const t = fold(text);
  return termRes.findIndex((re) => re.test(t));
}
const isText = (buf) => !buf.subarray(0, 8000).includes(0);

function imageProblem(name, b) {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.png') {
    if (b.toString('latin1', 1, 4) !== 'PNG') return 'png-bad-header';
    const ok = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'sRGB', 'gAMA', 'pHYs', 'cHRM', 'bKGD']);
    for (let o = 8; o < b.length;) { const len = b.readUInt32BE(o), ty = b.toString('latin1', o + 4, o + 8); if (!ok.has(ty)) return `png-chunk-${ty}`; o += 12 + len; }
  } else if (ext === '.webp') {
    const ok = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF']);
    for (let o = 12; o + 8 <= b.length;) { const ty = b.toString('latin1', o, o + 4), len = b.readUInt32LE(o + 4); if (!ok.has(ty)) return `webp-chunk-${ty.trim()}`; o += 8 + len + (len & 1); }
  } else if (ext === '.jpg' || ext === '.jpeg') {
    for (let o = 2; o + 4 <= b.length && b[o] === 0xff;) { const m = b[o + 1]; if (m === 0xda) break; if ((m >= 0xe1 && m <= 0xef) || m === 0xfe) return `jpeg-segment-${m.toString(16)}`; o += 2 + b.readUInt16BE(o + 2); }
  } else if (ext === '.pdf') {
    const s = b.toString('latin1');
    for (const k of ['/Author', '/Keywords', '/Creator', 'ns.adobe.com/xap']) if (s.includes(k)) return 'pdf-metadata';
  } else if (['.gif', '.avif', '.tif', '.tiff', '.heic', '.bmp'].includes(ext)) return 'image-format-not-allowed';
  return null;
}

function checkBlob(p, buf, terms) {
  if (!ALLOWED_TOP.test(p)) bad('path-not-allowlisted', p);
  if (FORBIDDEN_PATH.test(p) || p.toLowerCase().includes(PRIVATE_NAME)) bad('forbidden-path', p);
  if (termHit(p, terms) >= 0) bad('term-in-path', p);
  if (buf.length > MAX_BYTES && !p.startsWith('public/gl/')) bad('file-too-large', p);
  const ip = imageProblem(p, buf);
  if (ip) bad(ip, p);
  if (isText(buf) && !TERM_EXEMPT.has(p)) {
    const i = termHit(buf.toString('utf8'), terms);
    if (i >= 0) bad(`term#${i + 1}`, p);
  }
}

function identity(email, where) {
  if (!ALLOWED_EMAILS.has(email.toLowerCase())) bad('identity-not-allowed', where);
}

function preCommit() {
  const terms = loadTerms();
  identity(git('config', 'user.email'), 'git user.email');
  const staged = git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z').split('\0').filter(Boolean);
  for (const p of staged) checkBlob(p, gitBuf('show', `:${p}`), terms);
}

function prePush() {
  const terms = loadTerms();
  const input = readFileSync(0, 'utf8').trim();
  const lines = input ? input.split('\n') : [];
  const zero = /^0+$/;
  for (const line of lines) {
    const [localRef, localSha, remoteRef, remoteSha] = line.split(' ');
    if (zero.test(localSha)) continue; // deletion
    if (termHit(localRef + ' ' + remoteRef, terms) >= 0) bad('term-in-ref-name', remoteRef);
    const range = zero.test(remoteSha) ? [localSha, '--not', '--remotes=origin'] : [`${remoteSha}..${localSha}`];
    const commits = git('rev-list', ...range).split('\n').filter(Boolean);
    for (const c of commits) {
      const [ae, ce] = git('show', '-s', '--format=%ae%n%ce', c).split('\n');
      identity(ae, `author ${c.slice(0, 7)}`);
      identity(ce, `committer ${c.slice(0, 7)}`);
      const msg = git('show', '-s', '--format=%B', c);
      for (const m of msg.matchAll(/^co-authored-by:.*<([^>]+)>/gim)) if (!ALLOWED_TRAILERS.has(m[1].toLowerCase())) bad('co-author-not-allowed', c.slice(0, 7));
      if (termHit(msg, terms) >= 0) bad('term-in-commit-message', c.slice(0, 7));
    }
    // every blob reachable in the outgoing range, including files added then deleted
    const objs = git('rev-list', '--objects', ...range).split('\n').filter(Boolean);
    for (const o of objs) {
      const [sha, ...rest] = o.split(' ');
      const p = rest.join(' ');
      if (!p || git('cat-file', '-t', sha) !== 'blob') continue;
      checkBlob(p, gitBuf('cat-file', 'blob', sha), terms);
    }
    // build exactly what is being pushed and scan the output
    if (git('rev-parse', 'HEAD') !== localSha || git('status', '--porcelain')) { bad('push-requires-clean-HEAD-of-pushed-ref', localRef); continue; }
    const b = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: true });
    if (b.status !== 0) { bad('build-or-policy-failed', localRef); continue; }
    scanDir(path.join(root, 'dist'), terms);
  }
}

function scanDir(dir, terms) {
  const walk = (d) => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  for (const f of walk(dir)) {
    const rel = path.relative(root, f).replace(/\\/g, '/');
    const buf = readFileSync(f);
    const ip = imageProblem(f, buf);
    if (ip && !rel.endsWith('AlbertYoussefResume.pdf')) bad(ip, rel);
    if (isText(buf) && !rel.endsWith('.pdf')) { const i = termHit(buf.toString('utf8'), terms); if (i >= 0) bad(`term#${i + 1}`, rel); }
  }
}

function selfTest() {
  const terms = loadTerms();
  const checks = [
    ['canary plain', termHit(`x ${CANARY} y`, terms) >= 0],
    ['canary NFKC/dash fold', termHit(CANARY.toUpperCase().replace(/-/g, '\u2011'), terms) >= 0],
    ['canary separators', termHit(CANARY.replace(/-/g, '_'), terms) >= 0],
    ['canary zero-width', termHit(CANARY.replace('7f3a', '\u200B7f3a'), terms) >= 0],
    ['no partial-word hit', termHit(CANARY + 'xyz', terms) < 0],
    ['ordinary title passes', termHit('ISR Simulation Platform', terms) < 0],
    ['png text chunk', (() => { const b = Buffer.alloc(8 + 25 + 12); b.write('\x89PNG\r\n\x1a\n', 0, 'latin1'); b.writeUInt32BE(13, 8); b.write('IHDR', 12); b.writeUInt32BE(0, 33); b.write('tEXt', 37); return imageProblem('a.png', b) === 'png-chunk-tEXt'; })()],
    ['jpeg exif', imageProblem('a.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x04, 0, 0, 0xff, 0xda])) === 'jpeg-segment-e1'],
    ['forbidden path', FORBIDDEN_PATH.test('src/.env.local') && FORBIDDEN_PATH.test('DSCF0000.jpg')],
    ['allowlist', !ALLOWED_TOP.test('projects.md') && ALLOWED_TOP.test('src/x.ts')],
  ];
  for (const [name, ok] of checks) if (!ok) bad('self-test-failed', name);
  if (!problems.length) console.log(`gate self-test passed (${checks.length} detectors, ${terms.length - 1} private terms loaded)`);
}

const mode = process.argv[2];
if (mode !== 'self-test') selfTest();
if (problems.length) { console.error('gate: self-test failed\n  ' + problems.join('\n  ')); process.exit(1); }
if (mode === 'pre-commit') preCommit();
else if (mode === 'pre-push') prePush();
else if (mode === 'self-test') selfTest();
else { console.error('usage: gate.mjs pre-commit|pre-push|self-test'); process.exit(2); }

if (problems.length) {
  console.error(`gate: blocked (${problems.length})\n  ` + [...new Set(problems)].join('\n  '));
  process.exit(1);
}
if (mode !== 'self-test') console.log(`gate: ${mode} ok`);
