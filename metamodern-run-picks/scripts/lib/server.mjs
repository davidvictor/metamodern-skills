/** Runs one project's pages on this computer, and the restricted phone page beside it when it is set up.
 * Both use the same save queue, so only one process ever writes. */
import { spawn } from 'node:child_process';
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, get } from 'node:http';
import path from 'node:path';
import { app, appLink } from './app-link.mjs';
import { exclusive } from './history.mjs';
import { handOver, takeBack } from './launchd.mjs';
import { CLI, VERSION } from './project.mjs';
import { phonePictures } from './phone-pictures.mjs';
import { site } from './routes.mjs';
import { T3_KEYS } from './t3.mjs';

const VIEWER = 'metamodern-picks';
const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
const serverFile = project => path.join(project.state, 'server.json');
const phoneFile = project => path.join(project.state, 'phone.json');
const wait = ms => new Promise(done => setTimeout(done, ms));

function headers(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', CSP);
}
/** The path as plain parts, or null when a part is empty, climbs up or hides a slash. */
function split(route) {
  const parts = route.replace(/\/$/, '').slice(1).split('/').map(decodeURIComponent);
  return parts.some(p => !p || p.startsWith('.') || /[/\\\0]/.test(p)) ? null : parts;
}

/** What answers on a port: our own details, {} for something else, { slow } when it takes too long, or null when it is free. */
function whoIs(host, port, timeout = 800) {
  return new Promise(done => {
    const req = get({ host, port, path: '/_whoami', timeout }, res => {
      let body = '';
      res.on('data', chunk => { body += chunk; if (body.length > 4096) res.destroy(); });
      res.on('close', () => { try { done(JSON.parse(body) ?? {}); } catch { done({}); } });
    });
    req.on('timeout', () => { done({ slow: true }); req.destroy(); });
    req.on('error', error => done(['ECONNREFUSED', 'EADDRNOTAVAIL'].includes(error.code) ? null : {}));
  });
}
const both = (port, timeout) => Promise.all(['127.0.0.1', '::1'].map(host => whoIs(host, port, timeout)));
const ours = (project, who) => who?.viewer === VIEWER && who.root === realpathSync(project.root);

const alive = pid => { try { return !!pid && process.kill(pid, 0); } catch { return false; } };
/** This project's running server, or null. The port is remembered, then checked. */
export async function running(project) {
  let port = project.port, saved = null;
  try { saved = JSON.parse(readFileSync(serverFile(project), 'utf8')); port = saved.port; } catch { /* not started yet */ }
  let found = await both(port);
  // A busy computer answers late. Taking that for stopped would start a second server beside the first.
  if (!found.some(w => ours(project, w)) && found.some(w => w?.slow)) found = await both(port, 6000);
  const who = found.find(w => ours(project, w));
  if (who) return { port, pid: who.pid, version: who.version };
  return found.some(w => w?.slow) && alive(saved?.pid) ? { ...saved, unsure: true } : null;
}

/** Ports go in pairs: the page, then the phone page beside it. */
async function freePort(project, from) {
  for (let port = from; port < from + 40; port += 2) {
    const there = [...await both(port), ...await both(port + 1)];
    if (there.every(w => w === null)) return port;
    if (there.some(w => ours(project, w))) throw Object.assign(Error('This project\'s server has just started on ' + port + '.'), { code: 'EADDRINUSE' });
  }
  throw Error('No free port near ' + from + '. Change "port" in picks.config.json.');
}

export function phone(project) {
  try {
    const p = JSON.parse(readFileSync(phoneFile(project), 'utf8'));
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+\.ts\.net$/.test(p.host) && p.login && Number.isInteger(p.https) && Number.isInteger(p.port) ? p : null;
  } catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
}
export function savePhone(project, settings) {
  mkdirSync(project.state, { recursive: true, mode: 0o700 });
  if (settings) writeFileSync(phoneFile(project), JSON.stringify(settings, null, 2) + '\n', { mode: 0o600 });
  else rmSync(phoneFile(project), { force: true });
}
const phoneHost = p => p.host + (p.https === 443 ? '' : ':' + p.https);

/** The link to give someone, with a line under it when it isn't the app's and the project has one. The running page knows what waits, so it says which. */
export async function linkFor(project, port, id = '') {
  let to = {};
  if (app(project)) to = !id ? await appLink(project) : await fetch(`http://localhost:${port}/picks/${encodeURIComponent(id)}/app`, { signal: AbortSignal.timeout(15_000) })
    .then(r => (r.ok ? r.json() : Promise.reject(Error())))
    .catch(() => ({ why: 'The page didn’t say in time where this topic opens, so this is the Picks page.' }));
  return (to.link ?? linkTo(project, port, id)) + (to.why ? '\n' + to.why : '');
}

/** This page's own address. Never write it in the project, because it can hold a private device name. */
export function linkTo(project, port, id = '') {
  const p = phone(project);
  return (p ? 'https://' + phoneHost(p) : 'http://localhost:' + port) + '/picks' + (id ? '/' + encodeURIComponent(id) : '');
}

export async function startServer(project, { quiet = false, port: wanted } = {}) {
  const there = wanted === undefined && await running(project);
  if (there) { if (!quiet) console.log('Picks is already running: http://localhost:' + there.port + '/picks'); return { port: there.port, close: null }; }
  const port = wanted ?? await freePort(project, project.port), root = realpathSync(project.root), settings = phone(project), pages = site(project, phonePictures(settings?.pictures, project.topics));

  const desktop = async (req, res) => {
    headers(res);
    const { host = '', origin } = req.headers;
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host) || (origin && origin !== 'http://' + host)) return res.writeHead(403).end();
    try {
      const route = req.url.split('?')[0];
      if (route === '/_whoami') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ viewer: VIEWER, root, version: VERSION, pid: process.pid }));
      if (route === '/') return res.writeHead(302, { Location: '/picks' }).end();
      const parts = split(route);
      if (!parts) return res.writeHead(400).end();
      if (parts[0] === 'picks') return await pages.handle(req, res, parts);
      return res.writeHead(404).end();
    } catch (error) {
      return res.headersSent ? res.destroy() : res.writeHead(error instanceof URIError ? 400 : 500).end();
    }
  };
  const server = createServer(desktop);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', () => { server.off('error', reject); resolve(); }); });
  const actual = server.address().port, others = [];
  // A browser can look up localhost as IPv6 first.
  const six = createServer(desktop);
  six.on('error', error => { if (!['EADDRNOTAVAIL', 'EAFNOSUPPORT', 'EADDRINUSE'].includes(error.code)) console.error(error.message); });
  six.listen(actual, '::1');
  others.push(six);
  if (settings && wanted === undefined) {
    const restricted = createServer(phonePage(settings, pages, project.topics));
    restricted.on('error', error => console.error('The phone page could not start: ' + error.message));
    restricted.listen(settings.port, '127.0.0.1');
    others.push(restricted);
  }
  if (wanted === undefined) {
    mkdirSync(project.state, { recursive: true, mode: 0o700 });
    writeFileSync(serverFile(project), JSON.stringify({ port: actual, pid: process.pid, version: VERSION }), { mode: 0o600 });
  }
  // Only the project's own server delivers. The page check starts a short-lived one beside it.
  const beat = wanted === undefined && setInterval(() => { for (const [name, work] of [['delivery', pages.delivery.sweep], ['looks', pages.teller.beat]]) work().catch(error => console.error(new Date().toISOString(), name, error.message)); }, 1500);
  const { size } = pages.topics();
  if (!quiet) console.log(`Picks for ${project.name}: http://localhost:${actual}/picks (${size} topic${size === 1 ? '' : 's'})`);
  return { port: actual, pages, close: () => { clearInterval(beat); for (const s of [server, ...others]) { s.close(); s.closeAllConnections?.(); } } };
}

/** Tailscale Serve ends the HTTPS connection and adds the verified login. Only this page faces it, and it takes one login.
 * It cannot park a topic, and gives out only pictures a question names and fonts the project names. */
export function phonePage({ host: name, login, https, pictures }, pages, folders = []) {
  const host = phoneHost({ host: name, https }), origin = 'https://' + host;
  const rule = phonePictures(pictures, folders);
  return async (req, res) => {
    const deny = (code = 404) => res.writeHead(code).end();
    headers(res);
    if (req.headers.host !== host || req.headers['tailscale-user-login'] !== login || (req.headers.origin && req.headers.origin !== origin)) return deny(403);
    try {
      const route = req.url.split('?')[0], isGet = req.method === 'GET';
      if (route === '/' && isGet) return res.writeHead(302, { Location: '/picks' }).end();
      const parts = split(route);
      if (parts?.[0] !== 'picks') return deny();
      const [, id, action, ...rest] = parts;
      if (isGet) {
        if (id === '_app') { if (action !== 'assets' || rest.length !== 1) return deny(); }
        else if (id === '_fonts' || id === '_finished') { if (!action || rest.length) return deny(); }
        else if (!id || ['_list', '_home', '_decisions', '_looked', '_board', '_theme.js', '_brand.css', '_icon.png', '_share.png', '_manifest.json'].includes(id)) { if (action) return deny(); }
        else {
          const topic = pages.topic(id);
          if (!topic) return deny();
          if (action === 'files') { if (!await rule(topic)(rest.join('/'))) return deny(); }
          else if (action === 'round' ? rest.length !== 1 : rest.length || (action && !['data', 'stamp', 'history', 'app'].includes(action))) return deny();
        }
      } else if (req.method !== 'POST' || req.headers.origin !== origin) return deny(403);
      else if (['_later', '_rules'].includes(id)) { if (action) return deny(403); }
      else if (!['answers', 'send', 'change', 'cancel', 'looked'].includes(action) || rest.length || !pages.topic(id)) return deny(403);
      await pages.handle(req, res, parts, { phone: true, rule });
    } catch { if (!res.headersSent) deny(); else res.destroy(); }
  };
}

/** Two conversations can start or stop the same server at once. Each waits for the other, so there is one server and one job. */
async function oneAtATime(project, work) {
  const dir = path.join(project.state, 'starting');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (let tries = 0; ; tries++) {
    let mine = false;
    try { return await exclusive(dir, () => { mine = true; return work(); }, { wait: 0 }); }
    catch (error) {
      if (mine) throw error;
      if (tries === 1200) throw Error('Another command is still starting or stopping this server. Try again in a moment.');
      await wait(100);
    }
  }
}

/** Starts the server in the background, or finds the one already running. An older version is replaced, except with `keep`:
 * connecting and printing a link happen at any moment, also while the person is answering, so they leave the page as it is.
 * On a Mac it runs as macOS's own job, so it outlives the conversation that asked for it.
 * A project whose page is part of something bigger names its own start command, and then only that starts it. */
export const ensureRunning = (project, { keep = false } = {}) => oneAtATime(project, () => startIt(project, keep));
async function startIt(project, keep) {
  const there = await running(project);
  // One too busy to say who it is gets left alone, and nothing starts beside it.
  if (there && (there.version === VERSION || there.unsure)) return { ...there, started: false };
  if (there && keep) return { ...there, started: false, other: there.version };
  if (there) await stopIt(project);
  mkdirSync(project.state, { recursive: true, mode: 0o700 });
  const file = path.join(project.state, 'server.log'), log = openSync(file, 'a', 0o600);
  const env = { ...process.env };
  for (const key of ['CODEX_THREAD_ID', 'CODEX_SESSION_ID', 'CLAUDE_CODE_SESSION_ID', ...T3_KEYS]) delete env[key];
  const up = async (ms = 6000) => {
    for (const until = Date.now() + ms; Date.now() < until;) {
      await wait(150);
      const now = await running(project);
      if (now) return { ...now, started: true };
    }
  };
  if (project.start) {
    await ownStart(project, env);
    const now = await up(Number(process.env.PICKS_START_WAIT) || 40_000);
    if (now) return now;
    throw Error(`${path.relative(project.root, project.start)} ended, and the page isn't up. Nothing else was started in its place.`);
  }
  if (await handOver(project, [process.execPath, CLI, 'serve'], file, env)) {
    const now = await up();
    if (now) return now;
    // macOS can keep its own jobs out of a folder this conversation may read, such as Documents.
    await takeBack(project);
  }
  spawn(process.execPath, [CLI, 'serve'], { cwd: project.root, env, detached: true, stdio: ['ignore', log, log] }).unref();
  const now = await up();
  if (now) return now;
  throw Error('The server did not start. Read ' + path.join(project.state, 'server.log') + '.');
}

/** The last thing a program said. Only the end of its file is read, however long it is. */
function lastLine(file) {
  const fd = openSync(file, 'r');
  try {
    const { size } = fstatSync(fd), end = Buffer.alloc(Math.min(size, 4096));
    readSync(fd, end, 0, end.length, size - end.length);
    return end.toString('utf8').trim().split('\n').at(-1).slice(0, 300);
  } finally { closeSync(fd); }
}

/** The project's own command. It ends with 0 once its page is starting or up. A plain page never opens in its place, because it would lack whatever else that command serves. */
function ownStart(project, env) {
  const name = path.relative(project.root, project.start);
  if (!existsSync(project.start)) throw Error(`${name} isn't there. picks.config.json names it as start.`);
  // What it says goes to a file, because a server it leaves running can hold on to a pipe, and this would wait for that.
  const file = path.join(project.state, 'start.log'), log = openSync(file, 'w', 0o600);
  return new Promise((done, fail) => {
    const child = spawn(project.start, [], { cwd: project.root, env, stdio: ['ignore', log, log] });
    closeSync(log);
    let late = false;
    const timer = setTimeout(() => { late = true; child.kill('SIGKILL'); }, Number(process.env.PICKS_START_LIMIT) || 60_000);
    const end = (ok, why) => {
      clearTimeout(timer);
      if (ok) return done();
      fail(Error(`${name} didn't start the page. ${why ?? (lastLine(file) || 'It gave no reason')}`));
    };
    child.once('error', error => end(false, error.code === 'EACCES' ? 'It needs permission to run: chmod +x' : error.message));
    child.once('exit', code => end(code === 0 && !late, late ? 'It took too long, so it was ended' : undefined));
  });
}

/** Stops only this project's own server, after it has said who it is. */
export const stop = project => oneAtATime(project, () => stopIt(project));
async function stopIt(project) {
  const there = await running(project);
  // A job whose server is down for a moment would bring it back.
  if (!there?.pid) return takeBack(project);
  if (there.unsure) throw Error('The server is too busy to answer, so it was left running. Try again in a moment.');
  await takeBack(project);
  try { process.kill(there.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; }
  for (let i = 0; i < 40 && await running(project); i++) await wait(100);
  rmSync(serverFile(project), { force: true });
  return true;
}
