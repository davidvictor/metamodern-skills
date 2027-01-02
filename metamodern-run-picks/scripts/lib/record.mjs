/** Writes what was answered into the topic's readable record (picks.md) and prints this round for the agent.
 * answers.json is never changed, and nothing here edits a design. For each picture comment it prints the place, the words and
 * the smallest named part under it, then draws cut-outs into working/marks/. A connected round needs the exact delivered revision. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { MARK } from './brand.mjs';
import { deliveryFor, sayCommand, shortWords } from './delivery.mjs';
import { exclusive, readAnswers, readQuestions } from './history.mjs';
import { logDecision } from './log.mjs';
import { printOf, samePrint } from './looks.mjs';
import { drawCuts } from './marks.mjs';
import { pictureStamp } from './routes.mjs';
import { STALE, answered, canceledAt, comparisonProblem, describe, isLetter, letter, markPlace, marksBefore, marksOf, nameOf, onlyComment, openQuestions, optionNotes, saidBefore, sameVersion, versionNumber } from './rules.mjs';

const LIMIT = 128 * 1024;
const indent = (text, pad) => String(text).replace(/\n/g, '\n' + pad);
const when = at => (at ? new Date(at).toLocaleString('en-US', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'time not saved');
const pictureNumber = (q, m) => (q.pictures ?? []).findIndex(p => p.img === m.picture) + 1;

/** The smallest part under a comment, from <picture>.pieces.json beside the picture: [{ name, x, y, w, h, of? }] in picture pixels. */
function pieceUnder(home, m) {
  const file = path.join(home, m.picture), stem = file.replace(/\.[a-z0-9]+$/i, '');
  const sidecar = [file + '.pieces.json', stem + '.pieces.json'].find(existsSync);
  if (!sidecar) return '';
  let list;
  try { const data = JSON.parse(readFileSync(sidecar, 'utf8')); list = Array.isArray(data) ? data : data.pieces ?? []; } catch { return ''; }
  const [W, H] = m.of, cx = (m.x + (m.w ?? 0) / 2) * W, cy = (m.y + (m.h ?? 0) / 2) * H;
  const hit = list.map(p => { const [a, b] = Array.isArray(p.of) ? [W / p.of[0], H / p.of[1]] : [1, 1]; return { name: p.name, x: p.x * a, y: p.y * b, w: p.w * a, h: p.h * b }; })
    .filter(p => cx >= p.x && cx <= p.x + p.w && cy >= p.y && cy <= p.y + p.h).sort((a, b) => a.w * a.h - b.w * b.h);
  return hit[0]?.name ?? 'none of the listed parts';
}

function atomicWrite(file, contents) {
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, contents, { flag: 'wx' });
  try { renameSync(temp, file); } finally { rmSync(temp, { force: true }); }
}

export async function record(project, topic, { seq, log = true, reply } = {}) {
  const { id, home, dir } = topic, delivery = deliveryFor(project);
  const Q = readQuestions(dir), A = readAnswers(dir), R = Q.round ?? 1, rd = A.rounds?.[R];
  // An earlier comment on finished work has a message of its own, and can be recorded after a newer one took its place.
  const older = rd && seq !== undefined && String(rd.seq) !== String(seq) ? Q.questions.filter(q => q.kind === 'look' && saidBefore(q, rd).some(s => String(s.seq) === String(seq))) : [], at = older.length ? Number(seq) : rd?.seq;
  const request = await delivery.requestInfo(id, Q, at), words = reply === undefined ? null : shortWords(reply, 'The reply');
  // A newer one that reached nobody yet is still private, so the record waits for it.
  const hidden = older.length > 0 && !!request && !(await delivery.requestInfo(id, Q, rd.seq))?.delivery;
  if (request) {
    if (!rd || !request.delivery) throw Error('This round has not been submitted to this conversation. Draft picks are still private.');
    if (!await delivery.mine(id, R)) throw Error(`Only the conversation that asked (${request.name}) can record this submission.`);
    if (seq === undefined) throw Error('A connected round needs --seq=<the delivered revision>. Read that submission first.');
  }
  if (!rd) throw Error(`Nothing is saved for round ${R} yet.`);
  if (!older.length && seq !== undefined && String(rd.seq) !== String(seq)) throw Error(request?.detail === 'grouping' ? `${project.person} is still answering. Their newer answers arrive here in one message within two minutes, with this one in it. Wait for that message and record the revision it names.` : 'The saved revision has changed. Read the matching submission first.');
  for (const [round, saved] of Object.entries(A.rounds ?? {})) {
    const problem = comparisonProblem(Q, saved, { historical: Number(round) < R });
    if (problem) throw Error(`Round ${round}. ${problem}`);
  }
  const byId = new Map(Q.questions.map(q => [q.id, q]));
  const fieldName = key => (Q.noteFields ?? []).find(f => f.id === key)?.short ?? key;

  // ---------- This round, for the agent ----------
  const cuts = [], marksDir = path.join(home, 'working/marks'), shownFile = path.join(project.state, 'shown', `${id}.${R}`);
  // Without a conversation there is no receipt, so a small note says what the last record showed.
  const shownTo = request ? await delivery.recordedBefore(id, R, at) : existsSync(shownFile) ? Number(readFileSync(shownFile, 'utf8')) || 0 : 0;
  console.log(`${Q.title} · round ${R} · ${older.length ? `revision ${at}${hidden ? '' : `. A newer one, revision ${rd.seq}, comes in a message of its own. Record that one too`}` : `last saved ${when(rd.savedAt)}`}`);
  for (const q of older.length ? Q.questions.filter(q => q.kind === 'look') : Q.questions) {
    // Comments sent before this answer that no earlier record showed, such as ones that came in the same message.
    const sent = saidBefore(q, rd), came = sent.filter(s => !(s.seq <= shownTo) && !(older.length && s.seq > at));
    if (!came.length && (older.length || (!answered(q, rd) && !onlyComment(q, rd)))) continue;
    const before = q.kind === 'look' ? sent.flatMap(s => s.marks) : marksBefore(q.id, rd), every = [...before, ...marksOf(rd, q.id)].filter(m => !m.stale);
    // Each comment on finished work starts at 1 again, so the ones after the first have their own names.
    const nth = m => { const i = sent.findIndex(s => s.marks?.includes(m)), n = (i < 0 ? sent.length : i) + 1; return q.kind === 'look' && n > 1 ? '-comment' + n : ''; };
    // A name belongs to one picture, also when an option gets another file.
    const plain = m => `r${R}-${q.id}-${m.option ?? 'picture' + pictureNumber(q, m)}${nth(m)}`, alike = m => every.filter(x => plain(x) === plain(m));
    const named = m => { const version = versionNumber(m, alike(m)), whole = plain(m) + (version > 1 ? '-v' + version : ''); return { whole, base: `${whole}-${m.kind}${m.n}` }; };
    const show = (m, pad = '  ') => {
      if (m.stale) { console.log(`${pad}${markPlace(q, m)}: ${indent(m.text, pad + '  ')}\n${pad}  ${STALE}`); return; }
      const { whole, base } = named(m);
      const px = m.kind === 'area' ? `pixels ${m.px.slice(0, 2).join(', ')} to ${m.px.slice(2).join(', ')}` : `pixel ${m.px.join(', ')}`;
      const now = pictureStamp(path.join(home, m.picture)), piece = pieceUnder(home, m);
      console.log(`${pad}${markPlace(q, m)} (${px} of ${m.of.join(' by ')}): ${indent(m.text, pad + '  ')}`);
      const changed = !now || (m.stamp && now !== m.stamp);
      // Only the picture it was made on can show what it points at. A cut-out from then stays as it is.
      if (changed && (before.includes(m) || alike(m).some(x => !sameVersion(x, m)))) {
        console.log(`${pad}  Careful: ${now ? 'the picture changed after this comment was made' : 'the picture is gone'}. ${existsSync(path.join(marksDir, base + '.png')) ? `The cut-out from then: working/marks/${base}.png` : 'There is no cut-out from then, so go by the words and the place'}.`);
        return;
      }
      console.log(`${pad}  Cut-outs: working/marks/${base}.png and ${base}-clean.png. The whole: ${whole}-all.png`);
      if (piece) console.log(`${pad}  Part under it: ${piece}`);
      if (changed) console.log(`${pad}  Careful: ${now ? 'the picture changed after this comment was made' : 'the picture is gone'}. Look at the cut-out before acting on it.`);
      cuts.push({ picture: m.picture, whole: whole + '-all', base, mark: m });
    };
    for (const s of came) {
      console.log(`- ${q.title}: a comment, sent ${when(s.at)}${s.seq ? `, revision ${s.seq}` : ''}. Reply to it.`);
      for (const [key, text] of Object.entries(s.notes ?? {})) console.log(`  Note${key === q.id ? '' : ' on ' + letter(q, key.slice(q.id.length + 1))}: ${indent(text, '    ')}`);
      for (const m of s.marks ?? []) show(m);
    }
    // The whole picture has every number on it, also the ones from before, as long as it's still that picture.
    const shown = new Set(came.flatMap(s => s.marks ?? []));
    if (older.length) continue;
    for (const m of q.kind === 'look' ? [] : before) if (!m.stale && !shown.has(m) && pictureStamp(path.join(home, m.picture)) === m.stamp && marksOf(rd, q.id).some(x => sameVersion(x, m))) {
      const { whole, base } = named(m);
      cuts.push({ picture: m.picture, whole: whole + '-all', base, mark: m });
    }
    if (!answered(q, rd) && !onlyComment(q, rd)) continue;
    console.log(`- ${q.title}: ${q.kind === 'look' ? 'feedback on what was shown' : describe(q, rd)}`);
    if (onlyComment(q, rd)) console.log('  Reply to this. It answers nothing, so the question stays open, and you still wait for the answer.');
    if (rd.notes?.[q.id]) console.log(`  Note: ${indent(rd.notes[q.id], '    ')}`);
    for (const c of optionNotes(q, rd)) console.log(`  Note on ${letter(q, c.v)}: ${indent(c.text, '    ')}`);
    for (const m of marksOf(rd, q.id)) show(m);
  }
  const tell = older.length ? () => {} : line => console.log(line);
  for (const [key, note] of Object.entries(rd.notes ?? {})) if (!byId.has(key.split(':')[0])) tell(`- ${fieldName(key)}: ${indent(note, '  ')}`);
  for (const h of Q.heard ?? []) if (rd.notWhatIMeant?.includes(h.id)) tell(`- NOT WHAT I MEANT, ${h.id}. Read this first.\n  Said: ${indent(h.said, '    ')}\n  What changed: ${indent(h.did, '    ')}`);
  // Only what they liked as it is now. A picture replaced since then still waits for a look.
  const good = new Set();
  for (const q of Q.questions) if (q.kind === 'look' && A.looked?.[q.id]?.how === 'good' && samePrint(A.looked[q.id].print, await printOf(home, q))) good.add(q.id);
  const fine = Q.questions.filter(q => (q.round ?? 1) === R && good.has(q.id));
  if (fine.length) tell('Looks good, which is a look and never a go: ' + fine.map(q => q.title).join(' · '));
  const waiting = openQuestions(Q, A);
  const canceled = Q.questions.filter(q => canceledAt(A, q.id));
  if (waiting.length) tell('Still open: ' + waiting.map(q => q.title).join(' · '));
  if (canceled.length) tell(`Canceled by ${project.person}. Don't wait for these or ask them again: ` + canceled.map(q => q.title).join(' · '));

  // ---------- The record ----------
  const heading = `# ${Q.title}: picks\n\nWhat ${project.person} answered on the picks page \`${id}\`, newest round first. Written from the saved answers by the metamodern-run-picks skill. A pick sets direction. It doesn't approve a release.`;
  const rounds = Object.keys(A.rounds).map(Number).sort((a, b) => b - a);
  const liked = (q, r) => (q.round ?? 1) === r && good.has(q.id);
  const roundText = r => {
    const saved = A.rounds[r], out = [`## Round ${r}${r === R ? ' (this round)' : ''}, last saved ${when(saved.savedAt)}`, ''];
    for (const q of Q.questions) {
      const d = q.kind === 'look' ? '' : describe(q, saved), marks = marksOf(saved, q.id), note = saved.notes?.[q.id];
      if (d) out.push(`- **${q.title}:** ${d}${(q.round ?? 1) < r ? ' (changed from an earlier round)' : ''}`);
      else if ((q.round ?? 1) === r && q.kind !== 'look' && !q.replacedBy) out.push(`- **${q.title}:** ${canceledAt(A, q.id) ? 'canceled' : 'not answered'}`);
      else if (note || marks.length || optionNotes(q, saved).length || (q.kind === 'look' && saidBefore(q, saved).length)) out.push(`- **${q.title}:**${liked(q, r) ? ' looks good' : ''}`);
      else if (liked(q, r)) out.push(`- **${q.title}:** looks good`);
      for (const v of saved.explore?.[q.id] ?? []) out.push(`  - ${isLetter(v) ? v.toUpperCase() : v} · ${nameOf(q, v)}`);
      if (note) out.push(`  - Note: ${indent(note, '    ')}`);
      for (const c of optionNotes(q, saved)) out.push(`  - Note on ${letter(q, c.v)}: ${indent(c.text, '    ')}`);
      for (const m of marks) out.push(`  - ${markPlace(q, m)}: ${indent(m.text, '    ')}${m.stale ? '\n    ' + STALE : ''}`);
      for (const s of saidBefore(q, saved)) for (const [text, where, stale] of [...Object.entries(s.notes ?? {}).map(([key, text]) => [text, key === q.id ? '' : ' on ' + letter(q, key.slice(q.id.length + 1))]), ...(s.marks ?? []).map(m => [m.text, ', ' + markPlace(q, m), m.stale])]) out.push(`  - Comment${where}, sent ${when(s.at)}: ${indent(text, '    ')}${stale ? '\n    ' + STALE : ''}`);
    }
    for (const [key, note] of Object.entries(saved.notes ?? {})) if (!byId.has(key.split(':')[0])) out.push(`- **${fieldName(key)}:** ${indent(note, '  ')}`);
    if (r === R) for (const h of Q.heard ?? []) if (saved.notWhatIMeant?.includes(h.id)) out.push(`- **Not what I meant:** ${h.said} (${h.id})`);
    return out.join('\n').trimEnd();
  };
  const gone = Q.questions.filter(q => q.replacedBy);
  const tail = ['## Still open', '', ...(waiting.length ? waiting.map(q => `- ${q.title} (asked in round ${q.round ?? 1})`) : ['Nothing.']), '',
    ...(canceled.length ? ['## Canceled', '', ...canceled.map(q => `- ${q.title} (${when(canceledAt(A, q.id))})`), ''] : []),
    ...(gone.length ? ['## Replaced', '', ...gone.map(q => `- ${q.title} → \`${q.replacedBy}\``), ''] : [])].join('\n');
  const file = path.join(dir, 'picks.md');
  function writeRecord() {
    // Keep earlier rounds word for word, even if a later round reworded a question. Only this round is written again.
    const sections = new Map();
    for (const section of (existsSync(file) ? readFileSync(file, 'utf8') : '').split(/(?=^## )/m)) {
      const match = /^## Round (\d+)\b/.exec(section);
      if (match) sections.set(Number(match[1]), section.trimEnd().replace(/^(## Round \d+) \(this round\)/, '$1'));
    }
    const parts = [heading, ...rounds.map(r => (r === R ? roundText(r) : sections.get(r) ?? roundText(r))), tail];
    let size = Buffer.byteLength(parts.join('\n\n'));
    // Past 128 KiB, the oldest rounds move to records/ and leave a link.
    for (let i = rounds.length; i > 0 && size > LIMIT; i--) {
      const r = rounds[i - 1], section = parts[i];
      if (section.includes(`\n\n[Read round ${r}](records/`)) continue;
      const print = r === R ? '-' + createHash('sha256').update(section).digest('hex').slice(0, 16) : '', moved = `records/${r}${print}.md`;
      const link = section.split('\n', 1)[0] + `\n\n[Read round ${r}](${moved})`;
      if (Buffer.byteLength(section) <= Buffer.byteLength(link)) continue;
      const archive = path.join(dir, moved);
      mkdirSync(path.dirname(archive), { recursive: true });
      if (!existsSync(archive)) atomicWrite(archive, section + '\n');
      else if (readFileSync(archive, 'utf8').trimEnd() !== section) throw Error('An archived round differs from the record: ' + moved);
      size -= Buffer.byteLength(section) - Buffer.byteLength(link);
      parts[i] = link;
    }
    atomicWrite(file, parts.join('\n\n'));
  }

  // Draw away from the saved cut-outs, then publish everything together. A newer save can arrive while they are drawn.
  let pending;
  try {
    if (cuts.length) {
      mkdirSync(marksDir, { recursive: true });
      pending = mkdtempSync(path.join(marksDir, '.render-'));
      await drawCuts({ root: project.root, home, cuts, outDir: pending, color: project.theme.mark ?? MARK });
    }
    await exclusive(dir, () => {
      if (!isDeepStrictEqual(readQuestions(dir), Q) || !isDeepStrictEqual(readAnswers(dir), A)) throw Error('The questions or answers changed while recording. Read them again first.');
      if (pending) for (const name of readdirSync(pending)) renameSync(path.join(pending, name), path.join(marksDir, name));
      if (!hidden) writeRecord();
    });
  } finally { if (pending) rmSync(pending, { recursive: true, force: true }); }
  if (!request && (rd.keepOpen?.length || rd.said?.length)) { mkdirSync(path.dirname(shownFile), { recursive: true, mode: 0o700 }); atomicWrite(shownFile, String(rd.seq)); }
  if (!hidden) console.log('Wrote ' + path.relative(project.root, file));

  if (older.length) log = false;
  if (log && project.log?.endsWith('.mjs')) {
    // The project keeps its own decision log. It gets what was answered, and says what it did.
    const answers = Q.questions.filter(q => q.kind !== 'look' && answered(q, rd)).map(q => ({ title: q.title, answer: describe(q, rd) }));
    const { default: write } = await import(pathToFileURL(project.log).href);
    console.log(await write({ id, round: R, seq: rd.seq, title: Q.title, answers, record: file }));
  } else if (log && project.log) {
    const lines = Q.questions.filter(q => q.kind !== 'look' && answered(q, rd)).map(q => `- **${q.title}:** ${describe(q, rd)}`);
    if (lines.length) {
      const state = await logDecision(project, { id, round: R, seq: rd.seq, title: Q.title, lines, record: file });
      console.log({ added: 'Logged in ', updated: 'Updated the entry in ', already: 'Already logged in ' }[state] + path.relative(project.root, project.log));
    }
  }
  let said = null;
  if (request) {
    const told = await delivery.markRecorded(id, R, at).then(() => true, () => console.warn('The record was written. The page could not be told.'));
    if (told) try { said = (words ? await delivery.say(id, { reply: words }, at) : await delivery.receivedOf(id, R, at))?.reply ?? null; }
    catch (error) { console.warn(`The answer is recorded, so don't record it again. Only your words weren't saved: ${error.message}`); }
  }
  // Once for each, and never for the one just recorded. It comes along with something they do anyway, so it wakes nobody.
  const open = request ? await delivery.unclosed({ but: { id, round: R, seq: at } }).catch(() => []) : [];
  if (open.length) console.log(`\nYou recorded ${open.length === 1 ? 'this answer' : 'these answers'} earlier and never told ${project.person} what came of ${open.length === 1 ? 'it' : 'them'}. This is the only reminder. `
    + `If it's done, say what you did in one sentence. If not, go on and say it then.\n${open.map(one => `\n- ${one.id}, round ${one.round}, revision ${one.seq}, recorded ${when(one.at)}:\n${sayCommand(one.id, ` --seq=${one.seq} --did`)}`).join('\n')}`);
  // The last line, because every agent reads that one.
  console.log(said ? `\nSaved for ${project.person}: "${said.text}"\nNow say the same in this conversation, before you start.`
    : `${request ? `\nTo save your words with this answer, put them in place of the dots:\n${sayCommand(id, older.length ? ` --seq=${at}` : '')}\n` : ''}\nNow tell ${project.person} in one or two sentences what you understood and what happens next, before you start.${request ? ' Save the same words with the command above.' : ''}`);
}
