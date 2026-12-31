/** Smaller versions of pictures, for lists and phones. Each is made once, on the first ask, and kept with Picks' private files, never in the project.
 * macOS makes them. Where it can't, or for a drawing, an animation or a picture that isn't wider, the original goes out unchanged. */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

export const WIDTHS = [320, 1280];
const run = promisify(execFile), sips = () => process.env.PICKS_SIPS || '/usr/bin/sips';
/** Three at once, so a long list never fills the computer. */
let busy = 0; const line = [];
async function inLine(work) {
  if (busy >= 3) await new Promise(go => line.push(go)); else busy++;
  try { return await work(); } finally { const next = line.shift(); if (next) next(); else busy--; }
}
export function smaller(project) {
  const folder = path.join(project.state, 'small'), making = new Map();
  /** The file's bytes `width` wide, or null when the original should go. */
  return async (file, stamp, size, width) => {
    if (!WIDTHS.includes(width) || !(size?.[0] > width) || !/\.(webp|png|jpe?g|avif)$/i.test(file)) return null;
    const mine = createHash('sha256').update(file).digest('hex').slice(0, 24), name = `${mine}-${stamp.replace(/\W/g, '-')}-${width}.avif`, out = path.join(folder, name);
    const kept = await readFile(out).catch(() => null);
    if (kept) return kept;
    if (!making.has(name)) making.set(name, inLine(async () => {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const part = path.join(folder, `.${process.pid}-${name}`);
      try {
        await run(sips(), ['-s', 'format', 'avif', '-s', 'formatOptions', '60', '-z', String(Math.max(1, Math.round(size[1] * width / size[0]))), String(width), file, '--out', part], { timeout: 20_000 });
        const data = await readFile(part);
        if (!data.length) return null;
        await rename(part, out);
        // The ones made from what this picture was before are no use any more.
        for (const old of await readdir(folder)) if (old.startsWith(mine) && !old.startsWith(`${mine}-${stamp.replace(/\W/g, '-')}-`)) await rm(path.join(folder, old), { force: true });
        return data;
      } catch { await rm(part, { force: true }).catch(() => {}); return null; }
    }).finally(() => making.delete(name)));
    return making.get(name);
  };
}
