/** Desktop pause and resume change only whether a topic counts as waiting. The work itself,
 * any unsent feedback and the record of earlier rounds stay untouched. */
import { randomUUID } from 'node:crypto';
import { lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const today = () => new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

// Most topics use one line per field. Keep their hand-formatted questions intact.
// Fall back to a JSON round trip for compact layouts and check the result either way.
function update(text, q, keys) {
  const indent = text.match(/^\{\s*?\n([ \t]*)"/)?.[1] ?? '';
  let out = text;
  for (const [name, value] of Object.entries(keys)) {
    if (value === undefined) delete q[name];
    else q[name] = value;
    const line = new RegExp('^' + indent + '"' + name + '":\\s*("[^"]*"|true|false|null)(,?)[ \\t]*\\r?\\n', 'm');
    if (value === undefined) out = out.replace(line, '');
    else {
      const row = indent + '"' + name + '": ' + JSON.stringify(value);
      if (line.test(out)) out = out.replace(line, row + '$2\n');
      else out = out.replace(/^\{[ \t]*\r?\n?/, '{\n' + row + ',\n');
    }
  }
  try { if (isDeepStrictEqual(JSON.parse(out), q)) return out; } catch { /* compact layout */ }
  const encoded = JSON.stringify(q) + '\n';
  if (!isDeepStrictEqual(JSON.parse(encoded), q)) throw new Error('Could not preserve the questions.');
  return encoded;
}

// Called inside the same queue as answer saves. A topic linked in from another project is parked there.
export async function park(file, to) {
  if (!['parked', 'back'].includes(to)) throw new Error('Unknown Picks action.');
  if ((await lstat(path.dirname(file))).isSymbolicLink() || !(await lstat(file)).isFile()) {
    throw new Error('This topic belongs to another project.');
  }
  const original = await readFile(file, 'utf8');
  const q = JSON.parse(original);
  if (!Array.isArray(q?.questions)) throw new Error('Invalid questions file.');
  const parked = 'parked' in q;
  if (parked === (to === 'parked')) return { parked: q.parked ?? null };
  const out = update(original, q, parked
    ? { parked: undefined, done: q.wasDone ?? undefined, wasDone: undefined }
    : { parked: today(), wasDone: q.done ?? null, done: true });
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, out, { flag: 'wx' });
    if (await readFile(file, 'utf8') !== original) throw new Error('This topic changed. Reload it and try again.');
    await rename(temp, file);
  } finally {
    await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; });
  }
  return { parked: q.parked ?? null };
}
