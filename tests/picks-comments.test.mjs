import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import test, { afterEach, beforeEach } from "node:test"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { ME, makeHome, post, request, run } from "./picks-fixture.mjs"

let sandbox, root, server, port, topic, saved
beforeEach(async () => {
  sandbox = await makeHome(); saved = { ...process.env }
  root = path.join(sandbox.home, "shop"); topic = path.join(root, "picks/sheet")
  await fs.mkdir(path.join(topic, "img"), { recursive: true }); await run(sandbox.env, root, "init", "--person", "Sam", "--name", "Shop")
  for (const name of ["a", "b"]) await fs.writeFile(path.join(topic, `img/${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20"/></svg>`)
  await fs.writeFile(path.join(topic, "questions.json"), JSON.stringify({ title: "The sheet", round: 1, waiting: [], meanwhile: "x", questions: [{ id: "color", round: 1, kind: "several", exploring: true, title: "Which colors?", options: [{ v: "a", name: "Red", img: "img/a.svg" }, { v: "b", name: "Blue", img: "img/b.svg" }] }, { id: "size", round: 1, kind: "one", title: "Which size?", options: [{ v: "a", name: "Small", img: "img/a.svg" }, { v: "b", name: "Large", img: "img/b.svg" }] }] }))
  await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "idle", pid: 1 }] })
  await run({ ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }, root, "connect", "sheet", "Sheet"); await run(sandbox.env, root, "stop")
  Object.assign(process.env, sandbox.env); server = await startServer(loadProject(root), { quiet: true, port: 0 }); port = server.port
})
afterEach(async () => { server.close(); for (const key of Object.keys(sandbox.env)) if (saved[key] === undefined) delete process.env[key]; Object.assign(process.env, saved); await fs.rm(sandbox.home, { recursive: true, force: true }) })
const get = async route => (await request(port, "/picks/" + route, { headers: { host: `localhost:${port}` } })).data
const answer = (seq, before, more) => post(port, "/picks/sheet/answers", { round: 1, expectedSeq: before, seq, ...more })
const sendIt = async seq => { const d = await get("sheet/data"), r = await post(port, "/picks/sheet/send", { round: 1, seq, stamp: d.stamp, mode: "steer" }); await server.pages.delivery.settled(); return r }
const open = async () => (await get("_list")).find(r => r.id === "sheet").open, round = async () => (await get("sheet/data")).answers.rounds[1]
const mark = text => ({ picture: "img/a.svg", kind: "point", x: 0.5, y: 0.5, of: [40, 20], text })

test("PC-01 a comment goes to the conversation and leaves its question open, whichever way it was written", async () => {
  assert.equal((await get("sheet/data")).keepsComments, true); assert.equal(await open(), 2)
  let seq = 0
  for (const words of [{ notes: { color: "What about green?" } }, { notes: { "color:b": "Too dark" } }, { marks: { color: [mark("This corner")] } }]) {
    const before = seq; seq += 10
    const r = await answer(seq, before, { ...words, keepOpen: ["color"] }); assert.deepEqual([r.status, r.data.keepOpen], [200, ["color"]])
    const sent = await sendIt(seq); assert.equal(sent.status, 200); assert.ok(sent.data.delivery); assert.equal(await open(), 2, JSON.stringify(words))
  }
  const calls = await fs.readFile(sandbox.env.PICKS_LOG, "utf8"); assert.match(calls, /What they wrote on \\"color\\" is only a comment/)
  const kept = JSON.parse(await fs.readFile(path.join(loadProject(root).state, "requests/sheet/1/10.json"), "utf8")); assert.deepEqual([kept.answers.notes, kept.answers.keepOpen], [{ color: "What about green?" }, ["color"]])
  const { decisions: [row] } = await get("_decisions"); assert.deepEqual([row.comment, row.lines.length, row.lines[0].words, row.yes], [true, 1, ["This corner"], false])
})

test("PC-02 without the flag a note answers its question, as it always did", async () => {
  const r = await answer(10, 0, { notes: { color: "Hm" } }); assert.equal("keepOpen" in r.data, false); await sendIt(10)
  assert.equal(await open(), 1); const now = await round(); assert.deepEqual([now.keepOpen, now.said], [undefined, undefined])
  assert.equal("comment" in (await get("_decisions")).decisions[0], false)
})

test("PC-03 a later answer settles the question, and the comment that was sent isn't part of it again", async () => {
  await answer(10, 0, { notes: { color: "What about green?", "color:b": "Too dark" }, marks: { color: [mark("This corner")] }, keepOpen: ["color"] }); await sendIt(10)
  // An app may send the old words along, as the page does, or leave them out. What is new goes with the answer.
  await answer(20, 10, { picks: { color: ["a"] }, notes: { color: "What about green?", "color:b": "Darker still" }, marks: { color: [mark("This corner"), mark("And here")] } }); await sendIt(20)
  const now = await round(); assert.equal(await open(), 1)
  assert.deepEqual([now.picks, now.notes, now.marks.color.map(m => m.text), now.keepOpen], [{ color: ["a"] }, { "color:b": "Darker still" }, ["And here"], undefined])
  assert.deepEqual(now.said.map(s => [s.question, s.seq, s.notes, s.marks.map(m => m.text)]), [["color", 10, { color: "What about green?", "color:b": "Too dark" }, ["This corner"]]])
  // A page that is still open holds the old words and sends them with every save. They never come back, and a changed one stays.
  const held = { notes: { color: "What about green?", "color:b": "Too dark" }, marks: { color: [mark("This corner")] } }
  for (const [seq, more, notes] of [[22, held, {}], [24, held, {}], [26, { ...held, notes: { ...held.notes, color: "What about green? Or gold" } }, { color: "What about green? Or gold" }]]) {
    await answer(seq, seq === 22 ? 20 : seq - 2, { picks: { color: ["b"] }, ...more }); const r = await round(); assert.deepEqual([r.notes, r.marks, r.said.length], [notes, {}, 1], String(seq))
  }
  // It stays there, whatever is answered next.
  await answer(30, 26, { picks: { color: ["b"], size: "a" } }); await sendIt(30); assert.equal((await round()).said.length, 1); assert.equal(await open(), 0)
  const out = await run({ ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }, root, "record", "sheet", "--seq=30"); assert.equal(out.code, 0, out.stderr)
  const record = await fs.readFile(path.join(topic, "picks.md"), "utf8"); assert.match(record, /Comment, sent .*: What about green\?/); assert.match(record, /Comment on .*B.*, sent .*: Too dark/); assert.match(record, /This corner/); assert.equal(record.split("What about green?").length, 2, "once")
})

test("PC-04 the same comment never goes twice, and one that makes no sense is refused", async () => {
  await answer(10, 0, { notes: { color: "What about green?" }, keepOpen: ["color"] }); await sendIt(10)
  const refused = async (more, words) => { const r = await answer(20, 10, more); assert.equal(r.status, 409); assert.match(r.data.message, words); assert.equal((await round()).seq, 10) }
  await refused({ notes: { color: "What about green?" }, keepOpen: ["color"] }, /isn't sent twice/)
  await refused({ keepOpen: ["size"] }, /no new words/); await refused({ picks: { size: "a" }, notes: { size: "x" }, keepOpen: ["size"] }, /has an answer/)
  await refused({ notes: { color: "x" }, none: ["color"], keepOpen: ["color"] }, /has an answer/); await refused({ notes: { color: "x" }, keepOpen: ["other"] }, /does not take/); await refused({ notes: { color: "x" }, keepOpen: "color" }, /format/)
  // A second comment goes on its own, beside an answer to another question.
  const r = await answer(20, 10, { picks: { size: "b" }, notes: { color: "Or gold?" }, keepOpen: ["color"] }); assert.equal(r.status, 200); await sendIt(20)
  const now = await round(); assert.deepEqual([now.notes, now.said[0].notes, await open()], [{ color: "Or gold?" }, { color: "What about green?" }, 1])
})

test("PC-05 one that isn't sent yet is only replaced, and a page that doesn't know the flag keeps it a comment", async () => {
  await answer(10, 0, { notes: { color: "Green" }, keepOpen: ["color"] }); await answer(20, 10, { notes: { color: "Green" }, picks: { size: "a" } })
  let now = await round(); assert.deepEqual([now.keepOpen, now.said, now.notes], [["color"], undefined, { color: "Green" }])
  await answer(30, 20, { notes: { color: "Green, or gold" }, keepOpen: ["color"] }); now = await round(); assert.deepEqual([now.keepOpen, now.said, now.notes], [["color"], undefined, { color: "Green, or gold" }])
  await sendIt(30); const out = await run({ ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }, root, "record", "sheet", "--seq=30"); assert.match(out.stdout, /only a comment, still open/); assert.match(out.stdout, /Still open: .*Which colors\?/)
  // In the next round it still waits.
  const file = path.join(topic, "questions.json"), set = JSON.parse(await fs.readFile(file, "utf8")); await fs.writeFile(file, JSON.stringify({ ...set, round: 2 })); assert.equal(await open(), 2)
})

test("PC-06 the same words in the same place on a new picture are a new comment", async () => {
  const on = (stamp, of = [40, 20]) => ({ ...mark("Too close"), stamp, of })
  await answer(10, 0, { marks: { color: [on("1:1")] }, keepOpen: ["color"] }); await sendIt(10)
  assert.equal((await answer(20, 10, { marks: { color: [on("1:1")] }, keepOpen: ["color"] })).status, 409, "on the same picture it's the one that was sent")
  const r = await answer(20, 10, { marks: { color: [on("1:1"), on("2:2")] }, keepOpen: ["color"] }); assert.equal(r.status, 200); await sendIt(20)
  assert.deepEqual((await round()).marks.color.map(m => m.stamp), ["2:2"])
  await answer(30, 20, { picks: { color: ["a"] }, marks: { color: [on("2:2"), on("2:2", [80, 40])] } })
  assert.deepEqual((await round()).marks.color.map(m => m.of), [[80, 40]], "beside an answer it isn't dropped either")
})

test("PC-07 Decided names each line's question, and the questions with a comment the newest answer doesn't have", async () => {
  await answer(10, 0, { notes: { color: "What about green?" }, keepOpen: ["color"] }); await sendIt(10)
  let [row] = (await get("_decisions")).decisions; assert.deepEqual([row.lines.map(l => l.questionId), "said" in row], [["color"], false])
  await answer(20, 10, { picks: { size: "a" } }); await sendIt(20);
  [row] = (await get("_decisions")).decisions; assert.deepEqual([row.seq, row.lines.map(l => l.questionId), row.said], [20, ["size"], ["color"]])
})
