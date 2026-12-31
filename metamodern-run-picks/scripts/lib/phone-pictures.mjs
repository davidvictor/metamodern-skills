/** Which pictures may be shown on a phone. The phone address and every list and file that answers for a phone ask here, so there is one rule:
 *   - a question of the topic names the picture, now or in an earlier round, or it is a cut-out of what was heard
 *   - it is a file in the topic's own folder, or a link into this topic's own place in the folder the person moved pictures to (`picks phone --pictures`)
 * A prototype follows it too: its file has to be in one of those places, and so does every picture inside it, which its question lists.
 * Whatever can't be checked is refused. */
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { readQuestions } from './history.mjs';
import { PLAYS, playFile } from './play.mjs';
import { PICTURE, pictureFile } from './routes.mjs';
import { picturesOf } from './rules.mjs';

const namesIn = set => new Set([...set.questions.flatMap(q => [...picturesOf(q).keys()]), ...(set.heard ?? []).map(h => h.cut)]);

/** Gives a check for one topic: the real file behind a picture, to read that one and no other, or null. The check keeps what the questions name, so
 * make a new one for every request. Where the picture leads is looked up each time. */
export function phonePictures(pictures, folders = []) {
  return ({ home, dir }) => {
    const once = make => { let kept; return () => kept ??= make(); };
    const head = once(async () => JSON.parse(await readFile(path.join(dir, 'questions.json'), 'utf8'))), now = once(async () => namesIn(await head()));
    const before = once(async () => { const set = await head(); return set.questionHistory?.length ? namesIn(readQuestions(dir, set)) : new Set(); });
    /** The real file, when it is in the topic's own folder, or in this topic's own place in the folder the person moved pictures to. */
    async function placed(file, kind) {
      const real = file && await realpath(file);
      if (!real || !kind.test(real)) return null;
      if (real === path.join(await realpath(home), path.relative(home, file))) return real;
      const folder = pictures && folders.find(f => home.startsWith(f + path.sep));
      return folder && real.startsWith(path.join(await realpath(pictures), path.relative(folder, home)) + path.sep) ? real : null;
    }
    const allow = async img => {
      try { return (await now()).has(img) || (await before()).has(img) ? await placed(pictureFile(home, img), PICTURE) : null; } catch { return null; }
    };
    /** The same for a question's prototype. Without a list of the pictures inside it, nobody knows, so it is refused. */
    allow.play = async q => {
      try {
        const list = q.play.pictures;
        if (!Array.isArray(list) || !(await Promise.all(list.map(img => placed(pictureFile(home, img), PICTURE)))).every(Boolean)) return null;
        return await placed(playFile(home, q.play), PLAYS);
      } catch { return null; }
    };
    return allow;
  };
}
