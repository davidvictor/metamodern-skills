// Import this first in a test that makes temporary folders. Each test file then has one of its own, and it goes when the file is done, also when a test failed.
// One that was killed can't clean up, so the next run takes it along.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const NAME = 'mm-test-', shared = tmpdir();
const runs = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };
const remove = dir => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); } catch { /* The next run tries again. */ } };
for (const name of readdirSync(shared)) { const pid = new RegExp(`^${NAME}(\\d+)-[A-Za-z0-9]{6}$`).exec(name)?.[1]; if (pid && !runs(Number(pid))) remove(path.join(shared, name)); }

const own = mkdtempSync(path.join(shared, `${NAME}${process.pid}-`));
process.env.TMPDIR = process.env.TMP = process.env.TEMP = own;
process.on('exit', () => remove(own));
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(1));
