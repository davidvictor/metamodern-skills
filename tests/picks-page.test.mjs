import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import test, { after, before } from "node:test"
import { launch } from "../metamodern-run-picks/scripts/lib/browser.mjs"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { ME, makeHome, run } from "./picks-fixture.mjs"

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
