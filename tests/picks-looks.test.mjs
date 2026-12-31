import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import test, { afterEach, beforeEach } from "node:test"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { ME, makeHome, post, request, run } from "./picks-fixture.mjs"

let sandbox, root, server, port, topic, mine, saved, history
const live = more => sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "idle", pid: 1 }], history, ...more })
const svg = color => `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="${color}"/></svg>`
const open = async () => { server?.close(); server = await startServer(loadProject(root), { quiet: true, port: 0 }); port = server.port }
beforeEach(async () => {
  sandbox = await makeHome(); saved = { ...process.env }
  root = path.join(sandbox.home, "shop"); topic = path.join(root, "picks/sheet"); mine = { ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }
  await fs.mkdir(path.join(topic, "img"), { recursive: true })
  await run(sandbox.env, root, "init", "--person", "Sam", "--name", "Shop")
  Object.assign(process.env, sandbox.env, { PICKS_LOOK_HOLD: "250" })
  for (const name of ["cart", "pay"]) await fs.writeFile(path.join(topic, `img/${name}.svg`), svg("red"))
  await write({ title: "The sheet", round: 1, waiting: ["color"], meanwhile: "x", questions: [
    { id: "cart", round: 1, kind: "look", title: "The cart", pictures: [{ img: "img/cart.svg" }] }, { id: "pay", round: 1, kind: "look", title: "Paying", pictures: [{ img: "img/pay.svg" }] },
    { id: "color", round: 1, kind: "one", title: "Color", options: [{ v: "a", name: "Red" }, { v: "b", name: "Blue" }] }] })
  // The conversation keeps a history on this computer, as Claude Code does, so a message can be seen to have arrived.
  const folder = path.join(sandbox.home, ".claude/projects", root.replace(/[^a-z0-9]/gi, "-"))
  history = path.join(folder, ME + ".jsonl"); await fs.mkdir(folder, { recursive: true }); await fs.writeFile(history, JSON.stringify({ type: "summary" }) + "\n" + JSON.stringify({ cwd: root }) + "\n")
  await live(); await run(mine, root, "connect", "sheet", "Sheet"); await run(mine, root, "stop")
  await open()
})
afterEach(async () => {
  server.close(); server = null
  for (const key of [...Object.keys(sandbox.env), "PICKS_LOOK_HOLD"]) if (saved[key] === undefined) delete process.env[key]
  Object.assign(process.env, saved)
  await fs.rm(sandbox.home, { recursive: true, force: true })
})
const write = set => fs.writeFile(path.join(topic, "questions.json"), JSON.stringify(set)), read = async (name = "questions") => JSON.parse(await fs.readFile(path.join(topic, name + ".json"), "utf8"))
const get = async route => (await request(port, "/picks/" + route, { headers: { host: `localhost:${port}` } })).data
const row = async () => (await get("_home")).rows[0], looks = async () => (await get("sheet/data")).looks
const tap = async (question, to = "good", more = {}) => { const { looks: all, stamp } = await get("sheet/data"); return post(port, "/picks/sheet/looked", { question, print: all[question]?.print, round: 1, stamp, expectedCanceled: "", to, ...more }) }
const wait = ms => new Promise(done => setTimeout(done, ms)), told = async () => (await sandbox.calls()).filter(c => c.told || c.resumed || c.t3)
/** Past the hold, then as the page's own server does every moment. */
const beat = async () => { await wait(300); await server.pages.teller.beat(); await server.pages.delivery.sweep(Date.now() + 60_000); await server.pages.delivery.settled() }

test("PL-01 one tap takes a thing off the list, tells the conversation once, and sends no unfinished answer", async () => {
  assert.equal((await row()).look, 2)
  await post(port, "/picks/sheet/answers", { round: 1, expectedSeq: 0, seq: 10, picks: { color: "a" } })
  const first = await tap("cart"), again = await tap("cart")
  assert.deepEqual([first.status, first.data.saved, first.data.looked.how, first.data.telling, again.data.looked], [200, true, "good", "soon", first.data.looked], "the same tap twice counts once")
  await tap("pay")
  assert.deepEqual([(await row()).look, (await row()).needs, (await row()).pending], [0, 0, true])
  assert.deepEqual(await told(), [], "it waits, so an undo is in time")
  await beat(); await beat()
  const all = await told()
  assert.equal(all.length, 1)
  assert.match(all[0].message, /Sam looked at finished work in "The sheet".*Looks good: "The cart", "Paying"\..*never a go: it approves no release/)
  assert.doesNotMatch(all[0].message, /Color|Red|submitted/)
  assert.deepEqual([(await looks()).cart.telling, (await row()).pending], ["sent", true], "the unfinished answer is still private")
  assert.equal((await read("answers")).rounds[1], undefined)
})

test("PL-02 an undo in time tells nobody, and a later one says it is open again", async () => {
  await tap("cart")
  const back = await tap("cart", "back")
  assert.deepEqual([back.data.looked, back.data.sent, back.data.telling, (await row()).look], [null, false, null, 2])
  await beat()
  assert.deepEqual(await told(), [])
  await tap("cart"); await beat()
  const late = await tap("cart", "back")
  assert.deepEqual([late.data.sent, late.data.telling], [true, "soon"])
  await beat()
  const all = await told()
  assert.equal(all.length, 2)
  assert.match(all[1].message, /Open again, because Sam took "Looks good" back: "The cart"/)
  assert.equal((await tap("cart", "back")).status, 200, "taking it back twice is fine")
  await beat()
  assert.equal((await told()).length, 2)
})

test("PL-03 it comes back for a new picture or a new round of its own, and for nothing else", async () => {
  await tap("cart"); await tap("pay")
  const set = await read(), file = path.join(topic, "img/cart.svg")
  await write({ ...set, title: "The new sheet", questions: set.questions.map(q => (q.id === "cart" ? { ...q, title: "The cart, fixed typo", why: "New words" } : q)) })
  await fs.writeFile(file, svg("red")); await fs.utimes(file, new Date(), new Date())
  assert.equal((await row()).look, 0, "new words, or the same picture saved again")
  await fs.rename(file, file + ".gone")
  assert.equal((await row()).look, 0, "a picture that can't be read, such as on a drive that isn't here")
  await fs.rename(file + ".gone", file)
  const seen = await looks()
  await fs.writeFile(file, svg("blue"))
  assert.equal((await row()).look, 1)
  assert.equal((await looks()).cart.looked, null)
  const old = await tap("cart", "good", { print: seen.cart.print })
  assert.deepEqual([old.status, old.data.saved, old.data.looks.cart.looked], [409, false, null], "a page that still shows the old picture can't approve the new one")
  assert.equal((await tap("cart")).status, 200)
  assert.equal((await row()).look, 0)
  const now = await read()
  await write({ ...now, round: 2, questions: [...now.questions, { id: "next", round: 2, kind: "look", title: "Next", pictures: [{ img: "img/pay.svg" }] }] })
  assert.deepEqual([(await row()).look, Object.keys(await looks())], [1, ["next"]], "a new round for something else leaves these alone")
  assert.equal((await post(port, "/picks/sheet/looked", { question: "cart", print: seen.cart.print, round: 1, to: "good" })).status, 409)
})

test("PL-04 a comment marks it by itself, and an undo never takes the comment", async () => {
  const save = (seq, before, body) => post(port, "/picks/sheet/answers", { round: 1, expectedSeq: before, seq, ...body })
  await save(10, 0, { notes: { cart: "Wider" } })
  assert.deepEqual([(await looks()).cart.looked.how, (await row()).look], ["comment", 1])
  await tap("cart"); await tap("cart", "back")
  assert.deepEqual([(await looks()).cart.looked.how, (await get("sheet/data")).answers.rounds[1].notes.cart], ["comment", "Wider"])
  // Changed after the comment: it needs a look again, and picking something else doesn't count as one.
  await fs.writeFile(path.join(topic, "img/cart.svg"), svg("blue"))
  assert.equal((await row()).look, 2)
  await save(11, 10, { notes: { cart: "Wider" }, picks: { color: "a" } })
  assert.equal((await row()).look, 2)
  await save(12, 11, { notes: { cart: "Wider still" }, picks: { color: "a" } })
  assert.equal((await row()).look, 1)
  await save(13, 12, { picks: { color: "a" } })
  assert.equal((await row()).look, 2, "without the comment it waits again")
  await beat()
  assert.deepEqual(await told(), [])
})

test("PL-05 a tap survives a restart, and a message is sent once however it was cut off", async () => {
  await tap("cart")
  await open(); await beat()
  assert.equal((await told()).length, 1)
  await open(); await beat()
  assert.equal((await told()).length, 1)
  // Cut off after it was written down and before it was sent.
  const file = path.join(loadProject(root).state, "requests/sheet/1/looks.json"), kept = JSON.parse(await fs.readFile(file, "utf8"))
  kept.sends.push({ seq: kept.sends[0].seq + 1, good: ["pay"], back: [], message: "Cut off" })
  await fs.writeFile(file, JSON.stringify(kept))
  await open(); await beat(); await open(); await beat()
  assert.deepEqual((await told()).map(c => /Cut off/.test(c.message)), [false, true])
})

test("PL-06 what nobody can confirm says so, and only a person looks again", async () => {
  await live({ mute: true })
  await tap("cart"); await wait(300); await server.pages.teller.beat()
  assert.equal((await looks()).cart.telling, "unconfirmed")
  await live()
  const before = (await told()).length, again = await tap("cart", "again")
  assert.equal(again.status, 200)
  assert.deepEqual([again.data.telling, (await told()).length - before], ["sent", 1])
  await tap("cart", "again")
  assert.equal((await told()).length - before, 1, "one that arrived is never repeated")
})

test("PL-07 everything looked at is in one list, in pages, and closed or canceled topics ask for nothing", async () => {
  await post(port, "/picks/sheet/answers", { round: 1, expectedSeq: 0, seq: 10, notes: { cart: "Wider" } })
  await post(port, "/picks/sheet/send", { round: 1, seq: 10, mode: "steer", stamp: (await get("sheet/data")).stamp })
  await wait(5); await tap("pay")
  const all = await get("_looked"), one = await get("_looked?limit=1"), two = await get("_looked?limit=1&before=" + encodeURIComponent(one.next))
  assert.deepEqual(all.rows.map(r => [r.id, r.title, r.question, r.name, r.how]), [["sheet", "The sheet", "pay", "Paying", "good"], ["sheet", "The sheet", "cart", "The cart", "comment"]])
  assert.deepEqual([one.rows[0].question, two.rows[0].question, two.next], ["pay", "cart", null])
  await tap("pay", "back")
  assert.equal((await row()).look, 1)
  await write({ ...await read(), done: true })
  assert.equal((await row()).look, 0)
  assert.equal((await tap("pay")).status, 409)
})
