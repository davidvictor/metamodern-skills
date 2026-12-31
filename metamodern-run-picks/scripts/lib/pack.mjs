/** Packs one prototype into one file, tries it, and puts it into a topic (references/prototypes.md).
 * The folder's recipe.mjs gives { play, html }: what the question needs, and the prototype. In the folder's out/:
 *   <name>.play.html   the prototype by itself, for the question
 *   <name>.play.json   what goes on the question: its options and `play`
 *   <name>.html        the same in a plain player, to open from a link
 *   <name>.png         every device, look and version, to look at */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { launch, launchSafari } from './browser.mjs';
import { readQuestions } from './history.mjs';
import { MOST, hashText } from './play.mjs';
import { SKILL } from './project.mjs';
import { PLAY } from './rules.mjs';

const KIT = path.join(SKILL, 'assets/prototype'), kit = name => readFileSync(path.join(KIT, name), 'utf8');
/** What the sealed frame allows. It goes into the file too, for an app that opens it without an address. */
const RULES = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:";
// Safe inside a script tag, whatever the text holds.
const inside = v => JSON.stringify(v).replace(/<(?=\/script|!--|script)/gi, '\\u003c');
const kb = n => Math.round(n / 1024) + ' KB';
/** What a browser leaves of each screen, and the screen itself. */
const DEVICES = { iphone: [402, 714, 402, 874], 'duo-closed': [466, 580, 466, 678], 'duo-open': [951, 590, 951, 669], 'duo-upright': [669, 850, 669, 951] };

export async function pack(folder) {
  const name = path.basename(folder), out = path.join(folder, 'out'), { screen, font, picture, pictures } = await import(pathToFileURL(path.join(KIT, 'elyx.mjs')).href);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) throw Error('Name the folder in lower case with hyphens, with its round, such as r2-sheet. The file gets that name.');
  if (!existsSync(path.join(folder, 'recipe.mjs'))) throw Error('No recipe.mjs in ' + folder + '. Start from a copy of ' + path.join(KIT, 'example'));
  const { default: recipe } = await import(pathToFileURL(path.join(folder, 'recipe.mjs')).href), made = await recipe({ screen, font, picture, kit: kit('kit.js') });
  const play = { devices: ['iphone'], looks: ['light', 'dark'], knobs: [], ...made.play, format: PLAY }, choices = play.choices ?? [];
  if (choices.length > 9) throw Error('Nine versions at most.');
  if (choices.length < 2 || !choices.every(c => c.v && c.name)) throw Error('play.choices needs at least two versions, each with v and name.');
  if ((play.kind ?? 'one') === 'one' && !choices.every(c => /^[a-z]$/.test(c.v))) throw Error('On a pick-one question each v is a single letter: a, b, c.');
  let { html } = made;
  const reaches = html.match(/(?:src|href)=["']?(?!data:|#)[a-z./][^"' >]*|url\(["']?(?!data:|#|%23|\$\{)[^)"']+|@import[^;]+/gi);
  if (reaches) throw Error(`The prototype still points outside its file: ${[...new Set(reaches)].slice(0, 5).join(', ')}`);
  const first = '<meta charset="utf-8">';
  if (!html.includes(first)) throw Error(`The prototype needs ${first}`);
  html = html.replace(first, () => `${first}<meta http-equiv="Content-Security-Policy" content="${RULES}"><script>${kit('touch.js')}</script>`);
  if (Buffer.byteLength(html) > MOST) throw Error(`The prototype is ${kb(Buffer.byteLength(html))}. 3 MB is the most.`);
  const page = kit('stand.html').replace('/*PLAY*/null', () => inside(play)).replace('/*HTML*/null', () => inside(html));
  // A picture that came in another way than through `picture` has no source anybody knows.
  // Anything written another way than `picture` writes it counts as such a one, also inside an SVG. An SVG in base64 hides what is in it, so it does too.
  const all = made.html.match(/data(:|%3a)(?!font\/|text\/|image\/svg\+xml(?:;charset=[\w-]+)?,)[a-z;,]/gi) ?? [], ours = [...html.matchAll(/data:image\/webp;base64,([\w+/=]+)/g)].filter(m => pictures.has(m[1])), known = all.length === ours.length;
  const sources = known ? [...pictures].filter(([data]) => html.includes(data)) : null;
  mkdirSync(out, { recursive: true });
  const question = { options: choices.map(({ v, name, try: t }) => ({ v, name, ...(t && { try: t }) })), play: { format: PLAY, file: `play/${name}.html`, hash: hashText(html), devices: play.devices, looks: play.looks, knobs: play.knobs } };
  writeFileSync(path.join(out, name + '.play.html'), html); writeFileSync(path.join(out, name + '.html'), page);
  return { name, out, html, page, play, question, sources, sent: gzipSync(html).length };
}

/** Puts the packed file into a topic, with a small copy of every picture inside it, so the phone's rule can be checked. A picture that is only linked into the
 * project is not copied: it stays what it was, and the prototype then opens only on the Mac. */
export function place(project, { home, dir }, { name, html, question, sources }) {
  const to = path.join(dir, 'play'), file = path.join(to, name + '.html'), rel = f => path.relative(home, f).split(path.sep).join('/'), root = realpathSync(project.root);
  // Also the settled rounds that wait in the topic's history.
  const set = existsSync(path.join(dir, 'questions.json')) ? readQuestions(dir) : {};
  if (set.questions?.some(q => q.play?.file === rel(file) && q.play.hash !== question.play.hash)) throw Error(`A question already shows ${rel(file)}, and this one is different. Give the folder a new name, such as the next round's.`);
  mkdirSync(to, { recursive: true });
  const pictures = sources?.flatMap(([data, source]) => {
    const own = path.resolve(root, path.relative(path.resolve(project.root), source)), plain = realpathSync(source) === own && own.startsWith(root + path.sep), svg = /\.svg$/i.test(source);
    if (!plain) return [rel(source)];
    if (svg) return []; // An icon of the design.
    const copy = path.join(to, 'pictures', hashText(data).slice(7, 19) + '.webp');
    mkdirSync(path.dirname(copy), { recursive: true }); writeFileSync(copy, Buffer.from(data, 'base64'));
    return [rel(copy)];
  });
  writeFileSync(file, html);
  return { file, macOnly: !pictures || pictures.some(p => p.startsWith('../')), question: { ...question, play: { ...question.play, file: rel(file), ...(pictures && { pictures: [...new Set(pictures)] }) } } };
}

/** Opens it as it will be played, sealed, on every device, in both looks and every version. */
export async function tryOut({ name, out, page, play }, root) {
  const engines = (await Promise.all([launchSafari(root).then(b => b && ['Safari', b]), launch(root).then(b => b && ['Chrome', b])])).filter(Boolean), wrong = new Set(), shots = [], shot = path.join(out, name + '.png');
  if (!engines.length) return { engines: [], wrong: [] };
  const server = createServer((q, r) => { r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': 'sandbox allow-scripts; ' + RULES }); r.end(page); });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const address = `http://127.0.0.1:${server.address().port}/`; let slowest = 0;
  try {
    await Promise.all(engines.map(async ([engine, browser], first) => {
      await Promise.all(play.devices.flatMap(device => play.looks.map(async look => {
        let tapped = '';
        const no = text => wrong.add(`${engine}, ${device}, ${look}${tapped && `, when ${tapped} is tapped`}: ${text}`), [width, height, w, h] = DEVICES[device] ?? [];
        if (!width) return no('there is no such device');
        const context = await browser.newContext({ viewport: { width, height }, screen: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, colorScheme: look }), p = await context.newPage();
        p.setDefaultTimeout(8000); p.on('pageerror', e => no(e.message)); p.on('console', m => ['error', 'warning'].includes(m.type()) && no(m.text())); p.on('request', r => { if (!r.url().startsWith('data:') && r.url() !== address && !r.url().startsWith('about:')) no('asked for ' + r.url()); });
        try {
          await p.goto(address); await p.waitForSelector('iframe[data-ready]').catch(() => { throw Error('it never said it was ready'); });
          const f = p.frames()[1], frame = await p.evaluateHandle(() => document.querySelector('iframe')), size = () => f.evaluate(() => `${innerWidth} ${innerHeight}`), before = await size();
          for (const [i, { v }] of play.choices.entries()) {
            // As someone would: through the player, whose number keys switch versions.
            const ms = await p.evaluate(key => new Promise(done => { const t = performance.now(); dispatchEvent(new KeyboardEvent('keydown', { key })); requestAnimationFrame(() => setTimeout(() => done(performance.now() - t))); }), String(i + 1));
            slowest = Math.max(slowest, ms); await p.waitForTimeout(250);
            if (await f.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) no(`${v} is wider than the screen`);
            if (!first) shots.push([`${device}, ${look}, ${v}`, (await p.screenshot()).toString('base64'), width]);
          }
          await frame.evaluate(e => e.contentWindow.postMessage({ type: 'reset' }, '*')); await p.waitForTimeout(100);
          if (await size() !== before) no('it changed its own size');
          // One that breaks when it is touched opens just fine. So every version is tapped all over, in both looks, on the first device and in one engine.
          if (first === engines.length - 1 && device === play.devices[0]) for (const [i, { v }] of play.choices.entries()) {
            tapped = v; await p.evaluate(key => dispatchEvent(new KeyboardEvent('keydown', { key })), String(i + 1));
            const box = await p.locator('iframe').boundingBox();
            for (const y of [0.15, 0.3, 0.45, 0.6, 0.75, 0.92]) for (const x of [0.2, 0.5, 0.8]) { await p.touchscreen.tap(box.x + box.width * x, box.y + box.height * y); await p.waitForTimeout(40); }
          }
        } catch (error) { no(error.message.split('\n')[0]); }
        await context.close();
      })));
      if (!first && shots.length) {
        const p = await browser.newPage({ viewport: { width: 1600, height: 900 } });
        await p.setContent(`<style>body{margin:16px;font:13px system-ui;display:flex;flex-wrap:wrap;gap:16px;background:#888}figure{margin:0}img{display:block}</style>${shots.sort(([a], [b]) => (a < b ? -1 : 1)).map(([n, d, w]) => `<figure><img src="data:image/png;base64,${d}" width="${w / 2}"><figcaption>${n}</figcaption></figure>`).join('')}`);
        await p.screenshot({ path: shot, fullPage: true });
      }
    }));
  } finally { server.close(); await Promise.all(engines.map(([, b]) => b.close())); }
  return { engines: engines.map(([n]) => n), wrong: [...wrong], slowest: Math.round(slowest), shot };
}

/** The whole command. Gives back whether it was fine. */
export async function prototype(project, folder, topic) {
  const made = await pack(folder), show = f => path.relative(process.cwd(), f) || '.';
  console.log(`${made.name}: ${kb(Buffer.byteLength(made.html))}, and ${kb(made.sent)} when sent.${made.sent > 300 * 1024 ? ' The goal is 300 KB.' : ''}`);
  const { engines, wrong, slowest, shot } = await tryOut(made, project?.root);
  if (!engines.length) console.log('Not tried, so not ready to show: there is no browser here. Run: picks install-browser');
  else console.log(`Tried in ${engines.join(' and ')}: ${made.play.choices.length} versions on ${made.play.devices.join(', ')}. The slowest switch took ${slowest} ms.${engines.includes('Safari') ? '' : ' Safari\'s engine is not here, and phones use it. Say so when you show this.'}`);
  if (wrong.length) { console.log('Not right:\n' + wrong.map(w => '- ' + w).join('\n')); return false; }
  const done = topic ? place(project, topic, made) : { question: made.question };
  writeFileSync(path.join(made.out, made.name + '.play.json'), JSON.stringify(done.question, null, 2) + '\n');
  if (shot) console.log('Look at ' + show(shot) + ', then play with it yourself: ' + show(path.join(made.out, made.name + '.html')));
  if (topic) {
    if (done.macOnly) console.log('It will open only on the Mac, because of a picture inside: ' + (done.question.play.pictures?.filter(p => p.startsWith('../')).join(', ') ?? 'one that didn\'t come through picture(), so nobody knows where it is from') + '.');
    console.log(`Put in ${show(done.file)}. Add what is in ${show(path.join(made.out, made.name + '.play.json'))} to the question, with a still picture on every option. Then run: picks check ${topic.id}`);
  }
  return true;
}
