// VS Code terminals on Windows often start in "d:\..." while files resolve to "D:\...".
// Vitest then loads itself twice and reports "no tests", so start it from the real path.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';

const root = realpathSync.native(join(import.meta.dirname, '..'));
const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs');
const result = spawnSync(process.execPath, [vitest, 'run', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' });
process.exit(result.status ?? 1);
