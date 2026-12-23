/** Sends one exact submission to the conversation that asked for it.
 * Only that conversation can register itself, from this computer. Neither the page nor a topic file can
 * supply a command, a destination or a prompt. The message names a saved snapshot, never the person's own words. */
import { mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { codexReceived, dispatch } from './dispatch.mjs';
import { CLI, TOPIC_ID, stateHome } from './project.mjs';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const STALE = 120_000;
const inbox = () => path.join(stateHome(), 'inbox');

async function read(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
/** A single atomic rename decides whether the hook or a repeat tap gets a waiting submission. */
async function claim(from, to) {
  try { await rename(from, to); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

/** Codex names its thread. Claude Code names its session. A conversation has one or the other. */
export function caller() {
  const thread = process.env.CODEX_THREAD_ID;
  if (uuid.test(thread)) return { thread, app: 'codex' };
  const session = process.env.CLAUDE_CODE_SESSION_ID;
  return uuid.test(session) ? { thread: session, app: 'claude' } : null;
}

export function deliveryFor(project) {
  const key = path.basename(project.state);
  const folder = (id, round) => {
    if (!TOPIC_ID.test(id) || !Number.isSafeInteger(round) || round < 1) throw Error('Invalid picks round');
    return path.join(project.state, 'requests', id, String(round));
  };
  const waitingFile = (thread, id, round, seq) => path.join(inbox(), [thread, key, round, seq, id].join('.'));
  const ownerOf = async (id, round) => {
    const owner = await read(path.join(folder(id, round), 'recipient.json'));
    return owner && uuid.test(owner.thread) ? owner : null;
  };

  async function register(id, round, name) {
    const { thread, app } = caller() ?? {};
    if (!thread) throw Error('Run this from the Codex or Claude Code conversation that is asking the questions.');
    if (!name?.trim() || name.length > 80) throw Error('Add the conversation\'s short name, up to 80 characters.');
    const dir = folder(id, round), file = path.join(dir, 'recipient.json');
    await mkdir(dir, { recursive: true, mode: 0o700 });
    try { await writeFile(file, JSON.stringify({ thread, name: name.trim(), app }), { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const owner = await read(file);
    if (owner.thread !== thread) throw Error('This round already belongs to ' + owner.name + '.');
    return owner.name;
  }

  /** A connected round keeps its draft here, outside the project, until the person submits it. */
  const draftFile = async (id, round) => (await ownerOf(id, round) ? path.join(folder(id, round), 'draft.json') : null);
  async function withDraft(id, set, answers) {
    const round = set.round ?? 1, file = await draftFile(id, round), draft = file && await read(file);
    if (!draft || draft.seq <= (answers.rounds?.[round]?.seq ?? 0)) return answers;
    return { ...answers, rounds: { ...answers.rounds, [round]: draft } };
  }

  async function stateOf(owner, id, round, seq) {
    if (!Number.isSafeInteger(seq) || seq < 1) return null;
    const stem = path.join(folder(id, round), String(seq));
    // Look at the inbox first, so a claim happening now cannot look like an unsent draft.
    if (await read(waitingFile(owner.thread, id, round, seq))) return 'waiting';
    for (const state of ['recorded', 'steered', 'queued', 'sent', 'unconfirmed']) if (await read(`${stem}.${state}.json`)) return state;
    // A server that stopped halfway leaves its claim behind. The message may have gone, so never resend it.
    const pending = await read(stem + '.pending').catch(() => null);
    return pending && Date.now() - Date.parse(pending.at) > STALE ? 'unconfirmed' : null;
  }
  async function requestInfo(id, set, seq) {
    const round = set.round ?? 1, owner = await ownerOf(id, round);
    return owner && { name: owner.name, threadId: owner.thread, app: owner.app, delivery: await stateOf(owner, id, round, seq) };
  }
  const destination = async (id, set, seq) => (set.done || set.parked ? null : requestInfo(id, set, seq));

  function messageFor(id, round, seq) {
    return `${project.person} submitted picks for "${id}", round ${round}, revision ${seq}, in ${project.root}. `
      + `Read the complete submission in ${path.join(folder(id, round), seq + '.json')}. Follow the metamodern-run-picks skill. `
      + 'Check every choice, typed note and picture comment, and open the marked pictures. '
      + `Record this exact revision with: node ${CLI} record ${id} --seq=${seq} . `
      + 'Do not apply a newer draft. Leave unanswered questions open. Confirm what you received, with the number of notes and picture comments.';
  }

  async function deliver(id, set, saved, mode) {
    const round = set.round ?? 1, { seq } = saved;
    const recipient = await destination(id, set, seq);
    if (!recipient || !['steer', 'queue'].includes(mode)) throw Error('Invalid delivery');
    const { threadId, delivery } = recipient;
    if (delivery && delivery !== 'waiting') return delivery;
    const stem = path.join(folder(id, round), String(seq)), pending = stem + '.pending';
    const signal = waitingFile(threadId, id, round, seq), message = messageFor(id, round, seq);
    if (delivery === 'waiting') {
      if (!await claim(signal, pending)) return (await destination(id, set, seq)).delivery;
    } else {
      const touched = item => ['picks', 'explore', 'more', 'no', 'marks', 'notes'].some(k => saved[k]?.[item.id]) || saved.none?.includes(item.id);
      const snapshot = { id, round, answers: saved, questions: set.questions.filter(item => (item.round ?? 1) === round || touched(item)), noteFields: set.noteFields, heard: set.heard };
      await writeFile(pending, JSON.stringify({ at: new Date(), message }), { flag: 'wx', mode: 0o600 });
      try { await writeFile(stem + '.json', JSON.stringify(snapshot, null, 2), { mode: 0o600 }); }
      catch (error) { await unlink(pending); throw error; }
    }
    let result;
    try { result = await dispatch(recipient.app, threadId, message, mode, project.name); }
    catch (error) {
      // No acknowledgement may still mean the message is on its way. Never replay it.
      if (error.uncertain || error.killed) { await rename(pending, stem + '.unconfirmed.json'); return 'unconfirmed'; }
      if (delivery === 'waiting') await rename(pending, signal); else await unlink(pending);
      throw error;
    }
    if (result === 'waiting') {
      await mkdir(inbox(), { recursive: true, mode: 0o700 });
      await rename(pending, signal);
    } else await rename(pending, `${stem}.${result}.json`);
    if (result === 'queued') confirmLater(threadId, message, stem);
    return result;
  }

  const markRecorded = (id, round, seq) =>
    writeFile(path.join(folder(id, round), seq + '.recorded.json'), JSON.stringify({ at: new Date() }), { mode: 0o600 });

  return { register, draftFile, withDraft, requestInfo, destination, deliver, markRecorded };
}

/** Codex answers before it saves the message. Promote only this exact revision, and leave the receipt alone if unsure. */
function confirmLater(thread, message, stem) {
  const confirm = async () => await read(stem + '.recorded.json') || (await codexReceived(thread, message) && claim(stem + '.queued.json', stem + '.sent.json'));
  setTimeout(async () => {
    if (!await confirm().catch(() => false)) setTimeout(() => confirm().catch(() => {}), 16_000).unref();
  }, 4000).unref();
}

/** The hook's side. Every project shares one inbox, because a conversation's id is unique on this computer. */
export async function receive(thread) {
  if (!uuid.test(thread)) return [];
  const messages = [];
  for (const file of await readdir(inbox()).catch(() => [])) {
    const [, owner, key, round, seq, id] = /^([\da-f-]{36})\.([a-z0-9-]+)\.(\d+)\.(\d+)\.([A-Za-z0-9][A-Za-z0-9._-]*)$/i.exec(file) ?? [];
    if (owner !== thread) continue;
    const signal = path.join(inbox(), file), receipt = path.join(stateHome(), 'projects', key, 'requests', id, round, seq + '.steered.json');
    const { message } = await read(signal) ?? {};
    if (message && await claim(signal, receipt)) messages.push(message);
  }
  return messages;
}
