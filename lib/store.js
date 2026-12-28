import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** Reads JSON, or returns the fallback when the file does not exist. A damaged file is set aside, not lost. */
export function readJson(path, fallback) {
  let text;
  try { text = readFileSync(path, 'utf8'); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
  try { return JSON.parse(text); }
  catch {
    const aside = `${path}.damaged-${Date.now()}`;
    renameSync(path, aside);
    console.warn(`Could not read ${path}. It was moved to ${aside}.`);
    return fallback;
  }
}

/** Writes through a temporary file, so a crash cannot leave half a file behind. */
export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.tmp`, JSON.stringify(value, null, 1));
  renameSync(`${path}.tmp`, path);
}
