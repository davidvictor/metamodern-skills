/** One short, dated decision log for the project, newest first. Each round has one entry, and recording it again updates that entry. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { exclusive } from './history.mjs';

const MARK = /^<!-- picks:(\S+) r(\d+) s(\d+) -->$/m;
const START = /(?=^<!-- picks:\S+ r\d+ s\d+ -->$)/m;

export async function logDecision(project, { id, round, seq, title, lines, record }) {
  const file = project.log;
  mkdirSync(path.dirname(file), { recursive: true });
  return exclusive(path.dirname(file), () => {
    const text = existsSync(file) ? readFileSync(file, 'utf8')
      : `# Decisions\n\nWhat ${project.person} picked, newest first. Each entry links to its full record. A pick sets direction. It doesn't approve a release.\n`;
    const [head, ...entries] = text.split(START);
    const at = entries.findIndex(entry => { const [, topic, r] = MARK.exec(entry) ?? []; return topic === id && Number(r) === round; });
    if (at > -1 && Number(MARK.exec(entries[at])[3]) === seq) return 'already';
    const date = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    const entry = [`<!-- picks:${id} r${round} s${seq} -->`, `## ${date} · ${title}, round ${round}`, '', ...lines, '',
      `[Full record](${path.relative(path.dirname(file), record).split(path.sep).map(encodeURIComponent).join('/')})`, '', ''].join('\n');
    if (at > -1) entries.splice(at, 1);
    entries.unshift(entry);
    writeFileSync(file + '.tmp', head.trimEnd() + '\n\n' + entries.join('').trimEnd() + '\n');
    renameSync(file + '.tmp', file);
    return at > -1 ? 'updated' : 'added';
  });
}
