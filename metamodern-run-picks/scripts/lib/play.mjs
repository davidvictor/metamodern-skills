/** Prototypes someone can play inside a question, in `play` (references/prototypes.md). Picks checks the file, says what is known about it and hands it out as a
 * download. It never runs one: opened as a page here, its code could read and save answers. An app that plays it does so in a sealed frame of its own. */
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

export const PLAYS = /\.html$/i;
/** More than this is refused. A phone has to hold all of it. */
export const MOST = 3_000_000;
export const hashText = data => 'sha256-' + createHash('sha256').update(data).digest('hex');
/** The prototype inside the topic's folder, or null when the path leads out of it. */
export function playFile(home, play) {
  if (typeof play?.file !== 'string') return null;
  const file = path.resolve(home, play.file);
  return file.startsWith(home + path.sep) && PLAYS.test(file) ? file : null;
}
const hashes = new Map();
/** The file's bytes, or null when it is gone or too large. */
export async function readPlay(file) {
  try { return (await stat(file)).size <= MOST ? await readFile(file) : null; } catch { return null; }
}
/** Its size and fingerprint now, read again only when the file changes. */
export async function playNow(file) {
  try {
    const { dev, ino, size, mtimeMs, ctimeMs } = await stat(file), key = [dev, ino, size, mtimeMs, ctimeMs].join(':');
    if (hashes.get(file)?.key !== key) { const data = await readPlay(file); if (!data) return null; hashes.set(file, { key, size, hash: hashText(data) }); }
    const { hash } = hashes.get(file);
    return { hash, size };
  } catch { return null; }
}
