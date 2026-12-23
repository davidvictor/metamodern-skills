import assert from "node:assert/strict"
import test from "node:test"
import { brand, brandCSS, contrast } from "../metamodern-run-picks/scripts/lib/brand.mjs"
import { answered, clean, comparisonProblem, describe, openQuestions, sourceLink } from "../metamodern-run-picks/scripts/lib/rules.mjs"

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
