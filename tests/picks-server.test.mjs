import assert from "node:assert/strict"
import { execFile, spawn } from "node:child_process"
import fs from "node:fs/promises"
import http from "node:http"
import path from "node:path"
import test, { afterEach, beforeEach } from "node:test"
import { promisify } from "node:util"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { phonePage, startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { CLI, fontData, ME, SKILL, makeHome, post, request, run } from "./picks-fixture.mjs"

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
  assert.match((await get("/picks/_theme.js")).text, /"name":"Shop","person":"Sam","port":\d+,"accent":\{"light":"#2F5BEA"/)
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
    assert.equal(await ask("/picks/homepage-hero/files/img/hero-a.svg?v=12%3A34"), 200, "with the stamp the page adds")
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

test("PS-10 gives out only the fonts the project names, on the computer and on the phone", async () => {
  const font = await fontData(), brand = path.join(root, "brand"), outside = path.join(sandbox.home, "elsewhere.woff2")
  await fs.mkdir(path.join(brand, "folder.woff2"), { recursive: true })
  for (const [name, data] of [["Shop.woff2", font], ["Shop Bold.OTF", "OTTO rest"], ["Neighbor.woff2", font], ["words.woff2", "private words"], ["empty.woff2", ""], ["notes.txt", "private words"]]) await fs.writeFile(path.join(brand, name), data)
  await fs.writeFile(outside, font)
  await fs.symlink(outside, path.join(brand, "out.woff2"))
  await fs.symlink(sandbox.home, path.join(brand, "up"))
  await fs.symlink("notes.txt", path.join(brand, "disguised.woff2"))
  await fs.symlink("Shop.woff2", path.join(brand, "latest.woff2"))
  const named = ["Shop.woff2", "Shop Bold.OTF", "words.woff2", "empty.woff2", "out.woff2", "up/elsewhere.woff2", "disguised.woff2", "latest.woff2", "folder.woff2", "missing.woff2"]
  // The server started without fonts, so this also shows that it follows the config.
  assert.equal((await get("/picks/_fonts/Shop.woff2")).status, 404)
  const file = path.join(root, "picks.config.json"), config = JSON.parse(await fs.readFile(file, "utf8"))
  await fs.writeFile(file, JSON.stringify({ ...config, theme: { ...config.theme, fonts: named.map(name => "brand/" + name) } }))

  const phone = http.createServer(phonePage({ host: "mac.tail1.ts.net", login: "sam@example.com", https: 8443 }, server.pages))
  await new Promise(done => phone.listen(0, "127.0.0.1", done))
  const good = { host: "mac.tail1.ts.net:8443", "tailscale-user-login": "sam@example.com" }
  const onPhone = (route, headers = good) => request(phone.address().port, route, { headers })
  try {
    for (const ask of [get, onPhone]) {
      const sent = await ask("/picks/_fonts/Shop.woff2")
      assert.deepEqual([sent.status, sent.headers["content-type"], sent.headers["x-content-type-options"], sent.text], [200, "font/woff2", "nosniff", font.toString()])
      assert.equal((await ask("/picks/_fonts/Shop%20Bold.OTF")).headers["content-type"], "font/otf")
      assert.equal((await ask("/picks/_fonts/latest.woff2")).status, 200, "a link to a font inside the project is fine")
      for (const [name, why] of [["Neighbor.woff2", "not named"], ["notes.txt", "not a font"], ["words.woff2", "text under a font's name"], ["empty.woff2", "nothing in it"], ["out.woff2", "a link out of the project"],
        ["elsewhere.woff2", "through a linked folder"], ["disguised.woff2", "a link to a file that is not a font"], ["folder.woff2", "a folder"], ["missing.woff2", "not there"], ["", "no name"], ["constructor", "no name of ours"],
        ["Shop.woff2/more", "past the file"], ["brand/Shop.woff2", "a path"], ["..%2fbrand%2fShop.woff2", "a hidden path"], ["%2e%2e/picks.config.json", "a climb"]]) {
        const refused = await ask("/picks/_fonts/" + name)
        assert.ok([400, 404].includes(refused.status), `${name}: ${why}`)
        assert.doesNotMatch(refused.text, /private words/)
      }
      const policy = (await ask("/picks/homepage-hero")).headers["content-security-policy"]
      assert.match(policy, /default-src 'self'/)
      assert.doesNotMatch(policy, /https?:|\*|font-src[^;]*data:/, "no other site, and no embedded font")
    }
    assert.equal((await onPhone("/picks/_fonts/Shop.woff2", { host: good.host })).status, 403, "the phone page still needs the login")
    assert.equal((await get("/picks/_fonts/Shop.woff2", { host: "evil.example" })).status, 403)
    assert.equal((await post(port, "/picks/_fonts/Shop.woff2", {})).status, 404)
  } finally { phone.close(); phone.closeAllConnections() }
})

test("PS-11 the phone shows a picture that moved to the person's own folder, and nothing else a link leads to", async () => {
  const drive = path.join(sandbox.home, "drive"), set = JSON.parse(await fs.readFile(path.join(topic, "questions.json"), "utf8")), shown = path.join(topic, "img/hero-a.svg")
  await fs.mkdir(path.join(drive, "homepage-hero/img"), { recursive: true })
  await fs.rename(shown, path.join(drive, "homepage-hero/img/hero-a.svg")); await fs.symlink(path.join(drive, "homepage-hero/img/hero-a.svg"), shown)
  const other = path.join(topic, "img/hero-b.svg")
  await fs.rename(other, path.join(drive, "elsewhere.svg")); await fs.symlink(path.join(drive, "elsewhere.svg"), other)
  assert.ok(JSON.stringify(set).includes("hero-b.svg"))
  const good = { host: "mac.tail1.ts.net", "tailscale-user-login": "sam@example.com" }
  // Neither does a topics folder inside a topic widen what may be shown.
  const folders = [path.join(topic, "img"), ...loadProject(root).topics]
  for (const [pictures, first] of [[drive, 200], [undefined, 404]]) {
    const phone = http.createServer(phonePage({ host: good.host, login: good["tailscale-user-login"], https: 443, pictures }, server.pages, folders))
    await new Promise(done => phone.listen(0, "127.0.0.1", done))
    try {
      const ask = async name => (await request(phone.address().port, "/picks/homepage-hero/files/img/" + name, { headers: good })).status
      assert.deepEqual([await ask("hero-a.svg"), await ask("hero-b.svg"), await ask("hero-c.svg")], [first, 404, 200])
    } finally { phone.close(); phone.closeAllConnections() }
  }
})

test("PS-12 a server that answers late is still the running one, and a login service takes over when it stops", async () => {
  const { running } = await import("../metamodern-run-picks/scripts/lib/server.mjs"), project = loadProject(root)
  const [, port] = /localhost:(\d+)/.exec((await run(sandbox.env, root, "start")).stdout), file = path.join(project.state, "server.json"), { pid } = JSON.parse(await fs.readFile(file, "utf8"))
  const keeper = spawn(process.execPath, [CLI, "serve", "--keep"], { cwd: root, env: sandbox.env, stdio: "ignore" })
  try {
    process.kill(pid, "SIGSTOP") // The computer is too busy to let it answer.
    const late = running(project); setTimeout(() => process.kill(pid, "SIGCONT"), 1600)
    assert.deepEqual([(await late)?.pid, (await late)?.port], [pid, Number(port)])
    await new Promise(done => setTimeout(done, 1500))
    assert.equal(keeper.exitCode, null, "the service waits while another one runs")
    process.kill(pid, "SIGSTOP")
    assert.match((await run(sandbox.env, root, "stop")).stderr, /too busy to answer/); process.kill(pid, 0); process.kill(pid, "SIGCONT")
    await run(sandbox.env, root, "stop")
    let now = null
    for (let i = 0; i < 60 && !now; i++) { await new Promise(done => setTimeout(done, 200)); now = await running(project) }
    assert.deepEqual([now?.pid, now?.port], [keeper.pid, Number(port)], "at the same address")
  } finally { try { process.kill(pid, "SIGCONT") } catch { /* it has stopped */ } keeper.kill(); await run(sandbox.env, root, "stop") }
})

const setTheme = async more => { const file = path.join(root, "picks.config.json"), config = JSON.parse(await fs.readFile(file, "utf8")); await fs.writeFile(file, JSON.stringify({ ...config, theme: { ...config.theme, ...more } })) }
const bytes = async route => { const r = await fetch(`http://localhost:${port}${route}`); return [r.status, r.headers.get("content-type"), Buffer.from(await r.arrayBuffer())] }

test("PS-13 a Home Screen and a link's preview get the project's own pictures, or a placeholder", async () => {
  const kept = name => fs.readFile(new URL("../metamodern-run-picks/assets/icon/" + name, import.meta.url)), [icon, share] = await Promise.all([kept("icon.png"), kept("share.png")])
  const first = await bytes("/picks/_icon.png")
  assert.deepEqual([first[0], first[1], first[2].equals(icon), (await bytes("/picks/_share.png"))[2].equals(share)], [200, "image/png", true, true])
  const page = (await bytes("/picks"))[2].toString()
  assert.match(page, /<title>Shop picks<\/title>/); assert.match(page, /rel="apple-touch-icon" href="\/picks\/_icon\.png"/); assert.match(page, /apple-mobile-web-app-title" content="Shop"/)
  assert.ok(page.includes(`property="og:image" content="http://localhost:${port}/picks/_share.png"`)); assert.match(page, /og:image:width" content="1200"/)
  const [status, type, manifest] = await bytes("/picks/_manifest.json"), said = JSON.parse(manifest)
  assert.deepEqual([status, type, said.name, said.start_url, said.display, said.icons[0].sizes], [200, "application/manifest+json", "Shop", "/picks", "standalone", "512x512"])
  // A topic's own title goes in its preview, as words and never as markup.
  const set = JSON.parse(await fs.readFile(path.join(topic, "questions.json"), "utf8")); await fs.writeFile(path.join(topic, "questions.json"), JSON.stringify({ ...set, title: `The "$&" <b>hero</b>` }))
  const own = (await bytes("/picks/homepage-hero"))[2].toString()
  assert.ok(own.includes('property="og:title" content="The &quot;$&amp;&quot; &lt;b&gt;hero&lt;/b&gt; · Shop"')); assert.ok(!own.includes("<b>hero"))
  // The project's own, without a restart. A picture that isn't one, or a link that leads out, changes nothing.
  await fs.mkdir(path.join(root, "brand")); await fs.copyFile(new URL("../metamodern-run-picks/assets/icon/share.png", import.meta.url), path.join(root, "brand/share.png"))
  const mine = Buffer.from(icon); mine[mine.length - 1] ^= 1; await fs.writeFile(path.join(root, "brand/icon.png"), mine)
  await setTheme({ icon: "brand/icon.png", share: "brand/share.png" })
  assert.ok((await bytes("/picks/_icon.png"))[2].equals(mine))
  await fs.writeFile(path.join(root, "brand/icon.png"), "not a picture"); assert.ok((await bytes("/picks/_icon.png"))[2].equals(icon))
  await fs.copyFile(new URL("../metamodern-run-picks/assets/icon/share.png", import.meta.url), path.join(root, "brand/icon.png")); assert.ok((await bytes("/picks/_icon.png"))[2].equals(icon), "an icon is square")
  await fs.rm(path.join(root, "brand/icon.png")); await fs.writeFile(path.join(sandbox.home, "private.png"), mine); await fs.symlink(path.join(sandbox.home, "private.png"), path.join(root, "brand/icon.png"))
  assert.ok((await bytes("/picks/_icon.png"))[2].equals(icon))
  const read = more => { const text = JSON.stringify({ format: "metamodern-picks/1", name: "Shop", person: "Sam", theme: more }); return fs.writeFile(path.join(root, "picks.config.json"), text).then(() => loadProject(root)) }
  for (const bad of [{ icon: "brand/icon.jpg" }, { icon: "../icon.png" }, { share: "/tmp/share.png" }, { tab: { open: "teal" } }, { tab: { mark: "mark.png" } }]) await assert.rejects(read(bad), /theme\./)
})

test("PS-14 the phone page gives them to its one login, and a tab can have its own colors and mark", async () => {
  await fs.writeFile(path.join(root, "mark.svg"), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 132 132"><path d="M9 9h9"/></svg><!-- </script> -->')
  await setTheme({ tab: { open: "#11826D", done: { light: "#9E0B32", dark: "#C43D51" }, mark: "mark.svg" } })
  const script = (await bytes("/picks/_theme.js"))[2].toString(), told = JSON.parse(/picksProject = (.*);/.exec(script)[1])
  assert.deepEqual([told.tab.open.dark, told.tab.done.dark, /^<svg /.test(told.tab.mark), script.includes("</script>")], ["#11826D", "#C43D51", true, false])
  const phone = http.createServer(phonePage({ host: "mac.tail1.ts.net", login: "sam@example.com", https: 443 }, server.pages)); await new Promise(done => phone.listen(0, "127.0.0.1", done))
  const at = phone.address().port, good = { host: "mac.tail1.ts.net", "tailscale-user-login": "sam@example.com" }
  try {
    for (const route of ["/picks/_icon.png", "/picks/_share.png", "/picks/_manifest.json"]) {
      assert.equal((await request(at, route, { headers: good })).status, 200, route)
      assert.equal((await request(at, route, { headers: { ...good, "tailscale-user-login": "alex@example.com" } })).status, 403, route)
      assert.equal((await request(at, route + "/x", { headers: good })).status, 404, route)
    }
    const page = await new Promise(done => http.get({ port: at, path: "/picks", headers: good }, r => { let text = ""; r.on("data", c => { text += c }); r.on("end", () => done(text)) }))
    assert.ok(page.includes('og:image" content="https://mac.tail1.ts.net/picks/_share.png"'))
  } finally { phone.close(); phone.closeAllConnections() }
})

test("PS-15 on a Mac the page's server belongs to macOS, not to the conversation that started it", async () => {
  // A stand-in for launchctl. It runs what it is given in a process group of its own, as macOS does, and forgets it when told.
  const jobs = path.join(sandbox.home, "jobs.log"), tool = path.join(sandbox.home, "launchctl.mjs")
  await fs.writeFile(tool, `#!/usr/bin/env node
import { spawn, execFileSync } from "node:child_process"; import fs from "node:fs"
const [verb, where, file] = process.argv.slice(2), log = ${JSON.stringify(jobs)}, pids = log + ".pids"
fs.appendFileSync(log, verb + " " + where + "\\n")
if (process.env.LAUNCHD_BROKEN) process.exit(5)
if (verb === "print" && !process.env.LAUNCHD_SILENT) process.exit(fs.existsSync(pids) ? 0 : 113)
if (process.env.LAUNCHD_SILENT && verb === "print") process.exit(5)
if (process.env.LAUNCHD_STUCK && verb === "bootout") process.exit(5)
if (verb === "bootstrap" && fs.existsSync(pids)) process.exit(5)
if (verb === "bootstrap") {
  const text = fs.readFileSync(file, "utf8"), part = (key, tag) => new RegExp("<key>" + key + "</key>\\\\s*<" + tag + ">([\\\\s\\\\S]*?)</" + tag + ">").exec(text)[1], strings = s => [...s.matchAll(/<string>([\\s\\S]*?)<\\/string>/g)].map(m => m[1])
  const env = Object.fromEntries([...part("EnvironmentVariables", "dict").matchAll(/<key>(.*?)<\\/key>\\s*<string>([\\s\\S]*?)<\\/string>/g)].map(m => [m[1], m[2]])), [node, ...args] = strings(part("ProgramArguments", "array"))
  const child = spawn(node, args, { cwd: part("WorkingDirectory", "string"), env, detached: true, stdio: "ignore" }); child.unref(); fs.writeFileSync(pids, String(child.pid)); if (process.env.LAUNCHD_SILENT) setTimeout(() => {}, 20000)
} else if (verb === "bootout") { try { process.kill(Number(fs.readFileSync(pids, "utf8")), "SIGTERM"); fs.rmSync(pids) } catch { process.exit(3) } }
`, { mode: 0o755 })
  // Where the server finds T3's command, its data and the browser that draws cut-outs. The one before inherited these.
  const places = { T3CODE_CLI_PATH: "/opt/t3 code/t3", T3CODE_HOME: "/opt/t3-home", XDG_CACHE_HOME: "/opt/cache", PLAYWRIGHT_BROWSERS_PATH: "/opt/browsers" }
  const env = { ...sandbox.env, PICKS_LAUNCHCTL: tool, SECRET_TOKEN: "not for a file", T3CODE_THREAD_ID: "not-this-thread", ...places, CLAUDE_CODE_SESSION_ID: "11111111-2222-4333-8444-555555555555" }, said = async () => (await fs.readFile(jobs, "utf8").catch(() => "")).trim().split("\n").map(l => l.split(" ")[0]).filter(v => v !== "print")
  const state = loadProject(root).state, job = path.join(state, "server.plist")
  assert.match((await run(env, root, "start")).stdout, /^Started: /)
  assert.deepEqual(await said(), ["bootstrap"])
  const text = await fs.readFile(job, "utf8")
  assert.match(text, /<key>SuccessfulExit<\/key>\s*<false\/>/, "it comes back after a crash, and stays away once stopped")
  for (const [key, value] of Object.entries(places)) assert.ok(text.includes(`<key>${key}</key><string>${value}</string>`), key)
  assert.doesNotMatch(text, /not for a file|not-this-thread|CLAUDE_CODE_SESSION_ID|RunAtLogin/)
  assert.equal((await fs.stat(job)).mode & 0o777, 0o600)
  assert.ok(!job.includes("LaunchAgents"), "nothing starts at login")
  assert.match((await run(env, root, "start")).stdout, /^Already running/)
  assert.match((await run(env, root, "stop")).stdout, /^Stopped\./)
  assert.match((await run(env, root, "status")).stdout, /Server: {2}stopped/)
  assert.deepEqual(await said(), ["bootstrap", "bootout"])
  await assert.rejects(fs.stat(job), { code: "ENOENT" })
  // Two conversations at once make one job, and it is still on record, so stop can end it.
  await fs.rm(jobs, { force: true })
  const two = await Promise.all([run(env, root, "start"), run(env, root, "start")])
  assert.deepEqual(two.map(r => r.stdout.split(":")[0]).sort(), ["Already running", "Started"])
  assert.deepEqual(await said(), ["bootstrap"])
  // When macOS keeps the job, Picks says so and still knows about it.
  const stuck = await run({ ...env, LAUNCHD_STUCK: "1" }, root, "stop")
  assert.notEqual(stuck.code, 0)
  assert.match(stuck.stderr, /macOS did not let go/)
  assert.ok((await fs.stat(job)).isFile())
  assert.match((await run(env, root, "stop")).stdout, /^Stopped\./)
  await assert.rejects(fs.stat(job), { code: "ENOENT" })
  await fs.rm(jobs, { force: true })
  // macOS can take it and never say so. Then nothing starts beside it, and it stays on record.
  const silent = await run({ ...env, LAUNCHD_SILENT: "1", PICKS_LAUNCHCTL_WAIT: "1500" }, root, "start")
  assert.notEqual(silent.code, 0)
  assert.match(silent.stderr, /macOS did not say/)
  assert.ok((await fs.stat(job)).isFile())
  assert.match((await run(env, root, "stop")).stdout, /^Stopped\./)
  await assert.rejects(fs.stat(job), { code: "ENOENT" })
  await fs.rm(jobs, { force: true })
  // Where macOS won't take it, such as over SSH, it starts the way it always did.
  assert.match((await run({ ...env, LAUNCHD_BROKEN: "1" }, root, "start")).stdout, /^Started: /)
  await run(env, root, "stop")
  await fs.rm(jobs, { force: true })
  assert.match((await run({ ...env, PICKS_LAUNCHCTL: "off" }, root, "start")).stdout, /^Started: /)
  await run(env, root, "stop")
  assert.deepEqual(await said(), [""], "off leaves macOS out of it")
})

test("PS-16 a project's own start command opens its page, and nothing plain ever takes its place", async () => {
  // It serves more than Picks, as a project's own service can, and leaves a page that is up alone.
  const config = path.join(root, "picks.config.json"), was = JSON.parse(await fs.readFile(config, "utf8")), own = path.join(root, "tools/open picks.sh"), calls = path.join(root, "calls"), beside = path.join(root, "beside.mjs")
  const set = more => fs.writeFile(config, JSON.stringify({ ...was, ...more })), lines = async () => (await fs.readFile(calls, "utf8").catch(() => "")).split("\n").filter(Boolean)
  await fs.mkdir(path.dirname(own), { recursive: true })
  await fs.writeFile(beside, `import { spawn } from "node:child_process"; spawn(process.execPath, [${JSON.stringify(CLI)}, "serve"], { detached: true, stdio: "ignore" }).unref()`)
  const script = body => fs.writeFile(own, `#!/bin/bash\necho "$PWD|$CLAUDE_CODE_SESSION_ID" >> "${calls}"\n${body}\n`, { mode: 0o755 })
  await script(`"${process.execPath}" "${beside}"`); await set({ start: "tools/open picks.sh" })
  const env = { ...sandbox.env, CLAUDE_CODE_SESSION_ID: "11111111-2222-4333-8444-555555555555" }
  assert.match((await run(env, root, "link")).stdout, /^http:\/\/localhost:\d+\/picks/)
  assert.deepEqual(await lines(), [`${await fs.realpath(root)}|`], "it runs in the project, and belongs to no conversation")
  assert.match((await run(env, root, "start")).stdout, /^Already running/)
  assert.equal((await lines()).length, 1)
  assert.match((await run(env, root, "stop")).stdout, /^Stopped/)
  // The simplest script leaves its server in the background, still holding the script's output.
  await script(`"${process.execPath}" "${CLI}" serve &`)
  const began = Date.now()
  assert.match((await run(env, root, "start")).stdout, /^Started/)
  assert.ok(Date.now() - began < 20000, "it doesn't wait for the server to end")
  assert.match((await run(env, root, "stop")).stdout, /^Stopped/)
  // One that fails says why, and no plain page opens in its place.
  await script('echo "The other page has its port"; exit 3')
  const failed = await run(env, root, "start")
  assert.notEqual(failed.code, 0); assert.match(failed.stderr, /tools\/open picks\.sh.*The other page has its port/s)
  assert.match((await run(env, root, "status")).stdout, /Server: {2}stopped/)
  // One that never ends, and won't be told to, is ended. However much it said, only its last line matters.
  await script(`trap "" TERM; head -c 3000000 /dev/zero | tr "\\0" x; while :; do sleep 0.2; done`)
  const stuck = await run({ ...env, PICKS_START_LIMIT: "1500" }, root, "start")
  assert.match(stuck.stderr, /took too long/); assert.ok(stuck.stderr.length < 2000)
  await script("exit 0")
  assert.match((await run({ ...env, PICKS_START_WAIT: "600" }, root, "start")).stderr, /ended, and the page isn't up/)
  assert.match((await run(env, root, "status")).stdout, /Server: {2}stopped/)
  await set({ start: "../elsewhere.sh" })
  assert.match((await run(env, root, "start")).stderr, /start must be a path inside the project/)
  await set({ start: "tools/none.sh" })
  assert.match((await run(env, root, "start")).stderr, /tools\/none\.sh isn't there/)
})

test("PS-17 links open the app the person answers in, and say why when they open the Picks page", async () => {
  let status = 200
  const asked = [], there = http.createServer((req, res) => { asked.push(req.url); res.writeHead(status).end("page") })
  await new Promise(done => there.listen(0, "127.0.0.1", done))
  const mine = { ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }, at = `http://localhost:${there.address().port}/shop`, lines = async (...args) => { const { stdout, stderr } = await run(mine, root, ...args); assert.equal(stderr, ""); return stdout.trim().split("\n") }
  const file = path.join(topic, "questions.json"), was = await fs.readFile(file, "utf8"), edit = more => fs.writeFile(file, JSON.stringify({ ...JSON.parse(was), ...more }))
  const picks = /^http:\/\/localhost:\d+\/picks\/homepage-hero$/
  try {
    assert.match((await lines("link", "homepage-hero")).join("\n"), picks, "as before without an app")
    assert.match((await run(mine, root, "app", "--name", "Counter", "--at=http://shop.example/x")).stderr, /Give both/, "only https, or this computer")
    assert.match((await run(mine, root, "app", "--name", "Counter")).stderr, /Give both/)
    assert.deepEqual(await lines("app", "--name", "Counter", "--at=" + at + "/?"), ["Links open Counter: " + at])
    const kept = path.join(loadProject(root).state, "app.json")
    assert.equal((await fs.stat(kept)).mode & 0o777, 0o600)
    assert.deepEqual((await fs.readFile(path.join(root, "picks.config.json"), "utf8")).includes("Counter"), false, "nothing goes into the project")
    assert.deepEqual(await lines("link"), [at + "/waiting"])
    const alone = await lines("link", "homepage-hero")
    assert.match(alone[0], picks); assert.match(alone[1], /No conversation is connected/)
    assert.equal((await lines("connect", "homepage-hero", "Shop homepage"))[1], at + "/homepage-hero")
    assert.deepEqual(await lines("link", "homepage-hero"), [at + "/homepage-hero"])
    assert.deepEqual((await get("/picks/homepage-hero/app")).data, { name: "Counter", link: at + "/homepage-hero" })
    const who = { host: "mac.tail1.ts.net", "tailscale-user-login": "sam@example.com" }, phone = http.createServer(phonePage({ host: who.host, login: who["tailscale-user-login"], https: 443 }, server.pages)); await new Promise(done => phone.listen(0, "127.0.0.1", done))
    const onPhone = await request(phone.address().port, "/picks/homepage-hero/app", { headers: who }); phone.close(); phone.closeAllConnections()
    assert.deepEqual([onPhone.status, onPhone.data], [200, {}], "an address of this computer is no use on a phone")
    assert.match((await lines("start")).join("\n"), /localhost:\d+\/picks\n.*picks\.mjs link/)

    // Put off for now, it isn't on the app's list.
    await post(port, "/picks/_later", { id: "homepage-hero", until: "tomorrow" })
    const off = await lines("link", "homepage-hero")
    assert.match(off[0], picks); assert.match(off[1], /Sam put this topic off/)
    await fs.rm(path.join(loadProject(root).state, "later.json"))
    assert.deepEqual(await lines("link", "homepage-hero"), [at + "/homepage-hero"])

    // One the app leaves out is named privately, and the line doesn't name the app.
    assert.deepEqual(await lines("app", "--name", "Counter", "--at=" + at, "--without=homepage-hero"), ["Links open Counter: " + at, "1 topic keeps its Picks link."])
    await lines("app", "--name", "Counter", "--at=" + at)
    assert.deepEqual((await get("/picks/homepage-hero/app")).data, { why: "This topic is only on the Picks page." })
    assert.match((await run(mine, root, "app", "--name", "Counter", "--at=" + at, "--without=no-such")).stderr, /No topic named no-such/)
    await lines("app", "--name", "Counter", "--at=" + at, "--without=")

    status = 502
    const down = await lines("link", "homepage-hero")
    assert.match(down[0], picks); assert.match(down[1], /^Counter doesn’t answer right now/)
    assert.match((await lines("link"))[1], /^Counter doesn’t answer/)
    status = 200
    await edit({ parked: "December 1, 2026" })
    assert.match((await lines("link", "homepage-hero"))[1], /parked/)
    await edit({ done: true })
    assert.match((await lines("link", "homepage-hero"))[1], /Nothing here waits for Sam/)
    await fs.writeFile(file, was)
    await post(port, "/picks/homepage-hero/answers", { round: 1, expectedSeq: 0, seq: 5, picks: { opening: "a" } })
    assert.match((await lines("link", "homepage-hero"))[1], /Sam has answers on the Picks page that aren’t sent/)

    // A topic that really lies outside the project is never in the app, and the app isn't named.
    const away = path.join(sandbox.home, "away"), asks = asked.length
    await fs.cp(topic, away, { recursive: true }); await fs.mkdir(path.join(root, "picks/elsewhere")); await fs.symlink(away, path.join(root, "picks/elsewhere/picks"))
    await lines("connect", "elsewhere", "Away")
    const outside = await lines("link", "elsewhere")
    assert.match(outside[0], /localhost:\d+\/picks\/elsewhere$/); assert.equal(outside[1], "This topic is only on the Picks page.")
    assert.deepEqual((await get("/picks/elsewhere/app")).data, { why: outside[1] })
    assert.equal(asked.length, asks, "and the app never hears of it")

    // A topic named like one of the app's lists has an address of its own.
    await fs.cp(path.join(root, "picks/launch-plan"), path.join(root, "picks/waiting"), { recursive: true })
    assert.equal((await lines("connect", "waiting", "Lists"))[1], at + "/decision/waiting")
    await fs.writeFile(kept, "{ half")
    assert.match((await lines("link", "homepage-hero")).join("\n"), picks, "settings nobody can read never stop a link")
    assert.deepEqual(await lines("app", "--off"), ["Links open the Picks page."])
  } finally { await run(mine, root, "stop"); there.close(); there.closeAllConnections() }
})

test("PS-18 connecting and printing a link leave a page on another version as it is, and start moves it", async () => {
  const before = path.join(sandbox.home, "skill-before"), now = (await fs.readFile(path.join(SKILL, "PACKAGE_VERSION"), "utf8")).trim()
  await fs.cp(SKILL, before, { recursive: true, filter: f => !/node_modules/.test(f) }); await fs.writeFile(path.join(before, "PACKAGE_VERSION"), "metamodern-run-picks@0.0.1\n")
  await promisify(execFile)(process.execPath, [path.join(before, "scripts/picks.mjs"), "start"], { cwd: root, env: sandbox.env })
  const file = path.join(loadProject(root).state, "server.json"), read = async () => JSON.parse(await fs.readFile(file, "utf8")), old = await read()
  assert.equal(old.version, "metamodern-run-picks@0.0.1")
  const topic = "homepage-hero", linked = await run(sandbox.env, root, "link", topic), joined = await run({ ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }, root, "connect", topic, "Someone")
  for (const { stdout, stderr } of [linked, joined]) { assert.match(stdout, new RegExp(`http://localhost:${old.port}/picks/${topic}`)); assert.equal(stderr, "", "nobody is asked to do anything") }
  assert.match((await run(sandbox.env, root, "status")).stdout, /0\.0\.1, and picks\.mjs start moves it/)
  // With a keeper the others hear whose it is, and start leaves the page to that one.
  const settings = path.join(root, "picks.config.json"), plain = await fs.readFile(settings, "utf8"); await fs.writeFile(settings, JSON.stringify({ ...JSON.parse(plain), keeper: "Shop Manager" }))
  const named = await run(sandbox.env, root, "link", topic); assert.match(named.stderr, /Nothing to do: Shop Manager moves the page/); assert.equal(named.stdout.trim().split("\n").length, 1)
  const left = await run(sandbox.env, root, "start"); assert.match(left.stdout, /left as it is\. Shop Manager moves it, with picks\.mjs start --move/); assert.equal((await read()).pid, old.pid)
  assert.match((await run(sandbox.env, root, "status")).stdout, /Shop Manager moves it to/)
  assert.equal(linked.stdout.trim().split("\n").length, 1, "only the link goes where a script reads it")
  assert.equal((await read()).pid, old.pid)
  assert.match((await run(sandbox.env, root, "start", "--move")).stdout, /^Started/); const next = await read()
  assert.deepEqual([next.version, next.pid === old.pid], [now, false])
  assert.equal((await run(sandbox.env, root, "link", topic)).stderr.includes("still runs"), false)
  await run(sandbox.env, root, "stop")
})

test("PS-19 everything goes out with its length, so one that is cut off can be told", async () => {
  for (const route of ["/picks/homepage-hero/data", "/picks", "/picks/_home"]) { const r = await fetch(`http://localhost:${port}${route}`, { headers: { "accept-encoding": "identity" } }); assert.equal(Number(r.headers.get("content-length")), (await r.arrayBuffer()).byteLength, route) }
  const [img] = Object.keys((await get("/picks/homepage-hero/data")).data.pictures), r = await fetch(`http://localhost:${port}/picks/homepage-hero/files/${img}`), body = await r.arrayBuffer()
  assert.deepEqual([Number(r.headers.get("content-length")), r.headers.get("transfer-encoding")], [body.byteLength, null])
})
