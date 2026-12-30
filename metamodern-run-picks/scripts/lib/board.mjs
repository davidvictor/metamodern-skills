/** Where the work is, read from Git and from Picks. Nobody moves a card, and this changes nothing.
 *   Drawing    the branch is not on main
 *   With you   its topic waits for the person
 *   Joining    the person said it looks right, and main does not have it yet
 *   On main    main has all of its work, also as copies of its commits, or when its last commit was only a merge
 * What reached main is finished, and stays in the list after its branch is gone. When main has a copy on a server, it counts once it is there.
 * A branch whose work is all inside another open one is part of it, and goes in with it. That is not waiting. A branch waits only when
 * someone says so with `picks branch <name> --waits <other>`. On hold and finished are said too, with `--state`. So is `out`, for work that
 * went into main and was taken out again: main still has its commits, and only a person knows it isn't there. They count for the
 * commit they were said about, so a branch that moves again is moving again, and nobody has to remember to say it. */
import { execFile } from 'node:child_process';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { again, finishedFor } from './finished.mjs';
import { readJSON } from './home.mjs';
import { insideOf } from './project.mjs';
import { promisify } from 'node:util';

const run = promisify(execFile);
const REF = /^[\w][\w./-]*$/;
export const STATES = ['hold', 'finished', 'out'];

async function inBatches(items, size, work) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...await Promise.all(items.slice(i, i + size).map(work)));
  return out;
}

export function boardFor(project) {
  const settings = project.board;
  if (!settings) return null;
  const { repo, main, small, quiet, tools, joins } = settings, finished = finishedFor(project);
  const git = async (...args) => (await run('git', ['-C', repo, '--no-optional-locks', ...args], { maxBuffer: 1 << 28, timeout: 60_000 })).stdout.trim();
  const lines = async (...args) => (await git(...args)).split('\n').filter(Boolean);

  /** Titles and areas live with the branch in Git's own settings. They leave with it, and two managers never edit one file. */
  async function named() {
    const all = new Map();
    for (const line of await lines('config', '--local', '--get-regexp', '^branch\\..*\\.picks(title|area|waits|part|state|why)$').catch(() => [])) {
      const [, name, key, value] = /^branch\.(.+)\.picks(title|area|waits|part|state|why) (.*)$/.exec(line) ?? [];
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
          const [joined, tree] = await Promise.all([run('git', ['-C', repo, 'merge-tree', '--write-tree', into, hash], { env, maxBuffer: 1 << 28, timeout: 60_000 }).then(r => r.stdout.trim(), () => ''), trees.get(into)]);
          if (joined && joined === tree) return true;
          if (!(await lines('cherry', into, hash)).every(l => l.startsWith('-'))) return false; // This never lists merges, so they are looked at next.
          for (const merge of await lines('rev-list', '--merges', `${into}..${hash}`)) // Settling a conflict is not new work. A change where nothing clashed is.
            if (await run('git', ['-C', repo, 'show', '--remerge-diff', '--format=', merge], { env, maxBuffer: 1 << 28, timeout: 60_000 }).then(r => r.stdout.split(/^diff --git /m).slice(1).some(file => !/^remerge CONFLICT/m.test(file)), () => true)) return false;
          return true;
        };
        if (!known.has(key)) known.set(key, was.get(key) ?? look());
        return known.get(key);
      });
    } catch (error) { known = new Map(); throw error; } finally { await rm(trial, { recursive: true, force: true }); }
  }
  async function readWith(refs, hasAll) {
    const branches = refs.map(line => { const [name, hash, time, tip] = line.split('\t'); return { name, hash, time: Number(time) * 1000, tip }; }).filter(b => b.name !== main);
    const names = await named(), here = await git('rev-parse', main), top = await published(), chain = await line(top), own = new Set(chain.map(([hash]) => hash));
    const cards = await inBatches(branches, 8, async b => {
      const said = names.get(b.name) ?? {}, [word, at] = (said.state ?? '').split(' '), state = STATES.includes(word) && at === b.hash ? word : null;
      const joined = state !== 'out' && (!await git('rev-list', '-1', `${top}..${b.name}`) || await hasAll(top, b.hash));
      const landed = !joined && state !== 'out' && here !== top && (!await git('rev-list', '-1', `${main}..${b.name}`) || await hasAll(here, b.hash));
      const [files, inside] = joined ? [[], []] : await Promise.all([lines('diff', '--name-only', `${main}...${b.name}`), lines('for-each-ref', '--format=%(refname:short)', '--merged', b.hash, 'refs/heads')]);
      return { ...b, said, joined, fresh: joined && own.has(b.hash), landed, files: files.length, paths: new Set(files), inside: new Set(inside), state: joined || state === 'out' ? null : state, out: state === 'out' };
    });
    const open = cards.filter(c => !c.joined), moving = open.filter(c => !c.state);
    // Two branches at the same commit hold each other. The one with a title keeps the other, so there is never a circle.
    const first = (a, b) => (!!b.said.title - !!a.said.title || (a.name < b.name ? -1 : 1)) < 0;
    const holds = (a, b) => a !== b && !b.out && a.inside.has(b.name) && (a.hash !== b.hash || first(a, b));
    const size = new Map(moving.map(a => [a, moving.filter(b => holds(a, b)).length]));
    const alone = moving.filter(a => !a.out && !moving.some(o => holds(o, a))).sort((a, b) => size.get(b) - size.get(a) || b.files - a.files || b.time - a.time || (a.name < b.name ? -1 : 1));
    // A branch can also be in a bigger one as copies. Looking only at the ones before it means there is never a circle.
    const could = (a, b) => size.get(a) || [...b.paths].every(p => a.paths.has(p));
    const up = new Map();
    await inBatches(alone, 8, async b => { for (const a of alone.slice(0, alone.indexOf(b))) if (could(a, b) && await hasAll(a.hash, b.hash)) { up.set(b, a); break; } });
    const groupOf = c => { if (c.out) return null; let x = alone.includes(c) ? c : alone.find(a => holds(a, c)); while (up.has(x)) x = up.get(x); return x === c ? null : x?.name ?? null; };
    await note(cards, chain);
    return cards.map(c => {
      const { said } = c, waits = c.joined ? [] : (said.waits ?? '').split(',').map(s => s.trim()).filter(n => !c.inside.has(n) && open.some(o => o.name === n)); // It ends when main or this branch has the other one.
      return { branch: c.name, title: said.title ?? c.name.replace(/^(?:[\w-]+\/)/, '').replace(/[-_]/g, ' ').replace(/^./, l => l.toUpperCase()), named: !!said.title, area: said.area ?? null,
        part: said.part ?? null, tools: tools.includes(said.area), joined: c.joined, fresh: c.fresh, landed: c.landed, state: c.state, why: c.state ? said.why ?? null : null, inside: moving.includes(c) ? groupOf(c) : null,
        files: c.files, small: !c.joined && c.files <= small, changed: new Date(c.time).toISOString(), waits };
    });
  }

  /** The commit people can get: main where it was last pushed, or main itself when it is only here. */
  const published = () => git('rev-parse', '--verify', '-q', `${main}@{upstream}`).catch(() => git('rev-parse', main));
  const RECENT = 2000, line = async (top, n = RECENT) => (await lines('log', '--first-parent', '-n', String(n), '--format=%H %ct', top)).map(l => l.split(' ')); // Newest first.
  /** When main got a commit. Git remembers each push for a while, so that is the first place to look. For older work it is the day of the oldest
   * commit of main itself that has it. */
  async function landedAt(hash, chain) {
    const pushes = (await lines('reflog', 'show', '--date=unix', '--format=%H %gd', `${main}@{upstream}`).catch(() => [])).map(l => [l.slice(0, 40), /@\{(\d+)/.exec(l)?.[1]]).filter(p => p[1]);
    const pushed = await firstWith(hash, pushes);
    if (pushed && pushed !== pushes.at(-1)) return new Date(Number(pushed[1]) * 1000).toISOString();
    let first = await firstWith(hash, chain);
    if (first && first === chain.at(-1) && chain.length === RECENT) first = await firstWith(hash, await line(chain[0][0], -1)); // Older than what was read.
    return first && new Date(Number(first[1]) * 1000).toISOString();
  }
  async function firstWith(hash, chain) {
    const has = i => git('merge-base', '--is-ancestor', hash, chain[i][0]).then(() => true, () => false);
    if (!chain.length || !await has(0)) return null;
    let low = 0, high = chain.length - 1; // `low` has it. Find the last one that does.
    while (low < high) { const mid = Math.ceil((low + high) / 2); if (await has(mid)) low = mid; else high = mid - 1; }
    return chain[low];
  }
  /** Writes down each titled branch that reached main. One that sits on main's own line may be new, with nothing in it yet, so that one counts
   * only when it was seen open before. */
  async function note(cards, chain) {
    const known = await finished.read(), titled = cards.filter(c => c.said.title && c.said.area), found = [];
    // A name can be used again for other work: it was open after its line was written, and has another title now.
    const id = c => { const was = known.items[c.name]; return was && known.open.includes(c.name) && was.commit !== c.hash && was.title !== c.said.title ? again(c.name, c.hash) : c.name; };
    for (const c of titled.filter(c => c.joined && !(id(c) in known.items) && c.said.area !== joins)) {
      if ((await named()).get(c.name)?.state === 'out ' + c.hash) continue; // Said while this was being read.
      if (c.fresh && !known.open.includes(c.name)) continue;
      const at = await landedAt(c.hash, chain);
      found.push({ id: id(c), title: c.said.title, area: c.said.area, at: at ?? new Date(Number(chain[0][1]) * 1000).toISOString(), ...(at && { commit: c.hash }) });
    }
    await finished.note(found, titled.filter(c => !c.joined).map(c => c.name).sort());
  }
  /** Newest first. A line with a commit shows only while main has that commit. */
  const checked = new Map();
  async function finishedList() {
    const { items } = await finished.read(), top = await published(), order = Object.keys(items), out = [];
    await inBatches(Object.entries(items).filter(([, i]) => i), 8, async ([id, i]) => {
      const key = `${i.commit} ${top}`; if (i.commit && !checked.has(key)) checked.set(key, await git('merge-base', '--is-ancestor', i.commit, top).then(() => true, () => false));
      if (!i.commit || checked.get(key)) out.push({ id, ...i, tools: tools.includes(i.area) });
    });
    return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || order.indexOf(a.id) - order.indexOf(b.id)); // One push can finish many. They keep their places.
  }

  let last = null, seen = '', reading = null;
  /** The last good reading stays, with when it is from, while a new one is made or when Git cannot be read. */
  async function board() {
    const problem = error => { console.error(new Date().toISOString(), 'board', error.message); if (last) last = { ...last, stale: true }; };
    try {
      const refs = await lines('for-each-ref', '--format=%(refname:short)%09%(objectname)%09%(committerdate:unix)%09%(subject)', 'refs/heads');
      const key = refs.join('\n') + await published() + JSON.stringify([...await named()]);
      if (key === seen && last) { last = { ...last, finished: await finishedList(), at: new Date().toISOString(), stale: false }; return last; }
      reading ??= read(refs).then(async cards => { const list = await finishedList(); seen = key; last = { cards, finished: list, at: new Date().toISOString(), stale: false, quiet, tools }; }).catch(problem).finally(() => { reading = null; });
      if (!last) await reading; // Only the first look waits. After that the page shows the last one and gets the new one next time.
    } catch (error) { problem(error); }
    return last ?? { cards: [], finished: [], at: null, stale: true, quiet, tools };
  }
  async function name(branch, values) {
    if (!REF.test(branch)) throw Error('Name a branch.');
    if (values.state && ![...STATES, 'moving'].includes(values.state)) throw Error('--state is hold, finished, out or moving.');
    const hash = await git('rev-parse', '--verify', `refs/heads/${branch}`).catch(() => { throw Error(`There is no branch named ${branch} in ${path.relative(project.root, repo) || 'this repository'}.`); });
    if (values.state) values = { ...values, state: values.state === 'moving' ? '' : `${values.state} ${hash}` };
    for (const [key, value] of Object.entries(values)) if (value !== undefined) {
      if (value) await git('config', '--local', `branch.${branch}.picks${key}`, value); else await git('config', '--local', '--unset', `branch.${branch}.picks${key}`).catch(() => {});
    }
    if (values.state?.startsWith('out ')) await finished.forget(branch, hash);
  }
  /** Names something finished that has no branch any more, or corrects a line. The day comes from the commit when it is not said. */
  async function done(id, values) {
    const commit = values.commit && await git('rev-parse', '--verify', `${values.commit}^{commit}`).catch(() => { throw Error(`There is no commit ${values.commit}.`); });
    const landed = commit && await landedAt(commit, await line(await published())), at = values.at ?? landed;
    if (commit && !landed) throw Error(`${values.commit} is not on ${main} yet, or not pushed.`);
    if (values.picture) insideOf(project.root, values.picture, 'A picture');
    await finished.put(id, { ...values, ...(commit && { commit }), ...(at && { at }) });
  }
  /** The picture of a finished line, as the file it really is. A link can lead only to somewhere else in the project, or into the folder the
   * person moved pictures to. */
  async function picture(id) {
    const { items } = await finished.read(), shown = Object.hasOwn(items, id) && items[id]?.picture;
    if (!shown) return null;
    const { pictures } = await readJSON(path.join(project.state, 'phone.json'), {}), real = await realpath(insideOf(project.root, shown, 'A picture')).catch(() => null);
    for (const folder of [project.root, pictures]) if (real && folder && real.startsWith(await realpath(folder).catch(() => folder) + path.sep)) return real;
    return null;
  }
  return { board, name, done, picture, drop: finished.drop, settled: () => reading };
}
