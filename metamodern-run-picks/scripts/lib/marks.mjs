/** Draws what a picture comment points at: a cut-out with the mark, the same cut-out clean, and the whole picture with every number. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, NO_BROWSER } from './browser.mjs';

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.svg': 'image/svg+xml' };

/** cuts: [{ picture, whole, base, mark }], where whole and base are file names without a folder. */
export async function drawCuts({ root, home, cuts, outDir, color }) {
  const browser = await launch(root);
  if (!browser) { console.log('  No cut-outs were drawn. ' + NO_BROWSER); return; }
  try {
    const page = await browser.newPage(), pictures = Map.groupBy ? Map.groupBy(cuts, c => c.whole) : new Map();
    if (!pictures.size) for (const c of cuts) pictures.set(c.whole, [...(pictures.get(c.whole) ?? []), c]);
    for (const [whole, group] of pictures) {
      const file = path.join(home, group[0].picture);
      if (!existsSync(file)) { console.log(`  No cut-outs for ${group[0].picture}: the picture is gone.`); continue; }
      const src = `data:${MIME[path.extname(file).toLowerCase()] ?? 'image/png'};base64,${readFileSync(file).toString('base64')}`;
      const marks = group.map(({ mark: m }) => ({ kind: m.kind, x: m.x, y: m.y, w: m.w ?? 0, h: m.h ?? 0, n: m.n }));
      const drawn = await page.evaluate(drawInPage, { src, marks, color });
      const save = (name, data) => writeFileSync(path.join(outDir, name), Buffer.from(data.split(',')[1], 'base64'));
      save(whole + '.png', drawn.whole);
      group.forEach((c, i) => { save(c.base + '.png', drawn.cuts[i].marked); save(c.base + '-clean.png', drawn.cuts[i].clean); });
    }
  } finally { await browser.close(); }
}

/* Runs in the page. A point is the page's teardrop pin with its bottom-left tip on the spot. An area is a box with its
   number at the corner. Each cut-out is padded so the number is never clipped, and the clean one is the same box. */
async function drawInPage({ src, marks, color }) {
  const img = new Image(); img.src = src; await img.decode();
  const W = img.naturalWidth, H = img.naturalHeight, k = Math.max(1, Math.max(W, H) / 1000), s = 26 * k;
  const pin = (g, x, y, n) => {
    const r = [s / 2, s / 2, s / 2, 3 * k];
    g.fillStyle = '#FFFFFF'; g.beginPath(); g.roundRect(x - 2 * k, y - s - 2 * k, s + 4 * k, s + 4 * k, r.map(v => v + 2 * k)); g.fill();
    g.fillStyle = color; g.beginPath(); g.roundRect(x, y - s, s, s, r); g.fill();
    g.fillStyle = '#FFFFFF'; g.font = `600 ${Math.round(13 * k)}px -apple-system, "Helvetica Neue", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(n), x + s / 2, y - s / 2 + 0.5 * k);
  };
  const draw = (g, m) => {
    const x = m.x * W, y = m.y * H;
    if (m.kind !== 'area') return pin(g, x, y, m.n);
    const w = m.w * W, h = m.h * H;
    g.save(); g.globalAlpha = 0.12; g.fillStyle = color; g.fillRect(x, y, w, h); g.restore();
    g.lineWidth = 4 * k; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeRect(x, y, w, h);
    g.lineWidth = 2 * k; g.strokeStyle = color; g.strokeRect(x, y, w, h);
    pin(g, x - k, y - 3 * k, m.n);
  };
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  const whole = canvas(W, H), wg = whole.getContext('2d');
  wg.drawImage(img, 0, 0); marks.forEach(m => draw(wg, m));
  const cuts = marks.map(m => {
    const pad = m.kind === 'area' ? Math.max(40 * k, 0.15 * Math.max(m.w * W, m.h * H)) : Math.max(140 * k, 0.18 * Math.min(W, H));
    const top = m.kind === 'area' ? s : 0;
    const x0 = Math.max(0, Math.floor(m.x * W - pad)), y0 = Math.max(0, Math.floor(m.y * H - pad - top));
    const x1 = Math.min(W, Math.ceil((m.x + m.w) * W + pad)), y1 = Math.min(H, Math.ceil((m.y + m.h) * H + pad));
    const one = marked => {
      const c = canvas(x1 - x0, y1 - y0), g = c.getContext('2d');
      g.drawImage(img, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
      if (marked) { g.translate(-x0, -y0); draw(g, m); }
      return c.toDataURL('image/png');
    };
    return { marked: one(true), clean: one(false) };
  });
  return { whole: whole.toDataURL('image/png'), cuts };
}
