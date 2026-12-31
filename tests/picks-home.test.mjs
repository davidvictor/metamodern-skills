import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import plain from "node:fs"
import fs from "node:fs/promises"
import { syncBuiltinESMExports } from "node:module"
import path from "node:path"
import test, { afterEach, beforeEach } from "node:test"
import { boardFor } from "../metamodern-run-picks/scripts/lib/board.mjs"
import { decisionsIn, offers, putOff } from "../metamodern-run-picks/scripts/lib/home.mjs"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { oneAtATime } from "../metamodern-run-picks/scripts/lib/routes.mjs"
import { phonePage, startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { ME, makeHome, post, request, run } from "./picks-fixture.mjs"

let sandbox, root, server, port, mine, saved
const git = (...args) => execFileSync("git", ["-C", root, "-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" })
const config = async more => { const file = path.join(root, "picks.config.json"); await fs.writeFile(file, JSON.stringify({ ...JSON.parse(await fs.readFile(file, "utf8")), ...more })) }
const open = async () => { server?.close(); server = await startServer(loadProject(root), { quiet: true, port: 0 }); port = server.port }
beforeEach(async () => {
  sandbox = await makeHome(); saved = { ...process.env }
  root = path.join(sandbox.home, "shop"); mine = { ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }
  await fs.mkdir(root)
  await run(sandbox.env, root, "init", "--person", "Sam", "--name", "Shop")
  Object.assign(process.env, sandbox.env)
  await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "busy", pid: 1 }] })
  await open()
})
afterEach(async () => {
  server.close(); server = null
  await run(sandbox.env, root, "stop")
  for (const key of Object.keys(sandbox.env)) if (saved[key] === undefined) delete process.env[key]
  Object.assign(process.env, saved)
  await fs.rm(sandbox.home, { recursive: true, force: true })
})
const get = async route => (await request(port, route, { headers: { host: `localhost:${port}` } }))
const row = async id => (await get("/picks/_home")).data.rows.find(r => r.id === id)
const read = async id => JSON.parse(await fs.readFile(path.join(root, "picks", id, "questions.json"), "utf8"))
const edit = async (id, change) => fs.writeFile(path.join(root, "picks", id, "questions.json"), JSON.stringify({ ...await read(id), ...change }))
const ask = async (id, kind, change = {}) => {
  assert.equal((await run(mine, root, "new", id, "--ask", kind, "--area", "Checkout", "--title", "The cart opens in a sheet")).code, 0)
  if (kind === "finished") { await fs.writeFile(path.join(root, "picks", id, "img/cart.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'); const set = await read(id); set.questions[0].pictures = [{ img: "img/cart.svg" }]; await edit(id, { questions: set.questions }) }
  if (kind === "told") { const set = await read(id); set.questions[0].items = ["The bar no longer flashes"]; await edit(id, { questions: set.questions }) }
  await edit(id, change)
}
const connect = id => run(mine, root, "connect", id, "Checkout")
const answer = async (id, picks, seq = 10) => { await post(port, `/picks/${id}/answers`, { round: 1, expectedSeq: 0, seq, picks }); return (await post(port, `/picks/${id}/send`, { round: 1, seq, mode: "steer", stamp: (await get(`/picks/${id}/stamp`)).data.stamp })).data }

test("PH-01 an ask is checked, needs the person, and leaves when it is answered", async () => {
  await ask("cart", "finished")
  assert.match((await run(mine, root, "check", "cart", "--file")).stdout, /The file is fine/)
  await connect("cart")
  assert.deepEqual((({ ask, area, needs, picture, yes }) => ({ ask, area, needs, picture, yes }))(await row("cart")), { ask: "finished", area: "Checkout", needs: 1, picture: "img/cart.svg", yes: null })
  assert.deepEqual(await answer("cart", { ask: "go" }), { delivery: "waiting" })
  const after = await row("cart")
  assert.deepEqual([after.needs, after.yes, after.delivery], [0, "go", "waiting"])
})

test("PH-02 the check names what an ask is missing", async () => {
  await ask("note", "words")
  const words = await run(mine, root, "check", "note", "--file")
  assert.match(words.stdout, /exact words that will go out/)
  await run(mine, root, "new", "bare", "--ask", "finished", "--area", "Checkout")
  assert.match((await run(mine, root, "check", "bare", "--file")).stdout, /shows its pictures/)
  assert.match((await run(mine, root, "new", "odd", "--ask", "maybe", "--area", "Checkout")).stderr, /--ask is one of/)
})

test("PH-03 only what holds up work needs the person, and the rest is for when there is time", async () => {
  await run(sandbox.env, root, "example")
  const before = await row("homepage-hero")
  assert.ok(before.open > 0)
  const set = await read("homepage-hero")
  await edit("homepage-hero", { waiting: [] })
  assert.equal((await row("homepage-hero")).needs, 0)
  await edit("homepage-hero", { waiting: [set.questions[0].id] })
  assert.equal((await row("homepage-hero")).needs, 1)
})

test("PH-04 what happened since is listed, and putting it back asks the conversation that did it", async () => {
  await ask("cart", "finished"); await connect("cart")
  await answer("cart", { ask: "go" })
  assert.equal((await run(mine, root, "progress", "cart", "On main", "--done")).code, 0)
  assert.deepEqual([(await row("cart")).progress.text, (await row("cart")).done], ["On main", true])
  const back = await post(port, "/picks/cart/change", { to: "back" })
  assert.deepEqual(back.data, { delivery: "waiting", name: "Checkout" })
  const set = await read("cart")
  assert.deepEqual([set.round, set.done, set.questions.at(-1).kind, set.progress.at(-1).text], [2, undefined, "go", "Being put back"])
  const recorded = await run(mine, root, "record", "cart", "--seq=" + JSON.parse(await fs.readFile(path.join(root, "picks/cart/answers.json"), "utf8")).rounds[2].seq)
  assert.match(recorded.stdout, /Put it back: Go: put this back the way it was/, recorded.stderr)
  assert.equal((await post(port, "/picks/cart/change", { to: "publish" })).status, 409, "nothing but hold, on and back")
})

test("PH-05 a hold stops the next step until the person lets it go on", async () => {
  await ask("cart", "finished"); await connect("cart")
  await answer("cart", { ask: "go" })
  await post(port, "/picks/cart/change", { to: "hold" })
  assert.match((await run(mine, root, "progress", "cart", "On main", "--done")).stderr, /Sam put this on hold/)
  await post(port, "/picks/cart/change", { to: "on" })
  assert.equal((await run(mine, root, "progress", "cart", "On main", "--done")).code, 0)
})

test("PH-06 something nobody is linked to, or an ordinary round, cannot be held or put back", async () => {
  await ask("bar", "told", { progress: [{ at: new Date().toISOString(), text: "On main", state: "done" }], done: true })
  assert.equal((await post(port, "/picks/bar/change", { to: "back" })).status, 409)
  assert.equal((await read("bar")).round, 1, "and nothing changed")
  await run(sandbox.env, root, "example")
  assert.equal((await post(port, "/picks/homepage-hero/change", { to: "back" })).status, 409)
})

test("PH-07 later puts something off without answering it, and a new round brings it back", async () => {
  await ask("cart", "finished"); await connect("cart")
  assert.equal((await post(port, "/picks/_later", { id: "cart", until: "tomorrow" })).status, 200)
  assert.ok((await row("cart")).later)
  assert.equal((await row("cart")).needs, 1, "it still has no answer")
  await edit("cart", { round: 2 })
  assert.equal((await row("cart")).later, null)
  assert.equal((await post(port, "/picks/_later", { id: "../x", until: "tomorrow" })).status, 400)
  assert.equal((await post(port, "/picks/_later", { id: "cart", until: "never" })).status, 400)
  // Until something needs it, only makes sense for a branch that nothing waits for now. Anything else would hide it for good.
  assert.equal((await post(port, "/picks/_later", { id: "cart", until: "needed" })).status, 400)
  assert.equal((await row("cart")).later, null)
  const now = Date.now(), soon = { round: 1, until: new Date(now + 1000).toISOString() }
  assert.deepEqual([putOff(soon, { round: 1 }, now), putOff(soon, { round: 1 }, now + 2000)], [true, false])
  assert.deepEqual([putOff({ round: 1, until: "needed" }, { round: 1 }), putOff({ round: 1, until: "needed" }, { round: 1, blocking: true })], [true, false])
})

test("PH-08 decisions are the person's own words, and an unsent draft is not one", async () => {
  await ask("cart", "finished"); await connect("cart")
  await post(port, "/picks/cart/answers", { round: 1, expectedSeq: 0, seq: 10, picks: { ask: "notyet" }, notes: { ask: "The total is too far from the button" } })
  assert.equal((await get("/picks/_decisions")).data.decisions.length, 0)
  await post(port, "/picks/cart/send", { round: 1, seq: 10, mode: "steer", stamp: (await get("/picks/cart/stamp")).data.stamp })
  const [decision] = (await get("/picks/_decisions")).data.decisions
  assert.deepEqual([decision.yes, decision.lines[0].words, decision.area], [false, ["The total is too far from the button"], "Checkout"])
  // A long topic moves its settled rounds out. They stay decided.
  const answers = JSON.parse(await fs.readFile(path.join(root, "picks/cart/answers.json"), "utf8")), set = JSON.parse(await fs.readFile(path.join(root, "picks/cart/questions.json"), "utf8"))
  const long = "A long account. ".repeat(9000)
  await edit("cart", { round: 2, questions: [...set.questions.map(q => ({ ...q, why: long })), { id: "again", round: 2, kind: "go", for: "join this to main", title: "The cart, closer" }], waiting: ["again"] })
  await fs.writeFile(path.join(root, "picks/cart/answers.json"), JSON.stringify({ ...answers, rounds: { 1: { ...answers.rounds[1], notes: { ...answers.rounds[1].notes, else: long } }, 2: { seq: 20, savedAt: new Date().toISOString(), picks: { again: "go" } } } }))
  assert.equal((await run(mine, root, "rotate", "cart", "--write")).code, 0)
  assert.equal(JSON.parse(await fs.readFile(path.join(root, "picks/cart/answers.json"), "utf8")).rounds[1], undefined, "round 1 has moved out")
  assert.deepEqual((await get("/picks/_decisions")).data.decisions.map(d => [d.round, d.yes]), [[2, true], [1, false]])
  await fs.rm(path.join(root, "picks/cart/history"), { recursive: true }); await edit("cart", { title: "The cart" })
  assert.deepEqual([(await get("/picks/_home")).status, (await get("/picks/_decisions")).data.decisions.map(d => d.round)], [200, [2]], "a damaged history costs only its own rounds")
})

test("PH-09 a rule is offered only after five yeses in a row, once, and the person turns it on and off", async () => {
  const habit = { id: "short-notes", rule: "Short notes go out without asking" }, yes = n => Array.from({ length: n }, (_, i) => ({ habit, yes: "go", at: new Date(i * 1000).toISOString() }))
  assert.equal(offers(yes(4), []).length, 0)
  assert.deepEqual(offers(yes(5), []), [{ id: "short-notes", text: habit.rule, count: 5 }])
  assert.equal(offers([...yes(6), { habit, yes: "notyet", at: new Date(9e6).toISOString() }], []).length, 0, "a recent no starts it over")
  assert.equal(offers(yes(9), [{ id: "short-notes", on: false }]).length, 0, "nor again after a no")
  assert.equal((await post(port, "/picks/_rules", { id: "short-notes", text: habit.rule, on: true })).status, 200)
  assert.match((await run(mine, root, "rules")).stdout, /On {3}Short notes/)
  await post(port, "/picks/_rules", { id: "short-notes", on: false })
  assert.match((await run(mine, root, "rules")).stdout, /Off {2}Short notes/)
  assert.equal((await post(port, "/picks/_rules", { id: "new-one", on: true })).status, 400, "a rule needs its words")
  // Each round counts for what it said. A topic that ends in a yes doesn't turn its earlier noes into yeses.
  const go = round => ({ id: "q" + round, round, kind: "go", for: "post this note", title: "Post it?" }), at = n => new Date(Date.now() - (9 - n) * 1000).toISOString()
  const set = said => ({ title: "Note", questions: said.map((_, i) => go(i + 1)) }), saved = said => ({ rounds: Object.fromEntries(said.map((v, i) => [i + 1, { savedAt: at(i), picks: { ["q" + (i + 1)]: v } }])) })
  const count = said => offers(decisionsIn("note", set(said), saved(said)).map(d => ({ habit, at: d.at, yes: d.went })), [])[0]?.count ?? 0
  assert.deepEqual([count(["notyet", "notyet", "notyet", "notyet", "go"]), count(["go", "go", "go", "go", "go"])], [0, 5])
  const back = { ...set(["go", "go", "go", "go", "go"]), questions: [1, 2, 3, 4, 5].map(go).concat({ id: "back-r6", round: 6, kind: "go", for: "put this back", title: "Put it back" }) }, rounds = saved(["go", "go", "go", "go", "go"]).rounds
  assert.equal(offers(decisionsIn("note", back, { rounds: { ...rounds, 6: { savedAt: at(6), picks: { "back-r6": "go" } } } }).map(d => ({ habit, at: d.at, yes: d.went })), []).length, 0, "putting it back is not a yes")
  // Changing an earlier yes in a later round ends the streak too.
  assert.equal(offers(decisionsIn("note", { ...set(["go", "go", "go", "go", "go"]), round: 6 }, { rounds: { ...rounds, 6: { savedAt: at(6), picks: { q5: "notyet" } } } }).map(d => ({ habit, at: d.at, yes: d.went })), []).length, 0, "nor is a changed mind")
})

test("PH-10 the board reads stages, sizes and waits from Git, and never writes to a branch", async () => {
  const commit = async (file, message) => { await fs.writeFile(path.join(root, file), message); git("add", file); git("commit", "-qm", message) }
  git("init", "-q", "-b", "main"); await commit("a.txt", "start")
  git("checkout", "-qb", "bar"); await commit("bar.txt", "bar one")
  git("checkout", "-qb", "skies"); await commit("sky.txt", "skies")
  git("checkout", "-q", "bar"); await commit("bar2.txt", "bar two")
  git("checkout", "-q", "main"); git("branch", "flash"); git("checkout", "-qb", "store"); await commit("s.txt", "store"); git("merge", "-q", "--no-edit", "bar")
  git("checkout", "-q", "main"); await commit("b.txt", "more")
  await config({ board: { small: 1 } })
  const it = boardFor(loadProject(root)), heads = () => git("for-each-ref", "refs/heads"), was = heads()
  const card = async name => (await it.board()).cards.find(c => c.branch === name)
  assert.deepEqual([(await card("flash")).joined, (await card("bar")).joined, (await card("bar")).small], [true, false, false])
  assert.deepEqual([(await card("store")).waits, (await card("bar")).inside], [[], "store"], "what a branch already holds is part of it, not something it waits for")
  assert.deepEqual((await card("skies")).waits, [], "they share one commit, and Git cannot say which comes first")
  await run(mine, root, "branch", "skies", "--title", "Painted skies", "--area", "Navigation", "--waits", "bar")
  await it.board(); await it.settled()
  assert.deepEqual((({ title, area, waits }) => [title, area, waits])(await card("skies")), ["Painted skies", "Navigation", ["bar"]])
  git("merge", "-q", "--no-edit", "bar"); await it.board(); await it.settled()
  assert.deepEqual([(await card("skies")).waits, (await card("store")).waits], [[], []], "the wait ends by itself")
  assert.equal(was.split("\n").filter(l => !heads().includes(l)).length, 1, "only the merge made here moved a branch")
  await open()
  assert.equal((await get("/picks/_board")).data.stale, false)
  await fs.rename(path.join(root, ".git"), path.join(root, "gone"))
  const broken = (await get("/picks/_board")).data
  assert.deepEqual([broken.stale, broken.cards.length], [true, 4], "the last good reading stays, and says so")
  assert.equal((await get("/picks/_home")).status, 200, "and the inbox still works")
})

test("PH-17 a group is one branch with its parts, and on hold and finished last until the branch moves", async () => {
  const commit = async (file, message) => { await fs.writeFile(path.join(root, file), message); git("add", file); git("commit", "-qm", message) }
  git("init", "-q", "-b", "main"); await commit("a.txt", "start")
  for (const name of ["bar", "sky", "idea"]) { git("checkout", "-qb", name, "main"); await commit(name + ".txt", name) }
  git("checkout", "-qb", "together", "main"); git("merge", "-q", "--no-edit", "--no-ff", "bar"); git("merge", "-q", "--no-edit", "--no-ff", "sky"); git("branch", "same-place")
  await config({ board: true })
  const it = boardFor(loadProject(root)), look = async () => { await it.board(); await it.settled(); return Object.fromEntries((await it.board()).cards.map(c => [c.branch, c])) }
  const group = cards => ["bar", "sky", "same-place", "together", "idea"].map(n => cards[n].inside)
  assert.deepEqual(group(await look()), ["same-place", "same-place", null, "same-place", null], "every part is under one branch, also with two at the same commit")
  await run(mine, root, "branch", "together", "--title", "Tonight's group")
  assert.deepEqual(group(await look()), ["together", "together", "together", null, null], "the one with a title keeps the other")
  await run(mine, root, "branch", "idea", "--state", "hold"); await run(mine, root, "branch", "bar", "--state", "finished")
  let cards = await look()
  assert.deepEqual([cards.idea.state, cards.bar.state, cards.bar.inside, cards.sky.state], ["hold", "finished", null, null])
  assert.match((await run(mine, root, "board")).stdout, /idea · .*on hold/)
  assert.notEqual((await run(mine, root, "branch", "idea", "--state", "later")).code, 0)
  git("checkout", "-q", "idea"); await commit("idea2.txt", "again"); assert.equal((await look()).idea.state, null, "a new commit means it is moving again")
  await run(mine, root, "branch", "bar", "--state", "moving"); assert.equal((await look()).bar.state, null)
  git("checkout", "-qb", "small", "main"); await commit("small.txt", "small"); git("checkout", "-qb", "copied", "small"); await commit("copied.txt", "copied"); git("checkout", "-q", "together"); git("cherry-pick", "small", "copied"); await commit("copied.txt", "and changed later")
  const objects = git("count-objects"); cards = await look()
  assert.deepEqual([cards.copied.inside, cards.small.inside, git("count-objects")], ["together", "together", objects], "a copy counts too, and looking leaves nothing in the repository")
  // Main moves on, a part takes main in with a merge of its own, and then the group joins.
  git("checkout", "-q", "main"); await commit("b.txt", "more"); git("checkout", "-q", "sky"); git("merge", "-q", "--no-edit", "main")
  git("checkout", "-q", "main"); git("merge", "-q", "--no-edit", "--no-ff", "together"); cards = await look()
  assert.deepEqual(["together", "bar", "sky", "same-place", "copied", "idea"].map(n => cards[n].joined), [true, true, true, true, true, false], "a last commit that is only a merge does not keep a part on the board")
})

test("PH-18 finished is what main has, with its title, after the branch is gone, and only once it is pushed", async () => {
  const commit = async (file, message) => { await fs.writeFile(path.join(root, file), message); git("add", file); git("commit", "-qm", message) }
  git("init", "-q", "-b", "main"); await commit("a.txt", "start")
  git("checkout", "-qb", "cart"); await commit("cart.txt", "cart"); git("checkout", "-q", "main"); git("branch", "brand-new")
  await config({ board: { tools: ["Tools"], joins: "Joining" } })
  const it = boardFor(loadProject(root)), look = async () => { await it.board(); await it.settled(); return it.board() }, titles = b => b.finished.map(f => f.title)
  await run(mine, root, "branch", "cart", "--title", "The cart in a sheet", "--area", "Checkout"); await run(mine, root, "branch", "brand-new", "--title", "Not begun", "--area", "Checkout")
  assert.deepEqual(titles(await look()), [], "a new branch with nothing in it is not finished")
  const remote = path.join(root, "..", path.basename(root) + "-remote.git"); git("init", "-q", "--bare", remote); git("remote", "add", "origin", remote); git("push", "-q", "-u", "origin", "main")
  git("merge", "-q", "--ff-only", "cart"); let b = await look()
  assert.deepEqual([titles(b), b.cards.find(c => c.branch === "cart").landed], [[], true], "on main here, and not pushed yet")
  git("push", "-q"); assert.deepEqual(titles(await look()), ["The cart in a sheet"], "a branch that was seen open counts, also when main just moved up to it")
  git("branch", "-D", "cart"); assert.deepEqual(titles(await look()), ["The cart in a sheet"], "its line stays")
  await commit("t.txt", "faster tests"); const hash = git("rev-parse", "HEAD").trim()
  assert.notEqual((await run(mine, root, "finished", "tests", "--title", "Faster tests", "--area", "Tools", "--commit", hash)).code, 0, "not before it is pushed")
  git("push", "-q"); assert.equal((await run(mine, root, "finished", "tests", "--title", "Faster tests", "--area", "Tools", "--commit", hash, "--picture", "shot.png")).code, 0)
  b = await look(); assert.deepEqual([b.finished.find(f => f.id === "tests").tools, b.finished.length], [true, 2])
  assert.notEqual((await run(mine, root, "finished", "x", "--title", "X", "--area", "Y", "--at", "2026-01-31", "--picture", "../secret.png")).code, 0, "a picture stays inside the project")
  await fs.writeFile(path.join(root, "shot.png"), "png"); await open()
  assert.equal((await get("/picks/_finished/tests")).status, 200); assert.equal((await get("/picks/_finished/cart")).status, 404); assert.notEqual((await get("/picks/_finished/..%2Fpicks.config.json")).status, 200)
  const away = await fs.mkdtemp(path.join(root, "..", "away-")); await fs.writeFile(path.join(away, "shot.png"), "png")
  await fs.rm(path.join(root, "shot.png")); await fs.symlink(path.join(away, "shot.png"), path.join(root, "shot.png"))
  assert.equal((await get("/picks/_finished/tests")).status, 404, "a link never leads out of the project")
  const { state } = loadProject(root), phone = path.join(state, "phone.json"); await fs.mkdir(state, { recursive: true }); await fs.writeFile(phone, JSON.stringify({ pictures: away }))
  assert.equal((await get("/picks/_finished/tests")).status, 200, "except into the folder the person moved pictures to")
  await fs.rm(phone); await fs.rm(away, { recursive: true }); assert.equal((await get("/picks/_finished/tests")).status, 404)
  assert.equal((await run(mine, root, "finished", "tests", "--off")).code, 0); assert.deepEqual(titles(await look()), ["The cart in a sheet"])
  // Something can go into main and be taken out again. Its commits stay, so only a person can say so.
  git("checkout", "-qb", "banner"); await commit("banner.txt", "banner"); await run(mine, root, "branch", "banner", "--title", "A banner", "--area", "Homepage", "--state", "out")
  git("checkout", "-q", "main"); git("merge", "-q", "--ff-only", "banner"); git("revert", "--no-edit", "HEAD"); git("push", "-q")
  b = await look(); assert.deepEqual([titles(b).includes("A banner"), b.cards.find(c => c.branch === "banner").joined], [false, false])
  // Also when the board had already listed it. Once it goes in again, it is finished again.
  git("checkout", "-qb", "footer"); await commit("footer.txt", "footer"); await run(mine, root, "branch", "footer", "--title", "A footer", "--area", "Homepage"); await look()
  git("checkout", "-q", "main"); git("merge", "-q", "--ff-only", "footer"); git("push", "-q"); assert.ok(titles(await look()).includes("A footer"))
  git("revert", "--no-edit", "HEAD"); git("push", "-q"); await run(mine, root, "branch", "footer", "--state", "out")
  b = await look(); assert.deepEqual([titles(b).includes("A footer"), b.cards.find(c => c.branch === "footer").joined], [false, false], "taken out again is not finished")
  git("checkout", "-q", "footer"); git("merge", "-q", "main"); git("revert", "--no-edit", "HEAD"); git("checkout", "-q", "main"); git("merge", "-q", "--ff-only", "footer"); git("push", "-q")
  assert.ok(titles(await look()).includes("A footer"), "in again is finished again")
  await fs.rm(remote, { recursive: true, force: true })
})

test("PH-19 finished lines keep their day, their name and each other", async () => {
  const commit = async (file, message) => { await fs.writeFile(path.join(root, file), message); git("add", file); git("commit", "-qm", message) }
  const named = (branch, title) => run(mine, root, "branch", branch, "--title", title, "--area", "Shop")
  git("init", "-q", "-b", "main"); await commit("a.txt", "start"); await config({ board: true })
  const it = boardFor(loadProject(root)), look = async () => { await it.board(); await it.settled(); return it.board() }, titles = b => b.finished.map(f => f.title).sort()
  const land = async (branch, title, file) => { git("checkout", "-qb", branch); await commit(file, title); await named(branch, title); await look(); git("checkout", "-q", "main"); git("merge", "-q", "--ff-only", branch); await look() }
  await land("feature/cart", "The cart", "cart.png"); await run(mine, root, "finished", "feature/cart", "--picture", "cart.png"); await open()
  assert.equal((await get("/picks/_finished/feature%252Fcart")).status, 200, "a branch's name can have a slash"); assert.notEqual((await get("/picks/_finished/..%252Fcart.png")).status, 200)
  await land("fix", "First fix", "one.txt"); git("branch", "-D", "fix"); await land("fix", "Second fix", "two.txt")
  assert.deepEqual(titles(await look()), ["First fix", "Second fix", "The cart"], "a name used again is other work")
  git("checkout", "-qb", "later"); await commit("later.txt", "later"); const hash = git("rev-parse", "HEAD").trim(); git("checkout", "-q", "main")
  assert.notEqual((await run(mine, root, "finished", "later", "--title", "Later", "--area", "Shop", "--commit", hash, "--at", "2026-01-31")).code, 0, "a day doesn't put a commit on main")
  await Promise.all([1, 2, 3, 4, 5, 6].map(n => it.done("job-" + n, { title: "Job " + n, area: "Shop", at: "2026-01-31" })))
  assert.equal(titles(await look()).filter(t => t.startsWith("Job")).length, 6, "lines written at the same moment all stay")
  // A merge can bring something of its own, and that is not on main.
  git("checkout", "-q", "-b", "side", "main"); await commit("side.txt", "side"); git("checkout", "-q", "main"); git("merge", "-q", "--no-ff", "--no-edit", "side"); await commit("b.txt", "more")
  git("checkout", "-q", "-b", "own", "side"); git("merge", "-q", "--no-commit", "--no-ff", "main"); await fs.writeFile(path.join(root, "own.txt"), "own"); git("add", "own.txt"); git("commit", "-qm", "merge with something new"); git("checkout", "-q", "main")
  assert.equal((await look()).cards.find(c => c.branch === "own").joined, false, "a merge that adds a file is not on main")
  // Settling a conflict in that merge is not new work.
  await commit("same.txt", "start"); for (const name of ["one", "two"]) { git("checkout", "-q", "-b", name, "main"); await commit("same.txt", name) }
  git("checkout", "-q", "-b", "both", "one"); assert.throws(() => git("merge", "-q", "two")); await commit("same.txt", "one, then two")
  git("checkout", "-q", "main"); git("merge", "-q", "--ff-only", "one"); assert.throws(() => git("merge", "-q", "two")); await commit("same.txt", "two, then one")
  assert.equal((await look()).cards.find(c => c.branch === "both").joined, true, "main has both, and only settled them another way")
  // One branch can hold another as a copy, with no branch of its own inside it.
  git("checkout", "-qb", "part"); await commit("part.txt", "part"); git("checkout", "-q", "-b", "whole", "main"); await commit("whole.txt", "whole"); git("cherry-pick", "part"); git("checkout", "-q", "main")
  const cards = (await look()).cards; assert.deepEqual([cards.find(c => c.branch === "part").inside, cards.find(c => c.branch === "whole").inside], ["whole", null])
})

test("PH-20 the board keeps its last look when Git fails for a moment", async () => {
  const commit = async (file, message) => { await fs.writeFile(path.join(root, file), message); git("add", file); git("commit", "-qm", message) }
  git("init", "-q", "-b", "main"); await commit("a.txt", "start"); await config({ board: true })
  const project = loadProject(root), it = boardFor(project), bad = []; await it.board(); await it.settled()
  const failed = e => bad.push(e.message); process.on("unhandledRejection", failed)
  await fs.mkdir(project.state, { recursive: true }); await fs.writeFile(path.join(project.state, "finished.json"), "{ not finished"); git("checkout", "-qb", "next"); await commit("n.txt", "next")
  await it.board(); await it.settled(); await new Promise(done => setTimeout(done, 1000)); process.off("unhandledRejection", failed)
  assert.deepEqual(bad, [], "a failed look never stops the server"); assert.equal((await it.board()).stale, true); await it.settled(); await new Promise(done => setTimeout(done, 1000))
})

test("PH-11 the phone page takes the same answers from its one login, and nothing else", async () => {
  await ask("cart", "finished"); await connect("cart")
  const http = await import("node:http"), who = { host: "mac.tail.ts.net", login: "sam@example.com", https: 443 }, phone = http.createServer(phonePage(who, server.pages))
  await new Promise(done => phone.listen(0, "127.0.0.1", done))
  const at = phone.address().port, headers = { host: who.host, "tailscale-user-login": who.login, origin: "https://" + who.host, "content-type": "application/json" }
  const say = (route, data, more = {}) => request(at, route, { method: "POST", headers: { ...headers, ...more }, body: JSON.stringify(data) }).then(r => r.status)
  try {
    for (const route of ["_home", "_decisions"]) assert.equal((await request(at, "/picks/" + route, { headers })).status, 200)
    assert.equal(await say("/picks/_later", { id: "cart", until: "tomorrow" }), 200)
    assert.equal(await say("/picks/cart/cancel", { to: "canceled", round: 1 }), 200)
    assert.equal((await row("cart")).open, 0)
    assert.equal(await say("/picks/cart/change", { to: "hold" }), 200)
    assert.equal(await say("/picks/_rules", { id: "x", text: "x", on: true }, { "tailscale-user-login": "other@example.com" }), 403)
    assert.equal(await say("/picks/_rules", { id: "x", text: "x", on: true }, { origin: "https://elsewhere.example" }), 403)
    assert.equal(await say("/picks/cart/cancel", { to: "canceled", round: 2 }, { origin: "https://elsewhere.example" }), 403)
    assert.equal(await say("/picks/gone/cancel", { to: "canceled", round: 1 }), 403)
    assert.equal(await say("/picks/cart/park", { to: "parked" }), 403)
  } finally { phone.close(); phone.closeAllConnections() }
})

test("PH-12 the words someone approved are kept with their yes, and a later edit can't change them", async () => {
  await ask("post", "words"); await edit("post", { ask: { kind: "words", quote: "The cart opens in a sheet." } }); await connect("post")
  await post(port, "/picks/post/answers", { round: 1, expectedSeq: 0, seq: 10, picks: { ask: "go" } })
  await post(port, "/picks/post/send", { round: 1, seq: 10, mode: "steer", stamp: (await get("/picks/post/stamp")).data.stamp })
  await edit("post", { ask: { kind: "words", quote: "Something else." } })
  const { state } = loadProject(root), sent = JSON.parse(await fs.readFile(path.join(state, "requests/post/1/10.json"), "utf8"))
  assert.deepEqual([sent.ask.quote, sent.answers.picks.ask], ["The cart opens in a sheet.", "go"])
})

test("PH-13 letting go of a question answers nothing, tells nobody, and can be taken back", async () => {
  const id = "cart", saved = async () => JSON.parse(await fs.readFile(path.join(root, "picks/cart/answers.json"), "utf8")), let_go = body => post(port, "/picks/cart/cancel", body)
  await ask(id, "finished"); await connect(id)
  assert.equal((await row(id)).needs, 1)
  assert.deepEqual([(await let_go({ to: "canceled", round: 9 })).status, (await let_go({ to: "maybe", round: 1 })).status, (await let_go({ to: "canceled", round: 1, questions: ["nothing"] })).status], [409, 409, 409], "only what is open in this round")
  const gone = await let_go({ to: "canceled", round: 1 })
  assert.equal(gone.status, 200)
  assert.deepEqual([(await row(id)).needs, (await row(id)).open, (await saved()).rounds], [0, 0, {}])
  assert.equal((await fs.readdir(path.join(sandbox.env.PICKS_HOME, "inbox")).catch(() => [])).length, 0, "nobody was told")
  const listed = (await run(mine, root, "open", id)).stdout
  assert.match(listed, /Nothing is open\.\nCanceled by Sam\. Don't wait for these/)
  const [entry] = (await get("/picks/_decisions")).data.decisions
  assert.deepEqual([entry.canceled, entry.yes, entry.at], [true, false, gone.data.at]); assert.match(entry.lines[0].answer, /^Removed/)
  // The topic stays open to a new question.
  const set = await read(id)
  await edit(id, { round: 2, questions: [...set.questions, { id: "again", round: 2, kind: "go", for: "join this to main", title: "The cart, closer" }], waiting: ["again"] })
  assert.deepEqual([(await row(id)).open, (await row(id)).question, (await connect(id)).code], [1, "The cart, closer", 0])
  assert.equal((await let_go({ to: "back", at: gone.data.at })).status, 200)
  assert.deepEqual([(await row(id)).open, (await saved()).canceled], [2, undefined])
  assert.equal((await let_go({ to: "back", at: gone.data.at })).status, 409)
  // Tidying a long topic never moves a canceled question where it can't be put back.
  const again = await let_go({ to: "canceled", round: 2, questions: ["ask"] }), full = await read(id)
  await edit(id, { questions: full.questions.map(q => ({ ...q, why: "A long account. ".repeat(9000) })) })
  await run(mine, root, "rotate", id, "--write")
  assert.equal((await row(id)).open, 1)
  assert.equal((await let_go({ to: "back", at: again.data.at })).status, 200)
  assert.equal((await row(id)).open, 2)
})

test("PH-14 answers nobody sent are kept, never sent while canceled, and come back as they were", async () => {
  await ask("cart", "finished"); await connect("cart")
  await post(port, "/picks/cart/answers", { round: 1, expectedSeq: 0, seq: 10, picks: { ask: "notyet" }, notes: { ask: "The total is too far away" } })
  assert.equal((await row("cart")).pending, true)
  const { at } = (await post(port, "/picks/cart/cancel", { to: "canceled", round: 1 })).data, stamp = async () => (await get("/picks/cart/stamp")).data.stamp
  assert.deepEqual([(await row("cart")).pending, (await row("cart")).open, (await row("cart")).yes], [false, 0, null], "and it never reads as sent")
  assert.equal((await post(port, "/picks/cart/send", { round: 1, seq: 10, mode: "steer", stamp: await stamp() })).status, 409)
  const everywhere = JSON.stringify((await get("/picks/_decisions")).data) + await fs.readFile(path.join(root, "picks/cart/answers.json"), "utf8") + (await run(mine, root, "open")).stdout
  assert.doesNotMatch(everywhere, /too far away|notyet/, "a private answer stays private")
  assert.match(everywhere, /Removed before it was sent/)
  assert.equal((await post(port, "/picks/cart/cancel", { to: "back", at })).status, 200)
  assert.equal((await row("cart")).pending, true)
  assert.equal((await get("/picks/cart/data")).data.answers.rounds[1].notes.ask, "The total is too far away")
  // Answering again also takes it back.
  await post(port, "/picks/cart/cancel", { to: "canceled", round: 1 })
  assert.equal((await post(port, "/picks/cart/answers", { round: 1, expectedSeq: 10, seq: 20, picks: { ask: "go" } })).status, 200)
  assert.equal((await row("cart")).pending, true)
  assert.equal((await post(port, "/picks/cart/send", { round: 1, seq: 20, mode: "steer", stamp: await stamp() })).status, 200)
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(root, "picks/cart/answers.json"), "utf8")).rounds[1].picks, { ask: "go" })
  // Something already sent is not here to cancel.
  assert.equal((await post(port, "/picks/cart/cancel", { to: "canceled", round: 1 })).status, 409)
})

test("PH-15 readings that overlap share one, and nobody gets what was true before they asked", async () => {
  let runs = 0, value = "before", release
  const look = oneAtATime(async () => { runs++; const seen = value; await new Promise(done => { release = done }); return seen })
  const settle = () => new Promise(done => setImmediate(done)), first = look()
  await settle(); value = "after"
  const later = [look(), look(), look()]
  await settle(); assert.equal(runs, 1, "one at a time")
  release(); assert.equal(await first, "before")
  await settle(); assert.equal(runs, 2); release()
  assert.deepEqual(await Promise.all(later), ["after", "after", "after"])
  // One that fails does not stop the next.
  let bad = true
  const shaky = oneAtATime(async () => { await settle(); if (bad) { bad = false; throw Error("no") } return "ok" }), a = shaky(), b = shaky()
  await assert.rejects(a, /no/); assert.equal(await b, "ok"); assert.equal(await shaky(), "ok")
})

test("PH-16 a list row follows every change: a draft, a send, a new round and an answer saved elsewhere", async () => {
  await ask("cart", "finished"); await connect("cart")
  const now = async () => { const r = await row("cart"); return [r.open, !!r.pending, r.delivery ?? null, r.requester] }
  assert.deepEqual(await now(), [1, false, null, "Checkout"])
  await post(port, "/picks/cart/answers", { round: 1, expectedSeq: 0, seq: 10, picks: { ask: "go" } })
  assert.deepEqual(await now(), [0, true, null, "Checkout"], "an unsent answer")
  await post(port, "/picks/cart/answers", { round: 1, expectedSeq: 10, seq: 20, picks: {} })
  assert.deepEqual((await now()).slice(0, 2), [1, false], "taken back")
  await post(port, "/picks/cart/answers", { round: 1, expectedSeq: 20, seq: 30, picks: { ask: "go" } })
  await post(port, "/picks/cart/send", { round: 1, seq: 30, mode: "steer", stamp: (await get("/picks/cart/stamp")).data.stamp })
  const sent = await now(); assert.deepEqual([sent[0], sent[1], !!sent[2]], [0, false, true], "sent")
  const set = await read("cart")
  await edit("cart", { round: 2, questions: [...set.questions, { ...set.questions[0], id: "ask2", round: 2 }] })
  assert.deepEqual(await now(), [1, false, null, undefined], "a new round starts clean")
})

test("PH-21 the inbox says when something could not be opened, and still shows the rest", { skip: process.getuid?.() === 0 && "root reads everything" }, async () => {
  const home = async () => (await get("/picks/_home")).data, bad = path.join(root, "picks/sums/questions.json"), folder = path.join(root, "picks/plans")
  await fs.rm(path.join(root, "picks"), { recursive: true, force: true })
  assert.deepEqual((({ rows, complete, missed }) => ({ rows, complete, missed }))(await home()), { rows: [], complete: true, missed: [] }, "a project without its first topic is whole")
  await ask("cart", "question"); await ask("sums", "question", { title: "How to round the sums" })
  assert.deepEqual([(await home()).complete, (await home()).rows.length], [true, 2])
  await fs.chmod(bad, 0)
  await fs.utimes(bad, new Date(), new Date())
  let now = await home()
  assert.deepEqual([now.complete, now.rows.map(r => r.id), now.missed], [false, ["cart"], [{ id: "sums", title: "How to round the sums" }]], "a topic seen before keeps its name")
  assert.ok(Array.isArray((await get("/picks/_list")).data), "an older page still gets a plain list")
  await open()
  assert.deepEqual((await home()).missed, [{ id: "sums", title: "sums" }], "after a restart only its folder's name is known")
  await fs.chmod(bad, 0o600)
  await fs.mkdir(path.join(folder, "spring/picks"), { recursive: true })
  assert.equal((await home()).complete, true)
  await fs.chmod(folder, 0)
  now = await home()
  await fs.chmod(folder, 0o700)
  assert.deepEqual([now.complete, now.rows.length, now.missed], [false, 2, [{ title: "picks/plans" }]])
  await fs.writeFile(bad, "{ half")
  assert.deepEqual((await home()).missed.map(m => m.id), ["sums"], "a damaged file counts too")
  const slow = home(); await fs.writeFile(bad, JSON.stringify({ title: "Sums", round: 1, questions: [] }))
  assert.equal((await slow).complete, true, "one caught while it is being written is read again")
})

test("PH-24 a second topic with the same name is named, not left out in silence", async () => {
  await ask("cart", "question")
  await fs.cp(path.join(root, "picks/cart"), path.join(root, "picks/spring/cart"), { recursive: true })
  const { rows, complete, missed } = (await get("/picks/_home")).data
  assert.deepEqual([rows.map(r => r.id), complete, missed], [["cart"], false, [{ title: "picks/spring/cart (another topic has this name)" }]])
  await fs.rename(path.join(root, "picks/spring/cart"), path.join(root, "picks/spring/basket"))
  // A folder listed on its own and inside another is found twice, and it is still one topic.
  const config = path.join(root, "picks.config.json"), own = await fs.readFile(config, "utf8")
  await fs.writeFile(config, JSON.stringify({ ...JSON.parse(own), topics: ["picks", "picks/spring"] }))
  const twice = (await get("/picks/_home")).data
  await fs.writeFile(config, own)
  assert.deepEqual([twice.rows.length, twice.complete, twice.missed], [2, true, []])
  // And a second topic that is reached twice is named once.
  await fs.cp(path.join(root, "picks/cart"), path.join(root, "picks/spring/cart"), { recursive: true })
  await fs.writeFile(config, JSON.stringify({ ...JSON.parse(own), topics: ["picks", "picks/spring"] }))
  const named = (await get("/picks/_home")).data.missed
  await fs.writeFile(config, own); await fs.rm(path.join(root, "picks/spring/cart"), { recursive: true })
  assert.deepEqual(named, [{ title: "picks/spring/cart (another topic has this name)" }])
  const after = (await get("/picks/_home")).data
  assert.deepEqual([after.rows.length, after.complete], [2, true])
})

test("PH-22 an inbox folder that cannot be read is not an empty one", { skip: process.getuid?.() === 0 && "root reads everything" }, async () => {
  const waiting = path.join(sandbox.env.PICKS_HOME, "inbox")
  await fs.mkdir(waiting, { recursive: true })
  assert.equal((await get("/picks/_home")).data.complete, true)
  await fs.chmod(waiting, 0)
  const { data } = await get("/picks/_home")
  await fs.chmod(waiting, 0o700)
  assert.deepEqual([data.complete, data.missed], [false, [{ title: "answers on their way to a conversation" }]])
})

test("PH-23 a save made before a cancel cannot take it back", async () => {
  await ask("cart", "question"); await connect("cart")
  const { data: seen } = await get("/picks/cart/data"), save = more => post(port, "/picks/cart/answers", { round: 1, expectedSeq: 0, seq: 10, picks: { ask: "a" }, ...more })
  const canceled = async () => !!JSON.parse(await fs.readFile(path.join(root, "picks/cart/answers.json"), "utf8")).canceled?.ask
  assert.equal((await post(port, "/picks/cart/cancel", { round: 1, to: "canceled", questions: ["ask"] })).status, 200)
  const late = await save({ expectedCanceled: "", stamp: seen.stamp })
  assert.deepEqual([late.status, late.data.saved, await canceled()], [409, false, true])
  // Whoever has seen the cancel can still answer after all.
  const { data: now } = await get("/picks/cart/stamp"), again = await save({ expectedCanceled: now.canceled, stamp: now.stamp })
  assert.deepEqual([again.status, again.data.canceled, await canceled()], [200, "", false])
  assert.equal((await save({ expectedSeq: 10, seq: 20, stamp: "1:1" })).status, 409, "questions that changed since are refused too")
  assert.equal((await save({ expectedSeq: 10, seq: 20 })).status, 200, "a page that sends neither saves as before")
})

test("PH-25 one reading of the home page looks at each folder and each file once, and still sees what is new", async () => {
  const add = async (name, folder = name) => { const dir = path.join(root, "picks", folder); await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, "questions.json"), JSON.stringify({ title: name, round: 1, questions: [{ id: "q", round: 1, kind: "one", title: "Which?", options: [{ v: "a", name: "A" }, { v: "b", name: "B" }] }] })) }
  for (let i = 0; i < 20; i++) { await add("topic-" + i); await fs.mkdir(path.join(root, "picks/pictures", "set-" + i, "more"), { recursive: true }) }
  const home = async () => (await request(port, "/picks/_home")).data; assert.equal((await home()).rows.length, 20)
  // What one reading asks of the drive, by path. Two lists are made from it, and a project can have hundreds of topics.
  const asked = new Map(), were = { readdirSync: plain.readdirSync, stat: plain.promises.stat }, note = (kind, at) => asked.set(kind + " " + at, (asked.get(kind + " " + at) ?? 0) + 1)
  plain.readdirSync = (at, ...more) => { note("list", at); return were.readdirSync(at, ...more) }; plain.promises.stat = (at, ...more) => { note("stat", at); return were.stat(at, ...more) }; syncBuiltinESMExports()
  try { assert.equal((await home()).rows.length, 20) } finally { plain.readdirSync = were.readdirSync; plain.promises.stat = were.stat; syncBuiltinESMExports() }
  assert.ok(asked.size >= 60, "it was watched"); assert.deepEqual([...asked].filter(([, times]) => times > 1), [])
  // The next reading sees a new topic, one deeper down, a changed one and one that has gone.
  await add("late"); await add("deep", "pictures/set-3/more/deep"); await fs.rm(path.join(root, "picks/topic-4"), { recursive: true }); await add("Renamed", "topic-5")
  const rows = (await home()).rows; assert.equal(rows.length, 21); assert.deepEqual(["late", "deep", "topic-4", "topic-5"].map(id => rows.find(r => r.id === id)?.title), ["late", "deep", undefined, "Renamed"])
})
