/** Smaller versions of pictures, for lists and phones. Each is made once, on the first ask, and kept with Picks' private files, never in the project.
 * macOS makes them. Where it can't, or for a drawing, an animation or a picture that isn't wider, the original goes out unchanged.
 * The folder has a limit, and can be deleted at any time: whatever is asked for again is made again.
 *   small/<picture>/from      the picture's path        small/<picture>/<stamp>-<width>.avif */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { within } from './looks.mjs';

export const WIDTHS = [320, 1280];
const run = promisify(execFile), sips = () => process.env.PICKS_SIPS || '/usr/bin/sips', HOUR = 3_600_000;
const most = () => Number(process.env.PICKS_SMALL_MAX) || 200 * 1024 * 1024;
/** Whoever asked gets the original after this long. The small one is finished for the next time. */
const PATIENCE = () => Number(process.env.PICKS_SMALL_WAIT) || 2500;
/** Three at once, so a long list never fills the computer. */
let busy = 0; const line = [];
async function inLine(work) {
  if (busy >= 3) await new Promise(go => line.push(go)); else busy++;
  try { return await work(); } finally { const next = line.shift(); if (next) next(); else busy--; }
}
export function smaller(project) {
  const folder = path.join(project.state, 'small'), making = new Map();
  let tidied = 0, tidying = null;
  /** Drops what belongs to pictures that are gone, then what nobody asked for the longest, until there is room again. */
  async function tidy() {
    const all = [];
    for (const name of await readdir(folder)) {
      const own = path.join(folder, name), from = await readFile(path.join(own, 'from'), 'utf8').catch(() => null);
      // A link on a drive that isn't here is still a picture of this project. Only one whose own place is empty is gone.
      if (!from || await lstat(from).then(() => false, error => error.code === 'ENOENT')) { await rm(own, { recursive: true, force: true }); continue; }
      for (const file of await readdir(own)) if (file.endsWith('.avif')) { const { size, mtimeMs } = await stat(path.join(own, file)); all.push({ file: path.join(own, file), size, used: mtimeMs }); }
    }
    let total = all.reduce((n, f) => n + f.size, 0);
    if (total > most()) for (const old of all.sort((a, b) => a.used - b.used)) { if (total <= most() * 0.8) break; await rm(old.file, { force: true }); total -= old.size; }
    return total;
  }
  let since = 0;
  /** At the first one made, then once an hour, and sooner when much was added. */
  function keepTidy(bytes) {
    since += bytes;
    if (tidying || (Date.now() - tidied < HOUR && since < most() * 0.1)) return;
    tidied = Date.now(); since = 0;
    tidying = tidy().catch(error => console.warn('Could not tidy the small pictures:', error.message)).finally(() => { tidying = null; });
  }
  async function make(file, own, out, size, width) {
    const part = path.join(own, `.${process.pid}-${path.basename(out)}`);
    try {
      await mkdir(own, { recursive: true, mode: 0o700 });
      await writeFile(path.join(own, 'from'), file, { mode: 0o600 });
      await run(sips(), ['-s', 'format', 'avif', '-s', 'formatOptions', '60', '-z', String(Math.max(1, Math.round(size[1] * width / size[0]))), String(width), file, '--out', part], { timeout: 20_000 });
      const data = await readFile(part);
      if (!data.length) return null;
      await rename(part, out);
      // The ones made from what this picture was before are no use any more.
      const stamp = path.basename(out).replace(/-\d+\.avif$/, '-');
      for (const old of await readdir(own)) if (old.endsWith('.avif') && !old.startsWith('.') && !old.startsWith(stamp)) await rm(path.join(own, old), { force: true });
      keepTidy(data.length);
      return data;
    } catch { await rm(part, { force: true }).catch(() => {}); return null; }
  }
  /** The file's bytes `width` wide, or null when the original should go. */
  const small = async (file, stamp, size, width) => {
    if (!WIDTHS.includes(width) || !(size?.[0] > width) || !/\.(webp|png|jpe?g|avif)$/i.test(file)) return null;
    const own = path.join(folder, createHash('sha256').update(file).digest('hex').slice(0, 24)), out = path.join(own, `${stamp.replace(/\W/g, '_')}-${width}.avif`);
    const kept = await readFile(out).catch(() => null);
    if (kept) { const now = new Date(); void stat(out).then(s => Date.now() - s.mtimeMs > HOUR && utimes(out, now, now)).catch(() => {}); return kept; }
    if (!making.has(out)) making.set(out, inLine(() => make(file, own, out, size, width)).finally(() => making.delete(out)));
    return within(PATIENCE(), making.get(out), null);
  };
  /** Everything started has finished. */
  small.settled = async () => { while (making.size || tidying) await Promise.all([...making.values(), tidying]); };
  return small;
}
