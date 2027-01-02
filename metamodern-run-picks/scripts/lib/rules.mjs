/** What counts as an answer, and how an answer reads in plain words.
 * The page, the server, the checker and the recorder all import this one file,
 * so a count or a sentence can never differ between them. Types are in rules.d.mts. */

export const has = v => (Array.isArray(v) ? v.length > 0 : !!v);
export const isLetter = v => /^[a-z]$/.test(v);

export function opts(q) {
  if (q.kind === 'go' && !q.options) return [{ v: 'go', name: q.goLabel || 'Go' }, { v: 'notyet', name: q.notYetLabel || 'Not yet' }];
  return q.options || [];
}
export const nameOf = (q, v) => opts(q).find(o => o.v === v)?.name ?? v;
/** How an option is named in short: its letter, or its name when it has no letter. */
export const letter = (q, v) => (isLetter(v) ? v.toUpperCase() : nameOf(q, v));

/** Picture comments with words, on one question. */
export const marksOf = (rd, id) => (rd?.marks?.[id] ?? []).filter(m => typeof m?.text === 'string' && m.text.trim() !== '');

/** A comment on one option is saved with the notes, under "question:option". Ids never hold a colon. */
export const noteKey = (q, v) => q.id + ':' + v;
export const optionNotes = (q, rd) => (q.options ?? []).map(o => ({ v: o.v, text: String(rd?.notes?.[noteKey(q, o.v)] ?? '').trim() })).filter(n => n.text);
/** Words typed on a question or on any of its options. */
export const noted = (q, rd) => (typeof rd?.notes?.[q.id] === 'string' && rd.notes[q.id].trim() !== '') || optionNotes(q, rd).length > 0;

const pct = n => Math.round(n * 100) + '%';
/** Which picture a mark is on: the option's letter or name, or "picture 2" for a picture above the options. */
export function whereOf(q, m) {
  if (m.option) return letter(q, m.option);
  const i = (q.pictures ?? []).findIndex(p => p.img === m.picture);
  return i < 0 && m.stale ? 'a picture that was here before' : 'picture ' + (i > -1 ? i + 1 : '?');
}
/** What goes with a spot that was put on a picture as it was before. */
export const STALE = 'The picture changed after this was written, so the spot may be somewhere else. Go by the words.';
/** "B, point 1 at 57% across, 83% down". */
export function markPlace(q, m) {
  return m.kind === 'area'
    ? `${whereOf(q, m)}, area ${m.n} at ${pct(m.x)} across, ${pct(m.y)} down, ${pct(m.w ?? 0)} wide and ${pct(m.h ?? 0)} tall`
    : `${whereOf(q, m)}, point ${m.n} at ${pct(m.x)} across, ${pct(m.y)} down`;
}

/** Whether they chose something: a pick, a comparison, Keep going, No or None of these. */
const chose = (id, rd) => has(rd.picks?.[id]) || (rd.explore?.[id]?.length ?? 0) >= 2 || has(rd.more?.[id]) || has(rd.no?.[id]) || (Array.isArray(rd.none) && rd.none.includes(id));
const wrote = (q, rd) => noted(q, rd) || marksOf(rd, q.id).length > 0;
/** Words sent as a comment, without choosing. An app says so with `keepOpen`, and then the question waits on. */
export const onlyComment = (q, rd) => !!rd && (rd.keepOpen ?? []).includes(q.id) && !chose(q.id, rd) && wrote(q, rd);
/** Whether a round answers a question: they chose something, or left a note or a picture comment that isn't only a comment. */
export const answered = (q, rd) => !!rd && (chose(q.id, rd) || (wrote(q, rd) && !(rd.keepOpen ?? []).includes(q.id)));
/** Comments already sent in this round that the answer doesn't have any more: on a question ones that left it open, and on finished work ones that another took the place of. */
export const saidBefore = (q, rd) => (q.kind === 'look' ? rd?.sentIn?.[q.id]?.earlier ?? [] : (rd?.said ?? []).filter(s => s.question === q.id));
/** One version of a picture. The same file with other contents is another one. */
const versionOf = m => JSON.stringify([m.picture, m.stamp ?? '', m.of ?? null]);
/** What makes a mark the same comment, whatever its number. With the picture it was made on: the same words in the same place on a new picture are a new comment. */
const sameMark = m => JSON.stringify([m.picture, m.option ?? null, m.stamp, m.of, m.kind, m.x, m.y, m.w, m.h, m.text]);
const sameSpot = m => JSON.stringify([m.kind, m.x, m.y, m.w, m.h, m.text]);
/** Which of these marks are ones that were sent already on the same question: each with the one it is. Every sent one stands for one mark at most, and when in doubt it's another comment:
 * one that goes out twice is fine, and one that gets lost isn't. One that comes back after its picture changed has no version, so it has to be on the same option, or on the same picture above the options.
 * `kept` are the marks that are part of the answer as it was last saved. Those come first, so a save for another question never takes one of them for the one that was sent. `known` says whether
 * the question has a picture. A name for one that is gone proves nothing, also when two have the same. */
function alreadySent(marks, before, kept = [], known = () => true) {
  const onSame = (b, m) => (b.option ?? null) === (m.option ?? null) && (!!m.option || b.picture === m.picture);
  const ways = [(b, m) => sameMark(b) === sameMark(m), (b, m) => m.stale && sameSpot(b) === sameSpot(m) && onSame(b, m)], is = new Map(), stays = new Map();
  for (const [from, to] of [[kept, stays], [before, is]]) {
    const left = [...from];
    for (const same of ways) for (const m of marks) {
      if (is.has(m) || stays.has(m) || (to === is && m.stale && !m.option && !known(m.picture))) continue;
      const at = left.findIndex(b => same(b, m));
      if (at > -1) to.set(m, left.splice(at, 1)[0]);
    }
  }
  return is;
}
/** The marks sent before on a question, in the order they were sent. */
export const marksBefore = (id, rd) => (rd?.said ?? []).filter(s => s.question === id).flatMap(s => s.marks ?? []);
/** Numbers a question's marks on from the ones sent before on the same version of a picture, so no two points on it have the same number. On another version they start at 1.
 * One that is itself among those keeps its number, and `kept` are the ones saved in the answer, which aren't. The marks stay the same objects. Without any sent before, they keep the numbers they have. */
export function numberOn(marks, before, kept = []) { countOn(marks, before, alreadySent(marks, before, kept)); }
function countOn(marks, before, is) {
  if (!before.length) return;
  const last = new Map();
  for (const m of before) last.set(versionOf(m), Math.max(last.get(versionOf(m)) ?? 0, m.n ?? 0));
  for (const m of marks) if (is.has(m)) m.n = is.get(m).n; else last.set(versionOf(m), m.n = (last.get(versionOf(m)) ?? 0) + 1);
}
/** The number the next mark on this version of a picture gets. */
export const nextNumber = (m, marks, before) => Math.max(0, ...[...marks, ...before].filter(x => (before.length ? versionOf(x) === versionOf(m) : x.picture === m.picture)).map(x => x.n ?? 0)) + 1;
/** Whether two marks are on the same version of a picture. */
export const sameVersion = (a, b) => versionOf(a) === versionOf(b);
/** Which of the pictures these marks are on a mark is on, counted from 1 in the order they were commented on. Names of files use it, so a comment on a new picture never takes the place of an older one. */
export const versionNumber = (m, all) => [...new Set(all.map(versionOf))].indexOf(versionOf(m)) + 1;
/** Comments on finished work that went out and that this answer would put others in the place of, as `earlier` in `sentIn` keeps them. An app can open a thing again and write a second comment without the first,
 * and both count. Only leaving words out, with nothing new beside them, is taking them back. `went` has the answers that went out in this round or may have, the newest first. One that surely reached nobody isn't
 * among them, so a comment in it is only corrected. `by` is the answer that took its place. */
export function replacedLooks(set, next, went) {
  const [last] = went, words = (id, rd) => JSON.stringify([rd.notes?.[id] ?? null, rd.marks?.[id] ?? [], rd.prints?.[id] ?? null]);
  return !last ? [] : (set.questions ?? []).filter(q => q.kind === 'look').flatMap(({ id }) => {
    const note = last.notes?.[id], marks = last.marks?.[id] ?? [], now = next.marks?.[id] ?? [], text = next.notes?.[id];
    const still = new Set(alreadySent(now, marks).values()), gone = marks.filter(m => !still.has(m)), lost = !!note && note !== text;
    if ((!text || text === note) && still.size === now.length) return [];
    // The message that brought it is the first one that had it like this.
    const other = went.findIndex(rd => words(id, rd) !== words(id, last)), first = went[(other < 0 ? went.length : other) - 1];
    return lost || gone.length ? [{ question: id, seq: first.seq, at: first.savedAt, by: next.seq, notes: lost ? { [id]: note } : {}, marks: gone, ...(last.prints?.[id] && { print: last.prints[id] }) }] : [];
  });
}
/** Takes the words that were sent already out of a new answer, and keeps them in `said`. What is new or changed stays in the answer. `sent` says whether the last save went out.
 * A page that is still open holds the old words, so this looks at everything in `said`, on every save.
 * `continueNumbers: false` gives a save as it was before 0.15.11, for an app that compares its copy with what an older page saved. */
export function movesOn(set, next, before, sent, continueNumbers = true) {
  const said = [...before.said ?? []], keys = q => [q.id, ...(q.options ?? []).map(o => noteKey(q, o.v))];
  if (sent) for (const q of (set.questions ?? []).filter(q => onlyComment(q, before))) {
    said.push({ question: q.id, seq: before.seq, at: before.savedAt, notes: Object.fromEntries(keys(q).filter(k => before.notes?.[k]).map(k => [k, before.notes[k]])), marks: before.marks?.[q.id] ?? [] });
  }
  if (!said.length) return;
  for (const { notes } of said) for (const [key, text] of Object.entries(notes)) if (next.notes[key] === text) delete next.notes[key];
  for (const id of new Set(said.map(s => s.question))) {
    // What is moved out of the last answer right now isn't kept in it.
    const q = (set.questions ?? []).find(q => q.id === id), pictures = q ? picturesOf(q) : new Map(), kept = said.some(s => s.question === id && s.seq === before.seq) ? [] : before.marks?.[id] ?? [];
    const is = alreadySent(next.marks[id] ?? [], marksBefore(id, { said }), kept, picture => pictures.has(picture)), left = (next.marks[id] ?? []).filter(m => !is.has(m));
    if (left.length) next.marks[id] = left; else delete next.marks[id];
  }
  next.said = said;
  // What was sent is out of them by now, so each of these is a new one.
  if (continueNumbers) for (const [id, marks] of Object.entries(next.marks)) countOn(marks, marksBefore(id, next), new Map());
}
/** What is wrong with the questions a save wants to keep open, or null. */
export function commentProblem(set, rd, ids) {
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) return 'Invalid keepOpen format.';
  for (const id of ids) {
    const q = (set.questions ?? []).find(item => item.id === id && !item.replacedBy);
    if (!q || q.kind === 'look') return `Question ${id} does not take a comment that keeps it open.`;
    if (chose(id, rd)) return `Question ${id} has an answer, so it can't stay open.`;
    if (!wrote(q, rd)) return `There are no new words for ${id}. What was sent already isn't sent twice.`;
  }
  return null;
}

export const hasFeedback = rd => ['picks', 'explore', 'notes', 'more', 'no', 'none', 'decided', 'marks', 'notWhatIMeant']
  .some(key => Object.keys(rd?.[key] ?? {}).length > 0);

export const comparison = (q, rd) => (rd.explore?.[q.id] ?? []).map(v => letter(q, v)).join(' + ');

/** While a question is exploring, a pick settles it. Without that, what was picked goes further and stays open to change. */
export const goesFurther = (q, rd) => !!q.exploring && !rd?.decided?.includes(q.id);
/** Keeping both options with no favorite: a decision to carry the two, not a request to choose again. */
export const keptBoth = (q, rd) => q.kind === 'one' && opts(q).length === 2 && !has(rd?.picks?.[q.id]) && (rd?.more?.[q.id]?.length ?? 0) === 2;
export const canKeepBoth = (set, q) => q.kind === 'one' && opts(q).length === 2 && !canExplore(set, q);

export function answerText(q, v, rd) {
  if (Array.isArray(v)) return (!q.exploring ? '' : goesFurther(q, rd) ? 'take further: ' : 'picked, done exploring: ') + v.map(x => nameOf(q, x)).join(', ');
  return (q.kind === 'one' ? v.toUpperCase() + ' · ' : '') + nameOf(q, v);
}
/** The one step a go allows, ready to end a sentence. A single word is a label a project uses, not a step. */
export const step = q => { const text = (q.for ?? '').trim().replace(/\.$/, ''); return text.includes(' ') ? text : ''; };

/** A prototype someone can play inside a question. Its options are its versions. */
export const PLAY = 'play/1';
export const playable = q => q?.play?.format === PLAY && (q.kind === 'one' || q.kind === 'several');
const KNOBS = {
  range: (k, v) => typeof v === 'number' && Number.isFinite(v) && v >= k.min && v <= k.max,
  choice: (k, v) => typeof v === 'string' && (k.options ?? []).some(([id]) => id === v),
  switch: (k, v) => typeof v === 'boolean',
};
/** Whether a setting can have this value. */
export const fitsKnob = (k, v) => Object.hasOwn(KNOBS, k?.kind) && !!KNOBS[k.kind](k, v);
/** One setting in the words the question gives it: "with bounce at 0.35", or "Day: Busy" when it gives none. */
function knobText(k, v) {
  if (k.kind === 'range') return typeof k.says === 'string' ? k.says.replaceAll('{value}', String(v)) : `${k.name}: ${v}`;
  const key = k.kind === 'switch' ? (v ? 'on' : 'off') : v;
  return (k.says && Object.hasOwn(k.says, key) && k.says[key]) || `${k.name}: ${k.kind === 'switch' ? key : k.options.find(([id]) => id === v)?.[1] ?? v}`;
}
/** Whether they picked an option, kept it going or wrote about it. Settings go only with such a one. */
const spokeOf = (q, rd, v) => [].concat(rd.picks?.[q.id] ?? [], rd.more?.[q.id] ?? []).includes(v) || !!String(rd.notes?.[noteKey(q, v)] ?? '').trim() || marksOf(rd, q.id).some(m => m.option === v);
/** The settings that go with an answer, by option, in words. `earlier` when the prototype has changed since: its settings may mean something else now, so they are given as they were sent. */
export function triedOn(q, rd) {
  const it = rd?.tried?.[q.id], earlier = it?.hash !== q.play?.hash, byId = new Map((q.play?.knobs ?? []).map(k => [k.id, k]));
  return Object.entries(it?.choices ?? {}).filter(([v]) => spokeOf(q, rd, v)).map(([v, { knobs }]) => ({ v, earlier,
    text: Object.entries(knobs ?? {}).map(([id, value]) => (!earlier && byId.has(id) && fitsKnob(byId.get(id), value) ? knobText(byId.get(id), value) : `${id}: ${value}`)).join(', ') })).filter(t => t.text);
}
const triedText = (q, rd) => { const all = triedOn(q, rd); return all.length ? `; tried${all[0].earlier ? ' on an earlier version' : ''}: ` + all.map(t => `${letter(q, t.v)} ${t.text}`).join('; ') : ''; };

/** "B · The pass; keep going with A; no to C", "none of these", "no pick, a note", or "". With the settings they tried, when there are any. */
export const describe = (q, rd) => { const text = answerOf(q, rd); return text && text + triedText(q, rd); };
function answerOf(q, rd) {
  if ((rd.none ?? []).includes(q.id)) return 'none of these';
  const parts = [];
  const v = rd.picks?.[q.id];
  // A go is only as good as the step it names, so the step travels with the answer.
  if (has(v)) parts.push(answerText(q, v, rd) + (q.kind === 'go' && step(q) ? ': ' + step(q) : ''));
  const paths = comparison(q, rd);
  if (paths) parts.push((has(v) ? '' : 'no preference, ') + 'explore ' + paths);
  const more = rd.more?.[q.id] ?? [], no = rd.no?.[q.id] ?? [];
  if (keptBoth(q, rd)) parts.push('keep both, ' + more.map(x => letter(q, x)).join(' + '));
  else if (more.length) parts.push('keep going with ' + more.map(x => letter(q, x)).join(', '));
  if (no.length) parts.push('no to ' + no.map(x => letter(q, x)).join(', '));
  if (parts.length) return parts.join('; ');
  if (onlyComment(q, rd)) return 'only a comment, still open';
  if (noted(q, rd)) return 'no pick, a note';
  return marksOf(rd, q.id).length ? 'no pick, notes on the pictures' : '';
}

/** Which questions still wait on an answer, across rounds. A look never waits. */
/** What the person let go of without answering, by question. "round:3" stands for everything they had not sent in that round. */
export const roundKey = round => 'round:' + round;
export const canceledAt = (answers, id) => answers?.canceled?.[id] ?? null;
/** Changes whenever finished work is looked at or put back, so a page open elsewhere knows to look again. */
export const lookedStamp = answers => Object.entries(answers?.looked ?? {}).map(([id, { at, how }]) => `${id}=${how}=${at}`).sort().join();
/** Changes whenever something is canceled or put back, so a page open elsewhere knows to look again. */
export const canceledStamp = answers => Object.entries(answers?.canceled ?? {}).map(([id, at]) => id + '=' + at).sort().join();

export function openQuestions(set, answers) {
  const round = set.round ?? 1, rounds = answers?.rounds ?? {};
  return (set.questions ?? []).filter(q => {
    if (q.replacedBy || q.kind === 'look' || answered(q, rounds[round]) || canceledAt(answers, q.id)) return false;
    for (let r = q.round ?? 1; r < round; r++) if (answered(q, rounds[r])) return false;
    return true;
  });
}

/** Every picture a question shows: its path -> the option it belongs to, or null for a picture above the options. */
export function picturesOf(q) {
  const out = new Map();
  for (const p of q.pictures ?? []) if (p?.img) out.set(p.img, null);
  for (const o of q.options ?? []) if (o?.img && !out.has(o.img)) out.set(o.img, o.v);
  return out;
}

export const canExplore = (set, q) => set.kind === 'plan' && (q.kind === 'one' || q.kind === 'several') && opts(q).length >= 2;

/** A comparison is one request, so dropping a single path would change what was asked for. */
export function comparisonProblem(set, rd, { historical = false } = {}) {
  const groups = rd?.explore;
  if (groups === undefined) return null;
  if (!groups || typeof groups !== 'object' || Array.isArray(groups)) return 'Invalid comparison format.';
  for (const [id, paths] of Object.entries(groups)) {
    const q = set.questions.find(item => item.id === id);
    if (!q || !['one', 'several'].includes(q.kind) || (!historical && (set.kind !== 'plan' || q.replacedBy))) {
      return `Question ${id} does not accept comparisons.`;
    }
    const values = new Set((q.options ?? []).map(o => o.v));
    if (!Array.isArray(paths) || paths.length < 2 || new Set(paths).size !== paths.length || paths.some(v => typeof v !== 'string' || !values.has(v))) {
      return `Choose at least two distinct options to compare for ${id}.`;
    }
    const rejected = rd.no?.[id];
    if (rd.none?.includes(id) || (Array.isArray(rejected) && paths.some(v => rejected.includes(v)))) {
      return `Remove the rejected options from the comparison for ${id}.`;
    }
  }
  return null;
}

/** Keep only answers to questions the set really asks, with values its options really have. */
export function clean(set, body) {
  const byId = new Map((set.questions ?? []).filter(q => !q.replacedBy).map(q => [q.id, q]));
  const values = q => opts(q).map(o => o.v);
  const object = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const choosy = q => q && (q.kind === 'one' || q.kind === 'several');
  const picks = {}, notes = {}, marks = {};
  for (const [id, v] of Object.entries(object(body.picks))) {
    const q = byId.get(id);
    if (!q || q.kind === 'look') continue;
    const ok = values(q);
    if (q.kind === 'several') {
      const list = [...new Set((Array.isArray(v) ? v : []).filter(x => ok.includes(x)))];
      if (list.length) picks[id] = list;
    } else if (typeof v === 'string' && ok.includes(v)) picks[id] = v;
  }
  const noteIds = new Set([...byId.keys(), ...(set.noteFields ?? []).map(n => n.id), ...[...byId.values()].flatMap(q => (q.options ?? []).map(o => noteKey(q, o.v)))]);
  for (const [id, v] of Object.entries(object(body.notes))) {
    if (noteIds.has(id) && typeof v === 'string' && v.trim()) notes[id] = v.trim().slice(0, 4000);
  }
  const stances = map => {
    const out = {};
    for (const [id, v] of Object.entries(object(map))) {
      const q = byId.get(id);
      if (!choosy(q)) continue;
      const ok = values(q), list = [...new Set((Array.isArray(v) ? v : []).filter(x => ok.includes(x)))];
      if (list.length) out[id] = list;
    }
    return out;
  };
  // Places are shares of the picture (0 to 1). Pixels are worked out again here, so the two always agree.
  const share = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
  const round = n => Math.round(n * 1000) / 1000;
  for (const [id, list] of Object.entries(object(body.marks))) {
    const q = byId.get(id);
    if (!q || !Array.isArray(list)) continue;
    const pictures = picturesOf(q), out = [], seen = Object.create(null);
    for (const m of list.slice(0, 200)) {
      // An app says that the picture changed after someone put this on it. Its words always count, also when that picture is gone. Nothing here can say which picture it was, so it has no size, pixels or version.
      const stale = m?.stale === true && typeof m.picture === 'string' && m.picture !== '' && m.picture.length <= 400;
      if (!m || typeof m !== 'object' || (!stale && !pictures.has(m.picture)) || !['area', 'point'].includes(m.kind) || !share(m.x) || !share(m.y)) continue;
      const text = typeof m.text === 'string' ? m.text.trim().slice(0, 4000) : '';
      const of = Array.isArray(m.of) && m.of.length === 2 && m.of.every(n => Number.isInteger(n) && n > 0 && n <= 20000) ? m.of : null;
      if (!text || (!of && !stale)) continue;
      const mark = { n: 0, picture: m.picture, option: pictures.get(m.picture) ?? null, kind: m.kind, x: round(m.x), y: round(m.y) };
      if (m.kind === 'area') {
        if (!share(m.w) || !share(m.h) || m.w <= 0 || m.h <= 0 || m.x + m.w > 1.001 || m.y + m.h > 1.001) continue;
        mark.w = round(m.w); mark.h = round(m.h);
        if (!stale) mark.px = [m.x * of[0], m.y * of[1], (m.x + m.w) * of[0], (m.y + m.h) * of[1]].map(Math.round);
      } else if (!stale) mark.px = [m.x * of[0], m.y * of[1]].map(Math.round);
      Object.assign(mark, stale ? { text, stale: true } : { of, text, stamp: typeof m.stamp === 'string' ? m.stamp.slice(0, 80) : '' });
      mark.n = seen[m.picture] = (seen[m.picture] ?? 0) + 1;
      out.push(mark);
    }
    if (out.length) marks[id] = out;
  }
  const more = stances(body.more), tried = {};
  // Settings go with an option they picked, kept going or wrote about. Trying one is never an answer, and a setting that doesn't fit never costs them the rest.
  for (const [id, it] of Object.entries(object(body.tried))) {
    const q = byId.get(id);
    if (!choosy(q) || !/^sha256-[0-9a-f]{64}$/.test(it?.hash)) continue;
    const same = playable(q) && it.hash === q.play.hash, byKnob = new Map((q.play?.knobs ?? []).map(k => [k.id, k])), choices = [];
    for (const v of values(q)) {
      const sent = Object.entries(object(object(object(it.choices)[v]).knobs)).slice(0, 20);
      // An earlier version may have had other settings, so those stay as they were sent.
      const knobs = Object.fromEntries(sent.filter(([key, value]) => (same ? byKnob.has(key) && fitsKnob(byKnob.get(key), value) && value !== byKnob.get(key).value
        : /^[\w-]{1,60}$/.test(key) && key !== '__proto__' && (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && value.length <= 120)))));
      if (spokeOf(q, { picks, more, notes, marks }, v) && Object.keys(knobs).length) choices.push([v, { knobs }]);
    }
    if (choices.length) tried[id] = { hash: it.hash, choices: Object.fromEntries(choices) };
  }
  const heard = new Set((Array.isArray(set.heard) ? set.heard : []).map(h => h?.id).filter(Boolean));
  return {
    picks, notes, more, no: stances(body.no), marks,
    decided: [...new Set((Array.isArray(body.decided) ? body.decided : []).filter(id => byId.get(id)?.exploring && picks[id]))],
    none: [...new Set((Array.isArray(body.none) ? body.none : []).filter(id => choosy(byId.get(id))))],
    notWhatIMeant: [...new Set((Array.isArray(body.notWhatIMeant) ? body.notWhatIMeant : []).filter(id => heard.has(id)))],
    ...(Object.keys(tried).length && { tried }),
  };
}

/** Where a picture came from: a label, and a link when there is one. Only https links are ever followed. */
export function sourceLink(source) {
  if (typeof source === 'string') source = { url: source };
  if (!source || typeof source !== 'object') return null;
  let url = null;
  try { const u = new URL(source.url); if (u.protocol === 'https:' && !u.username && !u.password) url = u.href; } catch { /* a label alone is fine */ }
  const label = typeof source.label === 'string' ? source.label.trim() : '';
  return label || url ? { label: label || new URL(url).host, url } : null;
}

/** The branch and commit a picture was made from, in words. */
export function madeFrom(design) {
  if (typeof design?.branch !== 'string' || !design.branch || typeof design.commit !== 'string' || !/^[0-9a-f]{7,40}$/.test(design.commit)) return null;
  return [`Drawn on ${design.branch} at ${design.commit.slice(0, 7)}`, design.screen].filter(Boolean).join(' · ');
}
