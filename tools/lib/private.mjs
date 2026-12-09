/* Locates the private inputs folder. It lives outside the repository and is never named in tracked files.
   Set ALBRUH_PRIVATE, or create an untracked .albruh.local.json at the repo root: { "private": "...", "portrait": "source/..." } */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function localConfig() {
  const f = path.join(repoRoot, '.albruh.local.json');
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
}

export function privateDir() {
  const dir = process.env.ALBRUH_PRIVATE ?? localConfig().private;
  if (!dir || !existsSync(dir)) {
    console.error('private folder not configured: set ALBRUH_PRIVATE or .albruh.local.json');
    process.exit(2);
  }
  return dir;
}
