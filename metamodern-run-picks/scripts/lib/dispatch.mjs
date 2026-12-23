/** Reaches a conversation that is already registered: starts it if it has stopped, or leaves the message for its hook.
 * Only delivery.mjs supplies the recipient and the message. Never address a conversation by its display name alone. */
import { spawn, execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { access, open, readdir } from 'node:fs/promises';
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
const uncertain = () => Object.assign(Error('Could not confirm delivery'), { uncertain: true });

// Both official local servers take JSON-RPC, one message a line, over stdio.
// Ignore notifications and never keep a conversation's history.
async function rpc(bin, args, work) {
  const child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'ignore'] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const timeout = setTimeout(() => child.kill(), 12000);
  child.on('error', () => child.stdout.destroy());
  child.stdin.on('error', () => child.kill());
  let serial = 0;
  async function call(method, params, notify = false) {
    const id = notify ? undefined : ++serial;
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params, id }) + '\n');
    if (notify) return;
    for (;;) {
      const line = await lines.next();
      if (line.done) throw Error('Local session service unavailable');
      const packet = JSON.parse(line.value);
      if (packet.id !== id) continue;
      if (packet.error) throw Error('Local session request failed');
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

async function claudeSession(thread) {
  const { stdout } = await run(claude(), ['agents', '--json'], { timeout: 8000 });
  const sessions = JSON.parse(stdout);
  const live = sessions.find(s => s.sessionId === thread);
  if (live && (!live.name || sessions.filter(s => s.name === live.name).length !== 1)) {
    throw Error('Claude session name is ambiguous');
  }
  return live;
}

async function tellClaude(thread, session, message, project) {
  return rpc(claude(), ['mcp', 'serve'], async call => {
    await call('initialize', { protocolVersion: '2025-06-18', clientInfo, capabilities: {} });
    await call('notifications/initialized', {}, true);
    const list = await call('tools/call', { name: 'ListAgents', arguments: {} });
    const peers = JSON.parse(list.content[0].text).sections
      .filter(s => s.source === 'peers').flatMap(s => s.rows).filter(p => p.name === session.name);
    const current = await claudeSession(thread);
    if (peers.length !== 1 || !/^[a-f0-9]+$/i.test(peers[0].ref) ||
        current?.pid !== session.pid || current.name !== session.name) throw Error('Claude session changed');
    if (current.status !== 'idle' || peers[0].status !== 'idle') return 'waiting';
    const to = session.name + ' [' + peers[0].ref + ']';
    const result = await call('tools/call', { name: 'SendMessage', arguments: {
      to, message, summary: `Submitted picks for ${project}`.slice(0, 120),
    } }).catch(() => { throw uncertain(); });
    if (result.isError) throw Error('Claude did not accept the message');
    let response;
    try { response = JSON.parse(result.content[0].text); } catch { throw uncertain(); }
    if (response.success === false) throw Error('Claude declined the message');
    if (!response.success && !response.delivered) throw uncertain();
    return 'sent';
  });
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
    const timer = setTimeout(() => reject(uncertain()), 20000);
    const lines = createInterface({ input: child.stdout });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', () => {
      clearTimeout(timer);
      reject(matched ? uncertain() : Error('Session could not resume'));
    });
    lines.on('line', line => {
      let e;
      try { e = JSON.parse(line); } catch { return; }
      const id = isCodex ? e.thread_id : e.session_id;
      if (id && id !== thread) { child.kill(); clearTimeout(timer); reject(uncertain()); return; }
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

/** Claude Code resumes a session only from the folder it started in. Its transcript names that folder. */
async function claudeFolder(thread) {
  const home = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude'), 'projects');
  for (const project of await readdir(home).catch(() => [])) {
    const file = path.join(home, project, thread + '.jsonl');
    if (!existsSync(file)) continue;
    const handle = await open(file);
    try {
      for await (const line of handle.readLines()) {
        let folder;
        try { folder = JSON.parse(line).cwd; } catch { continue; }
        if (folder?.replace(/[^a-z0-9]/gi, '-') === project && existsSync(folder)) return folder;
      }
    } finally { await handle.close(); }
  }
  throw Error('This Claude Code session has no history on this computer');
}

export async function dispatch(app, thread, message, mode, project) {
  if (!uuid.test(thread)) throw Error('Invalid thread ID');
  if (app === 'claude') {
    const current = await claudeSession(thread);
    if (current) return current.status === 'idle' ? tellClaude(thread, current, message, project) : 'waiting';
    // A background start can fork a running session. Resume only a known, stopped, local one.
    return resume(app, thread, message, await claudeFolder(thread));
  }
  if (app !== 'codex') throw Error('Unknown app');
  const state = await codexState(thread);
  if (state === 'closed') return resume(app, thread, message);
  if (state === 'busy' && mode === 'steer') return 'waiting';
  // An idle Codex thread that is loaded takes its queue at once.
  await run(codex(), ['queue', '--thread', thread, '--message', message], { timeout: 15000 });
  return 'queued';
}

/** Whether Codex saved the message after accepting it. Checking never sends it again. */
export async function codexReceived(thread, message) {
  return uuid.test(thread) && !!message && codexState(thread, message);
}
