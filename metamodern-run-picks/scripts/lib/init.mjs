/** Adds Picks to a project: one config file, a topics folder, the hook entries that deliver answers, ignore rules and a short
 * instruction. Safe to run again. It never replaces a config or a setting it did not write. */
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { accentPair, CONFIG, FORMAT, findRoot, readConfig, topicFolders } from './project.mjs';

const NAME = 'metamodern-run-picks';
/** One line, the same in every project, so a shared repository works on any computer. It starts Node only when a submission is waiting,
 * and otherwise still reads its input, because a large tool result would find the pipe closed. */
const HOOK = `set -- "\${PICKS_HOME:-$HOME/.metamodern/picks}/inbox/"*; if [ -f "$1" ]; then PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"; export PATH; `
  + `for f in "$HOME/.agents/skills/${NAME}/scripts/receive.mjs" "$HOME/.claude/skills/${NAME}/scripts/receive.mjs"; do if [ -f "$f" ]; then exec node "$f"; fi; done; fi; /bin/cat >/dev/null 2>&1; echo "{}"`;
const HOOKS = { '.claude/settings.json': ['PostToolUse', 'Stop', 'UserPromptSubmit'], '.codex/hooks.json': ['PostToolUse', 'Stop'] };
const START = `<!-- ${NAME}:start -->`, END = `<!-- ${NAME}:end -->`;

const readText = file => (existsSync(file) ? readFileSync(file, 'utf8') : '');

function withHooks(file, events) {
  const text = readText(file);
  let settings;
  try { settings = text.trim() ? JSON.parse(text) : {}; } catch { throw Error(`${file} is not valid JSON. Fix it, then run init again.`); }
  const entry = { type: 'command', command: HOOK, timeout: 5, statusMessage: 'Checking for submitted picks' };
  settings.hooks ??= {};
  for (const event of events) {
    const groups = settings.hooks[event] ??= [];
    const mine = groups.flatMap(g => g.hooks ?? []).find(h => h.command?.includes(NAME));
    if (mine) Object.assign(mine, entry); else groups.push({ hooks: [entry] });
  }
  return JSON.stringify(settings, null, /^\{\s*\n( +|\t)/.exec(text)?.[1] ?? 2) + '\n';
}

/** Replaces the marked block, or adds it at the end. Everything outside it stays as it was. */
function withBlock(text, start, end, body) {
  const block = [start, body, end].join('\n'), from = text.indexOf(start), to = text.indexOf(end);
  if (from > -1 && to > from) return text.slice(0, from) + block + text.slice(to + end.length);
  return (text.trim() ? text.trimEnd() + '\n\n' : '') + block + '\n';
}

const instruction = project => `## Picks

${project.person} chooses between options on picks pages. When a decision needs options side by side, a look at finished work or a go for one named step, use the \`${NAME}\` skill. Topics are in ${topicFolders(project).map(f => `\`${f}/\``).join(' and ')}.${project.log ? ` Past decisions are in \`${path.relative(project.root, project.log)}\`. Read them before asking again.` : ''} A pick sets direction. It does not approve a release.`;

function instructionFiles(root) {
  const agents = path.join(root, 'AGENTS.md'), claude = path.join(root, 'CLAUDE.md'), files = [];
  if (existsSync(agents) || !existsSync(claude)) files.push(agents);
  // Claude Code reads AGENTS.md through an import or a link. Only a separate CLAUDE.md needs its own copy.
  if (existsSync(claude) && !lstatSync(claude).isSymbolicLink() && !/^@(\.\/)?AGENTS\.md\s*$/m.test(readText(claude))) files.push(claude);
  return files;
}

export function init(from, options) {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: from, encoding: 'utf8' });
  const root = findRoot(from) ?? (top.status === 0 ? top.stdout.trim() : path.resolve(from));
  const file = path.join(root, CONFIG), writes = new Map(), fresh = !existsSync(file);
  let project;
  if (fresh) {
    if (!options.person) throw Error('Say whose picks these are: --person "First name".');
    if (options.accent) accentPair(options.accent);
    const config = { format: FORMAT, name: options.name ?? path.basename(root), person: options.person, topics: (options.topics ?? 'picks').split(',').map(t => t.trim().replace(/\/+$/, '')).filter(Boolean) };
    if (options.accent) config.theme = { accent: options.accent };
    writes.set(file, JSON.stringify(config, null, 2) + '\n');
    const folders = config.topics.map(t => path.resolve(root, t));
    if (folders.some(f => f !== root && !f.startsWith(root + path.sep))) throw Error('--topics names folders inside the project.');
    project = { root, name: config.name, person: config.person, topics: folders, log: path.join(folders[0], 'decisions.md') };
  } else {
    if (['name', 'person', 'accent', 'topics'].some(k => options[k])) throw Error(`${CONFIG} already exists. Edit it to change the name, person, accent or topics.`);
    project = readConfig(root);
  }

  if (!options.noHooks) for (const [name, events] of Object.entries(HOOKS)) writes.set(path.join(root, name), withHooks(path.join(root, name), events));
  if (!options.noInstructions) for (const target of instructionFiles(root)) writes.set(target, withBlock(readText(target), START, END, instruction(project)));
  const ignore = path.join(root, '.gitignore'), had = readText(ignore), folders = topicFolders(project).map(f => (f === '.' ? '' : f + '/'));
  // Pictures are usually large renders. Keep an earlier choice to track them.
  const track = options.trackPictures || (had.includes(`# ${NAME}:start`) && !had.includes('/img/'));
  const rules = folders.flatMap(f => [`${f}**/working/check/`, `${f}**/working/marks/`, ...(track ? [] : [`${f}*/img/`, `${f}**/picks/img/`])]);
  writes.set(ignore, withBlock(had, `# ${NAME}:start`, `# ${NAME}:end`, [...rules, '.picks-write', '.picks-write.*'].join('\n')));

  const changed = [...writes].filter(([target, text]) => readText(target) !== text);
  if (!options.dryRun) {
    for (const [target, text] of changed) { mkdirSync(path.dirname(target), { recursive: true }); writeFileSync(target, text); }
    for (const folder of project.topics) mkdirSync(folder, { recursive: true });
  }
  return { root, fresh, changed: changed.map(([target]) => path.relative(root, target)), track };
}
