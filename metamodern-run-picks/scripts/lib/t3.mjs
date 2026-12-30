/** Conversations that run inside T3 Code. T3 closes an idle session after a short while and starts it again for the next message.
 * So a message goes to the T3 thread, never to the session behind it, and the reply shows where the person reads it.
 * Only T3's own command is used, on this computer. */
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const T3_ID = /^[a-z0-9][\w:.-]{0,199}$/i;
/** One send can ask four times. Together they must stay under STALE in delivery.mjs, or a send still on its way looks abandoned. */
const PATIENCE = 40_000;
/** Variables that would make T3's command speak for the thread that happened to start the page. */
export const T3_KEYS = ['T3CODE_THREAD_ID'];

/** The command T3 Code installs. PICKS_T3 names another, and PICKS_T3=off turns this off. Null when T3 Code isn't here. */
function command() {
  const named = process.env.PICKS_T3;
  if (named) return named === 'off' ? null : named;
  return [process.env.T3CODE_CLI_PATH, path.join(homedir(), '.t3/bin/t3')].find(file => file && existsSync(file)) ?? null;
}
/** The T3 thread this process runs in, if any. */
export const t3Caller = () => (T3_ID.test(process.env.T3CODE_THREAD_ID ?? '') ? process.env.T3CODE_THREAD_ID : undefined);
/** The thread T3 makes when it imports a Claude Code or Codex conversation. */
export const importedAs = ({ app, thread }) => `import:${app === 'codex' ? 'codex' : 'claudeAgent'}:${thread}`;

function ask(args) {
  const env = { ...process.env };
  for (const key of T3_KEYS) delete env[key];
  return new Promise((done, fail) => execFile(command(), args, { env, timeout: PATIENCE, maxBuffer: 256 * 1024 * 1024 }, (error, stdout, stderr) => {
    if (!error) return done(stdout);
    fail(Object.assign(Error(stderr.trim().split('\n')[0].slice(0, 300) || (error.killed ? 'T3 Code took too long to answer' : 'T3 Code did not answer')), { gone: error.code === 'ENOENT' || error.code === 127 }));
  }));
}
/** What T3 says when it isn't running, or left a note behind when it stopped. Asking sends nothing, so either is safe. */
const closed = message => /^(No running T3 Code server|Could not reach the T3 Code server)/.test(message);

/** One thread: `none` without T3 Code, `off` when it isn't running, `missing` when it has no such thread,
 * `gone` when only its command is left, `archived` when the person closed it, else how it is.
 * `ran` says whether it ever worked in T3. T3 also lists conversations it only imported. */
export async function t3Thread(id, messages = 0) {
  if (!command()) return { state: 'none' };
  let data;
  try { data = JSON.parse(await ask(['thread', 'show', '--json', '--messages', String(messages), id])); }
  catch (error) {
    // The command outlives the app, and the app is briefly gone while it updates.
    if (error.gone) return { state: 'gone' };
    if (closed(error.message)) return { state: 'off' };
    if (/is no longer available/.test(error.message)) return { state: 'missing' };
    throw error;
  }
  const { thread } = data;
  if (thread?.threadId !== id) throw Error('T3 Code answered about another thread');
  const state = thread.archived ? 'archived' : thread.pendingRequestCount > 0 ? 'asking' : thread.activeRunId || ['starting', 'queued', 'running'].includes(thread.status) ? 'busy' : 'idle';
  return { state, ran: !!thread.latestRunId, items: thread.itemCount, messages: data.messages ?? [] };
}

/** Hands the message to the thread. T3 starts a closed one, and a busy one takes it after its current turn.
 * Once T3 has been asked, only a clear answer says whether the message arrived. */
export async function t3Send(id, message) {
  let answer;
  try { answer = JSON.parse(await ask(['thread', 'send', '--json', id, message])); }
  catch (error) {
    if (/^No running T3 Code server/.test(error.message)) return 'off';
    if (/is archived and cannot receive messages/.test(error.message)) return 'lost'; // Archived since we looked.
    throw Object.assign(Error(error.message), { uncertain: true });
  }
  return answer.delivery === 'queued' ? 'queued' : 'sent';
}

/** Whether this exact message is in the thread: true, false, or null when T3 can't say yet.
 * `items` is how long the thread was before the send. A message in T3's queue doesn't show until its turn starts, so a busy thread is no proof. */
export async function t3Received(id, message, items = 0) {
  const now = await t3Thread(id);
  if (!['idle', 'busy', 'asking', 'archived'].includes(now.state)) return null;
  const { state, messages } = await t3Thread(id, Math.max(20, now.items - items + 10));
  if (messages?.some(said => said.role === 'user' && said.text?.includes(message))) return true;
  return now.state === state && ['idle', 'archived'].includes(state) ? false : null;
}
