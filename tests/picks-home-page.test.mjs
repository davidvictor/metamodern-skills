import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import test, { after, before } from "node:test"
import { launch } from "../metamodern-run-picks/scripts/lib/browser.mjs"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { ME, makeHome, run } from "./picks-fixture.mjs"

// One made-up bookshop, with something in every part of the home page. PICKS_SHOTS=<folder> also saves what each part looks like.
let sandbox, root, env, browser, server, at
const shots = process.env.PICKS_SHOTS, now = (hours = 0) => new Date(Date.now() - hours * 36e5).toISOString()
const file = (id, name = "questions.json") => path.join(root, "picks", id, name)
const read = async (id, name) => JSON.parse(await fs.readFile(file(id, name), "utf8"))
async function ask(id, kind, area, title, q, more = {}, connect = true) {
  await run(env, root, "new", id, "--ask", kind, "--area", area, "--title", title)
  const set = await read(id)
  Object.assign(set.questions[0], q); Object.assign(set, { ...more, ask: { ...set.ask, ...more.ask } })
  for (const p of q.pictures ?? []) await fs.copyFile(path.join("metamodern-run-picks/assets/example/homepage-hero/img", path.basename(p.img)), file(id, p.img))
  await fs.writeFile(file(id), JSON.stringify(set))
  if (connect) { const { code, stderr } = await run(env, root, "connect", id, area); assert.equal(code, 0, stderr) }
}
before(async () => {
  sandbox = await makeHome(); env = { ...sandbox.env, HOME: process.env.HOME, CLAUDE_CODE_SESSION_ID: ME }
  root = path.join(sandbox.home, "shop")
  await fs.mkdir(root)
  await run(env, root, "init", "--person", "Sam", "--name", "Harbor Books", "--accent", "#2E5E63")
  await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "busy", pid: 1 }] })
  await run(env, root, "example")
  const hero = await read("homepage-hero"); hero.waiting = []; hero.area = "Homepage"; await fs.writeFile(file("homepage-hero"), JSON.stringify(hero))
  await fs.writeFile(file("launch-plan"), JSON.stringify({ ...await read("launch-plan"), waiting: [] }))
  const commit = (branch, from, files) => { git("checkout", "-qb", branch, from); for (let i = 0; i < files; i++) execFileSync("sh", ["-c", `echo ${branch}${i} > ${branch}-${i}.txt`], { cwd: root }); git("add", "--", ...Array.from({ length: files }, (_, i) => `${branch}-${i}.txt`)); git("commit", "-qm", "Draw " + branch) }
  const git = (...args) => execFileSync("git", ["-C", root, "-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" })
  git("init", "-q", "-b", "main"); await fs.writeFile(path.join(root, "README.md"), "Shop"); git("add", "README.md"); git("commit", "-qm", "Start")
  commit("cart-sheet", "main", 4); commit("checkout-steps", "cart-sheet", 20); commit("shelf-labels", "main", 1); commit("harbor-header", "main", 18); commit("gift-ideas", "main", 4); commit("old-banner", "main", 4); commit("cart-spacing", "cart-sheet", 1); git("checkout", "-q", "checkout-steps"); git("merge", "-q", "--no-edit", "cart-spacing"); git("branch", "opening-hours", "main"); git("checkout", "-q", "main")
  const config = JSON.parse(await fs.readFile(path.join(root, "picks.config.json"), "utf8"))
  await fs.writeFile(path.join(root, "picks.config.json"), JSON.stringify({ ...config, board: true }))
  for (const [branch, title, area, part, state] of [["cart-sheet", "The cart opens in a sheet", "Checkout"], ["checkout-steps", "Checkout in three steps", "Checkout"], ["shelf-labels", "Labels on the shelves", "Homepage", "harbor-header"], ["harbor-header", "The harbor in the header", "Homepage"], ["opening-hours", "Opening hours are right", "Homepage"], ["gift-ideas", "Three ways to wrap a gift", "Checkout", null, "hold"], ["old-banner", "The summer banner", "Homepage", null, "finished"]])
    await run(env, root, "branch", branch, "--title", title, "--area", area, ...(part ? ["--part", part] : []), ...(state ? ["--state", state] : []), ...(branch === "harbor-header" ? ["--waits", "cart-sheet"] : []))
  await ask("cart", "finished", "Checkout", "The cart opens in a sheet", { why: "It opens over any page, and closing it leaves you where you were.", pictures: [{ img: "img/hero-a.svg" }] }, { branch: "cart-sheet", ask: { names: ["Cart sheet"] } })
  await ask("gift", "question", "Checkout", "Can the receipt show that it’s a gift?", { why: "Whoever opens the box could read it.", options: [{ v: "a", name: "Hide it", words: "The receipt just says Thank you" }, { v: "b", name: "Show it", words: "The same as any order" }] })
  await ask("post", "words", "Release", "Post this note to the shop’s channel?", { for: "post this to the shop’s channel", goLabel: "Post it" }, { ask: { quote: "The cart now opens in a sheet.\nPull it down to close it." } })
  await ask("hours", "told", "Homepage", "Opening hours are right on holidays", { items: ["They read the calendar"], pictures: [{ img: "img/hero-b.svg" }] }, { progress: [{ at: now(1), text: "On main", state: "done" }], done: true })
  await ask("search", "told", "Search", "Search forgives a typo", { items: ["One letter off still finds it"] }, { progress: [{ at: now(2), text: "Checks running", state: "doing" }] })
  await run(env, root, "stop")
  Object.assign(process.env, { PICKS_HOME: env.PICKS_HOME, PICKS_CLAUDE: env.PICKS_CLAUDE, PICKS_CODEX: env.PICKS_CODEX, PICKS_STATE: env.PICKS_STATE, PICKS_LOG: env.PICKS_LOG, CLAUDE_CONFIG_DIR: env.CLAUDE_CONFIG_DIR })
  browser = await launch(root)
  server = await startServer(loadProject(root), { quiet: true, port: 0 }); at = `http://localhost:${server.port}/picks`
})
after(async () => { server?.close(); await browser?.close(); await run(env, root, "stop"); await fs.rm(sandbox.home, { recursive: true, force: true }) })
const need = t => { if (!browser) { if (process.env.CANVAS_BROWSER_TESTS === "required") assert.fail("no Chromium"); t.skip("no Chromium here") } return !!browser }
async function page(size = {}, hash = "") {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, ...size }), p = await context.newPage()
  p.errors = []; p.on("pageerror", e => p.errors.push(e.message)); p.on("console", m => { if (m.type() === "error") p.errors.push(m.text()) })
  await p.goto(at + hash, { waitUntil: "networkidle" }); await p.waitForTimeout(350)
  return p
}
const snap = async (p, name, fullPage = true) => { if (shots) await p.screenshot({ path: path.join(shots, name + ".png"), fullPage }) }
const has = (p, text) => p.getByText(text, { exact: false }).first().isVisible()

test("PV-01 every part fits a computer, a phone and a small phone, in Light and Dark, with no errors", async t => {
  if (!need(t)) return
  await Promise.all([[1280, 900, "light"], [1280, 900, "dark"], [768, 1024, "light"], [390, 844, "dark"], [360, 740, "light"]].map(async ([width, height, colorScheme]) => {
    for (const hash of ["", "#board", "#decisions"]) {
      const p = await page({ viewport: { width, height }, colorScheme }, hash), over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      assert.ok(over <= 0, `${hash || "inbox"} at ${width} is ${over} px too wide`)
      await snap(p, `${hash.slice(1) || "inbox"}-${width}-${colorScheme}`)
      assert.deepEqual(p.errors, []); await p.context().close()
    }
  }))
})

test("PV-02 the list says what needs the person, and the sidebar pops out and stays", async t => {
  if (!need(t)) return
  const p = await page()
  assert.equal(await p.locator("h1").innerText(), "Three things need you")
  assert.ok(await has(p, "When you have time") && await has(p, "What should people see first?"))
  assert.equal(await p.locator(".h-side").count(), 0, "it starts closed")
  await p.click("[data-side]")
  await p.locator(".h-side").getByRole("button", { name: "Post this note" }).click()
  await p.locator(".h-quote", { hasText: "Pull it down to close it." }).waitFor()
  await p.waitForTimeout(300); await snap(p, "sidebar")
  await p.reload({ waitUntil: "networkidle" })
  assert.equal(await p.locator(".h-side").count(), 1, "and it is still open next time")
  await p.click("[data-side]"); await p.context().close()
})

test("PV-03 a yes can be taken back, and is sent only when the time is up", async t => {
  if (!need(t)) return
  const p = await page()
  await p.getByRole("button", { name: "Looks right" }).click()
  await p.getByRole("button", { name: "Undo" }).waitFor()
  assert.equal(await p.locator("h1").innerText(), "Two things need you")
  await snap(p, "undo")
  await p.getByRole("button", { name: "Undo" }).click()
  await p.getByRole("button", { name: "Looks right" }).waitFor()
  assert.equal(await p.locator("h1").innerText(), "Three things need you")
  await p.waitForTimeout(5400)
  assert.equal(await p.locator("h1").innerText(), "Three things need you", "nothing went after Undo")
  await p.getByRole("button", { name: "Looks right" }).click()
  await p.getByText("On its way to Checkout").waitFor({ timeout: 9000 })
  assert.deepEqual((await read("cart", "answers.json")).rounds[1].picks, { ask: "go" })
  await p.context().close()
})

test("PV-04 not yet takes words and spots on the picture, and closing the page still sends it", async t => {
  if (!need(t)) return
  await ask("shelf", "finished", "Homepage", "A shelf for new books", { pictures: [{ img: "img/hero-c.svg" }] })
  const p = await page()
  await p.locator('[data-set="shelf"]').click()
  await p.locator('[data-set="shelf"] img').waitFor()
  await p.getByRole("button", { name: "Not yet" }).click()
  assert.ok(await p.getByRole("button", { name: "Send to Homepage" }).isDisabled(), "a no says why")
  await p.keyboard.type("Too crowded")
  const box = await p.locator(".h-shot").boundingBox()
  await p.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.5)
  await p.getByPlaceholder("What about this spot?").fill("Smaller spines")
  await snap(p, "not-yet")
  await p.getByRole("button", { name: "Send to Homepage" }).click()
  await p.getByRole("button", { name: "Undo" }).waitFor()
  await p.goto("about:blank"); await p.waitForTimeout(700)
  const saved = (await read("shelf", "answers.json")).rounds[1], [mark] = saved.marks.ask
  assert.deepEqual([saved.picks, saved.notes, mark.text, mark.of], [{ ask: "notyet" }, { ask: "Too crowded" }, "Smaller spines", [1200, 750]])
  assert.ok(Math.abs(mark.x - 0.25) < 0.01 && Math.abs(mark.y - 0.5) < 0.01, `${mark.x}, ${mark.y}`)
  await p.context().close()
})

test("PV-05 a short question is answered in place, and later puts one away", async t => {
  if (!need(t)) return
  const p = await page({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  if (!await p.getByRole("button", { name: "Hide it" }).isVisible()) await p.locator('button[data-set="gift"]').tap()
  await p.getByRole("button", { name: "Hide it" }).tap()
  await p.waitForTimeout(5600)
  assert.deepEqual((await read("gift", "answers.json")).rounds[1].picks, { ask: "a" })
  await p.getByRole("button", { name: "Later" }).tap()
  await snap(p, "later-phone")
  await p.getByRole("menuitem", { name: "Tomorrow morning" }).tap()
  await p.getByText("You’re done for now").waitFor()
  assert.ok(await has(p, "Post this note"), "it waits under When you have time")
  await snap(p, "calm-phone"); await p.context().close()
})

test("PV-06 putting something back asks first, and says it was asked", async t => {
  if (!need(t)) return
  const p = await page(), row = p.locator('.h-row[data-set="hours"]')
  await row.getByRole("button", { name: "Put back" }).click()
  await p.getByRole("button", { name: "Keep it" }).click()
  assert.equal((await read("hours")).round, 1)
  await row.getByRole("button", { name: "Put back" }).click()
  await p.waitForTimeout(400); await snap(p, "put-back")
  await p.getByRole("button", { name: "Put it back" }).click()
  await p.getByText("Asking Homepage to put it back").waitFor()
  assert.equal((await read("hours")).round, 2)
  await p.context().close()
})

test("PV-07 the board opens by area, and a card says what is in it, what it is part of and what it holds up", async t => {
  if (!need(t)) return
  const p = await page({}, "#board")
  if (!await p.locator(".h-piece", { has: p.getByText("Checkout in three steps", { exact: true }) }).count()) await p.locator(".h-ah", { hasText: "Checkout" }).click()
  await p.locator(".h-piece", { has: p.getByText("Checkout in three steps", { exact: true }) }).click()
  const panel = p.getByRole("dialog")
  await panel.getByRole("button", { name: "The cart opens in a sheet" }).waitFor()
  await p.waitForTimeout(350); await snap(p, "card")
  await panel.getByRole("button", { name: "The cart opens in a sheet" }).click()
  assert.ok(await panel.getByText("Holds up").isVisible()); assert.ok(await panel.getByText("Part of", { exact: true }).isVisible())
  await panel.getByRole("button", { name: "Checkout in three steps" }).click()
  assert.ok(await panel.getByRole("button", { name: "Cart spacing" }).isVisible(), "a part with no title is inside its group")
  await p.keyboard.press("Escape")
  assert.equal(await panel.count(), 0)
  await p.context().close()
})

test("PV-13 on hold and finished are out of the count, and a part with no title has no line of its own", async t => {
  if (!need(t)) return
  const p = await page({}, "#board"), area = p.locator(".h-ah", { hasText: "Checkout" })
  if (!await p.locator(".h-piece", { has: p.getByText("Checkout in three steps", { exact: true }) }).count()) await area.click()
  assert.ok(await area.getByText("2 moving", { exact: false }).isVisible())
  assert.equal(await p.locator(".h-piece", { hasText: /Cart spacing|wrap a gift|summer banner/ }).count(), 0)
  assert.ok(await p.locator(".h-piece", { has: p.getByText("Checkout in three steps", { exact: true }) }).getByText("2 more branches are in it").isVisible())
  await p.getByRole("button", { name: "1 on hold" }).click()
  assert.ok(await p.locator(".h-piece", { hasText: "Three ways to wrap a gift" }).getByText("On hold").isVisible())
  await snap(p, "board-on-hold")
  await p.getByRole("button", { name: "1 finished" }).click()
  assert.ok(await p.locator(".h-piece", { hasText: "The summer banner" }).getByText("Finished").isVisible())
  assert.deepEqual(p.errors, []); await p.context().close()
})

test("PV-14 a group with two designs the person said yes to is joining, and so are its parts", async t => {
  if (!need(t)) return
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }), p = await context.newPage(), changed = now(1)
  const card = (branch, inside, title) => ({ branch, title: title ?? branch, named: !!title, area: title ? "Shop" : null, part: null, joined: false, state: null, inside, files: 9, small: false, changed, waits: [] })
  await p.route("**/picks/_board", r => r.fulfill({ json: { at: changed, stale: false, quiet: 14, cards: [card("tonight", null, "Tonight"), card("one", "tonight", "One"), card("two", "tonight", "Two"), card("three", "tonight", "Three"), card("four", "tonight", "Four"), card("idea", null, "An idea")] } }))
  await p.route("**/picks/_home", async r => { const data = await (await r.fetch()).json(), row = data.rows[0]; await r.fulfill({ json: { ...data, rows: [["one", "go"], ["two", "go"], ["four", "notyet"]].map(([branch, yes]) => ({ ...row, id: branch, branch, yes, title: branch, needs: 0, open: 0, pending: false, parked: null, ask: "finished" })) } }) })
  await p.goto(at + "#board", { waitUntil: "networkidle" })
  if (!await p.locator(".h-piece").count()) await p.locator(".h-ah", { hasText: "Shop" }).click()
  const stage = async name => (await p.locator(".h-piece", { has: p.getByText(name, { exact: true }) }).locator(".h-track").innerText()).trim()
  assert.deepEqual(await Promise.all(["Tonight", "One", "Three", "Four", "An idea"].map(stage)), ["Joining", "Joining", "Joining", "Drawing", "Drawing"])
  await context.close()
})

test("PV-08 decisions keep the person's words, by day and by topic", async t => {
  if (!need(t)) return
  const p = await page({}, "#decisions")
  assert.ok(await has(p, "Today") && await has(p, "Too crowded") && await has(p, "Smaller spines"))
  await snap(p, "decisions")
  await p.getByRole("button", { name: "By topic" }).click()
  await p.locator(".set-row", { hasText: "Homepage hero" }).waitFor()
  await p.context().close()
})

test("PV-09 locking the phone or switching apps right after a tap still sends it", async t => {
  if (!need(t)) return
  await ask("door", "finished", "Homepage", "A door that says open", { pictures: [{ img: "img/hero-a.svg" }] })
  const p = await page({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  if (await p.locator('button[data-set="door"]').count()) await p.locator('button[data-set="door"]').tap()
  await p.locator('article[data-set="door"]').getByRole("button", { name: "Looks right" }).tap()
  await p.getByRole("button", { name: "Undo" }).waitFor()
  // The phone pauses a hidden page, so nothing may wait for a timer.
  await p.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")) })
  await p.waitForTimeout(900)
  assert.deepEqual((await read("door", "answers.json")).rounds[1].picks, { ask: "go" }, "sent before the five seconds are up")
  assert.equal(await p.getByRole("button", { name: "Undo" }).count(), 0, "and no Undo is offered for something already sent")
  await p.context().close()
})


test("PV-10 something old is let go of after a question, from the dots or a right-click, and comes back", async t => {
  if (!need(t)) return
  await ask("sign", "finished", "Homepage", "A sign for the window", { pictures: [{ img: "img/hero-a.svg" }] })
  await fetch(at + "/sign/answers", { method: "POST", headers: { "content-type": "application/json", origin: new URL(at).origin }, body: JSON.stringify({ round: 1, expectedSeq: 0, seq: 10, picks: { ask: "go" } }) })
  for (const phone of [false, true]) {
    const p = await page(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : {}), box = p.locator("dialog[data-confirm]"), row = p.locator('div.h-row[data-set="sign"]')
    await p.getByRole("button", { name: "More for A sign for the window" }).click()
    await snap(p, "cancel-menu" + (phone ? "-phone" : ""), false)
    await p.getByRole("menuitem", { name: /Cancel these answers/ }).click()
    await box.waitFor(); await p.waitForTimeout(250); await snap(p, "cancel-ask" + (phone ? "-phone" : ""), false)
    assert.equal(await p.evaluate(() => document.activeElement.textContent), "Keep them", "the safe answer has the focus")
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0)
    await box.getByRole("button", { name: "Keep them" }).click()
    assert.ok(await row.isVisible(), "nothing changes until the person says so")
    if (phone) await p.getByRole("button", { name: "More for A sign for the window" }).click(); else await row.click({ button: "right", position: { x: 200, y: 20 } })
    await p.getByRole("menuitem", { name: /Cancel these answers/ }).click(); await box.locator("[data-confirm-yes]").click()
    await row.waitFor({ state: "detached" })
    await p.getByRole("button", { name: "Undo" }).click(); await row.waitFor()
    await p.getByRole("button", { name: "More for A sign for the window" }).click(); await p.getByRole("menuitem", { name: /Cancel these answers/ }).click(); await box.locator("[data-confirm-yes]").click(); await row.waitFor({ state: "detached" })
    await p.locator(".h-tabs").getByText("Decisions").click(); await p.getByText("Canceled before it was sent").waitFor(); await snap(p, "cancel-decisions" + (phone ? "-phone" : ""), false)
    await p.getByRole("button", { name: "Put back" }).click(); await p.getByText("Canceled before it was sent").waitFor({ state: "detached" })
    assert.deepEqual(p.errors, []); await p.context().close()
  }
  // One question on a topic's own page.
  const p = await page(); await p.goto(at + "/homepage-hero", { waitUntil: "networkidle" }); const card = p.locator("section.q").filter({ has: p.locator(".q-state .st-open") }).first(), name = await card.getAttribute("data-q"), before = await p.locator("section.q[data-q]").count()
  await card.locator("[data-dots]").click(); await p.getByRole("menuitem", { name: /Cancel this question/ }).click(); await p.locator("dialog[data-confirm]").waitFor(); await p.waitForTimeout(250); await p.screenshot(shots ? { path: path.join(shots, "cancel-topic.png") } : {})
  await p.locator("[data-confirm-yes]").click(); await p.locator("[data-canceled]").waitFor(); await p.locator(`#q-${name}`).waitFor({ state: "detached" })
  assert.equal(await p.locator("section.q[data-q]").count(), before - 1, "only that one")
  // The same page, already open somewhere else, notices by itself.
  const other = await page(); await other.goto(at + "/homepage-hero", { waitUntil: "networkidle" }); assert.equal(await other.locator(`#q-${name}`).count(), 0)
  await p.locator("#settled summary").click(); await p.locator("#settled").getByText(/^Canceled /).waitFor(); await snap(p, "cancel-settled"); await p.locator(`[data-put-back="${name}"]`).click(); await p.locator(`#q-${name}`).waitFor()
  await other.locator(`#q-${name}`).waitFor({ timeout: 9000 }); await other.context().close()
  assert.deepEqual(p.errors, []); await p.context().close()
})

test("PV-11 on a slow computer the page waits for one look before the next, and an older one never wins", async t => {
  if (!need(t)) return
  const page = await browser.newPage(); t.after(() => page.close())
  let open = 0, most = 0, looks = 0
  await page.route("**/picks/_home", async route => { looks++; most = Math.max(most, ++open); await new Promise(done => setTimeout(done, 7000)); open--; await route.continue().catch(() => {}) })
  await page.goto(at); await page.waitForTimeout(12_500)
  assert.equal(most, 1, "no pile of requests"); assert.equal(looks, 2)
  assert.match(await page.locator("h1").innerText(), /you/)
})

test("PV-12 a topic's page waits for its questions before it looks again", async t => {
  if (!need(t)) return
  const page = await browser.newPage(); t.after(() => page.close())
  await page.goto(at + "/homepage-hero"); await page.locator("h1").first().waitFor()
  let open = 0, most = 0, looks = 0
  await page.route("**/homepage-hero/data", async route => { looks++; most = Math.max(most, ++open); await new Promise(done => setTimeout(done, 9000)); open--; await route.continue().catch(() => {}) })
  const set = await read("homepage-hero"), heading = "A heading that changed"
  t.after(() => fs.writeFile(file("homepage-hero"), JSON.stringify(set)))
  await fs.writeFile(file("homepage-hero"), JSON.stringify({ ...set, heading }))
  await page.getByText(heading).first().waitFor({ timeout: 20_000 })
  assert.deepEqual([most, looks], [1, 1])
})
