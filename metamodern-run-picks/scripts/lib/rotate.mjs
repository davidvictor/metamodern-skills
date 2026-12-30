/** Keeps a long topic's active files small. Only earlier, fully settled rounds move to history/<round>/.
 * It never touches a draft, moves an answer to another round or changes the topic's link. */
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { exclusive, historyFile, readAnswers, readQuestions } from './history.mjs';
import { answered } from './rules.mjs';

const LIMIT = 128 * 1024;
function encode(data) {
  const text = JSON.stringify(data, null, 2) + '\n';
  return Buffer.byteLength(text) <= LIMIT ? text : JSON.stringify(data) + '\n';
}

function splitQuestions(dir, head, answers, pieces) {
  const current = head.round ?? 1;
  const rounds = new Map();
  const history = [...(head.questionHistory ?? [])];
  const old = new Set(history.map(item => item.round));
  const all = readQuestions(dir, head).questions;
  if (new Set(all.map(q => q.id)).size !== all.length) throw Error('Resolve duplicate question IDs first.');
  all.forEach((question, index) => {
    const r = question.round ?? 1;
    if (r >= current || old.has(r)) return;
    if (!rounds.has(r)) rounds.set(r, { positions: [], questions: [] });
    rounds.get(r).positions.push(index);
    rounds.get(r).questions.push(question);
  });
  for (const [round, part] of rounds) {
    // A canceled question stays here, so it can still be put back.
    const settled = q => q.replacedBy || q.kind === 'look' || Object.entries(answers.rounds).some(
      ([r, rd]) => +r >= round && +r < current && answered(q, rd));
    if (part.questions.some(q => !settled(q) || answered(q, answers.rounds[current]))) continue;
    pieces.set(historyFile(dir, round, 'questions'), part);
    history.push({ round, settled: part.questions.filter(q => !q.replacedBy).length });
    old.add(round);
  }
  return { ...head, questionHistory: history, questions: head.questions.filter(q => !old.has(q.round ?? 1)) };
}

function splitAnswers(dir, head, questions, pieces) {
  const rounds = { ...head.rounds };
  const history = [...(head.answerHistory ?? [])];
  for (const [r, rd] of Object.entries(rounds)) {
    // The active list needs every previous answer to an active question.
    if (+r >= (questions.round ?? 1) || questions.questions.some(q => answered(q, rd))) continue;
    pieces.set(historyFile(dir, +r, 'answers'), rd);
    history.push(+r);
    delete rounds[r];
  }
  return { ...head, answerHistory: history, rounds };
}

function save(file, text) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temp, text, { flag: 'wx', mode: 0o600 });
    renameSync(temp, file);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
}

function rotate(dir, apply) {
  const qFile = path.join(dir, 'questions.json'), aFile = path.join(dir, 'answers.json');
  const sources = new Map(), pieces = new Map(), heads = new Map();
  for (const file of [qFile, aFile]) {
    if (file === aFile && !existsSync(file)) continue;
    if (!lstatSync(file).isFile()) throw Error('Only this project\'s own files can rotate.');
    sources.set(file, readFileSync(file, 'utf8'));
  }
  const needs = file => Buffer.byteLength(sources.get(file) ?? '') > LIMIT;
  if (!needs(qFile) && !needs(aFile)) return console.log('No rotation needed.');
  let questions = JSON.parse(sources.get(qFile));
  const answers = readAnswers(dir);
  if (needs(qFile)) {
    questions = splitQuestions(dir, questions, answers, pieces);
    heads.set(qFile, questions);
  }
  if (needs(aFile)) heads.set(aFile, splitAnswers(dir, JSON.parse(sources.get(aFile)), questions, pieces));
  for (const [file, data] of heads) {
    const bytes = Buffer.byteLength(encode(data));
    console.log(path.basename(file), Buffer.byteLength(sources.get(file)), '→', bytes, 'bytes');
    if (bytes > LIMIT) throw Error('The open questions alone are over 128 KiB. Finish this round before adding more.');
  }
  console.log(pieces.size, 'history files.', apply ? 'Saving.' : 'Preview only. Add --write to save.');
  if (!apply) return;
  // Publish immutable history before its references. Interrupted copies can
  // be safely retried, but never replace a different existing round.
  for (const [file, data] of pieces) {
    for (const folder of [path.join(dir, 'history'), path.dirname(file)]) {
      if (!existsSync(folder)) mkdirSync(folder);
      if (!lstatSync(folder).isDirectory()) throw Error('Unexpected history directory.');
    }
    if (!existsSync(file)) save(file, encode(data));
    if (!lstatSync(file).isFile() || !isDeepStrictEqual(JSON.parse(readFileSync(file, 'utf8')), data)) throw Error('History differs at ' + file);
  }
  if (heads.has(qFile) && !isDeepStrictEqual(readQuestions(dir, questions), readQuestions(dir))) throw Error('Question order or content changed.');
  if (heads.has(aFile) && !isDeepStrictEqual(readAnswers(dir, heads.get(aFile)), answers)) throw Error('Answers changed.');
  for (const [file, before] of sources) if (readFileSync(file, 'utf8') !== before) throw Error('The topic changed during rotation.');
  for (const [file, data] of heads) save(file, encode(data));
}

export async function rotateTopic(dir, write) {
  if (!lstatSync(dir).isDirectory()) throw Error('This topic is linked from another project. Rotate it there.');
  if (write) await exclusive(dir, () => rotate(dir, true));
  else rotate(dir, false);
}
