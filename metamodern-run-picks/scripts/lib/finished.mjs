/** What has been finished, with a name someone can read. Git knows that a branch reached main. It forgets the title when the branch goes, so
 * the board writes it down here the first time it sees it there. `picks finished` names older work, or corrects a line. */
import path from 'node:path';
import { readJSON, writeJSON } from './home.mjs';

const KEYS = ['title', 'area', 'at', 'commit', 'topic', 'picture', 'link'];
export function finishedFor(project) {
  const file = path.join(project.state, 'finished.json'), read = async () => ({ items: {}, open: [], ...await readJSON(file, {}) });
  return {
    read,
    /** Lines for branches that reached main, and which titled branches are still open. A line someone wrote or took away is never written over. */
    async note(found, open) {
      const all = await read(), fresh = found.filter(f => !(f.id in all.items));
      if (!fresh.length && open.join() === all.open.join()) return all;
      for (const { id, ...item } of fresh) all.items[id] = item;
      await writeJSON(file, { ...all, open }); return { ...all, open };
    },
    async put(id, values) {
      const all = await read(), item = { ...all.items[id] };
      for (const key of KEYS) if (values[key] !== undefined) { if (values[key]) item[key] = values[key]; else delete item[key]; }
      if (!item.title || !item.area || !Number.isFinite(Date.parse(item.at))) throw Error('A finished line needs a --title, an --area and a day: --at 2026-01-31, or a --commit that is on main.');
      if (item.link && !/^https?:\/\//.test(item.link)) throw Error('--link starts with http:// or https://.');
      all.items[id] = { ...item, at: new Date(item.at).toISOString() }; await writeJSON(file, all);
    },
    /** Its work was taken out of main again. If it goes back in, it gets a new line with the new day. */
    async forget(id) { const all = await read(); if (all.items[id]) { delete all.items[id]; await writeJSON(file, all); } },
    async drop(id) { const all = await read(); if (!all.items[id]) throw Error(`There is no finished line named ${id}.`); all.items[id] = null; await writeJSON(file, all); },
  };
}
