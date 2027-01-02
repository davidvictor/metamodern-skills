// Random sessions on finished work: comments, spots, taking back, drafts, sends that fail or can't be confirmed. Nothing that went out, or may have, may be gone unless it was taken back.
import assert from "node:assert/strict"
import test from "node:test"
import { broughtBy, broughtNone } from "../metamodern-run-picks/scripts/lib/looks.mjs"
import { clean, movesOn, replacedLooks } from "../metamodern-run-picks/scripts/lib/rules.mjs"

let s = 11; const R = n => (s = (s * 1103515245 + 12345) % 2147483648, Math.floor(s / 65536) % n), pick = l => l[R(l.length)]
const set = { questions: [...['c', 'd'].map(id => ({ id, kind: 'look', title: id, pictures: [{ img: id + '.svg' }] })), { id: 'z', kind: 'one', title: 'Z', options: [{ v: 'a', name: 'A' }, { v: 'b', name: 'B' }] }] }
const hit = (k, x) => assert.fail(`${k}: ${x.slice(-600)}`);
const said = (rd, q) => new Set(rd ? [rd.notes[q], ...(rd.marks[q] ?? []).map(m => m.text)].filter(Boolean) : []), known = ({ seq, savedAt, prints, sentIn, ...rest }) => JSON.stringify(rest)
test("PL-33 whatever someone does, no comment on finished work is lost, and none is in a message it wasn't in", () => {
  let sends = 0, kept = 0
  for (let run = 0; run < 4000; run++) {
    let answers, draft, state = 'none', seq = 0, word = 0; const went = [], must = { c: new Set(), d: new Set() }, log = [], cur = { c: { note: '', marks: [] }, d: { note: '', marks: [] } }
    for (let step = 0; step < 8; step++) {
      const k = pick(['c', 'd']), what = state === 'failed' && R(2) ? 5 : R(8), was = cur[k], one = () => ({ text: 'm' + word++, x: pick([0.1, 0.5]) })
      if (what === 0) cur[k] = { note: 'n' + word++, marks: [] }; else if (what === 1) cur[k] = { ...was, marks: [...was.marks, one()] }; else if (what === 2) cur[k] = { note: '', marks: [one()] }
      else if (what === 3) cur[k] = { note: '', marks: [] }; else if (what === 4) cur[k] = { ...was, marks: was.marks.slice(1) }
      else if (what === 6) cur[k] = { ...was, note: 'n' + word++ }
      // Back to what went last, with its note or without, and one more spot or another one in place of its own.
      if (what === 5 && went[0]) cur[k] = { note: pick([went[0].notes[k] ?? '', '']), marks: [...pick([[], (went[0].marks[k] ?? []).map(({ text, x }) => ({ text, x }))]), one()] }
      const body = { picks: { z: pick(['a', 'b']) }, notes: {}, marks: {} }
      for (const q of ['c', 'd']) { if (cur[q].note) body.notes[q] = cur[q].note; if (cur[q].marks.length) body.marks[q] = cur[q].marks.map(m => ({ picture: q + '.svg', kind: 'point', y: 0.5, of: [10, 10], stamp: '1', ...m })) }
      const before = draft ?? answers, next = clean(set, body); if (before) movesOn(set, next, before, false); Object.assign(next, { seq: seq += 10, savedAt: 't' + seq }); draft = next
      if (known(next) !== known(clean(set, body))) hit('the answer has something nobody wrote', known(next))
      if (R(4) === 0) { log.push('draft ' + seq); continue }
      const sentIn = broughtBy(set, next, answers, { sent: true, went: state === 'sent', replaced: replacedLooks(set, next, went) }), how = pick(['sent', 'sent', 'sent', 'sent', 'failed', 'unconfirmed']); sends++
      log.push(`${how} ${seq} ${[...said(next, 'c')]}|${[...said(next, 'd')]}`)
      // With nothing new beside what went last, what is missing was taken back.
      for (const q of ['c', 'd']) { const now = said(next, q), last = said(went[0], q); if (how !== 'failed' && ![...now].some(t => !last.has(t))) for (const t of last) if (!now.has(t)) must[q].delete(t); if (how !== 'failed') for (const t of now) must[q].add(t) }
      answers = { ...next, sentIn: how === 'failed' ? broughtNone(sentIn, seq) : sentIn }; state = how; draft = null; if (how !== 'failed') went.unshift(next)
      for (const q of ['c', 'd']) {
        const earlier = answers.sentIn[q]?.earlier ?? [], all = [...earlier.flatMap(e => [...Object.values(e.notes), ...e.marks.map(m => m.text)])], there = new Set([...all, ...said(answers, q)]), line = `${q} ${log.join(' ; ')}`; kept += earlier.length
        // A failed answer that leaves something out took nothing back yet.
        if (how !== 'failed') for (const t of must[q]) if (!there.has(t)) hit(state === 'unconfirmed' ? 'lost after an unconfirmed send' : 'lost', t + ' ' + line)
        if (new Set(earlier.map(e => e.seq)).size !== earlier.length) hit('one message twice', line)
        for (const e of earlier) { const own = went.find(w => w.seq === e.seq); if (!own) hit('a message that never went', line); else for (const t of [...Object.values(e.notes), ...e.marks.map(m => m.text)]) if (!said(own, q).has(t)) hit('not in its own message', t + ' ' + line) }
      }
    }
  }
  assert.ok(sends > 10_000 && kept > 1000)
})
