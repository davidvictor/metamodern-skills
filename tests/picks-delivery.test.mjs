import assert from "node:assert/strict"
import { execFile, execFileSync, spawn } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import test, { afterEach, beforeEach } from "node:test"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { CLI, ME, OTHER, makeHome, post, request, run, SKILL } from "./picks-fixture.mjs"

let sandbox, root, server, port, topic, mine, saved
beforeEach(async () => {
  sandbox = await makeHome(); saved = { ...process.env }
  root = path.join(sandbox.home, "shop"); topic = path.join(root, "picks/homepage-hero")
  await fs.mkdir(root)
  mine = { ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }
  await run(sandbox.env, root, "init", "--person", "Sam", "--name", "Shop")
  await run(sandbox.env, root, "example")
  Object.assign(process.env, sandbox.env)
  server = await startServer(loadProject(root), { quiet: true, port: 0 }); port = server.port
})
afterEach(async () => {
  server.close()
  await run(sandbox.env, root, "stop")
  for (const key of Object.keys(sandbox.env)) if (saved[key] === undefined) delete process.env[key]
  Object.assign(process.env, saved)
  await fs.rm(sandbox.home, { recursive: true, force: true })
})
const get = route => request(port, route, { headers: { host: `localhost:${port}` } })
const exists = file => fs.access(file).then(() => true, () => false)
const save = (seq, expectedSeq, data) => post(port, "/picks/homepage-hero/answers", { round: 1, expectedSeq, seq, ...data })
const send = async (seq, mode = "steer") => post(port, "/picks/homepage-hero/send", { round: 1, seq, mode, stamp: (await get("/picks/homepage-hero/stamp")).data.stamp })
const hook = (session, event = "PostToolUse", more = {}) => {
  const { command } = JSON.parse(execFileSync("cat", [path.join(root, ".claude/settings.json")], { encoding: "utf8" })).hooks[event][0].hooks[0]
  return JSON.parse(execFileSync("/bin/sh", ["-c", command], { env: sandbox.env, encoding: "utf8", input: JSON.stringify({ session_id: session, hook_event_name: event, ...more }) }))
}
const installSkill = async () => { await fs.mkdir(path.join(sandbox.home, ".agents/skills"), { recursive: true }); await fs.symlink(SKILL, path.join(sandbox.home, ".agents/skills/metamodern-run-picks")) }
/** Connect, then stop the project's own server, so only the test decides when a waiting submission is tried again. */
const connect = async (env = mine) => { await run(env, root, "connect", "homepage-hero", "Shop homepage"); await run(env, root, "stop") }
const sweep = async (later = 0) => { await server.pages.delivery.sweep(Date.now() + later); await server.pages.delivery.settled() }
const state = async () => { const { delivery, detail } = (await get("/picks/homepage-hero/stamp")).data.recipient; return detail ? [delivery, detail] : delivery }
const told = async () => (await sandbox.calls()).filter(call => call.told)
const shop = { sessionId: ME, name: "shop", pid: 1 }
/** Gives the conversation a history on this computer, as Claude Code keeps it. */
const history = async () => {
  const folder = path.join(sandbox.home, ".claude/projects", root.replace(/[^a-z0-9]/gi, "-")), file = path.join(folder, ME + ".jsonl")
  await fs.mkdir(folder, { recursive: true })
  await fs.writeFile(file, JSON.stringify({ type: "summary" }) + "\n" + JSON.stringify({ cwd: root }) + "\n")
  return file
}
/** A command an agent types, through a real shell. */
const shell = (command, env = mine) => new Promise(done => execFile("/bin/bash", ["-c", command], { cwd: root, env }, (error, stdout, stderr) => done({ code: error?.code ?? 0, stdout, stderr })))
const words = (args, text, env) => shell(`node ${CLI} ${args} <<'EOF'\n${text}\nEOF`, env)
const mark = { picture: "img/hero-a.svg", kind: "area", x: 0.1, y: 0.6, w: 0.2, h: 0.1, of: [1200, 750], text: "Make this button larger" }

test("PD-01 a busy conversation gets the submission at its next step, once, and only that conversation records it", async () => {
  await installSkill()
  const connected = await run(mine, root, "connect", "homepage-hero", "Shop homepage")
  await run(mine, root, "stop")
  assert.match(connected.stdout, /Round 1 is connected to "Shop homepage"\.\nhttp:\/\/localhost:\d+\/picks\/homepage-hero/)
  assert.match((await run({ ...sandbox.env, CLAUDE_CODE_SESSION_ID: OTHER }, root, "connect", "homepage-hero", "Other")).stderr, /already belongs to Shop homepage/)
  await save(10, 0, { picks: { opening: "a" }, notes: { opening: "Warmer." }, marks: { opening: [mark] } })
  assert.equal(await exists(path.join(topic, "answers.json")), false, "a draft stays out of the project")
  assert.match((await run(mine, root, "record", "homepage-hero")).stderr, /Nothing is saved|not been submitted/)
  await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "busy", pid: 1 }] })
  assert.deepEqual((await send(10)).data, { delivery: "waiting" })
  assert.deepEqual(hook(OTHER), {}, "another conversation gets nothing")
  assert.deepEqual(hook(ME, "PostToolUse", { agent_id: "sub" }), {}, "nor does a subagent")
  const { hookSpecificOutput: { additionalContext: message } } = hook(ME)
  assert.match(message, /Sam submitted picks for "homepage-hero", round 1, revision 10/)
  assert.doesNotMatch(message, /Warmer|larger/, "the words stay in the snapshot")
  assert.deepEqual(hook(ME, "Stop"), {}, "it arrives once")
  const snapshot = JSON.parse(await fs.readFile(/complete submission in (.+?\.json)\./.exec(message)[1], "utf8"))
  assert.equal(snapshot.answers.marks.opening[0].text, mark.text)
  assert.match((await run(mine, root, "record", "homepage-hero")).stderr, /needs --seq/)
  assert.match((await run(mine, root, "record", "homepage-hero", "--seq=9")).stderr, /revision has changed/)
  assert.match((await run({ ...sandbox.env, CLAUDE_CODE_SESSION_ID: OTHER }, root, "record", "homepage-hero", "--seq=10")).stderr, /Only the conversation that asked/)
  const done = await run(mine, root, "record", "homepage-hero", "--seq=10")
  assert.equal(done.code, 0, done.stderr)
  assert.match(done.stdout, /What should people see first\?: A · The promise beside a shelf\n {2}Note: Warmer\.\n {2}A, area 1 at 10% across, 60% down, 20% wide and 10% tall \(pixels 120, 450 to 360, 525 of 1200 by 750\): Make this button larger/)
  assert.match(await fs.readFile(path.join(topic, "picks.md"), "utf8"), /What Sam answered/)
  assert.match(await fs.readFile(path.join(root, "picks/decisions.md"), "utf8"), /A · The promise beside a shelf[^]*homepage-hero\/picks\.md/)
  assert.equal((await get("/picks/homepage-hero/stamp")).data.recipient.delivery, "recorded")
  assert.match((await run(mine, root, "record", "homepage-hero", "--seq=10")).stdout, /Already logged/)
})

test("PD-02 the end of a turn hands over a waiting submission in place of stopping", async () => {
  await installSkill()
  await connect()
  await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "busy", pid: 1 }] })
  await save(10, 0, { picks: { opening: "b" } })
  await send(10, "queue")
  const { decision, reason } = hook(ME, "Stop")
  assert.equal(decision, "block")
  assert.match(reason, /revision 10/)
})

test("PD-03 an idle Claude Code session is told directly, and a stopped one resumes in its own folder", async () => {
  await connect()
  const file = await history()
  await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "idle", pid: 1 }], history: file })
  await save(10, 0, { picks: { opening: "b" } })
  assert.deepEqual((await send(10)).data, { delivery: "sent" })
  assert.equal((await sandbox.calls())[0].told, "shop [abc123]")
  assert.deepEqual((await send(10)).data, { delivery: "sent" })
  assert.equal((await sandbox.calls()).length, 1, "a second tap sends nothing")
  await sandbox.live({})
  await fs.rm(file)
  await save(11, 10, { picks: { opening: "c" } })
  assert.equal((await send(11)).status, 500, "a session with no history here is refused")
  await history()
  assert.deepEqual((await send(11)).data, { delivery: "sent" })
  const last = (await sandbox.calls()).at(-1)
  assert.deepEqual([last.resumed, last.cwd], [ME, root])
  assert.match(last.message, /revision 11/)
})

test("PD-04 a start that cannot be confirmed is never sent again", async () => {
  await connect()
  await history()
  await sandbox.live({ silent: true })
  await save(10, 0, { picks: { opening: "b" } })
  assert.deepEqual((await send(10)).data, { delivery: "unconfirmed" })
  assert.deepEqual((await send(10)).data, { delivery: "unconfirmed" })
  assert.equal((await sandbox.calls()).length, 1)
})

test("PD-05 Codex waits for a busy steer, queues otherwise and resumes when closed", async () => {
  const codex = { ...sandbox.env, CODEX_THREAD_ID: ME }, lock = path.join(sandbox.home, ".codex/thread-writer-locks", ME + ".lock")
  await connect(codex)
  await fs.mkdir(path.dirname(lock), { recursive: true })
  await fs.writeFile(lock, "")
  await sandbox.live({ turns: [{ completedAt: null }] })
  await save(10, 0, { picks: { opening: "b" } })
  assert.deepEqual((await send(10)).data, { delivery: "waiting" })
  await save(11, 10, { picks: { opening: "c" } })
  assert.deepEqual((await send(11, "queue")).data, { delivery: "queued" })
  await fs.rm(lock)
  await save(12, 11, { picks: { opening: "a" } })
  assert.deepEqual((await send(12)).data, { delivery: "sent" })
  assert.deepEqual((await sandbox.calls()).map(c => Object.keys(c)[0]), ["queued", "resumed"])
})

test("PD-06 without a connected conversation, answers save in the project and record needs no revision", async () => {
  await save(10, 0, { more: { opening: ["a"] }, no: { opening: ["b"] }, notes: { else: "Good start" } })
  assert.equal((await send(10)).status, 409)
  const { stdout, stderr } = await run(sandbox.env, root, "record", "homepage-hero", "--no-log")
  assert.match(stdout, /keep going with A; no to B/, stderr)
  assert.match(stdout, /Anything else: Good start/)
  assert.equal(await exists(path.join(root, "picks/decisions.md")), false)
})

test("PD-07 a second round keeps the first one's record, and its log entry stays", async () => {
  await save(10, 0, { picks: { opening: "a" } })
  await run(sandbox.env, root, "record", "homepage-hero")
  const file = path.join(topic, "questions.json"), set = JSON.parse(await fs.readFile(file, "utf8"))
  set.round = 2; set.waiting = []
  set.questions.push({ id: "phone", round: 2, kind: "look", title: "On a phone", items: ["One column"] })
  await fs.writeFile(file, JSON.stringify(set, null, 2))
  assert.equal((await save(11, 10, { picks: { opening: "b" } })).status, 409, "a page on the old round cannot save")
  await post(port, "/picks/homepage-hero/answers", { round: 2, expectedSeq: 0, seq: 20, picks: { "list-states": ["empty", "one"] } })
  await run(sandbox.env, root, "record", "homepage-hero")
  const record = await fs.readFile(path.join(topic, "picks.md"), "utf8"), log = await fs.readFile(path.join(root, "picks/decisions.md"), "utf8")
  assert.ok(record.indexOf("## Round 2 (this round)") < record.indexOf("## Round 1,"))
  assert.match(record, /Nothing saved, One book \(changed from an earlier round\)|Nothing saved, One book/)
  assert.ok(log.indexOf("round 2") < log.indexOf("round 1"))
})

test("PD-08 a finished conversation that background work keeps busy gets the submission within seconds", async () => {
  await installSkill()
  await connect()
  await sandbox.live({ claude: [{ ...shop, status: "busy" }], history: await history() })
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10)).data, { delivery: "waiting" })
  await sweep()
  assert.deepEqual([await state(), await told()], ["waiting", []], "a running turn's hook comes first")
  await sweep(4000)
  assert.equal(await state(), "sent")
  assert.deepEqual(hook(ME, "UserPromptSubmit"), {}, "the hook has nothing left to bring")
  await save(11, 10, { picks: { opening: "b" } })
  await send(11)
  assert.deepEqual((await send(11)).data, { delivery: "sent" }, "Send now does not wait")
  assert.deepEqual((await told()).map(call => /revision (\d+)/.exec(call.message)[1]), ["10", "11"])
})

test("PD-09 the project's own server sends a waiting submission without a tap", async () => {
  const link = (await run(mine, root, "connect", "homepage-hero", "Shop homepage")).stdout, own = Number(/localhost:(\d+)/.exec(link)[1])
  await sandbox.live({ claude: [{ ...shop, status: "busy" }], history: await history() })
  await save(10, 0, { picks: { opening: "a" } })
  await send(10)
  const until = Date.now() + 12_000
  while (await state() === "waiting" && Date.now() < until) await new Promise(done => setTimeout(done, 250))
  assert.equal(await state(), "sent")
  assert.equal((await told()).length, 1)
  assert.equal((await request(own, "/picks/homepage-hero/stamp", { headers: { host: `localhost:${own}` } })).data.recipient.delivery, "sent")
})

test("PD-10 a lookup that takes too long has sent nothing, so it waits and goes on the next try", async () => {
  await connect()
  process.env.PICKS_LISTING = "1500"
  await sandbox.live({ slow: true })
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10)).data, { delivery: "waiting" })
  assert.deepEqual(await state(), ["waiting", "problem"])
  delete process.env.PICKS_LISTING
  await sandbox.live({ claude: [{ ...shop, status: "idle" }], history: await history(), decline: true })
  await sweep(4000)
  assert.deepEqual(await state(), ["waiting", "problem"], "a refused message waits too")
  await sandbox.live({ claude: [{ ...shop, status: "idle" }], history: await history() })
  await sweep(4000)
  assert.equal((await told()).length, 1, "each try waits longer than the last")
  await sweep(7000)
  assert.equal(await state(), "sent")
})

test("PD-11 a message cut off on its way is looked for, and Resend can repeat it at once", async () => {
  await connect()
  const file = await history(), idle = { claude: [{ ...shop, status: "idle" }], history: file }
  await sandbox.live({ ...idle, mute: true })
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10)).data, { delivery: "unconfirmed" })
  await sandbox.live(idle)
  assert.deepEqual((await send(10)).data, { delivery: "unconfirmed" }, "a repeat of the first tap sends nothing")
  await sweep(30_000)
  assert.equal((await told()).length, 1)
  assert.deepEqual((await send(10, "again")).data, { delivery: "sent" })
  assert.equal((await told()).length, 2)
  await sandbox.live({ ...idle, mute: true })
  await save(11, 10, { picks: { opening: "b" } })
  await send(11)
  await fs.appendFile(file, JSON.stringify({ content: (await told()).at(-1).message }) + "\n")
  assert.deepEqual((await send(11, "again")).data, { delivery: "sent" }, "it had arrived after all")
  assert.equal((await told()).length, 3, "so it was not sent twice")
})

test("PD-12 a message the conversation holds is not called sent, and the hook still brings it", async () => {
  await installSkill()
  await connect()
  const live = { claude: [{ ...shop, status: "idle" }], history: await history(), hold: true }
  await sandbox.live(live)
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10)).data, { delivery: "waiting" })
  assert.deepEqual(await state(), ["waiting", "held"])
  await sweep(60_000)
  assert.equal((await told()).length, 1, "a held message is not repeated")
  assert.match(hook(ME, "UserPromptSubmit").hookSpecificOutput.additionalContext, /revision 10/)
  assert.equal(await state(), "steered")
  await save(11, 10, { picks: { opening: "b" } })
  await send(11)
  await fs.appendFile(live.history, JSON.stringify({ content: (await told()).at(-1).message }) + "\n")
  await sweep(60_000)
  assert.equal(await state(), "sent", "letting it through shows on the page")
})

test("PD-13 conversations that share a name are told apart", async () => {
  await connect()
  const file = await history(), sessions = path.join(sandbox.home, ".claude/sessions")
  await sandbox.live({ claude: [{ ...shop, status: "idle" }, { sessionId: OTHER, name: "shop", status: "idle", pid: 2 }], history: file })
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10)).data, { delivery: "waiting" }, "never a guess")
  assert.deepEqual(await told(), [])
  await fs.mkdir(sessions)
  await fs.writeFile(path.join(sessions, "1.json"), JSON.stringify({ pid: 1, sessionId: OTHER, messagingSocketPath: "/tmp/cc-socks/2.sock" }))
  await sweep(4000)
  assert.deepEqual(await told(), [], "nor a note about another conversation")
  await fs.writeFile(path.join(sessions, "1.json"), JSON.stringify({ pid: 1, sessionId: ME, messagingSocketPath: "/tmp/cc-socks/1.sock" }))
  await sweep(60_000)
  assert.deepEqual([await state(), (await told()).map(call => call.told)], ["sent", ["uds:/tmp/cc-socks/1.sock"]])
})

test("PD-14 a conversation closed while picks wait stays closed until someone taps, and recording empties the inbox", async () => {
  await installSkill()
  await connect()
  await history()
  await sandbox.live({ claude: [{ ...shop, status: "busy" }] })
  await save(10, 0, { picks: { opening: "a" } })
  await send(10)
  await sandbox.live({})
  await sweep(4000)
  assert.deepEqual([await state(), await sandbox.calls()], [["waiting", "closed"], []])
  assert.deepEqual((await send(10)).data, { delivery: "sent" })
  assert.equal((await sandbox.calls())[0].resumed, ME)
  await sandbox.live({ claude: [{ ...shop, status: "busy" }] })
  await save(11, 10, { picks: { opening: "b" } })
  await send(11)
  assert.equal((await run(mine, root, "record", "homepage-hero", "--seq=11")).code, 0)
  assert.equal(await state(), "recorded")
  assert.deepEqual(hook(ME), {}, "the hook does not bring it again")
})

test("PD-15 a history that cannot be read is never taken as sent, or as safe to send again", async () => {
  await connect()
  const live = { claude: [{ ...shop, status: "idle" }] }
  await sandbox.live(live)
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10)).data, { delivery: "unconfirmed" }, "no history at all")
  const file = await history(), lock = () => fs.chmod(file, 0), unlock = () => fs.chmod(file, 0o600)
  await lock()
  await save(11, 10, { picks: { opening: "b" } })
  assert.deepEqual((await send(11)).data, { delivery: "unconfirmed" }, "a history that fails to open")
  await sweep(60_000)
  assert.equal((await told()).length, 2)
  assert.deepEqual((await send(11, "again")).data, { delivery: "waiting" }, "Resend looks first, and cannot")
  await sweep(60_000)
  assert.equal((await told()).length, 2, "nor does a later try send without looking")
  await unlock()
  await fs.appendFile(file, JSON.stringify({ content: (await told()).at(-1).message }) + "\n")
  await sweep(120_000)
  assert.deepEqual([await state(), (await told()).length], ["sent", 2], "it was there all along")
  await sandbox.live({ ...live, history: file, hold: true })
  await save(12, 11, { picks: { opening: "c" } })
  await send(12)
  await lock()
  await sweep(60_000)
  await unlock()
  await sweep(120_000)
  assert.deepEqual([await state(), (await told()).length], [["waiting", "held"], 3], "a hold outlasts a failed look")
})

test("PD-16 a revision recorded while it was on its way is not sent", async () => {
  await connect()
  await sandbox.live({ claude: [{ ...shop, status: "busy" }], history: await history() })
  await save(10, 0, { picks: { opening: "a" } })
  await send(10)
  const requests = path.join(sandbox.env.PICKS_HOME, "projects"), [key] = await fs.readdir(requests)
  await fs.writeFile(path.join(requests, key, "requests/homepage-hero/1/10.recorded.json"), "{}")
  await sweep(60_000)
  assert.deepEqual([await state(), await told()], ["recorded", []])
})

test("PD-17 a message that never arrived goes again by itself after a minute, once", async () => {
  await connect()
  const idle = { claude: [{ ...shop, status: "idle" }], history: await history() }
  await sandbox.live({ ...idle, mute: true })
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10)).data, { delivery: "unconfirmed" })
  await sandbox.live(idle)
  await sweep(70_000)
  await sweep(80_000)
  assert.equal(await state(), "sent", "nobody had to tap Resend")
  assert.equal((await told()).length, 2)
  await sandbox.live({ ...idle, mute: true })
  await save(11, 10, { picks: { opening: "b" } })
  await send(11)
  for (const later of [70, 80, 150, 160, 230]) await sweep(later * 1000)
  assert.equal(await state(), "unconfirmed", "after one more try, Resend is the person's")
  assert.equal((await told()).length, 4)
})

test("PD-18 a message that shows up late is found and not repeated, and a newer one stops the older", async () => {
  await connect()
  const file = await history(), cut = { claude: [{ ...shop, status: "idle" }], history: file, mute: true }
  await sandbox.live(cut)
  await save(10, 0, { picks: { opening: "a" } })
  await send(10)
  await fs.appendFile(file, JSON.stringify({ content: (await told()).at(-1).message }) + "\n")
  await sweep(70_000)
  assert.equal(await state(), "sent")
  assert.equal((await told()).length, 1)
  await save(11, 10, { picks: { opening: "b" } })
  await send(11)
  await save(12, 11, { picks: { opening: "c" } })
  await send(12)
  await sandbox.live({ ...cut, mute: false })
  await sweep(70_000 * 2)
  await sweep(70_000 * 2 + 4000)
  assert.deepEqual((await told()).map(call => /revision (\d+)/.exec(call.message)[1]), ["10", "11", "12", "12"])
})

/** The conversation runs in a T3 thread. Its session id is what Claude Code or Codex calls it. */
const T3 = "mcp:497c2a38-d997-4fb8-845a-5f333820b2c4", IMPORTED = `import:claudeAgent:${ME}`
const inT3 = (thread = T3, more = {}) => ({ ...mine, T3CODE_THREAD_ID: thread, PICKS_T3: sandbox.t3.command, ...more })
const withT3 = async all => { process.env.PICKS_T3 = sandbox.env.PICKS_T3 = sandbox.t3.command; await sandbox.t3.set(all) }
const sent = async () => (await sandbox.calls()).filter(call => call.t3).map(call => [call.t3, /revision (\d+)/.exec(call.message)[1]])
const outside = async () => (await sandbox.calls()).filter(call => !call.t3)
const recipient = async () => { const [key] = await fs.readdir(path.join(sandbox.env.PICKS_HOME, "projects")); return JSON.parse(await fs.readFile(path.join(sandbox.env.PICKS_HOME, "projects", key, "requests/homepage-hero/1/recipient.json"), "utf8")) }

test("PD-19 a T3 Code thread gets the answer once, whether it is open, busy or closed, and never outside T3", async () => {
  await installSkill()
  await withT3({ [T3]: {} })
  await connect(inT3())
  assert.equal((await recipient()).t3, T3)
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10)).data, { delivery: "sent" })
  assert.deepEqual((await send(10)).data, { delivery: "sent" }, "a second tap sends nothing")
  await withT3({ [T3]: { busy: true } })
  await save(11, 10, { picks: { opening: "b" } })
  assert.deepEqual((await send(11)).data, { delivery: "waiting" }, "a running turn's hook comes first")
  assert.match(hook(ME).hookSpecificOutput.additionalContext, /revision 11/)
  await sweep(60_000)
  await save(12, 11, { picks: { opening: "c" } })
  await send(12)
  await sweep(4000)
  assert.deepEqual([await state(), await sent()], ["queued", [[T3, "10"], [T3, "12"]]])
  const { queue: [message] } = await sandbox.t3.get(T3)
  await withT3({ [T3]: { said: [message] } })
  const until = Date.now() + 12_000
  while (await state() === "queued" && Date.now() < until) await new Promise(done => setTimeout(done, 200))
  assert.equal(await state(), "sent", "its turn has come")
  assert.deepEqual(await outside(), [])
})

test("PD-20 without T3 Code running the answer waits, says so, and goes when it opens", async () => {
  await withT3({ [T3]: {} })
  await connect(inT3())
  await history()
  await withT3(null)
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10)).data, { delivery: "waiting" })
  assert.deepEqual(await state(), ["waiting", "off"])
  await send(10)
  await sweep(60_000)
  assert.deepEqual([await state(), await sandbox.calls()], [["waiting", "off"], []], "not even a tap on Send now starts it elsewhere")
  await withT3({ [T3]: {} })
  await sweep(60_000)
  assert.deepEqual([await state(), await sent(), await outside()], ["sent", [[T3, "10"]], []])
  await withT3({})
  await save(11, 10, { picks: { opening: "b" } })
  await send(11)
  assert.deepEqual([await state(), await outside()], [["waiting", "lost"], []], "nor when its thread is gone")
})

test("PD-21 a round asked before the move reaches the T3 thread, and one still open in its own app stays there", async () => {
  await connect()
  await history()
  await withT3({ [IMPORTED]: { ran: false } })
  await sandbox.live({ claude: [{ ...shop, status: "idle" }], history: await history() })
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10)).data, { delivery: "sent" })
  assert.deepEqual([(await told()).length, await sent()], [1, []], "T3 has only imported it")
  await sandbox.live({})
  await save(11, 10, { picks: { opening: "b" } })
  assert.deepEqual((await send(11)).data, { delivery: "sent" })
  assert.deepEqual([await sent(), (await recipient()).t3], [[[IMPORTED, "11"]], IMPORTED], "a closed one goes on in T3")
  await save(12, 11, { picks: { opening: "c" } })
  await sandbox.live({ claude: [{ ...shop, status: "idle" }] })
  await send(12)
  assert.deepEqual([(await sent()).length, (await outside()).length], [2, 1], "once it is in T3 it stays there")
})

test("PD-22 an answer whose conversation T3 Code doesn't have reaches nobody and says so, until T3 has it", async () => {
  await connect()
  const file = await history()
  await withT3(null)
  await save(10, 0, { picks: { opening: "a" } })
  await send(10)
  assert.deepEqual([await state(), await sandbox.calls()], [["waiting", "off"], []])
  await withT3({})
  await send(10)
  await sweep(60_000)
  assert.deepEqual([await state(), await sandbox.calls()], [["waiting", "lost"], []], "closed, and never in T3")
  await fs.appendFile(file, JSON.stringify({ entrypoint: "t3-code" }) + "\n")
  await sandbox.live({ claude: [{ ...shop, status: "idle" }], history: file })
  await send(10)
  assert.deepEqual([await state(), await sandbox.calls()], [["waiting", "lost"], []], "its history says it ran in T3")
  await withT3({ [IMPORTED]: { ran: false } })
  await sandbox.live({})
  await sweep(120_000)
  assert.deepEqual([await state(), await sent(), await outside()], ["sent", [[IMPORTED, "10"]], []], "imported later")
})

test("PD-27 with T3 Code turned off, a closed conversation resumes as before", async () => {
  await connect()
  await history()
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10)).data, { delivery: "sent" })
  assert.equal((await outside())[0].resumed, ME)
})

test("PD-23 an answer never goes in as the reply to the conversation's own question", async () => {
  await withT3({ [T3]: { busy: true, asking: 1 } })
  await connect(inT3())
  await save(10, 0, { picks: { opening: "a" } })
  await send(10, "queue")
  await sweep(60_000)
  assert.deepEqual([await state(), await sent()], [["waiting", "asking"], []])
  await withT3({ [T3]: {} })
  await sweep(120_000)
  assert.deepEqual([await state(), await sent()], ["sent", [[T3, "10"]]])
})

test("PD-24 a send to T3 Code that was cut off is looked for, and repeated once only when it surely never arrived", async () => {
  await withT3({ [T3]: { busy: true, mute: true } })
  await connect(inT3())
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10, "queue")).data, { delivery: "unconfirmed" })
  await sweep(90_000)
  assert.deepEqual([await state(), (await sent()).length], ["unconfirmed", 1], "it may be in the queue, which doesn't show")
  assert.deepEqual((await send(10, "again")).data, { delivery: "waiting" }, "Resend can't tell either")
  const { queue } = await sandbox.t3.get(T3)
  await withT3({ [T3]: { said: queue } })
  await sweep(180_000)
  assert.deepEqual([await state(), (await sent()).length], ["sent", 1], "it was there all along")
  await withT3({ [T3]: { said: queue, lose: true } })
  await save(11, 10, { picks: { opening: "b" } })
  assert.deepEqual((await send(11)).data, { delivery: "unconfirmed" })
  await withT3({ [T3]: { said: queue } })
  await sweep(240_000)
  await sweep(300_000)
  assert.deepEqual([await state(), await sent()], ["sent", [[T3, "10"], [T3, "11"]]])
})

test("PD-25 a new session in the same T3 thread still owns the round, and another thread doesn't", async () => {
  await installSkill()
  await withT3({ [T3]: { busy: true }, [IMPORTED]: {} })
  await connect(inT3())
  const fresh = inT3(T3, { CLAUDE_CODE_SESSION_ID: OTHER }), stranger = inT3("mcp:other", { CLAUDE_CODE_SESSION_ID: OTHER })
  assert.match((await run(stranger, root, "connect", "homepage-hero", "Other")).stderr, /already belongs to Shop homepage/)
  assert.equal((await run(fresh, root, "connect", "homepage-hero", "Shop homepage")).code, 0)
  await run(sandbox.env, root, "stop")
  await save(10, 0, { picks: { opening: "a" } })
  await send(10)
  sandbox.env.T3CODE_THREAD_ID = T3
  assert.deepEqual(hook(OTHER), {}, "a separate run inside the thread must not take it")
  delete sandbox.env.T3CODE_THREAD_ID
  await sweep(4000)
  assert.equal(await state(), "queued", "the thread itself gets it from T3")
  assert.match((await run(stranger, root, "record", "homepage-hero", "--seq=10")).stderr, /Only the conversation that asked/)
  assert.equal((await run(fresh, root, "record", "homepage-hero", "--seq=10")).code, 0)
})

test("PD-26 Codex in T3 Code is reached through its thread too", async () => {
  const imported = `import:codex:${ME}`
  await connect({ ...sandbox.env, CODEX_THREAD_ID: ME })
  await withT3({ [imported]: {} })
  await save(10, 0, { picks: { opening: "a" } })
  assert.deepEqual((await send(10)).data, { delivery: "sent" })
  assert.deepEqual([await sent(), await outside()], [[[imported, "10"]], []])
  const row = (await get("/picks/_list")).data.find(topic => topic.id === "homepage-hero")
  assert.equal(row.threadId, undefined, "no link to the Codex app")
})

test("PD-28 an archived thread is never reopened or called sent, and another conversation can take the next round", async () => {
  await withT3({ [IMPORTED]: { archived: true } })
  await connect()
  await history()
  await save(10, 0, { picks: { opening: "a" } })
  await send(10)
  await sweep(60_000)
  assert.deepEqual([await state(), await sandbox.calls()], [["waiting", "lost"], []])
  await withT3({ [IMPORTED]: { shut: true } })
  await sweep(120_000)
  assert.deepEqual([await state(), await sandbox.calls()], [["waiting", "lost"], []], "archived between the look and the send")
  const taker = inT3(T3, { CLAUDE_CODE_SESSION_ID: OTHER })
  assert.match((await run(taker, root, "connect", "homepage-hero", "New manager")).stderr, /already belongs/, "the old round stays its own")
  const file = path.join(topic, "questions.json"), set = JSON.parse(await fs.readFile(file, "utf8"))
  set.round = 2; set.waiting = []; set.questions.push({ id: "phone", round: 2, kind: "look", title: "On a phone", items: ["One column"] })
  await fs.writeFile(file, JSON.stringify(set))
  assert.equal((await run(taker, root, "connect", "homepage-hero", "New manager")).code, 0)
  await run(sandbox.env, root, "stop")
  await withT3({ [IMPORTED]: { archived: true }, [T3]: {} })
  assert.equal((await post(port, "/picks/homepage-hero/answers", { round: 2, expectedSeq: 0, seq: 20, picks: { "list-states": ["empty", "one"] } })).status, 200)
  assert.deepEqual((await post(port, "/picks/homepage-hero/send", { round: 2, seq: 20, mode: "steer", stamp: (await get("/picks/homepage-hero/stamp")).data.stamp })).data, { delivery: "sent" })
  assert.deepEqual(await sent(), [[T3, "20"]])
})

test("PD-29 the conversation says at once what it understood, with that exact answer, and an answer never changes because of it", async () => {
  await connect(); await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "busy", pid: 1 }] })
  const cli = (...args) => run(mine, root, ...args), last = r => r.stdout.trim().split("\n").at(-1), data = async () => (await get("/picks/homepage-hero/data")).data, stamps = async () => (await get("/picks/homepage-hero/stamp")).data
  const rows = async () => { const [home, list] = await Promise.all(["_home", "_list"].map(async r => (await get("/picks/" + r)).data)); return [home.rows, list].map(all => all.find(r => r.id === "homepage-hero").received) }
  await save(10, 0, { picks: { opening: "a" } }); await send(10); hook(ME)
  assert.match((await words("reply homepage-hero", "Got it")).stderr, /Nothing here is recorded yet/)
  assert.match((await words("record homepage-hero --seq=10 --reply", "x".repeat(241))).stderr, /has 241 characters\. 240 is the most/)
  assert.deepEqual([(await data()).received, (await stamps()).received, await rows()], [undefined, "", [undefined, undefined]], "a reply that is too long records nothing")
  assert.match(last(await cli("record", "homepage-hero", "--seq=10")), /^Now tell Sam in one or two sentences what you understood and what happens next, before you start\. Save the same words with the command above\.$/)
  const before = await data(), was = await stamps(), answers = await fs.readFile(path.join(topic, "answers.json"), "utf8")
  assert.deepEqual([before.received.seq, Object.keys(before.received), Number.isFinite(Date.parse(before.received.at))], [10, ["seq", "at"], true])

  assert.equal((await words("reply homepage-hero", "Got it: the promise.\n  I build it now.")).code, 0)
  assert.equal((await words("reply homepage-hero --did", "It is built.")).code, 0)
  assert.match((await words("reply homepage-hero", "Mine", { ...sandbox.env, CLAUDE_CODE_SESSION_ID: OTHER })).stderr, /Only the conversation that asked/)
  for (const empty of ["…", "...", " "]) assert.match((await words("reply homepage-hero --did", empty)).stderr, /no words yet|on standard input/)
  const now = await data(), said = now.received, after = await stamps()
  assert.deepEqual([said.reply.text, said.did.text, said.at], ["Got it: the promise. I build it now.", "It is built.", before.received.at])
  assert.deepEqual(await rows(), [said, said]); assert.deepEqual((await get("/picks/homepage-hero/round/1?seq=10")).data.received, said)
  // Only `received` moved.
  const bare = ({ received, ...rest }) => rest
  assert.deepEqual(bare(now), bare(before)); assert.deepEqual(bare(after), bare(was)); assert.notEqual(after.received, was.received)
  assert.equal(await fs.readFile(path.join(topic, "answers.json"), "utf8"), answers)

  // A changed answer starts without words. What was said stays with the one before.
  assert.equal((await save(11, 10, { picks: { opening: "b" } })).status, 200)
  assert.deepEqual([(await data()).received, (await rows())[0]], [undefined, said])
  await send(11)
  assert.deepEqual((await get("/picks/_decisions")).data.decisions.filter(d => d.id === "homepage-hero").map(d => [d.seq, d.delivery, d.received]), [[11, "waiting", undefined]]); hook(ME)
  assert.deepEqual([(await data()).received, (await rows())[0]], [undefined, undefined])
  assert.match((await words("reply homepage-hero", "Got it")).stderr, /Sam sent a newer answer, revision 11/); assert.match((await words("reply homepage-hero --seq=11", "Got it")).stderr, /Revision 11 isn't recorded yet/)
  assert.equal((await words("reply homepage-hero --did", "It is on the test page.")).code, 0)
  assert.equal((await get("/picks/homepage-hero/round/1?seq=10")).data.received.did.text, "It is on the test page.")
  assert.match(last(await words("record homepage-hero --seq=11 --reply", "Got it: B.")), /^Now say the same in this conversation, before you start\.$/)
  assert.equal((await data()).received.reply.text, "Got it: B.")
  const decided = async () => (await get("/picks/_decisions")).data.decisions.filter(d => d.id === "homepage-hero"), one = (await decided())[0]; assert.deepEqual([one.seq, one.received, one.delivery], [11, (await data()).received, "recorded"])
  const file = path.join(topic, "answers.json"), kept = JSON.parse(await fs.readFile(file, "utf8")); await fs.writeFile(file, JSON.stringify({ ...kept, canceled: { "round:1": "2026-12-30T10:00:00.000Z" } }))
  assert.deepEqual([(await decided()).filter(d => d.canceled).map(d => d.received ?? d.delivery), (await data()).received, (await rows())[0]], [[undefined], undefined, undefined], "something let go of has none")
})

test("PD-30 recording again keeps the first time and the words, and a topic nobody connected is only reminded", async () => {
  const cli = (...args) => run(mine, root, ...args), received = async () => (await get("/picks/homepage-hero/data")).data.received
  await save(5, 0, { picks: { opening: "a" } })
  const alone = await words("record homepage-hero --reply", "Got it."); assert.equal(alone.code, 0, alone.stderr)
  assert.match(alone.stdout.trim().split("\n").at(-1), /^Now tell Sam .* before you start\.$/); assert.equal(await received(), undefined)
  const set = JSON.parse(await fs.readFile(path.join(topic, "questions.json"), "utf8")); await fs.writeFile(path.join(topic, "questions.json"), JSON.stringify({ ...set, round: 2, questions: [...set.questions, { ...set.questions[0], id: "again", round: 2 }] }))
  await connect(); await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "busy", pid: 1 }] })
  assert.equal((await post(port, "/picks/homepage-hero/answers", { round: 2, expectedSeq: 0, seq: 20, picks: { again: "a" } })).status, 200)
  await post(port, "/picks/homepage-hero/send", { round: 2, seq: 20, mode: "steer", stamp: (await get("/picks/homepage-hero/stamp")).data.stamp }); hook(ME)
  await words("record homepage-hero --seq=20 --reply", "Got it."); const first = await received(); assert.equal(first?.reply.text, "Got it.")
  assert.match((await cli("record", "homepage-hero", "--seq=20")).stdout, /Saved for Sam: "Got it\."/); assert.deepEqual(await received(), first)
})

test("PD-31 an agent's words arrive as written, with the exact commands it is given, and never from the command line", async () => {
  await installSkill(); await connect(); await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "busy", pid: 1 }] })
  const said = async () => (await get("/picks/homepage-hero/data")).data.received, ran = path.join(root, "ran"), text = `Got it: $12,500 isn't "paid" yet. I start on \`touch ${ran}\` and $(touch ${ran}).`
  await save(10, 0, { picks: { opening: "a" } }); await send(10)
  const message = hook(ME).hookSpecificOutput.additionalContext, record = /with: (node .+? record homepage-hero --seq=10) \./.exec(message)[1]
  assert.match(message, /It ends with a command that saves one or two sentences/)
  const done = await shell(record), give = /place of the dots:\n([^]+?\nEOF)\n/.exec(done.stdout)[1]
  // As it is printed it says nothing, so nothing is saved.
  assert.match((await shell(give)).stderr, /no words yet/); assert.equal((await said()).reply, undefined)
  const sent = await shell(give.replace("…", () => text)); assert.equal(sent.code, 0, sent.stderr)
  assert.equal((await said()).reply.text, text); assert.equal(await exists(ran), false, "nothing in it ran")
  // On the command line a shell has already changed them, so they are refused, and nothing is recorded or saved.
  for (const command of ["reply homepage-hero \"Got it: $12,500\"", "record homepage-hero --seq=10 --reply \"Got it: $12,500\"", "reply homepage-hero --did 'Paid'"]) assert.match((await shell(`node ${CLI} ${command} < /dev/null`)).stderr, /on standard input[^]*<<'EOF'/, command)
  assert.notEqual((await shell(`node ${CLI} reply homepage-hero --did="Paid" < /dev/null`)).code, 0)
  assert.deepEqual([(await said()).reply.text, (await said()).did], [text, undefined])
  // When only the words can't be saved, it says that the answer is recorded.
  await save(11, 10, { picks: { opening: "b" } }); await send(11); hook(ME)
  const at = path.join(loadProject(root).state, "requests/homepage-hero/1/11.reply.json"); await fs.mkdir(at)
  assert.match((await words("record homepage-hero --seq=11 --reply", "Got it")).stderr, /The answer is recorded, so don't record it again/); assert.equal((await said()).seq, 11)
})

test("PD-32 a receipt that can't be read costs its own row what it said, and no list its other rows", async () => {
  const two = path.join(root, "picks/second"); await fs.cp(topic, two, { recursive: true })
  await run(mine, root, "connect", "second", "Second"); await connect(); await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "busy", pid: 1 }] })
  for (const [id, seq] of [["homepage-hero", 10], ["second", 20]]) {
    assert.equal((await post(port, `/picks/${id}/answers`, { round: 1, expectedSeq: 0, seq, picks: { opening: "a" } })).status, 200)
    await post(port, `/picks/${id}/send`, { round: 1, seq, mode: "steer", stamp: (await get(`/picks/${id}/stamp`)).data.stamp })
    const done = await words(`record ${id} --seq=${seq} --reply`, "Got it."); assert.equal(done.code, 0, done.stderr)
  }
  const lists = async () => { const [d, h, l] = await Promise.all(["_decisions", "_home", "_list"].map(r => get("/picks/" + r))); assert.deepEqual([d.status, h.status, l.status], [200, 200, 200]); return [d.data.decisions, h.data.rows, l.data].map(rows => Object.fromEntries(rows.map(r => [r.id, r]))) }
  const good = await lists(), dir = path.join(loadProject(root).state, "requests/homepage-hero/1"); for (const list of good) assert.deepEqual([list["homepage-hero"].received.reply.text, list.second.received.reply.text], ["Got it.", "Got it."])
  assert.deepEqual((await fs.readdir(dir)).filter(name => name.endsWith(".tmp")), [])
  for (const [name, decided] of [["10.reply.json", ["recorded", 10]], ["10.recorded.json", [undefined, undefined]], ["recipient.json", [undefined, undefined]]]) {
    const file = path.join(dir, name), was = await fs.readFile(file, "utf8"); await fs.writeFile(file, was.slice(0, 7))
    const now = await lists(); now.forEach((list, i) => assert.deepEqual(list.second, good[i].second, name))
    const row = now[0]["homepage-hero"]; assert.deepEqual([row.delivery, row.received?.seq, row.received?.reply], [...decided, undefined], name)
    const { delivery, received, ...rest } = good[0]["homepage-hero"], { delivery: _, received: __, ...left } = row; assert.deepEqual(left, rest)
    await fs.writeFile(file, was)
  }
  assert.deepEqual(await lists(), good)
})

test("PD-33 an answer is saved while a command writes in the topic, and two commands keep each other's words", async () => {
  await connect(); await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "busy", pid: 1 }] })
  /** Another process that has the topic's turn for a moment, or holds on to it. */
  const hold = async (dir, ms) => {
    const code = `const { exclusive } = await import(${JSON.stringify(path.join(SKILL, "scripts/lib/history.mjs"))}); await exclusive(${JSON.stringify(dir)}, async () => { console.log("mine"); await new Promise(done => setTimeout(done, ${ms})) })`
    const p = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["ignore", "pipe", "inherit"] }); await new Promise(done => p.stdout.once("data", done)); return p
  }
  const file = path.join(topic, "answers.json"), late = Date.now(); let holder = await hold(topic, 700)
  assert.equal((await save(10, 0, { picks: { opening: "a" } })).status, 200); assert.ok(Date.now() - late >= 600, "it waited"); await send(10)
  assert.equal(JSON.parse(await fs.readFile(file, "utf8")).rounds[1].seq, 10)
  assert.equal((await words("record homepage-hero --seq=10 --reply", "Got it.")).code, 0)
  // The words have a turn of their own. While a topic's turn is taken they are saved at once, and theirs never holds up an answer.
  holder = await hold(topic, 60_000); assert.equal((await words("reply homepage-hero", "Got it: the promise.")).code, 0); holder.kill("SIGKILL")
  const requests = path.join(loadProject(root).state, "requests/homepage-hero/1"); holder = await hold(requests, 60_000)
  const quick = Date.now(); assert.equal((await save(11, 10, { picks: { opening: "b" } })).status, 200); assert.ok(Date.now() - quick < 2000); holder.kill("SIGKILL")
  await send(11); assert.equal((await words("record homepage-hero --seq=11", "")).code, 0)
  for (let i = 0; i < 6; i++) {
    const both = await Promise.all([words("record homepage-hero --seq=11 --reply", "Understood " + i), words("reply homepage-hero --did", "Done " + i)]); assert.deepEqual(both.map(r => r.code), [0, 0], both.map(r => r.stderr).join())
    const { reply, did } = (await get("/picks/homepage-hero/data")).data.received; assert.deepEqual([reply.text, did.text], ["Understood " + i, "Done " + i])
  }
  // A claim that was cut off before it had a name goes too.
  const cut = path.join(topic, ".picks-write"), old = new Date(Date.now() - 60_000); await fs.writeFile(cut, ""); await fs.utimes(cut, old, old)
  assert.equal((await save(12, 11, { picks: { opening: "a" } })).status, 200); assert.equal(await exists(cut), false)
  // Without links nobody can tell it from one that is being made, so it stays, and nobody writes beside it.
  const { exclusive } = await import("../metamodern-run-picks/scripts/lib/history.mjs"); process.env.PICKS_LINKS = "off"
  try {
    assert.equal(await exclusive(topic, () => fs.readFile(cut, "utf8")), String(process.pid)); assert.deepEqual((await fs.readdir(topic)).filter(n => n.startsWith(".picks-write")), [])
    await fs.writeFile(cut, ""); await fs.utimes(cut, old, old); await assert.rejects(exclusive(topic, () => {}, { wait: 60 }), /Another writer/); await fs.rm(cut)
  } finally { delete process.env.PICKS_LINKS }
})

/** One answer after the other, as an app sends them when it lets them wait for each other. */
const answer = async (seq, before, data, more = { group: true }) => {
  assert.equal((await save(seq, before, data)).status, 200)
  return (await post(port, "/picks/homepage-hero/send", { round: 1, seq, mode: "steer", stamp: (await get("/picks/homepage-hero/stamp")).data.stamp, ...more })).data
}
const one = async seq => { const { delivery, detail, sendAt } = (await get(`/picks/homepage-hero/round/1?seq=${seq}`)).data; return sendAt ? [delivery, detail, sendAt] : delivery }
const three = async () => {
  const file = path.join(topic, "questions.json"), set = JSON.parse(await fs.readFile(file, "utf8")), q = set.questions.find(q => q.id === "opening")
  set.questions = [q, { ...q, id: "second", title: "Second?" }, { ...q, id: "third", title: "Third?" }, { id: "publish", kind: "go", title: "Publish?", for: "Put the page online.", round: 1 }]; set.waiting = []; set.noteFields = []
  await fs.writeFile(file, JSON.stringify(set))
}
const idle = async () => sandbox.live({ claude: [{ ...shop, status: "idle" }], history: await history() })

test("PD-34 answers that may wait for each other arrive in one message, two minutes after the first, and each has its own receipt and reply", async () => {
  await three(); await connect(); await idle()
  assert.equal((await get("/picks/homepage-hero/data")).data.groupsAnswers, true)
  const from = Date.now(), first = await answer(10, 0, { picks: { opening: "a" } })
  assert.deepEqual([first.delivery, first.detail], ["waiting", "grouping"])
  assert.ok(Math.abs(Date.parse(first.sendAt) - from - 120_000) < 20_000, first.sendAt)
  const second = await answer(11, 10, { picks: { opening: "a", second: "b" }, notes: { second: "Warmer." } })
  assert.equal(second.sendAt, first.sendAt, "a later one doesn't move the time")
  assert.deepEqual(await one(10), ["waiting", "grouping", first.sendAt]); assert.deepEqual(await one(11), ["waiting", "grouping", first.sendAt])
  assert.deepEqual((await get("/picks/homepage-hero/stamp")).data.recipient.sendAt, first.sendAt)
  assert.deepEqual(hook(ME), {}, "no hook takes it early")
  await sweep(60_000); assert.equal((await told()).length, 0)
  assert.match((await run(mine, root, "record", "homepage-hero", "--seq=10")).stderr, /still answering.*Wait for that message/)
  await sweep(121_000)
  const calls = await told(); assert.equal(calls.length, 1)
  assert.match(JSON.stringify(calls[0]), /revision 11, in .*--seq=11 .*brings 2 answers\. New in each: revision 10: opening; revision 11: second\. /)
  assert.doesNotMatch(JSON.stringify(calls[0]), /Warmer/)
  assert.match(JSON.stringify(calls[0]), /This round still has 2 open questions: third, publish\. Start on what is answered, unless it depends on an open one\./)
  assert.equal(await one(10), "sent"); assert.equal(await one(11), "sent")
  await sweep(300_000); assert.equal((await told()).length, 1, "and only once")
  const done = await run(mine, root, "record", "homepage-hero", "--seq=11"); assert.equal(done.code, 0, done.stderr)
  assert.equal(await one(10), "recorded"); assert.equal(await one(11), "recorded")
  for (const seq of [10, 11]) assert.equal((await words(`reply homepage-hero --seq=${seq}`, `Words for ${seq}.`)).code, 0)
  for (const seq of [10, 11]) assert.equal((await get(`/picks/homepage-hero/round/1?seq=${seq}`)).data.received.reply.text, `Words for ${seq}.`)
})

test("PD-35 the last open question, a yes to a step or an ordinary send takes along what waits, and today's apps send at once", async () => {
  await three(); await connect(); await idle()
  assert.deepEqual(await answer(10, 0, { picks: { opening: "a" } }, {}), { delivery: "sent" }, "without asking for it, nothing waits")
  assert.equal((await answer(11, 10, { picks: { opening: "a", second: "b" } })).detail, "grouping")
  assert.deepEqual(await answer(12, 11, { picks: { opening: "b", second: "b" } }, {}), { delivery: "sent" })
  assert.match(JSON.stringify((await told()).at(-1)), /revision 11: second; revision 12: opening/)
  assert.equal(await one(11), "sent")
  assert.equal((await answer(13, 12, { picks: { opening: "b", second: "b" }, notes: { opening: "Yes" } })).detail, "grouping")
  assert.deepEqual(await answer(14, 13, { picks: { opening: "b", second: "b", publish: "go" }, notes: { opening: "Yes" } }), { delivery: "sent" }, "a yes to a step never waits")
  assert.match((await told()).at(-1).message, /still has 1 open question: third\./)
  assert.equal((await told()).length, 3)
  assert.deepEqual(await answer(15, 14, { picks: { opening: "b", second: "b", third: "a", publish: "go" }, notes: { opening: "Yes" } }), { delivery: "sent" }, "nothing is open any more")
  assert.match((await told()).at(-1).message, /Nothing is open any more\. /)
  assert.equal((await told()).length, 4); await sweep(400_000); assert.equal((await told()).length, 4)
})

test("PD-36 asking again changes nothing, sending it now sends it once, and a new round doesn't keep the old one's answers waiting", async () => {
  await three(); await connect(); await idle()
  const { sendAt } = await answer(10, 0, { picks: { opening: "a" } })
  const again = async more => (await post(port, "/picks/homepage-hero/send", { round: 1, seq: 10, mode: "steer", stamp: (await get("/picks/homepage-hero/stamp")).data.stamp, ...more })).data
  assert.deepEqual(await again({ group: true }), { delivery: "waiting", detail: "grouping", sendAt }); assert.equal((await told()).length, 0)
  const both = await Promise.all([again(), again()]); assert.ok(both.every(r => r.delivery === "sent" || r.delivery === "waiting"), JSON.stringify(both))
  await sweep(400_000); assert.equal((await told()).length, 1); assert.equal(await one(10), "sent")
  await answer(11, 10, { picks: { opening: "a", second: "a" } })
  const file = path.join(topic, "questions.json"), set = JSON.parse(await fs.readFile(file, "utf8")); await fs.writeFile(file, JSON.stringify({ ...set, round: 2 }))
  await sweep(); assert.equal((await told()).length, 2)
})

test("PD-37 what waits outlasts a stopped server, wherever it stopped, and nothing is lost or told twice", async () => {
  await three(); await connect(); await idle()
  await answer(10, 0, { picks: { opening: "a" } }); await answer(11, 10, { picks: { opening: "a", second: "b" } }); await answer(12, 11, { picks: { opening: "b", second: "b" } })
  // As if it stopped while it put them together: the newest names all, and the first has let go of its own.
  const state = path.join(loadProject(root).state), groups = path.join(state, "grouping"), newest = path.join(groups, "1.12.homepage-hero.json"), note = JSON.parse(await fs.readFile(newest, "utf8"))
  const about = await Promise.all([10, 11, 12].map(async seq => JSON.parse(await fs.readFile(path.join(groups, `1.${seq}.homepage-hero.json`), "utf8")).brings[0]))
  await fs.writeFile(newest, JSON.stringify({ ...note, brings: about })); await fs.writeFile(path.join(state, "requests/homepage-hero/1/10.with.json"), JSON.stringify({ seq: 12 })); await fs.unlink(path.join(groups, "1.10.homepage-hero.json"))
  assert.equal((await one(10))[1], "grouping")
  server.close(); server = await startServer(loadProject(root), { quiet: true, port: 0 }); port = server.port
  // One more arrives after it, so the newest is another one.
  await answer(13, 12, { picks: { opening: "b", second: "b" }, notes: { second: "And this" } })
  await sweep(121_000)
  assert.equal((await told()).length, 1)
  assert.match(JSON.stringify((await told())[0]), /brings 4 answers. New in each: revision 10: opening; revision 11: second; revision 12: opening; revision 13: second/)
  for (const seq of [10, 11, 12, 13]) assert.equal(await one(seq), "sent", String(seq))
  assert.deepEqual(await fs.readdir(groups), [])
})

test("PD-38 a busy conversation gets them at its next step, and one that read them early is never told again", async () => {
  await installSkill(); await three(); await connect(); await sandbox.live({ claude: [{ ...shop, status: "busy" }] })
  await answer(10, 0, { picks: { opening: "a" } }); await answer(11, 10, { picks: { opening: "a", second: "b" } })
  await sweep(121_000); assert.equal(await one(10), "waiting"); assert.equal(await one(11), "waiting")
  assert.match(hook(ME).hookSpecificOutput.additionalContext, /brings 2 answers/); assert.equal(await one(10), "steered")
  await answer(12, 11, { picks: { opening: "b", second: "b" } }); await answer(13, 12, { picks: { opening: "b", second: "a" } })
  assert.equal((await run(mine, root, "record", "homepage-hero", "--seq=13")).code, 0)
  for (const seq of [12, 13]) assert.equal(await one(seq), "recorded", String(seq))
  for (const seq of [10, 11]) assert.equal(await one(seq), "steered", "an older message nobody recorded stays as it was")
  await sweep(400_000); assert.deepEqual(hook(ME), {}); assert.equal((await told()).length, 0)
})

test("PD-39 a comment that keeps its question open is named in the message, also when a newer answer no longer has it", async () => {
  await three(); await connect(); await idle()
  await save(10, 0, { notes: { opening: "What about green?" }, keepOpen: ["opening"] })
  const stamp = async () => (await get("/picks/homepage-hero/stamp")).data.stamp, go = async seq => (await post(port, "/picks/homepage-hero/send", { round: 1, seq, mode: "steer", group: true, stamp: await stamp() })).data
  assert.equal((await go(10)).detail, "grouping")
  assert.equal((await answer(11, 10, { picks: { second: "b" } })).detail, "grouping")
  await sweep(121_000)
  const [{ message }] = await told()
  assert.match(message, /revision 10: opening; revision 11: second\. /); assert.match(message, /wrote on "opening" is only a comment\. Reply to it, and keep the question open/); assert.match(message, /open questions: opening, third, publish\./); assert.doesNotMatch(message, /green/)
  const { answers } = JSON.parse(await fs.readFile(/complete submission in (.+?\.json)\./.exec(message)[1], "utf8"))
  assert.match(JSON.stringify(answers.said), /What about green/, "and its words are in the submission it names")
  assert.equal((await run(mine, root, "record", "homepage-hero", "--seq=11")).code, 0); assert.equal(await one(10), "recorded")
})

test("PD-40 a waiting file that can't be read holds up nothing: it goes at once with the next answer, or by itself", async () => {
  await three(); await connect(); await idle()
  const groups = path.join(loadProject(root).state, "grouping"), halve = seq => fs.writeFile(path.join(groups, `1.${seq}.homepage-hero.json`), "{ half"), count = async () => (await told()).length
  const two = async at => { await answer(at, at - 1 || 0, { picks: { opening: "a" }, notes: { opening: `At ${at}` } }); await answer(at + 1, at, { picks: { opening: "a", second: "b" }, notes: { second: `At ${at}` } }) }
  let at = 1, sent = 0
  for (const damaged of [0, 1]) for (const more of [{}, { group: true }]) {
    await two(at); await halve(at + damaged)
    assert.equal((await get("/picks/homepage-hero/data")).status, 200)
    assert.deepEqual(await answer(at + 2, at + 1, { picks: { opening: "b", second: "b" }, notes: { opening: `Now ${at}` } }, more), { delivery: "sent" }, JSON.stringify([damaged, more]))
    assert.equal(await count(), ++sent)
    assert.match((await told()).at(-1).message, new RegExp(`brings 3 answers.*revision ${at + damaged}: read it to see`))
    for (const seq of [at, at + 1, at + 2]) assert.equal(await one(seq), "sent", String(seq))
    at += 3
  }
  // Nobody answers anything more.
  await two(at); await halve(at + 1); await sweep(); assert.equal(await count(), ++sent); assert.equal(await one(at), "sent"); assert.equal(await one(at + 1), "sent")
  at += 2
  // It stopped right after the newest one took over what the damaged one brings.
  await two(at); const newest = path.join(groups, `1.${at + 1}.homepage-hero.json`), note = JSON.parse(await fs.readFile(newest, "utf8"))
  await fs.writeFile(newest, JSON.stringify({ ...note, brings: [{ seq: at, about: null }, { ...note.brings[0], kept: ["third"] }] })); await fs.writeFile(path.join(loadProject(root).state, `requests/homepage-hero/1/${at}.with.json`), JSON.stringify({ seq: at + 1 })); await fs.unlink(path.join(groups, `1.${at}.homepage-hero.json`))
  await sweep(121_000); assert.equal(await count(), ++sent)
  assert.match((await told()).at(-1).message, new RegExp(`brings 2 answers\\. New in each: revision ${at}: read it to see; revision ${at + 1}: .*"third" is only a comment`))
  await sweep(400_000); assert.equal(await count(), sent); assert.deepEqual(await fs.readdir(groups), [])
})

test("PD-41 Not yet is no yes, and a comment on something answered since is still replied to", async () => {
  await three(); await connect(); await idle()
  await save(10, 0, { notes: { opening: "What about green?" }, keepOpen: ["opening"] })
  assert.equal((await post(port, "/picks/homepage-hero/send", { round: 1, seq: 10, mode: "steer", group: true, stamp: (await get("/picks/homepage-hero/stamp")).data.stamp })).data.detail, "grouping")
  assert.equal((await answer(11, 10, { picks: { opening: "a", publish: "notyet" } })).detail, "grouping", "Not yet can wait")
  await sweep(121_000); const [{ message }] = await told()
  assert.doesNotMatch(message, /keep the question open/); assert.match(message, /Before they answered "opening", they also sent a comment on it, which is under "said"/)
})

const receipts = async seq => ((await get(`/picks/homepage-hero/round/1?seq=${seq}`)).data.questionReceipts ?? []).map(({ questionId, received }) => [questionId, received.seq, received.reply?.text ?? null])
const recorded = async (seq, text) => { assert.equal((await run(mine, root, "record", "homepage-hero", `--seq=${seq}`)).code, 0); if (text) assert.equal((await words(`reply homepage-hero --seq=${seq}`, text)).code, 0) }

test("PD-42 the clock can jump while a message is on its way, and it's still sent once", async () => {
  await connect(); await sandbox.live({ claude: [{ ...shop, status: "idle" }], history: await history(), pause: 2500 })
  await save(10, 0, { picks: { opening: "a" } })
  const sending = send(10), pending = path.join(loadProject(root).state, "requests/homepage-hero/1/10.pending")
  for (let i = 0; i < 200 && !await exists(pending); i++) await new Promise(done => setTimeout(done, 10))
  const old = new Date(Date.now() - 600_000); await new Promise(done => setTimeout(done, 300)); await fs.utimes(pending, old, old)
  await server.pages.delivery.sweep(Date.now() + 200_000); assert.equal(await state(), "waiting", "nor does a look at the page take it"); await server.pages.delivery.sweep(Date.now() + 240_000)
  assert.equal((await sending).data.delivery, "sent"); await server.pages.delivery.settled(); await sweep(500_000)
  assert.equal((await told()).length, 1)
})

test("PD-43 a claim a stopped server left is found by itself, has its minute of doubt, and goes once", async () => {
  await connect(); await idle(); await save(10, 0, { picks: { opening: "a" } }); await sandbox.live({ claude: [{ ...shop, status: "busy" }], history: await history() }); await send(10)
  // It stopped right after it took the message from the inbox.
  const inbox = path.join(sandbox.home, ".metamodern/picks/inbox"), [name] = await fs.readdir(inbox), pending = path.join(loadProject(root).state, "requests/homepage-hero/1/10.pending")
  await fs.rename(path.join(inbox, name), pending); await idle()
  await sweep(); assert.equal(await exists(pending), true, "one that may be on its way is left alone")
  const old = new Date(Date.now() - 200_000); await fs.utimes(pending, old, old); await sweep(31_000)
  assert.equal(await exists(pending), false); assert.equal((await told()).length, 0, "it gets its minute first")
  await sweep(95_000); await sweep(130_000); assert.equal((await told()).length, 1); assert.equal(await one(10), "sent")
  await sweep(500_000); assert.equal((await told()).length, 1)
})

test("PD-44 a reply shows with the one question its send was about, and with none when it could be about several", async () => {
  await three(); await connect(); await idle()
  await answer(10, 0, { picks: { opening: "a" } }, {}); await recorded(10, "Opening it is."); await answer(11, 10, { picks: { opening: "a", second: "b" } }, {}); await recorded(11, "And second.")
  assert.deepEqual(await receipts(11), [["opening", 10, "Opening it is."], ["second", 11, "And second."]]); assert.deepEqual(await receipts(10), [["opening", 10, "Opening it is."]])
  await answer(12, 11, { picks: { opening: "b", second: "b", third: "a" } }, {}); await recorded(12, "Both.")
  assert.deepEqual(await receipts(12), [["second", 11, "And second."]], "the older one on opening isn't shown in its place")
  await answer(13, 12, { picks: { opening: "b", third: "a" } }, {}); await recorded(13, "Gone."); assert.deepEqual(await receipts(13), [], "nor for one taken back")
  // A send from before they said what they were about.
  const file = path.join(loadProject(root).state, "requests/homepage-hero/1/13.json"), { about, ...old } = JSON.parse(await fs.readFile(file, "utf8")); assert.deepEqual(about, ["second"]); await fs.writeFile(file, JSON.stringify(old))
  await answer(14, 13, { picks: { opening: "b", third: "a" }, notes: { second: "Hm" } }, {}); assert.deepEqual(await receipts(14), [], "not recorded yet"); await recorded(14)
  assert.deepEqual(await receipts(14), [["second", 14, null]]); assert.equal("questionReceipts" in (await get("/picks/homepage-hero/round/1?seq=13")).data, false)
  // "Not what I meant" beside an answer, also on something with the same name as the question. The reply may be about that.
  const set = JSON.parse(await fs.readFile(path.join(topic, "questions.json"), "utf8")); await fs.writeFile(path.join(topic, "questions.json"), JSON.stringify({ ...set, heard: [{ id: "h1", said: "Blue", did: "Made it blue" }, { id: "third", said: "Big", did: "Made it big" }] }))
  const aboutOf = async seq => JSON.parse(await fs.readFile(path.join(loadProject(root).state, `requests/homepage-hero/1/${seq}.json`), "utf8")).about
  await answer(20, 14, { picks: { opening: "b", third: "b" }, notes: { second: "Hm" }, notWhatIMeant: ["h1"] }, {}); await recorded(20, "Not blue then."); assert.deepEqual([await aboutOf(20), await receipts(20)], [["third", "heard:h1"], [["second", 14, null]]])
  await answer(21, 20, { picks: { opening: "b", third: "a" }, notes: { second: "Hm" }, notWhatIMeant: ["h1", "third"] }, {}); await recorded(21, "Smaller."); assert.deepEqual([await aboutOf(21), await receipts(21)], [["third", "heard:third"], [["second", 14, null]]])
  await answer(22, 21, { picks: { opening: "b", third: "a" }, notes: { second: "Hm" }, notWhatIMeant: ["h1"] }, {}); await recorded(22, "Fine then."); assert.deepEqual([await aboutOf(22), await receipts(22)], [["heard:third"], [["second", 14, null]]], "a correction alone is never the question's")
  // Other settings of a prototype are another answer, also with the same pick.
  const now = JSON.parse(await fs.readFile(path.join(topic, "questions.json"), "utf8")), tried = bounce => ({ third: { hash: "x", choices: { a: { knobs: { bounce } } } } }), said = { picks: { opening: "b", third: "a" }, notes: { second: "Hm" }, notWhatIMeant: ["h1"] }
  for (const [seq, more] of [[30, { tried: tried(0.35) }], [31, { tried: tried(0.5), picks: { ...said.picks, opening: "a" } }]]) await server.pages.delivery.deliver("homepage-hero", now, { ...said, ...more, seq }, "steer")
  assert.deepEqual([await aboutOf(30), await aboutOf(31)], [["third"], ["opening", "third"]])
})

test("PD-45 comments on one question each keep their own receipt, also in a group", async () => {
  await three(); await connect(); await idle(); const stamp = async () => (await get("/picks/homepage-hero/stamp")).data.stamp
  for (const [seq, before, text] of [[10, 0, "Green?"], [11, 10, "Or gold?"]]) { await save(seq, before, { notes: { opening: text }, keepOpen: ["opening"] }); await post(port, "/picks/homepage-hero/send", { round: 1, seq, mode: "steer", group: true, stamp: await stamp() }) }
  await answer(12, 11, { picks: { second: "a" } }); await sweep(121_000); assert.equal((await told()).length, 1); await recorded(12, "Second."); for (const seq of [10, 11]) await words(`reply homepage-hero --seq=${seq}`, `On ${seq}.`)
  assert.deepEqual(await receipts(12), [["opening", 10, "On 10."], ["opening", 11, "On 11."], ["second", 12, "Second."]])
  // In the next round, a comment on a question from before, and then an answer to a new one.
  const file = path.join(topic, "questions.json"), set = JSON.parse(await fs.readFile(file, "utf8")); await fs.writeFile(file, JSON.stringify({ ...set, round: 2, questions: [...set.questions, { ...set.questions[0], id: "fresh", round: 2 }] })); await connect()
  for (const [seq, before, data] of [[20, 0, { notes: { third: "Smaller?" }, keepOpen: ["third"] }], [21, 20, { picks: { fresh: "a" } }]]) { assert.equal((await post(port, "/picks/homepage-hero/answers", { round: 2, expectedSeq: before, seq, ...data })).status, 200); await post(port, "/picks/homepage-hero/send", { round: 2, seq, mode: "steer", stamp: await stamp() }); await recorded(seq, `On ${seq}.`) }
  assert.deepEqual((await get("/picks/homepage-hero/round/2?seq=21")).data.questionReceipts.map(r => [r.questionId, r.received.reply.text]), [["fresh", "On 21."], ["third", "On 20."]])
})

test("PD-46 None asks for new ones in Picks' words, once, and a round that is over calls nothing open", async () => {
  await three(); await connect(); await idle(); const last = async () => (await told()).at(-1).message, line = /They chose none of the options on "opening"\. Make new ones, and go by their comment if they wrote one\./
  await answer(10, 0, { none: ["opening"], notes: { opening: "Quieter" } }, {}); assert.match(await last(), line); assert.doesNotMatch(await last(), /Quieter/)
  await answer(11, 10, { none: ["opening"], notes: { opening: "Quieter" }, picks: { second: "a" } }, {}); assert.doesNotMatch(await last(), /none of the options/, "it's no news the second time")
  await answer(12, 11, { none: ["opening", "second"], notes: { opening: "Quieter" } }); await answer(13, 12, { none: ["opening"], notes: { opening: "Quieter" }, picks: { second: "b" } }); await sweep(121_000)
  assert.match(await last(), /brings 2 answers/); assert.doesNotMatch(await last(), /none of the options/, "they took it back before it went out")
  await save(14, 13, { none: ["opening"], notes: { opening: "Quieter", third: "Why?" }, picks: { second: "b" }, keepOpen: ["third"] }); await post(port, "/picks/homepage-hero/send", { round: 1, seq: 14, mode: "steer", group: true, stamp: (await get("/picks/homepage-hero/stamp")).data.stamp })
  await answer(15, 14, { none: ["opening"], notes: { opening: "Quieter" }, picks: { second: "b", third: "a" } })
  const file = path.join(topic, "questions.json"), set = JSON.parse(await fs.readFile(file, "utf8")); await fs.writeFile(file, JSON.stringify({ ...set, round: 2 })); await sweep()
  assert.match(await last(), /They sent a comment on "third"\. Reply to it\./); assert.doesNotMatch(await last(), /keep the question open|still has/)
  // The same when they pause the topic.
  await fs.writeFile(file, JSON.stringify(set)); await save(16, 15, { picks: { third: "a" }, notes: { second: "Hm?" }, keepOpen: ["second"] }); await post(port, "/picks/homepage-hero/send", { round: 1, seq: 16, mode: "steer", group: true, stamp: (await get("/picks/homepage-hero/stamp")).data.stamp })
  await fs.writeFile(file, JSON.stringify({ ...set, parked: "2027-01-01T00:00:00Z" })); await sweep(); assert.match(await last(), /revision 16/); assert.doesNotMatch(await last(), /keep the question open|still has/)
})

test("PD-47 an answer nobody closed is brought up once, with the next one recorded, and never one from before or still under way", async () => {
  await three(); await connect(); await idle(); const state = loadProject(root).state, file = seq => path.join(state, `requests/homepage-hero/1/${seq}.recorded.json`)
  const age = async (seq, more) => { const note = JSON.parse(await fs.readFile(file(seq), "utf8")); await fs.writeFile(file(seq), JSON.stringify({ ...note, at: new Date(Date.now() - 3 * 3_600_000), ...more })) }
  await answer(10, 0, { picks: { opening: "a" } }, {}); await recorded(10)
  const next = async () => { const f = path.join(topic, "questions.json"), set = JSON.parse(await fs.readFile(f, "utf8")); await fs.writeFile(f, JSON.stringify({ ...set, round: set.round + 1 })); await run(mine, root, "connect", "homepage-hero", "Shop homepage"); await run(mine, root, "stop") }
  const round = async (r, seq) => { assert.equal((await post(port, "/picks/homepage-hero/answers", { round: r, expectedSeq: 0, seq, picks: { opening: "b" } })).status, 200); await post(port, "/picks/homepage-hero/send", { round: r, seq, mode: "steer", stamp: (await get("/picks/homepage-hero/stamp")).data.stamp }); return (await run(mine, root, "record", "homepage-hero", `--seq=${seq}`)).stdout }
  await next(); assert.doesNotMatch(await round(2, 20), /never told/, "it may still be under way")
  await age(10); await next(); const said = await round(3, 30)
  assert.match(said, /You recorded this answer earlier and never told Sam what came of it\. This is the only reminder[^]*\n- homepage-hero, round 1, revision 10, recorded /); assert.match(said, /reply homepage-hero --seq=10 --did <<'EOF'/); assert.doesNotMatch(said, /revision 20/)
  await next(); assert.doesNotMatch(await round(4, 40), /never told/, "only once")
  for (const [r, seq, more] of [[2, 20, { closes: undefined }], [3, 30, {}]]) { const f = path.join(state, `requests/homepage-hero/${r}/${seq}.recorded.json`), note = JSON.parse(await fs.readFile(f, "utf8")); await fs.writeFile(f, JSON.stringify({ ...note, at: new Date(Date.now() - 3 * 3_600_000), ...more })) }
  assert.equal((await words("reply homepage-hero --seq=30 --did", "Done.")).code, 0)
  await next(); assert.doesNotMatch(await round(5, 50), /never told/, "not one from before Picks asked, and not one that was closed")
  // Recorded again much later, it isn't its own reminder. Two at once have a command each.
  for (const [r, seq] of [[4, 40], [5, 50]]) { const f = path.join(state, `requests/homepage-hero/${r}/${seq}.recorded.json`), note = JSON.parse(await fs.readFile(f, "utf8")); await fs.writeFile(f, JSON.stringify({ ...note, at: new Date(Date.now() - (60 - seq / 10) * 3_600_000) })) }
  const again = (await run(mine, root, "record", "homepage-hero", "--seq=50")).stdout; assert.match(again, /--seq=40 --did/); assert.doesNotMatch(again, /--seq=50 --did/)
  await fs.unlink(path.join(state, "requests/homepage-hero/4/40.reminded.json")); await next(); const both = await round(6, 60); assert.match(both, /these answers[^]*--seq=40 --did[^]*--seq=50 --did/)
})
