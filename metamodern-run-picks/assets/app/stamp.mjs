/** Marks the built page with a fingerprint of its source, so a test can tell when the two no longer match. */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export function fingerprint() {
  const files = readdirSync(path.join(HERE, 'src'), { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.join(e.parentPath, e.name));
  files.push(...['index.html', 'package-lock.json', 'vite.config.ts', '../../scripts/lib/rules.mjs'].map(f => path.join(HERE, f)));
  const hash = createHash('sha256');
  for (const [name, file] of files.map(f => [path.relative(HERE, f).split(path.sep).join('/'), f]).sort(([a], [b]) => (a < b ? -1 : 1))) {
    hash.update(name + '\0').update(readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).update('\0');
  }
  return hash.digest('hex');
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) writeFileSync(path.join(HERE, '../page/SOURCE'), fingerprint() + '\n');
