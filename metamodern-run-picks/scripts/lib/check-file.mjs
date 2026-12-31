/** Checks a topic's questions before anyone sees them: lasting ids, real choices, pictures that exist, and saved answers that still fit. */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { readAnswers, readQuestions } from './history.mjs';
import { ASKS } from './home.mjs';
import { pictureFile } from './routes.mjs';
import { comparisonProblem, madeFrom, opts, picturesOf, sourceLink } from './rules.mjs';

const KINDS = ['one', 'several', 'go', 'look'];
const ID = /^[a-z0-9][a-z0-9-]*$/i;
const filled = text => typeof text === 'string' && text.trim() !== '';

export function checkFile({ home, dir }, { exploreFirst = false } = {}) {
  const problems = [], notes = [], bad = m => problems.push(m), warn = m => notes.push(m);
  const Q = readQuestions(dir), A = readAnswers(dir), R = Q.round ?? 1, all = Array.isArray(Q.questions) ? Q.questions : [], ids = new Map();
  const design = (Q.kind ?? 'design') === 'design';

  const source = (value, where) => {
    if (value === undefined) return;
    const from = sourceLink(value);
    if (!from) bad(`${where}: source is an https link, or {"label": "Homepage, version 3", "url": "https://…"} with either or both.`);
    else if (value.url !== undefined && !from.url) bad(`${where}: source.url must be an https link with no user name or password in it.`);
  };
  const drawn = (value, where) => {
    if (value !== undefined && !madeFrom(value)) bad(`${where}: design is {"branch", "commit", "screen"}, with the branch and commit its pictures came from.`);
  };
  const picture = (img, where) => {
    const file = typeof img === 'string' ? pictureFile(home, img) : null;
    if (!file) return bad(`${where}: ${img} must be a PNG, JPEG, WebP, AVIF, GIF or SVG inside the topic's folder.`);
    if (!existsSync(file)) return bad(`${where}: ${img} doesn't exist.`);
    const kb = Math.round(statSync(file).size / 1024);
    if (kb > 1500) warn(`${where}: ${img} is ${kb} KB. Recompress it, at most 1,600 px on the long side.`);
  };

  if (!filled(Q.title)) bad('The topic has no title.');
  if (!Number.isInteger(R) || R < 1) bad('round must be a whole number from 1.');
  if (Q.kind && !['design', 'plan'].includes(Q.kind)) bad('kind is "design" (the default) or "plan".');
  source(Q.source, 'The topic');
  drawn(Q.design, 'The topic');
  if (!all.length) bad('There are no questions.');
  for (const q of all) {
    const where = `Question "${q.id ?? '?'}"`;
    if (!ID.test(q.id ?? '')) { bad(`${where}: its id must be letters, digits and hyphens.`); continue; }
    if (ids.has(q.id)) bad(`${where}: the id is used twice.`);
    ids.set(q.id, q);
    if (!KINDS.includes(q.kind)) { bad(`${where}: kind must be one of ${KINDS.join(', ')}.`); continue; }
    if (!filled(q.title)) bad(`${where}: no title.`);
    source(q.source, where);
    drawn(q.design, where);
    if ((q.round ?? 1) > R) bad(`${where}: asked in round ${q.round}, but the topic is on round ${R}.`);
    if (q.kind === 'look') {
      if (q.options) bad(`${where}: a look has no options.`);
      if (!q.pictures?.length && !q.items?.length) bad(`${where}: a look needs pictures or items to look at.`);
    }
    if (q.changed !== undefined && (q.kind !== 'look' || !filled(q.changed) || q.changed.length > 160)) bad(`${where}: "changed" says what is new in a look, in up to 160 characters.`);
    if (q.kind === 'go') {
      if (q.options && !q.options.every(o => ['go', 'notyet'].includes(o.v))) bad(`${where}: a go has only the options go and notyet.`);
      if ((q.round ?? 1) === R && !q.replacedBy && !filled(q.for)) bad(`${where}: a go names the one step it allows in "for", such as "publish the homepage".`);
    }
    if (['one', 'several'].includes(q.kind)) {
      const options = q.options ?? [], values = new Set();
      if (options.length < 2) bad(`${where}: needs at least two options.`);
      for (const o of options) {
        const at = `${where}, option ${o.v ?? '?'}`;
        if (!filled(o.v) || values.has(o.v)) bad(`${where}: each option needs its own v.`);
        values.add(o.v);
        if (q.kind === 'one' && !/^[a-z]$/.test(o.v ?? '')) bad(`${at}: a pick-one option's v is a single letter: a, b, c.`);
        if (!filled(o.name)) bad(`${at}: no name.`);
        if (Q.ask) { /* a short question can be answered from its words */ }
        else if (design && !o.img) bad(`${at}: no picture. In a design topic every option shows one.`);
        else if (!o.img && !filled(o.mock)) bad(`${at}: no picture and no drawing.`);
        source(o.source, at);
        drawn(o.design, at);
      }
      if (q.kind === 'one' && options.filter(o => o.rec).length > 1) bad(`${where}: more than one option is Recommended.`);
    }
    for (const img of picturesOf(q).keys()) picture(img, where);
    if (q.exploring !== undefined && typeof q.exploring !== 'boolean') bad(`${where}: exploring is true or false.`);
    if (q.exploring && q.narrowed) bad(`${where}: it is exploring or narrowed, not both.`);
    if (q.exploring && q.kind !== 'several') bad(`${where}: an exploring question is "several", so any number of ideas can go further.`);
    if (q.exploring && q.options?.some(o => o.rec)) bad(`${where}: an exploring question recommends nothing. Take off "rec".`);
    if (q.exploring && Array.isArray(Q.waiting) && Q.waiting.includes(q.id)) bad(`${where}: exploring never holds up the work, so it can't be in "waiting".`);
    // A project that explores first lets nothing settle a design until the person has narrowed it.
    if (exploreFirst && design && (q.round ?? 1) === R && !q.replacedBy && ['one', 'several'].includes(q.kind) && !q.exploring && !filled(q.narrowed)) bad(`${where}: this project explores first. Ask with "several" and "exploring": true, or put the person's words that narrowed it in "narrowed".`);
  }
  for (const q of all) if (q.replacedBy && !ids.has(q.replacedBy)) bad(`Question "${q.id}": replacedBy names "${q.replacedBy}", which isn't in the file.`);
  for (const field of Q.noteFields ?? []) if (!ID.test(field?.id ?? '') || ids.has(field.id)) bad(`Note field "${field?.id ?? '?'}": needs its own id.`);

  if (Q.heard !== undefined && !Array.isArray(Q.heard)) bad('"heard" is a list of {id, cut, said, did}.');
  const heard = new Set();
  for (const h of Array.isArray(Q.heard) ? Q.heard : []) {
    const where = `Heard "${h?.id ?? '?'}"`;
    if (!ID.test(h?.id ?? '') || heard.has(h.id)) { bad(`${where}: needs its own id.`); continue; }
    heard.add(h.id);
    if (!filled(h.said)) bad(`${where}: "said" holds the person's own words.`);
    if (!filled(h.did)) bad(`${where}: "did" says what changed.`);
    if (h.cut === undefined) warn(`${where}: no cut-out, so the place that was marked isn't shown.`);
    else picture(h.cut, where);
  }

  // Saved answers must still fit the questions they were given to.
  for (const [r, saved] of Object.entries(A.rounds ?? {})) {
    const problem = comparisonProblem(Q, saved, { historical: true });
    if (problem) bad(`Round ${r}: ${problem}`);
    for (const [key, name] of [['picks', 'a pick'], ['more', 'a Keep going'], ['no', 'a No']]) for (const [id, value] of Object.entries(saved[key] ?? {})) {
      const q = ids.get(id);
      if (!q) { bad(`Round ${r} has ${name} on "${id}", which is no longer in the file. Keep an answered question and give it replacedBy.`); continue; }
      const values = opts(q).map(o => o.v);
      for (const v of [].concat(value)) if (!values.includes(v)) bad(`Round ${r} has ${name} on "${v}" for "${id}", and that option is gone. A changed question gets a new id, and the old one gets replacedBy.`);
    }
    for (const [id, list] of Object.entries(saved.marks ?? {})) {
      const q = ids.get(id);
      if (!q) { bad(`Round ${r} has picture comments on "${id}", which is no longer in the file.`); continue; }
      const shown = picturesOf(q);
      for (const m of [].concat(list)) if (!shown.has(m?.picture)) warn(`Round ${r} has a comment on ${m?.picture} for "${id}", a picture it no longer shows.`);
    }
  }
  if (Object.keys(A.rounds ?? {}).some(r => Number(r) > R)) bad(`There are answers for a round after ${R}. Never move a topic back a round.`);

  if (Q.ask !== undefined) {
    const now = all.filter(q => !q.replacedBy && (q.round ?? 1) === R), [q] = now, kind = Q.ask?.kind;
    if (!ASKS.includes(kind)) bad(`ask.kind is one of ${ASKS.join(', ')}.`);
    else {
      if (now.length !== 1) bad('An ask has one question. Use an ordinary topic for more.');
      if (!filled(Q.area)) bad('"area" says whose work this is, such as "Checkout".');
      const want = { finished: 'go', question: 'one', words: 'go', told: 'look' }[kind];
      if (q && q.kind !== want && R === 1) bad(`A ${kind} ask is a "${want}" question.`);
      if (kind === 'finished' && R === 1 && !q?.pictures?.length) bad('A finished design shows its pictures.');
      if (kind === 'words' && !filled(Q.ask.quote)) bad('"ask.quote" holds the exact words that will go out.');
      if (Q.ask.habit && (!ID.test(Q.ask.habit.id ?? '') || !filled(Q.ask.habit.rule))) bad('"ask.habit" is {id, rule}: what to offer once the person has said yes enough times.');
    }
  }
  const asked = all.filter(q => !q.replacedBy && q.kind !== 'look' && (q.round ?? 1) === R);
  if (!asked.length) warn(`Nothing new to pick in round ${R}.`);
  if (!Q.done) {
    if (!Array.isArray(Q.waiting)) bad('"waiting" lists the ids of the questions you can\'t go on without, or [] when nothing waits.');
    if (!filled(Q.meanwhile)) bad('"meanwhile" says what you are doing while the page is open.');
    for (const id of Array.isArray(Q.waiting) ? Q.waiting : []) {
      const q = ids.get(id);
      if (!q || q.replacedBy) bad(`waiting names "${id}", which isn't a question on the page.`);
      else if (q.kind === 'look') bad(`waiting names "${id}", a look. A look never waits.`);
    }
  }
  const size = statSync(path.join(dir, 'questions.json')).size + (existsSync(path.join(dir, 'answers.json')) ? readFileSync(path.join(dir, 'answers.json')).length : 0);
  if (size > 128 * 1024) warn(`The active files are ${Math.round(size / 1024)} KB. Move settled rounds out with: picks.mjs rotate`);
  return { problems, notes, set: Q, answers: A, asked: asked.length };
}
