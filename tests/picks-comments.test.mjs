import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import test, { afterEach, beforeEach } from "node:test"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { movesOn, numberOn } from "../metamodern-run-picks/scripts/lib/rules.mjs"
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

test("PC-08 points on one version of a picture are numbered on through comments and the answer, and another version or question starts at 1", async () => {
  const stamp = async () => (await get("sheet/data")).pictures["img/a.svg"], now = await stamp(), at = (x, text, more) => ({ ...mark(text), x, stamp: now, ...more }), numbers = async () => (await round()).marks.color?.map(m => m.n)
  assert.equal((await get("sheet/data")).numbersOn, true)
  await answer(10, 0, { marks: { color: [at(0.1, "First", { n: 7 })] }, keepOpen: ["color"] }); await sendIt(10); assert.deepEqual(await numbers(), [1], "never a number somebody sent along")
  // A page that holds the old one sends it again with the new one.
  await answer(20, 10, { marks: { color: [at(0.1, "First"), at(0.4, "Second")] }, keepOpen: ["color"] }); assert.deepEqual(await numbers(), [2]); await sendIt(20)
  await answer(30, 20, { picks: { color: ["a"] }, marks: { color: [at(0.7, "Third"), at(0.8, "Newer", { stamp: "9:9" }), at(0.9, "Fourth")], size: [at(0.5, "Other question")] } }); await sendIt(30)
  const rd = await round(); assert.deepEqual([rd.said.map(s => s.marks.map(m => m.n)), rd.marks.color.map(m => m.n), rd.marks.size?.map(m => m.n)], [[[1], [2]], [3, 1, 4], [1]])
  const kept = JSON.parse(await fs.readFile(path.join(loadProject(root).state, "requests/sheet/1/30.json"), "utf8")); assert.deepEqual(kept.answers.marks.color.map(m => m.n), [3, 1, 4])
  // None was recorded yet, so the agent sees all of them, each once and with its own number. A new version has files of its own.
  const env = { ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }, { stdout } = await run(env, root, "record", "sheet", "--seq=30")
  for (const words of [/a comment, sent .*, revision 10\. Reply to it\.\n {2}.*point 1 at 10%.*: First/, /revision 20\. Reply to it\.\n {2}.*point 2 at 40%.*: Second/, /point 3 at 70%.*: Third/, /point 4 at 90%.*: Fourth/, /point 1 at 80%.*: Newer\n {4}Careful: the picture changed after this comment was made\. There is no cut-out from then/]) assert.match(stdout, words)
  for (const words of ["First", "Second", "Third"]) assert.equal(stdout.split(": " + words + "\n").length, 2, words)
  const files = [...stdout.matchAll(/Cut-outs: (\S+)/g)].map(m => m[1]); assert.equal(new Set(files).size, files.length)
  const record = await fs.readFile(path.join(topic, "picks.md"), "utf8"); for (const n of [1, 2, 3]) assert.match(record, new RegExp(`point ${n} at`))
  // Recorded once, the comments don't come again with the next answer.
  await answer(40, 30, { picks: { color: ["b"] }, marks: { color: [at(0.2, "Fifth")] } }); await sendIt(40); assert.deepEqual(await numbers(), [3], "what is taken out of an answer leaves no gap, because only comments that were sent keep theirs")
  const next = (await run(env, root, "record", "sheet", "--seq=40")).stdout; assert.doesNotMatch(next, /a comment, sent/); assert.match(next, /point 3 at 20%/)
})

test("PC-09 an app can work out a save with the numbers on, or as an older page made it, and the marks stay the same objects", () => {
  const set = { questions: [{ id: "color", kind: "one", options: [] }] }, before = { seq: 1, keepOpen: ["color"], notes: {}, marks: { color: [{ ...mark("First"), stamp: "1", n: 1 }] } }
  for (const [more, n] of [[[], 2], [[true], 2], [[false], 1]]) {
    const fresh = { ...mark("Second"), stamp: "1", n: 1 }, next = { notes: {}, marks: { color: [fresh] } }; movesOn(set, next, before, true, ...more)
    assert.equal(next.marks.color[0], fresh); assert.equal(fresh.n, n); assert.equal(next.said[0].marks[0].n, 1)
  }
})

test("PC-10 a cut-out is only ever made from the picture a comment was on, and a comment shows once, also without a conversation", async () => {
  server.close(); const dir = path.join(root, "picks/alone"); await fs.mkdir(path.join(dir, "img"), { recursive: true }); for (const name of ["a", "b"]) await fs.copyFile(path.join(topic, `img/${name}.svg`), path.join(dir, `img/${name}.svg`))
  const set = JSON.parse(await fs.readFile(path.join(topic, "questions.json"), "utf8")), write = questions => fs.writeFile(path.join(dir, "questions.json"), JSON.stringify({ ...set, title: "Alone", questions })); await write(set.questions)
  server = await startServer(loadProject(root), { quiet: true, port: 0 }); port = server.port
  const save = async (seq, before, more) => { const r = await post(port, "/picks/alone/answers", { round: 1, expectedSeq: before, seq, ...more }); assert.equal(r.status, 200, JSON.stringify(r.data)) }, stamp = async file => (await get("alone/data")).pictures[file]
  const record = async seq => (await run(sandbox.env, root, "record", "alone", `--seq=${seq}`)).stdout, on = async (text, file = "img/a.svg") => ({ ...mark(text), picture: file, stamp: await stamp(file) })
  await save(10, 0, { marks: { color: [await on("Old")] }, keepOpen: ["color"] }); await record(10)
  // A is another file now, and the old one has changed too.
  const first = set.questions[0], other = { ...first, options: first.options.map((o, i) => (i ? o : { ...o, img: "img/b.svg" })), pictures: [{ img: "img/a.svg" }] }; await write([other, ...set.questions.slice(1)])
  await save(20, 10, { picks: { color: ["a"] }, marks: { color: [await on("New", "img/b.svg")] } })
  const both = await record(20); assert.match(both, /: New\n {4}Cut-outs: working\/marks\/r1-color-a-v2-point1\.png/); assert.doesNotMatch(both, /: Old\n {4}Cut-outs: working\/marks\/r1-color-a-v2/); assert.doesNotMatch(both, /a comment, sent/, "the record of the comment itself showed it")
  await write(set.questions); await save(30, 20, { marks: { color: [await on("Later")] }, keepOpen: ["color"] }); const kept = path.join(dir, "working/marks"); await fs.mkdir(kept, { recursive: true }); await fs.writeFile(path.join(kept, "r1-color-a-point2.png"), "as it was")
  await fs.writeFile(path.join(dir, "img/a.svg"), (await fs.readFile(path.join(dir, "img/a.svg"), "utf8")) + " "); await save(40, 30, { picks: { color: ["b"] } })
  const gone = await record(40); assert.match(gone, /a comment, sent [^]*: Later\n {4}Careful: the picture changed after this comment was made\. The cut-out from then: working\/marks\/r1-color-a-point2\.png\./); assert.doesNotMatch(gone, /: Later\n {4}Cut-outs/)
  assert.equal(await fs.readFile(path.join(kept, "r1-color-a-point2.png"), "utf8"), "as it was")
  await save(50, 40, { picks: { color: ["a"] } }); assert.doesNotMatch(await record(50), /a comment, sent/)
})

test("PC-11 on the page, a comment that went out keeps its number, and one that was changed is a new one", () => {
  const sent = [{ ...mark("First"), stamp: "1", n: 1 }], list = [{ ...mark("First"), stamp: "1", n: 1 }, { ...mark("First, and more"), stamp: "1", n: 2 }]
  numberOn(list, sent); assert.deepEqual(list.map(m => m.n), [1, 2]); const changed = [{ ...mark("First, and more"), stamp: "1", n: 1 }]; numberOn(changed, sent); assert.equal(changed[0].n, 2)
})

test("PC-12 a spot on a picture that changed keeps its words, and nothing is made from the new picture", async () => {
  const line = "The picture changed after this was written, so the spot may be somewhere else. Go by the words.", file = path.join(topic, "questions.json"), set = JSON.parse(await fs.readFile(file, "utf8"))
  set.questions.push({ id: "shown", round: 1, kind: "look", title: "The card", pictures: [{ img: "img/b.svg" }] }); await fs.writeFile(file, JSON.stringify(set))
  const data = await get("sheet/data"); assert.equal(data.staleMarks, true)
  const now = data.pictures["img/b.svg"], spot = (text, more) => ({ picture: "img/b.svg", kind: "point", x: 0.25, y: 0.5, text, stale: true, ...more }), old = "1.0000000000000000", env = { ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }
  const sent = [spot("Move this up", { of: [40, 20], stamp: now }), spot("Too wide", { kind: "area", w: 0.5, h: 0.25 }), spot("On the old one", { picture: "../../gone.svg" }), { ...mark("As it is now"), picture: "img/b.svg", stamp: now }]
  const r = await answer(10, 0, { marks: { shown: sent }, prints: { shown: old } }); assert.equal(r.status, 200, JSON.stringify(r.data))
  const rd = await round(); assert.deepEqual(rd.marks.shown.slice(0, 3), [
    { n: 1, picture: "img/b.svg", option: null, kind: "point", x: 0.25, y: 0.5, text: "Move this up", stale: true },
    { n: 2, picture: "img/b.svg", option: null, kind: "area", x: 0.25, y: 0.5, w: 0.5, h: 0.25, text: "Too wide", stale: true },
    { n: 1, picture: "../../gone.svg", option: null, kind: "point", x: 0.25, y: 0.5, text: "On the old one", stale: true }])
  assert.deepEqual([rd.marks.shown[3].n, rd.marks.shown[3].px, "stale" in rd.marks.shown[3], rd.prints.shown], [3, [20, 10], false, old])
  // Saved once more the way it is there now, it stays the same.
  assert.equal((await answer(11, 10, { marks: rd.marks, prints: rd.prints })).status, 200); assert.deepEqual((await round()).marks, rd.marks); await sendIt(11)
  const kept = JSON.parse(await fs.readFile(path.join(loadProject(root).state, "requests/sheet/1/11.json"), "utf8")); assert.equal("../../gone.svg" in (kept.pictures ?? {}), false)
  const { stdout } = await run(env, root, "record", "sheet", "--seq=11"), record = await fs.readFile(path.join(topic, "picks.md"), "utf8")
  for (const text of [stdout, record]) { assert.equal(text.split(line).length, 4, text); assert.match(text, /a picture that was here before, point 1 at 25% across, 50% down: On the old one\n/); assert.ok(text.includes(`: Move this up\n    ${line}\n`), text) }
  assert.equal(stdout.split("Cut-outs: ").length, 2); assert.match(stdout, /: As it is now\n {4}Cut-outs: working\/marks\/r1-shown-picture1-point3\.png/); assert.doesNotMatch(stdout, /Careful/)
  // Any name is only a name.
  await answer(15, 11, { marks: { shown: ["__proto__", "constructor", "constructor"].map(picture => spot("Odd", { picture })) } }); assert.deepEqual((await round()).marks.shown.map(m => m.n), [1, 1, 2])
  // Without a spot, or on the picture as it is, there is no such line. An ordinary spot still needs its picture.
  assert.equal((await answer(20, 15, { notes: { shown: "Nice" }, prints: { shown: old } })).status, 200); assert.equal((await sendIt(20)).status, 200)
  const plain = await run(env, root, "record", "sheet", "--seq=20"); assert.equal(plain.code, 0); assert.match(plain.stdout, /Note: Nice/); assert.doesNotMatch(plain.stdout, /spot may be/)
  const refused = await answer(30, 20, { marks: { shown: [{ ...mark("No picture"), picture: "img/gone.svg" }] } }); assert.equal(refused.status, 409); assert.match(JSON.stringify(refused.data), /could not be saved/)
})

test("PC-13 a comment with such a spot goes out once, and a later answer counts on beside it", async () => {
  const spot = text => ({ picture: "img/a.svg", kind: "point", x: 0.5, y: 0.5, text, stale: true }), now = (await get("sheet/data")).pictures["img/a.svg"]
  await answer(10, 0, { marks: { color: [spot("Old spot")] }, keepOpen: ["color"] }); await sendIt(10); await answer(20, 10, { picks: { color: ["a"] }, marks: { color: [spot("Old spot"), spot("Another"), { ...mark("New"), stamp: now }] } }); await sendIt(20)
  const rd = await round(); assert.deepEqual([rd.said[0].marks.map(m => [m.n, m.text, m.stale]), rd.marks.color.map(m => [m.n, m.text])], [[[1, "Old spot", true]], [[2, "Another"], [1, "New"]]])
  const { stdout } = await run({ ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }, root, "record", "sheet", "--seq=20"); assert.equal(stdout.split("the spot may be somewhere else").length, 3); assert.match(stdout, /: New\n {4}Cut-outs: working\/marks\/r1-color-a-point1\.png/)
})

test("PC-14 a comment that went out isn't sent again when its picture has changed since, and when in doubt it's another one", async () => {
  const now = (await get("sheet/data")).pictures["img/a.svg"], on = { ...mark("This corner"), stamp: now }, box = { ...mark("This part"), kind: "area", x: 0.1, y: 0.1, w: 0.3333333, h: 0.2, stamp: now }
  const late = (m, picture = "img/a.svg") => { const { of, stamp, ...rest } = m; return { ...rest, picture, stale: true } }, marks = async () => (await round()).marks.color?.map(m => [m.text, m.option, m.x, m.n]), save = async (seq, before, color, more) => assert.equal((await answer(seq, before, { marks: { color }, ...more })).status, 200)
  await save(10, 0, [on, box], { keepOpen: ["color"] }); await sendIt(10)
  await save(20, 10, [late(on), late(box)], { picks: { size: "a" } }); const rd = await round()
  assert.deepEqual([await marks(), rd.said.length, rd.said[0].marks.map(m => m.n)], [undefined, 1, [1, 2]]); assert.equal(await open(), 1, "the comment answers nothing")
  // Other words there, the same words somewhere else, and the same words on another option.
  await save(30, 20, [late(on), late({ ...on, text: "And this" }), late({ ...on, x: 0.6 }), late(on, "img/b.svg")]); assert.deepEqual(await marks(), [["And this", "a", 0.5, 1], ["This corner", "a", 0.6, 2], ["This corner", "b", 0.5, 1]])
  // Nobody can say what a picture that is gone was, so its words stay.
  await save(40, 30, [late(on, "earlier-picture-1"), late(on)]); assert.deepEqual(await marks(), [["This corner", null, 0.5, 1]])
  // One that was sent stands for one. The second of two that are alike is a new one with its own number, as it is now and after the picture changed.
  await save(50, 40, [late(on), late(on)]); assert.deepEqual(await marks(), [["This corner", "a", 0.5, 1]])
  await save(60, 50, [on, on, late(on)]); assert.deepEqual(await marks(), [["This corner", "a", 0.5, 3], ["This corner", "a", 0.5, 1]])
})

test("PC-15 what was sent is taken out once for each, only when it's surely the same, and nothing else is ever lost", t => {
  const set = { questions: ["color", "size"].map(id => ({ id, kind: "one", pictures: [{ img: "top.svg" }, { img: "side.svg" }], options: [{ v: "a", name: "A", img: "a.svg" }, { v: "b", name: "B", img: "b.svg" }] })) }
  const at = (picture, option = null, more) => ({ kind: "point", x: 0.5, y: 0.5, text: "Too dark", picture, option, of: [40, 20], stamp: "1", ...more }), late = (...a) => { const { of, stamp, ...m } = at(...a); return { ...m, stale: true } }
  const A = at("a.svg", "a"), T = at("top.svg")
  // what, sent before, kept in the last answer, comes in, and how many of those stay
  const rows = [
    ["the one that was sent", [A], [], [A], 0], ["the same, once its picture changed", [A], [], [late("a.svg", "a")], 0], ["on a picture above the options", [T], [], [late("top.svg")], 0], ["its option has another file now", [A], [], [late("new.svg", "a")], 0],
    ["two that were sent", [A, T], [], [T, A], 0], ["two alike that were sent", [A, A], [], [A, A], 0],
    ["the same words on another option", [A], [], [at("b.svg", "b")], 1], ["and once that picture changed", [A], [], [late("b.svg", "b")], 1], ["both options together", [A], [], [late("a.svg", "a"), late("b.svg", "b")], 1],
    ["its picture belongs to another option now", [A], [], [at("a.svg", "b")], 1], ["and has changed", [A], [], [late("a.svg", "b")], 1], ["its picture is above the options now", [A], [], [late("a.svg")], 1],
    ["on another picture above the options", [T], [], [at("side.svg")], 1], ["and once that changed", [T], [], [late("side.svg")], 1], ["on a new version, as it is now", [A], [], [at("a.svg", "a", { stamp: "2" })], 1],
    ["nobody knows which picture", [A], [], [late("earlier-picture-1")], 1], ["nor which one above the options", [T], [], [late("earlier-picture-1")], 1], ["two unknown ones with the same name", [late("earlier-picture-1")], [], [late("earlier-picture-1")], 1],
    ["two alike, and one was sent", [A], [], [A, A], 1], ["two alike on a changed picture, and one was sent", [A], [], [late("a.svg", "a"), late("a.svg", "a")], 1], ["one as it is and one from before", [A], [], [late("a.svg", "a"), A], 1],
    ["other words", [A], [], [at("a.svg", "a", { text: "Too light" })], 1], ["another place", [A], [], [late("a.svg", "a", { x: 0.6 })], 1],
    ["one is kept in the answer, and another question is saved", [A], [A], [A], 1], ["the same, with the one that was sent coming along", [A], [A], [A, A], 1], ["the same, once the picture changed", [A], [A], [late("a.svg", "a")], 1], ["one is kept, and another one is new", [A], [A], [A, A, A], 2],
  ]
  for (const [what, sent, kept, come, stays] of rows) {
    const row = `${what}: ${come.length} in, ${stays} out`
    const copy = list => list.map(m => ({ ...m })), marks = copy(come), next = { notes: {}, marks: { color: marks, size: copy([A]) } }, before = { seq: 2, notes: {}, marks: kept.length ? { color: copy(kept) } : {}, said: [{ question: "color", seq: 1, notes: {}, marks: copy(sent).map((m, i) => ({ ...m, n: i + 1 })) }] }
    movesOn(set, next, before, true)
    const left = next.marks.color ?? []; assert.equal(left.length, stays, row); assert.ok(left.every(m => marks.includes(m)), row + ". They stay the same objects")
    const numbers = [...next.said[0].marks, ...left].map(m => JSON.stringify([m.picture, m.stamp ?? null, m.option, m.n])); assert.equal(new Set(numbers).size, numbers.length, `${row}. No two have the same number: ${numbers}`)
    assert.equal(next.marks.size.length, 1, row + ". The same words on another question stay"); t.diagnostic(row)
  }
  // A comment that goes out with this save, and the next round, where nothing was sent yet.
  const next = { notes: {}, marks: { color: [{ ...A }, { ...A }] } }; movesOn(set, next, { seq: 1, keepOpen: ["color"], notes: {}, marks: { color: [{ ...A, n: 1 }] } }, true); assert.deepEqual([next.said.length, next.marks.color.length], [1, 1])
  const fresh = { notes: {}, marks: { color: [{ ...A }] } }; movesOn(set, fresh, { seq: 1, notes: {}, marks: {} }, true); assert.deepEqual([fresh.marks.color.length, fresh.said], [1, undefined])
  // On the page, each keeps the number of the one it is, once, and one that is kept in the answer isn't that one.
  const two = [{ ...A }, { ...A }]; numberOn(two, [{ ...A, n: 4 }]); assert.deepEqual(two.map(m => m.n), [4, 5]); const one = [{ ...A }]; numberOn(one, [{ ...A, n: 4 }], [{ ...A, n: 5 }]); assert.deepEqual(one.map(m => m.n), [5])
})

test("PC-16 the same words again in the final answer stay when another question is answered after it", async () => {
  const on = { ...mark("This corner"), stamp: (await get("sheet/data")).pictures["img/a.svg"] }, now = async () => { const rd = await round(); return [rd.said.map(s => s.marks.map(m => m.n)), rd.marks.color?.map(m => m.n)] }
  await answer(10, 0, { marks: { color: [on] }, keepOpen: ["color"] }); await sendIt(10)
  await answer(20, 10, { picks: { color: ["a"] }, marks: { color: [on, on] } }); await sendIt(20); assert.deepEqual(await now(), [[[1]], [2]])
  const { marks } = await round(); await answer(30, 20, { picks: { color: ["a"], size: "b" }, marks }); await sendIt(30); assert.deepEqual(await now(), [[[1]], [2]])
  await answer(40, 30, { picks: { color: ["a"], size: "a" }, marks: { color: [on, on] } }); assert.deepEqual(await now(), [[[1]], [2]], "also from a page that still has both")
  // In the next round nothing was sent yet.
  const file = path.join(topic, "questions.json"), set = JSON.parse(await fs.readFile(file, "utf8")); await fs.writeFile(file, JSON.stringify({ ...set, round: 2 }))
  const r = await post(port, "/picks/sheet/answers", { round: 2, expectedSeq: 0, seq: 50, marks: { color: [on] } }); assert.equal(r.status, 200); assert.equal((await get("sheet/data")).answers.rounds[2].marks.color.length, 1)
})
