/** Phone access through Tailscale Serve. This reads the computer's Tailscale name and login and saves them privately.
 * It never changes Tailscale itself. The person runs the printed command. */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { phone, savePhone } from './server.mjs';

function tailscale(...args) {
  const bin = ['tailscale', '/usr/local/bin/tailscale', '/opt/homebrew/bin/tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale']
    .find(b => (b.startsWith('/') ? existsSync(b) : spawnSync(b, ['version']).status === 0));
  if (!bin) throw Error('Tailscale is not installed on this computer.');
  const run = spawnSync(bin, args, { encoding: 'utf8' });
  if (run.status !== 0) throw Error('Tailscale did not answer: ' + (run.stderr || run.stdout).trim().split('\n')[0]);
  return JSON.parse(run.stdout || '{}');
}

export function setUpPhone(project, port, https = port + 1, pictures = phone(project)?.pictures) {
  const { Self, User, BackendState } = tailscale('status', '--json');
  const host = Self?.DNSName?.replace(/\.$/, ''), login = User?.[Self?.UserID]?.LoginName;
  if (BackendState !== 'Running' || !host || !login) throw Error('Sign in to Tailscale on this computer first.');
  const target = `http://127.0.0.1:${port + 1}`, served = tailscale('serve', 'status', '--json');
  const now = Object.entries(served.Web ?? {}).find(([name]) => name.endsWith(':' + https))?.[1]?.Handlers?.['/']?.Proxy;
  if ((now && now !== target) || (!now && served.TCP?.[https])) throw Error(`Tailscale already serves something else on HTTPS port ${https}. Pick another with --https=<port>.`);
  if (pictures && !existsSync(pictures)) throw Error('There is no folder at ' + pictures + '.');
  savePhone(project, { host, login, https, port: port + 1, ...(pictures && { pictures }) });
  return { ready: now === target, command: `tailscale serve --bg --https=${https} ${target}` };
}
