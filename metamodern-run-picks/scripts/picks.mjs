#!/usr/bin/env node
/** The one command for picks pages. Run it from anywhere inside a project that has picks.config.json. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { findTopics, loadProject, slug, TOPIC_ID, VERSION } from './lib/project.mjs';

const HELP = `Picks: choices, looks and goes on one page.

Set up
  init --person "Name" [--name "Project"] [--accent "#2F5BEA"] [--topics picks]
       [--no-hooks] [--no-instructions] [--track-pictures] [--dry-run]
  example                                  two sample topics to try the page with
  phone [--https=443] | phone --off        open the pages on your phone through Tailscale
  install-browser                          one headless Chromium, for check and the comment cut-outs

A round
  new <topic> [--title "Title"] [--plan] [--in <folder>]
  check <topic> [--file]                   the questions, then the page itself
  connect <topic> "Conversation name"      answers from this round come back to this conversation
  link [topic]                             the address to share
  open [topic]                             what is still open
  record <topic> [--seq=N] [--no-log]      write down what was answered

Keep it tidy
  park <topic> | unpark <topic>
  rotate <topic> [--write]                 move settled rounds out of a long topic
  start | stop | status | serve            the page's server`;

const { values: flags, positionals } = parseArgs({ allowPositionals: true, options: {
  person: { type: 'string' }, name: { type: 'string' }, accent: { type: 'string' }, topics: { type: 'string' }, title: { type: 'string' }, in: { type: 'string' },
  https: { type: 'string' }, seq: { type: 'string' }, 'no-hooks': { type: 'boolean' }, 'no-instructions': { type: 'boolean' }, 'track-pictures': { type: 'boolean' },
  'dry-run': { type: 'boolean' }, plan: { type: 'boolean' }, file: { type: 'boolean' }, write: { type: 'boolean' }, off: { type: 'boolean' }, 'no-log': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } } });
const [command, id, ...rest] = positionals;

function topicIn(project) {
  if (!id) throw Error(`Name the topic: picks.mjs ${command} <topic>`);
  const { topics, clashes } = findTopics(project), topic = topics.get(id);
  const twin = clashes.find(c => path.basename(c) === id);
  if (twin) throw Error(`Two topics are named ${id}: ${path.relative(project.root, topic.home)} and ${twin}. Rename one.`);
  if (!topic) throw Error(`No topic named ${id}. ${topics.size ? 'Topics: ' + [...topics.keys()].join(', ') : 'Make one with: picks.mjs new ' + id}`);
  return topic;
}
const show = ({ notes, problems }) => {
  for (const n of notes) console.log('  note: ' + n);
  if (problems.length) console.log(`\n${problems.length} problem${problems.length > 1 ? 's' : ''}:\n` + problems.map(p => '  - ' + p).join('\n'));
};

const commands = {
  async init() {
    const { init } = await import('./lib/init.mjs');
    const done = init(process.cwd(), { ...flags, noHooks: flags['no-hooks'], noInstructions: flags['no-instructions'], trackPictures: flags['track-pictures'], dryRun: flags['dry-run'] });
    console.log(`${flags['dry-run'] ? 'Would change' : done.fresh ? 'Added Picks to' : 'Checked Picks in'} ${done.root}`);
    for (const file of done.changed) console.log('  ' + file);
    if (!done.changed.length) console.log('  Everything was already in place.');
    if (!done.track) console.log('Pictures in img/ stay out of git. Use --track-pictures to keep them in it.');
    if (done.changed.some(f => /settings\.json|hooks\.json/.test(f))) console.log('Restart open Claude Code and Codex conversations so they load the hook. Codex asks you to trust it once.');
  },
  async new() {
    const project = loadProject();
    if (!id || !TOPIC_ID.test(id) || slug(id) !== id) throw Error('A topic\'s name is short, lower-case and hyphenated, such as homepage-hero.');
    const dir = flags.in ? path.resolve(project.root, flags.in, id, 'picks') : path.join(project.topics[0], id);
    if (!project.topics.some(t => dir.startsWith(t + path.sep))) throw Error('--in names a folder inside one of the topics folders.');
    if (findTopics(project).topics.has(id) || existsSync(path.join(dir, 'questions.json'))) throw Error(`There is already a topic named ${id}. Reuse it: raise its round and add the new questions.`);
    mkdirSync(path.join(dir, 'img'), { recursive: true });
    const date = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    const title = flags.title ?? id.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
    writeFileSync(path.join(dir, 'questions.json'), JSON.stringify({ title, kind: flags.plan ? 'plan' : 'design', round: 1, date, heading: '', lede: '', questions: [],
      noteFields: [{ id: 'else', label: 'Anything else?', short: 'Anything else' }], waiting: [], meanwhile: '' }, null, 2) + '\n');
    console.log(`Made ${path.relative(project.root, dir)}/. Put pictures in img/, write questions.json, then run: picks.mjs check ${id}`);
  },
  async example() {
    const project = loadProject(), { cpSync, readdirSync } = await import('node:fs'), { SKILL } = await import('./lib/project.mjs'), from = path.join(SKILL, 'assets/example');
    for (const topic of readdirSync(from)) {
      if (findTopics(project).topics.has(topic)) { console.log(`${topic} is already here.`); continue; }
      cpSync(path.join(from, topic), path.join(project.topics[0], topic), { recursive: true });
      console.log(`Added ${path.relative(project.root, path.join(project.topics[0], topic))}/. Delete it when you are done.`);
    }
  },
  async check() {
    const project = loadProject(), topic = topicIn(project), { checkFile } = await import('./lib/check-file.mjs');
    const file = checkFile(topic, project), { set } = file;
    console.log(`${set.title ?? id} · round ${set.round ?? 1} · ${set.questions?.length ?? 0} question${set.questions?.length === 1 ? '' : 's'}, ${file.asked} new to pick`);
    show(file);
    if (file.problems.length) { process.exitCode = 1; return; }
    if (flags.file) return console.log('The file is fine.');
    const { checkPage } = await import('./lib/check-page.mjs'), page = await checkPage(project, topic, file);
    show(page);
    if (page.problems.length) process.exitCode = 1;
    else console.log('The page is fine.');
    if (page.shots) console.log('Look at the pictures in ' + path.relative(process.cwd(), page.shots) + '/ before sharing the link.');
  },
  async connect() {
    const project = loadProject(), topic = topicIn(project), set = JSON.parse(readFileSync(path.join(topic.dir, 'questions.json'), 'utf8')), round = set.round ?? 1;
    if (set.done || set.parked) throw Error('This topic is closed.');
    const { deliveryFor } = await import('./lib/delivery.mjs'), { ensureRunning, linkTo } = await import('./lib/server.mjs');
    const name = await deliveryFor(project).register(id, round, rest.join(' '));
    const { port } = await ensureRunning(project);
    console.log(`Round ${round} is connected to "${name}".\n${linkTo(project, port, id)}`);
  },
  async link() {
    const project = loadProject();
    if (id) topicIn(project);
    const { ensureRunning, linkTo } = await import('./lib/server.mjs');
    console.log(linkTo(project, (await ensureRunning(project)).port, id));
  },
  async open() {
    const project = loadProject(), { readQuestions } = await import('./lib/history.mjs'), { openQuestions } = await import('./lib/rules.mjs');
    const { deliveryFor } = await import('./lib/delivery.mjs'), delivery = deliveryFor(project);
    const all = id ? [topicIn(project)] : [...findTopics(project).topics.values()];
    let sets = 0, total = 0;
    for (const { id: topic, dir } of all) {
      const set = JSON.parse(readFileSync(path.join(dir, 'questions.json'), 'utf8')), file = path.join(dir, 'answers.json');
      if (set.done || set.parked) continue;
      const answers = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { rounds: {} }, open = openQuestions(set, answers), round = set.round ?? 1;
      if (!open.length) continue;
      sets++; total += open.length;
      const owner = await delivery.requestInfo(topic, set, answers.rounds?.[round]?.seq);
      console.log(`${set.title} (${topic}) · round ${round}${owner ? ` · asked by "${owner.name}"` : ''}`);
      for (const q of open) console.log(`  - ${q.title} (${q.kind}, round ${q.round ?? 1}${(q.round ?? 1) === round && !set.waiting?.includes(q.id) ? ', not waited on' : ''})`);
    }
    console.log(total ? `${total} open in ${sets} topic${sets === 1 ? '' : 's'}. Unsent drafts are private and still count as open.` : 'Nothing is open.');
  },
  async record() {
    const project = loadProject(), { record } = await import('./lib/record.mjs');
    if (flags.seq !== undefined && !/^\d+$/.test(flags.seq)) throw Error('--seq is the number of the delivered revision.');
    await record(project, topicIn(project), { seq: flags.seq, log: !flags['no-log'] });
  },
  async rotate() {
    const { rotateTopic } = await import('./lib/rotate.mjs');
    await rotateTopic(topicIn(loadProject()).dir, !!flags.write);
  },
  async park() {
    const { exclusive } = await import('./lib/history.mjs'), { park } = await import('./lib/park.mjs'), { dir } = topicIn(loadProject());
    const { parked } = await exclusive(dir, () => park(path.join(dir, 'questions.json'), command === 'park' ? 'parked' : 'back'));
    console.log(parked ? `${id} is parked.` : `${id} is back.`);
  },
  async serve() {
    const { startServer } = await import('./lib/server.mjs'), server = await startServer(loadProject());
    if (server.close) for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { server.close(); process.exit(0); });
  },
  async start() {
    const { ensureRunning } = await import('./lib/server.mjs'), { port, started } = await ensureRunning(loadProject());
    console.log(`${started ? 'Started' : 'Already running'}: http://localhost:${port}/picks`);
  },
  async stop() {
    const { stop } = await import('./lib/server.mjs');
    console.log(await stop(loadProject()) ? 'Stopped.' : 'It was not running.');
  },
  async status() {
    const project = loadProject(), { running, linkTo, phone } = await import('./lib/server.mjs'), there = await running(project), { topics, clashes } = findTopics(project);
    console.log(`${project.name}, picks by ${project.person}\n  Project: ${project.root}\n  Topics:  ${[...topics.keys()].join(', ') || 'none yet'}\n  Server:  ${there ? linkTo(project, there.port) + (there.version === VERSION ? '' : ` (${there.version}, restarts as ${VERSION})`) : 'stopped'}`
      + `\n  Phone:   ${phone(project) ? 'set up' : 'not set up'}\n  Private: ${project.state}`);
    for (const c of clashes) console.log('  Two topics share a name: ' + c);
  },
  async phone() {
    const project = loadProject(), { ensureRunning, linkTo, phone, savePhone, stop } = await import('./lib/server.mjs');
    if (flags.off) {
      const old = phone(project);
      savePhone(project, null);
      if (await stop(project)) await ensureRunning(project);
      return console.log(old ? `The phone page is off. To stop Tailscale serving it, run:\n  tailscale serve --https=${old.https} off` : 'The phone page was not set up.');
    }
    if (flags.https !== undefined && !/^\d{2,5}$/.test(flags.https)) throw Error('--https is a port, such as 443.');
    const { port } = await ensureRunning(project), { setUpPhone } = await import('./lib/phone.mjs');
    const { ready, command: line } = setUpPhone(project, port, flags.https ? Number(flags.https) : undefined);
    await stop(project);
    const again = await ensureRunning(project);
    if (!ready) console.log(`Run this once, so Tailscale sends the address to the page:\n  ${line}`);
    console.log(`Then open this on any of your own Tailscale devices:\n  ${linkTo(project, again.port)}`);
  },
  async 'install-browser'() {
    const { installBrowser } = await import('./lib/browser.mjs');
    console.log('Installed in ' + installBrowser());
  },
};
commands.unpark = commands.park;

if (flags.version) console.log(VERSION);
else if (flags.help || !command) console.log(HELP);
else if (!Object.hasOwn(commands, command)) { console.error(`There is no "${command}".\n\n${HELP}`); process.exitCode = 2; }
else try { await commands[command](); } catch (error) { console.error(error.message); process.exitCode = 1; }
