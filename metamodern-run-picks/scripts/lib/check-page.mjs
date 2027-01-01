/** Uses a copy of the topic, never the real answers, in headless Chromium: phone, narrow and desktop widths in Light and Dark,
 * then real taps, notes, picture comments, a reload, a copy and a new round under an open page. */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readFont, readLook, tabLook } from './brand.mjs';
import { launch, NO_BROWSER } from './browser.mjs';
import { answered, opts } from './rules.mjs';
import { startServer } from './server.mjs';

const wait = ms => new Promise(done => setTimeout(done, ms));

export async function checkPage(project, topic, { set: Q, answers: A }) {
  const problems = [], notes = [], bad = m => problems.push(m), warn = m => notes.push(m);
  const { id, home, dir } = topic, R = Q.round ?? 1, qs = Q.questions;
  for (const name of project.fonts.keys()) { const { problem } = await readFont(project, name); if (problem) bad('theme.fonts: ' + problem); }
  for (const which of ['icon', 'share']) { const { problem } = await readLook(project, which); if (problem) bad(`theme.${which}: ${problem}`); }
  const { problem: tabProblem } = await tabLook(project); if (tabProblem) bad('theme.tab.mark: ' + tabProblem);
  const browser = await launch(project.root);
  if (!browser) return { problems: [...problems, NO_BROWSER + ' Or check the file alone with --file.'], notes };

  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'picks-check-')));
  const copy = path.join(tmp, 'topics', id), copyDir = path.join(copy, path.relative(home, dir));
  mkdirSync(copyDir, { recursive: true });
  // Pictures are read through links. The questions and answers are separate files.
  const own = new Set(['questions.json', 'answers.json', 'history', 'records', 'picks.md']);
  const link = (from, to, skip) => { for (const name of readdirSync(from)) if (!skip(name) && !name.endsWith('.tmp')) symlinkSync(path.join(from, name), path.join(to, name)); };
  link(dir, copyDir, name => own.has(name) || name.startsWith('.picks-write'));
  if (home !== dir) link(home, copy, name => name === path.basename(dir));
  const before = structuredClone(A);
  if (before.rounds) delete before.rounds[R];
  // The page is tried as if nothing was answered or canceled yet.
  delete before.canceled;
  // A finished or parked topic is still checked as an open page.
  writeFileSync(path.join(copyDir, 'questions.json'), JSON.stringify({ ...Q, done: undefined, parked: undefined }));
  writeFileSync(path.join(copyDir, 'answers.json'), JSON.stringify(before));
  const shots = path.join(home, 'working/check');
  mkdirSync(shots, { recursive: true });
  const server = await startServer({ ...project, topics: [path.join(tmp, 'topics')], state: path.join(tmp, 'state'), fixed: true }, { quiet: true, port: 0 });
  const origin = `http://127.0.0.1:${server.port}`, base = `${origin}/picks/${encodeURIComponent(id)}`;
  const readCopy = () => JSON.parse(readFileSync(path.join(copyDir, 'answers.json'), 'utf8'));
  try { await tryPage(); } catch (error) { bad('The check stopped: ' + error.message.split('\n')[0]); }
  finally { await browser.close(); server.close(); rmSync(tmp, { recursive: true, force: true }); }
  return { problems, notes, shots };

  async function tryPage() {
    const has = v => Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== '';
    // Scroll through the page so every lazy picture loads, then wait for them, then go back to the top.
    async function loadAll(page) {
      await page.evaluate(async () => {
        const step = innerHeight * 0.8;
        for (let y = 0; y < document.documentElement.scrollHeight; y += step) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); }
        scrollTo(0, document.documentElement.scrollHeight);
        await new Promise(r => setTimeout(r, 120));
      });
      await page.waitForFunction(() => [...document.images].every(i => i.complete), null, { timeout: 30000 }).catch(() => {});
      await page.evaluate(() => scrollTo(0, 0));
    }
    await Promise.all([[360, 780, 'light'], [390, 844, 'dark'], [669, 900, 'light'], [1280, 900, 'light'], [1280, 900, 'dark']].map(async ([w, h, scheme]) => {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(base, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-q], .done, #settled', { timeout: 8000 }).catch(() => bad(`At ${w} wide the page didn't draw.`));
      await loadAll(page);
      // The page clips what is too wide, so measure with the clipping off. Otherwise cut-off content passes.
      const wide = await page.evaluate(() => {
        document.body.style.overflowX = 'visible';
        const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const first = over > 1 && [...document.querySelectorAll('main *, main, header')].find(e => e.getBoundingClientRect().right > document.documentElement.clientWidth + 1);
        document.body.style.overflowX = '';
        return over > 1 ? `${over} px too wide${first ? `, from "${(first.innerText || first.className || first.tagName).toString().trim().split('\n')[0].slice(0, 50)}"` : ''}` : '';
      });
      // On a busy computer a large picture can be cut off on its way. So one that failed is loaded once more, and only what fails twice is a problem.
      const again = await page.evaluate(async () => {
        const failed = [...document.images].filter(i => i.complete && !i.naturalWidth);
        await Promise.all(failed.map(i => new Promise(go => { i.addEventListener('load', go, { once: true }); i.addEventListener('error', go, { once: true }); setTimeout(go, 15000); i.src = i.src; })));
        return failed.filter(i => i.naturalWidth).map(i => i.getAttribute('src'));
      });
      if (again.length) {
        notes.push(`At ${w} wide, a picture only loaded the second time: ${[...new Set(again)].slice(0, 5).join(', ')}. That can happen on a busy computer. When it comes back, look at the file.`);
        for (let n = again.length; n > 0; n--) { const at = errors.findIndex(e => /^Failed to load resource: net::/.test(e)); if (at >= 0) errors.splice(at, 1); }
      }
      const r = await page.evaluate(() => ({
        broken: [...document.images].filter(i => !i.complete || !i.naturalWidth).map(i => i.getAttribute('src')),
        theme: document.documentElement.dataset.theme,
      }));
      if (wide) bad(`At ${w} wide in ${scheme} the page is ${wide}. Part of it is cut off.`);
      if (r.broken.length) bad(`At ${w} wide: pictures that don't load: ${r.broken.slice(0, 5).join(', ')}${r.broken.length > 5 ? ` and ${r.broken.length - 5} more` : ''}`);
      if (r.theme !== scheme) bad(`At ${w} wide the page drew ${r.theme} on a device set to ${scheme}.`);
      if (errors.length) bad(`At ${w} wide in ${scheme}: page errors: ${errors.join(' | ')}`);
      await page.screenshot({ path: path.join(shots, `${w}-${scheme}.png`), fullPage: true });
      await ctx.close();
    }));

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base, { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-q], #settled');
    const tappable = qs.filter(q => !q.replacedBy && q.kind !== 'look' && (q.round ?? 1) === R && opts(q).length >= 2);
    const vals = q => opts(q).map(o => o.v);
    const sel = (q, v) => q.kind === 'go' ? `[data-q="${q.id}"] [data-go="${v}"]` : `[data-q="${q.id}"] [data-opt="${v}"] [data-stance="${q.exploring ? 'further' : 'pick'}"]`;
    const stance = (q, v, s) => `[data-q="${q.id}"] [data-opt="${v}"] [data-stance="${s}"]`;
    const saved = () => readCopy().rounds?.[R] ?? {};
    // The page marks itself busy from the first tap until the server has the answer.
    const settle = async () => {
      await wait(80);
      await page.waitForFunction(() => document.querySelector('[data-status]')?.dataset.status !== 'busy', null, { timeout: 8000 }).catch(() => bad('A save took more than 8 seconds.'));
    };
    const name = (q, v) => opts(q).find(o => o.v === v)?.name;
    const words = (q, v) => Array.isArray(v) ? (q.exploring ? 'take further: ' : '') + v.map(x => name(q, x)).join(', ') : (q.kind === 'one' ? v.toUpperCase() + ' · ' : '') + name(q, v);
    const countOnPage = async () => { const t = await page.getAttribute('[data-count]', 'data-count'); const [a, b] = String(t).split('/').map(Number); return { done: a, total: b }; };
    const listOpen = async () => { const l = await (await fetch(`${origin}/picks/_list`)).json(); return l.find(x => x.id === id)?.open; };
    const agree = async when => {
      const c = await countOnPage(), open = await listOpen();
      if (c.total - c.done !== open) bad(`${when}: the page says ${c.done} of ${c.total} answered, the list says ${open} open.`);
    };

    await checkMarks(page, { countOnPage, agree, saved, settle });
    await checkHeard(page, { saved, settle });

    // A comparison is an answer even with no preferred route.
    const pair = Q.kind === 'plan' && tappable.find(q => q.kind === 'one' && vals(q).length === 2);
    if (pair) {
      const both = `[data-q="${pair.id}"] [data-explore-both]`;
      const [a, b] = vals(pair);
      const before = await countOnPage();
      await page.click(sel(pair, a));
      await page.click(both);
      await settle();
      if (saved().picks?.[pair.id] !== a || saved().explore?.[pair.id]?.length !== 2) bad('Explore both lost the preferred option or the comparison.');
      await page.click(sel(pair, b));
      await page.click(sel(pair, b));
      await settle();
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector(both);
      if (has(saved().picks?.[pair.id]) || await page.getAttribute(both, 'aria-pressed') !== 'true') bad('Clearing the preference lost the comparison.');
      if ((await countOnPage()).done !== before.done + 1) bad('Comparison alone should count once.');
      await agree('With a comparison and no pick');
      await page.click('[data-copy]');
      await wait(200);
      const summary = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
      if (!summary.toLowerCase().includes('explore ' + a + ' + ' + b)) bad('Copied answers lost the requested comparison.');
      if (!vals(pair).every(v => summary.includes(name(pair, v)))) bad('Copied answers lost the names of the compared options.');
      await page.click(both);
      await settle();
      if (saved().explore?.[pair.id]) bad('Clearing a comparison did not persist.');
    }
    const group = Q.kind === 'plan' && tappable.find(q => vals(q).length > 2);
    if (group) {
      const section = page.locator(`[data-q="${group.id}"]`);
      const edit = section.locator('[data-explore-options]');
      const apply = section.locator('[data-explore-apply]');
      const paths = [vals(group)[0], vals(group).at(-1)];
      await edit.click();
      for (const path of paths) {
        if (!await apply.isDisabled()) bad('A single option cannot be a comparison.');
        await section.locator('[data-explore-option=' + JSON.stringify(path) + ']').click();
      }
      await apply.click();
      await settle();
      if (JSON.stringify(saved().explore?.[group.id]) !== JSON.stringify(paths)) bad('The requested subset did not persist.');
      await edit.click();
      await section.locator('[data-explore-clear]').click();
      await settle();
      if (saved().explore?.[group.id]) bad('Clearing a subset did not persist.');
    }

    if (tappable.length) {
      const q1 = tappable[0], q2 = tappable[1];
      const [a0, a1] = vals(q1);
      // Two taps in the same moment, then a note straight after, then a second question.
      await page.evaluate(([s0, s1]) => { document.querySelector(s0).click(); document.querySelector(s1).click(); }, [sel(q1, a0), sel(q1, a1)]);
      await page.fill(`[data-note="${q1.id}"]`, 'check note\nsecond line');
      if (q2) await page.click(sel(q2, vals(q2)[0]));
      await settle();
      const s1 = saved();
      const want1 = q1.kind === 'several' ? [a0, a1] : a1;
      if (JSON.stringify(s1.picks?.[q1.id]) !== JSON.stringify(want1)) bad(`Fast taps: "${q1.id}" saved ${JSON.stringify(s1.picks?.[q1.id])}, expected ${JSON.stringify(want1)}.`);
      if (s1.notes?.[q1.id] !== 'check note\nsecond line') bad(`The note typed right after a tap wasn't saved with its line break (saved ${JSON.stringify(s1.notes?.[q1.id])}).`);
      if (q2 && !s1.picks?.[q2.id]) bad(`The second question's tap wasn't saved.`);
      await agree('After the first taps');
      // A reload shows what was saved.
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('[data-q]');
      if (await page.getAttribute(sel(q1, a1), 'aria-pressed') !== 'true') bad('After a reload the saved pick isn\'t shown.');
      if (await page.inputValue(`[data-note="${q1.id}"]`) !== 'check note\nsecond line') bad('After a reload the note isn\'t shown as typed.');
      // Copy only this round, with the topic and round on the last line.
      await page.click('[data-copy]');
      await wait(200);
      const text = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
      if (!text.trimEnd().endsWith(`Picks · ${id} r${R}`)) bad('Copy my picks doesn\'t end with the topic and round.');
      if (!text.includes(`- ${q1.title}: ${words(q1, want1)}`)) bad(`Copy my picks doesn't say "${q1.title}: ${words(q1, want1)}".`);
      if (!text.includes('  Note: check note\n  second line')) bad('Copy my picks doesn\'t carry the note with its line break.');
      const c0 = await countOnPage();
      if (!text.split('\n')[0].includes(`${c0.done} of ${c0.total} answered`)) bad(`Copy's first line doesn't match the bar's count (${c0.done} of ${c0.total}).`);
      for (const q of qs.filter(q => (q.round ?? 1) < R && !q.replacedBy)) {
        const rounds = readCopy().rounds ?? {};
        const before = Object.entries(rounds).some(([r, v]) => Number(r) < R && answered(q, v));
        if (!answered(q, rounds[R]) && before && text.includes(`- ${q.title}:`)) bad(`Copy includes "${q.title}", settled in an earlier round.`);
      }
      // A second tap clears; then the note alone still counts, and survives a reload.
      await page.click(sel(q1, a1));
      await settle();
      const left = q1.kind === 'several' ? [a0] : undefined; // on a pick-several question a0 stays picked
      if (JSON.stringify(saved().picks?.[q1.id]) !== JSON.stringify(left)) bad(`A second tap on "${q1.id}" didn't clear it (saved ${JSON.stringify(saved().picks?.[q1.id])}).`);
      if (q1.kind !== 'several') {
        const st = await page.getAttribute(`[data-rail="${q1.id}"]`, 'data-state');
        if (st !== 'note') bad(`A note with no pick shows as "${st}" in the side list, not as a note.`);
        await agree('With a note and no pick');
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForSelector('[data-q]');
        if (await page.getAttribute(`[data-rail="${q1.id}"]`, 'data-state') !== 'note') bad('After a reload the note-only answer isn\'t counted.');
        if ((await countOnPage()).done !== c0.done) bad(`A note with no pick isn't counted as answered (${(await countOnPage()).done}, expected ${c0.done}).`);
      }
      // None of these, Keep going and No, on the first pick-one or pick-several question.
      const qc = tappable.find(q => q.kind === 'one' || q.kind === 'several');
      if (qc) {
        // An exploring question has Take further, and no Keep going.
        const [c0v, c1v] = vals(qc), on = qc.exploring ? 'further' : 'more', onWord = qc.exploring ? 'Take further' : 'Keep going';
        await page.click(sel(qc, c0v));
        await page.click(`[data-none="${qc.id}"]`);
        await settle();
        let s = saved();
        if (!(s.none ?? []).includes(qc.id)) bad(`None of these on "${qc.id}" wasn't saved.`);
        if (has(s.picks?.[qc.id])) bad(`None of these on "${qc.id}" didn't clear its pick.`);
        await page.click(stance(qc, c0v, on));
        await page.click(stance(qc, c1v, 'no'));
        await settle();
        s = saved();
        if ((s.none ?? []).includes(qc.id)) bad(`${onWord} on "${qc.id}" didn't take away None of these.`);
        const kept = (qc.exploring ? s.picks : s.more)?.[qc.id];
        if (JSON.stringify(kept) !== JSON.stringify([c0v])) bad(`${onWord} on "${qc.id}" saved ${JSON.stringify(kept)}.`);
        if (JSON.stringify(s.no?.[qc.id]) !== JSON.stringify([c1v])) bad(`No on "${qc.id}" saved ${JSON.stringify(s.no?.[qc.id])}.`);
        if (await page.getAttribute(`[data-q="${qc.id}"] [data-opt="${c1v}"]`, 'data-dim') !== '1') bad('An option with No isn\'t dimmed.');
        await agree('After Keep going and No');
        await page.click(stance(qc, c1v, 'no'));
        await settle();
        if (has(saved().no?.[qc.id])) bad('A second tap on No didn\'t clear it.');
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForSelector('[data-q]');
        if (await page.getAttribute(stance(qc, c0v, on), 'aria-pressed') !== 'true') bad(`After a reload ${onWord} isn't shown.`);
      } else warn('No pick-one or pick-several question this round, so None of these, Keep going and No weren\'t tapped.');
    } else warn('Nothing to tap in this round, so taps weren\'t tested.');

    // A tap from an open page must not save an answer in a newer round.
    if (tappable.length) {
      const q1 = tappable[0];
      const Qn = JSON.parse(readFileSync(path.join(copyDir, 'questions.json'), 'utf8'));
      Qn.round = R + 1;
      writeFileSync(path.join(copyDir, 'questions.json'), JSON.stringify(Qn, null, 2));
      await page.click(sel(q1, vals(q1)[0]));
      await wait(800);
      const shown = await page.isVisible('[data-stale]');
      if (!shown && readCopy().rounds?.[R + 1]) bad('A tap from the old round was saved into the new one.');
      if (!shown) warn('The page followed the new round before the tap, so the stale banner wasn\'t seen.');
      if (readCopy().rounds?.[R + 1]) bad('A tap from the old round was saved into the new one.');
    }
    if (errors.length) bad(`While tapping: page errors: ${errors.join(' | ')}`);
    await ctx.close();
  }

  // ---------- Pointing at a picture ----------
  /* On the first open question with a picture that isn't answered yet: open it full size, drop a point and type a note,
     drag an area and type a note, move the point, close, reload and find both on the page and in the view, then delete
     both. A mark with words counts as an answer; once both are gone the count is back where it was. */
  async function checkMarks(page, { countOnPage, agree, saved, settle }) {
    const marksQ = qs.find(q => !q.replacedBy && q.kind !== 'look' && (q.round ?? 1) === R && [...(q.options ?? []), ...(q.pictures ?? [])].some(p => p.img));
    if (!marksQ) { warn('No open question has a picture, so pointing wasn\'t tested.'); return; }
    const shotSel = `[data-q="${marksQ.id}"] button[data-shot]`;
    const layer = '[data-viewer] [data-layer]';
    const marks = () => saved().marks?.[marksQ.id] ?? [];
    const openView = async () => {
      await page.locator(shotSel).first().scrollIntoViewIfNeeded();
      await page.locator(shotSel).first().click();
      await page.waitForSelector('[data-viewer]');
      await page.waitForFunction(() => { const i = document.querySelector('[data-viewer] .viewer-img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 15000 });
      await page.waitForSelector(layer + '.live', { timeout: 5000 });
      return page.locator(layer).boundingBox();
    };
    const before = await countOnPage();
    let b = await openView();
    if (!b) { bad('The full-size view has no picture to point at.'); return; }
    // A point: down and up in one place, then words, then the save shortcut.
    await page.mouse.click(b.x + b.width * 0.5, b.y + b.height * 0.3);
    await page.waitForSelector('[data-composer] textarea', { timeout: 3000 }).catch(() => bad('Clicking the picture didn\'t open a note box.'));
    await page.keyboard.type('check point\nsecond line');
    await page.screenshot({ path: path.join(shots, 'mark-point-typing.png') });
    await page.keyboard.press('ControlOrMeta+Enter');
    // An area: a drag well past 6 px.
    await page.mouse.move(b.x + b.width * 0.15, b.y + b.height * 0.55);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(b.x + b.width * (0.15 + 0.06 * i), b.y + b.height * (0.55 + 0.03 * i));
    await page.mouse.up();
    await page.waitForSelector('[data-composer] textarea', { timeout: 3000 }).catch(() => bad('Dragging across the picture didn\'t open a note box.'));
    await page.keyboard.type('check area');
    await page.screenshot({ path: path.join(shots, 'mark-area-typing.png') });
    // Clicking away saves a note with words.
    await page.mouse.click(b.x + 4, b.y + 4);
    await settle();
    let m = marks();
    if (m.length !== 2) { bad(`Pointing saved ${m.length} marks, expected 2 (${JSON.stringify(m).slice(0, 300)}).`); return; }
    const pt = m.find(x => x.kind === 'point'), ar = m.find(x => x.kind === 'area');
    if (!pt || pt.text !== 'check point\nsecond line') bad(`The point's note wasn't saved as typed (${JSON.stringify(pt?.text)}).`);
    if (!ar || ar.text !== 'check area' || !(ar.w > 0.2 && ar.h > 0.1)) bad(`The area wasn't saved with its size and note (${JSON.stringify(ar)}).`);
    if (pt && (Math.abs(pt.x - 0.5) > 0.02 || Math.abs(pt.y - 0.3) > 0.02)) bad(`The point landed at ${pt.x}, ${pt.y}, not where it was dropped (0.5, 0.3).`);
    if (pt && (!Array.isArray(pt.of) || pt.px?.length !== 2 || !pt.stamp)) bad(`A mark is missing its pixels, its picture's size or its stamp (${JSON.stringify(pt)}).`);
    // A mark is an answer.
    const after = await countOnPage();
    if (after.done !== before.done + 1) bad(`A note on a picture isn't counted as an answer (${after.done} of ${after.total}, was ${before.done}).`);
    await agree('With notes on a picture');
    // Copy my picks carries the marks in words.
    await page.keyboard.press('Escape');
    await page.click('[data-copy]');
    await wait(200);
    const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    if (!/, point 1 at 50% across, 30% down: check point\n {4}second line/.test(copied)) bad(`Copy my picks doesn't carry the point in words (${JSON.stringify(copied.split('\n').find(l => l.includes('point 1')) ?? '')}).`);
    if (!/, area 2 at \d+% across, \d+% down, \d+% wide and \d+% tall: check area/.test(copied)) bad('Copy my picks doesn\'t carry the area in words.');
    b = await openView();
    // Zoom in: the pin stays on its spot.
    const pinAt = async () => page.evaluate(() => { const p = document.querySelector('[data-viewer] .pin:not(.tag)'); const l = document.querySelector('[data-viewer] [data-layer]').getBoundingClientRect(); const r = p.getBoundingClientRect(); return [(r.left - l.left) / l.width, (r.bottom - l.top) / l.height]; });
    await page.click('[data-viewer] button[aria-label="Larger"]');
    await wait(150);
    const [zx, zy] = await pinAt();
    if (Math.abs(zx - 0.5) > 0.02 || Math.abs(zy - 0.3) > 0.02) bad(`After zooming in, the point's pin sits at ${zx.toFixed(3)}, ${zy.toFixed(3)}, not on its spot.`);
    await page.keyboard.press('0');
    await wait(150);
    b = await page.locator(layer).boundingBox();
    await page.screenshot({ path: path.join(shots, 'mark-both.png') });
    // Move the point by dragging its pin.
    const pin = await page.locator('[data-viewer] [data-layer] > .pin').first().boundingBox();
    if (pin) {
      await page.mouse.move(pin.x + pin.width / 2, pin.y + pin.height / 2);
      await page.mouse.down();
      for (let i = 1; i <= 5; i++) await page.mouse.move(pin.x + pin.width / 2 + 8 * i, pin.y + pin.height / 2 + 6 * i);
      await page.mouse.up();
      await settle();
      const moved = marks().find(x => x.kind === 'point');
      if (!moved || Math.abs(moved.x - pt.x) < 0.01) bad(`Dragging the point didn't move it (${JSON.stringify(moved && [moved.x, moved.y])}).`);
      else if (moved.text !== pt.text) bad('Moving the point changed its words.');
    } else bad('No pin to drag in the full-size view.');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-viewer]', { state: 'detached', timeout: 3000 }).catch(() => bad('Escape didn\'t close the full-size view.'));
    // After a reload: both are listed under the question and drawn small on the picture, and both are in the view.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-q]');
    const listed = await page.locator(`[data-q="${marksQ.id}"] [data-marknote]`).count();
    if (listed !== 2) bad(`After a reload, ${listed} notes are listed under the question, not 2.`);
    const small = await page.locator(`[data-q="${marksQ.id}"] .mk-mini .pin`).count();
    if (small < 2) bad(`After a reload, the picture shows ${small} small marks, not 2.`);
    await page.locator(`[data-q="${marksQ.id}"]`).screenshot({ path: path.join(shots, 'mark-listed.png') }).catch(() => {});
    // A listed note opens the view at that mark, with its words.
    await page.locator(`[data-q="${marksQ.id}"] [data-marknote]`).first().click();
    await page.waitForSelector('[data-composer] textarea', { timeout: 5000 }).catch(() => bad('Clicking a listed note didn\'t open it in the full-size view.'));
    const shown = await page.locator('[data-viewer] [data-layer] .pin').count();
    if (shown < 2) bad(`After a reload the full-size view shows ${shown} marks, not 2.`);
    // Delete both, from the note box.
    await page.click('[data-mark-delete]');
    await settle();
    if (marks().length !== 1) bad(`Deleting a mark left ${marks().length}.`);
    if (marks().some(x => x.n !== 1)) bad('Numbers didn\'t close up after a delete.');
    if ((await countOnPage()).done !== before.done + 1) bad('With one mark left, the question no longer counts as answered.');
    const last = page.locator('[data-viewer] [data-layer] > .pin, [data-viewer] [data-layer] > .mk-area').first();
    if (await last.count()) {
      const lb = await last.boundingBox();
      await page.mouse.click(lb.x + Math.min(10, lb.width / 2), lb.y + Math.min(10, lb.height / 2));
      await page.waitForSelector('[data-mark-delete]', { timeout: 3000 }).then(() => page.click('[data-mark-delete]'), () => bad('Clicking a mark didn\'t open it to change or delete.'));
      await settle();
    }
    if (marks().length) bad(`After deleting both marks, ${marks().length} are still saved.`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-viewer]', { state: 'detached', timeout: 3000 }).catch(() => {});
    if ((await countOnPage()).done !== before.done) bad(`With its marks gone, the count didn't go back (${(await countOnPage()).done}, was ${before.done}).`);

  }

  /** What I heard: a tick under a line saves under notWhatIMeant, and a second tap takes it away. */
  async function checkHeard(page, { saved, settle }) {
    if (!Array.isArray(Q.heard) || !Q.heard.length) return;
    const h = Q.heard[0];
    await page.locator('[data-heard]').scrollIntoViewIfNeeded();
    await page.click(`[data-nwim="${h.id}"]`);
    await settle();
    if (!(saved().notWhatIMeant ?? []).includes(h.id)) bad(`"Not what I meant" on ${h.id} wasn't saved.`);
    await page.locator('[data-heard]').screenshot({ path: path.join(shots, 'heard.png') }).catch(() => {});
    await page.click(`[data-nwim="${h.id}"]`);
    await settle();
    if ((saved().notWhatIMeant ?? []).includes(h.id)) bad(`A second tap on "Not what I meant" didn't take it away.`);
  }
}
