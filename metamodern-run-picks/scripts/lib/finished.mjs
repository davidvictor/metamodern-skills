/** What has been finished, with a name someone can read. Git knows that a branch reached main. It forgets the title when the branch goes, so
 * the board writes it down here the first time it sees it there. `picks finished` names older work, or corrects a line. */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { exclusive } from './history.mjs';
import { readJSON, writeJSON } from './home.mjs';

const KEYS = ['title', 'area', 'at', 'commit', 'topic', 'picture', 'link'];
/** The line of a branch whose name was used before, for other work. */
export const again = (branch, hash) => `${branch}@${hash.slice(0, 8)}`;
export function finishedFor(project) {
  const file = path.join(project.state, 'finished.json'), read = async () => ({ items: {}, open: [], ...await readJSON(file, {}) });
  /** The board and a command can write at the same moment. Each reads and writes as one step, and waits a little for the other. */
  async function change(edit) {
    await mkdir(project.state, { recursive: true });
    for (let tries = 0; ; tries++) {
      try { return await exclusive(project.state, async () => { const all = await read(), next = await edit(all) ?? all; await writeJSON(file, next); return next; }); }
      catch (error) { if (tries >= 60 || !/^Another writer/.test(error.message)) throw error; await new Promise(done => setTimeout(done, 50)); }
    }
  }
  return {
    read,
    /** Lines for branches that reached main, and which titled branches are still open. A line someone wrote or took away is never written over. */
    async note(found, open) {
      const all = await read();
      if (!found.some(f => !(f.id in all.items)) && open.join() === all.open.join()) return all;
      return change(now => { for (const { id, ...item } of found) if (!(id in now.items)) now.items[id] = item; return { ...now, open }; });
    },
    put: (id, values) => change(all => {
      const item = { ...all.items[id] };
      for (const key of KEYS) if (values[key] !== undefined) { if (values[key]) item[key] = values[key]; else delete item[key]; }
      if (!item.title || !item.area || !Number.isFinite(Date.parse(item.at))) throw Error('A finished line needs a --title, an --area and a day: --at 2026-01-31, or a --commit that is on main.');
      if (item.link && !/^https?:\/\//.test(item.link)) throw Error('--link starts with http:// or https://.');
      all.items[id] = { ...item, at: new Date(item.at).toISOString() };
    }),
    /** Its work was taken out of main again. If it goes back in, it gets a new line with the new day. */
    forget: (branch, hash) => change(all => { const id = again(branch, hash) in all.items ? again(branch, hash) : branch; if (all.items[id]) delete all.items[id]; }),
    drop: id => change(all => { if (!all.items[id]) throw Error(`There is no finished line named ${id}.`); all.items[id] = null; }),
  };
}
