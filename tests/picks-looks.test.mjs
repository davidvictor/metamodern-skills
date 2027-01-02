import assert from "node:assert/strict"
import fs from "node:fs/promises"
import { syncBuiltinESMExports } from "node:module"
import path from "node:path"
import test, { afterEach, beforeEach } from "node:test"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { driveAway } from "../metamodern-run-picks/scripts/lib/looks.mjs"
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
  for (const key of [...Object.keys(sandbox.env), "PICKS_LOOK_HOLD", "PICKS_LOST_AFTER", "PICKS_DRIVES"]) if (saved[key] === undefined) delete process.env[key]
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
  // The picture was replaced while they wrote. The comment is kept, and it's on the one the page showed.
  const prints = { cart: (await looks()).cart.print }
  await fs.writeFile(path.join(topic, "img/cart.svg"), svg("pink"))
  assert.equal((await save(14, 13, { notes: { cart: "Rounder" }, prints })).status, 200)
  const { cart } = await looks()
  assert.deepEqual([(await row()).look, cart.looked, cart.before.how, (await get("sheet/data")).answers.rounds[1].notes.cart], [2, null, "comment", "Rounder"])
  // Something that is no print of a picture is not believed.
  await save(15, 14, { notes: { cart: "Rounder still" }, prints: { cart: "1.?" } })
  await fs.writeFile(path.join(topic, "img/cart.svg"), svg("gold"))
  assert.equal((await row()).look, 2)
  await beat()
  assert.deepEqual(await told(), [])
})

test("PL-05 a tap survives a restart, and a message is sent once however it was cut off", async () => {
  await tap("cart")
  await open(); await beat()
  assert.equal((await told()).length, 1)
  await open(); await beat()
  assert.equal((await told()).length, 1)
  // Cut off after it was written down and before it was sent, once as it still is and once replaced since.
  const file = path.join(loadProject(root).state, "requests/sheet/1/looks.json")
  const cut = async () => { await tap("pay"); const { due, ...kept } = JSON.parse(await fs.readFile(file, "utf8")), { print } = (await read("answers")).looked.pay; kept.sends.push({ seq: kept.sends.at(-1).seq + 1, good: ["pay"], back: [], was: { pay: kept.told.pay ?? null }, message: "Cut off" }); kept.told.pay = print; server.close(); await fs.writeFile(file, JSON.stringify(kept)) }
  await cut(); await open(); await beat(); await open(); await beat()
  assert.equal((await told()).length, 2); assert.match((await told())[1].message, /Looks good: "Paying"/)
  await fs.writeFile(path.join(topic, "img/pay.svg"), svg("navy")); await cut()
  await fs.writeFile(path.join(topic, "img/pay.svg"), svg("gold")); await open(); await beat()
  assert.equal((await told()).length, 2, "nobody hears that a replaced picture looks good")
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

test("PL-08 a new version says so, with what changed, and an old comment still counts as having looked", async () => {
  assert.equal((await looks()).cart.before, null)
  await tap("cart"); const first = (await looks()).cart.looked.at
  await fs.writeFile(path.join(topic, "img/cart.svg"), svg("green"))
  const set = await read(); set.questions[0].changed = "The total is larger"; await write(set)
  const { looks: now, questions } = await get("sheet/data")
  assert.deepEqual([now.cart.looked, now.cart.before, questions.questions[0].changed], [null, { at: first, how: "good" }, "The total is larger"])
  // From before Picks kept what a comment was made on, and under another id.
  const again = { ...set, round: 2, questions: [{ ...set.questions[1], replacedBy: "pay2" }, { ...set.questions[1], id: "pay2", round: 2 }] }
  await fs.writeFile(path.join(topic, "answers.json"), JSON.stringify({ rounds: { 1: { seq: 1, savedAt: "2026-01-05T10:00:00Z", notes: { pay: "Smaller" } } } })); await write(again)
  const pay = (await looks()).pay2
  assert.deepEqual([pay.looked, pay.before], [null, { at: "2026-01-05T10:00:00Z", how: "comment" }])
  await write({ ...again, questions: [{ ...again.questions[1], changed: "x".repeat(200) }] })
  const { stdout } = await run(sandbox.env, root, "check", "sheet", "--file")
  assert.match(stdout, /"changed" says what is new in a look, in up to 160 characters/)
})

test("PL-09 the one clearing takes only what they dealt with, tells nobody, is never a liking, and can be undone", async () => {
  const late = new Date(Date.now() + 60_000), at = new Date().toISOString(), set = await read(), look = (id, more = {}) => ({ id, round: 1, kind: "look", title: id, items: [id], ...more })
  const make = async (name, questions, answers, time) => {
    const dir = path.join(root, "picks", name); await fs.mkdir(path.join(dir, "img"), { recursive: true })
    await fs.writeFile(path.join(dir, "img/a.svg"), svg("red")); await fs.writeFile(path.join(dir, "questions.json"), JSON.stringify({ title: name, round: 1, waiting: [], questions }))
    if (answers) await fs.writeFile(path.join(dir, "answers.json"), JSON.stringify({ rounds: { 1: { seq: 1, savedAt: at, ...answers } } }))
    if (time) await fs.utimes(path.join(dir, "questions.json"), time, time)
  }, ask = set.questions[2], old = new Date(Date.now() - 3600_000)
  // Sent for real, so Picks kept what was on the page. Then a thing is added, and another gets a new picture.
  await fs.utimes(path.join(topic, "img/cart.svg"), old, old); await fs.utimes(path.join(topic, "img/pay.svg"), old, old)
  await post(port, "/picks/sheet/answers", { round: 1, expectedSeq: 0, seq: 10, picks: { color: "a" } })
  await post(port, "/picks/sheet/send", { round: 1, seq: 10, stamp: (await get("sheet/data")).stamp, mode: "steer" }); await server.pages.delivery.settled()
  await fs.utimes(path.join(topic, "img/pay.svg"), late, late)
  await write({ ...set, questions: [...set.questions, look("added")] })
  await make("said", [look("one"), ask], { notes: { one: "Larger" } }, late)
  await make("before", [look("two"), ask], { picks: { color: "a" } }, old)
  await make("unsure", [look("three"), ask], { picks: { color: "a" } }, late)
  await make("untouched", [look("four"), ask])
  const left = async () => Object.fromEntries((await get("_home")).rows.map(r => [r.id, r.look])), all = { sheet: 3, said: 1, before: 1, unsure: 1, untouched: 1 }
  assert.deepEqual(await left(), all)
  const files = async () => JSON.stringify(await Promise.all(Object.keys(all).map(n => fs.readFile(path.join(root, "picks", n, "answers.json"), "utf8").catch(() => null)))), was = await files(), messages = (await told()).length
  // An answer alone doesn't show they saw it: another app may not have shown it.
  const careful = await run(sandbox.env, root, "clear-looks")
  assert.match(careful.stdout, /Would clear 1 finished thing in 1 topic\./); assert.match(careful.stdout, /one: commented on/); assert.match(careful.stdout, /--answered-here only when you know/)
  for (const line of [/The cart: unsure: there when they answered/, /two: unsure: there when they answered/]) assert.match(careful.stdout, line)
  const shown = await run(sandbox.env, root, "clear-looks", "--answered-here")
  assert.match(shown.stdout, /Would clear 3 finished things in 3 topics\./); assert.match(shown.stdout, /4 left to look at in 3 topics\./); assert.match(shown.stdout, /1 of those stay because Picks can't tell/)
  for (const line of [/added: added after the answer/, /Paying: its picture was saved after the answer/, /four: nothing answered/, /three: unsure/]) assert.match(shown.stdout, line)
  assert.equal(await files(), was, "showing it changes nothing")
  const wrote = await run(sandbox.env, root, "clear-looks", "--answered-here", "--write"), list = /--undo="([^"]+)"/.exec(wrote.stdout)[1]
  assert.deepEqual(await left(), { sheet: 2, said: 0, before: 0, unsure: 1, untouched: 1 })
  const { rows } = await get("_looked"), one = rows.find(r => r.question === "one"), cart = await looks()
  assert.deepEqual([rows.map(r => r.how), one.words, cart.cart.looked.how, cart.cart.telling], [["cleared", "cleared", "cleared"], ["Larger"], "cleared", null])
  assert.ok(Date.now() - Date.parse(one.at) < 60_000, "with the date it was cleared")
  await beat(); assert.equal((await told()).length, messages, "nobody was told")
  const record = await run(mine, root, "record", "sheet", "--seq=10", "--no-log")
  assert.equal(record.code, 0, record.stderr); assert.doesNotMatch(record.stdout + await fs.readFile(path.join(topic, "picks.md"), "utf8"), /looks good/i)
  // One put back by hand, and one really liked since, are both left alone by the undo.
  assert.equal((await tap("cart", "back")).data.sent, false); assert.equal((await left()).sheet, 3)
  await tap("cart"); await beat(); assert.equal((await told()).length, messages + 1)
  const undone = await run(sandbox.env, root, "clear-looks", "--undo=" + list)
  assert.match(undone.stdout, /Put back 2\. Nobody was told/)
  assert.deepEqual(await left(), { ...all, sheet: 2 }); assert.equal((await looks()).cart.looked.how, "good")
  assert.match((await run(mine, root, "record", "sheet", "--seq=10", "--no-log")).stdout, /Looks good, which is a look and never a go: The cart/)
  assert.match(await fs.readFile(path.join(topic, "picks.md"), "utf8"), /The cart:\*\* looks good/)
  // Replaced since, so it isn't what they liked any more.
  await fs.writeFile(path.join(topic, "img/cart.svg"), svg("green"))
  const later = await run(mine, root, "record", "sheet", "--seq=10", "--no-log")
  assert.equal(later.code, 0, later.stderr); assert.doesNotMatch(later.stdout + await fs.readFile(path.join(topic, "picks.md"), "utf8"), /looks good/i)
})

const answer = (seq, before, body = { picks: { color: "a" } }) => post(port, "/picks/sheet/answers", { round: 1, expectedSeq: before, seq, ...body })
const prints = async () => Object.fromEntries(Object.entries(await looks()).map(([id, l]) => [id, l.print]))
const sendIt = async (seq, more = {}) => { const reply = await post(port, "/picks/sheet/send", { round: 1, seq, stamp: (await get("sheet/data")).stamp, mode: "steer", prints: await prints(), ...more }); await server.pages.delivery.settled(); return reply }

test("PL-10 finished work leaves the list with the answer it was beside, never as liked, and nobody hears more than the answer", async () => {
  await answer(10, 0); assert.equal((await row()).look, 2, "a saved draft clears nothing")
  assert.equal((await sendIt(10)).status, 200)
  const { cart, pay } = await looks(), rows = (await get("_looked")).rows
  assert.deepEqual([(await row()).look, cart.looked.how, pay.looked.how, cart.telling, cart.before], [0, "answered", "answered", null, null])
  assert.deepEqual(rows.map(r => r.how), ["answered", "answered"]); assert.ok(Date.now() - Date.parse(cart.looked.at) < 60_000)
  const sent = (await told()).length; await beat(); assert.equal((await told()).length, sent)
  const record = await run(mine, root, "record", "sheet", "--seq=10", "--no-log")
  assert.equal(record.code, 0, record.stderr); assert.doesNotMatch(record.stdout + await fs.readFile(path.join(topic, "picks.md"), "utf8"), /looks good/i)
  // A new picture brings it back, and it is not called a new version of something they looked at.
  await fs.writeFile(path.join(topic, "img/cart.svg"), svg("green"))
  assert.deepEqual([(await row()).look, (await row()).lookAgain, (await looks()).cart.before], [1, 0, null])
  // Put back by hand, silently. Changing the answer leaves the rest off, and a repeat of the same send takes nothing back.
  assert.equal((await tap("pay", "back")).data.sent, false); assert.equal((await row()).look, 2)
  await sendIt(10, { mode: "again" }); assert.equal((await row()).look, 2)
  // Put back on purpose, so a changed answer doesn't take it again, and neither does the clearing. A new picture starts fresh.
  await answer(20, 10, { picks: { color: "b" } }); await sendIt(20)
  assert.deepEqual([(await looks()).cart.looked.how, (await looks()).pay.looked, (await row()).look], ["answered", null, 1])
  assert.match((await run(sandbox.env, root, "clear-looks")).stdout, /Paying: put back by hand/)
  await fs.writeFile(path.join(topic, "img/pay.svg"), svg("navy")); await answer(30, 20); await sendIt(30)
  assert.equal((await looks()).pay.looked.how, "answered")
  await beat(); assert.equal((await told()).filter(c => /looked at finished/.test(c.message)).length, 0)
})

test("PL-18 a send whose save fails sends nothing, and the next try does all of it", async () => {
  await answer(10, 0); const real = fs.rename; let failed = 0
  fs.rename = async (from, to) => { if (String(to).endsWith("sheet/answers.json") && !failed++) throw Object.assign(Error("No space"), { code: "ENOSPC" }); return real(from, to) }
  syncBuiltinESMExports()
  try { assert.equal((await sendIt(10)).status, 500) } finally { fs.rename = real; syncBuiltinESMExports() }
  assert.deepEqual([failed, (await told()).length, (await row()).look], [1, 0, 2])
  assert.equal((await sendIt(10)).status, 200)
  assert.deepEqual([(await told()).length, (await row()).look, (await looks()).pay.looked.how], [1, 0, "answered"])
})

test("PL-16 only what was on the page goes with an answer, as it was, and only with an answer", async () => {
  // Only finished work in it was commented on: no question was answered.
  await answer(10, 0, { notes: { cart: "Wider" } }); await sendIt(10)
  assert.deepEqual([(await looks()).cart.looked.how, (await looks()).pay.looked], ["comment", null])
  // A page that doesn't say what it showed marks nothing.
  await answer(20, 10); await sendIt(20, { prints: undefined }); assert.equal((await looks()).pay.looked, null)
  // Replaced after the page showed it, and one more added since. An own look stays its own.
  const { pay } = await prints(), set = await read(); await tap("cart")
  await write({ ...set, questions: [...set.questions, { id: "more", round: 1, kind: "look", title: "More", items: ["x"] }] }); await fs.writeFile(path.join(topic, "img/pay.svg"), svg("navy"))
  await answer(30, 20, { picks: { color: "b" } }); await sendIt(30, { prints: { cart: (await prints()).cart, pay } })
  const now = await looks(); assert.deepEqual([now.cart.looked.how, now.pay.looked, now.more.looked], ["good", null, null])
})

test("PL-17 an answer nobody can confirm still takes them off, an older liking is kept under it, and rows say what was seen before", async () => {
  await tap("cart"); await beat(); const liked = (await read("answers")).looked.cart
  await fs.writeFile(path.join(topic, "img/cart.svg"), svg("green"))
  assert.deepEqual([(await row()).look, (await row()).lookAgain, (await looks()).cart.before.how], [2, 1, "good"])
  await live({ mute: true }); await answer(10, 0); await sendIt(10); await live()
  assert.equal((await get("sheet/data")).recipient.delivery, "unconfirmed")
  assert.deepEqual([(await row()).look, (await row()).lookAgain, (await looks()).cart.looked.how], [0, 0, "answered"])
  const before = (await told()).length; await tap("cart", "back"); await tap("pay", "back"); await beat()
  assert.deepEqual([(await read("answers")).looked.cart.was, (await row()).lookAgain, (await told()).length], [liked, 1, before], "what they liked before is still known, and it is no news")
  // Liked, told, taken back, and an answer sent before that was told: they hear of it all the same.
  await tap("pay"); await beat(); await tap("pay", "back"); await answer(20, 10, { picks: { color: "b" } }); await sendIt(20); await beat()
  assert.match((await told()).map(c => c.message).filter(m => /looked at finished/.test(m)).at(-1), /took "Looks good" back: "Paying"/); assert.equal((await looks()).pay.looked, null, "taken back on purpose, so it stays")
  // An open page hears of a replaced picture.
  const { shown } = await get("sheet/stamp"); assert.equal((await get("sheet/data")).shown, shown)
  await fs.writeFile(path.join(topic, "img/cart.svg"), svg("orange")); assert.notEqual((await get("sheet/stamp")).shown, shown)
})

test("PL-11 news that still waits is replaced, so what they said last is what arrives last", async () => {
  // A conversation in the middle of something, so messages wait for it.
  await live({ claude: [{ sessionId: ME, name: "shop", status: "busy", pid: 1 }] })
  const waiting = () => fs.readdir(path.join(sandbox.env.PICKS_HOME, "inbox")).then(all => all.length, () => 0), soon = async () => { await wait(300); await server.pages.teller.beat() }
  await tap("cart"); await tap("pay"); await soon()
  assert.deepEqual([await waiting(), (await looks()).cart.telling], [1, "waiting"])
  await tap("cart", "back"); await soon()
  assert.equal(await waiting(), 1, "one message, with what holds now")
  await live(); await beat()
  const all = await told()
  assert.equal(all.length, 1); assert.match(all[0].message, /Looks good: "Paying"\./); assert.doesNotMatch(all[0].message, /The cart/)
  // Everything taken back before it went: nobody hears of it.
  await live({ claude: [{ sessionId: ME, name: "shop", status: "busy", pid: 1 }] })
  await tap("cart"); await soon(); assert.equal(await waiting(), 1)
  await tap("cart", "back"); await soon(); assert.equal(await waiting(), 0)
  await open(); await live(); await beat()
  assert.equal((await told()).length, 1, "also after a restart")
})

test("PL-12 looking again for a message repeats only what still holds, and one that could not be handed over is tried again", async () => {
  await live({ mute: true })
  await tap("cart"); await tap("pay"); await wait(300); await server.pages.teller.beat()
  assert.equal((await looks()).pay.telling, "unconfirmed")
  await live(); await tap("cart", "back"); await wait(300); await server.pages.teller.beat()
  const before = await told(); assert.match(before.at(-1).message, /Open again.*The cart/)
  assert.equal((await looks()).pay.telling, "unconfirmed")
  assert.equal((await tap("pay", "again")).data.telling, "sent")
  const after = await told()
  assert.equal(after.length, before.length + 1); assert.match(after.at(-1).message, /Looks good: "Paying"\./); assert.doesNotMatch(after.at(-1).message, /The cart/)
  await beat(); assert.equal((await told()).length, after.length, "the old one is never sent again")
  // The folder can't be written for a moment.
  await tap("cart"); await wait(300)
  const real = fs.writeFile; let failed = 0
  fs.writeFile = async (to, ...rest) => { if (String(to).endsWith(".pending") && !failed++) throw Object.assign(Error("No space"), { code: "ENOSPC" }); return real(to, ...rest) }
  syncBuiltinESMExports()
  try { await server.pages.teller.beat() } finally { fs.writeFile = real; syncBuiltinESMExports() }
  assert.deepEqual([failed, (await told()).length], [1, after.length])
  await server.pages.teller.beat(Date.now() + 10_000)
  await beat(); assert.match((await told()).at(-1).message, /Looks good: "The cart"\./)
})

test("PL-13 a comment on an older picture clears nothing, and undoing the clearing brings an older mark back", async () => {
  const old = new Date(Date.now() - 3600_000)
  await post(port, "/picks/sheet/answers", { round: 1, expectedSeq: 0, seq: 10, picks: { color: "a" }, notes: { cart: "Wider" } })
  await tap("pay"); const mark = (await read("answers")).looked.pay
  await fs.writeFile(path.join(topic, "img/cart.svg"), svg("green")); await fs.writeFile(path.join(topic, "img/pay.svg"), svg("navy")); await fs.utimes(path.join(topic, "img/pay.svg"), old, old)
  await post(port, "/picks/sheet/send", { round: 1, seq: 10, stamp: (await get("sheet/data")).stamp, mode: "steer" }); await server.pages.delivery.settled()
  const { stdout } = await run(sandbox.env, root, "clear-looks", "--answered-here", "--write"), list = /--undo="([^"]+)"/.exec(stdout)[1]
  assert.match(stdout, /The cart: changed since their comment/)
  assert.deepEqual([(await looks()).cart.looked, (await looks()).pay.looked.how], [null, "cleared"])
  await run(sandbox.env, root, "clear-looks", "--undo=" + list)
  assert.deepEqual((await read("answers")).looked.pay, mark)
  assert.equal((await looks()).pay.before.how, "good")
  // Replaced while they wrote, so the new picture is older than the answer and still not the one they meant.
  const { print } = (await looks()).cart, rounds = (await read("answers")).rounds
  await fs.writeFile(path.join(topic, "img/cart.svg"), svg("gold")); await fs.utimes(path.join(topic, "img/cart.svg"), old, old)
  await post(port, "/picks/sheet/answers", { round: 1, expectedSeq: rounds[1].seq, seq: 20, picks: { color: "a" }, notes: { cart: "Wider still" }, prints: { cart: print } })
  await post(port, "/picks/sheet/send", { round: 1, seq: 20, stamp: (await get("sheet/data")).stamp, mode: "steer" }); await server.pages.delivery.settled()
  assert.match((await run(sandbox.env, root, "clear-looks")).stdout, /The cart: changed since their comment/)
})

test("PL-14 a picture replaced before the message goes is never told as liked", async () => {
  await tap("cart"); await tap("pay")
  await fs.writeFile(path.join(topic, "img/cart.svg"), svg("green")); await beat()
  const all = await told()
  assert.equal(all.length, 1); assert.match(all[0].message, /Looks good: "Paying"\. That is about what the page showed at .+ \d+:\d+ [AP]M\./); assert.doesNotMatch(all[0].message, /The cart/)
  assert.deepEqual([(await row()).look, (await looks()).cart.looked, (await looks()).cart.telling], [1, null, null])
  await tap("cart"); await beat()
  assert.match((await told()).at(-1).message, /Looks good: "The cart"\./)
  // The same when the only thing tapped was replaced: nobody hears anything.
  await tap("pay", "back"); await beat(); const before = (await told()).length
  await tap("pay"); await fs.writeFile(path.join(topic, "img/pay.svg"), svg("navy")); await beat()
  assert.equal((await told()).length, before)
})

test("PL-15 a picture that can't be read never stands for every later one, and a clearing never reads as taking something back", async () => {
  const cart = path.join(topic, "img/cart.svg"), away = cart + ".away", { print } = (await looks()).cart
  await fs.rename(cart, away)
  assert.equal((await tap("cart", "good", { print: "1.?" })).status, 409, "nobody saw it")
  assert.equal((await tap("cart", "good", { print })).status, 200)
  await post(port, "/picks/sheet/answers", { round: 1, expectedSeq: 0, seq: 10, picks: { color: "a" }, notes: { cart: "Wider" } })
  assert.deepEqual([(await read("answers")).looked.cart.print, (await get("sheet/data")).answers.rounds[1].prints], [print, undefined])
  assert.match((await run(sandbox.env, root, "clear-looks")).stdout, /Would clear 0/)
  await fs.rename(away, cart); assert.equal((await row()).look, 1)
  await beat(); const before = (await told()).length
  await fs.writeFile(cart, svg("green")); assert.equal((await row()).look, 2)
  // Liked before, replaced, then cleared. Another tap in the topic goes out, and says nothing about the cleared one.
  // As version 0.10.0 saved it.
  const data = await read("answers"); data.looked.cart = { print: (await looks()).cart.print, at: new Date().toISOString(), how: "cleared" };
  await fs.writeFile(path.join(topic, "answers.json"), JSON.stringify(data))
  await tap("pay"); await beat()
  const all = await told()
  assert.equal(all.length, before + 1); assert.match(all.at(-1).message, /Paying/); assert.doesNotMatch(all.at(-1).message, /The cart|Open again/)
  assert.equal((await looks()).cart.telling, null)
  // Covered by an answer, put back, and cleared again: what 0.10.0 didn't write down stays unknown.
  const news = async () => (await told()).filter(c => /took "Looks good" back/.test(c.message)).length, none = await news()
  await fs.writeFile(cart, svg("gold")); await answer(20, 10, { picks: { color: "b" } }); await sendIt(20); assert.equal((await looks()).cart.looked.how, "answered")
  await tap("cart", "back"); assert.equal((await read("answers")).looked.cart.was.how, "unknown")
  await tap("pay", "back"); await tap("pay"); await beat(); assert.equal(await news(), none)
  // Taken back just before a clearing of today's version: that is still news.
  await tap("pay", "back"); const now = await read("answers"); now.looked.pay = { ...now.looked.pay, how: "cleared", was: null }; await fs.writeFile(path.join(topic, "answers.json"), JSON.stringify(now)); await beat()
  assert.match((await told()).at(-1).message, /took "Looks good" back: "Paying"/)
})

const away = (to, ids, more = {}) => looks().then(async l => post(port, "/picks/sheet/looked", { to, round: 1, stamp: (await get("sheet/data")).stamp, prints: Object.fromEntries(ids.map(id => [id, l[id]?.print ?? "1.none"])), ...more }))

test("PL-19 finished work can be taken off the list for good, one or all, as removed and never as liked, and nobody hears of it", async () => {
  const one = await post(port, "/picks/sheet/looked", { to: "removed", round: 1, question: "cart", print: (await looks()).cart.print })
  assert.deepEqual([one.status, one.data.done, one.data.changed, one.data.looks.cart.looked.how, one.data.looks.cart.telling, (await row()).look], [200, ["cart"], [], "removed", null, 1])
  assert.deepEqual((await get("_looked")).rows.map(r => [r.question, r.how]), [["cart", "removed"]])
  // Again changes nothing, and neither does something they liked: that is off the list already.
  await tap("pay"); await beat(); const told1 = (await told()).length, files = await fs.readFile(path.join(topic, "answers.json"), "utf8")
  assert.deepEqual((await away("removed", ["cart", "pay"])).data.done, []); assert.equal(await fs.readFile(path.join(topic, "answers.json"), "utf8"), files)
  // Back on the list, by themselves or together.
  assert.deepEqual((await away("back", ["cart", "pay"])).data.done, ["cart"]); assert.deepEqual([(await row()).look, (await looks()).pay.looked.how], [1, "good"])
  assert.equal((await away("removed", ["cart"])).data.looks.cart.looked.how, "removed"); assert.equal((await tap("cart", "back")).data.looked, null)
  // A new version comes up again, is not called one they looked at, and the old print removes nothing.
  await away("removed", ["cart"]); const old = (await looks()).cart.print; await fs.writeFile(path.join(topic, "img/cart.svg"), svg("green"))
  assert.deepEqual([(await row()).look, (await row()).lookAgain, (await looks()).cart.before], [1, 0, null])
  const late = await away("removed", [], { prints: { cart: old, nobody: "1.x" } }); assert.deepEqual([late.status, late.data.saved, late.data.changed], [409, false, ["cart", "nobody"]])
  // What they liked before stays said under it, and an answer from before still can't read as a liking.
  await fs.writeFile(path.join(topic, "img/pay.svg"), svg("navy")); assert.deepEqual((await away("removed", ["cart", "pay"])).data.done, ["cart", "pay"]); assert.equal((await looks()).pay.before.how, "good")
  for (const bad of [{ prints: {} }, { prints: "x" }, { prints: { cart: 1 } }, { prints: { cart: old }, to: "good" }]) assert.equal((await away("removed", ["cart"], bad)).status, 400, JSON.stringify(bad))
  // The page couldn't show it, so nobody saw it, also when it can be read by now.
  await away("back", ["cart"]); const unseen = await away("removed", [], { prints: { cart: (await looks()).cart.print.replace(/\..*/, ".?") } }); assert.deepEqual([unseen.status, unseen.data.changed], [409, ["cart"]]); await away("removed", ["cart"])
  // A comment they wrote and never sent has taken it off already, so it is not removed over their words.
  await fs.writeFile(path.join(topic, "img/pay.svg"), svg("plum")); const { print } = (await looks()).pay; await answer(10, 0, { notes: { pay: "Smaller" }, prints: { pay: print } })
  const wrote = await away("removed", [], { prints: { pay: print } }); assert.deepEqual([wrote.status, wrote.data.done, wrote.data.looks.pay.looked.how], [200, [], "comment"])
  assert.equal((await away("removed", ["cart"], { round: 2 })).status, 409); await beat(); assert.equal((await told()).length, told1, "nobody was told")
  const record = await run(mine, root, "record", "sheet", "--no-log"); assert.doesNotMatch(record.stdout, /looks good/i)
})

test("PL-20 letting go of an unsent answer leaves unseen finished work on the list, and never takes away what was written meanwhile", async () => {
  const cancel = more => post(port, "/picks/sheet/cancel", { round: 1, to: "canceled", ...more })
  await answer(10, 0); const { stamp } = await get("sheet/data")
  await answer(20, 10, { picks: { color: "a" }, notes: { color: "Just now" } })
  for (const old of [{ expectedSeq: 10 }, { stamp: "1:1" }, { expectedCanceled: "color=x" }]) assert.equal((await cancel(old)).status, 409, JSON.stringify(old))
  assert.equal((await read("answers").catch(() => ({}))).canceled, undefined); assert.equal((await get("sheet/data")).answers.rounds[1].notes.color, "Just now")
  const gone = await cancel({ expectedSeq: 20, stamp, expectedCanceled: "" }); assert.equal(gone.status, 200); assert.deepEqual([(await row()).open, (await row()).look], [0, 2])
  const seen = await tap("pay", "good", { expectedCanceled: undefined }); assert.deepEqual([seen.status, seen.data.message], [200, undefined]); assert.equal((await row()).look, 1)
  // One let go of before this was so stays gone.
  const data = await read("answers"); for (const key of Object.keys(data.canceled)) data.canceled[key] = "2026-12-30T04:00:00.000Z"; await fs.writeFile(path.join(topic, "answers.json"), JSON.stringify(data)); assert.equal((await row()).look, 0)
})

test("PL-21 finished work whose picture is missing can go, never as liked, and is back once a picture shows", async () => {
  const cart = path.join(topic, "img/cart.svg"), kept = cart + ".away", open = async () => (await run(sandbox.env, root, "open")).stdout
  assert.doesNotMatch(await open(), /picture of them is missing/)
  await fs.rename(cart, kept); assert.match(await open(), /still wait for Sam and a picture of them is missing[^]*The cart \(sheet\): img\/cart\.svg/)
  const { print } = (await looks()).cart; assert.equal(print, "1.?"); assert.equal((await tap("cart", "good", { print })).status, 409)
  const gone = await away("removed", ["cart"]); assert.deepEqual([gone.status, gone.data.done, gone.data.looks.cart.looked.how, (await row()).look], [200, ["cart"], "removed", 1])
  const [listed] = (await get("_looked")).rows; assert.deepEqual([listed.how, listed.print, listed.opens], ["removed", undefined, undefined]); assert.doesNotMatch(await open(), /The cart/)
  // Undo, and again.
  assert.deepEqual((await away("back", ["cart"])).data.done, ["cart"]); assert.deepEqual([(await row()).look, (await row()).missing], [1, 1]); assert.deepEqual((await away("removed", ["cart"])).data.done, ["cart"])
  // The old picture or another one: either way it is shown again, and it was never looked at.
  await fs.rename(kept, cart); assert.deepEqual([(await row()).look, (await row()).lookAgain, (await looks()).cart.looked, (await looks()).cart.before], [2, 0, null, null])
  await fs.rename(cart, kept); assert.equal((await row()).look, 1); await fs.writeFile(cart, svg("green")); assert.equal((await row()).look, 2)
  // Gone when they saw it, there by now: nobody has seen this one, so it stays.
  assert.deepEqual((await away("removed", [], { prints: { cart: "1.?" } })).data.changed, ["cart"])
  // Seen, and gone since: it was the one they saw, and only that one stays off.
  const { print: seen } = (await looks()).cart; await fs.rm(cart); assert.deepEqual((await away("removed", [], { prints: { cart: seen } })).data.done, ["cart"])
  await fs.writeFile(cart, svg("green")); assert.equal((await row()).look, 1); await fs.writeFile(cart, svg("navy")); assert.equal((await row()).look, 2)
  await beat(); assert.equal((await told()).length, 0, "nobody was told")
})

test("PL-22 finished work with a missing picture is off the list, counts as nothing, and is back by itself", async () => {
  const cart = path.join(topic, "img/cart.svg"), pay = path.join(topic, "img/pay.svg"), kept = cart + ".away", list = async () => { const { look, lookAgain, missing } = await row(); return [look, lookAgain, missing] }, stamp = async () => (await get("sheet/stamp")).missing
  assert.deepEqual([await list(), await stamp(), "missing" in (await looks()).cart], [[2, 0, undefined], "", false])
  await fs.rename(cart, kept); const one = (await looks()).cart
  assert.deepEqual([await list(), await stamp(), one.missing, one.looked, one.before, (await looks()).pay.missing], [[1, 0, 1], "cart", true, null, null, undefined])
  // Another one in its place: the count is the same, and the stamp is not.
  await fs.rename(pay, pay + ".away"); await fs.rename(kept, cart); assert.deepEqual([await list(), await stamp()], [[1, 0, 1], "pay"])
  // None left to look at: the zero is said.
  await fs.rename(cart, kept); assert.deepEqual([await list(), await stamp(), (await row()).needs], [[0, 0, 2], "cart,pay", 1])
  assert.equal((await get("_list"))[0].missing, 2)
  // An answer beside it takes nothing along, and a missing picture never keeps a question away.
  await write({ ...await read(), questions: (await read()).questions.map(q => (q.id === "color" ? { ...q, pictures: [{ img: "img/none.svg" }] } : q)) })
  assert.deepEqual([(await row()).open, (await row()).missing], [1, 2]); const all = await looks()
  await answer(10, 0, { picks: { color: "a" }, prints: { cart: all.cart.print, pay: all.pay.print } }); await sendIt(10); assert.equal((await read("answers")).looked, undefined)
  await fs.rename(kept, cart); await fs.rename(pay + ".away", pay); assert.deepEqual([await list(), await stamp(), (await looks()).cart.looked], [[2, 0, undefined], "", null])
  // One they liked before it went missing is dealt with. A finished topic asks for nothing.
  await tap("cart"); await fs.rename(cart, kept); assert.deepEqual([await list(), await stamp(), (await looks()).cart.missing], [[1, 0, undefined], "", undefined])
  await fs.rm(pay); await write({ ...await read(), done: true }); assert.deepEqual(await list(), [0, 0, undefined])
})

test("PL-23 the conversation hears once that a picture is missing, after a while, and not for a moment or a sleep", async () => {
  process.env.PICKS_LOST_AFTER = "600000"; const min = 60_000, cart = path.join(topic, "img/cart.svg"), kept = cart + ".away", t0 = Date.now()
  const at = async m => { await server.pages.teller.beat(t0 + m * min); await server.pages.delivery.settled(); return (await told()).length }
  assert.equal(await at(0), 0); await fs.rename(cart, kept)
  for (const m of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) assert.equal(await at(m), 0, "minute " + m)
  // Back for a moment: it starts over.
  await fs.rename(kept, cart); await at(11); await fs.rename(cart, kept); for (let m = 12; m < 20; m++) assert.equal(await at(m), 0)
  // The computer slept: that is no time anybody watched.
  assert.equal(await at(200), 0); for (let m = 201; m < 210; m++) assert.equal(await at(m), 0)
  assert.equal(await at(210), 1); const [{ message }] = await told()
  assert.match(message, /Sam can't see finished work you showed in "The sheet".*"The cart" \(img\/cart\.svg\).*no answer and no "Looks good".*once/); assert.doesNotMatch(message, /Paying|approve/)
  // Never again for it, also after a restart and when it comes and goes. Another one is news.
  for (let m = 211; m < 226; m++) await at(m); await fs.rename(kept, cart); await at(226); await fs.rename(cart, kept); await open(); for (let m = 227; m < 242; m++) await at(m); assert.equal((await told()).length, 1)
  await fs.rm(path.join(topic, "img/pay.svg")); for (let m = 242; m < 254; m++) await at(m); const all = await told(); assert.equal(all.length, 2); assert.match(all[1].message, /Paying/); assert.doesNotMatch(all[1].message, /The cart/)
  // A tap on the way isn't lost by it, and the page never says the message is about a look.
  assert.equal((await looks()).cart.telling, null)
})

test("PL-24 a drive that isn't connected keeps its pictures off the list and tells nobody, and a file gone from one that is there is told", async () => {
  process.env.PICKS_LOST_AFTER = "600000"; const drives = path.join(sandbox.home, "drives"), drive = path.join(drives, "Work"), t0 = Date.now(); process.env.PICKS_DRIVES = drives
  await fs.mkdir(path.join(drive, "shots"), { recursive: true }); await fs.writeFile(path.join(drive, "shots/cart.svg"), svg("teal")); await fs.writeFile(path.join(drive, "shots/pay.svg"), svg("navy"))
  // One is a link to the file, the other goes through a linked folder. Both ways are used.
  const cart = path.join(topic, "img/cart.svg"); await fs.rm(cart); await fs.symlink(path.join(drive, "shots/cart.svg"), cart)
  await fs.symlink(path.join(drive, "shots"), path.join(topic, "far")); await write({ ...await read(), questions: (await read()).questions.map(q => (q.id === "pay" ? { ...q, pictures: [{ img: "far/pay.svg" }] } : q)) })
  const list = async () => { const { look, missing } = await row(); return [look, missing] }, from = async (a, b) => { for (let m = a; m < b; m++) await server.pages.teller.beat(t0 + m * 60_000); await server.pages.delivery.settled(); return (await told()).length }
  const written = async () => { try { return JSON.parse(await fs.readFile(path.join(loadProject(root).state, "requests/sheet/1/looks.json"), "utf8")).lost } catch { return undefined } }
  assert.deepEqual([await list(), await driveAway(cart)], [[2, undefined], false])
  await fs.rename(drive, drive + " unplugged"); assert.deepEqual([await list(), await driveAway(cart), await driveAway(path.join(topic, "far/pay.svg"))], [[0, 2], true, true])
  assert.equal(await from(1, 90), 0); assert.equal(await written(), undefined, "nothing is used up")
  // Connected again with one file gone: that one is told, after its own ten minutes, and only that one.
  await fs.rename(drive + " unplugged", drive); await fs.rm(path.join(drive, "shots/cart.svg")); assert.deepEqual([await list(), await driveAway(cart)], [[1, 1], false])
  assert.equal(await from(90, 100), 0); assert.equal(await from(100, 102), 1); const [{ message }] = await told(); assert.match(message, /"The cart" \(img\/cart\.svg\)/); assert.doesNotMatch(message, /Paying/)
  // A plain file, a folder that is gone and a link in a circle are no drive.
  await fs.symlink(path.join(topic, "round"), path.join(topic, "round")); for (const f of ["img/none.svg", "nowhere/a.svg", "round/a.svg"]) assert.equal(await driveAway(path.join(topic, f)), false, f)
})

test("PL-25 a missing picture is told once whatever is tapped after it, and one that could not be handed over goes later", async () => {
  process.env.PICKS_LOST_AFTER = "600000"; const t0 = Date.now(), lost = async () => (await told()).filter(c => /can't see finished work/.test(c.message)).length
  const from = async (a, b) => { for (let m = a; m < b; m++) await server.pages.teller.beat(t0 + m * 60_000); await server.pages.delivery.settled(); return lost() }
  await fs.rm(path.join(topic, "img/cart.svg")); const { delivery } = server.pages, { tell } = delivery; let tries = 0
  delivery.tell = async () => { tries++; throw Error("no room") }; assert.equal(await from(1, 14), 0); assert.ok(tries >= 2, "it tries again by itself"); delivery.tell = tell
  assert.equal(await from(14, 16), 1)
  // A tap on something else rewrites the same file.
  await tap("pay"); await wait(300); assert.equal(await from(16, 30), 1); assert.equal((await told()).length, 2); await tap("pay", "back"); await wait(300); assert.equal(await from(30, 45), 1)
  // Written down and cut off before it went: the next server sends it, once.
  await fs.rm(path.join(topic, "img/pay.svg")); server.pages.delivery.tell = async () => { throw Error("cut off") }; await from(45, 58); await open(); assert.equal(await from(58, 60), 2); await open(); assert.equal(await from(60, 75), 2)
})

test("PL-26 whether a drive is away is read right on other systems and when a drive won't answer", async () => {
  for (const f of ["/Volumes/No Such Drive/a.png", "/media/someone/No Such Drive/a.png", "/run/media/someone/No Such Drive/a.png", "/mnt/no-such-drive/a.png"]) assert.equal(await driveAway(f), true, f)
  assert.equal(await driveAway(path.join(topic, "img/none.svg")), false)
  if (process.getuid?.() === 0) return
  const drives = path.join(sandbox.home, "drives"), shut = path.join(drives, "Work/shut"); process.env.PICKS_DRIVES = drives; await fs.mkdir(shut, { recursive: true }); await fs.writeFile(path.join(shut, "a.svg"), svg("red")); await fs.writeFile(path.join(drives, "Work/b.svg"), svg("red"))
  // It is there and won't give the file out: nothing is lost. One that opens is not away.
  await fs.chmod(path.join(drives, "Work/b.svg"), 0); await fs.chmod(shut, 0)
  try { assert.deepEqual([await driveAway(path.join(shut, "a.svg")), await driveAway(path.join(drives, "Work/b.svg")), await driveAway(path.join(drives, "Work/gone.svg"))], [true, true, false]) } finally { await fs.chmod(shut, 0o700) }
  assert.equal(await driveAway(path.join(shut, "a.svg")), false)
})

const cart = (text, x = 0.5) => ({ picture: "img/cart.svg", kind: "point", x, y: 0.5, of: [10, 10], text }), notes = text => ({ notes: { cart: text } }), round = async () => (await read("answers")).rounds[1]
const save = async (seq, before, data) => { const r = await post(port, "/picks/sheet/answers", { round: 1, expectedSeq: before, seq, ...data }); assert.equal(r.status, 200, JSON.stringify(r.data)) }
const sends = async seq => { const r = await post(port, "/picks/sheet/send", { round: 1, seq, mode: "steer", stamp: (await get("sheet/data")).stamp }); await server.pages.delivery.settled(); return r.data.delivery }
const both = async (seq, before, data) => { await save(seq, before, data); assert.ok(await sends(seq)) }, earlier = async () => ((await round()).sentIn?.cart?.earlier ?? []).map(s => [s.seq, s.notes.cart ?? null, s.marks.map(m => m.text)])

test("PL-27 a second comment on finished work doesn't take the first one's place, and the agent can record each", async () => {
  const data = await get("sheet/data"), stamp = data.pictures["img/cart.svg"], print = data.looks.cart.print; assert.equal(data.keepsReplaced, true)
  await both(10, 0, { ...notes("Make it calmer"), marks: { cart: [{ ...cart("This line"), stamp }] }, prints: { cart: print } })
  await both(20, 10, { ...notes("And larger"), marks: { cart: [{ ...cart("That corner", 0.2), stamp }] }, prints: { cart: print } })
  const rd = await round(); assert.deepEqual([rd.notes.cart, rd.marks.cart.map(m => [m.text, m.n]), "said" in rd, rd.sentIn.cart.seq, rd.sentIn.cart.earlier[0].question, rd.sentIn.cart.earlier[0].print], ["And larger", [["That corner", 1]], false, 20, "cart", print]); assert.deepEqual(await earlier(), [[10, "Make it calmer", ["This line"]]])
  const [line] = (await get("_decisions")).decisions; assert.deepEqual([line.seq, line.lines.length, line.lines[0].words, "said" in line], [20, 1, ["Make it calmer", "This line", "And larger", "That corner"], false])
  // An app that compares an answer with its own copy finds nothing in it that it doesn't know.
  const known = ({ seq, savedAt, prints, sentIn, ...rest }) => Object.keys(rest).sort(), plain = ["decided", "explore", "marks", "more", "no", "none", "notWhatIMeant", "notes", "picks", "tried"].filter(k => k in rd)
  for (const one of [rd, (await get("sheet/data")).answers.rounds[1], (await get("sheet/round/1?seq=20")).answers, JSON.parse(await fs.readFile(path.join(loadProject(root).state, "requests/sheet/1/20.json"), "utf8")).answers]) assert.deepEqual(known(one), plain)
  const seen = await get("sheet/round/1?seq=20"); assert.deepEqual([seen.replaced.map(s => s.notes.cart), "replaced" in await get("sheet/round/1?seq=10")], [["Make it calmer"], false]); assert.equal((await told()).length, 2)
  const first = await run(mine, root, "record", "sheet", "--seq=10"); assert.equal(first.code, 0, first.stderr)
  assert.match(first.stdout, /revision 10\. A newer one, revision 20, comes in a message of its own/); assert.match(first.stdout, /The cart: a comment, sent .*, revision 10\. Reply to it\.\n {2}Note: Make it calmer\n {2}picture 1, point 1 .*: This line/); assert.match(first.stdout, /reply sheet --seq=10 <</); assert.doesNotMatch(first.stdout, /larger|corner|Still open/)
  assert.match(first.stdout, /marks\/r1-cart-picture1-point1\.png/); for (const words of ["Make it calmer", "This line", "And larger", "That corner"]) assert.match(await fs.readFile(path.join(topic, "picks.md"), "utf8"), new RegExp(words))
  const second = await run(mine, root, "record", "sheet", "--seq=20"); assert.equal(second.code, 0, second.stderr); assert.match(second.stdout, /Note: And larger/); assert.match(second.stdout, /marks\/r1-cart-picture1-comment2-point1\.png/); assert.doesNotMatch(second.stdout, /calmer|This line/)
  const received = async seq => (await get(`sheet/round/1?seq=${seq}`)).received?.seq; assert.deepEqual([await received(10), await received(20)], [10, 20])
  assert.notEqual((await run(mine, root, "record", "sheet", "--seq=15")).code, 0)
})

test("PL-28 the newest alone shows both, and the same words again are one more", async () => {
  await both(10, 0, notes("First")); await both(20, 10, notes("Second")); await both(30, 20, { ...notes("First"), picks: { color: "a" } }); assert.deepEqual([(await round()).notes.cart, await earlier()], ["First", [[10, "First", []], [20, "Second", []]]])
  const { stdout } = await run(mine, root, "record", "sheet", "--seq=30"); assert.match(stdout, /revision 10\. Reply to it\.\n {2}Note: First\n- The cart: a comment, sent .*, revision 20\. Reply to it\.\n {2}Note: Second\n- The cart: feedback on what was shown\n {2}Note: First/)
  // Another answer takes them along, and adds nothing.
  await both(40, 30, { ...notes("First"), picks: { color: "b" } }); assert.equal((await earlier()).length, 2); assert.equal((await round()).sentIn.cart.seq, 30)
  // And they stay when the last one is taken back.
  await both(50, 40, { picks: { color: "b" } }); assert.deepEqual([(await round()).notes.cart, (await earlier()).map(([, text]) => text)], [undefined, ["First", "Second"]]); assert.match((await run(mine, root, "record", "sheet", "--seq=50")).stdout, /Red|Blue/); assert.match(await fs.readFile(path.join(topic, "picks.md"), "utf8"), /The cart:\*\*\n {2}- Comment, sent .*: First\n {2}- Comment, sent .*: Second/)
})

test("PL-29 taking a comment back, adding to it and correcting a draft keep nothing behind", async () => {
  const two = { marks: { cart: [cart("One"), cart("Two", 0.2)] } }
  await both(10, 0, { ...notes("Calmer"), ...two }); await both(20, 10, { ...notes("Calmer"), marks: { cart: [...two.marks.cart, cart("Three", 0.8)] } }); assert.deepEqual(await earlier(), [], "one more spot")
  await both(30, 20, { ...notes("Calmer"), marks: { cart: [cart("Two", 0.2)] } }); assert.deepEqual(await earlier(), [], "two spots taken back"); await both(40, 30, { picks: { color: "a" } }); assert.deepEqual([await earlier(), (await round()).notes.cart], [[], undefined], "all of it")
  // Written, and written over before it went.
  await save(50, 40, { ...notes("Dra"), picks: { color: "a" } }); await both(60, 50, { ...notes("Draft"), picks: { color: "a" } }); assert.deepEqual(await earlier(), [])
  await save(70, 60, { picks: { color: "a" } }); await save(80, 70, { ...notes("Oth"), picks: { color: "a" } }); await both(90, 80, { ...notes("Other"), picks: { color: "a" } }); assert.deepEqual(await earlier(), [[60, "Draft", []]], "it is compared with the one that was sent, not with what was typed on the way")
})

test("PL-30 a comment that reached nobody is only corrected, and isn't shown to the agent with the one before it", async () => {
  await both(10, 0, notes("First")); await save(20, 10, notes("Secret"))
  // Nothing can be written beside the answer, so it doesn't go.
  const state = path.join(loadProject(root).state, "requests/sheet/1"); await fs.chmod(state, 0o500); const failed = await sends(20).catch(() => null); await fs.chmod(state, 0o700); assert.ok(!failed)
  assert.deepEqual([(await round()).notes.cart, await earlier()], ["Secret", [[10, "First", []]]], "what was tried is in the saved answer")
  const { code, stdout, stderr } = await run(mine, root, "record", "sheet", "--seq=10"); assert.equal(code, 0, stderr); assert.match(stdout, /Note: First/); assert.doesNotMatch(stdout, /Secret|Wrote|revision 20/); assert.doesNotMatch(await fs.readFile(path.join(topic, "picks.md"), "utf8").catch(() => ""), /Secret/)
  await both(30, 20, notes("Third")); assert.deepEqual([(await round()).notes.cart, await earlier()], ["Third", [[10, "First", []]]])
})

test("PL-31 the page shows both, and a comment from before this was kept is kept from now on", async () => {
  await both(10, 0, notes("First")); const file = path.join(topic, "answers.json"), all = await read("answers"); delete all.rounds[1].sentIn; await fs.writeFile(file, JSON.stringify(all))
  await both(20, 10, notes("Second")); assert.deepEqual(await earlier(), [[10, "First", []]])
  const { looked, before } = (await looks()).cart; assert.deepEqual([looked.how, !!before], ["comment", false]); assert.equal((await row()).look, 1)
})

test("PL-32 nothing is lost after a send that failed or that nobody can confirm", async () => {
  const state = path.join(loadProject(root).state, "requests/sheet/1"), fails = async seq => { await fs.chmod(state, 0o500); const went = await sends(seq).catch(() => null); await fs.chmod(state, 0o700); assert.ok(!went) }
  await both(10, 0, notes("One")); await both(20, 10, notes("Two"))
  // Three never went, and it was written beside Two, which did.
  await save(30, 20, { ...notes("Two"), marks: { cart: [cart("Three")] } }); await fails(30); await both(40, 30, notes("Four")); assert.deepEqual(await earlier(), [[10, "One", []], [20, "Two", []]])
  // Nobody knows whether Five arrived, so it counts.
  await live({ mute: true }); await save(50, 40, notes("Five")); await sends(50); await live(); assert.equal((await get("sheet/round/1?seq=50")).delivery, "unconfirmed")
  await both(60, 50, notes("Six")); assert.deepEqual((await earlier()).map(([seq, text]) => [seq, text]), [[10, "One"], [20, "Two"], [40, "Four"], [50, "Five"]])
  // One that fails and is sent again is there once.
  await save(70, 60, notes("Seven")); await fails(70); assert.ok(await sends(70)); assert.deepEqual((await earlier()).map(([seq]) => seq), [10, 20, 40, 50, 60])
  // An unchanged comment belongs to the message that brought it, however many answers came after.
  await both(80, 70, { ...notes("Seven"), picks: { color: "a" } }); await both(90, 80, { ...notes("Eight"), picks: { color: "a" } }); assert.deepEqual((await earlier()).at(-1), [70, "Seven", []]); assert.equal((await run(mine, root, "record", "sheet", "--seq=70")).code, 0)
})

test("PL-34 the record leaves none out, whichever is recorded first, and a draft keeps them in view", async () => {
  for (const [seq, text] of [[10, "One"], [20, "Two"], [30, "Three"], [40, "Four"]]) await both(seq, seq - 10, notes(text))
  const shown = async seq => [...(await run(mine, root, "record", "sheet", `--seq=${seq}`)).stdout.matchAll(/Note: (\w+)/g)].map(m => m[1])
  assert.deepEqual(await shown(20), ["One", "Two"]); assert.deepEqual(await shown(40), ["Three", "Four"]); assert.deepEqual([await shown(10), await shown(30)], [["One"], ["Three"]], "each again by its own revision")
  await save(50, 40, { picks: { color: "a" }, ...notes("Fi") }); const rd = (await get("sheet/data")).answers.rounds[1]; assert.deepEqual([rd.notes.cart, rd.sentIn.cart.earlier.map(s => s.notes.cart), "seq" in rd.sentIn.cart], ["Fi", ["One", "Two", "Three"], false])
  await both(60, 50, notes("Five")); assert.deepEqual((await earlier()).map(([seq]) => seq), [10, 20, 30, 40])
})

test("PL-35 two parts of one message that were replaced at different times are both kept", async () => {
  const state = path.join(loadProject(root).state, "requests/sheet/1"), A = notes("A"), spot = text => ({ marks: { cart: [cart(text)] } })
  await both(10, 0, { ...A, ...spot("X") }); await save(20, 10, { ...notes("B"), ...spot("X") })
  await fs.chmod(state, 0o500); const went = await sends(20).catch(() => null); await fs.chmod(state, 0o700); assert.ok(!went); assert.deepEqual(await earlier(), [[10, "A", []]])
  await both(30, 20, { ...A, ...spot("Y") }); assert.deepEqual(await earlier(), [[10, "A", ["X"]]])
  const { stdout } = await run(mine, root, "record", "sheet", "--seq=30"); assert.match(stdout, /point 1 .*: X/); assert.match(stdout, /point 1 .*: Y/)
})

test("PL-36 an earlier comment stays when Picks' own copy of it is damaged or gone", async () => {
  const folder = path.join(loadProject(root).state, "requests/sheet/1"), copy = seq => path.join(folder, seq + ".json")
  await both(10, 0, notes("One")); await fs.writeFile(copy(10), "{"); await both(20, 10, notes("Two")); assert.deepEqual(await earlier(), [[10, "One", []]])
  await fs.rm(copy(20)); await both(30, 20, notes("Three")); assert.deepEqual((await earlier()).map(([, text]) => text), ["One", "Two"])
  // One that failed before anything of it was written still counts as never sent.
  await save(40, 30, notes("Secret")); await fs.chmod(folder, 0o500); const went = await sends(40).catch(() => null); await fs.chmod(folder, 0o700); assert.ok(!went); await assert.rejects(fs.access(copy(40)))
  await both(50, 40, notes("Five")); assert.deepEqual((await earlier()).map(([, text]) => text), ["One", "Two", "Three"])
})

test("PL-40 an earlier comment stays when everything Picks wrote for the round is gone but who asked", async () => {
  const folder = path.join(loadProject(root).state, "requests/sheet/1"); await both(10, 0, notes("One"))
  for (const name of await fs.readdir(folder)) if (/^\d+\./.test(name)) await fs.rm(path.join(folder, name))
  await both(20, 10, notes("Two")); assert.deepEqual(await earlier(), [[10, "One", []]])
})

test("PL-37 recording the older message first doesn't hide a comment on a question that came in it", async () => {
  await both(10, 0, { notes: { cart: "First", color: "Is red too loud?" }, keepOpen: ["color"] }); await both(20, 10, { ...notes("Second"), picks: { color: "a" } })
  const first = await run(mine, root, "record", "sheet", "--seq=10"); assert.equal(first.code, 0, first.stderr); assert.match(first.stdout, /Color: a comment, sent .*, revision 10\. Reply to it\.\n {2}Note: Is red too loud\?/); assert.match(first.stdout, /Note: First/); assert.doesNotMatch(first.stdout, /Second|Red/)
  const second = (await run(mine, root, "record", "sheet", "--seq=20")).stdout; assert.match(second, /Note: Second/); assert.match(second, /Color: .*Red/); assert.doesNotMatch(second, /too loud/)
})

test("PL-38 an answer shows as replaced only what it or one before it took the place of", async () => {
  const replaced = async seq => ((await get(`sheet/round/1?seq=${seq}`)).replaced ?? []).map(s => s.notes.cart)
  await both(10, 0, notes("A")); await both(20, 10, { ...notes("A"), picks: { color: "a" } }); await both(30, 20, { ...notes("B"), picks: { color: "a" } }); await both(40, 30, { ...notes("B"), picks: { color: "b" } })
  assert.deepEqual([await replaced(10), await replaced(20), await replaced(30), await replaced(40)], [[], [], ["A"], ["A"]])
  // One kept by 0.15.14 doesn't say by which.
  const file = path.join(topic, "answers.json"), all = await read("answers"); delete all.rounds[1].sentIn.cart.earlier[0].by; await fs.writeFile(file, JSON.stringify(all)); assert.deepEqual(await replaced(30), ["A"])
})

test("PL-39 an earlier comment stays when the folder with Picks' own copies can't be read, and after taking back failed", async () => {
  const folder = path.join(loadProject(root).state, "requests/sheet/1"), fails = async seq => { await fs.chmod(folder, 0o500); const went = await sends(seq).catch(() => null); await fs.chmod(folder, 0o700); assert.ok(!went) }
  await both(10, 0, notes("One")); await save(20, 10, { picks: { color: "a" } }); await fails(20); await both(30, 20, notes("Two")); assert.deepEqual(await earlier(), [[10, "One", []]])
  // It can be written in and opened by name, but not listed.
  await save(40, 30, notes("Three")); await fs.chmod(folder, 0o300); try { assert.ok(await sends(40)) } finally { await fs.chmod(folder, 0o700) }
  assert.deepEqual((await earlier()).map(([, text]) => text), ["One", "Two"])
})
