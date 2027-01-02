// Random sessions with comments on a question: pictures that change, get a new file or swap options, apps that keep or drop what was sent. Nothing unsent may be gone, and no two comments share a number.
import assert from "node:assert/strict"
import test from "node:test"
import { clean, movesOn } from "../metamodern-run-picks/scripts/lib/rules.mjs"

let s = 7; const R = n => (s = (s * 1103515245 + 12345) % 2147483648, Math.floor(s / 65536) % n), pick = l => l[R(l.length)]
const hit = (k, x) => assert.fail(`${k}: ${JSON.stringify(x).slice(0, 600)}`)

test("PC-17 whatever someone does, no comment on a question is lost, and no two have one number", () => {
  let saves = 0, taken = 0
  for (let run = 0; run < 4000; run++) {
    const ver = { 't1.svg': 1, 't2.svg': 1, 'a.svg': 1, 'b.svg': 1 }, set = { questions: [{ id: 'q', kind: 'one', title: 'Q', pictures: [{ img: 't1.svg' }, { img: 't2.svg' }], options: [{ v: 'a', name: 'A', img: 'a.svg' }, { v: 'b', name: 'B', img: 'b.svg' }] }, { id: 'z', kind: 'one', title: 'Z', options: [{ v: 'a', name: 'A' }, { v: 'b', name: 'B' }] }] }
    let before, seq = 0, held = [], picked = false; const went = []
    const where = p => set.questions[0].options.find(o => o.img === p)?.v ?? null, holds = pick([true, false])
    for (let step = 0; step < 7; step++) {
      for (let i = R(3); i > 0; i--) { const p = pick([...Object.keys(ver)].filter(p => where(p) || ['t1.svg', 't2.svg'].includes(p))); held.push({ picture: p, kind: 'point', x: pick([0.5, 0.25]), y: 0.5, of: [40, 20], stamp: String(ver[p]), text: pick(['Too dark', 'Wider']), on: where(p) ?? p, sent: false }) }
      const what = R(6); if (what === 0) { const p = pick(Object.keys(ver)); ver[p]++ } else if (what === 1) { const o = pick(set.questions[0].options); ver[o.img.replace('.svg', '') + 'n.svg'] = 1; const from = o.img; o.img = o.img.replace('.svg', '') + 'n.svg'; delete ver[from] } else if (what === 2) { const [x, y] = set.questions[0].options; [x.img, y.img] = [y.img, x.img] }
      const come = held.map(m => { const same = ver[m.picture] === Number(m.stamp) && (where(m.picture) ?? m.picture) === m.on; if (same) return { ...m }; const o = set.questions[0].options.find(o => o.v === m.on), { of, stamp, ...r } = m; return { ...r, picture: o ? o.img : m.picture, stale: true } })
      const next = clean(set, { picks: { ...(picked && { q: 'a' }), z: pick(['a', 'b']) }, marks: { q: come } }), got = [...(next.marks.q ?? [])]; if (got.length !== come.length) { hit('clean dropped', come); break }
      if (before) movesOn(set, next, before, true); saves++
      const left = next.marks.q ?? [], said = (next.said ?? []).flatMap(x => x.marks), cls = m => [m.kind, m.x, m.y, m.text].join()
      got.forEach((g, i) => { if (left.includes(g)) return; taken++; const h = held[i]; if (!went.some(o => cls(o) === cls(h) && o.on === h.on)) hit('LOST, never said there', { mark: h, said }) })
      const count = l => l.reduce((n, m) => (n[cls(m) + (m.option ?? m.picture)] = (n[cls(m) + (m.option ?? m.picture)] ?? 0) + 1, n), {})
      if (holds) { const fresh = held.filter(m => !m.sent).length; if (left.length < fresh) hit('FEWER than the unsent ones', { left, held, said }) }
      const nums = [...said, ...left].map(m => JSON.stringify([m.picture, m.stamp ?? null, m.of ?? null, m.n])); if (next.said && new Set(nums).size !== nums.length) hit('two with one number', nums)
      const again = clean(set, { picks: next.picks, marks: { q: left.map(m => ({ ...m })) } }); movesOn(set, again, { ...next, seq: seq + 1 }, true); if ((again.marks.q ?? []).length !== left.length) hit('saved again, one gone', { left, said, now: again.marks.q })
      seq += 10; before = { ...next, seq }; const comment = !picked && left.length && R(2); if (comment) { before.keepOpen = ['q']; held.forEach(m => { if (!m.sent) went.push({ ...m }); m.sent = true }); if (!holds) held = [] } else if (R(4) === 0) picked = true
    }
  }
  assert.ok(saves > 10_000 && taken > 1000)
})
