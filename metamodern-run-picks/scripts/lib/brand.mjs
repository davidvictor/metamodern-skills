/** Turns the project's accent into the page's colors. One accent is enough: words on it, tinted words
 * and the comment color are worked out here so they stay readable on Light and Dark. */
import { readFileSync } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { accentPair } from './project.mjs';

const PAPER = { light: '#F7F7F5', dark: '#141517' }, INK = { light: '#17181A', dark: '#F2F1EE' };
export const NEUTRAL = { light: '#1C1D20', dark: '#ECEAE5' }, MARK = '#00A9C7';

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const hex = parts => '#' + parts.map(n => Math.round(n).toString(16).padStart(2, '0')).join('').toUpperCase();
const mix = (a, b, share) => { const [x, y] = [rgb(a), rgb(b)]; return hex(x.map((n, i) => n * (1 - share) + y[i] * share)); };
const light = color => {
  const [r, g, b] = rgb(color).map(n => n / 255).map(n => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const best = color => (contrast(color, '#FFFFFF') >= contrast(color, '#17181A') ? '#FFFFFF' : '#17181A');

/** The accent moved toward the page's ink until small words in it are easy to read, even on its own tint. */
function readable(accent, mode) {
  const tint = mix(PAPER[mode], accent, 0.16);
  for (let share = 0; share < 1; share += 0.05) {
    const color = mix(accent, INK[mode], share);
    if (contrast(color, tint) >= 4.5 && contrast(color, PAPER[mode]) >= 4.5) return color;
  }
  return INK[mode];
}

export function brand(theme = {}) {
  const accent = theme.accent ? accentPair(theme.accent) : NEUTRAL;
  const on = mode => theme.onAccent ?? best(accent[mode]);
  return { accent, mark: theme.mark ?? MARK, onAccent: { light: on('light'), dark: on('dark') },
    text: { light: readable(accent.light, 'light'), dark: readable(accent.dark, 'dark') } };
}

/** The colors as CSS, then the project's own CSS file if it names one. Doubled selectors win over the built page. */
export function brandCSS(project) {
  const b = brand(project.theme), select = { light: ':root:root', dark: ':root:root[data-theme="dark"]' };
  const rules = ['light', 'dark'].map(mode => {
    const a = b.accent[mode], [r, g, bl] = rgb(a);
    return `${select[mode]} { --accent: ${a}; --accent-strong: ${a}; --accent-subtle: rgb(${r} ${g} ${bl} / .16); --accent-foreground: ${b.onAccent[mode]}; `
      + `--accent-text: ${b.text[mode]}; --control-on: ${a}; --control-fill: ${a}; --control-thumb-on: ${b.onAccent[mode]}; --control-glyph: ${b.onAccent[mode]}; `
      + `--mark: ${b.mark}; --mark-foreground: ${contrast(b.mark, '#FFFFFF') >= 2.5 ? '#FFFFFF' : '#17181A'}; }`;
  });
  const more = ['light', 'dark'].map(mode => `${select[mode]} { --accent-foreground: ${best(b.accent[mode])}; --control-glyph: ${best(b.accent[mode])}; }`);
  let own = '';
  if (project.css) try { own = '\n/* ' + project.theme.css + ' */\n' + readFileSync(project.css, 'utf8'); } catch { own = '\n/* theme.css could not be read. */\n'; }
  return rules.join('\n') + `\n@media (prefers-contrast: more) { ${more.join(' ')} }\n` + own;
}

/** The first four bytes of WOFF2, WOFF, OpenType and TrueType files. */
const FONT_STARTS = new Set(['774f4632', '774f4646', '4f54544f', '00010000', '74727565']);
/** A font the project names, as { data } or as { problem } in words. It follows a link only to a font inside the project,
 * and reads the file the link led to, so nothing else in the project or on the computer can be given out. */
export async function readFont(project, name) {
  const file = project.fonts.get(name);
  return file ? readOwn(project, file, 'a font file', data => FONT_STARTS.has(data.toString('hex', 0, 4))) : { problem: `${name} is not in the list.` };
}
async function readOwn(project, file, kind, fits) {
  const shown = path.relative(project.root, file);
  try {
    const [real, root] = await Promise.all([realpath(file), realpath(project.root)]);
    if (!real.startsWith(root + path.sep)) return { problem: `${shown} is a link that leads out of the project.` };
    const data = (await stat(real)).isFile() && await readFile(real);
    return data && fits(data) ? { data } : { problem: `${shown} is not ${kind}.` };
  } catch (error) { return { problem: error.code === 'ENOENT' ? `${shown} doesn't exist.` : `${shown} could not be read.` }; }
}

const PLACEHOLDER = { icon: new URL('../../assets/icon/icon.png', import.meta.url), share: new URL('../../assets/icon/share.png', import.meta.url) };
const pngSize = data => (data.toString('hex', 0, 8) === '89504e470d0a1a0a' && data.length > 32 ? [data.readUInt32BE(16), data.readUInt32BE(20)] : null);
/** The icon or the preview picture, as { data, size }. A project without its own, or with one that cannot be used, gets the placeholder. */
export async function readLook(project, which) {
  const file = project.looks[which];
  const fits = data => { const [w, h] = pngSize(data) ?? []; return which === 'icon' ? w === h && w >= 180 && w <= 2048 : w >= 600 && h >= 315 && w <= 4096 && h <= 4096; };
  const own = file ? await readOwn(project, file, which === 'icon' ? 'a square PNG, 180 to 2,048 pixels wide' : 'a PNG at least 600 by 315 pixels', fits) : {};
  const data = own.data ?? await readFile(PLACEHOLDER[which]);
  return { data, size: pngSize(data), problem: own.problem };
}
/** The tab's own colors and mark. The mark is drawn as a picture, where nothing in it can run. */
export async function tabLook(project) {
  const { open, done, mark } = project.looks.tab, svg = mark ? await readOwn(project, mark, 'an SVG file under 20 KB', data => data.length < 20_000 && /^\s*<svg[\s>]/.test(data.toString('utf8'))) : {};
  return { look: { ...(open && { open }), ...(done && { done }), ...(svg.data && { mark: svg.data.toString('utf8').trim() }) }, problem: svg.problem };
}

const attr = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** What a Home Screen, a browser tab and a link's preview read. They need the page's whole address for the picture. */
export function headTags(project, { origin, url, title, share }) {
  const name = project.name, full = title && title !== name ? `${title} · ${name}` : `${name} picks`, og = { site_name: name, type: 'website', title: full, url: origin + url, image: origin + '/picks/_share.png', 'image:width': share[0], 'image:height': share[1], 'image:alt': name };
  return [`<title>${attr(full)}</title>`, `<meta name="application-name" content="${attr(name)}" />`, `<meta name="apple-mobile-web-app-title" content="${attr(name)}" />`, '<meta name="mobile-web-app-capable" content="yes" />',
    `<meta name="theme-color" media="(prefers-color-scheme: light)" content="${PAPER.light}" />`, `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${PAPER.dark}" />`,
    '<link rel="icon" type="image/png" href="/picks/_icon.png" />', '<link rel="apple-touch-icon" href="/picks/_icon.png" />', '<link rel="manifest" href="/picks/_manifest.json" />',
    ...Object.entries(og).map(([key, value]) => `<meta property="og:${key}" content="${attr(value)}" />`), '<meta name="twitter:card" content="summary_large_image" />'].join('\n    ');
}
/** Added to a Home Screen, the page opens on its own, at the inbox. */
export const manifest = (project, [size]) => ({ name: project.name, short_name: project.name, id: '/picks', start_url: '/picks', scope: '/picks', display: 'standalone', background_color: PAPER.light, theme_color: PAPER.light,
  icons: ['any', 'maskable'].map(purpose => ({ src: '/picks/_icon.png', sizes: `${size}x${size}`, type: 'image/png', purpose })) });
