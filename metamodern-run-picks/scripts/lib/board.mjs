/** Where the work is, read from Git and from Picks. Nobody moves a card, and this changes nothing.
 *   Drawing    the branch is not on main
 *   With you   its topic waits for the person
 *   Joining    the person said it looks right, and main does not have it yet
 *   On main    main has all of its commits
 * A branch waits for another when it holds all of that branch's own commits, or a merge in it names that branch. When two branches only
 * share some work, Git cannot say which comes first, so neither waits. A manager can say so with `picks branch <name> --waits <other>`. */
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const REF = /^[\w][\w./-]*$/;

async function inBatches(items, size, work) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...await Promise.all(items.slice(i, i + size).map(work)));
  return out;
}

export function boardFor(project) {
  const settings = project.board;
  if (!settings) return null;
  const { repo, main, small, quiet } = settings;
  const git = async (...args) => (await run('git', ['-C', repo, '--no-optional-locks', ...args], { maxBuffer: 1 << 28, timeout: 60_000 })).stdout.trim();
  const lines = async (...args) => (await git(...args)).split('\n').filter(Boolean);

  /** Titles and areas live with the branch in Git's own settings. They leave with it, and two managers never edit one file. */
  async function named() {
    const all = new Map();
    for (const line of await lines('config', '--local', '--get-regexp', '^branch\\..*\\.picks(title|area|waits|part)$').catch(() => [])) {
      const [, name, key, value] = /^branch\.(.+)\.picks(title|area|waits|part) (.*)$/.exec(line) ?? [];
      if (name) all.set(name, { ...all.get(name), [key]: value });
    }
    return all;
  }

  async function read(refs) {
    const branches = refs.map(line => { const [name, hash, time, tip] = line.split('\t'); return { name, hash, time: Number(time) * 1000, tip }; }).filter(b => b.name !== main);
    const cards = await inBatches(branches, 8, async b => {
      const own = new Set(await lines('rev-list', '--no-merges', `${main}..${b.name}`)), joined = !await git('rev-list', '-1', `${main}..${b.name}`);
      const [files, merges] = joined ? [[], []] : await Promise.all([lines('diff', '--name-only', `${main}...${b.name}`), lines('log', '--merges', '--format=%s', `${main}..${b.name}`)]);
      return { ...b, own, joined, files: files.length, merges };
    });
    const open = cards.filter(c => !c.joined), names = await named();
    const holds = (a, b) => { // whether a is built on b
      const both = [...b.own].filter(x => a.own.has(x)).length;
      if (b.own.size && both === b.own.size && both !== a.own.size) return true;
      const word = new RegExp(`(?<![\\w-])${b.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-]).* into `);
      return both > 0 && a.merges.some(m => word.test(m));
    };
    return cards.map(c => {
      const own = names.get(c.name) ?? {}, said = own.waits?.split(',').map(s => s.trim()).filter(n => open.some(o => o.name === n));
      const waits = c.joined ? [] : said ?? open.filter(o => o !== c && holds(c, o) && !holds(o, c)).map(o => o.name);
      return { branch: c.name, title: own.title ?? c.name.replace(/^(?:[\w-]+\/)/, '').replace(/[-_]/g, ' ').replace(/^./, l => l.toUpperCase()), named: !!own.title, area: own.area ?? null,
        part: own.part ?? null, joined: c.joined, files: c.files, small: !c.joined && c.files <= small, changed: new Date(c.time).toISOString(), waits };
    });
  }

  let last = null, seen = '', reading = null;
  /** The last good reading stays, with when it is from, while a new one is made or when Git cannot be read. */
  async function board() {
    const problem = error => { console.error(new Date().toISOString(), 'board', error.message); if (last) last = { ...last, stale: true }; };
    try {
      const refs = await lines('for-each-ref', '--format=%(refname:short)%09%(objectname)%09%(committerdate:unix)%09%(subject)', 'refs/heads');
      const key = refs.join('\n') + JSON.stringify([...await named()]);
      if (key === seen && last) { last = { ...last, at: new Date().toISOString(), stale: false }; return last; }
      reading ??= read(refs).then(cards => { seen = key; last = { cards, at: new Date().toISOString(), stale: false, quiet }; }, problem).finally(() => { reading = null; });
      if (!last) await reading; // Only the first look waits. After that the page shows the last one and gets the new one next time.
    } catch (error) { problem(error); }
    return last ?? { cards: [], at: null, stale: true, quiet };
  }
  async function name(branch, values) {
    if (!REF.test(branch)) throw Error('Name a branch.');
    await git('rev-parse', '--verify', `refs/heads/${branch}`).catch(() => { throw Error(`There is no branch named ${branch} in ${path.relative(project.root, repo) || 'this repository'}.`); });
    for (const [key, value] of Object.entries(values)) if (value !== undefined) {
      if (value) await git('config', '--local', `branch.${branch}.picks${key}`, value); else await git('config', '--local', '--unset', `branch.${branch}.picks${key}`).catch(() => {});
    }
  }
  return { board, name, settled: () => reading };
}
