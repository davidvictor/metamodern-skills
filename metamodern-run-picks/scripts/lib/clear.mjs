/** Clears finished work the person has already dealt with from "To look at", once, for a project that kept a long list from before "Looks good".
 * It marks a thing as cleared, never as liked. No conversation is told, and nothing is deleted. It writes a list first, and the list undoes it.
 * It clears a thing the person commented on. One that was already there, with the same pictures, in a round they sent answers for goes only when
 * the agent says those answers were given on the Picks page: another app may never have shown it, and nothing on disk tells the two apart.
 * Whatever it can't be sure of stays, with the reason. */
import { mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { exclusive } from './history.mjs';
import { looksNow, lookedAt, own, printOf, nameless, putBack } from './looks.mjs';
import { findTopics } from './project.mjs';
import { pictureFile } from './routes.mjs';
import { answered, canceledAt, hasFeedback, picturesOf, roundKey } from './rules.mjs';

const read = async (file, empty) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return empty; throw error; } };
const save = async (file, data, mode) => { await writeFile(file + '.tmp', JSON.stringify(data, null, 2) + '\n', { mode }); await rename(file + '.tmp', file); };
const shown = q => JSON.stringify([[...picturesOf(q).keys()].sort(), q.items ?? []]);

/** What the person sent in one round, newest first: when, and the questions that were on the page. */
async function sentIn(project, id, round) {
  const folder = path.join(project.state, 'requests', id, String(round)), files = await readdir(folder).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  const went = files.filter(f => /^\d+\.json$/.test(f) && files.some(other => other.startsWith(f.slice(0, -4)) && /\.(sent|recorded|steered|queued|unconfirmed)\.json$/.test(other)));
  const all = await Promise.all(went.map(async f => { const { answers, questions } = await read(path.join(folder, f)); return { at: Date.parse(answers?.savedAt), questions: questions ?? [] }; }));
  return all.filter(s => s.at).sort((a, b) => b.at - a.at);
}
/** Why one thing can go, or why it stays. */
async function verdict(home, q, answers, sent, round, print, here) {
  if (nameless(print)) return { keep: 'unsure: a picture could not be read' };
  const said = Object.values(answers.rounds ?? {}).filter(rd => answered(q, rd));
  // Whatever reaches this was not looked at as it is now, so a comment that names its picture was on an earlier one.
  if (said.some(rd => rd.prints?.[q.id])) return { keep: 'changed since their comment' };
  if (said.length) return { clear: 'commented on' };
  if (!sent.length) return { keep: hasFeedback(answers.rounds?.[round]) ? 'unsure: answers are saved, with no record of what was on the page' : 'nothing answered in this round' };
  const with_ = sent.filter(s => s.questions.some(old => old.id === q.id));
  if (!with_.length) return { keep: 'added after the answer' };
  const same = with_.filter(s => shown(s.questions.find(old => old.id === q.id)) === shown(q));
  if (!same.length) return { keep: 'changed after the answer' };
  const times = await Promise.all([...picturesOf(q).keys()].map(async img => { const file = pictureFile(home, img); return file ? stat(file).then(s => s.mtimeMs, () => null) : null; }));
  if (times.includes(null)) return { keep: 'unsure: a picture could not be read' };
  if (!times.every(at => at <= same[0].at)) return { keep: 'its picture was saved after the answer' };
  return here ? { clear: 'there when they answered' } : { keep: 'unsure: there when they answered, with no record of whether they saw it' };
}
async function plan(project, { id, home, dir }, here) {
  const set = await read(path.join(dir, 'questions.json')), answers = await read(path.join(dir, 'answers.json'), { rounds: {} }), round = set.round ?? 1;
  if (set.done || set.parked || canceledAt(answers, roundKey(round))) return null;
  const saved = answers.rounds?.[round], sent = await sentIn(project, id, round), items = [];
  // An older round kept no copy of its page. When the questions were last written before the answer was saved, they are that page.
  if (!sent.length && saved?.savedAt && hasFeedback(saved) && (await stat(path.join(dir, 'questions.json'))).mtimeMs <= Date.parse(saved.savedAt)) sent.push({ at: Date.parse(saved.savedAt), questions: set.questions });
  for (const q of looksNow(set)) {
    const print = await printOf(home, q);
    if (!lookedAt(q, answers, print)) items.push({ question: q.id, title: q.title, print, ...putBack(answers.looked?.[q.id], print) ? { keep: 'put back by hand' } : await verdict(home, q, answers, sent, round, print, here) });
  }
  return items.length ? { id, title: set.title ?? id, answers, items } : null;
}
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

export async function clearLooks(project, { write = false, only, here = false } = {}) {
  const topics = [...findTopics(project).topics.values()].filter(t => !only || t.id === only), found = [], unread = [], at = new Date().toISOString();
  for (const topic of topics) try { const it = await plan(project, topic, here); if (it) found.push({ topic, ...it }); } catch (error) { unread.push(`${topic.id}: ${error.message}`); }
  const go = found.map(t => ({ ...t, items: t.items.filter(i => i.clear) })).filter(t => t.items.length), stay = found.map(t => ({ ...t, items: t.items.filter(i => i.keep) })).filter(t => t.items.length);
  const total = list => list.reduce((n, t) => n + t.items.length, 0), lines = (list, why) => list.flatMap(t => [`${t.title} (${t.id})`, ...t.items.map(i => `  - ${i.title}: ${i[why]}`)]);
  console.log([`${write ? 'Clearing' : 'Would clear'} ${count(total(go), 'finished thing')} in ${count(go.length, 'topic')}.`, ...lines(go, 'clear'), '', `${total(stay)} left to look at in ${count(stay.length, 'topic')}.`, ...lines(stay, 'keep'),
    ...(unread.length ? ['', 'Could not be read, so nothing there changes:', ...unread.map(u => '  - ' + u)] : [])].join('\n'));
  const unsure = stay.flatMap(t => t.items).filter(i => i.keep.startsWith('unsure')).length;
  if (unsure) console.log(`\n${unsure} of those stay because Picks can't tell.`);
  if (!here && stay.some(t => t.items.some(i => /whether they saw it/.test(i.keep)))) console.log('Add --answered-here only when you know they gave those answers on the Picks page, not in another app.');
  if (!write) { console.log('\nNothing has changed. Add --write to clear them.'); return { go, stay, unsure }; }
  if (!go.length) return { go, stay, unsure };
  const folder = path.join(project.state, 'cleared'), list = path.join(folder, at.replace(/[:.]/g, '-') + '.json');
  await mkdir(folder, { recursive: true, mode: 0o700 });
  // The list comes first, so whatever was marked can be undone, also after a stop halfway.
  await save(list, { at, topics: Object.fromEntries(go.map(t => [t.id, t.items.map(({ question, title, print, clear }) => ({ question, title, print, why: clear, ...(t.answers.looked?.[question] && { was: t.answers.looked[question] }) }))])) }, 0o600);
  // Said now, so it is there also when something stops this halfway.
  console.log(`\nTo undo it: picks clear-looks --undo="${list}"`);
  let done = 0;
  for (const { topic } of go) await exclusive(topic.dir, async () => {
    // Looked at again here: the person or an agent may have been quicker.
    const now = await plan(project, topic, here), clear = now?.items.filter(i => i.clear) ?? [], listed = go.find(t => t.topic === topic).items;
    const mark = clear.filter(i => listed.some(l => l.question === i.question && l.print === i.print) && isDeepStrictEqual(now.answers.looked?.[i.question], go.find(t => t.topic === topic).answers.looked?.[i.question]));
    if (!mark.length) return;
    done += mark.length;
    await save(path.join(topic.dir, 'answers.json'), { ...now.answers, looked: { ...now.answers.looked, ...Object.fromEntries(mark.map(i => [i.question, { print: i.print, at, how: 'cleared', was: own(now.answers.looked?.[i.question]) }])) } }, 0o600);
  });
  console.log(`\nCleared ${done}. Nobody was told.`);
  return { go, stay, unsure, list };
}

/** Takes back only what that list marked. A tap or a comment since then stays. */
export async function undoClear(project, file) {
  const { at, topics } = JSON.parse(await readFile(file, 'utf8')), here = findTopics(project).topics;
  let back = 0;
  for (const [id, items] of Object.entries(topics)) {
    const topic = here.get(id);
    if (!topic) { console.log(`${id} is no longer here.`); continue; }
    await exclusive(topic.dir, async () => {
      const answers = await read(path.join(topic.dir, 'answers.json'), { rounds: {} }), { looked = {}, ...rest } = answers;
      const mine = items.filter(i => looked[i.question]?.how === 'cleared' && looked[i.question].at === at);
      if (!mine.length) return;
      back += mine.length;
      // Something liked in an earlier version gets that mark back.
      const left = { ...looked };
      for (const { question, was } of mine) if (was) left[question] = was; else delete left[question];
      await save(path.join(topic.dir, 'answers.json'), { ...rest, ...(Object.keys(left).length && { looked: left }) }, 0o600);
    });
  }
  console.log(`Put back ${back}. Nobody was told.`);
  return back;
}
