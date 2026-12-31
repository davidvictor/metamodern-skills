/** How large a picture is as it is shown, from the start of its file, and how its pixels are stored: `turn` is a photo's own note (1 to 8, as in EXIF)
 * that it has to be turned or mirrored first. `moves` is an animation. Null for what can't be read. */
import { open } from 'node:fs/promises';

export async function pictureShape(file) {
  const handle = await open(file, 'r');
  const at = async (from, length) => { const b = Buffer.alloc(length), { bytesRead } = await handle.read(b, 0, length, from); return b.subarray(0, bytesRead); };
  try {
    if (/\.svg$/i.test(file)) {
      const tag = /<svg\b[^>]*>/i.exec((await at(0, 4096)).toString('utf8'))?.[0] ?? '';
      const side = name => Math.round(Number(new RegExp(`\\s${name}=["']([\\d.]+)(?:px)?["']`).exec(tag)?.[1]));
      return { size: [side('width'), side('height')], turn: 1 };
    }
    // The content says what it is. A name can be wrong.
    const b = await at(0, 30);
    if (b.length < 10) return null;
    if (b.toString('ascii', 0, 3) === 'GIF') return { size: [b.readUInt16LE(6), b.readUInt16LE(8)], turn: 1, moves: await secondFrame(handle, b[10]) };
    if (b[0] === 0xff && b[1] === 0xd8) return await jpeg(at);
    if (b.length < 30) return null;
    if (b.toString('ascii', 1, 4) === 'PNG') return { size: [b.readUInt32BE(16), b.readUInt32BE(20)], turn: 1, moves: await animated(at) };
    if (b.toString('ascii', 4, 8) === 'ftyp') return { ...avif(await at(0, 65_536)), moves: b.toString('ascii', 8, 12) === 'avis' };
    if (b.toString('ascii', 8, 12) !== 'WEBP') return null;
    const size = { 'VP8 ': () => [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff], VP8X: () => [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)],
      VP8L: () => [1 + (b.readUInt16LE(21) & 0x3fff), 1 + ((b.readUInt32LE(21) >>> 14) & 0x3fff)] }[b.toString('ascii', 12, 16)]?.();
    return size ? { size, turn: 1, moves: b.toString('ascii', 12, 16) === 'VP8X' && !!(b[20] & 2) } : null;
  } finally { await handle.close(); }
}
/** Whether a GIF has a second picture. It has no note about that at its start, so this goes from part to part until there is one, or the file ends. */
async function secondFrame(handle, flags) {
  let start = 0, held = Buffer.alloc(0);
  const byte = async i => {
    if (i < start || i >= start + held.length) { const b = Buffer.alloc(262_144), { bytesRead } = await handle.read(b, 0, b.length, i); start = i; held = b.subarray(0, bytesRead); }
    return held[i - start];
  };
  const colors = f => (f & 0x80 ? 3 * 2 ** ((f & 7) + 1) : 0);
  for (let i = 13 + colors(flags), seen = 0; ;) {
    const kind = await byte(i);
    if (kind === 0x2c) { if (seen++) return true; i += 11 + colors(await byte(i + 9)); } else if (kind === 0x21) i += 2; else return false;
    for (let long; (long = await byte(i)); ) i += long + 1;
    if (await byte(i) === undefined) return false;
    i++;
  }
}
/** An animated PNG says so in a part before its first picture. */
async function animated(at) {
  for (let from = 8, steps = 0; steps < 200; steps++) {
    const head = await at(from, 8), kind = head.toString('ascii', 4, 8);
    if (head.length < 8 || kind === 'IDAT') return false;
    if (kind === 'acTL') return true;
    from += 12 + head.readUInt32BE(0);
  }
  return true; // Too many parts to tell, so it goes out whole.
}
/** Goes from segment to segment: the turn comes in an early one, the size in a later one, and a long color profile can sit between them. */
async function jpeg(at) {
  let turn = 1;
  for (let from = 2, steps = 0; steps < 200; steps++) {
    const head = await at(from, 9);
    if (head.length < 9 || head[0] !== 0xff) return null;
    const kind = head[1], length = head.readUInt16BE(2);
    if (kind === 0xff) { from++; continue; }
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) { const size = [head.readUInt16BE(7), head.readUInt16BE(5)]; return { size: turn > 4 ? size.reverse() : size, turn }; }
    if (kind === 0xda || length < 2) return null;
    if (kind === 0xe1) turn = turned(await at(from + 4, Math.min(length - 2, 65_535))) ?? turn;
    from += 2 + length;
  }
  return null;
}
/** The turn in a photo's EXIF, or null. */
function turned(b) {
  if (b.toString('latin1', 0, 6) !== 'Exif\0\0') return null;
  const t = b.subarray(6), small = t.toString('latin1', 0, 2) === 'II', two = i => (small ? t.readUInt16LE(i) : t.readUInt16BE(i)), four = i => (small ? t.readUInt32LE(i) : t.readUInt32BE(i));
  try {
    const list = four(4);
    for (let n = 0, all = two(list); n < all; n++) if (two(list + 2 + n * 12) === 0x0112) { const turn = two(list + 10 + n * 12); return turn >= 1 && turn <= 8 ? turn : null; }
  } catch { /* cut short */ }
  return null;
}
/** The largest size it names is the picture itself. Tiles and the transparency can have their own. */
function avif(b) {
  let size = null;
  for (let i = b.indexOf('ispe'); i > 0 && i + 16 <= b.length; i = b.indexOf('ispe', i + 4)) { const one = [b.readUInt32BE(i + 8), b.readUInt32BE(i + 12)]; if (!size || one[0] * one[1] > size[0] * size[1]) size = one; }
  if (!size) return null;
  const i = b.indexOf('irot'), quarter = i > 0 && i + 5 <= b.length ? b[i + 4] & 3 : 0;
  return { size: quarter % 2 ? size.reverse() : size, turn: 1 };
}
