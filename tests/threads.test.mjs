import assert from "node:assert/strict"
import { execFile, execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import test, { afterEach, beforeEach } from "node:test"

const SKILL = path.resolve("metamodern-run-threads"), CLI = path.join(SKILL, "scripts/threads.mjs")
const ME = "11111111-2222-4333-8444-555555555555", OTHER = "99999999-2222-4333-8444-555555555555"
let home, root, env
beforeEach(async () => {
  home = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "threads-test-"))); root = path.join(home, "shop")
  env = { ...process.env, HOME: home, THREADS_HOME: path.join(home, "claims"), CLAUDE_CODE_SESSION_ID: ME }
  for (const key of ["CODEX_THREAD_ID", "T3CODE_THREAD_ID"]) delete env[key]
  await fs.mkdir(path.join(root, "src/checkout/pay"), { recursive: true }); await fs.mkdir(path.join(root, "src/home"))
})
afterEach(() => fs.rm(home, { recursive: true, force: true }))
const run = (...args) => new Promise(done => execFile(process.execPath, [CLI, ...args], { cwd: root, env }, (error, stdout, stderr) => done({ code: error?.code ?? 0, stdout, stderr })))
const read = file => fs.readFile(path.join(root, file), "utf8")
const setUp = async () => { await run("init", "--person", "Sam"); await run("add", "Checkout Manager", "--owns", "src/checkout", "--about", "the cart to the receipt") }
const hook = async (id, cwd = root, file = ".claude/settings.json") => {
  const { command } = JSON.parse(await read(file)).hooks.SessionStart.at(-1).hooks[0]
  return JSON.parse(execFileSync("/bin/sh", ["-c", command], { env, encoding: "utf8", input: JSON.stringify({ session_id: id, cwd, hook_event_name: "SessionStart", source: "compact" }) }))
}

test("TH-01 init keeps what is there, and running it again changes nothing", async () => {
  await fs.writeFile(path.join(root, "AGENTS.md"), "# Shop\n\nOur own rules.\n"); await fs.writeFile(path.join(root, "CLAUDE.md"), "@AGENTS.md\n")
  await fs.mkdir(path.join(root, ".claude"))
  await fs.writeFile(path.join(root, ".claude/settings.json"), JSON.stringify({ model: "x", hooks: { SessionStart: [{ hooks: [{ type: "command", command: "echo hi" }] }] } }))
  assert.match((await run("init", "--person", "Sam", "--dry-run")).stdout, /Would change/)
  await assert.rejects(read("threads.config.json"))
  assert.equal((await run("init", "--person", "Sam")).code, 0)
  const settings = JSON.parse(await read(".claude/settings.json"))
  assert.deepEqual([settings.model, settings.hooks.SessionStart.length, settings.hooks.SessionStart[0].hooks[0].command], ["x", 2, "echo hi"])
  assert.match(await read("AGENTS.md"), /^# Shop\n\nOur own rules\.\n\n<!-- metamodern-run-threads:start -->[^]*Ask Sam only what's theirs/)
  assert.equal(await read("CLAUDE.md"), "@AGENTS.md\n")
  assert.match((await run("init")).stdout, /Everything is in place/)
  assert.match((await run("init", "--person", "Alex")).stderr, /already exists/)
})

test("TH-02 a file with two managers is found, even one folder inside another", async () => {
  await setUp()
  assert.match((await run("check")).stdout, /2 managers, and no file has two/)
  assert.match((await run("add", "Payments Manager", "--owns", "src/checkout/pay", "--about", "paying")).stdout, /Checkout Manager and Payments Manager both have src\/checkout\/pay/)
  const checked = await run("check")
  assert.equal(checked.code, 1)
  assert.match(checked.stdout, /both have src\/checkout\/pay/)
  assert.match((await run("add", "checkout manager")).stderr, /already a page/)
  assert.match((await run("add", "Out Manager", "--owns", "../secrets")).stderr, /inside the project/)
})

test("TH-03 a conversation claims one page, and nobody takes it without a handover", async () => {
  await setUp(); await run("add", "Home Manager", "--owns", "src/home", "--about", "the homepage")
  assert.match((await run("claim", "Checkout Manager")).stdout, /This conversation is Checkout Manager[^]*the cart to the receipt/)
  env.CLAUDE_CODE_SESSION_ID = OTHER
  assert.match((await run("claim", "Checkout Manager")).stderr, /Another conversation has Checkout Manager/)
  assert.equal((await run("claim", "Checkout Manager", "--replace")).code, 0)
  await run("claim", "Home Manager")
  assert.match((await run("who")).stdout, /Checkout Manager \(no conversation yet\)[^]*Home Manager · src\/home/, "one conversation is one manager")
  assert.deepEqual((await fs.readdir(path.join(root, "threads"))).sort(), ["README.md", "checkout.md", "coordinator.md", "home.md"], "claims stay out of the project")
})

test("TH-04 the hook gives a manager its page and the project's rules, and says nothing to anyone else", async () => {
  await fs.mkdir(path.join(home, ".agents/skills"), { recursive: true }); await fs.symlink(SKILL, path.join(home, ".agents/skills/metamodern-run-threads"))
  await setUp(); await run("claim", "Checkout Manager")
  await fs.appendFile(path.join(root, "threads/README.md"), "- Prices always show tax.\n")
  const { hookSpecificOutput: { hookEventName, additionalContext } } = await hook(ME)
  assert.equal(hookEventName, "SessionStart")
  assert.match(additionalContext, /You are Checkout Manager[^]*the cart to the receipt[^]*Prices always show tax/)
  assert.deepEqual(await hook(OTHER), {})
  assert.deepEqual(await hook(ME, home), {}, "nor outside the project")
  await fs.writeFile(path.join(root, "threads.config.json"), "{ broken")
  assert.deepEqual(await hook(ME), {}, "a broken file never stops a conversation")
})

test("TH-05 the project's own rules come after the base ones, and win", async () => {
  await run("init", "--person", "Sam")
  assert.doesNotMatch((await run("rules")).stdout, /# Rules of this project/)
  await fs.appendFile(path.join(root, "threads/README.md"), "- Every release waits for Sam.\n")
  assert.match((await run("rules")).stdout, /# The base rules[^]*# Rules of this project\n\nThese win\.\n\n- Every release waits for Sam/)
})

test("TH-06 in T3 Code a claim belongs to the thread, and one made before the move still holds", async () => {
  await fs.mkdir(path.join(home, ".agents/skills"), { recursive: true }); await fs.symlink(SKILL, path.join(home, ".agents/skills/metamodern-run-threads"))
  await setUp(); await run("add", "Home Manager", "--owns", "src/home", "--about", "the homepage")
  await run("claim", "Checkout Manager")
  Object.assign(env, { CLAUDE_CODE_SESSION_ID: OTHER, T3CODE_THREAD_ID: `import:claudeAgent:${ME}` })
  const said = (await hook(OTHER)).hookSpecificOutput.additionalContext
  assert.match(said, /belongs to Checkout Manager[^]*claim "Checkout Manager"/, "a new session in the imported thread")
  assert.doesNotMatch(said, /You are Checkout Manager|the cart to the receipt/, "and a separate run started in it isn't handed the page")
  assert.equal((await run("claim", "Checkout Manager")).code, 0, "no handover needed")
  assert.match((await hook(OTHER)).hookSpecificOutput.additionalContext, /You are Checkout Manager/)
  env.T3CODE_THREAD_ID = "mcp:another"; env.CLAUDE_CODE_SESSION_ID = "77777777-2222-4333-8444-555555555555"
  assert.match((await run("claim", "Checkout Manager")).stderr, /Another conversation has Checkout Manager/)
  assert.deepEqual(await hook(env.CLAUDE_CODE_SESSION_ID), {})
  assert.equal((await run("claim", "Home Manager")).code, 0)
  assert.doesNotMatch((await run("who")).stdout, /Manager \(no conversation yet\)/, "each thread keeps its own")
})

test("TH-07 Codex gets the same reminder from its own hook", async () => {
  await fs.mkdir(path.join(home, ".agents/skills"), { recursive: true }); await fs.symlink(SKILL, path.join(home, ".agents/skills/metamodern-run-threads"))
  await fs.mkdir(path.join(root, ".codex")); await fs.writeFile(path.join(root, ".codex/hooks.json"), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "echo mine" }] }], SessionStart: [{ hooks: [{ type: "command", command: "node audit.mjs --skill metamodern-run-threads" }] }] } }))
  await setUp()
  assert.equal(JSON.parse(await read(".codex/hooks.json")).hooks.Stop[0].hooks[0].command, "echo mine")
  assert.deepEqual(JSON.parse(await read(".codex/hooks.json")).hooks.SessionStart.map(g => g.hooks[0].command.slice(0, 14)), ["node audit.mjs", 'PATH="$PATH:/o'], "someone else's hook stays")
  delete env.CLAUDE_CODE_SESSION_ID; env.CODEX_THREAD_ID = ME
  await run("claim", "Checkout Manager")
  assert.match((await hook(ME, root, ".codex/hooks.json")).hookSpecificOutput.additionalContext, /You are Checkout Manager/)
})
