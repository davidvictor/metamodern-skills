import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import http from "node:http"
import path from "node:path"
import test, { after, before } from "node:test"
import { launch } from "../metamodern-run-picks/scripts/lib/browser.mjs"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { phonePage, startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { CLI, fontData, ME, makeHome, run } from "./picks-fixture.mjs"

// The real home folder holds the browser, so these tests keep it. Private state still goes to the throwaway one.
let sandbox, root, env, browser
before(async () => {
  sandbox = await makeHome(); env = { ...sandbox.env, HOME: process.env.HOME }
  root = path.join(sandbox.home, "shop")
  await fs.mkdir(root)
  await run(env, root, "init", "--person", "Sam", "--accent", "#2F5BEA")
  await run(env, root, "example")
  browser = await launch(root)
  await browser?.close()
})
after(() => fs.rm(sandbox.home, { recursive: true, force: true }))
const need = t => { if (!browser) { if (process.env.CANVAS_BROWSER_TESTS === "required") assert.fail("no Chromium"); t.skip("no Chromium here") } return !!browser }

test("PG-01 both example topics work on phone, narrow and desktop pages", { concurrency: true }, async t => {
  if (!need(t)) return
  const results = await Promise.all(["homepage-hero", "launch-plan"].map(topic => run(env, root, "check", topic)))
  for (const { code, stdout, stderr } of results) { assert.equal(code, 0, stdout + stderr); assert.match(stdout, /The page is fine/) }
  await assert.rejects(fs.access(path.join(root, "picks/homepage-hero/answers.json")), "the check never writes answers")
})

test("PG-02 the check fails when a project's own CSS breaks the page", async t => {
  if (!need(t)) return
  await fs.cp(path.join(root, "picks/launch-plan"), path.join(root, "picks/broken"), { recursive: true })
  await fs.writeFile(path.join(root, "wide.css"), ".main { min-width: 900px; }\n")
  const file = path.join(root, "picks.config.json"), config = JSON.parse(await fs.readFile(file, "utf8"))
  await fs.writeFile(file, JSON.stringify({ ...config, theme: { css: "wide.css" } }))
  const { code, stdout } = await run(env, root, "check", "broken")
  assert.equal(code, 1)
  assert.match(stdout, /At 360 wide in light the page is \d+ px too wide/)
})

test("PG-03 draws a cut-out of each picture comment", async t => {
  if (!need(t)) return
  const topic = path.join(root, "picks/commented")
  await fs.cp(path.join(root, "picks/homepage-hero"), topic, { recursive: true, filter: from => !from.includes("working") })
  const area = { n: 1, picture: "img/hero-a.svg", option: "a", kind: "area", x: 0.05, y: 0.6, w: 0.2, h: 0.12, px: [60, 450, 300, 540], of: [1200, 750], text: "Larger", stamp: "" }
  await fs.writeFile(path.join(topic, "answers.json"), JSON.stringify({ rounds: { 1: { seq: 1, savedAt: "2026-01-05T10:00:00Z", marks: { opening: [area] } } } }))
  const { code, stdout, stderr } = await run(env, root, "record", "commented", "--no-log")
  assert.equal(code, 0, stdout + stderr)
  assert.deepEqual((await fs.readdir(path.join(topic, "working/marks"))).sort(), ["r1-opening-a-all.png", "r1-opening-a-area1-clean.png", "r1-opening-a-area1.png"])
})

test("PG-04 on a phone, a tap opens a comment ready to type, and the list names the conversation", async t => {
  if (!need(t)) return
  const topic = path.join(root, "picks/tapped"), { PICKS_HOME } = process.env
  await fs.cp(path.join(root, "picks/homepage-hero"), topic, { recursive: true, filter: from => !from.includes("working") })
  process.env.PICKS_HOME = env.PICKS_HOME
  const server = await startServer(loadProject(root), { quiet: true, port: 0 }), here = await launch(root), at = `http://localhost:${server.port}/picks`
  try {
    const page = await here.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    await page.goto(at + "/tapped", { waitUntil: "networkidle" })
    assert.equal(await page.locator("[data-go-for]").innerText(), "Put it there means I will publish the homepage to the private test address.")
    await page.locator("button[data-shot]").first().tap()
    await page.waitForSelector("[data-viewer] .live")
    const box = await page.locator("[data-viewer] [data-layer]").boundingBox()
    await page.touchscreen.tap(box.x + box.width * 0.3, box.y + box.height * 0.66)
    await page.waitForSelector("[data-composer] textarea")
    await page.waitForTimeout(200)
    await page.keyboard.type("Larger")
    assert.equal(await page.locator("[data-composer] textarea").inputValue(), "Larger")
    const connected = await run({ ...env, CLAUDE_CODE_SESSION_ID: ME }, root, "connect", "launch-plan", "Launch planning")
    assert.equal(connected.code, 0, connected.stderr)
    await page.goto(at, { waitUntil: "networkidle" })
    assert.match(await page.locator("[data-set=\"launch-plan\"]").innerText(), /Launch planning/)
  } finally {
    await here.close(); server.close()
    await run(env, root, "stop")
    if (PICKS_HOME === undefined) delete process.env.PICKS_HOME; else process.env.PICKS_HOME = PICKS_HOME
  }
})

test("PG-05 a project's own font loads on the computer page and the phone page, and other sources stay blocked", async t => {
  if (!need(t)) return
  const shop = path.join(sandbox.home, "branded"), brand = path.join(shop, "brand"), font = await fontData(), { PICKS_HOME } = process.env
  await fs.mkdir(brand, { recursive: true })
  await run(env, shop, "init", "--person", "Sam")
  await run(env, shop, "example")
  await fs.writeFile(path.join(brand, "Shop-Variable.woff2"), font)
  const css = `@font-face { font-family: "Shop"; src: url("_fonts/Shop-Variable.woff2"); font-weight: 400 600; font-display: swap; }
:root { --font-display: "Shop", sans-serif; --font-body: "Shop", sans-serif; }\n`
  const blocked = `@font-face { font-family: "Embedded"; src: url(data:font/woff2;base64,${font.toString("base64")}); }
@font-face { font-family: "Elsewhere"; src: url(https://fonts.example/shop.woff2); }\n`
  await fs.writeFile(path.join(brand, "picks.css"), css + blocked)
  const file = path.join(shop, "picks.config.json"), config = JSON.parse(await fs.readFile(file, "utf8"))
  await fs.writeFile(file, JSON.stringify({ ...config, theme: { css: "brand/picks.css", fonts: ["brand/Shop-Variable.woff2"] } }))
  process.env.PICKS_HOME = env.PICKS_HOME
  const server = await startServer(loadProject(shop), { quiet: true, port: 0 }), here = await launch(shop), phone = http.createServer()
  try {
    await new Promise(done => phone.listen(0, "127.0.0.1", done))
    const at = phone.address().port, login = "sam@example.com"
    // Tailscale ends the HTTPS connection in front of this page. Here the browser uses plain HTTP, so its origin is put right on the way in.
    const answer = phonePage({ host: "127.0.0.1", login, https: at }, server.pages)
    phone.on("request", (req, res) => { if (req.headers.origin === `http://127.0.0.1:${at}`) req.headers.origin = `https://127.0.0.1:${at}`; return answer(req, res) })
    for (const [where, origin, extraHTTPHeaders] of [["computer", `http://localhost:${server.port}`, {}], ["phone", `http://127.0.0.1:${at}`, { "tailscale-user-login": login }]]) for (const width of [360, 1280]) {
      const page = await here.newPage({ viewport: { width, height: 800 }, extraHTTPHeaders })
      await page.addInitScript(() => { window.refused = []; addEventListener("securitypolicyviolation", e => window.refused.push(e.blockedURI)) })
      await page.goto(origin + "/picks/homepage-hero", { waitUntil: "networkidle" })
      const seen = await page.evaluate(async () => {
        const status = () => Object.fromEntries([...document.fonts].map(f => [f.family.replaceAll('"', ""), f.status]))
        await document.fonts.ready
        // Read before asking for anything: a font is loaded here only when the page's own words use it.
        const drawn = status().Shop
        for (const name of ["Embedded", "Elsewhere"]) await document.fonts.load(`16px "${name}"`).catch(() => {})
        const { Embedded, Elsewhere } = status()
        return { drawn, Embedded, Elsewhere, refused: window.refused.sort(), uses: ["h1", "h2", ".lede", "button"].map(s => getComputedStyle(document.querySelector(s)).fontFamily.split(",")[0].replaceAll('"', "")) }
      })
      assert.deepEqual(seen, { drawn: "loaded", Embedded: "error", Elsewhere: "error", refused: ["data", "https://fonts.example/shop.woff2"], uses: ["Shop", "Shop", "Shop", "Shop"] }, `${where} at ${width}`)
      await page.close()
    }
  } finally {
    await here.close(); server.close(); phone.close(); phone.closeAllConnections()
    if (PICKS_HOME === undefined) delete process.env.PICKS_HOME; else process.env.PICKS_HOME = PICKS_HOME
  }
  // The check, with the font there and in a copy of the project without it.
  await fs.writeFile(path.join(brand, "picks.css"), css)
  const bare = path.join(sandbox.home, "bare")
  await fs.cp(shop, bare, { recursive: true, filter: from => !from.endsWith(".woff2") })
  const [fine, gone] = await Promise.all([shop, bare].map(project => run(env, project, "check", "launch-plan")))
  assert.equal(fine.code, 0, fine.stdout + fine.stderr)
  assert.equal(gone.code, 1)
  assert.match(gone.stdout, /theme\.fonts: brand\/Shop-Variable\.woff2 doesn't exist\./)
})

test("PG-06 exploring: ideas go further with a comment each, a pick settles it, and a lost reply loses nothing", async t => {
  if (!need(t)) return
  const topic = path.join(root, "picks/ideas"), file = path.join(topic, "questions.json"), { PICKS_HOME } = process.env
  const settings = path.join(root, "picks.config.json"), { theme, ...plain } = JSON.parse(await fs.readFile(settings, "utf8"))
  await fs.writeFile(settings, JSON.stringify(plain)) // PG-02 leaves its broken CSS behind
  await fs.cp(path.join(root, "picks/homepage-hero"), topic, { recursive: true, filter: from => !from.includes("working") })
  const set = JSON.parse(await fs.readFile(file, "utf8")), first = set.questions.find(q => q.id === "opening")
  set.questions = [{ ...first, id: "ways", kind: "several", exploring: true, options: first.options.map(({ rec, ...o }) => o) }]
  set.waiting = []
  await fs.writeFile(file, JSON.stringify(set))
  const checked = await run(env, root, "check", "ideas")
  assert.equal(checked.code, 0, checked.stdout + checked.stderr)
  await fs.writeFile(file, JSON.stringify({ ...set, waiting: ["ways"], questions: set.questions.map(q => ({ ...q, options: q.options.map((o, i) => ({ ...o, rec: !i })) })) }))
  const wrong = await run(env, root, "check", "ideas", "--file")
  assert.match(wrong.stdout + wrong.stderr, /recommends nothing/)
  assert.match(wrong.stdout + wrong.stderr, /never holds up the work/)
  await fs.writeFile(file, JSON.stringify(set))
  process.env.PICKS_HOME = env.PICKS_HOME
  const server = await startServer(loadProject(root), { quiet: true, port: 0 }), here = await launch(root)
  try {
    const page = await (await here.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
    const saved = async () => JSON.parse(await fs.readFile(path.join(topic, "answers.json"), "utf8")).rounds[1]
    const quiet = async () => { await page.waitForTimeout(120); await page.waitForFunction(() => document.querySelector("[data-status]").dataset.status !== "busy") }
    const tap = (v, stance) => page.click(`[data-opt="${v}"] [data-stance="${stance}"]`)
    await page.goto(`http://localhost:${server.port}/picks/ideas`, { waitUntil: "networkidle" })
    assert.equal(await page.locator('[data-stance="more"]').count(), 0, "Keep going would mean the same as Take further")
    await tap("a", "further"); await tap("b", "further")
    await page.fill('[data-note="ways:b"]', "Warmer light")
    await page.waitForTimeout(800); await quiet()
    assert.deepEqual([(await saved()).picks.ways, (await saved()).decided, (await saved()).notes], [["a", "b"], [], { "ways:b": "Warmer light" }])
    await tap("c", "pick"); await quiet()
    assert.deepEqual([(await saved()).picks.ways, (await saved()).decided], [["c"], ["ways"]])
    assert.match(await page.locator("[data-state-for=ways]").innerText(), /done exploring/)
    let drop = 1
    await page.route("**/answers", async route => { if (!drop) return route.continue(); drop--; await route.fetch(); await route.abort("connectionreset") })
    await tap("a", "further"); await page.waitForTimeout(500)
    await tap("b", "further"); await quiet()
    assert.equal(await page.locator("[data-conflict]").count(), 0)
    assert.deepEqual([(await saved()).picks.ways, (await saved()).decided], [["c", "a", "b"], []], "Take further opens it again")
  } finally { server.close(); await here.close(); if (PICKS_HOME === undefined) delete process.env.PICKS_HOME; else process.env.PICKS_HOME = PICKS_HOME }
})

test("PG-07 a picture says what it was made from, and an old link to this computer still makes sense", async t => {
  if (!need(t)) return
  const topic = path.join(root, "picks/made"), file = path.join(topic, "questions.json"), settings = path.join(root, "picks.config.json"), { theme, ...plain } = JSON.parse(await fs.readFile(settings, "utf8"))
  await fs.writeFile(settings, JSON.stringify({ ...plain, port: 5650 }))
  await fs.cp(path.join(root, "picks/homepage-hero"), topic, { recursive: true, filter: from => !from.includes("working") })
  const set = JSON.parse(await fs.readFile(file, "utf8"))
  Object.assign(set.questions.find(q => q.id === "opening"), { why: "See [the plan](http://localhost:5650/picks/launch-plan) or [the old board](http://localhost:5650/boards/3), and [everything](http://localhost:5650/).", source: "https://www.figma.com/file/x", design: { branch: "cart-sheet", commit: "1f26a876", screen: "pages/cart" } })
  await fs.writeFile(file, JSON.stringify(set))
  process.env.PICKS_HOME = env.PICKS_HOME
  const server = await startServer(loadProject(root), { quiet: true, port: 0 }), here = await launch(root)
  try {
    const page = await here.newPage()
    await page.goto(`http://localhost:${server.port}/picks/made`, { waitUntil: "networkidle" })
    const card = page.locator('[data-q="opening"]')
    assert.ok(await card.getByText("Drawn on cart-sheet at 1f26a87 · pages/cart").isVisible())
    assert.equal(await card.getByRole("link", { name: "Open in Figma" }).getAttribute("href"), "https://www.figma.com/file/x")
    assert.equal(await card.getByRole("link", { name: "the plan" }).getAttribute("href"), "/picks/launch-plan")
    assert.ok(await card.getByText("the old board (archived)").isVisible())
    assert.equal(await card.getByRole("link", { name: "everything" }).getAttribute("href"), "/picks")
  } finally { server.close(); await here.close(); await fs.writeFile(settings, JSON.stringify(plain)) }
})

test("PG-08 a topic with a canceled question still passes the check, so its next round can go up", async t => {
  const sandbox = await makeHome(), root = path.join(sandbox.home, "shop"), env = { ...sandbox.env, HOME: process.env.HOME }
  await fs.mkdir(root); await run(env, root, "init", "--person", "Sam"); await run(env, root, "example")
  const file = name => path.join(root, "picks/homepage-hero", name), set = JSON.parse(await fs.readFile(file("questions.json"), "utf8"))
  await fs.writeFile(file("answers.json"), JSON.stringify({ rounds: {}, canceled: { [set.questions[0].id]: new Date().toISOString() } }))
  const { code, stdout, stderr } = await run(env, root, "check", "homepage-hero")
  await fs.rm(sandbox.home, { recursive: true, force: true })
  if (/install-browser|no Chromium|browser/i.test(stderr) && process.env.CANVAS_BROWSER_TESTS !== "required") return t.skip("no Chromium here")
  assert.equal(code, 0, stdout + stderr)
})

test("PG-09 calls given as a list read as sentences, and a page never takes back a cancel it hasn't seen", async t => {
  if (!need(t)) return
  const topic = path.join(root, "picks/calls"), file = path.join(topic, "questions.json"), { PICKS_HOME } = process.env
  await fs.cp(path.join(root, "picks/homepage-hero"), topic, { recursive: true, filter: from => !from.includes("working") })
  const set = JSON.parse(await fs.readFile(file, "utf8")), one = set.questions.find(q => q.kind === "one"), other = set.questions.find(q => q !== one && q.kind !== "look")
  one.calls = ["It opens on **this page.**", "See [the plan.](https://example.com/plan)", "The logo stays", "Nothing moves."]; other.calls = "One line, as before"
  await fs.writeFile(file, JSON.stringify(set))
  process.env.PICKS_HOME = env.PICKS_HOME
  const server = await startServer(loadProject(root), { quiet: true, port: 0 }), here = await launch(root), at = `http://localhost:${server.port}/picks/calls`
  try {
    const page = await (await here.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
    // No regular look, so the page can only learn of the cancel from its own save.
    await page.route("**/stamp", r => r.abort())
    await page.goto(at, { waitUntil: "networkidle" })
    assert.equal(await page.locator(`#q-${one.id} .q-calls`).textContent(), "My calls, not yours: It opens on this page. See the plan. The logo stays; Nothing moves.")
    assert.equal(await page.locator(`#q-${other.id} .q-calls`).textContent(), "My calls, not yours: One line, as before")
    const canceled = async () => JSON.parse(await fs.readFile(path.join(topic, "answers.json"), "utf8")).canceled ?? {}, status = page.locator("[data-status]")
    const cancel = to => fetch(at + "/cancel", { method: "POST", headers: { "content-type": "application/json", origin: new URL(at).origin }, body: JSON.stringify(to) })
    const pick = v => page.locator(`#q-${one.id} [data-opt="${v}"] [data-stance="pick"]`).click()
    assert.equal((await cancel({ round: 1, to: "canceled", questions: [one.id] })).status, 200)
    await pick(one.options[0].v)
    await page.locator("[data-status]", { hasText: "Not saved" }).waitFor()
    assert.ok((await canceled())[one.id], "the cancel stands")
    // Once the page has seen it, the same person can still change their mind, and save again after that.
    await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: "networkidle" })
    await cancel({ to: "back", questions: [one.id] }); await page.reload({ waitUntil: "networkidle" })
    for (const o of one.options.slice(0, 2)) { await pick(o.v); await page.locator("[data-status]", { hasText: /^Saved/ }).waitFor() }
    assert.deepEqual(await canceled(), {})
    // The page's own cancel, on a slow line: a save still on its way, and a pick made before the page has heard, both land.
    const slow = async r => { await new Promise(done => setTimeout(done, 900)); await r.continue().catch(() => {}) }, replies = []
    // Asking for the stamp still fails, and so does reading the page again, so the cancel's own reply has to be enough.
    await page.route("**/cancel", slow); await page.route("**/data", r => r.abort())
    await page.route("**/answers", async r => { const reply = await r.fetch(); replies.push(reply.status()); await new Promise(done => setTimeout(done, 900)); await r.fulfill({ response: reply }).catch(() => {}) })
    await page.locator(`#q-${one.id} [data-opt="${one.options[0].v}"] [data-stance="pick"]`).click()
    await page.locator(`#q-${other.id} [data-dots]`).click(); await page.locator(`#q-${other.id} [role=menuitem]`, { hasText: /Remove/ }).click()
    await page.locator("[data-confirm-yes]").click(); await page.locator("[data-confirm]").waitFor({ state: "detached" })
    await pick(one.options[1].v)
    await page.locator("[data-status]", { hasText: /^Saved/ }).waitFor()
    await page.waitForTimeout(1200)
    assert.deepEqual([[...new Set(replies)], Object.keys(await canceled()), await status.textContent()], [[200], [other.id], "Saved"])
  } finally { server.close(); await here.close(); if (PICKS_HOME === undefined) delete process.env.PICKS_HOME; else process.env.PICKS_HOME = PICKS_HOME }
})

test("PG-10 a cancel the page hasn't seen stands, even after a lost reply, and nothing else goes until the page has seen it", async t => {
  if (!need(t)) return
  const { PICKS_HOME } = process.env, choice = id => ({ id, round: 1, kind: "one", title: "Pick " + id, options: ["a", "b"].map(v => ({ v, name: v.toUpperCase(), mock: "x" })) })
  process.env.PICKS_HOME = env.PICKS_HOME
  for (const id of ["lost", "own"]) { await fs.mkdir(path.join(root, "picks", id), { recursive: true }); await fs.writeFile(path.join(root, "picks", id, "questions.json"), JSON.stringify({ title: id, round: 1, questions: ["one", "two", "three"].map(choice) })) }
  const server = await startServer(loadProject(root), { quiet: true, port: 0 }), here = await launch(root), origin = `http://localhost:${server.port}`
  try {
    for (const how of ["lost", "own"]) {
      const page = await (await here.newContext({ viewport: { width: 1280, height: 900 } })).newPage(), at = `${origin}/picks/${how}`
      const canceled = async () => Object.keys(JSON.parse(await fs.readFile(path.join(root, "picks", how, "answers.json"), "utf8")).canceled ?? {}).sort(), pick = id => page.locator(`#q-${id} [data-opt="a"] [data-stance="pick"]`).click()
      const elsewhere = () => fetch(at + "/cancel", { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ round: 1, to: "canceled", questions: ["two"] }) })
      await page.route("**/stamp", r => r.abort())
      await page.goto(at, { waitUntil: "networkidle" })
      await page.route("**/data", r => r.abort())
      if (how === "lost") {
        await page.route("**/answers", async r => { await r.fetch(); await r.abort() }, { times: 1 })
        await pick("one"); await page.locator("[data-status]", { hasText: "Couldn’t save" }).waitFor()
        assert.equal((await elsewhere()).status, 200)
      } else {
        assert.equal((await elsewhere()).status, 200)
        await page.locator("#q-three [data-dots]").click(); await page.locator("#q-three [role=menuitem]", { hasText: /Remove/ }).click()
        // Something was let go of elsewhere since, so nothing goes now either, and the box says so.
        await page.locator("[data-confirm-yes]").click(); await page.locator("[data-confirm] [role=alert]").waitFor(); await page.locator("[data-confirm]").getByRole("button", { name: "Keep it" }).click(); await page.locator("[data-confirm]").waitFor({ state: "detached" })
      }
      await pick("two")
      await page.locator("[data-status]", { hasText: /^(Not saved|Saved)/ }).waitFor(); await page.waitForTimeout(400)
      assert.deepEqual([how, await page.locator("[data-status]").textContent(), await canceled()], [how, "Not saved", ["two"]])
      await page.context().close()
    }
  } finally { server.close(); await here.close(); if (PICKS_HOME === undefined) delete process.env.PICKS_HOME; else process.env.PICKS_HOME = PICKS_HOME }
})

test("PG-11 finished work looks good in one tap, stays in place with Undo, and can always be found again", async t => {
  if (!need(t)) return
  const topic = path.join(root, "picks/shown"), { PICKS_HOME } = process.env, pic = color => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="${color}"/></svg>`
  await fs.mkdir(path.join(topic, "img"), { recursive: true })
  for (const name of ["cart", "pay"]) await fs.writeFile(path.join(topic, `img/${name}.svg`), pic("teal"))
  const look = (id, title) => ({ id, round: 1, kind: "look", title, pictures: [{ img: `img/${id}.svg`, alt: title }] }), set = { title: "What is finished", round: 1, waiting: [], questions: [look("cart", "The cart"), look("pay", "Paying")] }
  await fs.writeFile(path.join(topic, "questions.json"), JSON.stringify(set))
  process.env.PICKS_HOME = env.PICKS_HOME
  const server = await startServer(loadProject(root), { quiet: true, port: 0 }), here = await launch(root), at = `http://localhost:${server.port}/picks`
  try {
    const page = await (await here.newContext({ viewport: { width: 390, height: 844 } })).newPage(), cart = page.locator("#q-cart"), pay = page.locator("#q-pay")
    await page.goto(at, { waitUntil: "networkidle" })
    assert.match(await page.locator("[data-see][data-set=shown]").innerText(), /What is finished\s+2 to look at/)
    // The newest is first, and one without a date is last.
    for (const [name, date] of [["older", "November 3, 2026"], ["newer", "December 3, 2026"]]) {
      await fs.mkdir(path.join(root, "picks", name)); await fs.writeFile(path.join(root, "picks", name, "questions.json"), JSON.stringify({ title: name, date, round: 1, waiting: [], questions: [{ id: "one", round: 1, kind: "look", title: "One", items: ["Done"] }] }))
    }
    await page.reload({ waitUntil: "networkidle" })
    assert.deepEqual((await page.locator("[data-see]").evaluateAll(all => all.map(a => a.dataset.set))).filter(id => ["shown", "older", "newer"].includes(id)), ["newer", "older", "shown"])
    await page.goto(at + "/shown", { waitUntil: "networkidle" })
    assert.match(await page.locator("[data-yours]").innerText(), /2 to look at/)
    await cart.locator("[data-look-good]").click()
    await cart.locator("[data-look-undo]").waitFor()
    assert.match(await page.locator("[data-yours]").innerText(), /1 to look at/)
    await cart.locator("[data-look-undo]").click(); await cart.locator("[data-look-good]").waitFor()
    await cart.locator("[data-look-good]").click(); await cart.locator("[data-look-undo]").waitFor()
    // Words say more than a tap, so the tap goes away while there are any.
    await pay.locator("textarea").fill("Larger total"); await pay.locator("[data-look-good]").waitFor({ state: "detached" })
    await page.locator("[data-status]", { hasText: /^Saved/ }).waitFor()
    await page.goto(at, { waitUntil: "networkidle" })
    assert.equal(await page.locator("[data-see][data-set=shown]").count(), 0)
    await page.goto(at + "#decisions", { waitUntil: "networkidle" }); await page.getByRole("button", { name: "Finished work" }).click()
    await page.locator("[data-seen=cart]").waitFor()
    assert.match(await page.locator("[data-seen=cart]").innerText(), /The cart\s+Looks good/); assert.match(await page.locator("[data-seen=pay]").innerText(), /Larger total/)
    // On the next visit it is under Settled, and a changed picture brings it back with what is new.
    await page.goto(at + "/shown", { waitUntil: "networkidle" })
    assert.equal(await cart.count(), 0); await page.locator("details.settled summary").click(); assert.match(await page.locator("details.settled").innerText(), /The cart\s+Looks good/)
    await fs.writeFile(path.join(topic, "img/cart.svg"), pic("navy")); set.questions[0].changed = "Now in **navy**"; await fs.writeFile(path.join(topic, "questions.json"), JSON.stringify(set))
    await page.goto(at + "/shown", { waitUntil: "networkidle" })
    assert.match(await cart.locator("[data-changed]").innerText(), /New version\s*Now in navy/)
    if (process.env.PICKS_SHOTS) await page.screenshot({ path: process.env.PICKS_SHOTS + "/look-phone.png", fullPage: true })
    // Replaced in the moment between the tap and its answer. The tap was for the old one, and the page shows the new one before the next.
    const four = path.join(root, "picks/four"); await fs.cp(topic, four, { recursive: true }); await fs.rm(path.join(four, "answers.json"))
    await page.goto(at + "/four", { waitUntil: "networkidle" }); await page.route("**/stamp", r => r.abort()); const seen = await cart.locator("img").first().getAttribute("src")
    await page.route("**/four/looked", async r => { const reply = await r.fetch(), d = await reply.json(); await fs.writeFile(path.join(four, "img/cart.svg"), pic("teal")); d.looks = (await (await fetch(at + "/four/data")).json()).looks; await r.fulfill({ response: reply, json: d }) }, { times: 1 })
    await cart.locator("[data-look-good]").click(); await page.waitForFunction(was => document.querySelector("#q-cart img")?.getAttribute("src") !== was, seen)
    await cart.locator("[data-changed]", { hasText: "New version" }).waitFor(); await cart.locator("[data-look-good]").waitFor()
    await page.unroute("**/stamp"); await page.goto(at + "/shown", { waitUntil: "networkidle" })
    // The same topic on another device. A tap and an Undo there show here by themselves.
    const phone = await (await here.newContext()).newPage(); await phone.goto(at + "/shown", { waitUntil: "networkidle" })
    await phone.locator("#q-cart [data-look-good]").click(); await phone.locator("#q-cart [data-look-undo]").waitFor()
    await cart.waitFor({ state: "detached" })
    await phone.locator("#q-cart [data-look-undo]").click(); await cart.locator("[data-look-good]").waitFor(); await phone.close()
    // Check, for something replaced meanwhile. The page may not take the new print while it shows the old picture.
    const three = path.join(root, "picks/three"); await fs.cp(topic, three, { recursive: true }); await fs.rm(path.join(three, "answers.json"))
    await page.route("**/stamp", r => r.abort()); await page.route("**/three/data", async r => { const reply = await r.fetch(), d = await reply.json(); d.recipient ??= { name: "Sheet", app: "claude" }; for (const l of Object.values(d.looks)) if (l.looked) l.telling = "unconfirmed"; await r.fulfill({ response: reply, json: d }) })
    await fetch(at + "/three/looked", { method: "POST", headers: { "content-type": "application/json", origin: new URL(at).origin }, body: JSON.stringify({ question: "cart", to: "good", round: 1, print: (await (await fetch(at + "/three/data")).json()).looks.cart.print }) })
    await page.goto(at + "/three", { waitUntil: "networkidle" }); await page.locator("details.settled summary").click(); await page.locator("details.settled [data-look-again]").waitFor()
    await fs.writeFile(path.join(three, "img/cart.svg"), pic("indigo")); await page.locator("details.settled [data-look-again]").click(); await cart.locator("[data-look-good]").waitFor()
    assert.equal(await cart.locator("img").first().evaluate(async i => { const c = document.createElement("canvas"); await i.decode(); c.width = c.height = 1; const x = c.getContext("2d"); x.drawImage(i, 0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3).join() }), "75,0,130")
    await page.unroute("**/stamp"); await page.unroute("**/three/data"); await page.goto(at + "/shown", { waitUntil: "networkidle" })
    // Another thing changes, and a tap here brings back news of both. The one still on the screen in its old form is not marked by a tap.
    const drawn = () => pay.locator("img").first().evaluate(async i => { const c = document.createElement("canvas"); await i.decode(); c.width = c.height = 1; const x = c.getContext("2d"); x.drawImage(i, 0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3).join() })
    const two = path.join(root, "picks/two"); await fs.cp(topic, two, { recursive: true }); await fs.rm(path.join(two, "answers.json"))
    await page.goto(at + "/two", { waitUntil: "networkidle" }); await page.route("**/stamp", r => r.abort()); const was = await drawn()
    await fs.writeFile(path.join(two, "img/pay.svg"), pic("maroon"))
    await cart.locator("[data-look-good]").click(); await cart.locator("[data-look-undo]").waitFor()
    assert.equal(await drawn(), was); await pay.locator("[data-look-good]").click(); await pay.locator("[role=alert]", { hasText: "This changed since" }).waitFor()
    assert.notEqual(await drawn(), was, "the new picture is on the page now, so the next tap is about it")
    await pay.locator("[data-look-good]").click(); await pay.locator("[data-look-undo]").waitFor()
    await page.unroute("**/stamp"); await page.goto(at + "/shown", { waitUntil: "networkidle" })
    // The same while a comment is being written: it is kept, and the new picture still waits.
    const real = page.locator("#q-pay"), words = async () => JSON.parse(await fs.readFile(path.join(topic, "answers.json"), "utf8")).rounds[1].notes.pay, waits = async () => (await (await fetch(at + "/_home")).json()).rows.find(r => r.id === "shown").look
    assert.equal(await waits(), 1); await fs.writeFile(path.join(topic, "img/pay.svg"), pic("gray"))
    await real.locator("textarea").fill("Larger total, please"); await page.waitForTimeout(900); await page.locator("[data-status]", { hasText: /^Saved/ }).waitFor()
    assert.deepEqual([await words(), await waits()], ["Larger total, please", 2])
    // Written and not saved yet. The picture changes, the page is opened again, and the words are still about the old one.
    await page.route("**/answers", r => r.abort()); await real.locator("textarea").fill("Larger still"); await page.waitForTimeout(900)
    await fs.writeFile(path.join(topic, "img/pay.svg"), pic("black")); await page.unroute("**/answers")
    await page.reload({ waitUntil: "networkidle" }); await page.locator("[data-status]", { hasText: /^Saved/ }).waitFor()
    assert.deepEqual([await words(), await waits()], ["Larger still", 2])
    // It changes again while the page is open, so the tap is refused rather than counted for something nobody saw.
    await page.route("**/stamp", r => r.abort()); await fs.writeFile(path.join(topic, "img/cart.svg"), pic("olive"))
    await cart.locator("[data-look-good]").click(); await cart.locator("[role=alert]", { hasText: "This changed since" }).waitFor()
    assert.equal((await (await fetch(at + "/_home")).json()).rows.find(r => r.id === "shown").look, 2)
  } finally { server.close(); await here.close(); if (PICKS_HOME === undefined) delete process.env.PICKS_HOME; else process.env.PICKS_HOME = PICKS_HOME }
})

test("PG-12 an answer takes the finished work beside it along, each can be put back, and an open page sees a replaced picture", async t => {
  if (!need(t)) return
  const topic = path.join(root, "picks/beside"), was = { ...process.env }, pic = color => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="${color}"/></svg>`
  await fs.mkdir(path.join(topic, "img"), { recursive: true })
  for (const name of ["dark", "tablet"]) await fs.writeFile(path.join(topic, `img/${name}.svg`), pic("teal"))
  const look = (id, title) => ({ id, round: 1, kind: "look", title, pictures: [{ img: `img/${id}.svg`, alt: title }] })
  await fs.writeFile(path.join(topic, "questions.json"), JSON.stringify({ title: "The cart", round: 1, waiting: [], questions: [{ id: "size", round: 1, kind: "one", title: "Which size?", options: [{ v: "a", name: "Small" }, { v: "b", name: "Large" }] }, look("dark", "In Dark"), look("tablet", "On a tablet")] }))
  assert.equal((await run({ ...env, CLAUDE_CODE_SESSION_ID: ME }, root, "connect", "beside", "Cart")).code, 0); await run(env, root, "stop")
  await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "idle", pid: 1 }] })
  Object.assign(process.env, sandbox.env, { HOME: process.env.HOME })
  const server = await startServer(loadProject(root), { quiet: true, port: 0 }), here = await launch(root), at = `http://localhost:${server.port}/picks`
  try {
    const page = await (await here.newContext({ viewport: { width: 390, height: 844 } })).newPage(), dark = page.locator("#q-dark"), left = async () => (await (await fetch(at + "/_home")).json()).rows.find(r => r.id === "beside").look
    await page.goto(at + "/beside", { waitUntil: "networkidle" })
    // Replaced while the page is open: it draws the new one by itself.
    const src = await dark.locator("img").first().getAttribute("src"); await fs.writeFile(path.join(topic, "img/dark.svg"), pic("navy"))
    await page.waitForFunction(was => document.querySelector("#q-dark img").getAttribute("src") !== was, src)
    await page.locator('#q-size [data-opt="a"] [data-stance="pick"]').click(); await page.locator("[data-status]", { hasText: /^Saved/ }).waitFor(); assert.equal(await left(), 2)
    await page.locator("[data-send]").first().click(); await dark.getByText("Sent with your answer").waitFor({ timeout: 15_000 })
    if (process.env.PICKS_SHOTS) await page.screenshot({ path: process.env.PICKS_SHOTS + "/answered-phone.png", fullPage: true })
    assert.equal(await left(), 0); await dark.locator("[data-look-undo]").click(); await dark.locator("[data-look-good]").waitFor(); assert.equal(await left(), 1)
    await page.goto(at + "#decisions", { waitUntil: "networkidle" }); await page.getByRole("button", { name: "Finished work" }).click()
    assert.match(await page.locator("a[data-seen=tablet]", { hasText: "On a tablet" }).innerText(), /Sent with your answer · The cart/)
    await page.goto(at + "/beside", { waitUntil: "networkidle" }); await page.locator("details.settled summary").click()
    assert.match(await page.locator("details.settled").innerText(), /On a tablet\s+Sent with your answer\s+Put back/)
    // A changed answer: what had left stays under Settled, and what was put back by hand stays here.
    await page.locator('#q-size [data-opt="b"] [data-stance="pick"]').click(); await page.locator("[data-status]", { hasText: /^Saved/ }).waitFor()
    const sent = page.waitForResponse(r => r.url().endsWith("/send")); await page.locator("[data-send]").first().click(); assert.equal((await sent).status(), 200); await page.waitForTimeout(300)
    assert.deepEqual([await page.locator("#q-tablet").count(), await dark.locator("[data-look-good]").count(), await left()], [0, 1, 1])
  } finally { server.close(); await here.close(); for (const key of Object.keys(process.env)) if (!(key in was)) delete process.env[key]; Object.assign(process.env, was) }
})

test("PG-13 the page shows what the conversation said about an answer, by itself, and not for one that changed since", async t => {
  if (!need(t)) return
  const { PICKS_HOME } = process.env, mine = { ...env, CLAUDE_CODE_SESSION_ID: ME }, dir = path.join(root, "picks/said")
  await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, "questions.json"), JSON.stringify({ title: "Said", kind: "plan", round: 1, waiting: ["one"], questions: [{ id: "one", round: 1, kind: "one", title: "Which?", options: [{ v: "a", name: "The first" }, { v: "b", name: "The second" }] }] }))
  await run(mine, root, "connect", "said", "Shop"); await run(env, root, "stop")
  process.env.PICKS_HOME = env.PICKS_HOME
  const server = await startServer(loadProject(root), { quiet: true, port: 0 }), here = await launch(root), delivery = server.pages.delivery
  try {
    const page = await (await here.newContext({ viewport: { width: 390, height: 844 } })).newPage(), at = `http://localhost:${server.port}/picks/said`, words = page.locator(".feedback-receipt [data-reply]")
    const save = (seq, expectedSeq, v) => fetch(at + "/answers", { method: "POST", headers: { "Content-Type": "application/json", Origin: `http://localhost:${server.port}` }, body: JSON.stringify({ round: 1, seq, expectedSeq, picks: { one: v } }) })
    assert.equal((await save(5, 0, "a")).status, 200)
    const requests = path.join(loadProject(root).state, "requests/said/1"); await fs.writeFile(path.join(requests, "5.json"), JSON.stringify({ round: 1, answers: { seq: 5 }, questions: [] }))
    await delivery.markRecorded("said", 1, 5)
    await page.goto(at, { waitUntil: "networkidle" }); await page.locator(".feedback-receipt", { hasText: "Recorded" }).waitFor(); assert.equal(await words.count(), 0)
    for (const [how, text] of [["", "Got it: the first. <b>It starts now.</b>"], [" --did", "It is up."]]) execFileSync("/bin/bash", ["-c", `node ${CLI} reply said${how} <<'EOF'\n${text}\nEOF`], { cwd: root, env: mine })
    await words.waitFor(); assert.equal(await words.textContent(), "Got it: the first. <b>It starts now.</b>"); assert.equal(await page.locator("[data-did]").textContent(), "Done: It is up.")
    // They are what to read first: in the color of the title, and clear of it.
    const [said, done, title] = await Promise.all([words, page.locator("[data-did]"), page.locator("h1")].map(l => l.evaluate(el => { const b = el.getBoundingClientRect(); return { color: getComputedStyle(el).color, top: b.top, bottom: b.bottom } })))
    assert.deepEqual([said.color, done.color], [title.color, title.color]); assert.ok(title.top - done.bottom >= 16, String(title.top - done.bottom))
    // Finished or parked, there is nothing to send any more. What was said stays.
    const file = path.join(dir, "questions.json"), set = JSON.parse(await fs.readFile(file, "utf8")); await fs.writeFile(file, JSON.stringify({ ...set, done: true })); await page.locator(".feedback-receipt", { hasText: "Recorded" }).waitFor({ state: "detached" })
    assert.deepEqual([await words.textContent(), await page.locator("[data-did]").textContent()], ["Got it: the first. <b>It starts now.</b>", "Done: It is up."])
    execFileSync("/bin/bash", ["-c", `node ${CLI} reply said <<'EOF'\n${"x".repeat(200)}\nEOF`], { cwd: root, env: mine }); await page.locator("[data-reply]", { hasText: "xxxx" }).waitFor()
    assert.ok(await words.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth), "a long word stays on the page")
    await fs.writeFile(file, JSON.stringify(set)); await page.locator(".feedback-receipt", { hasText: "Recorded" }).waitFor()
    // Nor beside another choice that never got saved, when the page brings it back.
    await page.route("**/answers", r => r.abort()); await page.locator("#q-one").getByRole("button", { name: "Pick B" }).click(); await words.waitFor({ state: "detached" })
    await fs.writeFile(file, JSON.stringify({ ...set, done: true })); await page.reload({ waitUntil: "networkidle" }); await page.locator("h1").waitFor(); assert.equal(await words.count(), 0)
    await fs.writeFile(file, JSON.stringify(set)); await page.unroute("**/answers"); await page.evaluate(() => localStorage.clear()); await page.goto("about:blank"); await page.goto(at, { waitUntil: "networkidle" }); await page.locator(".feedback-receipt", { hasText: "Recorded" }).waitFor()
    assert.equal((await save(6, 5, "b")).status, 200); await words.waitFor({ state: "detached" })
  } finally { server.close(); await here.close(); if (PICKS_HOME === undefined) delete process.env.PICKS_HOME; else process.env.PICKS_HOME = PICKS_HOME }
})

test("PG-14 a waiting question offers the app it can be answered in, and stays when an answer was begun here", async t => {
  if (!need(t)) return
  let status = 200
  const there = http.createServer((_, res) => res.writeHead(status).end("the app")); await new Promise(done => there.listen(0, "127.0.0.1", done))
  const mine = { ...env, CLAUDE_CODE_SESSION_ID: ME }, at = `http://localhost:${there.address().port}/shop`, topic = path.join(root, "picks/in-the-app")
  await fs.cp(path.join(root, "picks/homepage-hero"), topic, { recursive: true, filter: from => !/working|answers|history/.test(from.slice(root.length)) })
  await run(mine, root, "app", "--name", "Counter", "--at=" + at); await run(mine, root, "connect", "in-the-app", "Shop homepage"); await run(mine, root, "stop")
  process.env.PICKS_HOME = env.PICKS_HOME
  const server = await startServer(loadProject(root), { quiet: true, port: 0 }), here = await launch(root)
  try {
    for (const viewport of [{ width: 1280, height: 800 }, { width: 360, height: 740 }]) {
      const page = await here.newPage({ viewport })
      await page.goto(`http://localhost:${server.port}/picks/in-the-app`)
      const link = page.getByRole("link", { name: "Open in Counter" })
      await link.waitFor()
      assert.equal(await link.getAttribute("href"), at + "/in-the-app")
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing runs off the side")
      if (process.env.PICKS_SHOTS) await page.screenshot({ path: path.join(process.env.PICKS_SHOTS, `app-${viewport.width}.png`) })
      assert.match(page.url(), /in-the-app$/, "and nothing opens by itself")
      await page.close()
    }
    const sent = await here.newPage(); let asked = 0; sent.on("request", r => { if (r.url().endsWith("/app")) asked++ })
    await sent.goto(`http://localhost:${server.port}/picks/in-the-app?from=app`, { waitUntil: "networkidle" }); await sent.locator('[data-q="opening"]').waitFor()
    assert.deepEqual([asked, await sent.locator("[data-app]").count()], [0, 0], "someone the app sent here isn't sent back")
    status = 502
    const other = await here.newPage(), heard = other.waitForResponse(r => r.url().endsWith("/app"))
    await other.goto(`http://localhost:${server.port}/picks/in-the-app`); await (await heard).finished(); await other.locator('[data-q="opening"]').waitFor(); await other.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    assert.equal(await other.locator("[data-app]").count(), 0, "an app that is down isn't offered")
    status = 200
    const page = await here.newPage()
    await page.goto(`http://localhost:${server.port}/picks/in-the-app`)
    await page.getByRole("link", { name: "Open in Counter" }).waitFor()
    await page.locator('[data-q="opening"] .pickItem').first().click()
    await page.locator("[data-app]").waitFor({ state: "detached" })
    // With one question, sending its answer leaves nothing to open the app for. The send is a stand-in, so nobody is told.
    const one = path.join(root, "picks/one-thing"), set = JSON.parse(await fs.readFile(path.join(topic, "questions.json"), "utf8"))
    await fs.cp(topic, one, { recursive: true }); await fs.writeFile(path.join(one, "questions.json"), JSON.stringify({ ...set, waiting: ["opening"], questions: set.questions.filter(q => q.id === "opening") }))
    await run(mine, root, "connect", "one-thing", "Shop homepage"); await run(mine, root, "stop")
    const last = await here.newPage(); await last.route("**/picks/one-thing/send", route => route.fulfill({ json: { delivery: "queued" } }))
    await last.goto(`http://localhost:${server.port}/picks/one-thing`); await last.locator("[data-app]").waitFor()
    await last.locator('[data-q="opening"] .pickItem').first().click(); await last.locator("[data-app]").waitFor({ state: "detached" })
    const sent2 = last.waitForResponse(r => r.url().endsWith("/send")); await last.locator(".send-group > button").first().click(); await (await sent2).finished()
    await last.waitForTimeout(300); assert.equal(await last.locator("[data-app]").count(), 0, "and it doesn't come back once the answer is sent")
  } finally { server.close(); await here.close(); there.close(); there.closeAllConnections(); await run(mine, root, "app", "--off") }
})
