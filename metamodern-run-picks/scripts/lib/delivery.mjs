/** Sends one exact submission to the conversation that asked for it, in T3 Code when it runs there.
 * Only that conversation can register itself, from this computer. Neither the page nor a topic file can
 * supply a command, a destination or a prompt. The message names a saved snapshot, never the person's own words. */
import { mkdir, readFile, readdir, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { claudeReceived, codexReceived, dispatch, historyLength, ranInT3 } from './dispatch.mjs';
import { exclusive, readAnswers, readQuestions } from './history.mjs';
import { CLI, TOPIC_ID, findTopics, stateHome } from './project.mjs';
import { has, openQuestions, optionNotes } from './rules.mjs';
import { importedAs, t3Caller, t3Received, t3Send, t3Thread } from './t3.mjs';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const STALE = 180_000;
/** How long to leave a send that may have arrived before looking again, and how long it's still worth it. */
const DOUBT = 60_000, DAY = 86_400_000;
/** How long work on an answer may take before Picks asks what came of it. */
const UNDER_WAY = 7_200_000;
/** How long answers of one round wait for each other, when an app asks for it. Counted from the first one. */
const GROUP = 120_000;
const inbox = () => path.join(stateHome(), 'inbox');
const SIGNAL = /^([\da-f-]{36})\.([a-z0-9-]+)\.(\d+)\.(\d+)\.([A-Za-z0-9][A-Za-z0-9._-]*)$/i;
/** Why a submission still waits, when the person can do something about it: the conversation is closed, or holds the message for an OK,
 * T3 Code isn't running, has no thread for it or an archived one, or the thread waits for an answer to its own question. Anything else is a problem. */
const WHY = ['closed', 'held', 'off', 'lost', 'asking', 'problem'];
/** A running turn's hook gets the first few seconds. Each try after that waits longer, up to half a minute. */
const pause = tries => Math.min(3000 * 2 ** tries, 30_000);

async function read(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
/** Writes it beside its place and then renames it, so nobody ever reads half a file. */
async function whole(file, value) {
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(temp, JSON.stringify(value), { mode: 0o600 });
  await rename(temp, file);
}
/** A single atomic rename decides whether the hook or a repeat tap gets a waiting submission. */
async function claim(from, to) {
  try { await rename(from, to); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

/** Codex names its thread. Claude Code names its session. A conversation has one or the other.
 * Inside T3 Code it also has T3's thread, which stays the same when T3 starts a new session in it. */
export function caller() {
  const t3 = t3Caller(), thread = process.env.CODEX_THREAD_ID;
  if (uuid.test(thread)) return { thread, app: 'codex', t3 };
  const session = process.env.CLAUDE_CODE_SESSION_ID;
  return uuid.test(session) ? { thread: session, app: 'claude', t3 } : null;
}
/** A round asked before the conversation moved to T3 Code names only the session. T3's thread carries that id. */
const same = (owner, me) => !!owner && !!me && (owner.thread === me.thread || (!!me.t3 && me.t3 === (owner.t3 ?? importedAs(owner))));

/** Writes down the T3 thread of a round that names only a session. The rest of the file stays as it was. */
async function moved(file, owner, t3) {
  const next = { ...owner, t3 }, temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(temp, JSON.stringify(next), { mode: 0o600 });
  await rename(temp, file);
  return next;
}

/** What an agent says back about an answer: plain text on one line, short enough for a phone. */
const MOST = 240;
export function shortWords(text, what) {
  const plain = String(text ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim(), long = [...plain].length;
  if (!/[\p{L}\p{N}]/u.test(plain)) throw Error(`${what} has no words yet. Write one or two sentences.`);
  if (long > MOST) throw Error(`${what} has ${long} characters. ${MOST} is the most, so say it shorter.`);
  return plain;
}

/** The command that saves them. The words come in on standard input behind a quoted EOF, because a shell changes amounts and runs backticks in anything else.
 * The example has no words, so nobody can send it as it is. */
export const sayCommand = (id, what = '') => `node ${CLI} reply ${id}${what} <<'EOF'\n…\nEOF`;

/** All that an answer says about one question or named field, to tell whether it's new. */
const words = (rd, id) => JSON.stringify([...['picks', 'explore', 'more', 'no', 'marks', 'tried'].map(k => rd?.[k]?.[id] ?? null),
  Object.entries(rd?.notes ?? {}).filter(([key]) => key === id || key.startsWith(id + ':')).sort(([a], [b]) => (a < b ? -1 : 1)),
  ...['none', 'decided'].map(k => Array.isArray(rd?.[k]) && rd[k].includes(id))]);

export function deliveryFor(project) {
  const key = path.basename(project.state);
  const folder = (id, round) => {
    if (!TOPIC_ID.test(id) || !Number.isSafeInteger(round) || round < 1) throw Error('Invalid picks round');
    return path.join(project.state, 'requests', id, String(round));
  };
  const waitingFile = (thread, id, round, seq) => path.join(inbox(), [thread, key, round, seq, id].join('.'));
  const ownerFile = (id, round) => path.join(folder(id, round), 'recipient.json');
  const ownerOf = async (id, round) => {
    const owner = await read(ownerFile(id, round));
    return owner && uuid.test(owner.thread) ? owner : null;
  };

  async function register(id, round, name) {
    const me = caller(), { thread, app, t3 } = me ?? {};
    if (!thread) throw Error('Run this from the Codex or Claude Code conversation that is asking the questions.');
    if (!name?.trim() || name.length > 80) throw Error('Add the conversation\'s short name, up to 80 characters.');
    const dir = folder(id, round), file = path.join(dir, 'recipient.json');
    await mkdir(dir, { recursive: true, mode: 0o700 });
    try { await writeFile(file, JSON.stringify({ thread, name: name.trim(), app, t3 }), { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const owner = await read(file);
    if (!await mine(id, round, me)) throw Error('This round already belongs to ' + owner.name + '.');
    return owner.name;
  }
  /** Whether a round belongs to this conversation. Asking from inside T3 Code also notes where it runs now. */
  async function mine(id, round, me = caller()) {
    const owner = await ownerOf(id, round);
    if (!same(owner, me)) return false;
    if (me.t3 && !owner.t3) await moved(ownerFile(id, round), owner, me.t3);
    return true;
  }

  /** The person's own Hold or Put back opens a round for the conversation that owns the last one. Nobody else is named. */
  async function carry(id, from, to) {
    const owner = await ownerOf(id, from);
    if (!owner) return null;
    const dir = folder(id, to);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await writeFile(path.join(dir, 'recipient.json'), JSON.stringify(owner), { flag: 'wx', mode: 0o600 });
    return owner.name;
  }

  /** A connected round keeps its draft here, outside the project, until the person submits it. */
  const draftFile = async (id, round) => (await ownerOf(id, round) ? path.join(folder(id, round), 'draft.json') : null);
  async function withDraft(id, set, answers) {
    const round = set.round ?? 1, file = await draftFile(id, round), draft = file && await read(file);
    if (!draft || draft.seq <= (answers.rounds?.[round]?.seq ?? 0)) return answers;
    // What was sent before stays in view while they write something new.
    const earlier = Object.entries(answers.rounds?.[round]?.sentIn ?? {}).filter(([, it]) => it.earlier?.length).map(([key, it]) => [key, { earlier: it.earlier }]);
    return { ...answers, rounds: { ...answers.rounds, [round]: earlier.length ? { ...draft, sentIn: Object.fromEntries(earlier) } : draft } };
  }

  /** Whether something unsent is newer than what was saved. */
  const newerDraft = async (id, round, seq) => { const draft = await read(path.join(folder(id, round), 'draft.json')); return !!draft && draft.seq > (seq ?? 0); };

  const places = (thread, id, round, seq) => {
    const stem = path.join(folder(id, round), String(seq));
    return { stem, pending: stem + '.pending', unsure: stem + '.unconfirmed.json', signal: waitingFile(thread, id, round, seq) };
  };
  /** Answers that wait for the others of their round. They're outside the inbox, so no hook takes one early, and they outlast a stopped server. */
  const groups = path.join(project.state, 'grouping'), groupFile = (id, round, seq) => path.join(groups, [round, seq, id, 'json'].join('.'));
  async function grouped(id, round) {
    const names = await readdir(groups).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    return names.map(name => /^(\d+)\.(\d+)\.(.+)\.json$/.exec(name)).filter(Boolean).map(([, r, seq, topic]) => ({ id: topic, round: Number(r), seq: Number(seq) }))
      .filter(one => id === undefined || (one.id === id && one.round === round)).sort((a, b) => a.seq - b.seq);
  }
  /** What a waiting file says. Its name alone has the topic, the round and the revision, so one that can't be read still goes, and now: nothing older may hold up an
   * answer. Nobody knows then what is new in it, and the submission itself has everything. */
  async function waits(id, round, seq) {
    try {
      const note = await read(groupFile(id, round, seq));
      if (!note) return null;
      if (Array.isArray(note.brings) && note.brings.every(one => Number.isSafeInteger(one?.seq) && (one.about === null || Array.isArray(one.about))) && Date.parse(note.sendAt)) return note;
    } catch (error) { console.error(new Date().toISOString(), 'delivery', id, round, seq, 'A waiting file could not be read:', error.message); }
    return { sendAt: new Date(0).toISOString(), damaged: true, brings: [{ seq, about: null }] };
  }
  const groupState = async (id, round, seq) => { const note = await waits(id, round, seq); return note && { delivery: 'waiting', detail: 'grouping', sendAt: note.damaged ? new Date().toISOString() : note.sendAt }; };
  /** The revision whose message brings this one. Its own, unless it went together with a newer one. */
  async function bringer(id, round, seq) {
    for (let at = seq; ;) { const on = await read(path.join(folder(id, round), at + '.with.json')); if (!on) return at; at = on.seq; }
  }
  /** Where a revision is that went with a newer one. It can be recorded by itself, and is never anywhere else. */
  async function together(id, round, seq, state) {
    const at = await bringer(id, round, seq);
    if (at === seq) return null;
    return await read(path.join(folder(id, round), seq + '.recorded.json')) ? { delivery: 'recorded' } : state(at);
  }
  /** Which questions, named fields and things that were heard an answer says something new about, compared with the one sent before it. */
  async function newIn(id, round, seq, set, saved) {
    const before = Math.max(0, ...(await readdir(folder(id, round))).map(name => Number(/^(\d+)\.json$/.exec(name)?.[1] ?? 0)).filter(n => n < seq));
    const was = before ? (await read(path.join(folder(id, round), before + '.json')).catch(() => null))?.answers : null;
    // A comment that was sent isn't in the next answer any more. That is nothing new.
    return [...[...set.questions, ...(set.noteFields ?? [])].map(item => item.id).filter(key => words(saved, key) !== words(was?.keepOpen?.includes(key) ? null : was, key)),
      ...(set.heard ?? []).map(h => h.id).filter(key => !!saved?.notWhatIMeant?.includes(key) !== !!was?.notWhatIMeant?.includes(key)).map(key => 'heard:' + key)];
  }
  /** Puts everything that waits in a round into one message, in the newest revision's name, and claims it. A stop at any point loses nothing and tells nothing
   * twice: the newest one's note names the others before they let go of their own, and the next try goes on from there. */
  async function gather(owner, id, round) {
    return exclusive(folder(id, round), async () => {
      const all = await grouped(id, round), newest = all.at(-1)?.seq;
      if (!newest) return null;
      // A revision whose own file was damaged may be known from another one.
      const notes = await Promise.all(all.map(one => waits(id, round, one.seq))), brings = [...new Map(notes.flatMap(note => note.brings).sort((a, b) => !!a.about - !!b.about).map(one => [one.seq, one])).values()].sort((a, b) => a.seq - b.seq);
      const files = places(owner.thread, id, round, newest), own = groupFile(id, round, newest);
      // None of these that they took back again before it went out is no news.
      const last = (await read(files.stem + '.json').catch(() => null))?.answers, now = brings.map(one => ({ ...one, none: one.none?.filter(key => last?.none?.includes(key)) }));
      await whole(own, { ...notes.at(-1), at: new Date(), brings, message: messageFor(id, round, newest, now), from: await historyLength(owner.app, owner.thread) });
      for (const { seq } of all.slice(0, -1)) {
        await whole(path.join(folder(id, round), seq + '.with.json'), { seq: newest });
        await unlink(groupFile(id, round, seq));
      }
      const release = hold(files.pending);
      if (await claim(own, files.pending)) return { ...files, release };
      release();
      return null;
    });
  }
  /** The messages this server is bringing right now. Their claims are never a stopped server's, however old the clock makes them look, such as after the computer slept. */
  const bringing = new Map();
  const hold = pending => {
    bringing.set(pending, (bringing.get(pending) ?? 0) + 1);
    let held = true;
    return () => { if (!held) return; held = false; const n = bringing.get(pending) - 1; if (n) bringing.set(pending, n); else bringing.delete(pending); };
  };
  /** Takes a claim a stopped server left. It may just have been sent, so it gets its time of doubt from now. */
  async function leftOver(pending, unsure) {
    if (!await claim(pending, unsure)) return false;
    await utimes(unsure, new Date(), new Date()).catch(() => {});
    return true;
  }
  const looked = new Map();
  /** Where one revision is, with a short reason when the person can do something about it. */
  async function stateOf(owner, id, round, seq) {
    if (!Number.isSafeInteger(seq) || seq < 1) return {};
    const { stem, pending, unsure, signal } = places(owner.thread, id, round, seq);
    const held = await groupState(id, round, seq) ?? await together(id, round, seq, at => stateOf(owner, id, round, at));
    if (held) return held;
    // Look at the inbox first, so a claim happening now cannot look like an unsent draft.
    const kept = await read(signal);
    if (kept) return { delivery: 'waiting', detail: WHY.find(why => kept[why]) };
    for (const delivery of ['recorded', 'steered', 'sent']) if (await read(`${stem}.${delivery}.json`)) return { delivery };
    const queued = await read(stem + '.queued.json');
    if (queued) return { delivery: queued.t3 && await turnedUp(owner, queued, stem, stem + '.queued.json') ? 'sent' : 'queued' };
    const claimed = await stat(pending).catch(() => null);
    if (claimed && (bringing.has(pending) || Date.now() - claimed.mtimeMs <= STALE)) return { delivery: 'waiting' };
    // A server that stopped halfway leaves its claim behind. The message may have gone.
    if (claimed) await leftOver(pending, unsure);
    const note = await read(unsure);
    if (!note) return {};
    // It can still turn up.
    return { delivery: (note.t3 || owner.app === 'claude') && await turnedUp(owner, note, stem, unsure) ? 'sent' : 'unconfirmed' };
  }
  /** Whether a message is in its conversation: true, false, or null when nothing can say. A send through T3 Code is looked for there. */
  const received = ({ app, thread }, { t3, items, message, from }) => (t3 ? t3Received(t3, message, items) : app === 'claude' ? claudeReceived(thread, message, from) : codexReceived(thread, message));
  /** Asks at most every few seconds, because the page asks this often. T3's command takes longer, so the page never waits for it. */
  async function turnedUp(owner, note, stem, file) {
    if (Date.now() - (looked.get(stem) ?? 0) <= (note.t3 ? 10_000 : 3000) || (note.t3 && Date.now() - Date.parse(note.at) > DAY)) return false;
    looked.set(stem, Date.now());
    const look = received(owner, note).then(there => there === true && claim(file, stem + '.sent.json')).catch(() => false);
    return note.t3 ? false : look;
  }
  async function requestInfo(id, set, seq) {
    const round = set.round ?? 1, owner = await ownerOf(id, round);
    return owner && { name: owner.name, threadId: owner.thread, app: owner.app, t3: owner.t3, ...await stateOf(owner, id, round, seq) };
  }
  const destination = async (id, set, seq) => (set.done || set.parked ? null : requestInfo(id, set, seq));

  /** What is still open when a message goes out, so nobody takes part of an answer for all of it. Null when it can't be read, or the round is over. */
  function stillOpen(id, round) {
    try {
      const { dir } = findTopics(project).topics.get(id), set = readQuestions(dir);
      return (set.round ?? 1) === round && !set.done && !set.parked ? openQuestions(set, readAnswers(dir)).map(q => q.id) : null;
    } catch { return null; }
  }
  function messageFor(id, round, seq, brings = []) {
    const open = stillOpen(id, round), kept = [...new Set(brings.flatMap(one => one.kept ?? []))], named = keys => keys.map(key => `"${key}"`).join(' and ');
    // A later answer in the same message can have settled what they first only wrote about.
    const waiting = kept.filter(key => open?.includes(key)), settled = open ? kept.filter(key => !waiting.includes(key)) : [], none = [...new Set(brings.flatMap(one => one.none ?? []))];
    return `${project.person} submitted picks for "${id}", round ${round}, revision ${seq}, in ${project.root}. `
      + `Read the complete submission in ${path.join(folder(id, round), seq + '.json')}. Follow the ${project.skill} skill. `
      + 'Check every choice, typed note, comment on an option and picture comment, and open the marked pictures. '
      + `Record this exact revision with: node ${CLI} record ${id} --seq=${seq} . `
      + 'It ends with a command that saves one or two sentences for them: what you understood and what happens next. Run that before you start the work. '
      + (brings.length > 1 ? `This message brings ${brings.length} answers. New in each: ${brings.map(one => `revision ${one.seq}: ${one.about ? one.about.join(', ') || 'nothing' : 'read it to see'}`).join('; ')}. `
        + `Recording revision ${seq} records them all. Then save a sentence or two for each of the others too, with --seq=<its revision> in that last command. ` : '')
      + 'Do not apply a newer draft. Leave unanswered questions open. '
      + (!open ? '' : open.length ? `This round still has ${open.length} open question${open.length === 1 ? '' : 's'}: ${open.join(', ')}. Start on what is answered, unless it depends on an open one. ` : 'Nothing is open any more. ')
      + (waiting.length ? `What they wrote on ${named(waiting)} is only a comment. Reply to it, and keep the question open. ` : '')
      // The round is over, or can't be read. Then nobody can tell whether it was answered since.
      + (!open && kept.length ? `They sent a comment on ${named(kept)}. Reply to it. ` : '')
      + (none.length ? `They chose none of the options on ${named(none)}. Make new ones, and go by their comment if they wrote one. ` : '')
      + (settled.length ? `Before they answered ${named(settled)}, they also sent a comment on it, which is under "said". Reply to that too. ` : '')
      + `Then tell ${project.person} the same in this conversation, with the number of notes and picture comments. The Picks page sent this and cannot read what you write here.`;
  }

  /** `group` lets this answer wait for the others of its round. Any other send takes along what waits there, so it all arrives in one message. */
  async function deliver(id, set, saved, mode, pictures, { group = false } = {}) {
    const round = set.round ?? 1, { seq } = saved;
    const recipient = await destination(id, set, seq);
    if (!recipient || !['steer', 'queue', 'again'].includes(mode)) throw Error('Invalid delivery');
    const { threadId, app, delivery } = recipient, owner = await ownerOf(id, round), files = places(threadId, id, round, await bringer(id, round, seq)), { stem, pending } = files;
    // Only a tap on Resend repeats what may already be there. A repeat of the first tap never does.
    const again = delivery === 'unconfirmed' && mode === 'again';
    if (delivery && delivery !== 'waiting' && !again) return delivery;
    const release = hold(pending);
    try {
      /** Sends everything that waits in this round now. Whoever was quicker has it already. */
      const gathered = async () => {
        const taken = await gather(owner, id, round);
        return taken ? hand(owner, ownerFile(id, round), taken, mode, { first: false, now: false, look: false }) : (await destination(id, set, seq)).delivery;
      };
      if (recipient.detail === 'grouping') return group ? 'waiting' : await gathered();
      if (delivery) {
        if (!await claim(again ? files.unsure : files.signal, pending)) return (await destination(id, set, seq)).delivery;
      } else {
        const touched = item => ['picks', 'explore', 'more', 'no', 'marks', 'notes'].some(k => saved[k]?.[item.id]) || saved.none?.includes(item.id) || optionNotes(item, saved).length > 0;
        // What is new in it, for whoever asks later which answer a reply is about. When that can't be told, it is left out, and nothing waits for it.
        const about = await newIn(id, round, seq, set, saved).catch(() => null), none = (about ?? []).filter(key => saved.none?.includes(key) && set.questions.some(q => q.id === key && (q.kind === 'one' || q.kind === 'several')));
        const snapshot = { id, round, about: about ?? undefined, answers: saved, questions: set.questions.filter(item => (item.round ?? 1) === round || touched(item)), noteFields: set.noteFields, heard: set.heard, ask: set.ask, branch: set.branch, pictures };
        const others = await grouped(id, round);
        if (group || others.length) {
          const yes = set.questions.some(q => q.kind === 'go' && (about ?? [q.id]).includes(q.id) && has(saved.picks?.[q.id]) && saved.picks[q.id] !== 'notyet'), now = Date.now();
          // The first one sets the time for all.
          const notes = (await Promise.all(others.map(one => waits(id, round, one.seq)))).filter(Boolean), damaged = notes.some(note => note.damaged), first = notes.find(note => !note.damaged)?.sendAt;
          await mkdir(groups, { recursive: true, mode: 0o700 });
          await whole(stem + '.json', snapshot);
          await whole(groupFile(id, round, seq), { at: new Date(now), sendAt: first ?? new Date(now + GROUP).toISOString(), brings: [{ seq, about, ...(saved.keepOpen?.length && { kept: saved.keepOpen }), ...(none.length && { none }) }] });
          // A yes to a step never waits, and nothing waits beside a file that can't be read.
          return group && !yes && !damaged ? 'waiting' : await gathered();
        }
        const note = { at: new Date(), message: messageFor(id, round, seq, [{ seq, kept: saved.keepOpen, none }]), from: await historyLength(app, threadId) };
        await writeFile(pending, JSON.stringify(note), { flag: 'wx', mode: 0o600 });
        try { await writeFile(stem + '.json', JSON.stringify(snapshot, null, 2), { mode: 0o600 }); }
        catch (error) { await unlink(pending); throw error; }
      }
      return await hand(owner, ownerFile(id, round), files, mode === 'again' ? 'steer' : mode, { first: !delivery, now: !!delivery, look: again });
    } finally { release(); }
  }

  /** Brings a short message about finished work the person looked at. It has a place of its own beside the round's submissions, and the same receipts.
   * Calling it again for the same one does nothing, unless the person asked to look again for one that nobody can confirm. */
  async function tell(id, round, seq, message, { again = false } = {}) {
    const owner = await ownerOf(id, round);
    if (!owner) return null;
    const files = places(owner.thread, id, round, seq), { delivery } = await stateOf(owner, id, round, seq);
    if (await read(files.stem + '.withdrawn.json')) return null;
    if (delivery === 'unconfirmed' && again) { if (!await claim(files.unsure, files.pending)) return delivery; }
    else if (delivery) return delivery;
    else {
      try { await writeFile(files.pending, JSON.stringify({ at: new Date(), message, looks: true, from: await historyLength(owner.app, owner.thread) }), { flag: 'wx', mode: 0o600 }); }
      catch (error) { if (error.code === 'EEXIST') return 'waiting'; await unlink(files.pending).catch(() => {}); throw error; }
    }
    return hand(owner, ownerFile(id, round), files, 'steer', { first: false, now: again, look: again }).catch(() => 'waiting'); // Already logged and kept.
  }
  /** Takes back a look message a newer one replaces, so the older news never arrives last. True when it never went, false while it is just being sent,
   * null when it went or may have. One that may have is never repeated by itself any more. */
  async function withdraw(id, round, seq) {
    const owner = await ownerOf(id, round);
    if (!owner) return null;
    const { stem, pending, unsure, signal } = places(owner.thread, id, round, seq), back = stem + '.withdrawn.json';
    if (await read(back)) return true;
    await stateOf(owner, id, round, seq); // Settles a claim a stopped server left.
    const last = async (note, from) => { await writeFile(unsure + '.tmp', JSON.stringify({ ...note, retried: true }), { mode: 0o600 }); await rename(unsure + '.tmp', unsure); if (from !== unsure) await unlink(from); return null; };
    if (await claim(signal, pending)) {
      const note = await read(pending);
      if (note.look || note.held) return last(note, pending);
      await rename(pending, back);
      return true;
    }
    if (await stat(pending).catch(() => null)) return false;
    const note = await read(unsure);
    return note && !note.retried ? last(note, unsure) : null;
  }
  /** Where one answer stands, from what is written down, and nothing else: it never looks again, moves a file or sends. */
  async function peek(id, round, seq) {
    const owner = await ownerOf(id, round);
    if (!owner) return { delivery: null };
    const held = await groupState(id, round, seq) ?? await together(id, round, seq, at => peek(id, round, at));
    if (held) return held;
    const { stem, pending, unsure, signal } = places(owner.thread, id, round, seq), kept = await read(signal);
    if (kept) return { delivery: 'waiting', detail: WHY.find(why => kept[why]) };
    for (const delivery of ['recorded', 'steered', 'sent', 'queued']) if (await read(`${stem}.${delivery}.json`)) return { delivery };
    const claimed = await stat(pending).catch(() => null);
    if (claimed) return { delivery: bringing.has(pending) || Date.now() - claimed.mtimeMs <= STALE ? 'waiting' : 'unconfirmed' };
    return { delivery: await read(unsure) ? 'unconfirmed' : null };
  }
  const owned = async (id, round) => !!await ownerOf(id, round);
  const where = async (id, round, seq) => { const owner = await ownerOf(id, round); return owner ? stateOf(owner, id, round, seq) : {}; };

  /** Takes a claimed submission to its conversation, then leaves one receipt or puts it back in the inbox. */
  async function hand(owner, ownedIn, files, mode, how) {
    const release = files.release ?? hold(files.pending);
    try { return await bring(owner, ownedIn, files, mode, how); } finally { release(); }
  }
  async function bring(owner, ownedIn, { stem, pending, unsure, signal }, mode, { first, look, quiet, now }) {
    await utimes(pending, new Date(), new Date());
    const note = await read(pending), { at, message, from, looks, tries = 0, held, look: doubt, retried } = note, check = look || doubt;
    let { t3, items } = note;
    const put = async (file, more) => { await writeFile(pending, JSON.stringify({ at, message, from, looks, retried, t3, items, ...more }), { mode: 0o600 }); await rename(pending, file); };
    const keep = async why => {
      if (await read(stem + '.recorded.json')) { await rename(pending, stem + '.steered.json'); return 'recorded'; }
      await mkdir(inbox(), { recursive: true, mode: 0o700 });
      // A held message, or one that may be there already, stays marked, so no later try repeats it without looking.
      await put(signal, { held, look: check, ...why, tries: first ? 0 : tries + 1 });
      return 'waiting';
    };
    /** T3 Code when the conversation runs there, else Claude Code or Codex directly. It is never started again outside T3 once it is there. */
    async function reach() {
      const id = owner.t3 ?? importedAs(owner), place = await t3Thread(id), listed = ['idle', 'busy', 'asking'].includes(place.state);
      if (!owner.t3 && !(listed && place.ran)) {
        if (!listed && place.state !== 'none' && await ranInT3(owner.app, owner.thread)) return place.state === 'off' ? 'off' : 'lost';
        if (held && quiet) return 'held';
        // T3 also lists conversations that still run in their own app. An open one is told there. A closed one goes to T3, or waits
        // until T3 has it. Resuming it here would say "sent" while nobody sees the reply.
        const elsewhere = listed || ['off', 'missing', 'archived'].includes(place.state);
        const direct = await dispatch(owner.app, owner.thread, message, mode, project.name, { now, quiet: quiet || elsewhere, from });
        if (direct !== 'closed' || !elsewhere) return direct;
      }
      if (!listed) return place.state === 'off' ? 'off' : 'lost';
      if (!owner.t3) await moved(ownedIn, owner, id);
      if (place.state === 'asking') return 'asking'; // T3 would take the message as the answer to the conversation's own question.
      if (place.state === 'busy' && mode === 'steer' && !now) return 'waiting';
      // Written down first, so a send cut off here is looked for in T3.
      ({ t3, items } = { t3: id, items: place.items });
      await writeFile(pending, JSON.stringify({ ...note, t3, items }), { mode: 0o600 });
      return t3Send(id, message);
    }
    const log = error => console.error(new Date().toISOString(), 'delivery', path.relative(project.state, stem), error.message);
    let there, result;
    // Look before a second send. A held message may have been let through, and an unconfirmed one may have been there all along.
    try { there = (check || held) && await received(owner, note); }
    catch (error) { log(error); return keep({ problem: error.message }); }
    // T3 may have it in a queue that doesn't show, or be closed. Asking again later costs nothing, and sending again could repeat it.
    if (t3 && there === null) return keep({ problem: 'T3 Code cannot say yet whether the message arrived' });
    if (await read(stem + '.recorded.json')) return keep(); // Recorded while this was on its way.
    try {
      result = there ? 'sent' : await reach();
    } catch (error) {
      log(error);
      if (error.uncertain) { await put(unsure, { problem: error.message }); return 'unconfirmed'; }
      if (error.final) { if (first) await unlink(pending); else await keep({ problem: error.message }); throw error; }
      return keep({ problem: error.message }); // Nothing was sent, so trying again is safe.
    }
    if (result === 'waiting') return keep();
    // The hook ignores a hold, so the next step or prompt there still brings these in.
    if (WHY.includes(result)) return keep({ [result]: true });
    await rename(pending, `${stem}.${result}.json`);
    if (result === 'queued' && !t3) confirmLater(owner.thread, message, stem);
    return result;
  }

  /** A hook runs only while a turn does, and a background task keeps a finished conversation busy.
   * So whatever is still in the inbox after a few seconds goes to its conversation directly. */
  let sweeping = false, lookedAt = 0, looking = null;
  const going = new Set(); // A slow one never holds up the rest. Each starts Claude Code, so only a few go at once.
  async function sweep(clock = Date.now()) {
    if (sweeping) return;
    sweeping = true;
    try {
      // On its own, because T3 Code or a long history can take a while to answer, and the inbox shouldn't wait for that.
      if (!looking && clock - lookedAt >= 30_000) { lookedAt = clock; looking = lookAgain(clock).finally(() => { looking = null; }); }
      for (const { id, round, due } of await dueGroups(clock)) {
        if (going.size >= 3) break;
        if (!due) continue;
        const owner = await ownerOf(id, round);
        if (!owner) continue;
        const job = gather(owner, id, round).then(files => files && hand(owner, ownerFile(id, round), files, 'steer', { first: false, now: false, quiet: true }))
          .catch(error => console.error(new Date().toISOString(), 'delivery', id, round, error.message)).finally(() => going.delete(job));
        going.add(job);
      }
      for (const file of await waitingFiles()) {
        const [, thread, place, round, seq, id] = SIGNAL.exec(file) ?? [];
        if (going.size >= 3) break;
        if (place !== key) continue;
        const files = places(thread, id, Number(round), Number(seq)), owner = await ownerOf(id, Number(round));
        const kept = await stat(files.signal).catch(() => null), note = kept && await read(files.signal);
        if (owner?.thread !== thread || !note || clock - kept.mtimeMs < pause(note.tries ?? 0)) continue;
        const release = hold(files.pending);
        if (!await claim(files.signal, files.pending).catch(error => { release(); throw error; })) { release(); continue; }
        const job = hand(owner, ownerFile(id, Number(round)), { ...files, release }, 'steer', { now: true, quiet: true }).catch(() => {}).finally(() => going.delete(job)); // Already logged and kept.
        going.add(job);
      }
    } finally { sweeping = false; }
  }
  /** The rounds with answers that wait for each other, and whether it's time. They don't wait in a round that is over: nothing more comes in there. */
  async function dueGroups(clock) {
    const rounds = new Map();
    const all = await grouped();
    for (const one of all) if (!rounds.has(one.id + '.' + one.round)) rounds.set(one.id + '.' + one.round, one);
    const topics = rounds.size ? findTopics(project).topics : null;
    return Promise.all([...rounds.values()].map(async ({ id, round }) => {
      const over = () => { try { const set = readQuestions(topics.get(id).dir); return (set.round ?? 1) !== round || !!set.done || !!set.parked; } catch { return false; } };
      const notes = (await Promise.all(all.filter(one => one.id === id && one.round === round).map(one => waits(id, round, one.seq)))).filter(Boolean);
      return { id, round, due: notes.some(note => note.damaged || Date.parse(note.sendAt) <= clock) || (notes.length > 0 && over()) };
    }));
  }
  /** Everything a sweep started has finished. */
  const settled = () => Promise.all([looking, ...going]);

  /** A send that was cut off may have arrived. Nobody should have to notice and tap Resend, so look in the conversation's history.
   * If it isn't there, it goes back in the inbox, once. The recorder takes a revision only once, so a late copy changes nothing. */
  async function lookAgain(clock) {
    const requests = path.join(project.state, 'requests'), kept = await readdir(requests, { recursive: true }).catch(() => []);
    // A server that stopped between claiming a message and sending it leaves the claim. Nobody may be looking at the page to notice.
    for (const [i, file] of kept.entries()) if (file.endsWith('.pending')) try {
      const at = path.join(requests, file), unsure = file.slice(0, -8) + '.unconfirmed.json';
      if (!bringing.has(at) && clock - (await stat(at)).mtimeMs > STALE && !bringing.has(at) && await leftOver(at, path.join(requests, unsure))) kept[i] = unsure;
    } catch (error) { if (error.code !== 'ENOENT') console.error(new Date().toISOString(), 'delivery', file, error.message); }
    for (const file of kept) {
      const [, id, round, seq] = /^([^/\\]+)[/\\](\d+)[/\\](\d+)\.unconfirmed\.json$/.exec(file) ?? [];
      if (!id) continue;
      try {
        const owner = await ownerOf(id, Number(round));
        if (!owner) continue;
        const { stem, pending, unsure, signal } = places(owner.thread, id, Number(round), Number(seq));
        const age = clock - (await stat(unsure)).mtimeMs, note = await read(unsure);
        if (!note?.message || !(note.t3 || owner.app === 'claude') || note.retried || age < DOUBT || age > DAY) continue;
        if (await read(stem + '.recorded.json')) { await claim(unsure, stem + '.steered.json'); continue; }
        const newer = other => path.dirname(other) === path.dirname(file) && Number(/^(\d+)\.json$/.exec(path.basename(other))?.[1]) > Number(seq);
        if (!note.looks && kept.some(newer)) continue; // The person has sent a newer one.
        const there = await received(owner, note);
        if (there) await claim(unsure, stem + '.sent.json');
        if (there !== false) continue;
        // On its way back to the inbox it's this server's own, so a look at the page in between doesn't take it for a leftover.
        const release = hold(pending);
        try {
          if (!await claim(unsure, pending)) continue;
          await mkdir(inbox(), { recursive: true, mode: 0o700 });
          await writeFile(pending, JSON.stringify({ ...note, look: true, retried: true }), { mode: 0o600 });
          await rename(pending, signal);
        } finally { release(); }
      } catch (error) { console.error(new Date().toISOString(), 'delivery', file, error.message); }
    }
  }

  /** Recording also takes the revision out of the inbox, so the hook never brings it twice. */
  async function markRecorded(id, round, seq) {
    const { stem, signal } = places((await ownerOf(id, round)).thread, id, round, seq), at = new Date();
    // Recording it again keeps the first time.
    const mark = async file => { if (!(await read(file + '.recorded.json').catch(() => null))?.at) await whole(file + '.recorded.json', { at, closes: true }); };
    await mark(stem);
    await claim(signal, stem + '.steered.json');
    // The newest has everything in it, so the ones that came in its message, or still wait for it, are recorded too.
    const dir = folder(id, round), older = async () => (await grouped(id, round)).filter(one => one.seq <= seq), held = await older(), brought = new Set([seq, ...held.map(one => one.seq)].map(Number));
    for (const name of await readdir(dir)) { const one = Number(/^(\d+)\.with\.json$/.exec(name)?.[1]); if (one && brought.has(await bringer(id, round, one))) await mark(path.join(dir, String(one))); }
    if (held.length) await exclusive(dir, async () => { for (const one of await older()) { await mark(path.join(dir, String(one.seq))); await unlink(groupFile(id, round, one.seq)); } });
  }

  /** The newest revision of a round that was recorded before this one, or 0. Its record showed everything up to there. */
  const recordedBefore = async (id, round, seq) => Math.max(0, ...(await readdir(folder(id, round)).catch(() => [])).map(name => Number(/^(\d+)\.recorded\.json$/.exec(name)?.[1] ?? 0)).filter(n => n < seq));
  /** What this conversation recorded in this project and never said the end of, oldest first. Each is given once. Only what was recorded since Picks asks for it, and
   * only the last answer of a round, because the ones before it are part of it. One from the last two hours may still be under way. */
  async function unclosed({ but, most = 5, clock = Date.now() } = {}) {
    const me = caller(), requests = path.join(project.state, 'requests'), last = new Map();
    if (!me) return [];
    for (const file of await readdir(requests, { recursive: true }).catch(() => [])) {
      const [, id, round, seq] = /^([^/\\]+)[/\\](\d+)[/\\](\d+)\.recorded\.json$/.exec(file) ?? [], key = id + '/' + round;
      if (id && !(last.get(key)?.seq > Number(seq))) last.set(key, { id, round: Number(round), seq: Number(seq) });
    }
    const found = [];
    for (const one of last.values()) try {
      // The one they're recording right now, also when they record it again.
      if (but && one.id === but.id && one.round === but.round && one.seq === but.seq) continue;
      const stem = path.join(folder(one.id, one.round), String(one.seq)), { at, closes } = await read(stem + '.recorded.json') ?? {};
      if (!closes || clock - Date.parse(at) < UNDER_WAY || (await read(stem + '.reply.json'))?.did || await read(stem + '.reminded.json') || !same(await ownerOf(one.id, one.round), me)) continue;
      found.push({ ...one, at, stem });
    } catch { /* One that can't be read reminds nobody. */ }
    const now = found.sort((a, b) => (a.at < b.at ? -1 : 1)).slice(0, most);
    for (const { stem } of now) await whole(stem + '.reminded.json', { at: new Date(clock) });
    return now.map(({ stem, ...one }) => one);
  }

  /** The receipts of single questions in one saved answer: of the send that last changed each, and of every comment sent on it, but only when that send was about this
   * one question. A reply to a send about several could be about any of them, so it is left out, and so is anything from before sends said what they were about. */
  async function receiptsOf(id, round, seq) {
    const dir = folder(id, round), seqs = (await readdir(dir)).map(name => Number(/^(\d+)\.json$/.exec(name)?.[1] ?? 0)).filter(n => n && n <= seq).sort((a, b) => b - a), all = new Map();
    for (const n of seqs) all.set(n, await read(path.join(dir, n + '.json')).catch(() => null));
    const now = all.get(seq), out = [];
    // A question from an earlier round can have only a comment here, and then it isn't among the questions that were asked.
    for (const key of new Set([...(now?.questions ?? []).map(q => q.id), ...(now?.answers?.said ?? []).map(s => s.question)])) {
      const from = new Set((now.answers?.said ?? []).filter(s => s.question === key).map(s => s.seq));
      for (const n of seqs) {
        const about = all.get(n)?.about;
        if (!Array.isArray(about)) break;
        if (!about.includes(key)) continue;
        from.add(n);
        break;
      }
      for (const n of [...from].sort((a, b) => a - b)) {
        const { about, answers } = all.get(n) ?? {};
        if (about?.length !== 1 || about[0] !== key || words(answers, key) === words(null, key)) continue;
        const received = await receivedOf(id, round, n);
        if (received) out.push({ questionId: key, received });
      }
    }
    return out;
  }

  /** That the conversation has this exact answer, since when, and what it said about it. Undefined until it is recorded.
   * It stands apart from the answer: no stamp or check that an answer depends on may ever read it. A file that can't be read says nothing.
   * `asked` says that the caller just read who asked. */
  async function receivedOf(id, round, seq, asked = false) {
    if (!Number.isSafeInteger(seq) || seq < 1 || (!asked && !await ownerOf(id, round).catch(() => null))) return undefined;
    const stem = path.join(folder(id, round), String(seq)), [recorded, said] = await Promise.all(['recorded', 'reply'].map(kind => read(`${stem}.${kind}.json`).catch(() => null)));
    return recorded?.at ? { seq, at: recorded.at, ...(said?.reply && { reply: said.reply }), ...(said?.did && { did: said.did }) } : undefined;
  }
  /** Every answer that was sent in a topic, newest first. */
  async function sentAnswers(id) {
    const names = async dir => { try { return await readdir(dir); } catch (error) { if (error.code === 'ENOENT') return []; throw error; } };
    const rounds = (await names(path.dirname(folder(id, 1)))).filter(name => /^[1-9]\d*$/.test(name)).map(Number).sort((a, b) => b - a), all = [];
    for (const round of rounds) {
      const files = await names(folder(id, round));
      all.push(...files.filter(name => /^\d+\.json$/.test(name)).map(name => ({ round, seq: Number(name.slice(0, -5)), recorded: files.includes(name.slice(0, -5) + '.recorded.json') })).sort((a, b) => b.seq - a.seq));
    }
    return all;
  }
  /** Saves what the conversation understood (`reply`) or did (`did`) with the answer it is about: the last one it recorded, or the one `seq` names.
   * The person's own answer is never touched. */
  async function say(id, words, seq) {
    const all = await sentAnswers(id), at = all.findIndex(a => (seq === undefined ? a.recorded : a.seq === seq)), one = all[at];
    if (!one?.recorded) throw Error(`${seq === undefined ? 'Nothing here is recorded yet' : `Revision ${seq} isn't recorded yet`}. First run: picks record ${id} --seq=<the delivered revision>`);
    if (words.reply && seq === undefined && at > 0) throw Error(`${project.person} sent a newer answer, revision ${all[0].seq}. Read and record that one first.`);
    if (!await mine(id, one.round)) throw Error(`Only the conversation that asked (${(await ownerOf(id, one.round))?.name}) can answer about this submission.`);
    const dir = folder(id, one.round), file = path.join(dir, one.seq + '.reply.json');
    // Its own turn, in this folder and never the topic's: the person may be saving their next answer there.
    await exclusive(dir, async () => {
      const now = new Date().toISOString(), next = { ...await read(file).catch(() => null) };
      for (const [key, text] of Object.entries(words)) next[key] = { text, at: now };
      await whole(file, next);
    });
    return receivedOf(id, one.round, one.seq);
  }

  return { register, mine, carry, draftFile, withDraft, newerDraft, requestInfo, destination, deliver, tell, withdraw, peek, owned, where, sweep, settled, markRecorded, receivedOf, receiptsOf, recordedBefore, unclosed, say };
}

/** Codex answers before it saves the message. Promote only this exact revision, and leave the receipt alone if unsure. */
function confirmLater(thread, message, stem) {
  const confirm = async () => await read(stem + '.recorded.json') || (await codexReceived(thread, message) && claim(stem + '.queued.json', stem + '.sent.json'));
  setTimeout(async () => {
    if (!await confirm().catch(() => false)) setTimeout(() => confirm().catch(() => {}), 16_000).unref();
  }, 4000).unref();
}

/** The hook's side. Every project shares one inbox, because a conversation's id is unique on this computer. It goes only by that id. A separate
 * run started inside a T3 thread carries the thread's name too, and must not take its answers. A new session gets them from T3. */
/** Whether answers on their way to a conversation can be seen at all. Without the folder there are none. */
export const inboxOpens = () => readdir(inbox()).then(() => true, error => error.code === 'ENOENT');
/** What waits in the inbox. A folder that cannot be opened is said in the log, never taken for an empty one in silence. */
const waitingFiles = () => readdir(inbox()).catch(error => { if (error.code !== 'ENOENT') console.error(new Date().toISOString(), 'delivery', 'The inbox could not be opened:', error.message); return []; });

export async function receive(thread) {
  if (!uuid.test(thread)) return [];
  const messages = [];
  for (const file of await waitingFiles()) {
    const [, owner, key, round, seq, id] = SIGNAL.exec(file) ?? [];
    if (owner !== thread) continue;
    const signal = path.join(inbox(), file), receipt = path.join(stateHome(), 'projects', key, 'requests', id, round, seq + '.steered.json');
    const { message } = await read(signal) ?? {};
    if (message && await claim(signal, receipt)) messages.push(message);
  }
  return messages;
}
