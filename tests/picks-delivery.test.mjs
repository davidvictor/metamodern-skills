import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import test, { afterEach, beforeEach } from "node:test"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { ME, OTHER, makeHome, post, request, run, SKILL } from "./picks-fixture.mjs"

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
const mark = { picture: "img/hero-a.svg", kind: "area", x: 0.1, y: 0.6, w: 0.2, h: 0.1, of: [1200, 750], text: "Make this button larger" }

test("PD-01 a busy conversation gets the submission at its next step, once, and only that conversation records it", async () => {
  await installSkill()
  const connected = await run(mine, root, "connect", "homepage-hero", "Shop homepage")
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
  await run(mine, root, "connect", "homepage-hero", "Shop homepage")
  await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "busy", pid: 1 }] })
  await save(10, 0, { picks: { opening: "b" } })
  await send(10, "queue")
  const { decision, reason } = hook(ME, "Stop")
  assert.equal(decision, "block")
  assert.match(reason, /revision 10/)
})

test("PD-03 an idle Claude Code session is told directly, and a stopped one resumes in its own folder", async () => {
  await run(mine, root, "connect", "homepage-hero", "Shop homepage")
  await sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: "idle", pid: 1 }] })
  await save(10, 0, { picks: { opening: "b" } })
  assert.deepEqual((await send(10)).data, { delivery: "sent" })
  assert.equal((await sandbox.calls())[0].told, "shop [abc123]")
  assert.deepEqual((await send(10)).data, { delivery: "sent" })
  assert.equal((await sandbox.calls()).length, 1, "a second tap sends nothing")
  await sandbox.live({})
  await save(11, 10, { picks: { opening: "c" } })
  assert.equal((await send(11)).status, 500, "a session with no history here is refused")
  const folder = path.join(sandbox.home, ".claude/projects", root.replace(/[^a-z0-9]/gi, "-"))
  await fs.mkdir(folder, { recursive: true })
  await fs.writeFile(path.join(folder, ME + ".jsonl"), JSON.stringify({ type: "summary" }) + "\n" + JSON.stringify({ cwd: root }) + "\n")
  assert.deepEqual((await send(11)).data, { delivery: "sent" })
  const last = (await sandbox.calls()).at(-1)
  assert.deepEqual([last.resumed, last.cwd], [ME, root])
  assert.match(last.message, /revision 11/)
})

test("PD-04 a start that cannot be confirmed is never sent again", async () => {
  await run(mine, root, "connect", "homepage-hero", "Shop homepage")
  const folder = path.join(sandbox.home, ".claude/projects", root.replace(/[^a-z0-9]/gi, "-"))
  await fs.mkdir(folder, { recursive: true })
  await fs.writeFile(path.join(folder, ME + ".jsonl"), JSON.stringify({ cwd: root }) + "\n")
  await sandbox.live({ silent: true })
  await save(10, 0, { picks: { opening: "b" } })
  assert.deepEqual((await send(10)).data, { delivery: "unconfirmed" })
  assert.deepEqual((await send(10)).data, { delivery: "unconfirmed" })
  assert.equal((await sandbox.calls()).length, 1)
})

test("PD-05 Codex waits for a busy steer, queues otherwise and resumes when closed", async () => {
  const codex = { ...sandbox.env, CODEX_THREAD_ID: ME }, lock = path.join(sandbox.home, ".codex/thread-writer-locks", ME + ".lock")
  await run(codex, root, "connect", "homepage-hero", "Shop homepage")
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
