// The browser entry bundles with no node: modules. node test/browser-bundle.check.ts
import { build } from 'esbuild';
const r = await build({ entryPoints: ['src/browser.ts'], bundle: true, platform: 'browser', format: 'esm', write: false, external: ['@midnightntwrk/*'], logLevel: 'silent', metafile: true });
const inputs = Object.keys(r.metafile!.inputs);
const bad = inputs.filter((i) => i.startsWith('node:') || /src\/(journal\/file|lock\/owner|inflight)\.ts$/.test(i));
if (bad.length) { console.error('browser bundle pulls Node-only code:', bad); process.exit(1); }
console.log(`ok browser bundle: ${inputs.length} files, no node: modules (${(r.outputFiles[0].contents.length / 1024).toFixed(1)} KB)`);
