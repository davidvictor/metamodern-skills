/** Reaches a conversation that is already registered: starts it if it has stopped, or leaves the message for its hook.
 * Only delivery.mjs supplies the recipient and the message. Never address a conversation by its display name alone. */
import { spawn, execFile } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { access, open, readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';

const run = promisify(execFile);
/** The first copy that exists, else whatever the PATH offers. PICKS_CODEX and PICKS_CLAUDE override it. */
const command = (override, name, places) => process.env[override] || places.find(existsSync) || name;
const codex = () => command('PICKS_CODEX', 'codex', ['/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex', '/opt/homebrew/bin/codex', '/usr/local/bin/codex']);
const claude = () => command('PICKS_CLAUDE', 'claude', [path.join(homedir(), '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude']);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const clientInfo = { name: 'metamodern_picks', version: '1' };
/** Listing conversations takes a second, or over eight on a busy computer. A send starts Claude Code and lists them again.
 * Both together must stay under STALE in delivery.mjs, or a send still on its way looks abandoned. */
const LISTING = 30_000, SENDING = 60_000;
const wait = ms => new Promise(done => setTimeout(done, ms));
// Three ways to fail. Uncertain: the message may have left, so only the call that carries it says this.
// Final: trying again cannot help. Anything else sent nothing and is safe to try again.
const uncertain = why => Object.assign(Error(why), { uncertain: true });
const final = why => Object.assign(Error(why), { final: true });

// Both official local servers take JSON-RPC, one message a line, over stdio.
// Ignore notifications and never keep a conversation's history.
async function rpc(bin, args, work, patience = 12_000) {
  const child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'ignore'] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let gone = 'The local session service closed';
  const timeout = setTimeout(() => { gone = `The local session service took over ${patience / 1000} seconds`; child.kill(); }, patience);
  child.on('error', error => { gone = error.message; child.stdout.destroy(); });
  child.stdin.on('error', () => child.kill());
  let serial = 0;
  async function call(method, params, notify = false) {
    const id = notify ? undefined : ++serial;
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params, id }) + '\n');
    if (notify) return;
    for (;;) {
      const line = await lines.next();
      if (line.done) throw Error(gone);
      const packet = JSON.parse(line.value);
      if (packet.id !== id) continue;
      if (packet.error) throw Object.assign(Error(packet.error.message || 'The local session request failed'), { answered: true });
      return packet.result;
    }
  }
  try { return await work(call); }
  finally { clearTimeout(timeout); child.stdin.end(); child.kill(); }
}

async function codexState(thread, confirmation) {
  // A separate app server sees desktop threads as not loaded, even during a turn.
  // A writer lock means that writer stays in charge.
  const lock = path.join(homedir(), '.codex/thread-writer-locks', thread + '.lock');
  return rpc(codex(), ['app-server', '--stdio'], async call => {
    await call('initialize', { clientInfo, capabilities: { experimentalApi: true } });
    await call('initialized', {}, true);
    const info = await call('thread/read', { threadId: thread });
    if (info.thread.id !== thread) throw Error('Codex thread mismatch');
    if (confirmation) {
      const { data } = await call('thread/turns/list', { threadId: thread, limit: 1, itemsView: 'summary' });
      return data[0]?.items?.some(item => item.type === 'userMessage' &&
        item.content?.some(part => part.type === 'text' && part.text === confirmation)) ?? false;
    }
    try { await access(lock); }
    catch (e) { if (e.code === 'ENOENT') return 'closed'; throw e; }
    const turns = await call('thread/turns/list', { threadId: thread, limit: 1, itemsView: 'notLoaded' });
    const last = turns.data[0];
    return !last || last.completedAt != null ? 'idle' : 'busy';
  });
}

const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude');

async function claudeSession(thread) {
  const { stdout } = await run(claude(), ['agents', '--json'], { timeout: Number(process.env.PICKS_LISTING) || LISTING })
    .catch(error => { throw Error(error.killed ? 'Claude Code took too long to list its conversations' : error.message); });
  const sessions = JSON.parse(stdout), live = sessions.find(s => s.sessionId === thread);
  return live && { ...live, alone: !!live.name && sessions.filter(s => s.name === live.name).length === 1 };
}

/** A name with its ref when that is exact. Conversations in any project can share a name, and a long list comes in pages.
 * Claude Code's own note about the process then gives its address, once it matches this session. */
async function claudeAddress(call, thread, session) {
  const list = await call('tools/call', { name: 'ListAgents', arguments: {} });
  const peers = JSON.parse(list.content[0].text).sections
    .filter(s => s.source === 'peers').flatMap(s => s.rows).filter(p => p.name === session.name);
  if (session.alone && peers.length === 1 && /^[a-f0-9]+$/i.test(peers[0].ref)) return `${session.name} [${peers[0].ref}]`;
  const note = JSON.parse(await readFile(path.join(claudeHome(), 'sessions', session.pid + '.json'), 'utf8').catch(() => '{}'));
  if (note.sessionId === thread && note.pid === session.pid && /^\/[\w./-]+\.sock$/.test(note.messagingSocketPath)) return 'uds:' + note.messagingSocketPath;
  throw Error(`More than one open conversation could be "${session.name}"`);
}

async function messageClaude(thread, session, message, project, now) {
  return rpc(claude(), ['mcp', 'serve'], async call => {
    await call('initialize', { protocolVersion: '2025-06-18', clientInfo, capabilities: {} });
    await call('notifications/initialized', {}, true);
    const to = await claudeAddress(call, thread, session), current = await claudeSession(thread);
    if (current?.pid !== session.pid || current.name !== session.name) throw Error('The conversation changed while Picks was reaching it');
    if (current.status !== 'idle' && !now) return 'waiting';
    const result = await call('tools/call', { name: 'SendMessage', arguments: {
      to, message, summary: `Submitted picks for ${project}`.slice(0, 120),
    } }).catch(error => { throw error.answered ? error : uncertain(error.message); });
    const text = result.content?.[0]?.text;
    if (result.isError) throw Error(text || 'Claude Code did not accept the message');
    let response;
    try { response = JSON.parse(text); } catch { throw uncertain('Claude Code gave an unreadable answer'); }
    if (response.success === false) throw Error(response.message || 'Claude Code declined the message');
    if (!response.success && !response.delivered) throw uncertain('Claude Code did not say whether it sent the message');
    return 'sent';
  }, SENDING);
}

async function tellClaude(thread, session, message, project, { now, from }) {
  let problem;
  try { if (await messageClaude(thread, session, message, project, now) === 'waiting') return 'waiting'; }
  catch (error) { if (!error.uncertain) throw error; problem = error; }
  // Claude Code reports success even when the conversation holds or refuses the message. Only its history shows an arrival.
  const arrived = await claudeReceived(thread, message, from, 2500).catch(() => null);
  if (arrived) return 'sent';
  if (problem) throw problem;
  // With no history to read, the message may be there or may be held. Neither "sent" nor another try would be right.
  if (arrived === null) throw uncertain('The conversation has no history Picks can read');
  return 'held';
}

// Start the turn in the existing history. Keep reading its output after it starts,
// so the work can finish without holding the page's request open.
function resume(app, thread, message, cwd) {
  const isCodex = app === 'codex';
  const args = isCodex ? ['exec', 'resume', '--json', thread, message]
    : ['-p', '--resume', thread, '--output-format', 'stream-json', '--verbose', '--include-partial-messages', message];
  const env = { ...process.env };
  delete env.CODEX_THREAD_ID;
  delete env.CODEX_SESSION_ID;
  delete env.CLAUDE_CODE_SESSION_ID;
  if (!isCodex) env.CLAUDE_CODE_SESSION_ID = thread;
  const child = spawn(isCodex ? codex() : claude(), args, { cwd, env, stdio: ['ignore', 'pipe', 'ignore'] });
  return new Promise((resolve, reject) => {
    let matched = false;
    const timer = setTimeout(() => reject(uncertain('The conversation did not start within 20 seconds')), 20000);
    const lines = createInterface({ input: child.stdout });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', () => {
      clearTimeout(timer);
      reject(matched ? uncertain('The conversation stopped as it started') : Error('The conversation could not resume'));
    });
    lines.on('line', line => {
      let e;
      try { e = JSON.parse(line); } catch { return; }
      const id = isCodex ? e.thread_id : e.session_id;
      if (id && id !== thread) { child.kill(); clearTimeout(timer); reject(uncertain('A different conversation answered')); return; }
      if (id === thread) matched = true;
      const started = isCodex ? e.type === 'turn.started' :
        e.type === 'assistant' || (e.type === 'stream_event' && e.event?.type === 'message_start');
      if (matched && started) {
        clearTimeout(timer);
        lines.removeAllListeners('line');
        resolve('sent');
      }
    });
  });
}

/** Every copy of a Claude Code session's history on this computer, as [project folder name, file]. */
async function claudeHistories(thread) {
  const home = path.join(claudeHome(), 'projects');
  return (await readdir(home).catch(() => [])).map(project => [project, path.join(home, project, thread + '.jsonl')]).filter(([, file]) => existsSync(file));
}
async function claudeHistory(thread) {
  const found = await Promise.all((await claudeHistories(thread)).map(async ([, file]) => ({ file, ...await stat(file).then(({ size, mtimeMs }) => ({ size, mtimeMs })) })));
  return found.sort((a, b) => b.mtimeMs - a.mtimeMs)[0] ?? null;
}

/** Claude Code resumes a session only from the folder it started in. Its transcript names that folder. */
async function claudeFolder(thread) {
  for (const [project, file] of await claudeHistories(thread)) {
    const handle = await open(file);
    try {
      for await (const line of handle.readLines()) {
        let folder;
        try { folder = JSON.parse(line).cwd; } catch { continue; }
        if (folder?.replace(/[^a-z0-9]/gi, '-') === project && existsSync(folder)) return folder;
      }
    } finally { await handle.close(); }
  }
  throw final('This Claude Code session has no history on this computer');
}

/** Whether a conversation last ran inside T3 Code, from its own history. Both apps write down what started them.
 * Such a conversation is never started again outside T3, even when its thread can't be found there. */
export async function ranInT3(app, thread) {
  if (!uuid.test(thread)) return false;
  if (app === 'claude') {
    const history = await claudeHistory(thread);
    let last = '';
    if (history) for await (const line of createInterface({ input: createReadStream(history.file, { start: Math.max(0, history.size - 4_000_000) }) })) last = /"entrypoint":"([^"]*)"/.exec(line)?.[1] ?? last;
    return last === 't3-code';
  }
  const sessions = path.join(process.env.CODEX_HOME || path.join(homedir(), '.codex'), 'sessions');
  const file = (await readdir(sessions, { recursive: true }).catch(() => [])).find(name => name.endsWith(thread + '.jsonl'));
  if (!file) return false;
  for await (const line of createInterface({ input: createReadStream(path.join(sessions, file)) })) return /"originator":"T3 Code"/.test(line);
  return false;
}

/** How much history a conversation has now, so a later look reads only what came after. */
export const historyLength = async (app, thread) => (app === 'claude' && uuid.test(thread) && (await claudeHistory(thread))?.size) || 0;

/** Whether this exact message is in a Claude Code conversation: true, false, or null when there is no history to read. */
export async function claudeReceived(thread, message, from = 0, patience = 0) {
  const needle = JSON.stringify(message).slice(1, -1), until = Date.now() + patience;
  for (;;) {
    const history = uuid.test(thread) && message ? await claudeHistory(thread) : null;
    if (!history) return null;
    let text = '';
    for await (const chunk of createReadStream(history.file, { start: from > history.size ? 0 : from, encoding: 'utf8' })) {
      text = text.slice(-needle.length) + chunk;
      if (text.includes(needle)) return true;
    }
    if (Date.now() >= until) return false;
    from = Math.max(from, history.size - Buffer.byteLength(needle));
    await wait(100);
  }
}

/** `now` reaches a Claude conversation that is still busy. `quiet` leaves a closed one closed.
 * `from` is the history's length before the first try. */
export async function dispatch(app, thread, message, mode, project, { now = false, quiet = false, from = 0 } = {}) {
  if (!uuid.test(thread)) throw final('Invalid thread ID');
  if (app === 'claude') {
    const current = await claudeSession(thread);
    // Busy also covers a finished turn with a background task still running, when no hook will fire.
    if (current) return current.status === 'idle' || now ? tellClaude(thread, current, message, project, { now, from }) : 'waiting';
    // A background start can fork a running session. Resume only a known, stopped, local one.
    return quiet ? 'closed' : resume(app, thread, message, await claudeFolder(thread));
  }
  if (app !== 'codex') throw final('Unknown app');
  const state = await codexState(thread);
  if (state === 'closed') return quiet ? 'closed' : resume(app, thread, message);
  if (state === 'busy' && mode === 'steer') return 'waiting';
  // An idle Codex thread that is loaded takes its queue at once.
  await run(codex(), ['queue', '--thread', thread, '--message', message], { timeout: 15000 })
    .catch(error => { throw error.killed ? uncertain('Codex took over 15 seconds to queue the message') : error; });
  return 'queued';
}

/** Whether Codex saved the message after accepting it. Checking never sends it again. */
export async function codexReceived(thread, message) {
  return uuid.test(thread) && !!message && codexState(thread, message);
}
