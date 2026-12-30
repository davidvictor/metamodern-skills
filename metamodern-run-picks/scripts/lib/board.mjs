/** Where the work is, read from Git and from Picks. Nobody moves a card, and this changes nothing.
 *   Drawing    the branch is not on main
 *   With you   its topic waits for the person
 *   Joining    the person said it looks right, and main does not have it yet
 *   On main    main has all of its work, also as copies of its commits, or when its last commit was only a merge
 * A branch whose work is all inside another open one is part of it, and goes in with it. That is not waiting. A branch waits only when
 * someone says so with `picks branch <name> --waits <other>`. On hold and finished are said too, with `--state`. They count for the
 * commit they were said about, so a branch that moves again is moving again, and nobody has to remember to say it. */
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const REF = /^[\w][\w./-]*$/;
export const STATES = ['hold', 'finished'];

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
    for (const line of await lines('config', '--local', '--get-regexp', '^branch\\..*\\.picks(title|area|waits|part|state)$').catch(() => [])) {
      const [, name, key, value] = /^branch\.(.+)\.picks(title|area|waits|part|state) (.*)$/.exec(line) ?? [];
      if (name) all.set(name, { ...all.get(name), [key]: value });
    }
    return all;
  }

  /** Whether `into` already has all of a branch's work: joining it would change nothing, or each of its commits is there as a copy.
   * The answer for two commits never changes, so it is kept while both are still branches.
   * Git writes the files of a trial join, so they go to a folder of their own and never to the repository. */
  let known = new Map();
  async function read(refs) {
    const trial = await mkdtemp(path.join(os.tmpdir(), 'picks-board-')), was = known, trees = new Map(); known = new Map();
    try {
      const env = { ...process.env, GIT_OBJECT_DIRECTORY: trial, GIT_ALTERNATE_OBJECT_DIRECTORIES: await git('rev-parse', '--path-format=absolute', '--git-path', 'objects') };
      return await readWith(refs, (into, hash) => {
        const key = into + ' ' + hash, look = async () => {
          if (!trees.has(into)) trees.set(into, git('rev-parse', `${into}^{tree}`));
          const joined = await run('git', ['-C', repo, 'merge-tree', '--write-tree', into, hash], { env, maxBuffer: 1 << 28, timeout: 60_000 }).then(r => r.stdout.trim(), () => '');
          if (joined && joined === await trees.get(into)) return true;
          return (await lines('cherry', into, hash)).every(l => l.startsWith('-')); // With only merges left there is nothing to list.
        };
        if (!known.has(key)) known.set(key, was.get(key) ?? look());
        return known.get(key);
      });
    } catch (error) { known = new Map(); throw error; } finally { await rm(trial, { recursive: true, force: true }); }
  }
  async function readWith(refs, hasAll) {
    const branches = refs.map(line => { const [name, hash, time, tip] = line.split('\t'); return { name, hash, time: Number(time) * 1000, tip }; }).filter(b => b.name !== main);
    const names = await named(), top = await git('rev-parse', main);
    const cards = await inBatches(branches, 8, async b => {
      const joined = !await git('rev-list', '-1', `${main}..${b.name}`) || await hasAll(top, b.hash);
      const [files, inside] = joined ? [[], []] : await Promise.all([lines('diff', '--name-only', `${main}...${b.name}`), lines('for-each-ref', '--format=%(refname:short)', '--merged', b.hash, 'refs/heads')]);
      const said = names.get(b.name) ?? {}, [state, at] = (said.state ?? '').split(' ');
      return { ...b, said, joined, files: files.length, inside: new Set(inside), state: !joined && STATES.includes(state) && at === b.hash ? state : null };
    });
    const open = cards.filter(c => !c.joined), moving = open.filter(c => !c.state);
    // Two branches at the same commit hold each other. The one with a title keeps the other, so there is never a circle.
    const first = (a, b) => (!!b.said.title - !!a.said.title || (a.name < b.name ? -1 : 1)) < 0;
    const holds = (a, b) => a !== b && a.inside.has(b.name) && (a.hash !== b.hash || first(a, b));
    const size = new Map(moving.map(a => [a, moving.filter(b => holds(a, b)).length]));
    const alone = moving.filter(a => !moving.some(o => holds(o, a))).sort((a, b) => size.get(b) - size.get(a) || b.time - a.time || (a.name < b.name ? -1 : 1));
    // A branch can also be in a bigger group as copies. Looking only at the ones before it means there is never a circle.
    const up = new Map();
    await inBatches(alone, 8, async b => { for (const a of alone.slice(0, alone.indexOf(b))) if (size.get(a) && await hasAll(a.hash, b.hash)) { up.set(b, a); break; } });
    const groupOf = c => { let x = alone.includes(c) ? c : alone.find(a => holds(a, c)); while (up.has(x)) x = up.get(x); return x === c ? null : x?.name ?? null; };
    return cards.map(c => {
      const { said } = c, waits = c.joined ? [] : (said.waits ?? '').split(',').map(s => s.trim()).filter(n => !c.inside.has(n) && open.some(o => o.name === n)); // It ends when main or this branch has the other one.
      return { branch: c.name, title: said.title ?? c.name.replace(/^(?:[\w-]+\/)/, '').replace(/[-_]/g, ' ').replace(/^./, l => l.toUpperCase()), named: !!said.title, area: said.area ?? null,
        part: said.part ?? null, joined: c.joined, state: c.state, inside: moving.includes(c) ? groupOf(c) : null,
        files: c.files, small: !c.joined && c.files <= small, changed: new Date(c.time).toISOString(), waits };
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
    if (values.state && ![...STATES, 'moving'].includes(values.state)) throw Error('--state is hold, finished or moving.');
    const hash = await git('rev-parse', '--verify', `refs/heads/${branch}`).catch(() => { throw Error(`There is no branch named ${branch} in ${path.relative(project.root, repo) || 'this repository'}.`); });
    if (values.state) values = { ...values, state: values.state === 'moving' ? '' : `${values.state} ${hash}` };
    for (const [key, value] of Object.entries(values)) if (value !== undefined) {
      if (value) await git('config', '--local', `branch.${branch}.picks${key}`, value); else await git('config', '--local', '--unset', `branch.${branch}.picks${key}`).catch(() => {});
    }
  }
  return { board, name, settled: () => reading };
}
