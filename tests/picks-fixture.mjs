// A throwaway project with the picks engine, plus stand-ins for Claude Code and Codex. No real conversation is ever reached.
import { execFile, execFileSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import fs from "node:fs/promises"
import http from "node:http"
import os from "node:os"
import path from "node:path"

export const SKILL = path.resolve("metamodern-run-picks")
export const CLI = path.join(SKILL, "scripts/picks.mjs")
export const ME = "11111111-2222-4333-8444-555555555555"
export const OTHER = "99999999-2222-4333-8444-555555555555"

export async function makeHome() {
  const home = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "picks-test-")))
  const env = { ...process.env, HOME: home, PICKS_HOME: path.join(home, ".metamodern/picks"), PICKS_LOG: path.join(home, "calls.log"), PICKS_STATE: path.join(home, "live.json"), CLAUDE_CONFIG_DIR: path.join(home, ".claude") }
  for (const key of ["CODEX_THREAD_ID", "CODEX_SESSION_ID", "CLAUDE_CODE_SESSION_ID", ...Object.keys(env).filter(key => key.startsWith("T3"))]) delete env[key]
  // One stand-in answers as either app. It logs each call, and live.json says which conversations are running.
  const stub = path.join(home, "app.mjs")
  await fs.writeFile(stub, `#!/usr/bin/env node
import fs from "node:fs"; import readline from "node:readline"
const args = process.argv.slice(2), live = JSON.parse(fs.readFileSync(process.env.PICKS_STATE, "utf8"))
const log = entry => fs.appendFileSync(process.env.PICKS_LOG, JSON.stringify(entry) + "\\n"), say = data => console.log(JSON.stringify(data))
// live.pause takes that long to take a message, live.slow hangs the list, live.mute drops the answer to a message, live.decline refuses it, and live.hold accepts it without showing it.
const arrive = message => live.history && !live.hold && fs.appendFileSync(live.history, JSON.stringify({ type: "queue-operation", operation: "enqueue", content: "<cross-session-message>\\n" + message }) + "\\n")
if (args[0] === "agents") live.slow ? setTimeout(() => {}, 60000) : say(live.claude ?? [])
else if (args[0] === "-p") { log({ resumed: args[2], message: args.at(-1), cwd: process.cwd() }); say({ session_id: args[2], type: "system" }); if (!live.silent) say({ session_id: args[2], type: "assistant" }) }
else if (args[0] === "exec") { log({ resumed: args[3], message: args[4] }); say({ thread_id: args[3], type: "thread.started" }); say({ type: "turn.started" }) }
else if (args[0] === "queue") log({ queued: args[2], message: args[4] })
else for await (const line of readline.createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line); if (id === undefined) continue
  const reply = result => say({ jsonrpc: "2.0", id, result }), text = data => reply({ content: [{ text: JSON.stringify(data) }] })
  if (method === "thread/read") reply({ thread: { id: params.threadId } })
  else if (method === "thread/turns/list") reply({ data: live.turns ?? [] })
  else if (method === "tools/call" && params.name === "ListAgents") text({ sections: [{ source: "peers", rows: (live.claude ?? []).map(s => ({ name: s.name, ref: "abc123", status: s.status })) }] })
  else if (method === "tools/call") {
    if (live.pause) await new Promise(done => setTimeout(done, live.pause))
    log({ told: params.arguments.to, message: params.arguments.message })
    if (live.mute) process.exit(1)
    if (live.decline) text({ success: false, message: "Too many messages to this session just now" })
    else { arrive(params.arguments.message); text({ success: true }) }
  }
  else reply({})
}
`, { mode: 0o755 })
  env.PICKS_CLAUDE = env.PICKS_CODEX = stub
  // A stand-in for T3 Code's command. t3.json holds its threads, and without it T3 isn't running. A busy thread's queue doesn't show, as in T3.
  const t3 = path.join(home, "t3.mjs"), threads = path.join(home, "t3.json")
  await fs.writeFile(t3, `#!/usr/bin/env node
import fs from "node:fs"
const file = ${JSON.stringify(threads)}, stop = words => { console.error(words); process.exit(1) }
if (!fs.existsSync(file)) stop("No running T3 Code server uses /home/.t3. Start T3 Code, then retry.")
const all = JSON.parse(fs.readFileSync(file, "utf8")), args = process.argv.slice(2), id = args[1] === "show" ? args.at(-1) : args.at(-2), thread = all[id]
if (process.env.T3CODE_THREAD_ID) stop("this would speak for another thread")
if (!thread) stop("Thread " + id + " is no longer available. Thread ids belong to one environment.")
const { said = [], ran = true, busy = false, asking = 0, queue = [], archived = false } = thread
if (args[1] === "show") console.log(JSON.stringify({ thread: { threadId: id, status: busy ? "running" : "idle", activeRunId: busy ? "run" : null, latestRunId: ran ? "run" : null, itemCount: said.length, pendingRequestCount: asking, archived }, messages: said.slice(said.length - Number(args[args.indexOf("--messages") + 1])).map(text => ({ role: "user", text })) }))
else {
  if (archived || thread.shut) stop("Thread " + id + " is archived and cannot receive messages.")
  if (thread.lose) stop("Could not reach the T3 Code server at http://127.0.0.1:1. fetch failed")
  thread[busy ? "queue" : "said"] = [...(busy ? queue : said), args.at(-1)]; thread.ran = true
  fs.writeFileSync(file, JSON.stringify(all)); fs.appendFileSync(process.env.PICKS_LOG, JSON.stringify({ t3: id, message: args.at(-1) }) + "\\n")
  if (thread.mute) stop("Could not reach the T3 Code server at http://127.0.0.1:1. fetch failed")
  console.log(JSON.stringify({ threadId: id, delivery: busy ? "queued" : "started" }))
}
`, { mode: 0o755 })
  env.PICKS_T3 = env.PICKS_LAUNCHCTL = "off"
  await fs.writeFile(env.PICKS_STATE, "{}")
  return { home, env, t3: { command: t3, set: all => (all ? fs.writeFile(threads, JSON.stringify(all)) : fs.rm(threads, { force: true })), get: async id => JSON.parse(await fs.readFile(threads, "utf8"))[id] }, live: state => fs.writeFile(env.PICKS_STATE, JSON.stringify(state)),
    calls: async () => (await fs.readFile(env.PICKS_LOG, "utf8").catch(() => "")).split("\n").filter(Boolean).map(line => JSON.parse(line)) }
}

/** A real font for the tests: the one the built page carries. */
export const fontData = async () => {
  const folder = path.join(SKILL, "assets/page/assets"), name = (await fs.readdir(folder)).find(file => /^figtree-latin-wght.*\.woff2$/.test(file))
  return fs.readFile(path.join(folder, name))
}

// A test that fails or is cut off before its stop would leave a server running for good. Each one a command started ends with the tests.
const servers = new Set()
function noteServers({ PICKS_HOME }) {
  const all = path.join(PICKS_HOME ?? "", "projects")
  try { for (const name of readdirSync(all)) try { servers.add(JSON.parse(readFileSync(path.join(all, name, "server.json"), "utf8")).pid) } catch { /* none here */ } } catch { /* nothing started */ }
}
process.on("exit", () => { for (const pid of servers) try { if (pid !== process.pid && execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }).includes(CLI + " serve")) process.kill(pid) } catch { /* it has ended */ } })
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => process.exit(1))

export function run(env, cwd, ...args) {
  return new Promise(done => execFile(process.execPath, [CLI, ...args], { cwd, env }, (error, stdout, stderr) => (noteServers(env), done)({ code: error?.code ?? 0, stdout, stderr })))
}

/** Raw HTTP, so a test can send any Host or Origin. */
export function request(port, route, { method = "GET", headers = {}, body } = {}) {
  return new Promise((done, fail) => {
    const req = http.request({ host: "127.0.0.1", port, path: route, method, headers }, res => {
      const parts = []
      res.on("data", part => parts.push(part)).on("end", () => {
        const text = Buffer.concat(parts).toString()
        let data; try { data = JSON.parse(text) } catch { /* not JSON */ }
        done({ status: res.statusCode, headers: res.headers, text, data })
      })
    })
    req.on("error", fail)
    req.end(body)
  })
}
export const post = (port, route, data, headers = {}) => request(port, route, { method: "POST", body: JSON.stringify(data),
  headers: { "content-type": "application/json", host: `localhost:${port}`, origin: `http://localhost:${port}`, ...headers } })
