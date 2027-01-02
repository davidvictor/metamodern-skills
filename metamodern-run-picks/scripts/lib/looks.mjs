/** Finished work the person was shown: whether they have looked at it, and telling the conversation that they liked it.
 * A comment marks a thing as looked at in the round's own save. "Looks good" is kept beside the rounds, in answers.json under `looked`,
 * so one tap never sends answers the person has not finished. It is never a go for anything.
 * `how` is good, comment, answered (it was on the page when they sent an answer to a question beside it), or cleared (the one clearing of an
 * old list, clear.mjs). The last two are never a sign that the person liked it. `was` is the older mark such a quiet one took the place of.
 * `removed` was taken off by the person, who didn't want to see it any more. It says nothing about whether they liked it, and nobody is told.
 * `open` was put back by hand. It waits for a look of its own, and no answer or clearing takes it along until its picture or round changes.
 *   answers.json   looked: { <question>: { print, at, how } }     rounds.<n>.prints: { <question>: print }
 *                  rounds.<n>.sentIn: { <question>: { seq, at } }, the submission that brought its comment as it is. `seq` is null while nobody was told.
 *   requests/<topic>/<round>/looks.json, private   { due, told: { <question>: print }, sends: [{ seq, good, back, was, message }] } */
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, lstat, mkdir, readFile, readdir, readlink, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pictureFile } from './routes.mjs';
import { answered, marksOf, picturesOf } from './rules.mjs';

const sha = data => createHash('sha256').update(data).digest('hex').slice(0, 16);
/** How long a tap waits, so an undo right after it means nobody was told. */
const HOLD = () => Number(process.env.PICKS_LOOK_HOLD) || 10_000;
const hashes = new Map();
/** What `work` gives, or `instead` when it fails or takes too long, such as with a drive that sleeps. */
export function within(ms, work, instead) {
  let timer;
  const late = new Promise(done => { timer = setTimeout(done, ms, instead); });
  return Promise.race([Promise.resolve(work).catch(() => instead), late]).finally(() => clearTimeout(timer));
}
export async function hashOf(file) {
  try {
    // A link can lead to another file of the same size and time.
    const { dev, ino, size, mtimeMs, ctimeMs } = await stat(file), key = [dev, ino, size, mtimeMs, ctimeMs].join(':'), was = hashes.get(file);
    if (was?.key === key) return was.hash;
    const hash = sha(await readFile(file));
    hashes.set(file, { key, hash });
    return hash;
  } catch { return null; }
}
/** Stands for one shown thing: the round it was added in and what its pictures show. New words, or the same picture saved again, change nothing.
 * A picture that can't be read, such as on a drive that isn't here, reads as "?", which never counts as new. */
export async function printOf(home, q) {
  const pictures = [...picturesOf(q).keys()], each = await Promise.all(pictures.map(img => { const file = pictureFile(home, img); return file && hashOf(file); }));
  return `${q.round ?? 1}.${each.includes(null) ? '?' : each.length ? sha(each.sort().join()) : '-'}`;
}
/** Whether a print names no picture. It is never saved, because it would fit every later version too. */
export const nameless = print => !/^\d+\.(-|[0-9a-f]{16})$/.test(print ?? '');
/** What is saved when someone takes a thing off the list while a picture of it can't be read. It holds only as long as that is so: `samePrint` fits it to "?",
 * and to no picture. Once every picture shows, whether the old one or another, the thing is on the list again. */
export const unseen = print => String(print).replace(/\..*$/, '.!');
export function samePrint(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const [one, was] = a.split('.'), [two, now] = b.split('.');
  return one === two && (was === now || was === '?' || now === '?');
}

/** The pictures of one shown thing that can't be opened here now, such as one that was never copied to this computer or is on a drive that isn't here. */
export async function lostOf(home, q) {
  const each = await Promise.all([...picturesOf(q).keys()].map(async img => { const file = pictureFile(home, img); return file && await access(file, constants.R_OK).then(() => true, () => false) ? null : img; }));
  return each.filter(Boolean);
}
/** Where drives show up. A test can name a folder of its own. */
const DRIVES = () => (process.env.PICKS_DRIVES ? [process.env.PICKS_DRIVES] : ['/Volumes', '/media', '/mnt', '/run/media']);
/** Whether a file can't be opened only because of its drive: it isn't connected, or doesn't answer or give it out. Then nothing is lost, and nobody has to do
 * anything. It follows the links by hand, because the end of one can't be asked for while the drive is away. */
export async function driveAway(file) {
  let at = path.resolve(file);
  for (let links = 0; links < 40; links++) {
    const drives = DRIVES().find(d => at.startsWith(d + path.sep)), parts = at.split(path.sep).slice(1);
    let here = path.sep, next = null, dev = null;
    for (const [i, part] of parts.entries()) {
      here = path.join(here, part);
      const found = await lstat(here).catch(error => error);
      if (found instanceof Error) {
        if (!drives) return false;
        if (!['ENOENT', 'ENOTDIR'].includes(found.code)) return true;
        // A folder can stay behind where a drive was, and some systems have one per person. Whatever is there without a drive is on the same one as the folder around it.
        return process.env.PICKS_DRIVES ? path.dirname(here) === drives : dev === null || dev === await lstat(drives).then(s => s.dev, () => dev);
      }
      dev = found.dev;
      if (found.isSymbolicLink()) { next = path.resolve(path.dirname(here), await readlink(here), ...parts.slice(i + 1)); break; }
    }
    if (!next) return !!drives && access(at, constants.R_OK).then(() => false, () => true);
    at = next;
  }
  return false;
}
/** The finished work in the round on the page now. */
export const looksNow = set => (set.questions ?? []).filter(q => q.kind === 'look' && !q.replacedBy && (q.round ?? 1) === (set.round ?? 1));
/** Everything that says someone looked at it, newest first, with the print it had then. */
/** A mark nobody made by looking: it takes a thing off the list and says nothing else. */
export const quiet = mark => ['cleared', 'answered', 'removed'].includes(mark?.how);
/** What they last said about it themselves, under a quiet mark or a hand that put it back. Version 0.10.0 cleared without writing that down, so
 * then it is unknown, and stays so under whatever covers it. */
export const own = mark => (mark?.how === 'cleared' && !('was' in mark) ? { how: 'unknown', at: mark.at } : quiet(mark) || mark?.how === 'open' ? mark.was ?? null : mark ?? null);
/** Whether they put this very version back by hand. */
export const putBack = (mark, print) => mark?.how === 'open' && samePrint(mark.print, print);
/** When they wrote a round's comment on this. The round's own time moves with every later answer in it. */
const wroteAt = (q, rd) => rd.sentIn?.[q.id]?.at ?? rd.savedAt;
export function marksFor(q, answers) {
  const mark = answers?.looked?.[q.id], said = Object.values(answers?.rounds ?? {}).filter(rd => answered(q, rd) && rd.prints?.[q.id]).map(rd => ({ print: rd.prints[q.id], at: wroteAt(q, rd), how: 'comment' }));
  return [...(mark && mark.how !== 'open' ? [mark] : []), ...(mark?.was?.print ? [mark.was] : []), ...said].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
export const lookedAt = (q, answers, print) => { const it = marksFor(q, answers).find(m => samePrint(m.print, print)); return it ? { at: it.at, how: it.how } : null; };
/** The last time the person looked at an earlier version of this, or null. Something cleared or sent with an answer was not looked at, but a comment from then was. */
export function lookedBefore(q, set, answers, print) {
  const rounds = Object.entries(answers?.rounds ?? {}), cleared = quiet(answers?.looked?.[q.id]) && !samePrint(answers.looked[q.id].print, print);
  const was = marksFor(q, answers).filter(m => !quiet(m) && !samePrint(m.print, print));
  // A comment from before prints were kept was on an earlier version when it's from an earlier round.
  for (const [r, rd] of rounds) if (answered(q, rd) && rd.savedAt && !rd.prints?.[q.id] && (Number(r) < (q.round ?? 1) || cleared)) was.push({ at: wroteAt(q, rd), how: 'comment' });
  // It may have had another id then.
  for (const old of (set.questions ?? []).filter(o => o.kind === 'look' && o.replacedBy === q.id)) {
    was.push(...marksFor(old, answers).filter(m => !quiet(m)));
    for (const [, rd] of rounds) if (answered(old, rd) && rd.savedAt) was.push({ at: wroteAt(old, rd), how: 'comment' });
  }
  const [last] = was.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return last ? { at: last.at, how: last.how } : null;
}
/** How many still wait for a look, and how many of those were looked at in an earlier version. `looks` is [{ q, marks, before }], so a list row can
 * keep it without the topic. Pictures are read only where there is a mark.
 * Nobody can judge a thing whose picture is missing. It counts under `missing` instead, and comes back by itself once every picture opens. */
export async function toLook(home, looks) {
  const each = await Promise.all(looks.map(async ({ q, marks, before }) => { const print = marks.length ? await printOf(home, q) : undefined; return marks.some(m => samePrint(m.print, print)) ? null : (await lostOf(home, q)).length ? { missing: true } : { again: !!before(print) }; }));
  const open = each.filter(e => e && !e.missing);
  return { look: open.length, lookAgain: open.filter(o => o.again).length, missing: each.filter(e => e?.missing).length || undefined };
}
/** What toLook needs from one topic. */
export const looksIn = (set, answers) => looksNow(set).map(q => ({ q, marks: marksFor(q, answers), before: print => lookedBefore(q, set, answers, print) }));
/** The finished work that leaves the list with an answer: what was on the page beside a question they answered, as it still is. `seen` is what
 * the page showed. Something looked at by itself, changed since, or not shown stays as it is. Nobody is told, and it never says they liked it. */
export async function sentWith(home, set, answers, saved, seen) {
  if (!seen || !(set.questions ?? []).some(q => q.kind !== 'look' && answered(q, saved))) return {};
  const marks = {}, at = new Date().toISOString();
  for (const q of looksNow(set)) {
    const print = await printOf(home, q), was = answers.looked?.[q.id], older = own(was);
    if (!nameless(print) && seen[q.id] === print && !putBack(was, print) && !lookedAt(q, answers, print)) marks[q.id] = { print, at, how: 'answered', ...(older && { was: older }) };
  }
  return marks;
}
const words = (q, rd) => JSON.stringify([rd?.notes?.[q.id] ?? '', rd?.marks?.[q.id] ?? []]);
/** The prints a round's comments were made on. One that did not change keeps the print it had. `seen` is what the page showed: a picture can be
 * replaced while someone writes, and then the comment is on the old one, so the thing stays on the list. */
export async function commentPrints(home, set, next, before, seen) {
  const prints = {};
  for (const q of (set.questions ?? []).filter(q => q.kind === 'look' && answered(q, next))) {
    const print = words(q, next) === words(q, before) ? before.prints?.[q.id] : !nameless(seen?.[q.id]) ? seen[q.id] : await printOf(home, q);
    if (!nameless(print)) prints[q.id] = print;
  }
  return prints;
}
/** Which submission brought each comment on finished work as it is now. A round is sent whole, so an older comment goes along with every later answer, and a
 * reply to that one is not about it. `before` is the round as it was last sent or saved in answers.json, and `next` the one that takes its place.
 * `sent` is false where no conversation is connected. `went` says that `before` left for its conversation. A failed send leaves `seq` null, so the next one brings it.
 * What nobody can tell, such as for a comment from before this was kept, is left out. It is never guessed.
 * `earlier` has the comments that were sent before and that another one took the place of, and `replaced` are the ones this answer adds. They stay, also when the last one is taken back. An entry with only these says nothing about the comment that is there now. */
export function broughtBy(set, next, before, { sent, went, replaced = [] }) {
  const out = {}, now = { seq: sent ? next.seq : null, at: next.savedAt };
  for (const q of (set.questions ?? []).filter(q => q.kind === 'look' && answered(q, next))) {
    const was = before?.sentIn?.[q.id]?.at ? before.sentIn[q.id] : undefined, same = words(q, next) === words(q, before) && next.prints?.[q.id] === before?.prints?.[q.id];
    if (!same || (sent && was?.seq === null)) { out[q.id] = now; continue; }
    if (was && (!sent || was.seq !== before.seq || before.seq === next.seq || went)) out[q.id] = was;
  }
  const earlier = Object.fromEntries(Object.entries(before?.sentIn ?? {}).filter(([, it]) => it.earlier?.length).map(([id, it]) => [id, it.earlier]));
  for (const one of replaced) {
    // A send that failed may have kept another part of the same message already. Both parts belong to it.
    const list = earlier[one.question] ?? [], had = list.find(it => it.seq === one.seq), there = new Set((had?.marks ?? []).map(m => JSON.stringify(m)));
    earlier[one.question] = had ? list.map(it => (it === had ? { ...had, notes: { ...had.notes, ...one.notes }, marks: [...had.marks, ...one.marks.filter(m => !there.has(JSON.stringify(m)))] } : it)) : [...list, one];
  }
  for (const [id, list] of Object.entries(earlier)) out[id] = { ...out[id], earlier: list };
  return out;
}
/** The same, when submission `seq` told nobody after all. */
export const broughtNone = (sentIn, seq) => Object.fromEntries(Object.entries(sentIn).map(([id, it]) => [id, it.at && it.seq === seq ? { ...it, seq: null } : it]));
/** What the person wrote about one thing: their notes, and their comments on its pictures. */
const wordsOn = (q, answers) => Object.keys(answers.rounds ?? {}).sort((a, b) => a - b).map(r => answers.rounds[r]).flatMap(rd => [rd.notes?.[q.id], ...marksOf(rd, q.id).map(m => m.text)]).filter(Boolean);
/** Every thing someone looked at in one topic, one row each, with what they wrote. A comment from before prints were kept counts too. */
export function lookRows(id, set, answers) {
  return (set.questions ?? []).filter(q => q.kind === 'look').flatMap(q => {
    const old = Object.entries(answers.rounds ?? {}).filter(([, rd]) => answered(q, rd) && rd.savedAt).map(([r, rd]) => ({ at: wroteAt(q, rd), how: 'comment', print: rd.prints?.[q.id], ...(Number.isSafeInteger(rd.sentIn?.[q.id]?.seq) && { saved: { round: Number(r), seq: rd.sentIn[q.id].seq, exact: true } }) }));
    const [last] = [...marksFor(q, answers).filter(m => m.how !== 'comment'), ...old].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return last ? [{ id, title: set.title ?? id, question: q.id, name: q.title, round: q.round ?? 1, at: last.at, how: last.how, words: wordsOn(q, answers), ...(last.print && !nameless(last.print) && { print: last.print }), ...(last.saved && { saved: last.saved }) }] : [];
  });
}

/** Tells the conversation that asked, once for everything tapped within the hold. It compares what the conversation was told with what is
 * marked now, so an undo in time sends nothing, and a later one says the thing is open again.
 * `inTopic(id, work)` runs work in the topic's own save queue and gives it { home, set, answers }, or null when the topic has gone.
 * `held(clock)` gives [{ id, round }] for every topic with finished work that is off the list because a picture is missing. */
export function tellerFor(project, delivery, inTopic, held = async () => []) {
  const requests = path.join(project.state, 'requests'), due = new Map(), owed = new Map();
  const fileOf = (id, round) => path.join(requests, id, String(round), 'looks.json');
  const read = async (id, round) => { try { return JSON.parse(await readFile(fileOf(id, round), 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
  const save = async (id, round, data) => { const file = fileOf(id, round); await mkdir(path.dirname(file), { recursive: true, mode: 0o700 }); await writeFile(file + '.tmp', JSON.stringify(data), { mode: 0o600 }); await rename(file + '.tmp', file); };
  const clock = () => new Date().toLocaleString('en-US', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  // A quiet mark is no news by itself. What they said before it still is: a liking it covers holds, and one taken back is still told.
  const liked = (answers, q) => { const mark = own(answers.looked?.[q.id]); return mark?.how === 'good' ? mark.print : null; };
  const differs = (kept, answers, q) => own(answers.looked?.[q.id])?.how !== 'unknown' && (kept?.told?.[q.id] ?? null) !== liked(answers, q);

  /** Something was tapped or undone. Call it in the topic's queue. */
  async function touch(id, round) {
    if (!await delivery.owned(id, round)) return;
    const at = Date.now() + HOLD();
    await save(id, round, { told: {}, sends: [], ...await read(id, round), due: at });
    due.set(id + '\n' + round, at);
  }
  /** Whether it still shows what they liked. One replaced since then waits for a new look, and nobody is told it looks good. */
  const stands = async (it, q) => { const print = liked(it.answers, q); return !print || samePrint(print, await printOf(it.home, q)); };
  function wording(set, good, back) {
    const name = q => `"${String(q.title ?? q.id).replace(/\s+/g, ' ').slice(0, 120)}"`, list = all => all.map(name).join(', ');
    return `${project.person} looked at finished work in "${set.title ?? ''}", in ${project.root}. `
      + (good.length ? `Looks good: ${list(good)}. That is about what the page showed at ${clock()}. Anything changed since needs a new look. ` : '') + (back.length ? `Open again, because ${project.person} took "Looks good" back: ${list(back)}. ` : '')
      + 'This is only a look, never a go: it approves no release, publishing, joining or sending, and answers no question. '
      + `There is nothing to record. Go on with what was already agreed. The Picks page sent this and cannot read a reply.`;
  }
  async function tellNow(id, round) {
    const key = id + '\n' + round, bring = async send => { owed.set(key, send.seq); await delivery.tell(id, round, send.seq, send.message); owed.delete(key); };
    const send = await inTopic(id, async it => {
      const kept = await read(id, round);
      // One that was written down and never handed over is worked out again too, because something may have changed since.
      const never = owed.get(key);
      if (!kept || (kept.due ? kept.due > Date.now() : !never)) return null;
      const { due: _, ...rest } = { ...kept, sends: [...kept.sends], told: { ...kept.told } };
      // News that still waits for the conversation is taken back and told as it is now. One being sent this moment is let through first.
      for (let old; (old = rest.sends.at(-1)); ) {
        const taken = old.seq === never || await delivery.withdraw(id, round, old.seq);
        if (taken === false) { due.set(key, Date.now() + 2000); return null; }
        if (!taken) break;
        rest.sends.pop();
        for (const [q, print] of Object.entries(old.was ?? {})) if (print) rest.told[q] = print; else delete rest.told[q];
      }
      const shown = [];
      for (const q of it?.set.questions ?? []) if (q.kind === 'look' && (q.round ?? 1) === round && differs(rest, it.answers, q) && await stands(it, q)) shown.push(q);
      const good = shown.filter(q => liked(it.answers, q)), back = shown.filter(q => !liked(it.answers, q));
      if (!shown.length) { await save(id, round, rest); owed.delete(key); return null; }
      const told = { ...rest.told };
      for (const q of good) told[q.id] = liked(it.answers, q);
      for (const q of back) delete told[q.id];
      const next = { seq: Math.max(Date.now() * 1000, (rest.sends.at(-1)?.seq ?? 0) + 1), good: good.map(q => q.id), back: back.map(q => q.id), was: Object.fromEntries(shown.map(q => [q.id, rest.told[q.id] ?? null])), message: wording(it.set, good, back) };
      // Written down first. One that was cut off right here is found and sent by the next server.
      await save(id, round, { ...rest, told, sends: [...rest.sends, next] });
      return next;
    });
    if (send) await bring(send);
  }
  const unsaid = new Map();
  /** What an earlier server left: taps still held, and a message written down and not sent. */
  let found = null;
  const resume = () => found ??= (async () => {
    for (const file of await readdir(requests, { recursive: true }).catch(() => [])) {
      const [, id, round] = /^([^/\\]+)[/\\](\d+)[/\\]looks\.json$/.exec(file) ?? [];
      const kept = id && await read(id, Number(round)).catch(() => null), last = kept?.sends.at(-1);
      if (kept?.due) due.set(id + '\n' + round, kept.due);
      for (const send of kept?.lost?.sends ?? []) if (!(await delivery.where(id, Number(round), send.seq)).delivery) unsaid.set(id + '\n' + round + '\n' + send.seq, { id, round: Number(round), send });
      if (last && !(await delivery.where(id, Number(round), last.seq)).delivery && await delivery.owned(id, Number(round))) { owed.set(id + '\n' + round, last.seq); if (!kept.due) due.set(id + '\n' + round, 0); }
    }
  })().catch(error => { found = null; console.error(new Date().toISOString(), 'looks', error.message); });
  /** The conversation hears once about finished work the person can't see because a picture is gone, after it has been so for a while. A drive that isn't
   * connected sets nothing off however long, and neither does a computer that slept: only time this server watched counts. What it said is written down
   * first, so it is never said twice. */
  const AFTER = () => Number(process.env.PICKS_LOST_AFTER) || 600_000, since = new Map();
  let watched = 0;
  /** One that could not be handed over goes at the next try, with the same number, so it never arrives twice. */
  async function say() {
    for (const [key, { id, round, send }] of [...unsaid]) try { await delivery.tell(id, round, send.seq, send.message); unsaid.delete(key); }
    catch (error) { console.error(new Date().toISOString(), 'looks', id, error.message); }
  }
  async function missed(clock) {
    const every = Math.min(60_000, AFTER() / 4);
    if (clock - watched < every) return;
    if (clock - watched > every * 4) since.clear();
    watched = clock;
    const seen = new Set();
    for (const { id, round } of await held(clock)) try {
      if (!await delivery.owned(id, round)) continue;
      const send = await inTopic(id, async it => {
        if (!it || (it.set.round ?? 1) !== round || it.set.done || it.set.parked) return null;
        const kept = await read(id, round) ?? { told: {}, sends: [] }, ready = [];
        for (const q of looksNow(it.set)) {
          const lost = await lostOf(it.home, q), away = await Promise.all(lost.map(img => { const file = pictureFile(it.home, img); return file && driveAway(file); })), files = lost.filter((_, i) => !away[i]), key = [id, round, q.id].join('\n');
          if (!files.length || lookedAt(q, it.answers, await printOf(it.home, q))) continue;
          seen.add(key); if (!since.has(key)) since.set(key, clock);
          if (clock - since.get(key) >= AFTER() && !kept.lost?.told.includes(q.id)) ready.push({ q, files });
        }
        if (!ready.length) return null;
        const next = { seq: Math.max(Date.now() * 1000, (kept.sends.at(-1)?.seq ?? 0) + 1, (kept.lost?.sends.at(-1)?.seq ?? 0) + 1), message: lostWords(it.set, ready) };
        await save(id, round, { ...kept, lost: { told: [...kept.lost?.told ?? [], ...ready.map(r => r.q.id)], sends: [...kept.lost?.sends ?? [], next] } });
        return next;
      });
      if (send) unsaid.set(id + '\n' + round + '\n' + send.seq, { id, round, send });
    } catch (error) { console.error(new Date().toISOString(), 'looks', id, error.message); }
    for (const key of since.keys()) if (!seen.has(key)) since.delete(key);
    await say();
  }
  const lostWords = (set, all) => `${project.person} can't see finished work you showed in "${set.title ?? ''}", in ${project.root}, because a picture of it can't be opened on this computer: `
    + all.map(({ q, files }) => `"${String(q.title ?? q.id).replace(/\s+/g, ' ').slice(0, 120)}" (${files.slice(0, 4).join(', ')}${files.length > 4 ? ` and ${files.length - 4} more` : ''})`).join('; ')
    + `. Picks keeps it off ${project.person}'s list until every picture of it opens, and then it is back by itself. Put the file where it was, or show the work again in a new round. `
    + 'This is no answer and no "Looks good", and there is nothing to record. You hear this once. The Picks page sent this and cannot read a reply.';
  let busy = false;
  async function beat(clock = Date.now()) {
    if (busy) return;
    busy = true;
    try {
      await resume();
      for (const [key, at] of [...due]) if (at <= clock) {
        const [id, round] = key.split('\n');
        due.delete(key);
        await tellNow(id, Number(round)).catch(error => { due.set(key, clock + 5000); console.error(new Date().toISOString(), 'looks', id, error.message); });
      }
      await missed(clock);
    } finally { busy = false; }
  }
  /** Where the message about one thing is: soon, sent, waiting, unconfirmed, or null when there is nothing to tell or nobody to tell it to. */
  async function telling(id, round, q, answers, kept) {
    kept ??= await read(id, round);
    if (!kept || quiet(answers.looked?.[q.id])) return null;
    if (kept.due && differs(kept, answers, q)) return kept.due + 10_000 > Date.now() ? 'soon' : 'waiting';
    const last = kept.sends.findLast(s => s.good.includes(q.id) || s.back.includes(q.id));
    if (!last) return null;
    const { delivery: at } = await delivery.where(id, round, last.seq);
    return at === 'unconfirmed' ? at : ['sent', 'steered', 'queued', 'recorded'].includes(at) ? 'sent' : 'waiting';
  }
  const told = async (id, round, q) => !!(await read(id, round))?.told?.[q.id];
  /** The person asked to look again for a message nobody can confirm. One that told of several things is repeated only while all of it still holds.
   * Otherwise only what still holds is told again. */
  async function again(id, round, q) {
    const next = await inTopic(id, async it => {
      const kept = await read(id, round), about = (s, id) => s.good.includes(id) || s.back.includes(id), newest = one => kept.sends.findLast(s => about(s, one)), last = kept && newest(q.id);
      if (!last || !it) return null;
      const all = [...last.good, ...last.back], asked = one => it.set.questions.find(x => x.id === one);
      const holds = [];
      for (const one of all) if (asked(one) && newest(one) === last && !differs(kept, it.answers, asked(one)) && await stands(it, asked(one))) holds.push(one);
      if (holds.length === all.length) return last;
      if (!holds.includes(q.id) || (await delivery.where(id, round, last.seq)).delivery !== 'unconfirmed') return null;
      await delivery.withdraw(id, round, last.seq);
      // As if it was never told, so it goes the one way everything goes, in order with whatever else still waits.
      const told = { ...kept.told };
      for (const one of holds) if (last.good.includes(one)) delete told[one]; else told[one] = 'heard';
      await save(id, round, { ...kept, told, due: Date.now() });
      return { due: true };
    });
    if (next?.due) return tellNow(id, round).catch(error => { due.set(id + '\n' + round, Date.now()); console.error(new Date().toISOString(), 'looks', id, error.message); });
    if (next) await delivery.tell(id, round, next.seq, next.message, { again: true });
  }
  return { touch, beat, telling, told, again };
}
