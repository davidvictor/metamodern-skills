/** Finds the project a command runs in, reads its config and resolves every path.
 * The engine lives in the installed skill. A project holds only picks.config.json,
 * its topics and the hook entries, so nothing here may assume a project's name. */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CONFIG = 'picks.config.json';
export const FORMAT = 'metamodern-picks/1';
export const SKILL = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '');
export const VERSION = readFileSync(path.join(SKILL, 'PACKAGE_VERSION'), 'utf8').trim();
export const CLI = path.join(SKILL, 'scripts/picks.mjs');
export const TOPIC_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const HEX = /^#[0-9a-f]{6}$/i;
const FONT = /^[^.].*\.(woff2?|ttf|otf)$/i;
const SKIP = new Set(['node_modules', 'working', 'dist', 'build', 'history', 'records', 'img']);

/** Private drafts, receipts and phone settings stay on this computer, outside every repository. */
export const stateHome = () => path.resolve(process.env.PICKS_HOME || path.join(homedir(), '.metamodern/picks'));

export const slug = text => String(text).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'project';

/** One private folder per checkout, so two copies of a repository never share drafts or receipts. */
export const stateKey = root => slug(path.basename(root)) + '-' + createHash('sha256').update(realpathSync(root)).digest('hex').slice(0, 10);

/** Each project gets its own pair of ports: the page, then the phone page beside it. */
const portFor = root => 5600 + 2 * (parseInt(createHash('sha256').update(realpathSync(root)).digest('hex').slice(0, 8), 16) % 150);

export function findRoot(from = process.cwd()) {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, CONFIG))) return dir;
    if (dir === path.dirname(dir)) return null;
  }
}

export function insideOf(root, value, field) {
  if (typeof value !== 'string' || !value.trim() || path.isAbsolute(value)) throw Error(`${CONFIG}: ${field} must be a path inside the project.`);
  const full = path.resolve(root, value);
  if (full !== root && !full.startsWith(root + path.sep)) throw Error(`${CONFIG}: ${field} must be a path inside the project.`);
  return full;
}

/** An accent is one color for both page colors, or one for each. */
export function accentPair(accent, field = 'theme.accent') {
  const pair = typeof accent === 'string' ? { light: accent, dark: accent } : accent;
  if (!pair || !HEX.test(pair.light ?? '') || !HEX.test(pair.dark ?? '')) {
    throw Error(`${CONFIG}: ${field} is a color such as "#2F5BEA", or {"light": "#…", "dark": "#…"}.`);
  }
  return pair;
}

/** What the page looks like outside itself: on a Home Screen, in a link's preview and in the browser's tab. */
function looks(root, { icon, share, tab }) {
  const picture = (value, field) => {
    if (value === undefined) return null;
    if (!/\.png$/i.test(value)) throw Error(`${CONFIG}: theme.${field} is a PNG file inside the project.`);
    return insideOf(root, value, 'theme.' + field);
  };
  if (tab !== undefined && (tab === null || typeof tab !== 'object')) throw Error(`${CONFIG}: theme.tab takes open, done and mark.`);
  if (tab?.mark !== undefined && !/\.svg$/i.test(tab.mark)) throw Error(`${CONFIG}: theme.tab.mark is an SVG file inside the project.`);
  return { icon: picture(icon, 'icon'), share: picture(share, 'share'),
    tab: { open: tab?.open && accentPair(tab.open, 'theme.tab.open'), done: tab?.done && accentPair(tab.done, 'theme.tab.done'), mark: tab?.mark === undefined ? null : insideOf(root, tab.mark, 'theme.tab.mark') } };
}

/** The font files a project names, by file name. The page asks for them by that name, so it can only be used once. */
function fontFiles(root, list = []) {
  if (!Array.isArray(list)) throw Error(`${CONFIG}: theme.fonts is a list of font files, such as ["brand/Harbor-Regular.woff2"].`);
  const fonts = new Map();
  for (const value of list) {
    const file = insideOf(root, value, 'theme.fonts'), name = path.basename(file);
    if (!FONT.test(name)) throw Error(`${CONFIG}: theme.fonts takes WOFF2, WOFF, TTF and OTF files, not ${value}.`);
    if (fonts.has(name)) throw Error(`${CONFIG}: theme.fonts names two files called ${name}. Rename one.`);
    fonts.set(name, file);
  }
  return fonts;
}

/** The board reads one Git repository: this project's own, or one inside it. */
function boardOf(root, value) {
  if (value === undefined || value === false) return null;
  const { repo = '.', main = 'main', small = 15, quiet = 4, tools = [], joins = null } = value === true ? {} : value;
  if (!/^[\w][\w./-]*$/.test(main)) throw Error(`${CONFIG}: board.main is a branch name, such as "main".`);
  for (const [key, n] of Object.entries({ small, quiet })) if (!Number.isInteger(n) || n < 1) throw Error(`${CONFIG}: board.${key} is a whole number.`);
  if (!Array.isArray(tools) || !tools.every(t => typeof t === 'string') || (joins !== null && typeof joins !== 'string')) throw Error(`${CONFIG}: board.tools is a list of areas, and board.joins is one area.`);
  return { repo: insideOf(root, repo, 'board.repo'), main, small, quiet, tools, joins };
}

/** The skill a conversation follows with an answer. It goes into the message, so it can only be a skill's name. */
function skillName(value = 'metamodern-run-picks') {
  if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(value)) throw Error(`${CONFIG}: skill is the name of one of the project's skills, such as "shop-picks".`);
  return value;
}

/** A project's own code, for rules only it has. It runs with the check and record commands, never in the page's server. */
function ownModule(root, value) {
  if (!/\.mjs$/.test(value)) throw Error(`${CONFIG}: checks is a .mjs file inside the project.`);
  return insideOf(root, value, 'checks');
}

export function readConfig(root) {
  let raw;
  try { raw = JSON.parse(readFileSync(path.join(root, CONFIG), 'utf8')); }
  catch (error) { throw Error(`Could not read ${path.join(root, CONFIG)}: ${error.message}`); }
  if (raw?.format !== FORMAT) throw Error(`${CONFIG}: format must be "${FORMAT}".`);
  for (const key of ['name', 'person']) {
    if (typeof raw[key] !== 'string' || !raw[key].trim()) throw Error(`${CONFIG}: ${key} is missing.`);
  }
  // The person's name goes into the message a conversation receives, so it can only be a name.
  if (!/^\p{L}[\p{L}\p{M}\p{N} .'’-]{0,39}$/u.test(raw.person.trim())) throw Error(`${CONFIG}: person is a name of up to 40 letters.`);
  const topics = raw.topics ?? ['picks'];
  if (!Array.isArray(topics) || !topics.length) throw Error(`${CONFIG}: topics is a list of folders, such as ["picks"].`);
  const port = raw.port ?? portFor(root);
  if (!Number.isInteger(port) || port < 1024 || port > 65000) throw Error(`${CONFIG}: port must be a number from 1024 to 65000.`);
  const theme = raw.theme ?? {};
  if (theme.accent !== undefined) accentPair(theme.accent);
  for (const key of ['onAccent', 'mark']) if (theme[key] !== undefined && !HEX.test(theme[key])) throw Error(`${CONFIG}: theme.${key} is a color such as "#FFFFFF".`);
  return {
    root, name: raw.name.trim(), person: raw.person.trim(), port, theme,
    topics: topics.map(folder => insideOf(root, folder, 'topics')),
    css: theme.css === undefined ? null : insideOf(root, theme.css, 'theme.css'),
    fonts: fontFiles(root, theme.fonts), looks: looks(root, theme),
    skill: skillName(raw.skill), exploreFirst: raw.exploreFirst === true, play: raw.play === true, board: boardOf(root, raw.board),
    start: raw.start === undefined ? null : insideOf(root, raw.start, 'start'),
    checks: raw.checks === undefined ? null : ownModule(root, raw.checks),
    log: raw.log === false ? null : insideOf(root, raw.log ?? path.join(topics[0], 'decisions.md'), 'log'),
    state: path.join(stateHome(), 'projects', stateKey(root)),
  };
}

export function loadProject(from = process.cwd()) {
  const root = findRoot(from);
  if (!root) throw Error(`No ${CONFIG} here or in any folder above. Run init in the project first: node ${CLI} init`);
  return readConfig(root);
}

/** Every topic: id -> { id, home, dir }. `dir` holds questions.json. Pictures are relative to `home`.
 *  picks/<topic>/questions.json       home and dir are both the topic's folder
 *  plans/<plan>/picks/questions.json  the topic is the plan, and its pictures can sit anywhere in it
 *  A name used twice would share one link, so the second is left out and listed in `clashes`.
 *  `unread` has every folder that is there and could not be opened, so nobody takes a short list for a whole one. */
export function findTopics(project) {
  const topics = new Map(), twins = new Map(), unread = [];
  const add = (home, dir) => {
    const id = path.basename(home);
    if (!TOPIC_ID.test(id)) return;
    // The same folder, reached through two of the listed ones, is one topic.
    if (topics.has(id)) { if (realpathSync(topics.get(id).dir) !== realpathSync(dir)) twins.set(id + ' ' + realpathSync(dir), path.relative(project.root, home)); }
    else topics.set(id, { id, home, dir });
  };
  const list = folder => { try { return { entries: readdirSync(folder, { withFileTypes: true }) }; } catch (error) { return { error }; } };
  const walk = (folder, depth, { entries, error } = list(folder)) => {
    if (error) {
      // A folder that isn't there yet, or has just gone, holds nothing.
      if (error.code !== 'ENOENT') unread.push(path.relative(project.root, folder) || '.');
      return;
    }
    // Its names can be read and nothing in it can.
    if (depth && entries.some(e => e.name === 'questions.json')) return void unread.push(path.relative(project.root, folder));
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
      // Its names are read once, and say what is worth asking for. A long list asks this often. Without them, both are asked for.
      const dir = path.join(folder, entry.name), inside = list(dir), may = name => !inside.entries || inside.entries.some(e => e.name.toLowerCase() === name);
      if (may('picks') && existsSync(path.join(dir, 'picks/questions.json'))) add(dir, path.join(dir, 'picks'));
      else if (may('questions.json') && existsSync(path.join(dir, 'questions.json'))) add(dir, dir);
      else if (depth < 4) walk(dir, depth + 1, inside);
    }
  };
  for (const folder of project.topics) walk(folder, 0);
  return { topics, clashes: [...twins.values()], unread };
}

export const topicFolders = project => project.topics.map(folder => path.relative(project.root, folder) || '.');
