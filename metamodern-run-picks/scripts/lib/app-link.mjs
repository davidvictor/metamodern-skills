/** An app the person answers in, beside this project's own page. Its address is private, so it is kept with the phone settings, never in the project.
 *   app.json   { "name": "…", "at": "https://…/<this project's place there>", "without": ["<a topic the app leaves out>"] }
 * The app has to use these addresses: <at>/waiting is the list, and <at>/<topic> a topic. One whose own name is a list's is at <at>/decision/<topic>.
 * It is given out only for what the person can answer there now. For anything else the page's own link stays, with the reason. */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const file = project => path.join(project.state, 'app.json');
const LISTS = ['waiting', 'decided'];

/** Whether an address is this computer's own, which leads nowhere on a phone. */
export const onlyHere = at => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(at).hostname);
/** The address as it is kept, or null. Plain http is only for this computer. */
export function appAddress(at) {
  try {
    const url = new URL(at), here = onlyHere(at);
    if ((url.protocol !== 'https:' && !(here && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash) return null;
    // An empty ? or # stays in href, and a topic after it would be lost.
    return (url.origin + url.pathname).replace(/\/+$/, '');
  } catch { return null; }
}
/** The app this project's links open, or null. A file nobody can use counts as none, so a link always comes out. */
export function app(project) {
  try {
    const { name, at, without = [] } = JSON.parse(readFileSync(file(project), 'utf8')), address = appAddress(at);
    return typeof name === 'string' && name.trim() && address ? { name: name.trim(), at: address, without: [without].flat() } : null;
  } catch { return null; }
}
export function saveApp(project, settings) {
  if (!settings) return rmSync(file(project), { force: true });
  mkdirSync(project.state, { recursive: true, mode: 0o700 });
  writeFileSync(file(project), JSON.stringify(settings, null, 2) + '\n', { mode: 0o600 });
}

/** Why a topic stays on this page, or undefined when it can be answered in the app. `row` is its row in the lists. */
function staysHere(row, person, without) {
  // One that lies outside the project, or that the app leaves out, isn't there at all, so this doesn't name the app.
  if (!row || row.outside !== false || without.includes(row.id)) return 'This topic is only on the Picks page.';
  if (row.parked) return 'This topic is parked, so this is the Picks page.';
  if (row.done || !(row.open || row.look || row.pending)) return `Nothing here waits for ${person}, so this is the Picks page, with the answers.`;
  if (row.later) return `${person} put this topic off, so this is the Picks page.`;
  if (!row.requester) return 'No conversation is connected to this round, so this is the Picks page.';
  if (row.pending) return `${person} has answers on the Picks page that aren’t sent yet, so this opens there.`;
}

/** { name, link } for the app, { why } when the page's own link is the right one, or {} without an app. `row` is left out for the list. */
export async function appLink(project, id, row) {
  const to = app(project);
  if (!to) return {};
  const why = id ? staysHere(row, project.person, to.without) : undefined;
  if (why) return { why };
  const link = to.at + '/' + (!id ? 'waiting' : (LISTS.includes(id) ? 'decision/' : '') + encodeURIComponent(id));
  try {
    const answer = await fetch(link, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
    await answer.body?.cancel();
    if (answer.status >= 400) throw Error();
  } catch { return { why: `${to.name} doesn’t answer right now, so this is the Picks page. Both save to the same place.` }; }
  return { name: to.name, link };
}
