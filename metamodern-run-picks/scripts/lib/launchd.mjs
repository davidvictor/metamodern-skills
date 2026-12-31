/** Hands a project's server to macOS, so it belongs to nobody's conversation.
 * An app can close everything a conversation started when it goes quiet, and a detached server still counts as started by it.
 * The job lives in the project's private folder, not in LaunchAgents, so nothing starts at login. It ends with `picks stop` or when the computer restarts. */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const tool = () => process.env.PICKS_LAUNCHCTL || (process.platform === 'darwin' ? '/bin/launchctl' : 'off');
const jobFile = project => path.join(project.state, 'server.plist');
const label = project => 'com.metamodern.picks.' + path.basename(project.state);
export const hasJob = project => existsSync(jobFile(project));
const domain = () => 'gui/' + process.getuid();
/** Only what the server and the apps it messages need. Anything else in a conversation's environment can be a secret, and this is a file. */
const KEEP = /^(HOME|USER|LOGNAME|PATH|SHELL|TMPDIR|LANG|LC_\w+|CLAUDE_CONFIG_DIR|CODEX_HOME|T3CODE_CLI_PATH|T3CODE_HOME|XDG_CACHE_HOME|PLAYWRIGHT_BROWSERS_PATH|PICKS_\w+)$/;

const xml = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const string = text => `<string>${xml(text)}</string>`;
/** No answer in time. It may have done what it was asked. */
const LATE = 'late';
const code = (...args) => new Promise(done => execFile(tool(), args, { timeout: Number(process.env.PICKS_LAUNCHCTL_WAIT) || 15_000 }, error => done(!error ? 0 : error.killed ? LATE : error.code)));
const launchctl = async (...args) => await code(...args) === 0;
/** Whether macOS has the job: true, false, or undefined when it can't say. 113 means it knows no such job. */
const loaded = async project => ({ 0: true, 113: false })[await code('print', `${domain()}/${label(project)}`)];
const pause = ms => new Promise(done => setTimeout(done, ms));

const plist = (project, command, log, env) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key>${string(label(project))}
<key>ProgramArguments</key><array>${command.map(string).join('')}</array>
<key>WorkingDirectory</key>${string(project.root)}
<key>EnvironmentVariables</key><dict>${Object.entries(env).filter(([key]) => KEEP.test(key)).map(([key, value]) => `<key>${xml(key)}</key>${string(value)}`).join('')}</dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>ProcessType</key><string>Interactive</string>
<key>StandardOutPath</key>${string(log)}
<key>StandardErrorPath</key>${string(log)}
</dict></plist>
`;

/** Gives macOS the server to run. False when it won't take it, such as over SSH, on another system or when it is turned off. */
export async function handOver(project, command, log, env) {
  if (tool() === 'off') return false;
  mkdirSync(project.state, { recursive: true, mode: 0o700 });
  await takeBack(project);
  writeFileSync(jobFile(project), plist(project, command, log, env), { mode: 0o600 });
  // macOS can still be letting go of the one before.
  let said;
  for (let tries = 0; tries < 4 && said !== LATE; tries++) {
    said = await code('bootstrap', domain(), jobFile(project));
    if (said === 0) return true;
    if (tries < 3) await pause(250);
  }
  const has = await loaded(project);
  if (has) return true;
  // It may have the job. Starting another beside it, or forgetting it, would leave a server nobody can stop.
  if (said === LATE && has === undefined) throw Error('macOS did not say whether it started the server. Run stop, then try again in a moment.');
  rmSync(jobFile(project), { force: true });
  return false;
}

/** Ends the job, and with it the server it runs. Without a job there is nothing to do.
 * The file is the only record of it, so it stays until macOS says the job is gone. */
export async function takeBack(project) {
  if (tool() === 'off' || !hasJob(project)) return false;
  const ended = await launchctl('bootout', `${domain()}/${label(project)}`);
  for (let tries = 0; await loaded(project) !== false; tries++) {
    if (tries === 12) throw Error('macOS did not let go of the server. Try again in a moment.');
    await pause(250);
  }
  rmSync(jobFile(project), { force: true });
  return ended;
}
