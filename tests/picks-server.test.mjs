import assert from "node:assert/strict"
import fs from "node:fs/promises"
import http from "node:http"
import path from "node:path"
import test, { afterEach, beforeEach } from "node:test"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { phonePage, startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { makeHome, post, request, run } from "./picks-fixture.mjs"

let sandbox, root, server, port, topic
beforeEach(async () => {
  sandbox = await makeHome()
  root = path.join(sandbox.home, "shop"); topic = path.join(root, "picks/homepage-hero")
  await fs.mkdir(root)
  await run(sandbox.env, root, "init", "--person", "Sam", "--name", "Shop", "--accent", "#2F5BEA")
  await run(sandbox.env, root, "example")
  process.env.PICKS_HOME = sandbox.env.PICKS_HOME
  server = await startServer(loadProject(root), { quiet: true, port: 0 }); port = server.port
})
afterEach(async () => { server.close(); await fs.rm(sandbox.home, { recursive: true, force: true }) })
const get = (route, headers = {}) => request(port, route, { headers: { host: `localhost:${port}`, ...headers } })
const answers = () => fs.readFile(path.join(topic, "answers.json"), "utf8").then(JSON.parse)

test("PS-01 serves the page, the list, the project's name and its colors", async () => {
  assert.match((await get("/picks/homepage-hero")).text, /_brand\.css/)
  assert.deepEqual((await get("/picks/_list")).data.map(t => [t.id, t.open]), [["homepage-hero", 3], ["launch-plan", 2]])
  assert.match((await get("/picks/_theme.js")).text, /"name":"Shop","person":"Sam","accent":\{"light":"#2F5BEA"/)
  assert.match((await get("/picks/_brand.css")).text, /--accent: #2F5BEA/)
  const { data } = await get("/picks/homepage-hero/data")
  assert.deepEqual(data.sizes["img/hero-a.svg"], [1200, 750])
  assert.equal((await get("/picks/nothing-here")).status, 404)
})

test("PS-02 saves in order, and refuses an answer based on an older version", async () => {
  const save = data => post(port, "/picks/homepage-hero/answers", { round: 1, expectedSeq: 0, ...data })
  assert.deepEqual((await save({ seq: 10, picks: { opening: "b" } })).data, { saved: true, round: 1, seq: 10 })
  const old = await save({ seq: 11, picks: { opening: "c" } })
  assert.deepEqual([old.status, old.data.seq], [409, 10])
  assert.equal((await save({ seq: 12, expectedSeq: 10, round: 2, picks: { opening: "c" } })).status, 409)
  assert.equal((await answers()).rounds[1].picks.opening, "b")
  const both = await Promise.all([20, 21].map(seq => save({ seq, expectedSeq: 10, picks: { opening: "a" } })))
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409], "two pages cannot both win")
})

test("PS-03 never replaces answers it cannot read", async () => {
  await fs.writeFile(path.join(topic, "answers.json"), "{ half")
  assert.equal((await post(port, "/picks/homepage-hero/answers", { round: 1, expectedSeq: 0, seq: 5, picks: { opening: "a" } })).status, 500)
  assert.equal(await fs.readFile(path.join(topic, "answers.json"), "utf8"), "{ half")
})

test("PS-04 answers only this computer's own pages", async () => {
  assert.equal((await get("/picks", { host: "evil.example" })).status, 403)
  const body = { round: 1, expectedSeq: 0, seq: 5, picks: { opening: "a" } }
  assert.equal((await post(port, "/picks/homepage-hero/answers", body, { origin: "https://evil.example" })).status, 403)
  assert.equal((await post(port, "/picks/homepage-hero/answers", body, { "content-type": "text/plain" })).status, 403)
  assert.equal((await request(port, "/picks/homepage-hero/answers", { method: "POST", body: "{}", headers: { host: `localhost:${port}`, "content-type": "application/json" } })).status, 403)
})

test("PS-05 gives out only pictures from the topic, and a picture cannot run anything", async () => {
  const picture = await get("/picks/homepage-hero/files/img/hero-a.svg")
  assert.equal(picture.status, 200)
  assert.match(picture.headers["content-security-policy"], /default-src 'none'.*sandbox/)
  for (const route of ["questions.json", "../launch-plan/questions.json", "%2e%2e/%2e%2e/picks.config.json", "..%2f..%2fpicks.config.json", ".secret.png"]) {
    assert.notEqual((await get("/picks/homepage-hero/files/" + route)).status, 200, route)
  }
  assert.notEqual((await get("/picks/_app/../../SKILL.md")).status, 200)
})

test("PS-06 parks a topic and puts it back as it was", async () => {
  const before = JSON.parse(await fs.readFile(path.join(topic, "questions.json"), "utf8"))
  assert.equal((await post(port, "/picks/homepage-hero/park", { to: "parked" })).status, 200)
  assert.ok((await get("/picks/_list")).data.find(t => t.id === "homepage-hero").parked)
  await post(port, "/picks/homepage-hero/park", { to: "back" })
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(topic, "questions.json"), "utf8")), before)
})

test("PS-07 follows new topics and colors without a restart", async () => {
  await fs.cp(topic, path.join(root, "picks/second"), { recursive: true })
  assert.equal((await get("/picks/second/data")).status, 200)
  const file = path.join(root, "picks.config.json"), config = JSON.parse(await fs.readFile(file, "utf8"))
  await fs.writeFile(file, JSON.stringify({ ...config, theme: { accent: "#B9583B" } }))
  assert.match((await get("/picks/_brand.css")).text, /--accent: #B9583B/)
  await fs.writeFile(file, "{ half")
  assert.match((await get("/picks/_brand.css")).text, /--accent: #B9583B/)
})

test("PS-08 the phone page takes one login on one address, and shares the saves", async () => {
  await fs.writeFile(path.join(topic, "img/unlisted.png"), "x")
  await fs.symlink(path.join(root, "picks.config.json"), path.join(topic, "img/link.png"))
  const phone = http.createServer(phonePage({ host: "mac.tail1.ts.net", login: "sam@example.com", https: 8443 }, server.pages))
  await new Promise(done => phone.listen(0, "127.0.0.1", done))
  const at = phone.address().port, good = { host: "mac.tail1.ts.net:8443", "tailscale-user-login": "sam@example.com" }, origin = "https://mac.tail1.ts.net:8443"
  const ask = async (route, headers = good) => (await request(at, route, { headers })).status
  try {
    assert.equal(await ask("/picks/homepage-hero/data"), 200)
    assert.equal(await ask("/picks/homepage-hero/files/img/hero-a.svg"), 200)
    assert.equal(await ask("/picks", { host: good.host }), 403)
    assert.equal(await ask("/picks", { ...good, "tailscale-user-login": "alex@example.com" }), 403)
    assert.equal(await ask("/picks", { ...good, host: "mac.tail1.ts.net" }), 403)
    for (const route of ["/_whoami", "/picks/homepage-hero/files/img/unlisted.png", "/picks/homepage-hero/files/img/link.png"]) assert.equal(await ask(route), 404, route)
    assert.equal((await post(at, "/picks/homepage-hero/park", { to: "parked" }, { ...good, origin })).status, 403)
    assert.equal((await post(at, "/picks/homepage-hero/answers", { round: 1, expectedSeq: 0, seq: 7, picks: { opening: "c" } }, { ...good, origin: "https://evil.example" })).status, 403)
    assert.equal((await post(at, "/picks/homepage-hero/answers", { round: 1, expectedSeq: 0, seq: 7, picks: { opening: "c" } }, { ...good, origin })).status, 200)
    assert.equal((await get("/picks/homepage-hero/data")).data.answers.rounds[1].picks.opening, "c")
  } finally { phone.close(); phone.closeAllConnections() }
})

test("PS-09 start, status and stop manage only this project's server", async () => {
  const other = path.join(sandbox.home, "other")
  await fs.mkdir(other)
  await run(sandbox.env, other, "init", "--person", "Ana")
  try {
    const [, first] = /localhost:(\d+)/.exec((await run(sandbox.env, root, "start")).stdout)
    assert.match((await run(sandbox.env, root, "start")).stdout, new RegExp(`Already running: http://localhost:${first}`))
    const [, second] = /localhost:(\d+)/.exec((await run(sandbox.env, other, "start")).stdout)
    assert.notEqual(first, second)
    assert.match((await run(sandbox.env, root, "stop")).stdout, /Stopped/)
    assert.match((await run(sandbox.env, other, "status")).stdout, new RegExp(`localhost:${second}/picks`))
  } finally { await run(sandbox.env, root, "stop"); await run(sandbox.env, other, "stop") }
})
