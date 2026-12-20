// B4: bundle page.ts for the browser with esbuild. The Midnight WASM packages (ledger-v9/v8, onchain-runtime, zkir) are
// wasm-bindgen "bundler" builds: `import * as wasm from "./x_bg.wasm"` (ESM-WASM integration), which esbuild does not
// do. The plugin turns each such import into a JS module that takes an instance made by a small loader script
// (loader.js, run before the bundle) and wires the wasm's imports to the JS modules the wasm names (read at build
// time with WebAssembly.Module.imports/exports, so the export list is static). See the comments below for why.
import { build, type Plugin } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

export async function bundle(entry: string) {
  const wasm = new Map<string, string>(); // served name -> absolute path
  const loaderSpecs: Record<string, [string, string][]> = {};
  const plugin: Plugin = {
    name: 'wasm-esm',
    setup(b) {
      // @subsquid/scale-codec (via wallet-sdk-address-format) requires Node's "assert".
      b.onResolve({ filter: /^assert$/ }, () => ({ path: 'assert', namespace: 'shim' }));
      b.onLoad({ filter: /.*/, namespace: 'shim' }, () => ({ loader: 'js', contents:
        'function assert(c, m) { if (!c) throw new Error(m || "assertion failed"); }\nassert.ok = assert; assert.equal = (a, b, m) => assert(a == b, m); assert.strictEqual = (a, b, m) => assert(a === b, m);\nmodule.exports = assert;' }));
      // The ledger's wasm-bindgen snippets do `import * as wasm from '#self'` (the package's main module), which makes a
      // cycle main -> wasm -> snippet -> main; with top-level await in the cycle, esbuild's lazy module init deadlocks.
      // The main module only re-exports <name>_bg.js, so point '#self' from a snippet straight at that file.
      b.onResolve({ filter: /^#self$/ }, (a) => {
        if (!a.importer.includes(`${path.sep}snippets${path.sep}`)) return undefined;
        let dir = path.dirname(a.importer); while (!fs.existsSync(path.join(dir, 'package.json'))) dir = path.dirname(dir);
        const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
        return { path: path.join(dir, pkg.imports['#self'].browser.replace(/\.js$/, '_bg.js')) };
      });
      b.onResolve({ filter: /\.wasm$/ }, (a) => ({ path: path.resolve(a.resolveDir, a.path), namespace: 'wasm-esm' }));
      b.onLoad({ filter: /.*/, namespace: 'wasm-esm' }, (a) => {
        const mod = new WebAssembly.Module(fs.readFileSync(a.path));
        const name = `${wasm.size}-${path.basename(a.path)}`; wasm.set(name, a.path);
        const mods = [...new Set(WebAssembly.Module.imports(mod).map((i) => i.module))];
        const lines = mods.map((m, i) => `import * as m${i} from ${JSON.stringify(path.resolve(path.dirname(a.path), m))};`);
        // No top-level await here: esbuild (0.28) awaits a TLA module's init only on some import paths (compact-runtime's
        // index.js re-exports circuit-context.js without awaiting it), so modules ran before the wasm was in. And Chrome
        // refuses synchronous compile/instantiate of a wasm over 8 MB on the main thread (ledger-v9 is 10.8 MB). So the
        // page's loader instantiates every .wasm asynchronously BEFORE importing the bundle, with stub imports that
        // forward to the real JS functions; this module plugs those in (before anything calls the wasm) and re-exports.
        const imps = WebAssembly.Module.imports(mod);
        if (imps.some((i) => i.kind !== 'function')) throw new Error(`wasm-esm: non-function import in ${a.path}`);
        loaderSpecs[name] = imps.map((i) => [i.module, i.name]);
        lines.push(`(globalThis.__wasmImp ??= {})[${JSON.stringify(name)}] = { ${mods.map((m, i) => `${JSON.stringify(m)}: m${i}`).join(', ')} };`);
        lines.push(`const r = { instance: globalThis.__wasm[${JSON.stringify(name)}] };`);
        lines.push('const x = r.instance.exports;');
        for (const e of WebAssembly.Module.exports(mod)) lines.push(`export const ${e.name} = x[${JSON.stringify(e.name)}];`);
        return { contents: lines.join('\n'), resolveDir: path.dirname(a.path), loader: 'js' };
      });
    },
  };
  const r = await build({
    entryPoints: [entry], bundle: true, platform: 'browser', format: 'esm', target: 'es2022', write: false, logLevel: 'warning',
    conditions: ['browser'], plugins: [plugin], define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' }, metafile: true, inject: [path.join(path.dirname(new URL(import.meta.url).pathname), 'shims.ts')],
  });
  // The page loads loader.js: it instantiates each wasm (async) with stubs that call globalThis.__wasmImp, then imports the bundle.
  const loader = `const specs = ${JSON.stringify(loaderSpecs)};
globalThis.__wasm = Object.fromEntries(await Promise.all(Object.entries(specs).map(async ([n, imps]) => {
  const imports = {};
  for (const [m, f] of imps) (imports[m] ??= {})[f] = (...a) => globalThis.__wasmImp[n][m][f](...a);
  const { instance } = await WebAssembly.instantiateStreaming(fetch('/wasm/' + n), imports);
  return [n, instance];
})));
await import('/page.js');
`;
  return { js: r.outputFiles[0].text, loader, wasm, inputs: Object.keys(r.metafile!.inputs) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const t = performance.now();
  const r = await bundle(path.join(path.dirname(new URL(import.meta.url).pathname), 'page.ts'));
  console.log(`bundle ${(r.js.length / 1e6).toFixed(1)} MB in ${((performance.now() - t) / 1000).toFixed(1)} s; wasm:`, [...r.wasm.keys()]);
}
