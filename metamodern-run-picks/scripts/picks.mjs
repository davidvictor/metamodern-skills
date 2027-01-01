#!/usr/bin/env node
/** The one command for picks pages. Run it from anywhere inside a project that has picks.config.json. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { findTopics, loadProject, slug, TOPIC_ID, VERSION } from './lib/project.mjs';

const HELP = `Picks: choices, looks and goes on one page.

Set up
  init --person "Name" [--name "Project"] [--accent "#2F5BEA"] [--topics picks]
       [--no-hooks] [--no-instructions] [--track-pictures] [--dry-run]
  example                                  two sample topics to try the page with
  phone [--https=443] | phone --off        open the pages on your phone through Tailscale
        [--pictures=<folder>]              also show pictures moved there, with a link left in their place
  app --name "Name" --at=https://… [--without=topic,topic] | app --off
                                           links open an app the person answers in, except for topics it leaves out
  install-browser                          one headless Chromium, for check and the comment cut-outs

A round
  new <topic> [--title "Title"] [--plan] [--in <folder>]
  check <topic> [--file]                   the questions, then the page itself
  prototype <folder> [--topic <topic>]     packs something to play with into one file, tries it, and puts it into the topic
  connect <topic> "Conversation name"      answers from this round come back to this conversation
  link [topic]                             the address to share
  new <topic> --ask finished|question|words|told --area "Checkout"
                                           one thing to answer in place, on the home page
  progress <topic> "On main" [--done | --stuck]
                                           what happened to it since, under Done for you
  open [topic]                             what is still open
  record <topic> [--seq=N] [--no-log]      write down what was answered
  reply <topic> [--did] [--seq=N] <<'EOF'  say what you understood and do next, or with --did what you did about that answer
  Up to 240 characters. The quotes around EOF keep the shell out of your words.
  EOF                                      record takes the same words in one go, with --reply

The board
  board                                    where every branch is, read from Git
  branch <name> --title "Title" --area "Checkout" [--waits <branch>] [--part <branch>]
         [--state hold|finished|moving]    on hold and finished leave the count until the branch moves again
                                  out: it went into main and was taken out again
         [--why "One sentence"]            why it is on hold
  finished <id> --title "Title" --area "Checkout" --commit <commit>
         [--at 2026-01-31] [--topic <topic>] [--picture docs/cart.webp] [--link <address>]   name something finished before it had a title
  finished <id> --off                      take a line out of the finished list
  rules                                    the rules the person set, on or off

Keep it tidy
  park <topic> | unpark <topic>
  clear-looks [topic] [--answered-here] [--write]   once: take finished work they commented on off the list. Without --write it only shows it
                                           --answered-here: also what was beside an answer they gave on the Picks page, not in another app
  clear-looks --undo=<list>                put back what that list cleared
  rotate <topic> [--write]                 move settled rounds out of a long topic
  start | stop | status | serve            the page's server. On a Mac, macOS runs it until you stop it or restart the Mac
  serve --keep                             for a login service: waits while another one runs`;

const { values: flags, positionals } = parseArgs({ allowPositionals: true, options: {
  person: { type: 'string' }, without: { type: 'string' }, name: { type: 'string' }, accent: { type: 'string' }, topics: { type: 'string' }, title: { type: 'string' }, ask: { type: 'string' }, area: { type: 'string' }, waits: { type: 'string' }, part: { type: 'string' }, state: { type: 'string' }, why: { type: 'string' }, commit: { type: 'string' }, at: { type: 'string' }, topic: { type: 'string' }, picture: { type: 'string' }, link: { type: 'string' }, done: { type: 'boolean' }, stuck: { type: 'boolean' }, in: { type: 'string' },
  https: { type: 'string' }, pictures: { type: 'string' }, keep: { type: 'boolean' }, seq: { type: 'string' }, 'no-hooks': { type: 'boolean' }, 'no-instructions': { type: 'boolean' }, 'track-pictures': { type: 'boolean' },
  'dry-run': { type: 'boolean' }, plan: { type: 'boolean' }, file: { type: 'boolean' }, write: { type: 'boolean' }, undo: { type: 'string' }, reply: { type: 'boolean' }, did: { type: 'boolean' }, 'answered-here': { type: 'boolean' }, off: { type: 'boolean' }, 'no-log': { type: 'boolean' },
  move: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } } });
const [command, id, ...rest] = positionals;

function topicIn(project, name = id) {
  if (!name) throw Error(`Name the topic: picks.mjs ${command} <topic>`);
  const { topics, clashes } = findTopics(project), topic = topics.get(name);
  const twin = clashes.find(c => path.basename(c) === name);
  if (twin) throw Error(`Two topics are named ${name}: ${path.relative(project.root, topic.home)} and ${twin}. Rename one.`);
  if (!topic) throw Error(`No topic named ${name}. ${topics.size ? 'Topics: ' + [...topics.keys()].join(', ') : 'Make one with: picks.mjs new ' + id}`);
  return topic;
}
/** An agent's own words, from standard input only. On the command line a shell would change "$12,500" and run what is in backticks, and nobody would notice. */
function wordsIn() {
  const how = `Give the words on standard input, so the shell can't change them:\n  picks ${command} ${id}${flags.seq ? ' --seq=' + flags.seq : ''}${command === 'record' ? ' --reply' : flags.did ? ' --did' : ''} <<'EOF'\n  …\n  EOF`;
  if (rest.length || process.stdin.isTTY) throw Error(how);
  const text = readFileSync(0, 'utf8');
  if (!text.trim()) throw Error(how);
  return text;
}
/** Says that the page runs another version than this command, and only in a project that names who moves it. Everywhere else `picks status` says it. Beside the link, not in it, so a script that reads the link gets only that. */
const keptOn = (project, other) => { if (other && project.keeper) console.error(`The page still runs Picks ${other.split('@').pop()}. Nothing to do: ${project.keeper} moves the page.`); };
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
    if (flags.ask) {
      const { ASKS } = await import('./lib/home.mjs');
      if (!ASKS.includes(flags.ask) || !flags.area) throw Error(`--ask is one of ${ASKS.join(', ')}, with --area for whose work it is.`);
      const question = { finished: { kind: 'go', for: 'join this to main', goLabel: 'Looks right', pictures: [] }, question: { kind: 'one', options: [{ v: 'a', name: '' }, { v: 'b', name: '' }] },
        words: { kind: 'go', for: 'send these words', goLabel: 'Send it', notYetLabel: 'Change it' }, told: { kind: 'look', items: [] } }[flags.ask];
      writeFileSync(path.join(dir, 'questions.json'), JSON.stringify({ title, area: flags.area, ask: { kind: flags.ask, ...(flags.ask === 'words' && { quote: '' }) }, round: 1, date,
        questions: [{ id: 'ask', round: 1, title, ...question }], waiting: flags.ask === 'told' ? [] : ['ask'], meanwhile: 'the rest of the work', ...(flags.ask === 'told' && { progress: [] }) }, null, 2) + '\n');
      return console.log(`Made ${path.relative(project.root, dir)}/. Fill it in, then run: picks.mjs check ${id}`);
    }
    writeFileSync(path.join(dir, 'questions.json'), JSON.stringify({ title, kind: flags.plan ? 'plan' : 'design', round: 1, date, heading: '', lede: '', questions: [],
      noteFields: [{ id: 'else', label: 'Anything else?', short: 'Anything else' }], waiting: [], meanwhile: '' }, null, 2) + '\n');
    console.log(`Made ${path.relative(project.root, dir)}/. Put pictures in img/, write questions.json, then run: picks.mjs check ${id}`);
  },
  async progress() {
    const project = loadProject(), { dir } = topicIn(project), text = rest.join(' ').trim(), { exclusive } = await import('./lib/history.mjs');
    if (!text) throw Error('Say what happened, in a few words: progress <topic> "On main" --done');
    await exclusive(dir, () => {
      const file = path.join(dir, 'questions.json'), set = JSON.parse(readFileSync(file, 'utf8'));
      if (set.progress?.at(-1)?.state === 'held' && !flags.stuck) throw Error(`${project.person} put this on hold. Take no further step until they let it go on.`);
      set.progress = [...(set.progress ?? []), { at: new Date().toISOString(), text, state: flags.stuck ? 'stuck' : flags.done ? 'done' : 'doing' }];
      if (flags.done) set.done = true;
      writeFileSync(file + '.tmp', JSON.stringify(set, null, 2) + '\n'); renameSync(file + '.tmp', file);
    });
    console.log(`${id}: ${text}`);
  },
  async board() {
    const project = loadProject(), { boardFor } = await import('./lib/board.mjs'), it = boardFor(project);
    if (!it) throw Error('This project has no board. Add "board": true to picks.config.json, or {"repo": "folder", "main": "main"}.');
    const { cards, finished } = await it.board(), listed = new Set(finished.map(f => f.id));
    for (const c of cards.filter(c => !c.joined).sort((a, b) => Date.parse(b.changed) - Date.parse(a.changed))) console.log(`${c.title}${c.named ? '' : ' (no title yet)'} · ${c.area ?? 'no area'} · ${c.branch} · ${c.files} file${c.files === 1 ? '' : 's'}${c.state ? ' · ' + (c.state === 'hold' ? 'on hold' : c.state) : ''}${c.inside ? ' · part of ' + c.inside : ''}${c.waits.length ? ' · waits for ' + c.waits.join(', ') : ''}`);
    for (const c of cards.filter(c => c.joined && !c.fresh && !listed.has(c.branch) && !(c.named && c.area))) console.log(`${c.branch} is on ${project.board.main} without a title and an area, so the board can't list it as finished.`);
    console.log(`${cards.filter(c => !c.joined).length} open, ${cards.filter(c => c.joined).length} on ${project.board.main}.`);
  },
  async branch() {
    const project = loadProject(), { boardFor } = await import('./lib/board.mjs'), it = boardFor(project);
    if (!it || !id) throw Error('Name a branch, in a project that has a board.');
    await it.name(id, { title: flags.title, area: flags.area, waits: flags.waits, part: flags.part, state: flags.state, why: flags.why });
    console.log('Saved with the branch.');
  },
  async finished() {
    const project = loadProject(), { boardFor } = await import('./lib/board.mjs'), it = boardFor(project);
    if (!it) throw Error('This project has no board.');
    if (!id) { const { finished } = await it.board(); for (const f of finished) console.log(`${f.at.slice(0, 10)} · ${f.title} · ${f.area} · ${f.id}`); return; }
    if (flags.off) await it.drop(id); else await it.done(id, { title: flags.title, area: flags.area, commit: flags.commit, at: flags.at, topic: flags.topic, picture: flags.picture, link: flags.link });
    console.log(flags.off ? 'Taken out.' : 'In the finished list.');
  },
  async rules() {
    const project = loadProject(), { rulesFor } = await import('./lib/home.mjs'), list = await rulesFor(project).read();
    for (const r of list) console.log(`${r.on ? 'On ' : 'Off'}  ${r.text}`);
    if (!list.length) console.log(`${project.person} has set no rules.`);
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
    const project = loadProject(), topic = topicIn(project), { checkFile, movingPictures } = await import('./lib/check-file.mjs');
    const file = checkFile(topic, project), { set } = file;
    if (!file.problems.length) file.notes.push(...await movingPictures(topic, set));
    if (project.checks) {
      const { default: own } = await import(pathToFileURL(project.checks).href), { readAnswers } = await import('./lib/history.mjs');
      const more = await own(set, { id, home: topic.home, dir: topic.dir, answers: readAnswers(topic.dir) }) ?? {};
      file.problems.push(...more.problems ?? []); file.notes.push(...more.notes ?? []);
    }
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
    // Something already done can still be put back, so it needs someone to ask.
    if ((set.done && !set.ask) || set.parked) throw Error('This topic is closed.');
    const { deliveryFor } = await import('./lib/delivery.mjs'), { ensureRunning, linkFor } = await import('./lib/server.mjs');
    const name = await deliveryFor(project).register(id, round, rest.join(' '));
    const { port, other } = await ensureRunning(project, { keep: true });
    console.log(`Round ${round} is connected to "${name}".\n${await linkFor(project, port, id)}`);
    keptOn(project, other);
  },
  async link() {
    const project = loadProject();
    if (id) topicIn(project);
    const { ensureRunning, linkFor } = await import('./lib/server.mjs');
    const { port, other } = await ensureRunning(project, { keep: true });
    console.log(await linkFor(project, port, id));
    keptOn(project, other);
  },
  async open() {
    const project = loadProject(), { readQuestions } = await import('./lib/history.mjs'), { openQuestions } = await import('./lib/rules.mjs'), { looksNow, lookedAt, lostOf, printOf } = await import('./lib/looks.mjs');
    const { deliveryFor } = await import('./lib/delivery.mjs'), delivery = deliveryFor(project);
    const all = id ? [topicIn(project)] : [...findTopics(project).topics.values()], gone = [], lost = [];
    let sets = 0, total = 0;
    for (const { id: topic, dir, home } of all) {
      const set = JSON.parse(readFileSync(path.join(dir, 'questions.json'), 'utf8')), file = path.join(dir, 'answers.json');
      if (set.done || set.parked) continue;
      const answers = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { rounds: {} }, open = openQuestions(set, answers), round = set.round ?? 1;
      gone.push(...canceledLately(topic, set, answers, id ? Infinity : 7));
      // What still waits for them and has lost a picture since. A look they already dealt with waits for nothing.
      for (const q of [...open.filter(q => q.kind !== 'look'), ...looksNow(set)]) {
        const without = await lostOf(home, q);
        if (without.length && !(q.kind === 'look' && lookedAt(q, answers, await printOf(home, q)))) lost.push(`  - ${q.title} (${topic}): ${without.join(', ')}`);
      }
      if (!open.length) continue;
      sets++; total += open.length;
      const owner = await delivery.requestInfo(topic, set, answers.rounds?.[round]?.seq);
      console.log(`${set.title} (${topic}) · round ${round}${owner ? ` · asked by "${owner.name}"` : ''}`);
      for (const q of open) console.log(`  - ${q.title} (${q.kind}, round ${q.round ?? 1}${(q.round ?? 1) === round && !set.waiting?.includes(q.id) ? ', not waited on' : ''})`);
    }
    console.log(total ? `${total} open in ${sets} topic${sets === 1 ? '' : 's'}. Unsent drafts are private and still count as open.` : 'Nothing is open.');
    if (lost.length) console.log(`These still wait for ${project.person} and a picture of them is missing. Put it back, or show the work again:\n` + lost.join('\n'));
    if (gone.length) console.log(`Canceled by ${project.person}. Don't wait for these or ask them again:\n` + gone.join('\n'));
  },
  async prototype() {
    if (!id) throw Error('Name the prototype\'s folder: picks.mjs prototype <folder> [--topic <topic>]');
    const { findRoot } = await import('./lib/project.mjs'), project = findRoot(process.cwd()) || flags.topic ? loadProject() : null, topic = flags.topic && topicIn(project, flags.topic), { prototype } = await import('./lib/pack.mjs');
    if (!await prototype(project, path.resolve(id), topic)) process.exitCode = 1;
  },
  async record() {
    const project = loadProject(), { record } = await import('./lib/record.mjs');
    if (flags.seq !== undefined && !/^\d+$/.test(flags.seq)) throw Error('--seq is the number of the delivered revision.');
    await record(project, topicIn(project), { seq: flags.seq, log: !flags['no-log'], reply: flags.reply ? wordsIn() : undefined });
  },
  async reply() {
    const project = loadProject(), topic = topicIn(project), { deliveryFor, shortWords } = await import('./lib/delivery.mjs');
    if (flags.seq !== undefined && !/^\d+$/.test(flags.seq)) throw Error('--seq is the number of the delivered revision.');
    const words = { [flags.did ? 'did' : 'reply']: shortWords(wordsIn(), 'The reply') };
    await deliveryFor(project).say(topic.id, words, flags.seq === undefined ? undefined : Number(flags.seq));
    console.log(`Saved for ${project.person}.${words.reply ? ' Say the same in this conversation.' : ''}`);
  },
  async 'clear-looks'() {
    const project = loadProject(), { clearLooks, undoClear } = await import('./lib/clear.mjs');
    if (flags.undo) await undoClear(project, path.resolve(flags.undo));
    else await clearLooks(project, { write: !!flags.write, only: id && topicIn(project).id, here: !!flags['answered-here'] });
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
    const project = loadProject(), { running, startServer } = await import('./lib/server.mjs');
    // Another one can win the address in the same moment. A login service then waits for it, like for any other.
    const begin = () => startServer(project).catch(error => { if (flags.keep && error.code === 'EADDRINUSE') return { close: null }; throw error; });
    let server = await begin();
    // A login service stays, and takes over when the other one stops. That one may be an update's.
    while (!server.close && flags.keep) {
      do await new Promise(done => setTimeout(done, 3000)); while (await running(project));
      server = await begin();
    }
    if (server.close) for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { server.close(); process.exit(0); });
  },
  async start() {
    const { ensureRunning } = await import('./lib/server.mjs'), { app } = await import('./lib/app-link.mjs'), project = loadProject(), { port, started, other } = await ensureRunning(project, { keep: !!project.keeper && !flags.move });
    if (other) console.log(`The page still runs Picks ${other.split('@').pop()}, and was left as it is. ${project.keeper} moves it, with picks.mjs start --move.`);
    console.log(`${started ? 'Started' : 'Already running'}: http://localhost:${port}/picks`);
    if (app(project)) console.log('That is for a browser on this computer. picks.mjs link prints the address to share.');
  },
  async stop() {
    const { running, stop } = await import('./lib/server.mjs'), project = loadProject(), stopped = await stop(project);
    // A login service, or a job someone made by hand, takes over a few seconds later.
    if (stopped) await new Promise(done => setTimeout(done, 200));
    console.log(!stopped ? 'It was not running.' : await running(project) ? 'Stopped, and something else on this computer started it again, such as a login service. Stop that one too.' : 'Stopped.');
  },
  async status() {
    const project = loadProject(), { running, linkTo, phone } = await import('./lib/server.mjs'), there = await running(project), { topics, clashes, unread } = findTopics(project), to = (await import('./lib/app-link.mjs')).app(project);
    console.log(`${project.name}, picks by ${project.person}\n  Project: ${project.root}\n  Topics:  ${[...topics.keys()].join(', ') || 'none yet'}\n  Server:  ${there ? linkTo(project, there.port) + (there.version === VERSION ? '' : ` (${there.version}, ${project.keeper ? `and ${project.keeper} moves it to ${VERSION}` : `and picks.mjs start moves it to ${VERSION}`})`) : 'stopped'}`
      + `\n  Phone:   ${phone(project) ? 'set up' : 'not set up'}${to ? `\n  Links:   ${to.name}, ${to.at}` : ''}\n  Private: ${project.state}`);
    for (const c of clashes) console.log('  Two topics share a name: ' + c);
    for (const folder of unread) console.log('  Could not open: ' + folder);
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
    const { ready, command: line } = setUpPhone(project, port, flags.https ? Number(flags.https) : undefined, flags.pictures && path.resolve(flags.pictures));
    await stop(project);
    const again = await ensureRunning(project);
    if (!ready) console.log(`Run this once, so Tailscale sends the address to the page:\n  ${line}`);
    console.log(`Then open this on any of your own Tailscale devices:\n  ${linkTo(project, again.port)}`);
  },
  async app() {
    const project = loadProject(), { app, appAddress, saveApp } = await import('./lib/app-link.mjs');
    if (flags.off) saveApp(project, null);
    else if ([flags.name, flags.at, flags.without].some(f => f !== undefined)) {
      const at = appAddress(flags.at);
      if (!flags.name?.trim() || !at) throw Error('Give both: app --name "Name" --at=https://…, the address of this project in that app.');
      // Left out before stays left out, unless this says otherwise. An empty --without= clears it.
      const without = flags.without === undefined ? app(project)?.without ?? [] : flags.without.split(',').map(t => t.trim()).filter(Boolean);
      if (flags.without) for (const name of without) topicIn(project, name);
      saveApp(project, { name: flags.name.trim(), at, ...(without.length && { without }) });
    }
    const to = app(project);
    console.log(to ? `Links open ${to.name}: ${to.at}${to.without.length ? `\n${to.without.length} topic${to.without.length === 1 ? ' keeps its' : 's keep their'} Picks link.` : ''}` : 'Links open the Picks page.');
  },
  async 'install-browser'() {
    const { installBrowser } = await import('./lib/browser.mjs');
    console.log('Installed in ' + installBrowser());
  },
};
commands.unpark = commands.park;
/** Nobody is sent a message about a canceled question, so the commands a conversation runs anyway say it. */
function canceledLately(topic, set, answers, days) {
  return (set.questions ?? []).filter(q => Date.now() - Date.parse(answers.canceled?.[q.id]) < days * 864e5).map(q => `  - ${q.title} (${topic}, round ${q.round ?? 1})`);
}

if (flags.version) console.log(VERSION);
else if (flags.help || !command) console.log(HELP);
else if (!Object.hasOwn(commands, command)) { console.error(`There is no "${command}".\n\n${HELP}`); process.exitCode = 2; }
else try { await commands[command](); } catch (error) { console.error(error.message); process.exitCode = 1; }
