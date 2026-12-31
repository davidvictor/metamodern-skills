// Taps, undos, answers, replaced pictures, a busy conversation, lost replies, failed writes and restarts, in an order nobody would think of.
// However it went, the last thing the conversation heard about each thing has to be what the person last said, or the page says it isn't sure.
// PICKS_SEEDS="1,2,3" and PICKS_STEPS=200 run more of it. A failure names its seed and what happened.
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import { syncBuiltinESMExports } from "node:module"
import path from "node:path"
import test from "node:test"
import { loadProject } from "../metamodern-run-picks/scripts/lib/project.mjs"
import { startServer } from "../metamodern-run-picks/scripts/lib/server.mjs"
import { ME, makeHome, post, request, run } from "./picks-fixture.mjs"

const seeds = (process.env.PICKS_SEEDS ?? "22,111,157").split(",").map(Number), STEPS = Number(process.env.PICKS_STEPS) || 70, NAMES = ["one", "two", "three"]
const dice = seed => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }

for (const seed of seeds) test(`PR-01 whatever happens in between, the conversation ends up knowing what they last said (seed ${seed})`, async () => {
  const roll = dice(seed), any = list => list[Math.floor(roll() * list.length)], did = [], sandbox = await makeHome(), saved = { ...process.env }, { error } = console
  const root = path.join(sandbox.home, "shop"), topic = path.join(root, "picks/sheet"), mine = { ...sandbox.env, CLAUDE_CODE_SESSION_ID: ME }
  const real = { writeFile: fs.writeFile, rename: fs.rename }; let server, port, breaks = 0, state = {}
  const live = more => { state = { ...state, ...more }; return sandbox.live({ claude: [{ sessionId: ME, name: "shop", status: state.busy ? "busy" : "idle", pid: 1 }], history, mute: state.mute }) }
  const open = async () => { server?.close(); server = await startServer(loadProject(root), { quiet: true, port: 0 }); port = server.port }
  const picture = async name => real.writeFile(path.join(topic, `img/${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><!-- ${roll()} --></svg>`)
  const data = async () => (await request(port, "/picks/sheet/data", { headers: { host: `localhost:${port}` } })).data
  const tap = async (question, to) => { const d = await data(); return (await post(port, "/picks/sheet/looked", { question, to, round: 1, print: d.looks?.[question]?.print })).status }
  // The server logs a sweep that failed and goes on with the next one.
  const beat = async later => { await new Promise(done => setTimeout(done, 3)); await server.pages.teller.beat(Date.now() + later); await server.pages.delivery.sweep(Date.now() + later).catch(() => {}); await server.pages.delivery.settled() }
  const folder = path.join(sandbox.home, ".claude/projects", root.replace(/[^a-z0-9]/gi, "-")), history = path.join(folder, ME + ".jsonl")
  // A write in Picks' private files that fails now and then stands for a full disk, and for a stop at any point.
  const flaky = name => async (...args) => { if (breaks > 0 && /requests|inbox|answers\.json/.test(String(args[0])) && roll() < 0.25) { breaks--; did.push("failed " + name + " " + path.basename(String(args[0]))); throw Object.assign(Error("No space"), { code: "ENOSPC" }) } return real[name](...args) }
  try {
    await fs.mkdir(path.join(topic, "img"), { recursive: true }); await fs.mkdir(folder, { recursive: true })
    await run(sandbox.env, root, "init", "--person", "Sam", "--name", "Shop")
    Object.assign(process.env, sandbox.env, { PICKS_LOOK_HOLD: "1" })
    await real.writeFile(history, JSON.stringify({ cwd: root }) + "\n")
    for (const name of NAMES) await picture(name)
    await real.writeFile(path.join(topic, "questions.json"), JSON.stringify({ title: "The sheet", round: 1, waiting: [], questions: NAMES.map(id => ({ id, round: 1, kind: "look", title: id, pictures: [{ img: `img/${id}.svg` }] })).concat({ id: "color", round: 1, kind: "one", title: "Color", options: [{ v: "a", name: "Red" }, { v: "b", name: "Blue" }] }) }))
    await live(); await run(mine, root, "connect", "sheet", "Sheet"); await run(mine, root, "stop"); await open()
    console.error = () => {}; fs.writeFile = flaky("writeFile"); fs.rename = flaky("rename"); syncBuiltinESMExports()
    for (let i = 0; i < STEPS; i++) {
      const name = any(NAMES), what = any(["good", "good", "good", "back", "back", "again", "answer", "picture", "beat", "beat", "beat", "busy", "mute", "break", "restart"])
      if (["good", "back", "again"].includes(what)) did.push(`${what} ${name} ${await tap(name, what)}`)
      else {
        did.push(what === "picture" ? what + " " + name : what)
        if (what === "picture") await picture(name)
        if (what === "answer") {
          const d = await data(), before = d.answers.rounds?.[1]?.seq ?? 0, prints = Object.fromEntries(Object.entries(d.looks).map(([id, l]) => [id, l.print]))
          await post(port, "/picks/sheet/answers", { round: 1, expectedSeq: before, seq: before + 1, picks: { color: any(["a", "b"]) } })
          did.push("sent " + (await post(port, "/picks/sheet/send", { round: 1, seq: before + 1, stamp: d.stamp, mode: "steer", prints })).status)
        }
        if (what === "beat") await beat(any([0, 5000, 60_000]))
        if (what === "busy") await live({ busy: !state.busy }); if (what === "mute") await live({ mute: !state.mute })
        if (what === "break") breaks = 2
        if (what === "restart") await open()
      }
    }
    // Everything calms down, and whatever was cut off is old enough to be looked into.
    did.push("calm"); breaks = 0; await live({ busy: false, mute: false }); await open()
    const requests = path.join(loadProject(root).state, "requests/sheet/1"), old = new Date(Date.now() - 600_000)
    for (let i = 0; i < 6; i++) { for (const file of await fs.readdir(requests)) if (/\.pending$/.test(file)) await fs.utimes(path.join(requests, file), old, old); await beat(120_000 * (i + 1)) }
    // Where the page says it isn't sure, one tap on Check has to settle it.
    for (const name of NAMES) if ((await data()).looks[name].telling === "unconfirmed") { did.push(`check ${name} ${await tap(name, "again")}`); await beat(1_000_000) }
    const heard = {}, { looks } = await data(), marks = JSON.parse(await fs.readFile(path.join(topic, "answers.json"), "utf8").catch(() => "{}")).looked ?? {}
    for (const { message } of (await sandbox.calls()).filter(c => c.told && /looked at finished work/.test(c.message))) {
      const good = /Looks good: (.*?)\. That is about/.exec(message)?.[1] ?? "", back = /"Looks good" back: (.*?)\. This is only/.exec(message)?.[1] ?? ""
      for (const name of NAMES) { if (good.includes(`"${name}"`)) heard[name] = "good"; if (back.includes(`"${name}"`)) heard[name] = "back" }
    }
    const kept = JSON.parse(await fs.readFile(path.join(requests, "looks.json"), "utf8").catch(() => "{}")), files = (await fs.readdir(requests)).filter(f => /^\d/.test(f))
    const story = `seed ${seed}\n${did.join("\n")}\nheard ${JSON.stringify(heard)}\nmarks ${JSON.stringify(marks)}\ntold ${JSON.stringify(kept.told)}, due ${kept.due}\n${(kept.sends ?? []).map(s => `${s.seq} good ${s.good} back ${s.back}: ${files.filter(f => f.startsWith(s.seq)).map(f => f.slice(17))}`).join("\n")}\narrived\n${(await sandbox.calls()).filter(c => c.told && /finished/.test(c.message)).map(c => c.message.slice(c.message.indexOf("shop. ") + 6, -250)).join("\n")}`
    for (const name of NAMES) {
      // What went with an answer is no news. What they had said about it before still holds.
      if (marks[name]?.how === "answered") { if (marks[name].was?.how !== "good") assert.notEqual(heard[name], "good", `${name} was taken back before the answer, and nobody heard\n${story}`); continue }
      if (looks[name].looked?.how === "good") assert.equal(heard[name], "good", `${name} looks good, and that never arrived last\n${story}`)
      else if (!marks[name] || marks[name].how === "open") assert.notEqual(heard[name], "good", `${name} was taken back, and the last news says it looks good\n${story}`)
      assert.ok(["sent", null].includes(looks[name].telling), `${name} is still ${looks[name].telling}\n${story}`)
    }
  } finally {
    Object.assign(fs, real); syncBuiltinESMExports(); console.error = error; server?.close()
    for (const key of [...Object.keys(sandbox.env), "PICKS_LOOK_HOLD"]) if (saved[key] === undefined) delete process.env[key]
    Object.assign(process.env, saved); await fs.rm(sandbox.home, { recursive: true, force: true })
  }
})
