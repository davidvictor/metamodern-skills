/** What the home page needs beyond the list: what needs the person, what was put off, what was done, what they decided and the rules they set.
 * An ask is a topic with one question, so it is saved, sent, recorded and kept in history like any other.
 *   ask.kind   finished   a design that is ready. Looks right lets the next step happen
 *              question   one short choice, answered in place
 *              words      text that leaves the project, such as a post, read before it goes
 *              told       something done or under way that needs no answer
 *   progress   what happened since, newest last: {at, text, state}. Only `picks progress` and the person's Hold, Go on and Put back add to it */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { answered, describe, goesFurther, marksOf, openQuestions, optionNotes, picturesOf, step, onlyComment, saidBefore } from './rules.mjs';

export const ASKS = ['finished', 'question', 'words', 'told'];
/** What each change asks of the conversation, and how the page says it. */
export const CHANGES = {
  hold: { for: 'hold this where it is, and take no further step until told', title: 'Hold it', text: 'On hold', state: 'held' },
  on: { for: 'go on with this from where it was held', title: 'Go on', text: 'Going on', state: 'doing' },
  back: { for: 'put this back the way it was, and say what else that changed', title: 'Put it back', text: 'Being put back', state: 'doing' },
};
/** How many yeses in a row to the same kind of ask before the page offers to stop asking. */
const HABIT = 5;

export const readJSON = async (file, empty) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return empty; throw error; } };
export const writeJSON = async (file, data) => { await mkdir(path.dirname(file), { recursive: true }); await writeFile(file + '.tmp', JSON.stringify(data, null, 2) + '\n'); await rename(file + '.tmp', file); };

/** The part of a list row that comes from the questions alone. */
export function homeRow(set, answers) {
  const round = set.round ?? 1, open = openQuestions(set, answers), live = (set.questions ?? []).filter(q => !q.replacedBy && (q.round ?? 1) === round);
  const first = open[0] ?? live[0], shown = live.flatMap(q => [...picturesOf(q).keys()]);
  return {
    area: typeof set.area === 'string' ? set.area : null, ask: set.ask?.kind ?? null, branch: set.branch ?? null,
    needs: open.filter(q => set.ask || !Array.isArray(set.waiting) || set.waiting.includes(q.id)).length,
    question: first?.title ?? null, exploring: open.some(q => q.exploring), ideas: first?.options?.length ?? 0,
    picture: shown[0] ?? null, progress: set.progress?.at(-1) ?? null, builds: set.builds ?? null,
    yes: set.ask ? (live.find(q => q.kind === 'go') && answers.rounds?.[round]?.picks?.[live.find(q => q.kind === 'go').id]) ?? null : null,
  };
}

/** Everything the person answered in one topic, a row per round. */
/** What this round said about the step itself, for the offer to stop asking. Hold and Put back count as a no. Go on says nothing new. */
function went(said, rd) {
  // A changed mind about an earlier round counts in the round it was said in.
  const picks = said.filter(q => q.kind === 'go' && rd.picks?.[q.id] && !/^on-r\d+$/.test(q.id)).map(q => (/^(hold|back)-r\d+$/.test(q.id) ? 'notyet' : rd.picks[q.id]));
  return picks.includes('notyet') ? 'notyet' : picks[0] ?? null;
}
/** What was let go together is one row, so it can be put back together. It never says what an unsent answer was. */
function letGo(id, set, answers) {
  const together = new Map();
  for (const [key, at] of Object.entries(answers.canceled ?? {})) together.set(at, [...(together.get(at) ?? []), key]);
  return [...together].map(([at, keys]) => {
    const asked = (set.questions ?? []).filter(q => keys.includes(q.id)), whole = keys.find(k => k.startsWith('round:'));
    const what = asked.length === 1 ? (asked[0].title === set.title ? '' : asked[0].title) : asked.length ? `${asked.length} questions: ${asked.map(q => q.title).join(' · ')}` : '';
    return { id, round: whole ? Number(whole.slice(6)) : Math.max(1, ...asked.map(q => q.round ?? 1)), seq: null, at, title: set.title ?? id, area: set.area ?? null, yes: false, went: null, canceled: true,
      lines: [{ title: '', answer: (whole ? 'Removed before it was sent' : 'Removed') + (what ? '. ' + what : ''), words: [] }], picture: null };
  });
}
export function decisionsIn(id, set, answers) {
  return [...letGo(id, set, answers), ...answersIn(id, set, answers)];
}
/** While exploring, the names of the ideas that go further and of those that don't, so an app needn't guess them from the letters in `answer`. Left out when an idea has no name here. */
function further(q, rd) {
  if (!goesFurther(q, rd) || rd.none?.includes(q.id)) return {};
  const names = said => { const ids = [].concat(said ?? []), its = (q.options ?? []).filter(o => ids.includes(o.v)); return new Set(ids).size === its.length && its.every(o => o.name) ? its.map(o => o.name) : null; };
  const furtherNames = names(rd.picks?.[q.id]), noNames = names(rd.no?.[q.id]);
  return furtherNames && noNames && furtherNames.length + noNames.length ? { furtherNames, noNames } : {};
}
function answersIn(id, set, answers) {
  return Object.entries(answers.rounds ?? {}).flatMap(([r, rd]) => {
    // A comment on finished work that another one took the place of is still one they made, so it's shown with it, the older one first.
    const earlier = q => (q.kind === 'look' ? saidBefore(q, rd) : []), looks = new Set((set.questions ?? []).filter(q => q.kind === 'look').map(q => q.id));
    const said = (set.questions ?? []).filter(q => answered(q, rd) || onlyComment(q, rd) || earlier(q).length);
    // Words in a named field alone have no line. Whether they make a row is for namedNotes to say, from the copy saved with that answer.
    if (!rd.savedAt || (!said.length && !Object.keys(rd.notes ?? {}).length)) return [];
    const words = q => [...new Set([...earlier(q).flatMap(s => [...Object.values(s.notes ?? {}), ...(s.marks ?? []).map(m => m.text)]), rd.notes?.[q.id], ...optionNotes(q, rd).map(n => n.text), ...marksOf(rd, q.id).map(m => m.text)])].filter(Boolean);
    const picks = said.map(q => rd.picks?.[q.id]).filter(Boolean);
    return [{ id, round: Number(r), seq: rd.seq ?? null, at: rd.savedAt, title: set.title ?? id, area: set.area ?? null,
      yes: picks.length > 0 && !picks.every(p => p === 'notyet'), went: went(said, rd), ...(said.length && said.every(q => onlyComment(q, rd)) && { comment: true }),
      // Comments sent earlier in the round that the newest answer doesn't have any more.
      ...(rd.said?.some(s => !looks.has(s.question)) && { said: (set.questions ?? []).map(q => q.id).filter(key => !looks.has(key) && rd.said.some(s => s.question === key)) }),
      lines: said.map(q => ({ questionId: q.id, title: q.title, answer: q.kind === 'look' ? '' : describe(q, rd), words: words(q), ...further(q, rd), ...(q.kind === 'go' && rd.picks?.[q.id] === 'go' && { go: q.id }) })),
      picture: said.flatMap(q => { const [pick] = [].concat(rd.picks?.[q.id] ?? []); return [q.options?.find(o => o.v === pick)?.img, ...picturesOf(q).keys()]; }).find(Boolean) ?? null }];
  });
}

/** What an answer's row can show, in question order, from the copy saved with that answer: the options they picked, or the ones that go further while exploring, and the first picture of a yes or no and of finished work.
 * A question they let go of, or picked nothing in, shows nothing. */
export function chosenPictures({ questions, answers: rd }) {
  const words = (p, name) => ({ img: p.img, alt: p.alt || name || '', ...(p.caption && { caption: p.caption }) });
  return (questions ?? []).filter(q => answered(q, rd) && !rd.none?.includes(q.id)).flatMap(q => {
    // A note on a yes or no is no answer to it yet.
    if (q.kind === 'go' && !rd.picks?.[q.id]) return [];
    if (q.kind === 'go' || q.kind === 'look') { const own = (q.pictures ?? []).find(p => p?.img); return own ? [words(own, q.title)] : []; }
    const picks = [].concat(rd.picks?.[q.id] ?? []);
    return (q.options ?? []).filter(o => o.img && picks.includes(o.v)).map(o => words(o, o.name));
  });
}

/** An answer's lines as an app gets them. A yes to a step has `goLabel`, the words on its button when the answer was sent, from the copy saved then.
 * `goLabelDefault` says that the project gave the button no words, so it read Go by itself. Without that copy nobody can tell, and Hold, Go on and Put back are pressed somewhere else, so those have none. */
export const linesOut = (lines, kept) => lines.map(({ go, ...line }) => {
  const q = go && !/^(hold|on|back)-r\d+$/.test(go) && kept?.answers.picks?.[go] === 'go' && kept.questions.find(q => q.id === go && q.kind === 'go'), own = q && (q.goLabel || q.options?.find(o => o.v === 'go')?.name), label = q && step(q) && (own || 'Go');
  return { ...line, ...(typeof label === 'string' && label && { goLabel: label, ...(!own && { goLabelDefault: true }) }) };
});

/** What the person wrote in the topic's named fields, such as "Anything else", with each field's label then. They are no answer to a question, so they
 * stand apart from the lines. Only the copy saved with that answer knows the labels. Undefined when there are none. */
export function namedNotes(kept) {
  const fields = Array.isArray(kept?.noteFields) ? kept.noteFields : [], all = fields.flatMap(f => { const text = kept.answers.notes?.[f?.id]; return typeof f?.label === 'string' && f.label.trim() && typeof text === 'string' && text.trim() ? [{ title: f.label, words: [text] }] : []; });
  return all.length ? all : undefined;
}

/** Later is the person's own, so it stays on this computer. Putting something off never answers it. */
export function laterFor(project) {
  const file = path.join(project.state, 'later.json');
  const at = (days, hour) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d.toISOString(); };
  return {
    read: () => readJSON(file, {}),
    async put(id, round, until) {
      const when = { tonight: () => at(0, 19), tomorrow: () => at(1, 8), needed: () => 'needed' }[until], all = await readJSON(file, {});
      if (when) all[id] = { round, until: when() }; else if (until === 'now') delete all[id]; else return false;
      await writeJSON(file, all);
      return true;
    },
  };
}
/** Whether something put off is still put off. A new round always comes back. */
export const putOff = (entry, row, now = Date.now()) => !!entry && entry.round === row.round && (entry.until === 'needed' ? !row.blocking : Date.parse(entry.until) > now);

/** Rules the person set, in the project beside its topics, so every conversation can read them. */
export function rulesFor(project) {
  const file = path.join(project.topics[0], 'rules.json');
  return {
    file, read: () => readJSON(file, []),
    async set({ id, text, on }) {
      const rules = await readJSON(file, []), known = rules.find(r => r.id === id);
      if (typeof on !== 'boolean' || !/^[a-z0-9][a-z0-9-]*$/.test(id ?? '')) return false;
      if (known) { known.on = on; known.changed = new Date().toISOString(); }
      else if (typeof text === 'string' && text.trim()) rules.push({ id, text: text.trim().slice(0, 200), on, at: new Date().toISOString() });
      else return false;
      await writeJSON(file, rules);
      return true;
    },
  };
}
/** A rule to offer: the last few asks of one kind all got a yes, and it has not been offered before. */
export function offers(asks, rules) {
  const kinds = new Map();
  for (const { habit, at, yes } of asks.filter(a => a.habit?.id && a.habit.rule && a.yes).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const kind = kinds.get(habit.id) ?? { id: habit.id, text: habit.rule, count: 0, over: false };
    if (yes === 'go' && !kind.over) kind.count++; else kind.over = true;
    kinds.set(habit.id, kind);
  }
  return [...kinds.values()].filter(k => k.count >= HABIT && !rules.some(r => r.id === k.id)).map(({ id, text, count }) => ({ id, text, count }));
}
