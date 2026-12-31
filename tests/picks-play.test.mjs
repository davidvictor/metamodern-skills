import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import fs from "node:fs/promises"
import http from "node:http"
import path from "node:path"
import test, { afterEach, beforeEach } from "node:test"
import { checkFile } from "../metamodern-run-picks/scripts/lib/check-file.mjs"
import { launch } from "../metamodern-run-picks/scripts/lib/browser.mjs"
import { pack, place, tryOut } from "../metamodern-run-picks/scripts/lib/pack.mjs"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { phonePage, startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { ME, makeHome, post, request, run, SKILL } from "./picks-fixture.mjs"

// Looked for here, because the tests have a home folder of their own.
const browser = await launch(process.cwd()); await browser?.close()
const real = process.env.HOME
let sandbox, root, server, port, topic, saved
const mine = () => ({ ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME })
const svg = color => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="${color}"/></svg>`
const hash = text => "sha256-" + createHash("sha256").update(text).digest("hex")
const PAGE = "<!doctype html><title>x</title><script>parent.postMessage({type:'ready',format:'play/1'},'*')</script>"
const KNOBS = [{ id: "bounce", name: "Bounce", kind: "range", min: 0, max: 0.6, step: 0.05, value: 0.2, says: "with bounce at {value}" },
  { id: "day", name: "Day", kind: "choice", value: "usual", options: [["usual", "Usual"], ["busy", "Busy"]], says: { busy: "on the busy day" } }, { id: "dim", name: "Dim", kind: "switch", value: true }]
const question = (more = {}, play = {}) => ({ id: "sheet", round: 1, kind: "one", title: "How should it open?", options: [{ v: "a", name: "Follows", img: "img/a.svg", try: "Let go halfway." }, { v: "b", name: "By itself", img: "img/b.svg" }],
  play: { format: "play/1", file: "play/r1.html", hash: hash(PAGE), devices: ["iphone", "duo-open"], looks: ["light", "dark"], knobs: KNOBS, pictures: ["img/in.svg"], ...play }, ...more })
beforeEach(async () => {
  sandbox = await makeHome(); saved = { ...process.env }
  root = path.join(sandbox.home, "shop"); topic = path.join(root, "picks/moves")
  await fs.mkdir(path.join(topic, "img"), { recursive: true }); await fs.mkdir(path.join(topic, "play")); await run(sandbox.env, root, "init", "--person", "Sam", "--name", "Shop")
  for (const name of ["a", "b", "in"]) await fs.writeFile(path.join(topic, `img/${name}.svg`), svg("red"))
  await fs.writeFile(path.join(topic, "play/r1.html"), PAGE); await allow(true); await write([question()])
  await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "idle", pid: 1 }] })
  await run(mine(), root, "connect", "moves", "Moves"); await run(sandbox.env, root, "stop")
  Object.assign(process.env, sandbox.env); server = await startServer(loadProject(root), { quiet: true, port: 0 }); port = server.port
})
afterEach(async () => { server.close(); for (const key of Object.keys(sandbox.env)) if (saved[key] === undefined) delete process.env[key]; Object.assign(process.env, saved); await fs.rm(sandbox.home, { recursive: true, force: true }) })
const allow = async play => { const file = path.join(root, "picks.config.json"); await fs.writeFile(file, JSON.stringify({ ...JSON.parse(await fs.readFile(file, "utf8")), play })) }
const write = (questions, more = {}) => fs.writeFile(path.join(topic, "questions.json"), JSON.stringify({ title: "Moves", round: 1, waiting: [], meanwhile: "x", questions, ...more }))
const ask = route => request(port, "/picks/" + route, { headers: { host: `localhost:${port}` } }), get = async route => (await ask(route)).data
const answer = (seq, before, more) => post(port, "/picks/moves/answers", { round: 1, expectedSeq: before, seq, ...more }), kept = async () => (await get("moves/data")).answers.rounds[1].tried
const tried = (choices, of = hash(PAGE)) => ({ sheet: { hash: of, choices: Object.fromEntries(Object.entries(choices).map(([v, knobs]) => [v, { knobs }])) } })
const check = () => { const project = loadProject(root); return checkFile({ id: "moves", home: topic, dir: topic }, project) }

test("PY-01 settings go with what they picked, kept going or wrote about, and trying alone is no answer", async () => {
  assert.equal((await get("moves/data")).keepsTried, true)
  await answer(10, 0, { tried: tried({ a: { bounce: 0.35 } }) })
  assert.equal(await kept(), undefined); assert.equal((await get("moves/data")).open ?? (await get("_home")).rows[0].open, 1, "still open")
  await answer(20, 10, { picks: { sheet: "a" }, notes: { "sheet:b": "Too bouncy" }, tried: tried({ a: { bounce: 0.35, day: "busy" }, b: { bounce: 0.6 } }) })
  assert.deepEqual(await kept(), tried({ a: { bounce: 0.35, day: "busy" }, b: { bounce: 0.6 } }))
  await answer(30, 20, { picks: { sheet: "a" }, no: { sheet: ["b"] }, tried: tried({ a: { bounce: 0.35 }, b: { bounce: 0.6 } }) })
  assert.deepEqual(await kept(), tried({ a: { bounce: 0.35 } }), "a no carries none")
  // What doesn't fit costs only itself, and what stayed as it was isn't a change.
  const sent = await answer(40, 30, { picks: { sheet: "a" }, notes: { sheet: "Nice" }, tried: tried({ a: { bounce: 9, day: "night", dim: false, more: 1 }, z: { bounce: 0.3 } }) })
  assert.equal(sent.status, 200); assert.deepEqual(await kept(), tried({ a: { dim: false } })); assert.equal((await get("moves/data")).answers.rounds[1].notes.sheet, "Nice")
  await answer(50, 40, { picks: { sheet: "a" }, tried: tried({ a: { bounce: 0.2 } }) }); assert.equal(await kept(), undefined)
  for (const odd of ["x", [], { sheet: null }, { sheet: { hash: "no", choices: { a: { knobs: { bounce: 0.3 } } } } }, { sheet: { hash: hash(PAGE), choices: { a: null } } }, { nobody: { hash: hash(PAGE), choices: {} } }]) {
    const { data } = await get("moves/data").then(d => answer(d.answers.rounds[1].seq + 10, d.answers.rounds[1].seq, { picks: { sheet: "a" }, tried: odd })); assert.equal(data.saved, true); assert.equal(await kept(), undefined) }
})

test("PY-02 a page that doesn't know settings keeps them, one that does can leave them out, and a changed prototype never costs an answer", async () => {
  await answer(10, 0, { picks: { sheet: "a" }, tried: tried({ a: { bounce: 0.35 } }) })
  await answer(20, 10, { picks: { sheet: "a" }, notes: { sheet: "Yes" } }); assert.deepEqual(await kept(), tried({ a: { bounce: 0.35 } }))
  await answer(30, 20, { picks: { sheet: "a" }, tried: {} }); assert.equal(await kept(), undefined)
  // Tried before the file changed: kept as it was sent, also a setting that is gone now.
  const old = hash("before"); assert.equal((await answer(40, 30, { picks: { sheet: "a" }, notes: { sheet: "Go" }, tried: tried({ a: { bounce: 0.9, speed: "slow", ["x".repeat(99)]: 1, long: "y".repeat(500), deep: { a: 1 } } }, old) })).status, 200)
  assert.deepEqual(await kept(), tried({ a: { bounce: 0.9, speed: "slow" } }, old))
  await post(port, "/picks/moves/send", { round: 1, seq: 40, stamp: (await get("moves/data")).stamp, mode: "steer" }); await server.pages.delivery.settled()
  const record = await run(mine(), root, "record", "moves", "--seq=40", "--no-log")
  assert.match(record.stdout, /A · Follows; tried on an earlier version: A bounce: 0\.9, speed: slow/); assert.match(await fs.readFile(path.join(topic, "picks.md"), "utf8"), /tried on an earlier version/)
  assert.deepEqual((await get("moves/round/1?seq=40")).answers.tried, tried({ a: { bounce: 0.9, speed: "slow" } }, old))
})

test("PY-03 the record and the decisions say the settings in the question's own words", async () => {
  await answer(10, 0, { picks: { sheet: "a" }, tried: tried({ a: { bounce: 0.35, day: "busy", dim: false } }) })
  await post(port, "/picks/moves/send", { round: 1, seq: 10, stamp: (await get("moves/data")).stamp, mode: "steer" }); await server.pages.delivery.settled()
  const words = "A · Follows; tried: A with bounce at 0.35, on the busy day, Dim: off"
  assert.equal((await get("_decisions")).decisions[0].lines[0].answer, words); assert.ok((await run(mine(), root, "record", "moves", "--seq=10", "--no-log")).stdout.includes(words))
})

test("PY-04 only the exact file goes out, only to be saved, and the phone's rule covers what is inside it", async () => {
  const drive = path.join(sandbox.home, "drive"), away = path.join(sandbox.home, "away"), who = { host: "mac.tail1.ts.net", login: "sam@example.com", https: 443, port: 1, pictures: drive }, project = loadProject(root)
  await fs.mkdir(path.join(drive, "moves/img"), { recursive: true }); await fs.mkdir(away); await fs.writeFile(path.join(drive, "moves/img/moved.svg"), svg("tan")); await fs.writeFile(path.join(away, "private.svg"), svg("navy")); await fs.writeFile(path.join(away, "p.html"), PAGE)
  await fs.symlink(path.join(drive, "moves/img/moved.svg"), path.join(topic, "img/moved.svg")); await fs.symlink(path.join(away, "private.svg"), path.join(topic, "img/private.svg")); await fs.symlink(path.join(away, "p.html"), path.join(topic, "play/linked.html"))
  await fs.writeFile(path.join(project.state, "phone.json"), JSON.stringify(who)); server.close(); server = await startServer(project, { quiet: true, port: 0 }); port = server.port
  const phone = http.createServer(phonePage(who, server.pages, project.topics)); await new Promise(done => phone.listen(0, "127.0.0.1", done))
  const file = async (more = "?for=phone", id = "sheet") => { const { status, headers } = await ask(`moves/play/${id}${more}`); return [status, headers["x-play-for"]] }, state = async () => (await get("moves/data")).plays.sheet
  try {
    const { status, headers, text } = await ask("moves/play/sheet")
    assert.deepEqual([status, headers["content-type"], headers["content-disposition"], headers["content-security-policy"], headers["x-content-type-options"], headers["x-play-hash"], headers["x-play-for"], text], [200, "application/octet-stream", 'attachment; filename="prototype.html"', "sandbox; default-src 'none'", "nosniff", hash(PAGE), undefined, PAGE])
    assert.deepEqual([await file(), await state()], [[200, "phone"], { ok: true, size: PAGE.length, phone: true }])
    assert.equal((await ask("moves/files/play/r1.html")).status, 404, "not as a picture"); assert.equal((await post(port, "/picks/moves/play/sheet", {})).status, 404)
    for (const odd of ["?for=", "?for=mac", "?for=phone&for=mac"]) assert.equal((await file(odd))[0], 400)
    for (const id of ["nobody", "sheet/more", "__proto__"]) assert.equal((await file("", id))[0], 404, id)
    assert.equal((await request(phone.address().port, "/picks/moves/play/sheet", { headers: { host: who.host, "tailscale-user-login": who.login } })).status, 404, "never at the phone address, where it could be opened")
    // One picture inside that the phone may not have, one nobody can find, and no list at all.
    for (const [pictures, may] of [[["img/in.svg", "img/moved.svg"], true], [[], true], [["img/in.svg", "img/private.svg"], false], [["img/gone.svg"], false], [["../../secret.svg"], false], [undefined, false], ["img/in.svg", false]]) {
      await write([question({}, { pictures })]); assert.deepEqual([await file(), (await state()).phone, (await file(""))[0]], [may ? [200, "phone"] : [403, undefined], may, 200], String(pictures)) }
    await write([question({}, { file: "play/linked.html" })]); assert.deepEqual([await file(), (await file(""))[0]], [[403, undefined], 200])
    for (const out of ["../../../away/p.html", "img/a.svg", "play/none.html", 7]) { await write([question({}, { file: out })]); assert.equal((await file(""))[0], 404, String(out)); assert.deepEqual(await state(), { ok: false, size: null, phone: false }) }
    // Another file under the same name is not the one the question names.
    await write([question()]); await fs.writeFile(path.join(topic, "play/r1.html"), PAGE + " "); assert.deepEqual([(await file())[0], (await file(""))[0], (await state()).ok], [409, 409, false])
    for (const kind of ["go", "look"]) { await write([question({ kind })]); assert.equal((await file(""))[0], 404, kind) }
  } finally { phone.close(); phone.closeAllConnections() }
})

test("PY-05 the check refuses a prototype until the project takes them, and says what is wrong with one", async () => {
  assert.deepEqual(check().problems, [])
  await allow(false); assert.match(check().problems.join(), /doesn't take prototypes in a decision yet/); await allow(true)
  const wrong = async (q, words) => { await write([q]); const { problems } = check(); assert.ok(problems.some(p => words.test(p)), `${words}: ${problems.join(" | ")}`) }
  const knob = k => question({}, { knobs: [{ ...KNOBS[0], ...k }] })
  await wrong(question({}, { format: "play/2" }), /format must be/); await wrong(question({}, { states: [] }), /there is no "states"/); await wrong(question({}, { hash: hash("x") }), /isn't the file/)
  await wrong(question({}, { file: "../x.html" }), /inside the topic's folder/); await wrong(question({}, { devices: ["watch"] }), /devices is a list/); await wrong(question({}, { knobs: [1, 2, 3, 4, 5].map(n => ({ ...KNOBS[2], id: "k" + n })) }), /four settings at most/)
  for (const kind of ["constructor", "__proto__", "dial"]) await wrong(knob({ kind }), /value is one it can have/)
  await wrong(knob({ value: 5 }), /value is one it can have/); await wrong(knob({ says: "bouncy" }), /\{value\}/); await wrong(question({}, { knobs: [{ ...KNOBS[1], says: { night: "x" } }] }), /one text for each value/)
  await wrong(question({ options: [{ v: "a", name: "A", img: "img/a.svg" }, { v: "b", name: "B" }] }), /needs a still picture/); await wrong({ ...question(), play: undefined }, /what to try in a prototype/)
  await fs.writeFile(path.join(topic, "play/big.html"), "x".repeat(3_000_001)); await wrong(question({}, { file: "play/big.html" }), /3 MB is the most/)
  const calls = PAGE + "<script>fetch('/x');localStorage.a=1</script>"; await fs.writeFile(path.join(topic, "play/calls.html"), calls); await write([question({}, { file: "play/calls.html", hash: hash(calls), pictures: undefined })])
  const { problems, notes } = check(); assert.deepEqual(problems, []); assert.match(notes.join(), /fetch, localStorage/); assert.match(notes.join(), /only on the Mac/)
})

test("PY-06 a topic that really lies outside the project says so, without saying where", async () => {
  const away = path.join(sandbox.home, "private/deck"); await fs.mkdir(away, { recursive: true }); await fs.writeFile(path.join(away, "questions.json"), JSON.stringify({ title: "Deck", round: 1, waiting: [], questions: [] }))
  await fs.mkdir(path.join(root, "picks/deck")); await fs.symlink(away, path.join(root, "picks/deck/picks")); await fs.mkdir(path.join(root, "picks/one")); await fs.symlink(path.join(away, "questions.json"), path.join(root, "picks/one/questions.json"))
  const home = await ask("_home"), by = Object.fromEntries(home.data.rows.map(r => [r.id, r.outside]))
  assert.deepEqual(by, { moves: false, deck: true, one: true }); assert.doesNotMatch(home.text, /private/)
  assert.deepEqual([(await get("deck/round/1").catch(() => null))?.outside ?? null, (await ask("moves/files/img/a.svg?for=phone")).headers["x-topic-outside"], (await ask("moves/play/sheet?for=phone")).headers["x-topic-outside"], (await ask("moves/files/img/a.svg")).headers["x-topic-outside"]], [null, "false", "false", undefined])
  // A topic whose folder is swapped for a link after the list was read says so on the next fetch.
  await answer(10, 0, { picks: { sheet: "a" } }); await post(port, "/picks/moves/send", { round: 1, seq: 10, stamp: (await get("moves/data")).stamp, mode: "steer" }); await server.pages.delivery.settled()
  assert.deepEqual([(await get("_decisions")).decisions[0].outside, (await get("moves/round/1?seq=10")).outside], [false, false])
  const linked = path.join(sandbox.home, "private/q.json"); await fs.rename(path.join(topic, "questions.json"), linked); await fs.symlink(linked, path.join(topic, "questions.json"))
  assert.deepEqual([(await ask("moves/files/img/a.svg?for=phone")).headers["x-topic-outside"], (await get("_decisions")).decisions[0].outside, (await get("moves/round/1?seq=10")).outside], ["true", true, true])
  await fs.rm(path.join(topic, "questions.json")); await fs.rename(linked, path.join(topic, "questions.json"))
  assert.deepEqual([(await get("moves/data")).outside, (await get("deck/data")).outside, Object.fromEntries((await get("_list")).map(r => [r.id, r.outside])).deck], [false, true, true])
})

test("PY-07 a prototype is packed into one sealed file that goes into the question as it is, and never leaves out where a picture came from", async () => {
  const folder = path.join(root, "work/r2-sheet"), recipe = (html, more = "") => fs.writeFile(path.join(folder, "recipe.mjs"), `export default ({ kit }) => ({ html: ${JSON.stringify(html)}.replace("KIT", () => kit), play: { title: "x", choices: [{ v: "a", name: "A", try: "Pull it" }, { v: "b", name: "B" }], knobs: ${JSON.stringify(KNOBS)}${more} } })`)
  const page = body => `<!doctype html><html lang="en"><meta charset="utf-8"><title>x</title><body>${body}<script>KIT
kit.play({ set(s) { document.body.dataset.v = s.choice }, reset() {} })</script></body></html>`, pack = (...more) => run({ ...sandbox.env, PLAYWRIGHT_BROWSERS_PATH: "/none" }, root, "prototype", "work/r2-sheet", ...more)
  await fs.mkdir(folder, { recursive: true }); await recipe(page("Hello </script><b>x</b>"))
  const done = await pack("--topic", "moves"); assert.equal(done.code, 0, done.stderr + done.stdout)
  const part = JSON.parse(await fs.readFile(path.join(folder, "out/r2-sheet.play.json"), "utf8")), html = await fs.readFile(path.join(topic, "play/r2-sheet.html"), "utf8")
  assert.deepEqual([part.play.file, part.play.hash, part.play.pictures, part.options[0].try], ["play/r2-sheet.html", hash(html), [], "Pull it"]); assert.match(html, /Content-Security-Policy" content="default-src 'none'/)
  const q = question(); await write([{ ...q, options: q.options.map((o, i) => ({ ...o, ...part.options[i] })), play: part.play }]); assert.deepEqual(check(), { ...check(), problems: [], notes: [] }); assert.equal((await ask("moves/play/sheet?for=phone")).status, 200)
  // Shown already, so another one needs another name.
  await recipe(page("Different")); assert.match((await pack("--topic", "moves")).stderr, /new name/); assert.equal(await fs.readFile(path.join(topic, "play/r2-sheet.html"), "utf8"), html)
  // The same when that question has moved into the topic's history, where it can still be opened.
  const now = JSON.parse(await fs.readFile(path.join(topic, "questions.json"), "utf8")); await fs.mkdir(path.join(topic, "history/1"), { recursive: true })
  await fs.writeFile(path.join(topic, "history/1/questions.json"), JSON.stringify({ questions: now.questions, positions: [0] })); await write([], { round: 2, questionHistory: [{ round: 1 }] })
  assert.equal((await ask("moves/play/sheet")).status, 200); assert.match((await pack("--topic", "moves")).stderr, /new name/); assert.equal((await ask("moves/play/sheet")).status, 200)
  await fs.rm(path.join(topic, "history"), { recursive: true }); await write(now.questions)
  for (const [body, words] of [['<img src="https://example.com/a.png">', /points outside/], ["<style>a{background:url(b.png)}</style>", /points outside/]]) { await recipe(page(body)); assert.match((await pack()).stderr, words) }
  await recipe(page("x"), ', choices: [{ v: "rises", name: "A" }, { v: "b", name: "B" }]'); assert.match((await pack()).stderr, /single letter/)
  // A picture that came in some other way has no source, so there is no list.
  await write([]); await recipe(page('<img src="data:image/png;base64,AAAA">')); await pack("--topic", "moves"); assert.equal(JSON.parse(await fs.readFile(path.join(folder, "out/r2-sheet.play.json"), "utf8")).play.pictures, undefined)
  for (const odd of ["DATA:IMAGE/PNG;BASE64,AAAA", "data:image/png,%89PNG", "data:image/webp;x=1;base64,AAAA", "data:;base64,AAAA", "data:image/svg+xml,%3Csvg%3E%3Cimage href='data%3Aimage/png;base64,AAAA'/%3E", ...["data:image/svg+xml;base64,", "DATA:IMAGE/SVG+XML;BASE64,", "data:image/svg+xml;charset=utf-8;base64,"].map(way => way + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,AAAA"/></svg>').toString("base64"))]) { await recipe(page(`<img src="${odd}">`)); await pack("--topic", "moves"); assert.equal(JSON.parse(await fs.readFile(path.join(folder, "out/r2-sheet.play.json"), "utf8")).play.pictures, undefined, odd) }
  for (const plain of ["data:image/svg+xml,", "data:image/svg+xml;charset=utf-8,"]) { await recipe(page(`<img src="${plain}%3Csvg/%3E">`)); await pack("--topic", "moves"); assert.deepEqual(JSON.parse(await fs.readFile(path.join(folder, "out/r2-sheet.play.json"), "utf8")).play.pictures, [], plain) }
  // One of the project's own is copied small. One that is only linked in is not, so the phone's rule still refuses it.
  const own = path.join(root, "design/photo.png"), away = path.join(sandbox.home, "private.png"), linked = path.join(root, "design/linked.png"); await fs.mkdir(path.dirname(own)); await fs.writeFile(own, "x"); await fs.writeFile(away, "y"); await fs.symlink(away, linked)
  const put = sources => place(loadProject(root), { id: "moves", home: topic, dir: topic }, { name: "r3", html: PAGE, question: { options: [], play: { hash: hash(PAGE) } }, sources }).question.play.pictures
  const [copy] = put([["AAAA", own]]); assert.match(copy, /^play\/pictures\/[0-9a-f]{12}\.webp$/); assert.deepEqual(await fs.readFile(path.join(topic, copy)), Buffer.from("AAAA", "base64"))
  assert.deepEqual([put([["AAAA", linked]]), put([["AAAA", away]])].map(l => l[0].startsWith("../")), [true, true])
  await write([question({}, { pictures: put([["AAAA", linked]]) })]); assert.equal((await ask("moves/play/sheet?for=phone")).status, 403)
})

test("PY-08 one that breaks only when it is touched, or asks for something, never passes", { skip: !browser && process.env.CANVAS_BROWSER_TESTS !== "required" && "no Chromium here" }, async () => {
  const make = async (name, code) => { const folder = path.join(root, "work", name); await fs.mkdir(folder, { recursive: true })
    await fs.writeFile(path.join(folder, "recipe.mjs"), `export default ({ kit }) => ({ html: '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>x</title><body style="margin:0;height:100vh"><script>' + kit + ${JSON.stringify(code)} + '</script></body></html>', play: { title: "x", choices: [{ v: "a", name: "A" }, { v: "b", name: "B" }] } })`)
    process.env.HOME = real; try { return await tryOut(await pack(folder), process.cwd()) } finally { process.env.HOME = sandbox.home } }
  const start = "let now; kit.play({ set(s) { now = s.choice }, reset() {} });"
  const [good, late, wide, calls, silent, built] = await Promise.all([["r1-good", start], ["r1-late", start + "addEventListener('click', () => { if (now === 'b') nobody() })"], ["r1-wide", start + "document.body.style.width = '2000px'"], ["r1-calls", start + "fetch('https://example.com/x').catch(() => {})"], ["r1-silent", ""], ["r1-built", start + "new Image().src = URL['createObjectURL'](new Blob(['x'], { type: 'image/svg+xml' }))"]].map(([n, c]) => make(n, c)))
  assert.deepEqual(good.wrong, []); assert.ok(late.wrong.length && late.wrong.every(w => /when b is tapped: .*nobody/.test(w)), late.wrong.join()); assert.match(wide.wrong.join(), /wider than the screen/); assert.match(calls.wrong.join(), /example\.com/); assert.match(silent.wrong.join(), /never said it was ready/); assert.match(built.wrong.join(), /blob:.* violates .*"img-src data:"/)
})

test("PY-09 names that JavaScript uses itself are only names", async () => {
  const day = { id: "day", name: "Day", kind: "choice", value: "usual", options: [["usual", "Usual"], ["constructor", "Building day"]], says: { usual: "x" } }, words = ["__proto__", "constructor", "usual"]
  await write([question({ kind: "several", options: words.map(v => ({ v, name: "The " + v, img: "img/a.svg" })) }, { knobs: [day] })])
  const body = JSON.stringify({ round: 1, expectedSeq: 0, seq: 10, picks: { sheet: words } }).slice(0, -1) + `,"tried":{"sheet":{"hash":"${hash(PAGE)}","choices":{"__proto__":{"knobs":{"day":"constructor"}},"constructor":{"knobs":{"day":"constructor"}}}}}}`
  assert.equal((await fetch(`http://localhost:${port}/picks/moves/answers`, { method: "POST", headers: { "content-type": "application/json", origin: `http://localhost:${port}` }, body })).status, 200)
  assert.deepEqual(Object.keys((await kept()).sheet.choices), ["__proto__", "constructor"]); await post(port, "/picks/moves/send", { round: 1, seq: 10, stamp: (await get("moves/data")).stamp, mode: "steer" }); await server.pages.delivery.settled()
  assert.match((await get("_decisions")).decisions[0].lines[0].answer, /The __proto__ Day: Building day; The constructor Day: Building day$/)
})

test("PY-10 a tap with two fingers reaches the player however they land and lift, and a slide or a held finger never does", { skip: !browser && process.env.CANVAS_BROWSER_TESTS !== "required" && "no Chromium here" }, async () => {
  process.env.HOME = real
  const here = await launch(process.cwd()), touch = await fs.readFile(path.join(SKILL, "assets/prototype/touch.js"), "utf8")
  try {
    const page = await (await here.newContext({ hasTouch: true })).newPage()
    await page.setContent("<p id=t>x</p>"); await page.evaluate(() => { window.got = 0; addEventListener("message", e => { if (e.data?.type === "controls") window.got++ }) }); await page.addScriptTag({ content: touch })
    // A pinch must not zoom the page around it, and every finger that lands is told.
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction), "pan-x pan-y"); assert.equal(await page.evaluate(() => !dispatchEvent(new Event("gesturestart", { cancelable: true }))), true)
    // Whichever lifts first, the one that stays moves to the first place in the list.
    const tap = (lifts, slide) => page.evaluate(async ([lifts, slide]) => {
      const el = document.getElementById("t"), finger = (identifier, x) => new Touch({ identifier, target: el, clientX: x, clientY: 100 }), a = finger(1, 100), b = finger(2, 200), stays = lifts === 1 ? b : a, moved = finger(stays.identifier, stays.clientX + slide)
      const fire = (type, touches, changedTouches) => el.dispatchEvent(new TouchEvent(type, { touches, changedTouches, bubbles: true, cancelable: true })), before = window.got
      fire("touchstart", [a], [a]); fire("touchstart", [a, b], [b]); fire("touchend", [stays], [lifts === 1 ? a : b]); fire("touchmove", [moved], [moved]); fire("touchend", [], [moved])
      await new Promise(done => setTimeout(done, 30)); return window.got - before
    }, [lifts, slide])
    assert.deepEqual([await tap(1, 0), await tap(2, 0), await tap(1, 3), await tap(1, 40), await tap(2, 40)], [1, 1, 1, 0, 0])
    // Both land in one moment, so nothing comes for the first one alone, some time after another touch. Then one that was held before the second came.
    const other = kind => page.evaluate(async kind => {
      const el = document.getElementById("t"), finger = (identifier, x) => new Touch({ identifier, target: el, clientX: x, clientY: 100 }), a = finger(7, 100), b = finger(8, 200), before = window.got, rest = ms => new Promise(done => setTimeout(done, ms))
      const fire = (type, touches, changedTouches) => el.dispatchEvent(new TouchEvent(type, { touches, changedTouches, bubbles: true, cancelable: true }))
      fire("touchstart", [a], [a]); if (kind !== "held") fire("touchend", [], [a]); await rest(400)
      if (kind !== "held") fire("touchstart", [a, b], [a, b]); if (kind !== "once") fire("touchstart", [a, b], [b]); fire("touchend", [b], [a]); fire("touchend", [], [b])
      await rest(30); return window.got - before
    }, kind)
    // The browser may say it once for both, or again for the second.
    assert.deepEqual([await other("once"), await other("together"), await other("held"), await other("once")], [1, 1, 0, 1])
  } finally { await here.close(); process.env.HOME = sandbox.home }
})
