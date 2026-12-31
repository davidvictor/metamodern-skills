/** Smaller versions of pictures, for lists and phones. Each is made once, on the first ask, and kept with Picks' private files, never in the project.
 * A still is the first moment of a picture that moves, made the same way, for whoever can't show the movement.
 * macOS makes them. Where it can't, or for a drawing, an animation or a picture that isn't wider, the original goes out unchanged.
 * The folder has a limit, and can be deleted at any time: whatever is asked for again is made again.
 *   small/<picture>/from      the picture's path        small/<picture>/<stamp>-<width>-<way>.avif */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { within } from './looks.mjs';

export const WIDTHS = [320, 1280];
/** Goes up when they are made another way, so none from before is used again. 2: an even height, in ordinary color. */
const WAY = 2;
/** macOS leaves a photo as it is stored, so what its own note says is done here, before it is made smaller. */
const TURN = { 2: ['-f', 'horizontal'], 3: ['-r', '180'], 4: ['-f', 'vertical'], 5: ['-r', '270', '-f', 'horizontal'], 6: ['-r', '90'], 7: ['-r', '90', '-f', 'horizontal'], 8: ['-r', '270'] };
/** It copies that note along. Set to 1, so nobody turns the picture a second time. */
function upright(data) {
  for (const [tag, low] of [['011200030000000100', 0], ['120103000100000000', 1]]) { const at = data.indexOf(Buffer.from(tag.slice(0, 16), 'hex')); if (at > 0 && at + 10 <= data.length) data.writeUInt16BE(low ? 0x0100 : 1, at + 8); }
  return data;
}
/** A black-and-white picture, or one for print, keeps a color profile that browsers refuse in an AVIF. It is made once more in ordinary color. */
const SRGB = '/System/Library/ColorSync/Profiles/sRGB Profile.icc';
function inColor(data) {
  for (let i = data.indexOf('colr'); i > 0; i = data.indexOf('colr', i + 4)) if (['prof', 'rICC'].includes(data.toString('latin1', i + 4, i + 8)) && data.toString('latin1', i + 24, i + 28) !== 'RGB ') return false;
  return true;
}
/** Whether the file names this size. It names the size of its tiles too, which can be larger. */
function measures(data, width, height) {
  const size = Buffer.alloc(12); size.write('ispe'); size.writeUInt32BE(width, 4); size.writeUInt32BE(height, 8);
  return data.includes(Buffer.concat([size.subarray(0, 4), Buffer.alloc(4), size.subarray(4)]));
}
const run = promisify(execFile), sips = () => process.env.PICKS_SIPS || '/usr/bin/sips', HOUR = 3_600_000;
const most = () => Number(process.env.PICKS_SMALL_MAX) || 200 * 1024 * 1024;
/** Whoever asked gets the original after this long. The small one is finished for the next time. */
const PATIENCE = () => Number(process.env.PICKS_SMALL_WAIT) || 2500;
/** Two failures in a row say that a still can't be made, but a busy computer fails too. So they count only this long. */
const GIVEN_UP = () => Number(process.env.PICKS_STILL_AGAIN) || 10 * 60_000;
/** Three at once, so a long list never fills the computer. */
let busy = 0; const line = [];
async function inLine(work) {
  if (busy >= 3) await new Promise(go => line.push(go)); else busy++;
  try { return await work(); } finally { const next = line.shift(); if (next) next(); else busy--; }
}
export function smaller(project) {
  const folder = path.join(project.state, 'small'), making = new Map(), failed = new Map();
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
  async function make(file, own, out, size, width, turn) {
    // The tool makes it smaller first and turns it after, so one stored on its side gets its sides the other way around.
    // The height is even: macOS stores a large one in tiles, and Chrome draws nothing at all, without an error, when tiles end on an odd line.
    const part = path.join(own, `.${process.pid}-${path.basename(out)}`), height = 2 * Math.max(1, Math.round(size[1] * width / size[0] / 2));
    try {
      await mkdir(own, { recursive: true, mode: 0o700 });
      await writeFile(path.join(own, 'from'), file, { mode: 0o600 });
      const convert = async (...more) => { await run(sips(), [...more, '-s', 'format', 'avif', '-s', 'formatOptions', '60', ...(TURN[turn] ?? []), '-z', ...(turn > 4 ? [width, height] : [height, width]).map(String), file, '--out', part], { timeout: 20_000 }); return readFile(part); };
      let data = await convert();
      if (!inColor(data)) data = await convert('-m', SRGB);
      if (!data.length) return null;
      if (turn > 1) await writeFile(part, upright(data));
      // Only one that came out as asked is used. Nobody can see on the page that a picture stayed empty.
      if (!inColor(data) || !measures(data, width, height)) throw Error('Not as asked');
      await rename(part, out);
      // The ones made from what this picture was before are no use any more.
      const stamp = path.basename(out).replace(/-\d+-\d+\.avif$/, '-');
      for (const old of await readdir(own)) if (old.endsWith('.avif') && !old.startsWith('.') && !(old.startsWith(stamp) && old.endsWith(`-${WAY}.avif`))) await rm(path.join(own, old), { force: true });
      keepTidy(data.length);
      return data;
    } catch { await rm(part, { force: true }).catch(() => {}); return null; }
  }
  /** The file's bytes `width` wide, or null when the original should go. */
  const small = async (file, stamp, size, width, turn = 1) => {
    if (!WIDTHS.includes(width) || !(size?.[0] > width) || !/\.(webp|png|jpe?g|avif)$/i.test(file)) return null;
    const own = path.join(folder, createHash('sha256').update(file).digest('hex').slice(0, 24)), out = path.join(own, `${stamp.replace(/\W/g, '_')}-${width}-${WAY}.avif`);
    const kept = await readFile(out).catch(() => null);
    if (kept) { const now = new Date(); void stat(out).then(s => Date.now() - s.mtimeMs > HOUR && utimes(out, now, now)).catch(() => {}); return kept; }
    if (!making.has(out)) making.set(out, inLine(() => make(file, own, out, size, width, turn)).finally(() => making.delete(out)));
    return within(PATIENCE(), making.get(out), null);
  };
  /** A still, at most `width` wide and always made anew. Undefined while it isn't ready, and null when it can't be made. A busy computer can fail once, so it is tried twice. */
  small.still = async (file, stamp, size, width, turn = 1) => {
    if (!WIDTHS.includes(width) || !size?.[0] || !/\.(webp|png|jpe?g|avif|gif)$/i.test(file)) return null;
    const wide = Math.min(width, size[0]), key = [file, stamp, wide].join(':');
    const over = () => { const f = failed.get(key); if (f && Date.now() - f.at >= GIVEN_UP()) failed.delete(key); return failed.get(key)?.times >= 2; };
    if (over()) return null;
    const own = path.join(folder, createHash('sha256').update(file).digest('hex').slice(0, 24)), out = path.join(own, `${stamp.replace(/\W/g, '_')}-${wide}-${WAY}.avif`);
    const kept = await readFile(out).catch(() => null);
    if (kept) return kept;
    if (!making.has(out)) making.set(out, inLine(() => make(file, own, out, size, wide, turn)).then(data => { if (data) failed.delete(key); else failed.set(key, { times: (failed.get(key)?.times ?? 0) + 1, at: Date.now() }); return data; }).finally(() => making.delete(out)));
    return await within(PATIENCE(), making.get(out), undefined) ?? (over() ? null : undefined);
  };
  /** Everything started has finished. */
  small.settled = async () => { while (making.size || tidying) await Promise.all([...making.values(), tidying]); };
  return small;
}
