/** The active files hold every outstanding question and its answers. Older settled rounds live in
 * history/<round>/. Read the whole set to edit a previous pick, deliver, check or record, never for a list. */
import { closeSync, existsSync, linkSync, openSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const read = file => JSON.parse(readFileSync(file, 'utf8'));

export function historyFile(dir, round, name) {
  if (!Number.isSafeInteger(round) || round < 1) throw Error('Invalid Picks history round');
  return path.join(dir, 'history', String(round), name + '.json');
}

export function readQuestions(dir, head = read(path.join(dir, 'questions.json'))) {
  const { questionHistory, ...set } = head;
  if (!questionHistory?.length) return set;
  // Older sets can list rounds in either order or interleave them.
  const old = new Map();
  for (const { round } of questionHistory) {
    const { questions, positions } = read(historyFile(dir, round, 'questions'));
    if (questions.length !== positions.length) throw Error('Incomplete question history');
    questions.forEach((q, i) => {
      const index = positions[i];
      if (!Number.isInteger(index) || index < 0 || old.has(index)) throw Error('Invalid question history order');
      old.set(index, q);
    });
  }
  let active = 0;
  const questions = Array.from({ length: old.size + head.questions.length }, (_, i) =>
    old.has(i) ? old.get(i) : head.questions[active++]);
  if (active !== head.questions.length) throw Error('Missing active questions');
  return { ...set, questions };
}

function activeAnswers(dir) {
  try { return read(path.join(dir, 'answers.json')); }
  catch (error) {
    if (error.code === 'ENOENT') return { rounds: {} };
    throw error;
  }
}

export function readAnswers(dir, head = activeAnswers(dir)) {
  const { answerHistory, ...set } = head;
  if (!answerHistory?.length) return set;
  const rounds = { ...head.rounds };
  for (const round of answerHistory) {
    if (Object.hasOwn(rounds, round)) throw Error('Duplicate answer round ' + round);
    rounds[round] = read(historyFile(dir, round, 'answers'));
  }
  return { ...set, rounds };
}

/** The server, record and rotate must never replace the same file at once. Claim it for the short write only.
 * Whoever comes second waits: a person's answer must never fail because a command writes at that moment. Only after `wait` milliseconds does it give up.
 * A claim left by a process that has since stopped is cleared. */
export async function exclusive(dir, change, { wait = 5000 } = {}) {
  const file = path.join(dir, '.picks-write'), until = Date.now() + wait;
  while (!claim(file)) {
    if (abandoned(file)) { clear(file); if (!existsSync(file)) continue; }
    if (Date.now() >= until) throw Error('Another writer owns ' + file + '. Try again in a moment. If nothing writes there any more, delete that file.');
    await new Promise(done => setTimeout(done, 15 + Math.random() * 20));
  }
  try { return await change(); } finally { unlinkSync(file); }
}

const link = (from, to) => { if (process.env.PICKS_LINKS === 'off') throw Object.assign(Error('no links'), { code: 'ENOTSUP' }); linkSync(from, to); };
/** Whether this drive can make links. */
function links(file) {
  const one = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`, two = one + 'l';
  try { writeFileSync(one, '', { flag: 'wx', mode: 0o600 }); link(one, two); return true; } catch { return false; }
  finally { for (const f of [one, two]) try { unlinkSync(f); } catch { /* it was never made */ } }
}

/** Takes the turn, or says that someone has it. The claim appears with its owner's number already in it, so nobody can take one without for a claim that was cut off. */
function claim(file) {
  if (existsSync(file)) return false;
  const own = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`, taken = error => { if (error.code === 'EEXIST') return false; throw error; };
  writeFileSync(own, String(process.pid), { flag: 'wx', mode: 0o600 });
  try { link(own, file); return true; }
  catch (error) {
    if (error.code === 'EEXIST') return false;
    // Some drives have no links. There the number follows right after.
    try { writeFileSync(file, String(process.pid), { flag: 'wx', mode: 0o600 }); return true; } catch (late) { return taken(late); }
  } finally { unlinkSync(own); }
}

/** Takes away what a stopped process left. Only one does it at a time, and looks again first, or it could take the claim of whoever was quicker. */
function clear(file) {
  const turn = file + '.clearing';
  let fd;
  try { fd = openSync(turn, 'wx', 0o600); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    // It takes a moment, so an old one was cut off too.
    try { if (Date.now() - statSync(turn).mtimeMs > 10_000) unlinkSync(turn); } catch { /* it has just gone */ }
    return;
  }
  try { if (abandoned(file)) unlinkSync(file); } finally { closeSync(fd); unlinkSync(turn); }
}

function abandoned(file) {
  let pid;
  try {
    pid = Number(readFileSync(file, 'utf8'));
    // Only an earlier version, or a drive without links, could leave one without a number. An old one was cut off right there.
    // Without links one that is being made looks the same, so there it stays, and whoever waits says so.
    if (!pid) return Date.now() - statSync(file).mtimeMs > 10_000 && links(file);
  } catch { return false; }
  if (!Number.isInteger(pid) || pid < 1) return false;
  try { process.kill(pid, 0); return false; } catch (error) { return error.code === 'ESRCH'; }
}
