/** The picks pages for one project, under /picks.
 *   questions.json   what is asked, written by the agent (references/questions.md)
 *   answers.json     what was answered, by round, written only by this server
 *   picks.md         the readable record (record.mjs)
 *   history/         earlier settled rounds, loaded on demand
 * Pages:  /picks                      every topic, with what is still open
 *         /picks/<topic>              one topic. Its link stays the same in every round
 *         /picks/_app/<file>          the built page (assets/page)
 *         /picks/_theme.js, _brand.css  Light and Dark, and the project's colors
 *         /picks/_fonts/<file>        a font the project names in theme.fonts, and no other file
 * Calls:  GET  _list, <topic>/data, <topic>/history, <topic>/stamp, <topic>/files/<picture>[?w=320|1280][&still=1][&for=phone]
 *              <topic>/play/<question>[?for=phone]   a question's prototype, as a download (play.mjs)
 *              <topic>/app           where else the person can answer it now, or why only here (app-link.mjs)
 *              <topic>/round/<round>[?seq=|?canceled=]   one answer from before, as it was (past.mjs)
 *         POST <topic>/answers        saves a draft. Refused with 409 if the round or its saved answers changed. A page can also send
 *                                     `expectedCanceled` and `stamp`, as it got them, to be refused when something was canceled or asked anew since
 *         POST <topic>/send           submits one saved revision to the conversation that asked
 *         POST <topic>/looked         finished work looks good, is taken off the list, or not after all (looks.mjs). GET _looked lists everything looked at
 *         POST <topic>/cancel         lets go of questions or unsent answers, or takes that back. Refused with 409 when `expectedSeq`, `stamp` or
 *                                     `expectedCanceled` is given and something changed since
 *         POST <topic>/park           pauses or restores a topic, on this computer only
 *         POST <topic>/change         holds, goes on with or puts back something done. It asks the conversation, and touches no branch
 *         GET  _home, _decisions, _board    the three tabs of the home page
 *         POST _later, _rules         puts something off, and turns a rule on or off */
import { existsSync, lstatSync, statSync } from 'node:fs';
import { readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { appLink, onlyHere } from './app-link.mjs';
import { brand, brandCSS, readFont, headTags, manifest, readLook, tabLook } from './brand.mjs';
import { deliveryFor, inboxOpens } from './delivery.mjs';
import { exclusive, readAnswers, readQuestions } from './history.mjs';
import { boardFor } from './board.mjs';
import { CHANGES, chosenPictures, decisionsIn, homeRow, laterFor, linesOut, namedNotes, offers, putOff, rulesFor } from './home.mjs';
import { park } from './park.mjs';
import { copyOf, fingerprints, picturesIn, savedRound, since, stillOpens } from './past.mjs';
import { phonePictures } from './phone-pictures.mjs';
import { playFile, playNow, readPlay, hashText, PLAYS } from './play.mjs';
import { pictureShape } from './shape.mjs';
import { smaller } from './small.mjs';
import { SKILL, findTopics, readConfig } from './project.mjs';
import { broughtBy, broughtNone, commentPrints, lookRows, lookedAt, lookedBefore, looksIn, looksNow, lostOf, own, printOf, quiet as quietMark, samePrint, sentWith, tellerFor, toLook, nameless, unseen, within } from './looks.mjs';
import { answered, canceledAt, canceledStamp, clean, commentProblem, comparisonProblem, hasFeedback, lookedStamp, movesOn, onlyComment, openQuestions, picturesOf, playable, replacedLooks, roundKey } from './rules.mjs';

export const PAGE = path.join(SKILL, 'assets/page');
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.svg': 'image/svg+xml' };
export const PICTURE = /\.(png|jpe?g|webp|avif|gif|svg)$/i;
const LIMIT = 256_000;

const send = (res, status, body, type = 'text/plain; charset=utf-8') => { res.writeHead(status, { 'content-type': type, 'content-length': Buffer.byteLength(body ?? '') }).end(body); return true; };
const json = (res, status, data) => send(res, status, JSON.stringify(data), TYPES['.json']);
const plain = part => { try { return decodeURIComponent(part ?? ''); } catch { return ''; } };
const readJSON = async file => JSON.parse(await readFile(file, 'utf8'));
/** A missing answer file is a first visit. Never replace one that could not be read. */
const savedAnswers = dir => readJSON(path.join(dir, 'answers.json')).catch(error => {
  if (error.code === 'ENOENT') return { rounds: {} };
  throw error;
});

/** A picture's stamp: its size and time. A comment keeps the stamp its picture had, so a later reader can tell it changed. */
/** Runs a slow reading once at a time. A call during one waits for the next, which starts after it, and shares that with everyone else waiting. */
export function oneAtATime(work) {
  let now = null, next = null;
  const run = () => (now = work().finally(() => { now = null; }));
  return () => next ?? (now ? (next = now.catch(() => {}).then(() => { next = null; return run(); })) : run());
}

export function pictureStamp(file) {
  try { const s = statSync(file); return `${s.size}:${Math.round(s.mtimeMs)}`; } catch { return ''; }
}
/** The picture inside a topic's folder, or null when the path leads out of it. */
export function pictureFile(home, img) {
  const file = path.resolve(home, String(img));
  return file.startsWith(home + path.sep) && PICTURE.test(file) ? file : null;
}
async function readBody(req) {
  let size = 0; const parts = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > LIMIT) throw Object.assign(Error('Too big'), { status: 413 });
    parts.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(parts).toString()); } catch { throw Object.assign(Error('Not JSON'), { status: 400 }); }
}

/** Letting go of unsent answers leaves the finished work beside them on the list, until the person looks at it or removes it. Before this moment it went away with them, and what went then stays gone. */
const HUSHED = '2026-12-31T07:00:00.000Z';
/** Reopen an earlier choice only when the current answers refer to it. Notes can also belong to the note fields. */
function revisitsHistory(set, current) {
  if (!set.questionHistory?.length || !current) return false;
  const visible = new Set([...set.questions, ...(set.noteFields ?? [])].map(item => item.id));
  return (current.none ?? []).some(id => !visible.has(id))
    || ['picks', 'explore', 'more', 'no', 'notes', 'marks'].some(k => Object.keys(current[k] ?? {}).some(id => !visible.has(id.split(':')[0])));
}

function pageData(dir, set, answers, full) {
  const round = set.round ?? 1, current = answers.rounds?.[round];
  if (full || revisitsHistory(set, current)) { set = readQuestions(dir, set); answers = readAnswers(dir, answers); }
  if (full) return { questions: set, answers, settledCount: 0 };
  const { questionHistory = [], ...head } = set, { answerHistory, ...rest } = answers;
  let settledCount = questionHistory.reduce((n, item) => n + item.settled, 0);
  const rounds = current ? { [round]: current } : {};
  const questions = set.questions.filter(item => {
    if (item.replacedBy) return false;
    const asked = item.round ?? 1;
    if (asked === round) return true;
    if (item.kind !== 'look') {
      let earlier;
      for (let r = round - 1; r >= asked && !earlier; r--) if (answered(item, answers.rounds?.[r])) earlier = r;
      if (!earlier && !(canceledAt(answers, item.id) && !answered(item, current))) return true;
      if (answered(item, current)) { rounds[earlier] = answers.rounds[earlier]; return true; }
    }
    settledCount++;
    return false;
  });
  return { questions: { ...head, questions }, answers: { ...rest, rounds }, settledCount };
}

/** `onPhone` is the rule for what may be shown on a phone, with the folder the person moved pictures to. */
export function site(project, onPhone = phonePictures()) {
  const delivery = deliveryFor(project), later = laterFor(project), rules = rulesFor(project), board = boardFor(project), small = smaller(project);
  /** Colors and topic folders follow the config file while the server runs. A half-written file keeps the last good one. */
  let live = project;
  const settings = () => { if (!project.fixed) try { live = { ...readConfig(project.root), state: project.state, port: project.port }; } catch { /* keep it */ } return live; };

  let topics = new Map(), unread = [], clashes = [];
  const find = () => { ({ topics, unread, clashes } = findTopics(settings())); return topics; };
  /** A topic, or null. Looks again before saying no, so one added since the server started is found. */
  const topic = id => {
    const known = topics.get(id);
    return known && existsSync(path.join(known.dir, 'questions.json')) ? known : find().get(id) ?? null;
  };

  /** Whether a topic really lies outside the project's own folder, through a link. When that can't be read, it counts as outside. */
  async function outside({ home, dir }, base = realpath(project.root)) {
    try { const root = await base + path.sep; return !(await Promise.all([home, path.join(dir, 'questions.json')].map(p => realpath(p)))).every(p => p.startsWith(root)); } catch { return true; }
  }
  // One write at a time per topic, always from what is in the file now, through a temporary file.
  const queues = new Map();
  const saveFile = async (file, data) => { await writeFile(file + '.tmp', JSON.stringify(data, null, 2) + '\n', { mode: 0o600 }); await rename(file + '.tmp', file); };
  function enqueue(id, dir, change) {
    const run = (queues.get(id) ?? Promise.resolve()).catch(() => {}).then(() => exclusive(dir, change));
    queues.set(id, run);
    return run.finally(() => { if (queues.get(id) === run) queues.delete(id); });
  }
  const writeAnswers = (id, dir, change) => enqueue(id, dir, async () => {
    const file = path.join(dir, 'answers.json'), set = await readJSON(path.join(dir, 'questions.json'));
    const was = await delivery.withDraft(id, set, await savedAnswers(dir));
    const next = await change(was, set, (next = was) => saveFile(file, next));
    if (next === was) return null;
    const round = set.round ?? 1, draft = await delivery.draftFile(id, round);
    // Answering again takes back what was let go. A draft is private, so that part is saved on its own.
    const canceled = Object.fromEntries(Object.entries(next.canceled ?? {}).filter(([key]) => key !== roundKey(round) && !answered({ id: key, options: set.questions.find(q => q.id === key)?.options }, next.rounds[round])));
    const back = Object.keys(canceled).length !== Object.keys(next.canceled ?? {}).length;
    if (!draft) await saveFile(file, withCanceled(next, canceled));
    else {
      await saveFile(draft, next.rounds[round]);
      if (back) await saveFile(file, withCanceled(await savedAnswers(dir), canceled));
    }
    return { canceled };
  });
  /** Whether it is certain that an answer went, or waits to go, to its conversation. One that can't be confirmed isn't.
   * An older receipt that can't be read, or not in time, never holds up the answer being sent now. */
  /** The answers of a round that went out before this one, or may have, the newest first, as Picks kept them when they were sent. One that surely reached nobody is left out. What can't be read,
   * or not in time, never holds up an answer: then the last saved one counts, because in doubt it went. */
  const wentBefore = async (id, round, { seq }, before) => {
    const out = [], done = await within(1500, (async () => {
      const names = await readdir(path.join(project.state, 'requests', id, String(round))).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
      // Without Picks' own copy of the last one, the saved answer still has it. Its receipt says that it went, and so does a comment noted as brought by it.
      const state = async n => (await delivery.peek(id, round, n).catch(() => ({ delivery: 'unknown' }))).delivery, notes = Object.values(before?.sentIn ?? {});
      const bare = before && before.seq < seq && !await copyOf(project, id, round, before.seq), told = bare && (!!await state(before.seq) || notes.some(it => it.seq === before.seq));
      if (told) out.push(before);
      for (const n of names.map(name => Number(/^(\d+)\.json$/.exec(name)?.[1] ?? 0)).filter(n => n && n < seq).sort((a, b) => b - a).slice(0, 200)) {
        const kept = await copyOf(project, id, round, n);
        if (kept && await state(n)) out.push(kept.answers);
      }
      // With nothing left of any, such as on a new computer, nobody can tell. Then it counts, unless it's noted as failed.
      if (bare && !out.length && !notes.some(it => it.seq === null)) out.push(before);
      return true;
    })(), false).catch(() => false);
    // What was found in time is the newest. With nothing at all, the last saved one counts even if it failed, because words that went before may be in it.
    return done || out.length ? [...out] : before && before.seq < seq ? [before] : [];
  };
  const wentOut = (id, round, seq) => within(1500, (async () => !!seq && !['unconfirmed', null].includes((await delivery.peek(id, round, seq)).delivery))(), false);
  /** The topic as it is saved now, for work that has to come after every save before it. */
  let listed = { at: -Infinity, missing: [] };
  const teller = tellerFor(project, delivery, async (id, work) => {
    const found = topic(id);
    return found ? enqueue(id, found.dir, async () => work({ home: found.home, set: await readJSON(path.join(found.dir, 'questions.json')), answers: await savedAnswers(found.dir) })) : work(null);
  }, async clock => {
    // Someone has usually just asked for the list. A topic that lost a picture since is found a minute later.
    if (!(Math.abs(clock - listed.at) < 60_000)) await listAll();
    return listed.missing;
  });
  /** Changes when a picture of finished work in this round does, so an open page draws it again. */
  const shownStamp = (home, set) => looksNow(set).flatMap(q => [...picturesOf(q).keys()]).map(img => { const file = pictureFile(home, img); return `${img}=${(file && pictureStamp(file)) ?? ''}`; }).join();
  /** What every picture of the round looked like when it was sent, so a later reader can tell whether one has changed. */
  const printed = async (home, set, saved) => { try { return await fingerprints(picturesIn({ questions: set.questions.filter(q => (q.round ?? 1) === (set.round ?? 1) || answered(q, saved)), answers: saved, heard: set.heard }).map(img => [img, pictureFile(home, img)])); } catch { return undefined; } };
  /** Which finished things are off the list now because a picture is missing. By name, so it changes when one takes another's place. */
  const missingStamp = async (home, set, answers) => (await Promise.all(looksNow(set).map(async q => ((await lostOf(home, q)).length && !lookedAt(q, answers, await printOf(home, q)) ? q.id : null)))).filter(Boolean).sort().join();
  /** Each finished thing in this round: its print, whether it was looked at, and where the message about it is. */
  async function looksOf(id, home, set, answers) {
    const all = await Promise.all(looksNow(set).map(async q => {
      const print = await printOf(home, q), mark = answers.looked?.[q.id];
      // Liked and replaced since: whatever was on its way is old news, and there is nothing to check.
      const old = mark?.how === 'good' && !samePrint(mark.print, print);
      const looked = lookedAt(q, answers, print);
      return [q.id, { print, looked, ...(!looked && (await lostOf(home, q)).length && { missing: true }), before: lookedBefore(q, set, answers, print), telling: old ? null : await teller.telling(id, set.round ?? 1, q, answers) }];
    }));
    return Object.fromEntries(all);
  }
  /** Looks good, or taking it back. The same tap twice counts once. It is refused like an answer when what the page showed has changed. */
  async function look({ id, home, dir }, body, stamp) {
    return enqueue(id, dir, async () => {
      const set = await readJSON(path.join(dir, 'questions.json')), kept = await savedAnswers(dir), round = set.round ?? 1, q = looksNow(set).find(item => item.id === body.question);
      const now = async (saved, more) => { const answers = await delivery.withDraft(id, set, await savedAnswers(dir)); return { saved, round, stamp: stamp(), canceled: canceledStamp(answers), looks: await looksOf(id, home, set, answers), ...more }; };
      const refuse = message => now(false, { message });
      if (!q || body.round !== round) return refuse('This page is on an older round.');
      if (set.done || set.parked) return refuse('This topic is closed or parked.');
      if (body.stamp !== undefined && body.stamp !== stamp()) return refuse('The questions changed since.');
      if (body.expectedCanceled !== undefined && body.expectedCanceled !== canceledStamp(kept)) return refuse('Something here was canceled or brought back since.');
      const print = await printOf(home, q), was = kept.looked?.[q.id], sent = await teller.told(id, round, q);
      // What is saved always names one picture. While it can't be read, such as on a drive that isn't here, the one the page showed is meant.
      const good = body.to === 'good', meant = nameless(print) ? body.print : print;
      if (good ? !samePrint(body.print, print) || body.print !== meant || nameless(meant) : !samePrint(body.print, print)) return refuse(good && nameless(print) && nameless(body.print) ? 'Its picture can’t be opened right now.' : 'This changed since. Look at it again first.');
      if (good ? !(was?.how === 'good' && samePrint(was.print, print)) : !!was && !['comment', 'open'].includes(was.how)) {
        const at = new Date().toISOString(), older = quietMark(was) ? own(was) : null, looked = { ...kept.looked, [q.id]: good ? { print: meant, at, how: 'good' } : { print: meant, at, how: 'open', ...(older && { was: older }) } };
        // The wish to tell comes first. After a stop between the two it finds nothing new, and nothing is lost.
        if (good || was.how === 'good') await teller.touch(id, round);
        await saveFile(path.join(dir, 'answers.json'), { ...kept, set: id, rounds: kept.rounds ?? {}, looked });
      }
      const after = await now(true);
      return { ...after, ...after.looks[q.id], ...(!good && { sent }) };
    });
  }
  /** Takes finished work off the list because the person doesn't want to see it, or puts several back at once. `prints` is what they saw, by question. One that
   * changed since stays, and is named. Nobody is told: it is no liking, and what they liked before stays said. */
  async function lookAway({ id, home, dir }, { to, round, prints, ...body }, stamp) {
    return enqueue(id, dir, async () => {
      const set = await readJSON(path.join(dir, 'questions.json')), kept = await savedAnswers(dir), said = await delivery.withDraft(id, set, kept), now = set.round ?? 1, here = new Map(looksNow(set).map(q => [q.id, q]));
      const refuse = message => ({ saved: false, round: now, stamp: stamp(), canceled: canceledStamp(kept), message });
      if (round !== now) return refuse('This page is on an older round.');
      if (set.done || set.parked) return refuse('This topic is closed or parked.');
      if (body.stamp !== undefined && body.stamp !== stamp()) return refuse('The questions changed since.');
      const looked = { ...kept.looked }, at = new Date().toISOString(), done = [], changed = [];
      for (const [key, seen] of Object.entries(prints)) {
        const q = here.get(key), print = q && await printOf(home, q), was = kept.looked?.[key];
        // Its picture can't be read, for the page then and here now. It can still go, but the mark never fits a picture that shows up later.
        const missing = !!q && nameless(print) && seen === print, meant = missing ? unseen(print) : nameless(print) ? seen : print;
        // One the page couldn't show was not seen when it can be read by now.
        if (!q || !samePrint(seen, print) || (!missing && (nameless(meant) || (to === 'removed' && seen !== meant)))) { changed.push(key); continue; }
        // A comment they wrote meanwhile already took it off, also while it isn't sent.
        if (to === 'removed' ? lookedAt(q, said, missing ? print : meant) : was?.how !== 'removed') continue;
        const older = own(was);
        looked[key] = { print: meant, at, how: to === 'removed' ? 'removed' : 'open', ...(older && { was: older }) }; done.push(key);
      }
      if (done.length) await saveFile(path.join(dir, 'answers.json'), { ...kept, set: id, rounds: kept.rounds ?? {}, looked });
      if (!done.length && changed.length) return { ...refuse('This changed since. Look at it again first.'), changed };
      const answers = await delivery.withDraft(id, set, await savedAnswers(dir));
      return { saved: true, round: now, stamp: stamp(), canceled: canceledStamp(answers), looks: await looksOf(id, home, set, answers), done, changed };
    });
  }
  const withCanceled = ({ canceled: _, ...answers }, canceled) => (Object.keys(canceled).length ? { ...answers, canceled } : answers);

  /** The person moved on from questions, or from answers they never sent. Nothing is answered, sent or deleted, and nobody is told. */
  async function cancel(id, dir, { to, round, questions, at, ...body }) {
    let result = null;
    if (questions !== undefined && !(Array.isArray(questions) && questions.every(q => typeof q === 'string'))) return null;
    await enqueue(id, dir, async () => {
      const set = await readJSON(path.join(dir, 'questions.json')), answers = await savedAnswers(dir), canceled = { ...answers.canceled }, now = set.round ?? 1;
      // As the page saw it, when it says so. Something written or asked meanwhile is never taken away with the rest.
      if (body.stamp !== undefined && body.stamp !== setStamp(dir)) return;
      if (body.expectedCanceled !== undefined && body.expectedCanceled !== canceledStamp(answers)) return;
      if (body.expectedSeq !== undefined && body.expectedSeq !== ((await delivery.withDraft(id, set, answers)).rounds?.[now]?.seq ?? 0)) return;
      if (to === 'back') {
        const keys = Object.keys(canceled).filter(key => (questions ? questions.includes(key) : canceled[key] === at));
        if (!keys.length) return;
        // One question of an unsent round brings the round's answers back with it.
        for (const key of keys) delete canceled[key];
        if (questions && canceled[roundKey(now)]) delete canceled[roundKey(now)];
        result = { back: keys.length };
      } else {
        if (to !== 'canceled' || round !== now || set.done || set.parked) return;
        const drafted = await delivery.withDraft(id, set, answers), current = drafted.rounds?.[now];
        const ids = openQuestions(set, questions ? drafted : answers).map(q => q.id).filter(key => !questions || questions.includes(key));
        const owner = !questions && current && hasFeedback(current) && await delivery.requestInfo(id, set, current.seq), unsent = !!owner && !owner.delivery;
        if (!ids.length && !unsent) return;
        const when = new Date().toISOString();
        for (const key of [...ids, ...(unsent ? [roundKey(now)] : [])]) canceled[key] = when;
        result = { at: when, canceled: ids.length };
      }
      await saveFile(path.join(dir, 'answers.json'), withCanceled({ ...answers, set: id, rounds: answers.rounds ?? {} }, canceled));
      // What is canceled now, so the page that asked can go on saving without asking again.
      result.stands = canceledStamp({ canceled });
    });
    return result;
  }

  /** The page links to a thread in the Codex app. One that runs in T3 Code would open twice there. */
  const codexLink = from => (from?.app === 'codex' && !from.t3 ? from.threadId : undefined);
  // Keep only list rows, never a draft or a full topic. A changed file refreshes its row. Delivery is always read live.
  const rows = new Map();
  /** What the conversation said about the answer shown, apart from every stamp an answer is checked against. */
  const receivedNow = async (id, set, answers) => { const round = set.round ?? 1; return canceledAt(answers, roundKey(round)) ? undefined : delivery.receivedOf(id, round, answers.rounds?.[round]?.seq); };
  /** Changes whenever that does, so an open page notices. */
  const receivedStamp = r => (r ? [r.seq, r.at, r.reply?.at ?? '', r.did?.at ?? ''].join(' ') : '');
  async function listRow(id, dir, home, once, base) {
    const file = path.join(dir, 'questions.json');
    const [q, a] = await Promise.all([once(file), once(path.join(dir, 'answers.json')).catch(error => { if (error.code !== 'ENOENT') throw error; })]);
    const key = [dir, q.ino, q.mtimeMs, q.size, a?.ino, a?.mtimeMs, a?.size].join(':');
    let cached = rows.get(id);
    if (cached?.key !== key) {
      const [set, answers] = await Promise.all([readJSON(file), savedAnswers(dir)]), round = set.round ?? 1, saved = answers.rounds?.[round];
      cached = { key, seq: saved?.seq, said: !!saved && hasFeedback(saved), canceled: !!canceledAt(answers, roundKey(round)), hushed: canceledAt(answers, roundKey(round)) < HUSHED && !!canceledAt(answers, roundKey(round)),
        looks: looksIn(set, answers),
        row: { id, title: set.title ?? id, round, date: set.date ?? '', open: openQuestions(set, answers).length, done: !!set.done, parked: set.parked ?? null, ...homeRow(set, answers) } };
      rows.set(id, cached);
    }
    const quiet = cached.row.done || cached.row.parked || cached.hushed, row = { ...cached.row, ...(quiet ? { look: 0, lookAgain: 0 } : await toLook(home, cached.looks)), outside: await outside({ home, dir }, base) }, first = await delivery.requestInfo(id, row, cached.seq);
    if (!first) return row;
    // What the conversation said about the last answer it got. One they let go of says nothing.
    const received = cached.canceled ? undefined : await delivery.receivedOf(id, row.round, cached.seq, true);
    // Only an unsent draft can change what the files say. Without one, a long topic is not read again on every look.
    if (cached.canceled || !await delivery.newerDraft(id, row.round, cached.seq)) return { ...row, requester: first.name, threadId: codexLink(first),
      delivery: first.delivery, detail: first.detail, sendAt: first.sendAt, received, pending: !row.done && !row.parked && cached.said && !first.delivery };
    const set = await readJSON(file), kept = await savedAnswers(dir);
    // A canceled draft is not an answer, so nothing here may read as one.
    const answers = canceledAt(kept, roundKey(row.round)) ? kept : await delivery.withDraft(id, set, kept), current = answers.rounds?.[row.round];
    const from = current?.seq === cached.seq ? first : await delivery.requestInfo(id, set, current?.seq);
    return { ...row, ...homeRow(set, answers), ...(quiet ? {} : await toLook(home, looksIn(set, answers))), open: openQuestions(set, answers).length, requester: from?.name, threadId: codexLink(from),
      delivery: from?.delivery, detail: from?.detail, sendAt: from?.sendAt, received, pending: !row.done && !row.parked && !!current && !from?.delivery && hasFeedback(current) };
  }

  /** A row, or what is missing. An agent may be writing the file just now, so a half-written one is read again before anybody hears of it. */
  async function rowOr({ id, dir, home }, missed, once, base) {
    for (let tries = 0; ; tries++) try { return await listRow(id, dir, home, tries ? stat : once, base); } catch (error) {
      if (error instanceof SyntaxError && tries < 3) { await new Promise(done => setTimeout(done, 120)); continue; }
      // It has gone since the folder was read.
      if (error.code === 'ENOENT' && !existsSync(dir)) return null;
      console.warn('Could not list', id, error.message);
      missed.push({ id, title: rows.get(id)?.row.title ?? id });
      return null;
    }
  }
  /** What a file looks like, asked once for one reading of the lists. A new reading asks again. */
  const stats = () => { const seen = new Map(); return file => { if (!seen.has(file)) seen.set(file, stat(file)); return seen.get(file); }; };
  /** Every topic's row. One that cannot be read is left out and named in `missed`, with the folders that did not open and any second topic of the same name, and the rest still show. */
  async function listAll(all = [...find().values()], once = stats()) {
    const base = realpath(project.root), list = [], missed = [...unread, ...clashes.map(folder => folder + ' (another topic has this name)')].map(title => ({ title }));
    base.catch(() => {});
    // A topic in a folder that did not open is still remembered by name.
    for (const known of rows.keys()) if (!topics.has(known) && !unread.length) rows.delete(known);
    for (let i = 0; i < all.length; i += 12) {
      list.push(...await Promise.all(all.slice(i, i + 12).map(t => rowOr(t, missed, once, base))));
    }
    listed = { at: Date.now(), missing: list.filter(row => row?.missing).map(({ id, round }) => ({ id, round })) };
    return { list: list.filter(Boolean), missed };
  }
  /** Answers already read, by file, so only a changed topic is read again. */
  const read = new Map();
  async function decided(what = it => it.rows.map(row => ({ ...row, habit: it.habit })), all = [...find().values()], once = stat) {
    const out = [];
    for (let i = 0; i < all.length; i += 12) out.push(...await Promise.all(all.slice(i, i + 12).map(async ({ id, dir }) => {
      const files = await Promise.all(['questions.json', 'answers.json'].map(name => once(path.join(dir, name)).catch(() => null)));
      if (!files[1]) return [];
      const key = files.map(f => `${f?.mtimeMs}:${f?.size}`).join();
      if (read.get(id)?.key !== key) {
        let [set, answers] = await Promise.all([readJSON(path.join(dir, 'questions.json')), savedAnswers(dir)]).catch(() => [{}, {}]);
        // Settled rounds of a long topic wait in its history. They are still decisions. A damaged history costs only that topic's older rounds.
        try {
          const all = [set.questionHistory?.length ? readQuestions(dir, set) : set, answers.answerHistory ? readAnswers(dir, answers) : answers];
          [set, answers] = all;
        } catch (error) { console.warn('Could not read the history of', id, error.message); }
        read.set(id, { key, rows: decisionsIn(id, set, answers), looked: lookRows(id, set, answers), habit: set.ask?.habit });
      }
      return what(read.get(id));
    })));
    return out.flat().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }
  /** Whether this computer's page gives out a picture: one in the topic's own folder, or one a question names through a link, as the person put it
   * there. A link nobody shows, or one to something that is no picture, is refused. */
  const names = new Map();
  async function servable({ id, home, dir }, img) {
    const file = pictureFile(home, img), real = file && await realpath(file).catch(() => null);
    if (!real || !PICTURE.test(real)) return null;
    if (real.startsWith(await realpath(home) + path.sep)) return file;
    const { mtimeMs, size } = await stat(path.join(dir, 'questions.json')), key = `${mtimeMs}:${size}`;
    if (names.get(id)?.key !== key) {
      const set = readQuestions(dir);
      names.set(id, { key, all: new Set([...set.questions.flatMap(q => [...picturesOf(q).keys()]), ...(set.heard ?? []).map(h => h.cut)].filter(Boolean).map(img => pictureFile(home, img))) });
    }
    return names.get(id).all.has(file) ? file : null;
  }
  /** A picture's stamp and size, read again only when the file changes. */
  const measured = new Map();
  async function measure(file) {
    const now = pictureStamp(file), it = now && statSync(file, { throwIfNoEntry: false }), key = now && [now, it?.dev, it?.ino].join(':');
    if (!now) return { stamp: '', width: null, height: null, turn: 1 };
    // A link can lead to another file of the same size and time.
    if (measured.get(file)?.key !== key) {
      const shape = await pictureShape(file).catch(() => null), good = shape?.size.every(n => n > 0 && n <= 20000);
      measured.set(file, { key, moves: !!shape?.moves, bytes: it?.size, stamp: now, width: good ? shape.size[0] : null, height: good ? shape.size[1] : null, turn: shape?.turn ?? 1 });
    }
    return measured.get(file);
  }
  /** The pictures of a topic's page in the order /data has them, so a list can point at one by its place. A draft can change that order. */
  const orders = new Map();
  async function orderOf({ id, home, dir }) {
    const file = path.join(dir, 'questions.json'), set = await readJSON(file), draft = path.join(project.state, 'requests', id, String(set.round ?? 1), 'draft.json');
    const key = (await Promise.all([file, path.join(dir, 'answers.json'), draft].map(f => stat(f).catch(() => null)))).map(s => `${s?.mtimeMs}:${s?.size}`).join();
    if (orders.get(id)?.key !== key) {
      const data = pageData(dir, set, await delivery.withDraft(id, set, await savedAnswers(dir)), false);
      orders.set(id, { key, all: [...new Set(data.questions.questions.flatMap(q => [...picturesOf(q).keys()]).filter(img => pictureFile(home, img)))] });
    }
    return { set, all: orders.get(id).all };
  }
  /** What a list needs to show one picture: its place in the topic's /data, its stamp and its size. Null when it is gone. */
  async function shot(topic, order, img, allow) {
    const file = await servable(topic, img), { stamp, width, height, bytes, moves } = file ? await measure(file) : {}, index = order.indexOf(img);
    return stamp ? { file: img, ...(index >= 0 && { index }), stamp, width, height, bytes, ...(moves && { moves }), phone: !!await allow(img) } : null;
  }
  /** Rows of one topic share one reading of it. */
  function byTopic(rule) {
    const seen = new Map();
    return id => { if (!seen.has(id)) { const found = topic(id); seen.set(id, found ? Promise.all([orderOf(found), outside(found)]).then(([o, away]) => ({ found, allow: rule(found), outside: away, ...o }), () => null) : Promise.resolve(null)); } return seen.get(id); };
  }
  const setStamp = dir => { const s = statSync(path.join(dir, 'questions.json')); return `${s.mtimeMs}:${s.size}`; };
  const inBatches = async (all, work) => { const out = []; for (let i = 0; i < all.length; i += 24) out.push(...await Promise.all(all.slice(i, i + 24).map(work))); return out; };
  /** What the rest of the work waits for: a branch someone said waits for this topic's branch, or a moving one it is part of. Only something put off until then needs it. */
  const heldBranches = async () => new Set((await board.board()).cards.flatMap(c => c.inside ? [...c.waits, c.branch] : c.waits));
  /** Rows with what the person put off, and until when. Something that holds up other work now is never put off. */
  async function withLater(list, off) {
    const held = board && list.some(row => off[row.id]?.until === 'needed') ? await heldBranches() : new Set();
    return list.map(row => ({ ...row, later: putOff(off[row.id], { ...row, blocking: held.has(row.branch) }) ? off[row.id].until : null }));
  }
  /** One reading at a time. Whoever asks during one shares the next, so nobody is shown what was true before they asked. */
  const homeData = oneAtATime(async () => {
    // One search of the folders and one look at each file for both lists. A project can have hundreds of topics, and this is asked all the time.
    const found = [...find().values()], once = stats();
    const [{ list, missed }, off, set, all, opens] = await Promise.all([listAll(found, once), later.read(), rules.read(), decided(undefined, found, once), inboxOpens()]);
    if (!opens) missed.push({ title: 'answers on their way to a conversation' });
    const asks = all.filter(d => d.habit).map(d => ({ habit: d.habit, at: d.at, yes: d.went }));
    return { rows: await withLater(list, off), offers: offers(asks, set), board: !!board, complete: !missed.length, missed };
  });
  /** Hold, Go on and Put back: a round of its own, already answered, sent to the conversation that did the work. */
  async function change(id, dir, to) {
    const what = CHANGES[to], file = path.join(dir, 'questions.json');
    let result = null;
    await enqueue(id, dir, async () => {
      const set = await readJSON(file), answers = await savedAnswers(dir), from = set.round ?? 1, round = from + 1, now = new Date();
      if (!what || set.parked || (!set.ask && !set.progress)) return;
      const name = await delivery.carry(id, from, round);
      if (!name) return;
      const question = { id: `${to}-r${round}`, round, kind: 'go', for: what.for, title: what.title };
      const { done, ...rest } = set;
      const next = { ...rest, round, questions: [...set.questions, question], waiting: [], meanwhile: set.meanwhile || 'the rest of the work',
        progress: [...(set.progress ?? []), { at: now.toISOString(), text: what.text, state: what.state }] };
      const saved = { ...clean(next, { picks: { [question.id]: 'go' } }), seq: now.getTime() * 1000, savedAt: now.toISOString() };
      await saveFile(file, next);
      await saveFile(path.join(dir, 'answers.json'), { ...answers, set: id, rounds: { ...answers.rounds, [round]: saved } });
      result = { delivery: await delivery.deliver(id, next, saved, 'steer'), name };
    });
    return result;
  }

  async function handle(req, res, parts, { phone = false, rule = onPhone } = {}) {
    const [, id, what, ...rest] = parts, get = req.method === 'GET', post = req.method === 'POST';
    try {
      if (!id || (!what && get && !id.startsWith('_') && topic(id))) {
        const now = settings(), page = await readFile(path.join(PAGE, 'index.html'), 'utf8'), title = id && await readJSON(path.join(topic(id).dir, 'questions.json')).then(set => set.title, () => null);
        const tags = headTags(now, { origin: `${phone ? 'https' : 'http'}://${req.headers.host}`, url: '/picks' + (id ? '/' + encodeURIComponent(id) : ''), title: title && String(title).replaceAll('**', ''), share: (await readLook(now, 'share')).size });
        return send(res, 200, page.replace('<title>Picks</title>', () => tags), TYPES['.html']);
      }
      if (['_icon.png', '_share.png'].includes(id) && !what && get) return send(res, 200, (await readLook(settings(), id.slice(1, -4))).data, TYPES['.png']);
      if (id === '_manifest.json' && !what && get) return send(res, 200, JSON.stringify(manifest(settings(), (await readLook(settings(), 'icon')).size)), 'application/manifest+json');
      if (id === '_app') {
        const file = path.join(PAGE, ...[what, ...rest].filter(Boolean));
        if (!file.startsWith(PAGE + path.sep) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'Not found');
        return send(res, 200, await readFile(file), TYPES[path.extname(file)] ?? 'application/octet-stream');
      }
      if (id === '_theme.js' && get) {
        const { name, person, port, theme } = settings(), { accent, onAccent } = brand(theme);
        return send(res, 200, `window.picksProject = ${JSON.stringify({ name, person, port, accent, onAccent, tab: (await tabLook(settings())).look }).replaceAll('<', '\\u003c')};\n` + await readFile(new URL('../../assets/theme.js', import.meta.url), 'utf8'), TYPES['.js']);
      }
      if (id === '_brand.css' && get) return send(res, 200, brandCSS(settings()), TYPES['.css']);
      if (id === '_fonts' && get) {
        const { data } = rest.length ? {} : await readFont(settings(), what);
        return data ? send(res, 200, data, TYPES[path.extname(what).toLowerCase()]) : send(res, 404, 'Not found');
      }
      if (id === '_list' && get) return json(res, 200, (await listAll()).list);
      if (id === '_home' && get) return json(res, 200, await homeData());
      // Everything the person has looked at, newest first, a page at a time.
      if (id === '_looked' && get) {
        const ask = new URL(req.url, 'http://x').searchParams, limit = Math.min(200, Math.max(1, Number(ask.get('limit')) || 50)), place = r => [r.at, r.id, r.question, r.saved?.seq ?? ''].join('|'), all = await decided(it => it.looked);
        const sorted = all.sort((a, b) => (place(a) < place(b) ? 1 : -1)), rest = ask.get('before') ? sorted.filter(r => place(r) < ask.get('before')) : sorted, page = rest.slice(0, limit);
        const one = byTopic(rule), shown = await inBatches(page, async row => {
          const at = await one(row.id);
          if (!at) return { ...row, outside: true };
          const opens = await stillOpens(at.found.home, at.set, row), [img] = opens ? picturesOf(at.set.questions.find(q => q.id === row.question)).keys() : [], picture = img && await shot(at.found, at.all, img, at.allow);
          return { ...row, outside: at.outside, ...(opens !== undefined && { opens }), ...(picture && { picture, questions: setStamp(at.found.dir) }) };
        });
        return json(res, 200, { rows: shown, next: rest.length > limit ? place(page.at(-1)) : null });
      }
      if (id === '_decisions' && get) {
        // An app that doesn't know named notes would show an answer with nothing else as an empty row, so those rows come only when asked for.
        const alone = new URL(req.url, 'http://x').searchParams.get('named') === '1';
        const one = byTopic(rule), decisions = await inBatches((await decided()).filter(row => alone || row.lines.length), async ({ habit, ...row }) => {
          const at = await one(row.id);
          if (!at) return row.lines.length ? { ...row, lines: linesOut(row.lines), outside: true } : null;
          const image = row.picture && await shot(at.found, at.all, row.picture, at.allow), kept = row.seq && await copyOf(project, row.id, row.round, row.seq), then = image && kept?.pictures?.[row.picture];
          // An answer with only named notes is a row when its copy says what they are. Without it, nobody could tell what it was about.
          const named = row.canceled ? undefined : namedNotes(kept);
          if (!row.lines.length && !named) return null;
          // What they chose, only while its picture is the one they saw then and a phone may show it.
          let chosen;
          for (const { img, alt, caption } of kept && !row.canceled ? chosenPictures(kept) : []) {
            // Without its fingerprint from then nobody can tell, so it isn't opened.
            const saw = kept.pictures?.[img], its = saw && (img === row.picture ? image : await shot(at.found, at.all, img, at.allow));
            if (its?.phone && await since(saw, pictureFile(at.found.home, img)) === 'same') { chosen = { ...its, since: 'same', alt, ...(caption && { caption }) }; break; }
          }
          // Where exactly this answer went, and what was said about it, from what is written down. Nothing is looked for or sent again.
          // One receipt that can't be read leaves its own row without them, and never costs the list.
          const sent = !row.canceled && Number.isSafeInteger(row.seq), [went, received] = sent ? await Promise.all([delivery.peek(row.id, row.round, row.seq).catch(() => null), delivery.receivedOf(row.id, row.round, row.seq)]) : [];
          return { ...row, lines: linesOut(row.lines, kept), namedNotes: named, delivery: went?.delivery ?? undefined, detail: went?.detail, sendAt: went?.sendAt, received, outside: at.outside, questions: setStamp(at.found.dir), ...(image && { image: { ...image, since: await since(then, pictureFile(at.found.home, row.picture)) } }), ...(chosen && { chosen }) };
        });
        return json(res, 200, { decisions: decisions.filter(Boolean), rules: await rules.read() });
      }
      // A finished line can show a picture from anywhere in the project. Only pictures in that list are served. A branch's name can have a slash,
      // so the page writes it encoded twice.
      if (id === '_finished' && get) {
        const picture = !rest.length && await board?.picture(plain(what));
        if (!picture || !TYPES[path.extname(picture).toLowerCase()]?.startsWith('image/') || !existsSync(picture)) return send(res, 404, 'Not found');
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox");
        return send(res, 200, await readFile(picture), TYPES[path.extname(picture).toLowerCase()]);
      }
      if (id === '_board' && get) return board ? json(res, 200, await board.board()) : send(res, 404, 'No board');
      if (['_later', '_rules'].includes(id) && post) {
        if (req.headers['content-type']?.split(';')[0] !== 'application/json' || !req.headers.origin) return send(res, 403, 'Not here');
        const body = await readBody(req), known = id === '_later' && typeof body.id === 'string' && topic(body.id);
        const done = await enqueue(id, project.topics[0], async () => {
          if (id === '_rules') return rules.set(body);
          if (!known) return false;
          const set = await readJSON(path.join(known.dir, 'questions.json'));
          // Without a branch nothing could ever need it, so it would never come back. And what something waits for now can't wait until then.
          if (body.until === 'needed' && !(set.branch && board && !await heldBranches().then(held => held.has(set.branch)))) return false;
          return later.put(body.id, set.round ?? 1, body.until);
        });
        return done ? json(res, 200, { saved: true }) : send(res, 400, 'Not saved');
      }
      const found = topic(id);
      if (!found) return send(res, 404, 'No picks page named ' + id);
      const { home, dir } = found, file = path.join(dir, 'questions.json');
      const stamp = () => setStamp(dir);
      const load = async () => { const set = await readJSON(file); return [set, await delivery.withDraft(id, set, await savedAnswers(dir))]; };
      const canPark = () => !phone && lstatSync(dir).isDirectory() && lstatSync(file).isFile();
      if (post && (req.headers['content-type']?.split(';')[0] !== 'application/json' || !req.headers.origin)) return send(res, 403, 'Not here');

      if (what === 'files' && get) {
        const img = rest.join('/'), ask = new URL(req.url, 'http://x').searchParams, whose = ask.getAll('for');
        if (whose.length > 1 || (whose.length && whose[0] !== 'phone')) return send(res, 400, 'Only for=phone');
        let picture = await servable(found, img);
        if (!picture) return send(res, 404, 'Not found');
        if (phone || whose.length) {
          // From here on it is the file that was checked, so a link that changes meanwhile leads nowhere else.
          picture = await rule(found)(img);
          if (!picture) return phone ? send(res, 404, 'Not found') : send(res, 403, 'Only on the Mac');
        }
        // An older Picks doesn't know `for`, and gives the picture out anyway. This says the check was made.
        const away = whose.length ? await outside(found) : false;
        const give = (data, type) => { if (whose.length) { res.setHeader('X-Picture-For', 'phone'); res.setHeader('X-Topic-Outside', String(away)); } return send(res, 200, data, type); };
        // A picture never runs scripts, even when it is opened on its own.
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox");
        const wide = Number(ask.get('w'));
        // Only the first moment, for an app that can't show the movement. It never gives out the original instead.
        if (ask.has('still')) {
          const { key, width, height, turn } = await measure(picture), still = width ? await small.still(picture, key, [width, height], wide, turn) : null;
          if (still === undefined) res.setHeader('Retry-After', '2');
          if (!still) return send(res, still === null ? 422 : 503, still === null ? 'No still can be made' : 'Not ready yet');
          res.setHeader('X-Picture-Still', '1'); res.setHeader('X-Picture-Width', Math.min(wide, width));
          return give(still, 'image/avif');
        }
        if (wide && !/svg$/i.test(picture)) {
          const { key, moves, width, height, turn } = await measure(picture), less = width && !moves && await small(picture, key, [width, height], wide, turn);
          if (width) res.setHeader('X-Picture-Width', less ? wide : width);
          if (less) return give(less, 'image/avif');
        }
        return give(await readFile(picture), TYPES[path.extname(picture).toLowerCase()]);
      }
      // A question's prototype. Only the exact file the question names goes out, and only to be saved: nothing here opens it. The phone's own page has no way to play one.
      if (what === 'play' && get && !phone) {
        const whose = new URL(req.url, 'http://x').searchParams.getAll('for'), q = rest.length === 1 && readQuestions(dir).questions.find(q => q.id === rest[0]);
        if (whose.length > 1 || (whose.length && whose[0] !== 'phone')) return send(res, 400, 'Only for=phone');
        const file = q && playable(q) && playFile(home, q.play), real = file && await realpath(file).catch(() => null);
        if (!real || !PLAYS.test(real)) return send(res, 404, 'Not found');
        const checked = whose.length ? await rule(found).play(q) : real;
        if (!checked) return send(res, 403, 'Only on the Mac');
        const data = await readPlay(checked);
        if (!data || hashText(data) !== q.play.hash) return send(res, 409, 'Not the file the question names');
        res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'"); res.setHeader('Content-Disposition', 'attachment; filename="prototype.html"'); res.setHeader('X-Play-Hash', q.play.hash);
        if (whose.length) { res.setHeader('X-Play-For', 'phone'); res.setHeader('X-Topic-Outside', String(await outside(found))); }
        return send(res, 200, data, 'application/octet-stream');
      }
      if (rest.length && what !== 'round') return send(res, 404, 'Not found');
      if (what === 'stamp' && get) {
        const now = stamp(), [set, answers] = await load(), seq = answers.rounds?.[set.round ?? 1]?.seq ?? 0;
        return json(res, 200, { stamp: now, seq, canceled: canceledStamp(answers), looked: lookedStamp(answers), shown: shownStamp(home, set), missing: await missingStamp(home, set, answers), received: receivedStamp(await receivedNow(id, set, answers)), recipient: await delivery.destination(id, set, seq) });
      }
      if (what === 'app' && get) {
        const base = realpath(project.root), row = await rowOr(found, [], stats(), base), [now] = row ? await withLater([row], await later.read()) : [];
        const to = await appLink(project, id, now);
        // On a phone, this computer's own address leads nowhere.
        return json(res, 200, phone && to.link && onlyHere(to.link) ? {} : to);
      }
      // One answer from before, as it was. It only reads.
      if (what === 'round' && rest.length === 1 && get) {
        const ask = new URL(req.url, 'http://x').searchParams, round = Number(rest[0]), seq = ask.get('seq'), canceled = ask.get('canceled') ?? undefined;
        if (!/^\d+$/.test(rest[0]) || !Number.isSafeInteger(round) || round < 1 || (seq !== null && (!/^\d+$/.test(seq) || !Number.isSafeInteger(Number(seq))))) return send(res, 404, 'No such answer');
        const one = await savedRound(project, found, { round, seq: seq === null ? undefined : Number(seq), canceled }, delivery);
        if (!one) return send(res, 404, 'No such answer');
        const { kept, ...said } = one, pictures = {}, allow = rule(found);
        await inBatches(picturesIn(said), async img => {
          const file = pictureFile(home, img), { stamp: from, width, height, bytes, moves } = file ? await measure(file) : { stamp: '', width: null, height: null }, size = { stamp: from, width, height, ...(from && { bytes }), ...(moves && { moves }) }, given = !!size.stamp && !!await servable(found, img), forPhone = given && !!await allow(img);
          pictures[img] = { ...size, since: await since(kept?.[img], file), file: phone ? forPhone : given, phone: forPhone };
        });
        return json(res, 200, { ...said, pictures, outside: await outside(found) });
      }
      if (['data', 'history'].includes(what) && get) {
        const now = stamp(), [set, answers] = await load(), data = pageData(dir, set, answers, what === 'history');
        const pictures = {}, sizes = {}, pictureInfo = {};
        for (const q of data.questions.questions ?? []) for (const img of picturesOf(q).keys()) {
          const picture = pictureFile(home, img);
          if (picture) pictures[img] = pictureStamp(picture);
        }
        const drawn = Object.keys(pictures).filter(img => pictures[img]);
        for (let i = 0; i < drawn.length; i += 12) await Promise.all(drawn.slice(i, i + 12).map(async img => {
          const { width, height, bytes, moves } = await measure(path.join(home, img));
          if (bytes !== undefined) pictureInfo[img] = { bytes, ...(moves && { moves }) };
          if (width) sizes[img] = [width, height]; // Holds the space before a phone downloads a lazy picture.
        }));
        // What is there and may not be shown on a phone.
        const allow = rule(found), cuts = (data.questions.heard ?? []).map(h => h.cut).filter(cut => cut && pictureFile(home, cut) && pictureStamp(pictureFile(home, cut)));
        const macOnly = (await inBatches([...new Set([...drawn, ...cuts])], async img => (await allow(img) ? null : img))).filter(Boolean);
        // What is known about each prototype now: whether it is still the file its question names, how large it is, and whether a phone may have it.
        const plays = Object.fromEntries((await inBatches((data.questions.questions ?? []).filter(playable), async q => {
          const file = playFile(home, q.play), is = file && await playNow(file);
          return [q.id, { ok: !!is && is.hash === q.play.hash, size: is?.size ?? null, phone: !!is && !!await allow.play(q) }];
        })));
        const recipient = await delivery.destination(id, set, answers.rounds?.[set.round ?? 1]?.seq);
        return json(res, 200, { id, stamp: now, ...data, plays, keepsTried: true, groupsAnswers: true, keepsComments: true, numbersOn: true, staleMarks: true, keepsReplaced: true, outside: await outside(found), looks: await looksOf(id, home, set, answers), shown: shownStamp(home, set), received: await receivedNow(id, set, answers), pictures, pictureInfo, sizes, macOnly, recipient, canPark: canPark(), parked: set.parked ?? null });
      }
      if (what === 'park' && post) {
        if (!canPark()) return send(res, 403, 'Not here');
        const { to } = await readBody(req);
        if (!['parked', 'back'].includes(to)) return send(res, 400, 'Unknown action');
        return json(res, 200, { id, ...await enqueue(id, dir, () => park(file, to)) });
      }
      if (what === 'cancel' && post) {
        const result = await cancel(id, dir, await readBody(req));
        return result ? json(res, 200, result) : send(res, 409, 'It changed since.');
      }
      if (what === 'looked' && post) {
        const body = await readBody(req), several = body.prints ?? (body.to === 'removed' && typeof body.question === 'string' ? { [body.question]: body.print } : undefined);
        if (several !== undefined) {
          if (!['removed', 'back'].includes(body.to) || !several || typeof several !== 'object' || !Object.keys(several).length || !Object.values(several).every(p => typeof p === 'string')) return send(res, 400, 'Unknown action');
          const result = await lookAway(found, { ...body, prints: several }, stamp); return json(res, result.saved ? 200 : 409, result);
        }
        if (!['good', 'back', 'again'].includes(body.to) || typeof body.question !== 'string') return send(res, 400, 'Unknown action');
        if (body.to !== 'again') { const result = await look(found, body, stamp); return json(res, result.saved ? 200 : 409, result); }
        const [set, answers] = await load(), q = looksNow(set).find(item => item.id === body.question);
        if (!q) return send(res, 409, 'This page is on an older round.');
        await teller.again(id, set.round ?? 1, q);
        return json(res, 200, { saved: true, ...(await looksOf(id, home, set, answers))[q.id] });
      }
      if (what === 'change' && post) {
        const { to } = await readBody(req), result = await change(id, dir, to);
        return result ? json(res, 200, result) : send(res, 409, 'Nobody is linked to this.');
      }
      if (what === 'send' && post) {
        const body = await readBody(req);
        if (!['steer', 'queue', 'again'].includes(body.mode)) return send(res, 400, 'Unknown delivery option');
        let delivered = null;
        await writeAnswers(id, dir, async (was, set, publish) => {
          const saved = was.rounds?.[body.round];
          if (body.round !== (set.round ?? 1) || !saved || !Number.isSafeInteger(body.seq) || saved.seq !== body.seq || body.stamp !== stamp()) return was;
          const recipient = await delivery.destination(id, set, body.seq), source = revisitsHistory(set, saved) ? readQuestions(dir, set) : set;
          if (!recipient || !hasFeedback(saved) || comparisonProblem(source, saved) || canceledAt(was, roundKey(body.round))) return was;
          // Finished work that was on the page goes with the first send of an answer, in the same save. When that fails, nothing went, and the next
          // try does both. A repeat never takes back what they put back since.
          // Neither a picture that fails nor a slow drive may hold up an answer. What can't be read in time stays on the list, and isn't noted.
          const [marks, shown] = recipient.delivery ? [{}] : await Promise.all([within(1500, sentWith(home, set, was, saved, body.prints), {}), printed(home, source, saved)]), took = Object.keys(marks).length > 0;
          const before = (await savedAnswers(dir)).rounds?.[body.round], sentIn = recipient.delivery ? {} : broughtBy(source, saved, before, { sent: true, went: await wentOut(id, body.round, before?.seq), replaced: replacedLooks(source, saved, await wentBefore(id, body.round, saved, before)) });
          const kept = { ...was, rounds: { ...was.rounds, [body.round]: { ...saved, sentIn } } };
          if (!recipient.delivery) await publish(took ? { ...kept, looked: { ...was.looked, ...marks } } : kept);
          try { delivered = await delivery.deliver(id, source, saved, body.mode, shown, { group: body.group === true && body.mode === 'steer' && openQuestions(set, kept).length > 0 }); }
          finally {
            // Nothing is left of a send that failed. A receipt that can't be read, or one cut off halfway, may still have gone.
            const nobody = !recipient.delivery && !delivered && await delivery.peek(id, body.round, body.seq).then(it => !it.delivery, () => false);
            if (nobody || (took && !delivered)) await publish(nobody ? { ...kept, rounds: { ...kept.rounds, [body.round]: { ...saved, sentIn: broughtNone(sentIn, saved.seq) } } } : kept).catch(() => {});
          }
          return was;
        });
        // An app that lets answers wait for each other hears until when.
        const held = body.group === true && delivered === 'waiting' ? await delivery.peek(id, body.round, body.seq).catch(() => null) : null;
        return json(res, delivered ? 200 : 409, { delivery: delivered, ...(held?.detail === 'grouping' && { detail: held.detail, sendAt: held.sendAt }) });
      }
      if (what === 'answers' && post) {
        const body = await readBody(req), { seq } = body;
        let round, refused, keeps;
        const wrote = await writeAnswers(id, dir, async (was, set) => {
          round = set.round ?? 1;
          const before = was.rounds?.[round], current = before?.seq ?? 0;
          const refuse = message => { refused = { saved: false, round, seq: current, canceled: canceledStamp(was), message }; return was; };
          // Compare inside the queue. A newer device clock says nothing about which answers that page saw.
          if (body.round !== round) return refuse('This page is on an older round.');
          if (body.expectedSeq !== current || !Number.isSafeInteger(seq) || seq <= current) return refuse('Reload the saved picks first.');
          if (body.expectedCanceled !== undefined && body.expectedCanceled !== canceledStamp(was)) return refuse('Something here was canceled or brought back since.');
          if (body.stamp !== undefined && body.stamp !== stamp()) return refuse('The questions changed since.');
          const source = revisitsHistory(set, body) ? readQuestions(dir, set) : set, 
            // A page from before settings were kept doesn't send any. Leaving them out is not taking them back.
            next = clean(source, { ...body, tried: body.tried ?? before?.tried });
          // Refuse a partial save rather than drop someone's words.
          const lostNote = Object.entries(body.notes ?? {}).some(([key, text]) => next.notes[key] !== String(text).trim());
          const lostMark = Object.entries(body.marks ?? {}).some(([key, list]) => list.some((mark, i) => next.marks[key]?.[i]?.text !== String(mark.text).trim()));
          if (lostNote || lostMark) return refuse('A note or picture comment could not be saved.');
          if (body.explore) next.explore = body.explore;
          const prints = await commentPrints(home, source, next, before, body.prints);
          if (Object.keys(prints).length) next.prints = prints;
          const problem = comparisonProblem(source, next);
          if (problem) return refuse(problem);
          // A comment that was sent is never part of the next answer too. Without a conversation, saving is all there is to sending.
          if (before) {
            const kept = (before.keepOpen ?? []).length > 0, owner = kept && await delivery.requestInfo(id, set, before.seq), sent = kept && (!owner || !!owner.delivery);
            movesOn(source, next, before, sent);
            // A page that doesn't know about this sends the same unsent words again, and they are still only a comment.
            if (kept && !sent && body.keepOpen === undefined) next.keepOpen = before.keepOpen.filter(key => source.questions.some(q => q.id === key && onlyComment(q, { ...next, keepOpen: [key] }) && JSON.stringify([next.notes[key], next.marks[key]]) === JSON.stringify([before.notes?.[key], before.marks?.[key]])));
          }
          if (body.keepOpen !== undefined) {
            const wrong = commentProblem(source, next, body.keepOpen);
            if (wrong) return refuse(wrong);
            next.keepOpen = [...new Set(body.keepOpen)];
          }
          if (!next.keepOpen?.length) delete next.keepOpen;
          keeps = next.keepOpen;
          Object.assign(next, { seq, savedAt: new Date().toISOString() });
          // A draft brings nothing to anyone. That is written down when it is sent.
          if (!await delivery.draftFile(id, round)) next.sentIn = broughtBy(source, next, before, { sent: false });
          return { ...was, set: id, rounds: { ...was.rounds, [round]: next } };
        });
        if (refused) return json(res, 409, refused);
        // Answering takes a cancel back, so a page that keeps track needs to know what is still canceled for its next save. This is as of this save. A later cancel is news to it.
        return json(res, 200, { saved: true, round, seq, ...(keeps && { keepOpen: keeps }), ...(body.expectedCanceled !== undefined && { canceled: canceledStamp(wrote) }) });
      }
      return send(res, 404, 'Not found');
    } catch (error) {
      if (!error.status) console.error(new Date().toISOString(), req.method, req.url, error.message);
      return res.headersSent ? res.destroy() : send(res, error.status ?? 500, error.status ? error.message : 'Could not read or save this page.');
    }
  }
  return { handle, small, topic, topics: find, delivery, teller, board };
}
