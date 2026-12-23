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
  if (!file) return { problem: `${name} is not in the list.` };
  const shown = path.relative(project.root, file);
  try {
    const [real, root] = await Promise.all([realpath(file), realpath(project.root)]);
    if (!real.startsWith(root + path.sep)) return { problem: `${shown} is a link that leads out of the project.` };
    const data = (await stat(real)).isFile() && await readFile(real);
    return data && FONT_STARTS.has(data.toString('hex', 0, 4)) ? { data } : { problem: `${shown} is not a font file.` };
  } catch (error) { return { problem: error.code === 'ENOENT' ? `${shown} doesn't exist.` : `${shown} could not be read.` }; }
}
