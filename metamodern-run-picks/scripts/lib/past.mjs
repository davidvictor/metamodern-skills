/** Answers from before, as they were. All of it only reads: nothing here looks again for a message, sends or saves. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readAnswers, readQuestions } from './history.mjs';
import { hashOf, nameless, printOf, samePrint, within } from './looks.mjs';
import { answered, canceledAt, marksOf, optionNotes, picturesOf, roundKey } from './rules.mjs';

const read = async file => { try { return JSON.parse(await readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
const touches = (saved, q) => ['picks', 'explore', 'more', 'no', 'marks', 'notes'].some(k => saved?.[k]?.[q.id]) || !!saved?.none?.includes(q.id) || (!!saved && optionNotes(q, saved).length > 0);

/** Picks' own copy of exactly this answer, made when it was sent, or null. */
export async function copyOf(project, id, round, seq) {
  const kept = await read(path.join(project.state, 'requests', id, String(round), seq + '.json')).catch(() => null);
  return kept?.answers?.seq === seq && kept.round === round && Array.isArray(kept.questions) ? kept : null;
}
/** Whether a picture still shows what it did when the answer was sent. Only a fingerprint from then can say so. */
export async function since(kept, file) {
  if (!kept || !file) return 'unknown';
  const now = await hashOf(file);
  return now ? (now === kept ? 'same' : 'changed') : 'unknown';
}
/** The receipts of single questions, or nothing at all when there are none or they can't be read. The answer itself never depends on them. */
const receipts = async (delivery, id, round, seq) => { const list = delivery ? await delivery.receiptsOf(id, round, seq).catch(() => []) : []; return list.length ? { questionReceipts: list } : {}; };
/** Comments on finished work that were sent before this answer and that it took the place of. They are beside the answer, which stays as it was sent. */
const replacedIn = (last, seq) => { const list = Object.values(last?.sentIn ?? {}).flatMap(it => it.earlier ?? []).filter(one => seq === null || (one.by === undefined ? one.seq < seq : one.by <= seq)); return list.length ? { replaced: list } : {}; };
/** One saved answer, or null when there is no such one. `ask` is { round, seq, canceled }. Without a seq it is the last one saved in that round.
 * A canceled row is asked for by the time it was canceled, because an answer that was let go has no seq anybody was told. */
export async function savedRound(project, { id, dir }, ask, delivery) {
  const { round } = ask, head = await read(path.join(dir, 'questions.json')), answers = readAnswers(dir), all = readQuestions(dir, head);
  const about = saved => all.questions.filter(q => (q.round ?? 1) === round || touches(saved, q)), base = { id, title: head.title ?? id, round };
  const today = { asked: 'now', noteFields: all.noteFields, heard: (head.round ?? 1) === round ? all.heard : undefined };
  if (ask.canceled !== undefined) {
    const keys = Object.entries(answers.canceled ?? {}).filter(([, at]) => at === ask.canceled).map(([key]) => key), whole = keys.includes(roundKey(round));
    const asked = all.questions.filter(q => keys.includes(q.id));
    if (!whole && !asked.some(q => (q.round ?? 1) <= round)) return null;
    // Only what they let go of then. A later draft in the same round is not that.
    const draft = whole ? await read(path.join(project.state, 'requests', id, String(round), 'draft.json')) : null, gone = draft && Date.parse(draft.savedAt) <= Date.parse(ask.canceled) ? draft : null;
    return { ...base, ...today, seq: null, at: ask.canceled, canceled: ask.canceled, questions: whole ? [...new Set([...about(gone), ...asked])] : asked, answers: gone, delivery: null, kept: null };
  }
  // Answers from before Picks numbered them have no seq. They open only as the last one of their round.
  const last = answers.rounds?.[round], seq = ask.seq ?? last?.seq ?? null;
  if (!last && ask.seq === undefined) return null;
  const kept = seq === null ? null : await copyOf(project, id, round, seq);
  if (!kept && (last?.seq ?? null) !== seq) return null;
  const saved = kept?.answers ?? last;
  return { ...base, ...(kept ? { asked: 'sent', noteFields: kept.noteFields, heard: kept.heard, ask: kept.ask } : { ...today, ask: all.ask }), seq, at: saved.savedAt ?? null, canceled: canceledAt(answers, roundKey(round)),
    questions: kept?.questions ?? about(saved), answers: saved, ...replacedIn(last, seq), ...(seq === null ? { delivery: null } : { ...await delivery.peek(id, round, seq), received: await delivery.receivedOf(id, round, seq), ...await receipts(kept && delivery, id, round, seq) }), kept: kept?.pictures ?? null };
}
/** Every picture a saved answer is about: what the questions showed, what a comment is on, and the cut-outs of what was heard. */
export const picturesIn = ({ questions, answers, heard }) => [...new Set([...questions.flatMap(q => [...picturesOf(q).keys(), ...marksOf(answers, q.id).filter(m => !m.stale).map(m => m.picture)]), ...(heard ?? []).map(h => h.cut)].filter(Boolean))];

/** Whether a thing someone looked at is still there to look at: in the topic's round now, showing the version they marked. Undefined when nothing can say. */
export async function stillOpens(home, set, row) {
  const q = (set.questions ?? []).find(q => q.id === row.question);
  if (set.done || set.parked || !q || q.replacedBy || (q.round ?? 1) !== (set.round ?? 1)) return false;
  if (!row.print) return undefined;
  const now = await printOf(home, q);
  return nameless(now) ? undefined : samePrint(row.print, now);
}
/** The fingerprint of every picture in a round, noted when it is sent. One that can't be read in time is left out: no note is better than a late answer. */
export async function fingerprints(files, ms = 1500) {
  const each = await Promise.all(files.map(async ([img, file]) => [img, file && await within(ms, hashOf(file), null)]));
  return Object.fromEntries(each.filter(([, hash]) => hash));
}
