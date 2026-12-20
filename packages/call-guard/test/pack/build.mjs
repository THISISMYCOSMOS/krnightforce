// Build dist/ (JS + .d.ts) so the package runs from node_modules (Node refuses to strip types there).
// node test/pack/build.mjs   -> dist/src/*.js, dist/src/*.d.ts, dist/bin/call-guard.js (shebang kept, chmod +x)
import { execFileSync } from 'node:child_process';
import { rmSync, chmodSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
rmSync(join(root, 'dist'), { recursive: true, force: true });
const tsc = join(root, 'node_modules/.bin/tsc');
execFileSync(tsc, ['-p', join(root, 'test/pack/tsconfig.build.json')], { stdio: 'inherit', cwd: root });
const bin = join(root, 'dist/bin/call-guard.js');
if (!existsSync(bin)) throw new Error('build produced no dist/bin/call-guard.js');
chmodSync(bin, 0o755);
console.log('built dist/');
