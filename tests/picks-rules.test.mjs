import assert from "node:assert/strict"
import test from "node:test"
import { appAddress, onlyHere } from "../metamodern-run-picks/scripts/lib/app-link.mjs"
import { decisionsIn } from "../metamodern-run-picks/scripts/lib/home.mjs"
import { brand, brandCSS, contrast } from "../metamodern-run-picks/scripts/lib/brand.mjs"
import { answered, canKeepBoth, clean, comparisonProblem, describe, openQuestions, optionNotes, madeFrom, sourceLink } from "../metamodern-run-picks/scripts/lib/rules.mjs"

const one = { id: "a", round: 1, kind: "one", title: "One", options: [{ v: "a", name: "First", img: "img/a.png" }, { v: "b", name: "Second", img: "img/b.png" }] }
const several = { id: "s", round: 1, kind: "several", title: "Several", options: [{ v: "x", name: "X" }, { v: "y", name: "Y" }, { v: "z", name: "Z" }] }
const go = { id: "g", round: 1, kind: "go", for: "publish", title: "Go?" }
const look = { id: "l", round: 1, kind: "look", title: "Look", items: ["One thing"] }
const set = { title: "T", kind: "plan", round: 1, questions: [one, several, go, look], noteFields: [{ id: "else", label: "Else" }] }
const mark = { picture: "img/a.png", kind: "point", x: 0.5, y: 0.25, of: [200, 100], text: " Too tight ", stamp: "1:2" }

test("PR-01 keeps only answers the questions allow", () => {
  const saved = clean(set, { picks: { a: "b", s: ["x", "nope", "x"], g: "maybe", gone: "a", l: "a" }, notes: { a: " hi ", else: "more", gone: "x" }, more: { a: ["a", "q"], g: ["go"] },
    none: ["s", "g"], marks: { a: [mark, { ...mark, x: 2 }, { ...mark, text: " " }, { ...mark, picture: "../secret.png" }] }, notWhatIMeant: ["h1"] })
  assert.deepEqual(saved.picks, { a: "b", s: ["x"] })
  assert.deepEqual(saved.notes, { a: "hi", else: "more" })
  assert.deepEqual(saved.more, { a: ["a"] })
  assert.deepEqual([saved.none, saved.notWhatIMeant], [["s"], []])
  assert.equal(saved.marks.a.length, 1)
  assert.deepEqual([saved.marks.a[0].n, saved.marks.a[0].option, saved.marks.a[0].px, saved.marks.a[0].text], [1, "a", [100, 25], "Too tight"])
})

test("PR-02 a pick, note, comment, Keep going, No, None and a comparison each count as an answer", () => {
  for (const rd of [{ picks: { a: "a" } }, { notes: { a: "x" } }, { marks: { a: [mark] } }, { more: { a: ["a"] } }, { no: { a: ["a"] } }, { none: ["a"] }, { explore: { a: ["a", "b"] } }]) assert.equal(answered(one, rd), true)
  for (const rd of [undefined, {}, { notes: { a: "  " } }, { explore: { a: ["a"] } }]) assert.equal(answered(one, rd), false)
})

test("PR-03 open questions skip looks, replaced questions and ones settled earlier", () => {
  const later = { ...set, round: 2, questions: [...set.questions, { ...one, id: "old", replacedBy: "a" }] }
  assert.deepEqual(openQuestions(later, { rounds: { 1: { picks: { a: "a" } } } }).map(q => q.id), ["s", "g"])
})

test("PR-04 describes an answer in plain words", () => {
  assert.equal(describe(one, { picks: { a: "b" }, more: { a: ["a"] } }), "B · Second; keep going with A")
  assert.equal(describe(one, { explore: { a: ["a", "b"] } }), "no preference, explore A + B")
  assert.equal(describe(one, { none: ["a"] }), "none of these")
  assert.equal(describe({ ...go, for: undefined }, { picks: { g: "notyet" } }), "Not yet")
  assert.equal(describe({ ...go, for: "publish the page." }, { picks: { g: "go" } }), "Go: publish the page")
})

test("PR-05 refuses a comparison with one path, a rejected path or a design topic", () => {
  assert.equal(comparisonProblem(set, { explore: { a: ["a", "b"] } }), null)
  for (const rd of [{ explore: { a: ["a"] } }, { explore: { a: ["a", "b"] }, no: { a: ["b"] } }, { explore: { g: ["go", "notyet"] } }]) assert.ok(comparisonProblem(set, rd))
  assert.ok(comparisonProblem({ ...set, kind: "design" }, { explore: { a: ["a", "b"] } }))
})

test("PR-06 follows only plain https sources", () => {
  assert.deepEqual(sourceLink({ url: "https://example.com/x" }), { label: "example.com", url: "https://example.com/x" })
  assert.equal(sourceLink({ label: "File", url: "javascript:alert(1)" }).url, null)
  assert.equal(sourceLink({ url: "https://user:pw@example.com" }), null)
  assert.equal(sourceLink("https://example.com/x").url, "https://example.com/x")
  assert.equal(sourceLink("javascript:alert(1)"), null)
  assert.equal(madeFrom({ branch: "cart-sheet", commit: "1f26a876c0", screen: "pages/cart" }), "Drawn on cart-sheet at 1f26a87 · pages/cart")
  assert.equal(madeFrom({ branch: "cart-sheet" }), null)
  assert.equal(madeFrom({ branch: "cart-sheet", commit: 1234567 }), null)
  const go = { id: "g", kind: "go" }, said = { picks: { g: "go" } }
  assert.deepEqual([describe({ ...go, for: "publish the homepage." }, said), describe({ ...go, for: "release" }, said)], ["Go: publish the homepage", "Go"])
})

test("PR-07 any accent gives readable words in Light and Dark", () => {
  for (const accent of ["#FFE600", "#2F5BEA", "#000000", "#FFFFFF", "#D81B60", "#777777"]) {
    const { text, onAccent } = brand({ accent })
    assert.ok(contrast(text.light, "#F7F7F5") >= 4.5, `${accent} on Light`)
    assert.ok(contrast(text.dark, "#141517") >= 4.5, `${accent} on Dark`)
    for (const mode of ["light", "dark"]) assert.ok(contrast(onAccent[mode], accent) >= 4.4, `words on ${accent}`)
  }
  assert.match(brandCSS({ theme: { accent: "#2F5BEA" } }), /:root:root \{ --accent: #2F5BEA/)
})

test("PR-08 while exploring, a pick settles the question and Take further does not", () => {
  const open = { ...several, exploring: true }, exploring = { title: "T", round: 1, questions: [open] }
  assert.equal(describe(open, { picks: { s: ["x", "y"] } }), "take further: X, Y")
  assert.equal(describe(open, { picks: { s: ["x"] }, decided: ["s"] }), "picked, done exploring: X")
  assert.deepEqual(clean(exploring, { picks: { s: ["x"] }, decided: ["s", "gone"] }).decided, ["s"])
  assert.deepEqual(clean(exploring, { decided: ["s"] }).decided, [], "nothing is settled without a pick")
  assert.deepEqual(clean({ ...exploring, questions: [several] }, { picks: { s: ["x"] }, decided: ["s"] }).decided, [], "nor on an ordinary question")
})

test("PR-09 a comment on one option is kept with it, and counts as an answer", () => {
  const rd = { notes: clean(set, { notes: { "s:y": " Too busy ", "s:gone": "x", "l:x": "x" } }).notes }
  assert.deepEqual(rd.notes, { "s:y": "Too busy" })
  assert.deepEqual(optionNotes(several, rd), [{ v: "y", text: "Too busy" }])
  assert.equal(answered(several, rd), true)
  assert.equal(describe(several, rd), "no pick, a note")
})

test("PR-10 keeping both of two options is a decision to carry the two", () => {
  assert.equal(canKeepBoth({ kind: "design" }, one), true)
  assert.equal(canKeepBoth(set, one), false, "a plan topic has Explore both")
  assert.equal(describe(one, { more: { a: ["a", "b"] } }), "keep both, A + B")
})

test("PR-11 a choice in a plan can be only words, and a drawing no other app can show is named", async () => {
  const { checkFile } = await import("../metamodern-run-picks/scripts/lib/check-file.mjs"), { mkdtempSync, rmSync, writeFileSync } = await import("node:fs"), { tmpdir } = await import("node:os"), { join } = await import("node:path")
  const dir = mkdtempSync(join(tmpdir(), "picks-words-")), step = text => `<span class="node">${text}</span>`
  const look = (kind, mock) => { writeFileSync(join(dir, "questions.json"), JSON.stringify({ title: "Order", kind, round: 1, waiting: [], meanwhile: "x", questions: [{ id: "order", round: 1, kind: "one", title: "Which first?", options: [{ v: "a", name: "The shop", words: "Sooner.", mock }, { v: "b", name: "Both" }] }] })); const { problems, notes } = checkFile({ home: dir, dir }); return [problems.length, notes.filter(n => /can't show this drawing/.test(n)).length] }
  try {
    assert.deepEqual(look("plan"), [0, 0])
    assert.deepEqual(look("plan", `<div class="flow">${step("Shop")}<span class="arrow">→</span>${step("Events")}</div>`), [0, 0])
    for (const free of ["<div class='mini'></div>", `${step("Shop")} and more`, `<div class="node">Shop<small>May</small></div>`, step("Shop") + "<svg></svg>", step("Shop") + "<div style=\"height:100px\"></div>", 7]) assert.deepEqual(look("plan", free), [0, 1], String(free))
    assert.deepEqual(look("design"), [2, 0], "a design still shows every option")
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test("PR-12 the list of decisions names the ideas that go further and those that don't", () => {
  const options = [{ v: "a", name: "Shelf" }, { v: "b", name: "Harbor" }, { v: "c", name: "Books" }], ways = { id: "ways", kind: "several", title: "Ways", round: 1, exploring: true, options }
  const line = (rd, q = ways) => decisionsIn("shop", { title: "Shop", round: 1, questions: [q] }, { rounds: { 1: { seq: 1, savedAt: "2026-01-05T10:00:00.000Z", ...rd } } })[0]?.lines[0]
  const names = (...args) => { const { furtherNames, noNames } = line(...args); return [furtherNames, noNames] }
  assert.deepEqual(names({ picks: { ways: ["c", "a"] }, no: { ways: ["b"] } }), [["Shelf", "Books"], ["Harbor"]], "in the order they were shown")
  assert.deepEqual(names({ picks: { ways: ["b"] } }), [["Harbor"], []])
  assert.deepEqual(names({ no: { ways: ["b"] } }), [[], ["Harbor"]])
  assert.equal(line({ picks: { ways: ["b"] } }).answer, describe(ways, { picks: { ways: ["b"] } }), "the answer stays as it was")
  const none = [undefined, undefined]
  assert.deepEqual(names({ picks: { ways: ["b"] }, decided: ["ways"] }), none, "a pick that settled it is no idea to take further")
  assert.deepEqual(names({ none: ["ways"] }), none)
  assert.deepEqual(names({ notes: { ways: "Hm" } }), none)
  assert.deepEqual(names({ picks: { ways: ["b", "gone"] } }), none, "one nobody knows leaves both out")
  assert.deepEqual(names({ picks: { ways: ["b"] } }, { ...ways, options: options.map(({ name, ...o }) => o) }), none)
  assert.deepEqual(names({ picks: { ways: ["b"] } }, { ...ways, exploring: undefined }), none, "only while exploring")
})

test("PR-13 an address of this computer is known, with and without a certificate", () => {
  for (const at of ["http://localhost:8123/shop", "https://localhost/shop", "https://127.0.0.1:8443/shop", "https://[::1]/shop"]) assert.equal(onlyHere(at), true, at)
  for (const at of ["https://shop.example/x", "https://localhost.example/x"]) assert.equal(onlyHere(at), false, at)
  assert.equal(appAddress("http://shop.example/x"), null)
  assert.equal(appAddress("https://shop.example/x/#"), "https://shop.example/x")
})
