#!/usr/bin/env node
/** Who looks after what in a project. It writes pages and one hook, and remembers on this computer which conversation claimed which page.
 * It never starts, renames, messages or archives a conversation. */
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const NAME = 'metamodern-run-threads', CONFIG = 'threads.config.json', FORMAT = 'metamodern-threads/1';
const SKILL = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const HELP = `Threads: one manager for each piece of work.

  init --person "Name" [--folder threads] [--no-hooks] [--no-instructions] [--dry-run]
  add "Checkout Manager" --owns "src/checkout,tests/checkout" --about "what it looks after"
  claim "Checkout Manager" [--replace]     this conversation is that manager from now on
  who                                      every manager, its files and whether a conversation has it
  check                                    files with two managers, and pages that miss something
  rules                                    the base rules, then this project's own`;

const read = file => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const readJSON = (file, empty) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : empty);
const write = (file, text) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file + '.tmp', text); renameSync(file + '.tmp', file); };
const slug = text => text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function findRoot(from) {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, CONFIG))) return dir;
    if (dir === path.dirname(dir)) return null;
  }
}
function load(from = process.cwd()) {
  const root = findRoot(from);
  if (!root) throw Error(`No ${CONFIG} here or in any folder above. Run init first.`);
  const raw = readJSON(path.join(root, CONFIG)), folder = path.resolve(root, raw.folder ?? 'threads');
  if (raw.format !== FORMAT || typeof raw.person !== 'string') throw Error(`${CONFIG} needs format "${FORMAT}" and person.`);
  if (!folder.startsWith(root + path.sep)) throw Error(`${CONFIG}: folder must be inside the project.`);
  return { root, folder, person: raw.person, rel: path.relative(root, folder) };
}
/** Claims belong to this computer. A conversation's id means nothing on another one. */
function claimsFile(root) {
  const home = path.resolve(process.env.THREADS_HOME || path.join(homedir(), '.metamodern/threads'));
  return path.join(home, slug(path.basename(root)) + '-' + createHash('sha256').update(realpathSync(root)).digest('hex').slice(0, 10) + '.json');
}

function pages({ folder }) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter(f => f.endsWith('.md') && f !== 'README.md').sort().map(f => {
    const text = read(path.join(folder, f)), head = /^---\n([^]*?)\n---/.exec(text)?.[1] ?? '';
    const owns = (/^owns:\s*\[(.*)\]\s*$/m.exec(head)?.[1] ?? '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
    return { file: f, text, name: /^name:\s*(.+)$/m.exec(head)?.[1].trim() ?? '', owns };
  });
}

const uuid = /^[0-9a-f-]{36}$/i, T3_ID = /^[a-z0-9][\w:.-]{0,199}$/i;
/** This conversation: its own id, and T3 Code's thread when it runs there. T3 can start a new session in the same thread, so its thread counts first. */
const caller = (id = process.env.CLAUDE_CODE_SESSION_ID || process.env.CODEX_THREAD_ID) => ({ id, t3: T3_ID.test(process.env.T3CODE_THREAD_ID ?? '') ? process.env.T3CODE_THREAD_ID : undefined });
/** A claim made before the move to T3 Code names only the conversation. T3's thread for it carries that id. */
const same = (claim, me) => claim.id === me.id || (!!me.t3 && (claim.t3 ? claim.t3 === me.t3 : [`import:claudeAgent:${claim.id}`, `import:codex:${claim.id}`].includes(me.t3)));

/** The same line in every project, so a shared repository works on any computer. */
const HOOK = 'PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"; export PATH; '
  + `for f in "$HOME/.agents/skills/${NAME}/scripts/threads.mjs" "$HOME/.claude/skills/${NAME}/scripts/threads.mjs"; do `
  + 'if [ -f "$f" ]; then exec node "$f" remind; fi; done; /bin/cat >/dev/null 2>&1; echo "{}"';
function withHook(text) {
  const settings = text.trim() ? JSON.parse(text) : {}, entry = { type: 'command', command: HOOK, timeout: 5 };
  const groups = (settings.hooks ??= {}).SessionStart ??= [], mine = groups.flatMap(g => g.hooks ?? []).find(h => h.command?.includes(`skills/${NAME}/scripts/threads.mjs`) && h.command.includes(' remind'));
  if (mine) Object.assign(mine, entry); else groups.push({ hooks: [entry] });
  return JSON.stringify(settings, null, /^\{\s*\n( +|\t)/.exec(text)?.[1] ?? 2) + '\n';
}
const START = `<!-- ${NAME}:start -->`, END = `<!-- ${NAME}:end -->`;
/** Replaces the marked block, or adds it at the end. Everything outside it stays as it was. */
function withBlock(text, body) {
  const block = [START, body, END].join('\n'), from = text.indexOf(START), to = text.indexOf(END);
  return from > -1 && to > from ? text.slice(0, from) + block + text.slice(to + END.length) : (text.trim() ? text.trimEnd() + '\n\n' : '') + block + '\n';
}
const instruction = (person, rel) => `## Conversations

Every piece of work has one manager. Before you start, read your own page in [\`${rel}/\`](${rel}/README.md). If you have no page, you're a worker or a one-off: do your job and answer to whoever started you. The \`${NAME}\` skill has the full rules.

- **Stay in your files.** For anything else, ask its manager.
- **Keep facts where others can read them.** Give each branch a title and an area when you start it. Don't send status.
- **Message only when** you're blocked, your work is ready, something shared is changing, or ${person} decided something that affects someone else.
- **Ask ${person} only what's theirs to decide.** If it's easy to put back and nobody outside sees it, do it and tell them.
- **Never make up a yes.** A tap on ${person}'s page, their words in a conversation and a rule they set all count. Link the one you're relying on.
- **Look before ${person} does.** Another agent's report never replaces looking.`;

const page = all => read(path.join(SKILL, 'assets/manager.md')).replace(/\{\{(\w+)\}\}/g, (_, key) => all[key]);

function init(flags) {
  const known = findRoot(process.cwd()), root = known ?? process.cwd();
  if (known && flags.person) throw Error(`${CONFIG} already exists. Edit it to change the person.`);
  const raw = readJSON(path.join(root, CONFIG), null), person = raw?.person ?? flags.person;
  if (!person || !/^\p{L}[\p{L}\p{M} .'’-]{0,39}$/u.test(person)) throw Error('Say whose project this is: --person "First name".');
  const rel = raw?.folder ?? flags.folder ?? 'threads', folder = path.resolve(root, rel), writes = new Map();
  if (!folder.startsWith(root + path.sep)) throw Error('--folder is a folder inside the project.');
  if (!raw) writes.set(path.join(root, CONFIG), JSON.stringify({ format: FORMAT, person, folder: rel }, null, 2) + '\n');
  const about = path.join(folder, 'README.md'), first = path.join(folder, 'coordinator.md');
  if (!existsSync(about)) writes.set(about, `# Who looks after what\n\nOne page here for each manager. A page says what the job is, never where the work stands. The base rules are in the \`${NAME}\` skill. Run its \`rules\` command to read them with the ones below.\n\n## Rules of this project\n\nThese win over the base rules.\n\n`);
  if (!existsSync(first)) writes.set(first, page({ name: 'Coordinator', owns: '', person, about: 'the order of work, disagreements between managers, and anything without a manager. You don’t pass messages along.' }));
  if (!flags['no-hooks']) for (const name of ['.claude/settings.json', '.codex/hooks.json']) { const file = path.join(root, name); writes.set(file, withHook(read(file))); }
  if (!flags['no-instructions']) {
    const agents = path.join(root, 'AGENTS.md'), claude = path.join(root, 'CLAUDE.md');
    if (existsSync(agents) || !existsSync(claude)) writes.set(agents, withBlock(read(agents), instruction(person, rel)));
    // Claude Code reads AGENTS.md through an import or a link. Only a separate CLAUDE.md needs its own copy.
    if (existsSync(claude) && !lstatSync(claude).isSymbolicLink() && !/^@(\.\/)?AGENTS\.md\s*$/m.test(read(claude))) writes.set(claude, withBlock(read(claude), instruction(person, rel)));
  }
  const changed = [...writes].filter(([file, text]) => read(file) !== text);
  if (!flags['dry-run']) for (const [file, text] of changed) write(file, text);
  console.log(changed.length ? `${flags['dry-run'] ? 'Would change' : 'Changed'}: ${changed.map(([f]) => path.relative(root, f)).join(', ')}` : 'Everything is in place.');
}

/** Files with two managers. A folder and something inside it count, because both could change the same file. */
function overlaps(list) {
  const all = list.flatMap(p => p.owns.map(at => ({ at, name: p.name }))), out = [];
  const within = (a, b) => a === b || a.startsWith(b + '/');
  all.forEach((a, i) => all.slice(i + 1).forEach(b => {
    if (a.name !== b.name && (within(a.at, b.at) || within(b.at, a.at))) out.push(`${a.name} and ${b.name} both have ${a.at.length > b.at.length ? a.at : b.at}.`);
  }));
  return out;
}
function find(list, name) {
  const hit = list.find(p => p.name.toLowerCase() === name?.toLowerCase());
  if (!hit) throw Error(`No manager named ${name ?? '(none given)'}. ${list.length ? 'There is: ' + list.map(p => p.name).join(', ') : 'Add one first.'}`);
  return hit;
}
const ownRules = project => (/## Rules of this project\n([^]*?)(?=\n## |$)/.exec(read(path.join(project.folder, 'README.md')))?.[1] ?? '').replace(/^\s*These win over the base rules\.\s*/, '').trim();

const commands = {
  init,
  add(flags, name) {
    const project = load(), list = pages(project), owns = (flags.owns ?? '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
    if (!name || /[\n\]]/.test(name) || !slug(name)) throw Error('Give the manager a plain name: add "Checkout Manager"');
    const file = path.join(project.folder, slug(name).replace(/-manager$/, '') + '.md');
    if (existsSync(file) || list.some(p => p.name.toLowerCase() === name.toLowerCase())) throw Error(`There is already a page for ${name}.`);
    for (const at of owns) if (path.isAbsolute(at) || at.split('/').includes('..') || /[\n[\]]/.test(at)) throw Error(`${at} must be a path inside the project.`);
    write(file, page({ name, owns: owns.join(', '), about: flags.about ?? '', person: project.person }));
    console.log(`Made ${path.relative(project.root, file)}. Fill in the rest.`);
    for (const o of overlaps(pages(project))) console.log('  note: ' + o);
  },
  claim(flags, name) {
    const project = load(), me = caller(), mine = find(pages(project), name);
    const file = claimsFile(project.root), claims = readJSON(file, {}), holder = claims[mine.name];
    if (!uuid.test(me.id ?? '')) throw Error('Run this from the conversation that is the manager.');
    if (holder && !same(holder, me) && !flags.replace) throw Error(`Another conversation has ${mine.name} since ${holder.at.slice(0, 10)}. Add --replace when it has handed over.`);
    for (const [other, held] of Object.entries(claims)) if (same(held, me)) delete claims[other];
    claims[mine.name] = { ...me, at: new Date().toISOString() };
    write(file, JSON.stringify(claims, null, 2) + '\n');
    console.log(`This conversation is ${mine.name}. Your page:\n\n${mine.text}`);
  },
  who() {
    const project = load(), claims = readJSON(claimsFile(project.root), {});
    for (const p of pages(project)) console.log(`${p.name}${claims[p.name] ? '' : ' (no conversation yet)'} · ${p.owns.join(', ') || 'no files of its own'}`);
  },
  check() {
    const project = load(), list = pages(project), bad = overlaps(list), names = new Set();
    for (const p of list) {
      if (!p.name) bad.push(`${p.file} has no name.`);
      if (names.has(p.name)) bad.push(`Two pages are named ${p.name}.`);
      names.add(p.name);
      for (const at of p.owns) if (!existsSync(path.join(project.root, at))) bad.push(`${p.name} has ${at}, which isn't there.`);
      if (/^\*\*You look after\*\*\s*$/m.test(p.text)) bad.push(`${p.name} doesn't say what it looks after.`);
    }
    console.log(bad.length ? bad.map(b => '- ' + b).join('\n') : `${list.length} managers, and no file has two.`);
    if (bad.length) process.exitCode = 1;
  },
  rules() {
    const own = ownRules(load());
    console.log(read(path.join(SKILL, 'references/rules.md')) + (own ? `\n# Rules of this project\n\nThese win.\n\n${own}\n` : ''));
  },
  /** The hook. It must never stop a conversation from starting, so any trouble says nothing. */
  async remind() {
    let out = {};
    try {
      let input = '';
      for await (const part of process.stdin) input += part;
      const { session_id: id, cwd } = JSON.parse(input), project = load(cwd), claims = readJSON(claimsFile(project.root), {});
      const by = test => { const name = Object.keys(claims).find(n => test(claims[n])); return name && pages(project).find(p => p.name === name); };
      const mine = by(claim => claim.id === id), near = !mine && by(claim => same(claim, caller(id)));
      // A new session of the manager's T3 thread and a separate run it started look the same here. So neither is told it is the manager.
      if (near) out = { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `This T3 Code thread belongs to ${near.name} in this project. If you were started for one job, you are not that manager: do the job. If you are the thread's own conversation, run the ${NAME} skill's claim "${near.name}" to get your page.` } };
      if (mine) {
        const own = ownRules(project), body = mine.text.replace(/^---\n[^]*?\n---\n/, '');
        out = { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `You are ${mine.name} in this project. Your page is ${project.rel}/${mine.file}:\n${body}${own ? `\nRules of this project:\n\n${own}\n` : ''}\nThe base rules are in the ${NAME} skill.` } };
      }
    } catch { /* say nothing */ }
    console.log(JSON.stringify(out));
  },
};

const text = { type: 'string' }, yes = { type: 'boolean' };
const { values, positionals: [command, ...rest] } = parseArgs({ allowPositionals: true,
  options: { person: text, folder: text, owns: text, about: text, replace: yes, 'no-hooks': yes, 'no-instructions': yes, 'dry-run': yes, help: yes } });
if (!command || values.help || !commands[command]) {
  console.log(HELP);
  if (command && !values.help) process.exitCode = 1;
} else {
  try { await commands[command](values, rest.join(' ').trim() || undefined); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
