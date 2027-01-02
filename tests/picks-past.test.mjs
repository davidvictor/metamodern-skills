import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import http from "node:http"
import { syncBuiltinESMExports } from "node:module"
import path from "node:path"
import test, { after, afterEach, beforeEach } from "node:test"
import { crc32, deflateSync, inflateSync } from "node:zlib"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { phonePage, startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { launch } from "../metamodern-run-picks/scripts/lib/browser.mjs"
import { pictureShape } from "../metamodern-run-picks/scripts/lib/shape.mjs"
import { ME, makeHome, post, request, run } from "./picks-fixture.mjs"

let sandbox, root, server, port, topic, saved
// Said up front: on Node 22 a test that skips itself halfway never runs afterEach, so its server would keep the whole run open.
const mac = { skip: process.platform !== "darwin" && "only macOS makes them" }
// Opened here, because the tests have a home folder of their own, with no browser in it.
const browser = mac.skip ? null : await launch(process.cwd())
after(() => browser?.close())
const svg = color => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="${color}"/></svg>`
/** A plain PNG of any size. */
const png = (w, h, shade = 120) => { const part = (type, data) => { const head = Buffer.alloc(4), end = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]); head.writeUInt32BE(data.length); end.writeUInt32BE(crc32(body)); return Buffer.concat([head, body, end]) }, size = Buffer.alloc(13); size.writeUInt32BE(w); size.writeUInt32BE(h, 4); size.set([8, 0, 0, 0, 0], 8); return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), part("IHDR", size), part("IDAT", deflateSync(Buffer.alloc((w + 1) * h, shade).map((v, i) => (i % (w + 1) ? v : 0)))), part("IEND", Buffer.alloc(0))]) }
beforeEach(async () => {
  sandbox = await makeHome(); saved = { ...process.env }
  root = path.join(sandbox.home, "shop"); topic = path.join(root, "picks/sheet")
  await fs.mkdir(path.join(topic, "img"), { recursive: true }); await run(sandbox.env, root, "init", "--person", "Sam", "--name", "Shop")
  for (const name of ["a", "b", "dark"]) await fs.writeFile(path.join(topic, `img/${name}.svg`), svg("red"))
  await write({ title: "The sheet", round: 1, waiting: ["color"], meanwhile: "x", questions: [{ id: "color", round: 1, kind: "one", title: "Which color?", options: [{ v: "a", name: "Red", img: "img/a.svg" }, { v: "b", name: "Blue", img: "img/b.svg" }] }, { id: "dark", round: 1, kind: "look", title: "In Dark", pictures: [{ img: "img/dark.svg" }] }] })
  await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "idle", pid: 1 }] })
  await run({ ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }, root, "connect", "sheet", "Sheet"); await run(sandbox.env, root, "stop")
  Object.assign(process.env, sandbox.env); server = await startServer(loadProject(root), { quiet: true, port: 0 }); port = server.port
})
afterEach(async () => { server.close(); for (const key of Object.keys(sandbox.env)) if (saved[key] === undefined) delete process.env[key]; Object.assign(process.env, saved); await fs.rm(sandbox.home, { recursive: true, force: true }) })
const write = set => fs.writeFile(path.join(topic, "questions.json"), JSON.stringify(set)), read = async () => JSON.parse(await fs.readFile(path.join(topic, "questions.json"), "utf8"))
const ask = route => request(port, "/picks/" + route, { headers: { host: `localhost:${port}` } }), get = async route => (await ask(route)).data
const answer = (seq, before, picks, more) => post(port, "/picks/sheet/answers", { round: 1, expectedSeq: before, seq, picks, ...more })
const sendIt = async seq => { const d = await get("sheet/data"), r = await post(port, "/picks/sheet/send", { round: 1, seq, stamp: d.stamp, mode: "steer", prints: Object.fromEntries(Object.entries(d.looks).map(([id, l]) => [id, l.print])) }); await server.pages.delivery.settled(); return r }
/** Everything on disk, so a reading can be shown to change nothing. */
const disk = async () => { const out = []; for (const base of [topic, loadProject(root).state]) for (const f of (await fs.readdir(base, { recursive: true })).sort()) { const s = await fs.stat(path.join(base, f)); if (s.isFile()) out.push(f + s.mtimeMs + s.size) } return out.join("\n") }

test("PT-01 a sent answer opens as it was, whatever happened to the questions, the pictures and the draft since", async () => {
  await answer(10, 0, { color: "a" }, { notes: { color: "Warmer" } }); await sendIt(10); await answer(20, 10, { color: "b" }); await sendIt(20)
  await answer(30, 20, { color: "a" }, { notes: { color: "A private draft" } })
  const set = await read(); set.questions[0].options[0].name = "Crimson"; set.questions[0].title = "Changed"; set.title = "New title"; await write(set)
  await fs.writeFile(path.join(topic, "img/a.svg"), svg("darkred")); await fs.rm(path.join(topic, "img/b.svg"))
  const before = await disk(), first = await get("sheet/round/1?seq=10"), last = await get("sheet/round/1")
  assert.deepEqual([first.asked, first.seq, first.title, first.questions[0].title, first.questions[0].options[0].name, first.answers.picks, first.answers.notes], ["sent", 10, "New title", "Which color?", "Red", { color: "a" }, { color: "Warmer" }])
  assert.deepEqual([last.seq, last.answers.picks, JSON.stringify(last).includes("private draft")], [20, { color: "b" }, false])
  assert.equal(first.answers.rounds, undefined); assert.ok(["sent", "unconfirmed"].includes(first.delivery))
  assert.deepEqual(Object.fromEntries(Object.entries(first.pictures).map(([k, p]) => [k, [p.since, p.file, p.width]])), { "img/a.svg": ["changed", true, 40], "img/b.svg": ["unknown", false, null], "img/dark.svg": ["same", true, 40] })
  for (const route of ["sheet/round/1?seq=11", "sheet/round/1?seq=30", "sheet/round/2", "sheet/round/0", "sheet/round/x", "sheet/round/1?seq=x", "sheet/round/1?seq=", "sheet/round", "sheet/round/1/2"]) assert.equal((await ask(route)).status, 404, route)
  assert.equal(await disk(), before, "reading changes nothing")
})

test("PT-02 an answer Picks kept no copy of says so, and an unknown delivery stays unknown", async () => {
  const state = loadProject(root).state; await answer(10, 0, { color: "a" }); await sendIt(10)
  for (const f of await fs.readdir(path.join(state, "requests/sheet/1"))) if (f.startsWith("10")) await fs.rm(path.join(state, "requests/sheet/1", f))
  const one = await get("sheet/round/1?seq=10")
  assert.deepEqual([one.asked, one.answers.picks, one.delivery, one.pictures["img/a.svg"].since], ["now", { color: "a" }, null, "unknown"])
  // A copy of another answer is never taken for this one.
  await fs.writeFile(path.join(state, "requests/sheet/1/10.json"), JSON.stringify({ round: 1, answers: { seq: 9 }, questions: [] }))
  assert.equal((await get("sheet/round/1?seq=10")).asked, "now")
  // From before answers had a number.
  const file = path.join(topic, "answers.json"), old = JSON.parse(await fs.readFile(file, "utf8")), { seq, ...bare } = old.rounds[1]
  await fs.writeFile(file, JSON.stringify({ ...old, rounds: { 1: bare } })); const first = await get("sheet/round/1"); assert.deepEqual([first.seq, first.delivery, first.answers.picks], [null, null, { color: "a" }]); assert.equal((await ask("sheet/round/1?seq=10")).status, 404)
  await fs.writeFile(file, JSON.stringify(old))
  await fs.writeFile(path.join(state, "requests/sheet/1/10.unconfirmed.json"), JSON.stringify({ message: "x", at: new Date() })); const before = await disk()
  assert.equal((await get("sheet/round/1?seq=10")).delivery, "unconfirmed"); assert.equal(await disk(), before)
})

test("PT-03 a canceled one opens by when it was canceled, and never shows another answer", async () => {
  await answer(10, 0, { color: "a" }, { notes: { color: "Let go" } })
  const { data } = await post(port, "/picks/sheet/cancel", { round: 1, to: "canceled" }), at = encodeURIComponent(data.at)
  const row = (await get("_decisions")).decisions.find(d => d.canceled), one = await get("sheet/round/1?canceled=" + at)
  assert.deepEqual([row.seq, row.at, row.round], [null, data.at, 1]); assert.deepEqual([one.canceled, one.seq, one.answers.notes, one.asked], [data.at, null, { color: "Let go" }, "now"])
  assert.equal((await ask("sheet/round/1?canceled=2026-01-01T00:00:00.000Z")).status, 404); assert.equal((await ask("sheet/round/1")).status, 404)
  // Written after the cancel, so it is not what was let go.
  const file = path.join(loadProject(root).state, "requests/sheet/1/draft.json"), draft = JSON.parse(await fs.readFile(file, "utf8"))
  await fs.writeFile(file, JSON.stringify({ ...draft, savedAt: new Date(Date.now() + 5000).toISOString(), notes: { color: "Later" } }))
  assert.equal((await get("sheet/round/1?canceled=" + at)).answers, null)
  // A question from an earlier round that was still open goes with it, and is in it.
  const set = await read(); await write({ ...set, round: 2, questions: [{ id: "old", round: 1, kind: "one", title: "Still open", options: [{ v: "a", name: "A", img: "img/a.svg" }, { v: "b", name: "B" }] }, { id: "new", round: 2, kind: "one", title: "New", options: [{ v: "a", name: "A" }, { v: "b", name: "B" }] }], waiting: ["old", "new"] })
  await run({ ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }, root, "connect", "sheet", "Sheet"); await run(sandbox.env, root, "stop")
  assert.equal((await post(port, "/picks/sheet/answers", { round: 2, expectedSeq: 0, seq: 20, picks: { new: "a" } })).status, 200)
  const later = (await post(port, "/picks/sheet/cancel", { round: 2, to: "canceled" })).data, both = await get("sheet/round/2?canceled=" + encodeURIComponent(later.at))
  assert.deepEqual([both.questions.map(q => q.id).sort(), Object.keys(both.pictures)], [["new", "old"], ["img/a.svg"]])
})

test("PT-04 lists say what still opens, with its picture's place in the topic, stamp and size", async () => {
  await answer(10, 0, { color: "a" }, { notes: { dark: "Darker" } }); await sendIt(10)
  const { decisions: [row] } = await get("_decisions"), data = await get("sheet/data"), keys = Object.keys(data.pictures)
  assert.deepEqual([row.seq, row.questions, row.picture, keys[row.image.index], row.image.stamp, row.image.width, row.image.since], [10, data.stamp, "img/a.svg", "img/a.svg", data.pictures["img/a.svg"], 40, "same"])
  const [seen] = (await get("_looked")).rows
  assert.deepEqual([seen.how, seen.print, seen.opens, keys[seen.picture.index], seen.picture.stamp, seen.picture.height, seen.questions, seen.saved], ["comment", data.looks.dark.print, true, "img/dark.svg", data.pictures["img/dark.svg"], 20, data.stamp, { round: 1, seq: 10, exact: true }])
  await fs.writeFile(path.join(topic, "img/dark.svg"), svg("navy"))
  const [now] = (await get("_looked")).rows; assert.deepEqual([now.opens, now.picture], [false, undefined])
  await fs.rm(path.join(topic, "img/dark.svg")); assert.equal("opens" in (await get("_looked")).rows[0], false, "nobody can say")
  await write({ ...await read(), round: 2 }); assert.equal((await get("_looked")).rows[0].opens, false)
})

test("PT-11 the original goes when there is no smaller picture", async () => {
  await fs.writeFile(path.join(topic, "img/big.png"), png(1000, 333)); const raw = async w => fetch(`http://localhost:${port}/picks/sheet/files/img/${w}`)
  const full = await raw("big.png"); assert.equal(full.headers.get("x-picture-width"), null)
  for (const [route, wide] of [["big.png?w=1280", "1000"], ["big.png?w=500", "1000"], ["a.svg?w=320", null]]) { const r = await raw(route); assert.deepEqual([r.status, r.headers.get("x-picture-width"), r.headers.get("content-type")], [200, wide, /svg/.test(route) ? "image/svg+xml" : "image/png"], route) }
  process.env.PICKS_SIPS = "/usr/bin/false"; const without = await raw("big.png?w=320"); delete process.env.PICKS_SIPS
  assert.deepEqual([without.headers.get("x-picture-width"), (await without.arrayBuffer()).byteLength], ["1000", (await fs.stat(path.join(topic, "img/big.png"))).size])
})

test("PT-05 a small picture is exactly as wide as asked and made once", mac, async () => {
  await fs.writeFile(path.join(topic, "img/big.png"), png(1000, 333)); const raw = async w => fetch(`http://localhost:${port}/picks/sheet/files/img/${w}`), state = path.join(loadProject(root).state, "small")
  const some = await Promise.all([1, 2, 3].map(() => raw("big.png?w=320"))); for (const r of some) assert.deepEqual([r.headers.get("x-picture-width"), r.headers.get("content-type")], ["320", "image/avif"])
  const made = async () => (await fs.readdir(state, { recursive: true })).filter(f => /[^.]\S*\.avif$/.test(f)), [name] = await made(); assert.equal((await made()).length, 1)
  const { execFileSync } = await import("node:child_process"); assert.match(execFileSync("/usr/bin/sips", ["-g", "pixelWidth", "-g", "pixelHeight", path.join(state, name)], { encoding: "utf8" }), /pixelWidth: 320\s+pixelHeight: 106/)
  await fs.writeFile(path.join(topic, "img/big.png"), png(1000, 500, 9)); assert.equal((await raw("big.png?w=320")).headers.get("x-picture-width"), "320")
  assert.equal((await made()).length, 1, "the one from before is gone"); assert.notEqual((await made())[0], name)
  // One that takes long goes out whole, and is there the next time.
  await fs.writeFile(path.join(topic, "img/slow.png"), png(900, 300)); const sips = path.join(sandbox.home, "slow-sips"); await fs.writeFile(sips, '#!/bin/sh\nsleep 1\nexec /usr/bin/sips "$@"\n', { mode: 0o755 })
  Object.assign(process.env, { PICKS_SIPS: sips, PICKS_SMALL_WAIT: "150" }); const wait = Date.now(), first = await raw("slow.png?w=320"); assert.equal(first.headers.get("x-picture-width"), "900"); assert.ok(Date.now() - wait < 900)
  await server.pages.small.settled(); assert.equal((await raw("slow.png?w=320")).headers.get("x-picture-width"), "320"); delete process.env.PICKS_SIPS; delete process.env.PICKS_SMALL_WAIT})

test("PT-07 the small pictures keep to their limit, the longest unused go first, and so do those of pictures that are gone", mac, async () => {
  const state = path.join(loadProject(root).state, "small"), left = async () => (await Promise.all((await fs.readdir(state)).map(async d => (await fs.readdir(path.join(state, d))).some(f => f.endsWith(".avif")) && path.basename(await fs.readFile(path.join(state, d, "from"), "utf8"))))).filter(Boolean).sort()
  const ask = async n => { await fs.writeFile(path.join(topic, `img/${n}.png`), png(800, 600, n * 20)); const r = await fetch(`http://localhost:${port}/picks/sheet/files/img/${n}.png?w=320`); assert.equal(r.headers.get("x-picture-width"), "320"); await server.pages.small.settled(); return (await r.arrayBuffer()).byteLength }
  const size = await ask(1); await ask(2); await ask(3); assert.deepEqual(await left(), ["1.png", "2.png", "3.png"])
  for (const [n, days] of [[1, 3], [2, 1], [3, 2]]) for (const d of await fs.readdir(state)) if ((await fs.readFile(path.join(state, d, "from"), "utf8")).endsWith(`/${n}.png`)) for (const f of await fs.readdir(path.join(state, d))) { const at = new Date(Date.now() - days * 864e5); await fs.utimes(path.join(state, d, f), at, at) }
  await fs.rm(path.join(topic, "img/2.png")); process.env.PICKS_SMALL_MAX = String(Math.round(size * 2.6)); await ask(4)
  assert.deepEqual(await left(), ["3.png", "4.png"]); delete process.env.PICKS_SMALL_MAX
  // It can be deleted at any time.
  await fs.rm(state, { recursive: true }); await ask(5); assert.deepEqual(await left(), ["5.png"])
})

test("PT-08 a picture that fails or hangs never stops or delays an answer", async () => {
  const d = await get("sheet/data"), prints = Object.fromEntries(Object.entries(d.looks).map(([id, l]) => [id, l.print])), real = fs.stat
  const go = async (seq, how) => {
    await answer(seq, seq - 10, { color: "a" }); await fs.writeFile(path.join(topic, "img/a.svg"), svg("rgb(" + seq + ",0,0)"))
    fs.stat = (file, ...rest) => (/\.svg$/.test(String(file)) ? how() : real(file, ...rest)); syncBuiltinESMExports(); const at = Date.now()
    try { const r = await post(port, "/picks/sheet/send", { round: 1, seq, stamp: d.stamp, mode: "steer", prints }); return [r.status, Date.now() - at] } finally { fs.stat = real; syncBuiltinESMExports() }
  }
  const arrived = async () => { await server.pages.delivery.settled(); return (await sandbox.calls()).filter(c => c.told).length }
  const [failed] = await go(10, () => Promise.reject(Error("the drive is gone"))); assert.deepEqual([failed, await arrived()], [200, 1])
  const [hung, took] = await go(20, () => new Promise(() => {})); assert.deepEqual([hung, await arrived()], [200, 2]); assert.ok(took < 8000, took + " ms")
  const one = await get("sheet/round/1?seq=20"); assert.deepEqual([one.asked, one.answers.picks, one.pictures["img/a.svg"].since], ["sent", { color: "a" }, "unknown"])
  assert.equal((await get("sheet/data")).looks.dark.looked, null, "what couldn't be read stays on the list")
})

test("PT-06 a picture's address never leads out of the topic, except to a picture a question names through a link", async () => {
  const out = path.join(sandbox.home, "elsewhere"); await fs.mkdir(out); await fs.writeFile(path.join(out, "shown.svg"), svg("teal")); await fs.writeFile(path.join(out, "private.txt"), "secret")
  await fs.symlink(path.join(out, "shown.svg"), path.join(topic, "img/shown.svg")); await fs.symlink(path.join(out, "shown.svg"), path.join(topic, "img/unnamed.svg")); await fs.symlink(path.join(out, "private.txt"), path.join(topic, "img/note.svg")); await fs.symlink(path.join(topic, "img/a.svg"), path.join(topic, "img/inside.svg"))
  const set = await read(); set.questions[1].pictures.push({ img: "img/shown.svg" }, { img: "img/note.svg" }); await write(set)
  const status = async f => (await ask("sheet/files/" + f)).status
  assert.deepEqual([await status("img/shown.svg"), await status("img/inside.svg"), await status("img/unnamed.svg"), await status("img/note.svg"), await status("..%2F..%2F..%2Felsewhere%2Fshown.svg"), await status("img/gone.svg")], [200, 200, 404, 404, 400, 404])
})

test("PT-09 a photo's size and its small version are as it is shown, however it is stored, and every kind has a size", mac, async () => {
  const { execFileSync } = await import("node:child_process"), sips = (...a) => execFileSync("/usr/bin/sips", a, { stdio: "pipe" }), at = n => path.join(topic, "img", n)
  // Dark in the top left quarter, as it should be shown when nothing is turned.
  const rows = Buffer.alloc(601 * 400, 255); for (let y = 0; y < 400; y++) { rows[y * 601] = 0; if (y < 200) rows.fill(0, y * 601 + 1, y * 601 + 301) }
  const plain = png(600, 400), start = plain.indexOf("IDAT") - 4, idat = deflateSync(rows), len = Buffer.alloc(4), sum = Buffer.alloc(4); len.writeUInt32BE(idat.length); sum.writeUInt32BE(crc32(Buffer.concat([Buffer.from("IDAT"), idat])))
  await fs.writeFile(at("base.png"), Buffer.concat([plain.subarray(0, start), len, Buffer.from("IDAT"), idat, sum, plain.subarray(plain.indexOf("IEND") - 4)])); sips("-s", "format", "jpeg", at("base.png"), "--out", at("base.jpg")); sips("-s", "format", "avif", at("base.png"), "--out", at("p.avif")); sips("-s", "format", "gif", at("base.png"), "--out", at("p.gif"))
  const jpg = await fs.readFile(at("base.jpg")), corner = { 1: "TL", 2: "TR", 3: "BR", 4: "BL", 5: "TL", 6: "TR", 7: "BR", 8: "BL" }, names = ["img/p.avif", "img/p.gif"]
  for (const little of [false, true]) for (const turn of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const body = Buffer.from(little ? "49492a0008000000" + "0100" + "1201030001000000" + `0${turn}000000` + "00000000" : "4d4d002a00000008" + "0001" + "0112000300000001" + `000${turn}0000` + "00000000", "hex"), exif = Buffer.concat([Buffer.from("Exif\0\0"), body]), long = Buffer.alloc(2); long.writeUInt16BE(exif.length + 2)
    const name = `img/t${turn}${little ? "l" : "b"}.jpg`; names.push(name); await fs.writeFile(path.join(topic, name), Buffer.concat([jpg.subarray(0, 2), Buffer.from("ffe1", "hex"), long, exif, jpg.subarray(2)]))
  }
  const set = await read(); set.questions[1].pictures = names.map(img => ({ img })); await write(set); const { sizes } = await get("sheet/data")
  for (const name of names) {
    const side = /t[5-8]/.test(name), turn = /t(\d)/.exec(name)?.[1]; assert.deepEqual(sizes[name], side ? [400, 600] : [600, 400], name)
    const r = await fetch(`http://localhost:${port}/picks/sheet/files/${name}?w=320`); if (/gif/.test(name)) { assert.equal(r.headers.get("x-picture-width"), "600"); continue }
    assert.equal(r.headers.get("x-picture-width"), "320", name); if (!turn) continue
    const small = Buffer.from(await r.arrayBuffer()), out = path.join(sandbox.home, "x.avif"); await fs.writeFile(out, small); sips("-s", "format", "bmp", out, "--out", out + ".bmp")
    const b = await fs.readFile(out + ".bmp"), W = b.readInt32LE(18), H = Math.abs(b.readInt32LE(22)), up = b.readInt32LE(22) > 0, deep = b.readUInt16LE(28) / 8, row = Math.ceil(W * deep / 4) * 4, dark = (x, y) => b[b.readUInt32LE(10) + (up ? H - 1 - y : y) * row + x * deep] < 100
    assert.deepEqual([W, H], [320, side ? 480 : 214], name); assert.deepEqual({ TL: dark(9, 9), TR: dark(W - 9, 9), BL: dark(9, H - 9), BR: dark(W - 9, H - 9) }, { TL: false, TR: false, BL: false, BR: false, [corner[turn]]: true }, name)
    for (const tag of ["011200030000000100", "12010300010000000"]) { const i = small.indexOf(Buffer.from(tag.slice(0, 16), "hex")); if (i > 0) assert.ok([small.readUInt16BE(i + 8), small.readUInt16LE(i + 8)].includes(1), name + " would be turned twice") }
  }
})

test("PT-10 a list and a file say what the phone address would, checked when the file is read, and nothing on the Mac gets around it", async () => {
  const drive = path.join(sandbox.home, "drive"), place = path.join(drive, "sheet/img"), away = path.join(sandbox.home, "away"), link = (to, name) => fs.symlink(to, path.join(topic, "img", name))
  await fs.mkdir(place, { recursive: true }); await fs.mkdir(away)
  await fs.writeFile(path.join(place, "moved.png"), png(900, 300)); await fs.writeFile(path.join(away, "private.png"), png(900, 300, 9)); await fs.writeFile(path.join(away, "cut.png"), png(20, 20))
  await link(path.join(place, "moved.png"), "moved.png"); await link(path.join(away, "private.png"), "private.png"); await link(path.join(away, "cut.png"), "cut.png")
  const project = loadProject(root), who = { host: "mac.tail1.ts.net", login: "sam@example.com", https: 443, port: 1, pictures: drive }
  await fs.writeFile(path.join(project.state, "phone.json"), JSON.stringify(who)); server.close(); server = await startServer(project, { quiet: true, port: 0 }); port = server.port
  const set = await read(); set.questions[0].options[0].img = "img/private.png"; set.questions[1].pictures = [{ img: "img/moved.png" }, { img: "img/dark.svg" }]; set.heard = [{ text: "x", cut: "img/cut.png" }]; await write(set)
  const phone = http.createServer(phonePage(who, server.pages, project.topics)); await new Promise(done => phone.listen(0, "127.0.0.1", done))
  const there = route => request(phone.address().port, "/picks/" + route, { headers: { host: who.host, "tailscale-user-login": who.login } })
  const file = async (name, more = "") => { const { status, headers } = await ask(`sheet/files/img/${name}?for=phone${more}`); return [status, headers["x-picture-for"]] }
  try {
    // One made small on the Mac first, from a picture the phone may not have.
    for (const more of ["", "?w=320", "?w=1280"]) { const mac = await ask("sheet/files/img/private.png" + more); assert.deepEqual([mac.status, mac.headers["x-picture-for"]], [200, undefined]); assert.equal((await there("sheet/files/img/private.png" + more)).status, 404) }
    for (const more of ["", "&w=320", "&w=1280"]) { assert.deepEqual(await file("private.png", more), [403, undefined]); assert.deepEqual(await file("moved.png", more), [200, "phone"]) }
    assert.equal((await ask("sheet/files/img/private.png?for=phone")).text, "Only on the Mac")
    assert.deepEqual([await file("dark.svg"), await file("cut.png"), await file("b.svg"), await file("gone.svg")], [[200, "phone"], [403, undefined], [200, "phone"], [404, undefined]])
    assert.equal((await there("sheet/files/img/moved.png")).status, 200)
    for (const odd of ["for=", "for=mac", "for=phone&for=mac"]) assert.equal((await ask("sheet/files/img/dark.svg?" + odd)).status, 400, odd)
    // Every list says the same, on both addresses.
    await answer(10, 0, { color: "a" }); await sendIt(10)
    for (const from of [ask, there]) {
      const read = async route => (await from(route)).data, { macOnly, pictures } = await read("sheet/data"), one = (await read("sheet/round/1?seq=10")).pictures
      assert.deepEqual([macOnly, typeof pictures["img/private.png"]], [["img/private.png", "img/cut.png"], "string"])
      assert.deepEqual(Object.fromEntries(Object.entries(one).map(([k, p]) => [k, [p.phone, p.file]])), { "img/private.png": [false, from === ask], "img/b.svg": [true, true], "img/moved.png": [true, true], "img/dark.svg": [true, true], "img/cut.png": [false, from === ask] })
      assert.equal(one["img/cut.png"].since, "same", "a cut-out of what was heard is noted too")
      assert.equal((await read("_decisions")).decisions.find(d => d.id === "sheet").image.phone, false); assert.equal((await read("_looked")).rows.find(l => l.question === "dark").picture.phone, true)
    }
    // A link that changes after the list was read, to a picture of the same size saved at the same moment.
    const from = path.join(topic, "img/moved.png"), { atime, mtime } = await fs.stat(from); await fs.utimes(path.join(away, "private.png"), atime, mtime)
    await fs.rm(from); await link(path.join(away, "private.png"), "moved.png")
    for (const more of ["", "&w=320"]) assert.deepEqual(await file("moved.png", more), [403, undefined])
    // An old picture no question names any more, in an answer from before.
    const later = await read(); later.questions[0].options[1].img = "img/a.svg"; await write(later)
    assert.deepEqual([(await get("sheet/round/1?seq=10")).pictures["img/b.svg"].phone, await file("b.svg"), (await ask("sheet/files/img/b.svg")).status], [false, [403, undefined], 200])
    // When the questions can't be read, nothing is known to be allowed.
    await fs.writeFile(path.join(topic, "questions.json"), "{"); assert.deepEqual(await file("dark.svg"), [403, undefined])
  } finally { phone.close(); phone.closeAllConnections() }
})

test("PT-12 a link that leads elsewhere is a new picture, also at the same size and time, and an animation goes out whole", async () => {
  const when = new Date(Date.now() - 60_000), out = path.join(sandbox.home, "out"), link = path.join(topic, "img/a.svg"); await fs.mkdir(out)
  for (const color of ["red", "tan"]) { await fs.writeFile(path.join(out, color + ".svg"), svg(color)); await fs.utimes(path.join(out, color + ".svg"), when, when) }
  await fs.rm(link); await fs.symlink(path.join(out, "red.svg"), link); await answer(10, 0, { color: "a" }); await sendIt(10)
  assert.equal((await get("sheet/round/1?seq=10")).pictures["img/a.svg"].since, "same")
  await fs.rm(link); await fs.symlink(path.join(out, "tan.svg"), link); assert.equal((await get("sheet/round/1?seq=10")).pictures["img/a.svg"].since, "changed")
  const still = png(1000, 333), start = still.indexOf("IDAT") - 4, part = Buffer.concat([Buffer.from([0, 0, 0, 8]), Buffer.from("acTL"), Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]), Buffer.alloc(4)]), moving = Buffer.concat([still.subarray(0, start), part, still.subarray(start)])
  await fs.writeFile(path.join(topic, "img/moving.png"), moving); const r = await fetch(`http://localhost:${port}/picks/sheet/files/img/moving.png?w=320`)
  assert.deepEqual([r.headers.get("content-type"), r.headers.get("x-picture-width"), (await r.arrayBuffer()).byteLength], ["image/png", "1000", moving.length])
  const webp = flags => Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBPVP8X"), Buffer.from([10, 0, 0, 0, flags, 0, 0, 0, 99, 0, 0, 49, 0, 0])]), shape = async (name, data) => { const f = path.join(out, name); await fs.writeFile(f, data); return pictureShape(f) }
  assert.deepEqual([(await shape("a.png", still)).moves, (await shape("b.webp", webp(2))).moves, await shape("c.webp", webp(16))], [false, true, { size: [100, 50], turn: 1, moves: false }])
})

test("PT-13 a small picture really shows in a browser, whatever its height, its turn or its transparency", { skip: mac.skip || (!browser && process.env.CANVAS_BROWSER_TESTS !== "required" && "no Chromium here") }, async () => {
  const names = [], put = async (name, data) => { names.push(name); await fs.writeFile(path.join(topic, "img", name), data) }, at = name => path.join(sandbox.home, name)
  // At 1280 wide these come out at odd heights when nobody rounds them: 719, 721 and 1519. Large ones are stored in tiles.
  for (const h of [719, 720, 721, 1519]) await put(`h${h}.png`, png(1400, Math.round(h * 1400 / 1280)))
  await put("tall.png", png(400, 1900)); await put("low.png", png(1400, 9))
  // These are all black and white, which browsers refuse with its own color profile. This one is also half see-through.
  const w = 1400, h = 787, rows = Buffer.alloc((w * 2 + 1) * h, 128), plain = png(w, h), part = (type, data) => { const len = Buffer.alloc(4), sum = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([len, body, sum]) }
  for (let y = 0; y < h; y++) rows[y * (w * 2 + 1)] = 0
  const head = Buffer.from(plain.subarray(16, 29)); head[9] = 4; await put("clear.png", Buffer.concat([plain.subarray(0, 8), part("IHDR", head), part("IDAT", deflateSync(rows)), part("IEND", Buffer.alloc(0))]))
  // One in color and one for print.
  const color = Buffer.alloc((w * 3 + 1) * h, 90), rgb = Buffer.from(plain.subarray(16, 29)); rgb[9] = 2; for (let y = 0; y < h; y++) color[y * (w * 3 + 1)] = 0
  await put("color.png", Buffer.concat([plain.subarray(0, 8), part("IHDR", rgb), part("IDAT", deflateSync(color)), part("IEND", Buffer.alloc(0))]))
  names.push("print.jpg"); execFileSync("/usr/bin/sips", ["-m", "/System/Library/ColorSync/Profiles/Generic CMYK Profile.icc", "-s", "format", "jpeg", path.join(topic, "img/color.png"), "--out", path.join(topic, "img/print.jpg")], { stdio: "ignore" })
  // Photos stored on their side, whose sides change places.
  await fs.writeFile(at("p.png"), png(2001, 1401)); execFileSync("/usr/bin/sips", ["-s", "format", "jpeg", at("p.png"), "--out", at("p.jpg")], { stdio: "ignore" }); const jpg = await fs.readFile(at("p.jpg"))
  for (const turn of [1, 3, 5, 6, 7, 8]) { const exif = Buffer.concat([Buffer.from("Exif\0\0"), Buffer.from("4d4d002a00000008" + "0001" + "0112000300000001" + `000${turn}0000` + "00000000", "hex")]), long = Buffer.alloc(2); long.writeUInt16BE(exif.length + 2); await put(`t${turn}.jpg`, Buffer.concat([jpg.subarray(0, 2), Buffer.from("ffe1", "hex"), long, exif, jpg.subarray(2)])) }
  assert.ok(browser, "no Chromium"); const page = await browser.newPage()
  try {
    await page.goto(`http://localhost:${port}/picks/sheet`)
    const seen = async route => page.evaluate(async route => {
      const r = await fetch(route), blob = await r.blob(), img = new Image(); img.src = URL.createObjectURL(blob); try { await img.decode() } catch { throw Error(`${route} is no picture: ${r.status} ${r.headers.get("content-type")}`) }
      const c = document.createElement("canvas"); c.width = c.height = 4; const x = c.getContext("2d"); x.drawImage(img, 0, 0, 4, 4); const d = [...x.getImageData(0, 0, 4, 4).data]
      return { type: r.headers.get("content-type"), wide: Number(r.headers.get("x-picture-width")), size: [img.naturalWidth, img.naturalHeight], gray: d.filter((_, i) => i % 4 === 0), alpha: d.filter((_, i) => i % 4 === 3) }
    }, route)
    const asIs = []; process.env.PICKS_SMALL_WAIT = "20000"
    for (const name of names) for (const width of [320, 1280]) {
      const route = `/picks/sheet/files/img/${name}`, small = await seen(`${route}?w=${width}`), whole = await seen(route), where = `${name} at ${width}`
      assert.equal(small.size[0], small.wide, where); if (small.type !== "image/avif") asIs.push(where); else assert.deepEqual([small.wide, small.size[1] % 2], [width, 0], where)
      for (const part of ["alpha", "gray"]) small[part].forEach((v, i) => assert.ok(Math.abs(v - whole[part][i]) < 14, `${where}: ${part} ${v}, and ${whole[part][i]} in the original`))
    }
    assert.deepEqual(asIs, ["tall.png at 1280"], "only the narrow one goes out as it is")
  } finally { await page.close(); delete process.env.PICKS_SMALL_WAIT }
  // One an earlier version made is never used again, and goes when the new one is made.
  const state = path.join(loadProject(root).state, "small"), [folder] = (await Promise.all((await fs.readdir(state)).map(async d => (await fs.readFile(path.join(state, d, "from"), "utf8")).endsWith("/h719.png") && d))).filter(Boolean), kept = path.join(state, folder), [name] = (await fs.readdir(kept)).filter(f => /-1280-/.test(f))
  const old = name.replace(/-\d+\.avif$/, ".avif"); await fs.rename(path.join(kept, name), path.join(kept, old)); await fs.writeFile(path.join(kept, old), "from before")
  assert.notEqual((await ask("sheet/files/img/h719.png?w=1280")).text, "from before"); assert.ok(!(await fs.readdir(kept)).includes(old))
})

test("PT-14 a decision's row shows what they chose, only while it's the picture they saw", async () => {
  const chosen = async () => { const { chosen: c, picture } = (await get("_decisions")).decisions[0]; return [c && [c.file, c.alt, c.caption, c.since, c.phone, c.width], picture] }
  const base = await read(), color = base.questions[0], dark = base.questions[1], image = (img, more) => ({ img, ...more })
  await answer(10, 0, { color: "b" }); await sendIt(10)
  assert.deepEqual((await chosen())[0], ["img/b.svg", "Blue", undefined, "same", true, 40], "the option they picked, by its name")
  // The first question has no picture of what they picked, so the next one that has takes its turn, in question order.
  await write({ ...base, waiting: ["plain", "ok"], questions: [{ id: "plain", round: 1, kind: "one", title: "Plain", options: [{ v: "x", name: "X" }, { v: "y", name: "Y", img: "img/a.svg" }] }, { id: "ok", round: 1, kind: "go", for: "publish", title: "Publish it?", pictures: [image("img/dark.svg", { caption: "At night" }), image("img/b.svg")] }, color] })
  await answer(20, 10, { plain: "x", ok: "go", color: "b" }); await sendIt(20)
  const [own, any] = await chosen()
  assert.deepEqual(own, ["img/dark.svg", "Publish it?", "At night", "same", true, 40], "a yes or no has its own first picture")
  assert.ok(any, "the row's other picture stays as it was")
  await fs.writeFile(path.join(topic, "img/dark.svg"), svg("navy"))
  assert.deepEqual((await chosen())[0]?.slice(0, 2), ["img/b.svg", "Blue"], "one that changed since gives its turn away")
  await fs.writeFile(path.join(topic, "img/b.svg"), svg("navy"))
  assert.equal((await chosen())[0], undefined, "and with nothing left there is none, never another picture")
  // While exploring, the first that goes further in the order it was shown. "None" and a mere note choose nothing.
  for (const name of ["a", "b"]) await fs.writeFile(path.join(topic, `img/${name}.svg`), svg("red"))
  await write({ ...base, questions: [{ ...color, kind: "several", exploring: true }] })
  await answer(30, 20, { color: ["b", "a"] }); await sendIt(30)
  assert.equal((await chosen())[0]?.[0], "img/a.svg")
  // One of several without a picture leaves the turn to the next one that has one, and only a note on a yes or no chooses nothing.
  await write({ ...base, waiting: ["ok"], questions: [{ id: "ok", round: 1, kind: "go", for: "publish", title: "Publish it?", pictures: [image("img/a.svg")] }, { ...color, kind: "several", options: [{ v: "p", name: "Plain" }, ...color.options] }] })
  await answer(35, 30, { color: ["p", "b"] }, { notes: { ok: "Not yet" } }); await sendIt(35)
  assert.deepEqual((await chosen())[0]?.slice(0, 2), ["img/b.svg", "Blue"])
  await write({ ...base, questions: [{ ...color, kind: "several", exploring: true }] })
  await answer(40, 35, {}, { none: ["color"] }); await sendIt(40); assert.equal((await chosen())[0], undefined)
  await answer(50, 40, {}, { notes: { color: "Hm" } }); await sendIt(50); assert.equal((await chosen())[0], undefined)
})

// Two pictures in one GIF, red and then blue, 400 by 200.
const MOVING = "eNpz93SzsEycwHiCoZGB4Y6cHAMMKP7n9nMNCXZ2DHA10jNgZgQJ/WRhEAHSOiB5kBYGjv8MjBwyHhsWHGzmENaKObFh4eF2AWWvOR4bFx3tljDOunNi4+Lj/QrOXTKem5acnKwRvCrm5Kalp6cbJJ+a47l52dnZFsWv7pzcvPz8fIdmLlmvLSsuLvaYrBV7asvKy8sDFnvN9dq66urqiM1Zd09tXX19fcLhLlnvbWtubs64vCr29La1t7cXPD4113v7uru7Kz6/unt6+/r7+xuYueV8dmx4eLhDWDvuzI6Nj49PUPae57Nz09PTM4yz753Zufn5+QXO3XK+u7a8vLwieHXc2V1bX1/fkHx6nu/ubW9v7yh+fe/s7u3v7x9o5pb327Pj4+MTk7Xjz+3Z+fn5hcXe8/327vr6+sbm7Pvn9u7+/v7B4e4b8v779vz8/OLy6vjz+/b+/v7h8en5/vv3/f394/Pr++f37///n4FN40EDi1jGg0YOtRUPmnjMXjxoFnDTeNgiEpbxsFUibcXDNpmyFw/bFdo0HnWoTMt41KmxbMWjLp1tLx51GxzTeNxjci3jca/FsxWP+2y+vXjc78Cm+WSCi1jmk4keaiufTPIxe/lkcoCb5tMpIWGZT6dGpK18Oi2m7OXT6Qltms9mpEzLfDYzY9nKZ7Nytr18NrvgmObzOSXXMp/PrXi28vm8mm8vn89vYNN6saBFLOvFwg61VS8W9Zi9erH4BCsLKLIZRRgYEZHdKGdzB546RiN+2Ea8NQCaPznB"

test("PT-15 a picture that moves says so, and gives its first moment to who asks for a still, never the original", async () => {
  const gif = inflateSync(Buffer.from(MOVING, "base64")), plain = Buffer.concat([gif.subarray(0, 537), Buffer.from(";")]), base = await read()
  await fs.writeFile(path.join(topic, "img/moving.gif"), gif); await fs.writeFile(path.join(topic, "img/plain.gif"), plain); await fs.writeFile(path.join(topic, "img/broken.gif"), gif.subarray(0, 40)); await fs.writeFile(path.join(topic, "img/big.png"), png(1000, 333))
  assert.deepEqual([(await pictureShape(path.join(topic, "img/moving.gif"))).moves, (await pictureShape(path.join(topic, "img/plain.gif"))).moves, (await pictureShape(path.join(topic, "img/broken.gif"))).moves], [true, false, false])
  await write({ ...base, questions: [{ ...base.questions[0], options: [{ v: "a", name: "Moves", img: "img/moving.gif" }, { v: "b", name: "Still", img: "img/plain.gif" }] }, { ...base.questions[1], pictures: [{ img: "img/moving.gif" }] }] })
  assert.deepEqual((await get("sheet/data")).pictureInfo, { "img/moving.gif": { bytes: gif.length, moves: true }, "img/plain.gif": { bytes: plain.length } })
  await answer(10, 0, { color: "a" }, { notes: { dark: "Fine" } }); await sendIt(10)
  const { decisions: [row] } = await get("_decisions"), [seen] = (await get("_looked")).rows, { pictures } = await get("sheet/round/1?seq=10")
  for (const [where, one] of Object.entries({ image: row.image, chosen: row.chosen, looked: seen.picture, round: pictures["img/moving.gif"] })) assert.deepEqual([one.moves, one.bytes], [true, gif.length], where)
  assert.deepEqual([pictures["img/plain.gif"].bytes, "moves" in pictures["img/plain.gif"]], [plain.length, false])
  const ask = async (name, more = "") => { const r = await fetch(`http://localhost:${port}/picks/sheet/files/img/${name}?w=320${more}`); return [r.status, r.headers.get("content-type")?.split(";")[0], r.headers.get("x-picture-still"), r.headers.get("x-picture-width"), Buffer.from(await r.arrayBuffer()), r.headers.get("retry-after")] }
  // Without asking for a still it comes whole, so the page keeps the movement.
  const whole = await ask("moving.gif"); assert.deepEqual([whole[0], whole[2], whole[4].equals(gif)], [200, null, true])
  // One that can't be made is an answer without a picture, first to ask again and then for good.
  process.env.PICKS_SIPS = "/usr/bin/false"
  const no = [await ask("moving.gif", "&still=1"), await ask("moving.gif", "&still=1"), await ask("a.svg", "&still=1"), await ask("broken.gif", "&still=1")]
  // What failed on a busy computer is tried again after a while.
  process.env.PICKS_STILL_AGAIN = "1"; await new Promise(go => setTimeout(go, 20)); const later = await ask("moving.gif", "&still=1"); delete process.env.PICKS_STILL_AGAIN; delete process.env.PICKS_SIPS
  assert.equal(later[0], 503)
  assert.deepEqual(no.slice(0, 3).map(r => [r[0], r[2], r[5]]), [[503, null, "2"], [422, null, null], [422, null, null]]); assert.ok(no.every(r => !/^image/.test(r[1]) && r[4].length < 40))
  if (process.platform !== "darwin") return
  await fs.writeFile(path.join(topic, "img/moving.gif"), Buffer.concat([gif, Buffer.from([0])])); await fs.writeFile(path.join(topic, "img/little.png"), png(200, 100))
  const until = async (...args) => { for (let i = 0; ; i++) { const r = await ask(...args); if (r[0] !== 503 || i > 20) return r } }
  for (const [name, wide] of [["moving.gif", "320"], ["little.png", "200"], ["big.png", "320"]]) { const r = await until(name, "&still=1"); assert.deepEqual(r.slice(0, 4), [200, "image/avif", "1", wide], name) }
  const out = path.join(sandbox.home, "still.avif"); await fs.writeFile(out, (await until("moving.gif", "&still=1"))[4]); execFileSync("/usr/bin/sips", ["-s", "format", "bmp", out, "--out", out + ".bmp"])
  const b = await fs.readFile(out + ".bmp"), at = b.readUInt32LE(10); assert.ok(b[at + 2] > 180 && b[at] < 90, "the first moment is the red one")
})

test("PT-16 the check names a picture that moves, and only in what is asked now", async () => {
  const base = await read(), gif = inflateSync(Buffer.from(MOVING, "base64")); await fs.writeFile(path.join(topic, "img/moving.gif"), gif); await fs.writeFile(path.join(topic, "img/plain.gif"), Buffer.concat([gif.subarray(0, 537), Buffer.from(";")]))
  const said = async () => (await run(sandbox.env, root, "check", "sheet", "--file")).stdout, options = [{ v: "a", name: "Moves", img: "img/moving.gif" }, { v: "b", name: "Still", img: "img/plain.gif" }]
  await write({ ...base, questions: [{ ...base.questions[0], options }, ...base.questions.slice(1)] })
  const first = await said(); assert.match(first, /img\/moving\.gif moves, and an app can show only its first moment/); assert.doesNotMatch(first, /plain\.gif moves/)
  await write({ ...base, round: 2, questions: [{ ...base.questions[0], options }, ...base.questions.slice(1)] }); assert.doesNotMatch(await said(), /gif moves/)
})

const pair = async () => { const set = await read(); await write({ ...set, questions: [...set.questions, { id: "light", round: 1, kind: "look", title: "In Light", pictures: [{ img: "img/a.svg" }] }] }) }
const savedOn = async () => Object.fromEntries((await get("_looked")).rows.map(r => [r.question, r.saved]))

test("PT-17 a comment keeps the submission that brought it, so a later reply is never shown as its own", async () => {
  await pair(); const mark = { picture: "img/dark.svg", kind: "point", x: 0.5, y: 0.5, of: [40, 20], text: "Here" }, at = async () => (await get("_looked")).rows.find(r => r.question === "dark").at
  const save = async (seq, before, notes, marks) => assert.equal((await answer(seq, before, {}, { notes, marks })).status, 200), reply = async (seq, words) => {
    const was = process.env.CLAUDE_CODE_SESSION_ID; process.env.CLAUDE_CODE_SESSION_ID = ME
    try { await server.pages.delivery.markRecorded("sheet", 1, seq); await server.pages.delivery.say("sheet", { reply: words }, seq) } finally { if (was === undefined) delete process.env.CLAUDE_CODE_SESSION_ID; else process.env.CLAUDE_CODE_SESSION_ID = was }
  }
  await save(10, 0, { dark: "Dark" }); await save(11, 10, { dark: "Darker" }); assert.deepEqual(await savedOn(), {}, "a draft brings nothing")
  await sendIt(11); await reply(11, "About dark"); const first = await at()
  await save(20, 11, { dark: "Darker", light: "Lighter" }); assert.deepEqual(await savedOn(), { dark: { round: 1, seq: 11, exact: true } })
  await sendIt(20); await reply(20, "About light")
  assert.deepEqual(await savedOn(), { dark: { round: 1, seq: 11, exact: true }, light: { round: 1, seq: 20, exact: true } }); assert.equal(await at(), first)
  const said = async id => (await get(`sheet/round/1?seq=${(await savedOn())[id].seq}`)).received.reply.text; assert.deepEqual([await said("dark"), await said("light")], ["About dark", "About light"])
  // Each one surely arrives, whichever apps this computer has.
  const arrive = async seq => { await sendIt(seq); await server.pages.delivery.markRecorded("sheet", 1, seq) }
  // New words, a place in the picture, and the same words on a new picture each belong to the submission that brought them.
  await save(30, 20, { dark: "Darkest", light: "Lighter" }); await arrive(30); assert.deepEqual(Object.values(await savedOn()).map(s => s.seq).sort(), [20, 30])
  await save(40, 30, { dark: "Darkest", light: "Lighter" }, { dark: [mark] }); await arrive(40); assert.equal((await savedOn()).dark.seq, 40)
  await save(50, 40, { light: "Lighter" }, { dark: [mark] }); await save(51, 50, { dark: "Darkest", light: "Lighter" }, { dark: [mark] }); await arrive(51); assert.equal((await savedOn()).dark.seq, 40, "typed away and back in a draft")
  await fs.writeFile(path.join(topic, "img/dark.svg"), svg("navy")); await save(60, 51, { light: "Lighter" }); await save(61, 60, { dark: "Darkest", light: "Lighter" }, { dark: [mark] }); await arrive(61)
  assert.deepEqual(Object.entries(await savedOn()).map(([id, s]) => id + s.seq).sort(), ["dark61", "light20"])
  // A tap after the comment stays the last thing they said, whatever is sent later.
  await post(port, "/picks/sheet/looked", { question: "dark", to: "good", round: 1, print: (await get("sheet/data")).looks.dark.print }); await answer(70, 61, { color: "a" }, { notes: { dark: "Darkest", light: "Lighter" }, marks: { dark: [mark] } }); await sendIt(70)
  assert.equal((await get("_looked")).rows.find(r => r.question === "dark").how, "good")
})

test("PT-18 what nobody can tell about a comment's submission is left out, never guessed", async () => {
  await pair(); const file = path.join(topic, "answers.json"), state = path.join(loadProject(root).state, "requests/sheet/1"), all = async () => JSON.parse(await fs.readFile(file, "utf8"))
  await answer(10, 0, {}, { notes: { dark: "Darker" } }); await sendIt(10)
  // As an earlier version saved it.
  const old = await all(); delete old.rounds[1].sentIn; await fs.writeFile(file, JSON.stringify(old)); assert.deepEqual(await savedOn(), { dark: undefined })
  await answer(20, 10, {}, { notes: { dark: "Darker", light: "Lighter" } }); await sendIt(20); assert.deepEqual(await savedOn(), { dark: undefined, light: { round: 1, seq: 20, exact: true } })
  const arrived = seq => server.pages.delivery.markRecorded("sheet", 1, seq)
  // A send that fails told nobody, so the next one brings what was new in it, and only that.
  await answer(30, 20, {}, { notes: { dark: "Darkest", light: "Lighter" } }); await arrived(20)
  await fs.chmod(state, 0o500); const failed = await sendIt(30); await fs.chmod(state, 0o700); assert.notEqual(failed.status, 200); assert.deepEqual(await savedOn(), { dark: undefined, light: { round: 1, seq: 20, exact: true } })
  await answer(31, 30, { color: "a" }, { notes: { dark: "Darkest", light: "Lighter" } }); await sendIt(31); assert.deepEqual(await savedOn(), { dark: { round: 1, seq: 31, exact: true }, light: { round: 1, seq: 20, exact: true } })
  // Nobody can confirm that one arrived, or its receipts are gone, as on a new computer.
  const receipts = async seq => { for (const f of await fs.readdir(state)) if (f.startsWith(seq + ".") && f !== seq + ".json") await fs.rm(path.join(state, f)) }
  await answer(40, 31, {}, { notes: { dark: "Darkest", light: "Light" } }); await arrived(31); await sendIt(40); await receipts(40); await fs.writeFile(path.join(state, "40.unconfirmed.json"), JSON.stringify({ message: "x", at: new Date(), retried: true }))
  await answer(41, 40, { color: "b" }, { notes: { dark: "Darkest", light: "Light" } }); await sendIt(41); assert.deepEqual(await savedOn(), { dark: { round: 1, seq: 31, exact: true }, light: undefined })
  await arrived(41); await answer(42, 41, {}, { notes: { dark: "Dark", light: "Light" } }); await sendIt(42); await receipts(42); await answer(43, 42, { color: "a" }, { notes: { dark: "Dark", light: "Light" } }); await sendIt(43); assert.deepEqual(await savedOn(), { dark: undefined, light: undefined })
  // A receipt that can't be read never holds up the next answer.
  await arrived(43); await answer(44, 43, {}, { notes: { dark: "Dim", light: "Light" } }); await sendIt(44); await receipts(44); await fs.writeFile(path.join(state, "44.unconfirmed.json"), "{ half")
  await answer(45, 44, { color: "b" }, { notes: { dark: "Dim", light: "Light" } }); assert.equal((await sendIt(45)).status, 200); assert.deepEqual(await savedOn(), { dark: undefined, light: undefined })
  // Nobody was connected when they wrote it.
  const set = await read(); await write({ ...set, round: 2, questions: set.questions.map(q => ({ ...q, round: 2 })) })
  const at = async () => (await get("_looked")).rows.find(r => r.question === "dark").at, save = (seq, expectedSeq, notes) => post(port, "/picks/sheet/answers", { round: 2, expectedSeq, seq, notes })
  await save(50, 0, { dark: "New" }); const wrote = await at(); await save(51, 50, { dark: "New", light: "Also" }); assert.deepEqual([await savedOn(), await at()], [{ dark: undefined, light: undefined }, wrote])
  await run({ ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }, root, "connect", "sheet", "Sheet"); await run(sandbox.env, root, "stop")
  const sent = await post(port, "/picks/sheet/send", { round: 2, seq: 51, stamp: (await get("sheet/data")).stamp, mode: "steer" }); await server.pages.delivery.settled(); assert.equal(sent.status, 200)
  assert.deepEqual(await savedOn(), { dark: { round: 2, seq: 51, exact: true }, light: { round: 2, seq: 51, exact: true } })
})

test("PT-19 a yes to a step says which button they pressed, as it was then, and nothing else does", async () => {
  const base = await read(), lines = async () => (await get("_decisions")).decisions[0].lines, labels = async () => (await lines()).map(l => l.goLabel)
  const go = (id, more) => ({ id, round: 1, kind: "go", title: id + "?", for: "publish the page to the test address", ...more }), ask = (...questions) => write({ ...base, waiting: questions.map(q => q.id), questions: [base.questions[0], ...questions] })
  await ask(go("own", { goLabel: "Yes, publish it\u2026!" }), go("plain"), go("word", { for: "publish" }), go("no", { goLabel: "Publish", notYetLabel: "Wait" }), go("note", { goLabel: "Publish" }))
  await answer(10, 0, { color: "a", own: "go", plain: "go", word: "go", no: "notyet" }, { notes: { note: "Later" } }); assert.deepEqual((await get("_decisions")).decisions, [], "a draft is no decision"); await sendIt(10)
  const sent = await lines(); assert.deepEqual(sent.map(l => l.goLabel), [undefined, "Yes, publish it\u2026!", "Go", undefined, undefined, undefined])
  assert.deepEqual([sent[1].answer, sent[2].answer, Object.keys(sent[1]).sort()], ["Yes, publish it\u2026!: publish the page to the test address", "Go: publish the page to the test address", ["answer", "goLabel", "questionId", "title", "words"]])
  // Go by itself, and a Go the project wrote.
  const set = await read(), defaults = async () => (await lines()).map(l => [l.goLabel, l.goLabelDefault]).filter(([label]) => label); assert.deepEqual(await defaults(), [["Yes, publish it\u2026!", undefined], ["Go", true]])
  await ask(go("wrote", { goLabel: "Go" }), go("named", { options: [{ v: "go", name: "Go" }, { v: "notyet", name: "Not yet" }] }), go("plain")); await answer(11, 10, { wrote: "go", named: "go", plain: "go" }); await sendIt(11)
  assert.deepEqual(await defaults(), [["Go", undefined], ["Go", undefined], ["Go", true]]); await write(set); await answer(12, 11, { color: "a", own: "go", plain: "go", word: "go", no: "notyet" }, { notes: { note: "Later" } }); await sendIt(12)
  // Other words on the button today don't change what they pressed.
  await ask(go("own", { goLabel: "Ship" }), go("plain", { goLabel: "Ship" }), go("word"), go("no"), go("note")); assert.deepEqual((await labels()).slice(1, 3), ["Yes, publish it\u2026!", "Go"])
  // Without the copy from then, or with a damaged one, nobody can tell.
  const copy = path.join(loadProject(root).state, "requests/sheet/1/12.json"), good = await fs.readFile(copy, "utf8")
  for (const text of ["{ half", JSON.stringify({ round: 1, answers: { seq: 12 }, questions: [] })]) { await fs.writeFile(copy, text); assert.deepEqual((await labels()).filter(Boolean), []) }
  await fs.writeFile(copy, good)
  // Go on is pressed on the home page, not on a question's button.
  await ask({ ...go("on-r1"), title: "Go on" }); await answer(20, 12, { "on-r1": "go" }); await sendIt(20); assert.deepEqual(await labels(), [undefined])
})

test("PT-20 words in a named field are in the list, apart from the answers, as they were sent", async () => {
  const base = await read(), fields = more => ({ ...base, noteFields: [{ id: "else", label: "Anything else?", short: "Else" }, { id: "next", label: "What comes next" }, { id: "bare" }, { id: "blank", label: " " }], ...more }), rows = async (ask = "?named=1") => (await get("_decisions" + ask)).decisions
  await write(fields()); await answer(10, 0, { color: "a" }, { notes: { color: "Warmer", else: "Two lines\n\u201cas typed\u201d", bare: "No label", blank: "No label" } }); assert.deepEqual(await rows(), [], "a draft is no decision"); await sendIt(10)
  const [row] = await rows(); assert.deepEqual([row.namedNotes, row.lines], [[{ title: "Anything else?", words: ["Two lines\n\u201cas typed\u201d"] }], [{ questionId: "color", title: "Which color?", answer: "A \u00b7 Red", words: ["Warmer"] }]])
  // Another label today changes nothing, and a later draft isn't there.
  await write(fields({ noteFields: [{ id: "else", label: "Other" }] })); await answer(11, 10, { color: "a" }, { notes: { else: "Not sent" } }); assert.deepEqual((await rows())[0].namedNotes, row.namedNotes)
  // Nothing but named notes, in the order of the page.
  await write(fields()); await answer(20, 11, {}, { notes: { next: "The menu", else: "Thanks" } }); await sendIt(20)
  const [only, ...rest] = await rows(); assert.deepEqual([rest.length, only.lines, only.yes, only.went, only.picture, only.seq, only.namedNotes], [0, [], false, null, null, 20, [{ title: "Anything else?", words: ["Thanks"] }, { title: "What comes next", words: ["The menu"] }]])
  for (const ask of ["", "?named=0", "?named="]) assert.deepEqual(await rows(ask), [], "an app that doesn't ask gets no row it can't show")
  const copy = path.join(loadProject(root).state, "requests/sheet/1/20.json"); await fs.writeFile(copy, "{ half"); assert.deepEqual(await rows(), [], "without its copy nobody can tell what it was about")
  // With an answer beside them, the row stays and only the notes are gone.
  await answer(30, 20, { color: "b" }, { notes: { else: "Hm" } }); await sendIt(30); assert.deepEqual((await rows(""))[0].namedNotes, [{ title: "Anything else?", words: ["Hm"] }], "beside an answer they always come"); await fs.rm(copy.replace("20.json", "30.json")); const [bare] = await rows(); assert.deepEqual([bare.lines.length, "namedNotes" in bare], [1, false])
})
