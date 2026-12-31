/** Headless Chromium for the page check and the comment cut-outs. The pages themselves need no browser tooling.
 * Uses the copy this skill installed, then the canvas skill's, then the project's own Playwright. */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import path from 'node:path';

const PLAYWRIGHT = '1.62.1';
const cache = () => process.env.XDG_CACHE_HOME || path.join(homedir(), '.cache');
const own = () => path.join(cache(), 'metamodern-picks', 'browser-' + PLAYWRIGHT);

function playwright(root) {
  for (const place of places(root)) for (const name of ['playwright-core', 'playwright']) {
    try { return createRequire(path.join(place, 'package.json'))(name).chromium; } catch { /* try the next place */ }
  }
  return null;
}
function places(root) {
  const canvases = path.join(cache(), 'metamodern-canvas-tooling');
  return [own(), ...(existsSync(canvases) ? readdirSync(canvases).map(name => path.join(canvases, name)) : []), root].filter(Boolean);
}
/** Safari's engine, or null when none is installed. `install-browser` doesn't bring it. */
export async function launchSafari(root) {
  for (const place of places(root)) for (const name of ['playwright-core', 'playwright']) {
    try { return await createRequire(path.join(place, 'package.json'))(name).webkit.launch(); } catch { /* try the next place */ }
  }
  return null;
}

/** An open browser, or null when no Chromium is installed. */
export async function launch(root) {
  const chromium = playwright(root);
  if (!chromium) return null;
  try { return await chromium.launch(); } catch { /* its own build is missing, so use another one that is here */ }
  const home = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright');
  const shells = existsSync(home) ? readdirSync(home).filter(d => d.startsWith('chromium_headless_shell-')).sort().reverse() : [];
  for (const shell of shells) for (const folder of readdirSync(path.join(home, shell))) {
    const executablePath = path.join(home, shell, folder, 'chrome-headless-shell');
    if (existsSync(executablePath)) try { return await chromium.launch({ executablePath }); } catch { /* try an older one */ }
  }
  try { return await chromium.launch({ channel: 'chrome' }); } catch { return null; }
}

/** Installs Playwright and one headless Chromium, once per computer and outside every repository. */
export function installBrowser() {
  const dir = own();
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'metamodern-picks-browser', private: true, dependencies: { 'playwright-core': PLAYWRIGHT } }));
  const steps = [['npm', ['install', '--no-audit', '--no-fund']], [process.execPath, [path.join(dir, 'node_modules/playwright-core/cli.js'), 'install', '--only-shell', 'chromium']]];
  for (const [bin, args] of steps) if (spawnSync(bin, args, { cwd: dir, stdio: 'inherit' }).status !== 0) throw Error('Could not install the browser.');
  return dir;
}
export const NO_BROWSER = 'No headless Chromium here. Install it once with: picks.mjs install-browser';
