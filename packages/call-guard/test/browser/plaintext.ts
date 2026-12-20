// C-B3: no plaintext private state in the browser journal. Real Chromium (spawned, persistent profile, CDP).
//   PLAYWRIGHT_PATH=/opt/node-tools/node_modules/playwright/index.js node test/browser/plaintext.ts
// Private state holds unique markers (string, bytes, bigint). A guarded call runs until the "submitted" event (tx handed
// over, journal entry holds nextPrivateState), then we (a) dump every IndexedDB record + localStorage + sessionStorage
// from inside the page and (b) scan every file under the profile dir for the markers (UTF-8, UTF-16LE/BE, raw bytes,
// hex, base64). Scans repeat after SIGKILL and after restart+reconcile. Control run: same flow with a plaintext
// IndexedDB journal (defined below, test-only): the same scanner must find the markers there, else it proves nothing.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? 'playwright');

const here = path.dirname(new URL(import.meta.url).pathname);
const src = path.resolve(here, '../../src');
const rnd = (n: number) => randomBytes(n).toString('hex');
const M = { str: 'CGMARK-STR-' + rnd(8), str2: 'CGMARK-ARG-' + rnd(8), bytes: randomBytes(24), big: 8123456789012345678901n + BigInt('0x' + rnd(4)) };
const BYTES_HEX = M.bytes.toString('hex');

function pageSource(plain: boolean) {
  return `
import { createCallGuard, IndexedDbJournalStore, PendingCallError, CallNotStoredError } from ${JSON.stringify(src + '/browser.ts')};
import { encode, decode } from ${JSON.stringify(src + '/core/codec.ts')};
// Markers arrive at runtime (no-store), never inside page.js: the HTTP cache must not hold them (it is not the journal).
const MJ = await (await fetch('/m', { cache: 'no-store' })).json();
const M = { str: MJ.str as string, bytes: Uint8Array.from(MJ.bytes as number[]), big: BigInt(MJ.big) };
const hex = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
let state: any = { votes: 0n, note: M.str, blob: M.bytes, secret: M.big };   // DApp private state: memory only
const ps = { get: async (_k: string) => state, set: async (_k: string, v: any) => { state = v; } };
const providers: any = {
  privateStateProvider: { forContract: () => ps },
  midnightProvider: { submitTx: async (f: any) => { const r = await fetch('/submit', { method: 'POST', body: JSON.stringify({ id: f.id, ttl: f.ttl }) }); if (!r.ok) throw new Error('submit failed'); return f.id; } },
};
const sdk = {
  createUnprovenCallTx: async (_p: any, o: any) => {
    const cur = await ps.get(o.privateStateId); await new Promise((r) => setTimeout(r, 200));
    return { private: { nextPrivateState: { ...cur, votes: cur.votes + 1n }, unprovenTx: { id: hex(), ttl: Date.now() + 10 * 60_000 } } };
  },
  submitTxAsync: async (p: any, o: any) => p.midnightProvider.submitTx(o.unprovenTx),
  inspect: (f: any) => ({ txIds: [f.id], ttl: f.ttl, zswap: [], dust: [] }),
};
${plain ? `
// TEST-ONLY control: same JournalStore contract, but the entry is stored as plain encode() text. No encryption.
class PlainIdbStore {
  db: Promise<IDBDatabase>;
  constructor(name: string) { this.db = new Promise((ok, bad) => { const r = indexedDB.open(name, 1); r.onupgradeneeded = () => { r.result.createObjectStore('entries'); }; r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); }); }
  async run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
    const db = await this.db; const t = db.transaction('entries', mode, { durability: 'strict' } as any); let rq: any;
    const done = new Promise<void>((ok, bad) => { t.oncomplete = () => ok(); t.onerror = () => bad(t.error); t.onabort = () => bad(t.error); });
    rq = f(t.objectStore('entries')); await done; return rq?.result;
  }
  async create(e: any) { const ex = await this.run<any>('readonly', (s) => s.get(e.key)); if (ex !== undefined) return false; await this.run('readwrite', (s) => s.add(encode(e), e.key)); return true; }
  async put(e: any) { await this.run('readwrite', (s) => s.put(encode(e), e.key)); }
  async get(k: string) { const v = await this.run<any>('readonly', (s) => s.get(k)); return v === undefined ? null : decode(v); }
  async list() { const keys = await this.run<any[]>('readonly', (s) => s.getAllKeys()); const entries: any[] = []; for (const k of keys) entries.push(await this.get(String(k))); return { entries, unreadable: [] }; }
  async remove(k: string, _id?: string) { await this.run('readwrite', (s) => s.delete(k)); }
}` : ''}
const guard = createCallGuard(providers, {
  journal: ${plain ? `new PlainIdbStore('cg-plain') as any` : `new IndexedDbJournalStore('cg-test', 'test-journal-password-1')`},
  indexerUri: location.origin + '/graphql', sdk, waitMs: 60_000, pollMs: 200,
  onEvent: (e: any) => console.log('[page] event', e.kind, e.outcome ?? '', e.entry?.phase ?? ''),
});
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
(window as any).cg = {
  call: async () => { try { const r = await guard.callTx({ contractAddress: 'c1', privateStateId: 'vote', circuitId: 'vote', args: [M.str] } as any); return 'stored:' + r.status; }
    catch (e) { return e instanceof PendingCallError ? 'busy' : e instanceof CallNotStoredError ? 'notstored:' + e.outcome : 'error:' + (e as Error).message; } },
  reconcile: async () => (await guard.reconcile()).map((r: any) => r.outcome).join(','),
  pending: async () => (await guard.pending()).entries.map((e: any) => e.phase).join(','),
  votes: async () => String(state.votes),
  // Every IndexedDB record of every database + both web storages, flattened to one searchable text.
  dump: async () => {
    const dbs = await indexedDB.databases(); const parts: string[] = []; let records = 0; const summary: string[] = [];
    const flat = (v: any): string => JSON.stringify(v, function (this: any, _k: string, x: any) {
      if (typeof x === 'bigint') return x.toString();
      if (x instanceof Uint8Array || x instanceof ArrayBuffer) { const u = x instanceof ArrayBuffer ? new Uint8Array(x) : x; return 'HEX:' + Array.from(u, (b) => b.toString(16).padStart(2, '0')).join('') + ' B64:' + b64(u) + ' LATIN1:' + String.fromCharCode(...u); }
      return x; });
    for (const d of dbs) {
      const db: IDBDatabase = await new Promise((ok, bad) => { const r = indexedDB.open(d.name!); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
      for (const sn of Array.from(db.objectStoreNames)) {
        const s = db.transaction(sn).objectStore(sn);
        const [keys, vals]: any[] = await Promise.all([new Promise((ok) => { const r = s.getAllKeys(); r.onsuccess = () => ok(r.result); }), new Promise((ok) => { const r = s.getAll(); r.onsuccess = () => ok(r.result); })]);
        keys.forEach((k: any, i: number) => { parts.push(flat(k), flat(vals[i])); records++; });
        summary.push(d.name + '/' + sn + ':' + keys.length);
      }
      db.close();
    }
    const ls = Object.keys(localStorage).map((k) => k + '=' + localStorage.getItem(k)); const ss = Object.keys(sessionStorage).map((k) => k + '=' + sessionStorage.getItem(k));
    parts.push(...ls, ...ss);
    return { text: parts.join('\\n'), records, summary: summary.join(' '), ls: ls.length, ss: ss.length };
  },
};
console.log('[page] ready');
`;
}
async function bundle(plain: boolean) {
  return (await build({ stdin: { contents: pageSource(plain), resolveDir: here, sourcefile: 'plaintext-page.ts', loader: 'ts' }, bundle: true, platform: 'browser', format: 'esm', write: false, logLevel: 'silent', external: ['@midnightntwrk/*'] })).outputFiles[0].text;
}

// Search patterns: each marker in every encoding it could plausibly be stored in.
const u16 = (s: string, be: boolean) => { const b = Buffer.from(s, 'utf16le'); return be ? b.swap16() : b; };
const patterns: { name: string; buf: Buffer }[] = [];
for (const [n, s] of [['str', M.str], ['arg', M.str2], ['bigint-dec', M.big.toString()], ['bytes-hex', BYTES_HEX], ['bytes-b64', M.bytes.toString('base64')]] as const) {
  patterns.push({ name: `${n}/utf8`, buf: Buffer.from(s, 'utf8') }, { name: `${n}/utf16le`, buf: u16(s, false) }, { name: `${n}/utf16be`, buf: u16(s, true) });
}
patterns.push({ name: 'bytes/raw', buf: M.bytes }, { name: 'bytes/raw-utf16le-widened', buf: Buffer.from(Array.from(M.bytes, (b) => [b, 0]).flat()) });
function walk(dir: string, out: string[] = []) {
  for (const n of readdirSync(dir)) { const p = path.join(dir, n); let st; try { st = statSync(p); } catch { continue; } if (st.isDirectory()) walk(p, out); else if (st.isFile()) out.push(p); }
  return out;
}
function countIn(hay: Buffer, needle: Buffer) { let c = 0, i = 0; while ((i = hay.indexOf(needle, i)) !== -1) { c++; i += needle.length; } return c; }
function scanFiles(profile: string) {
  const files = walk(profile); const hits: string[] = []; let bytes = 0; let total = 0;
  const idbFiles = files.filter((f) => /IndexedDB/.test(f));
  for (const f of files) {
    let b: Buffer; try { b = readFileSync(f); } catch { continue; } bytes += b.length;
    for (const p of patterns) { const c = countIn(b, p.buf); if (c) { total += c; hits.push(`${path.relative(profile, f)} ${p.name} x${c}`); } }
  }
  return { files: files.length, idbFiles: idbFiles.length, idbBytes: idbFiles.reduce((a, f) => a + statSync(f).size, 0), bytes, total, hits };
}
function scanText(text: string) {
  const hay = Buffer.from(text, 'utf8'); let total = 0; const hits: string[] = [];
  for (const p of patterns.filter((p) => p.name.endsWith('/utf8'))) { const c = countIn(hay, p.buf); if (c) { total += c; hits.push(`${p.name} x${c}`); } }
  return { total, hits };
}

// Fake indexer, as in run.ts (copied): each submitted tx lands LANDING_MS after submit.
const LANDING_MS = 1500; const landed = new Map<string, number>(); let height = 100; const GENESIS = 'ab'.repeat(32);
let js = '';
const server = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  res.setHeader('cache-control', 'no-store');
  if (req.url === '/m') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ str: M.str, bytes: [...M.bytes], big: M.big.toString() })); }
  if (req.url === '/') { res.setHeader('content-type', 'text/html'); return res.end('<!doctype html><script type="module" src="/page.js"></script>'); }
  if (req.url === '/page.js') { res.setHeader('content-type', 'text/javascript'); return res.end(js); }
  if (req.url === '/submit') { const { id } = JSON.parse(body); setTimeout(() => landed.set(id, ++height), LANDING_MS); return res.end('{}'); }
  if (req.url === '/graphql') {
    const { query, variables } = JSON.parse(body); res.setHeader('content-type', 'application/json');
    // Matches the two-request reader (src/chain/indexer.ts): R1 { block { height timestamp hash } }, R2 head/at/g + lookups.
    if (/^\s*\{\s*block\(offset: \{ height: 0 \}\)/.test(query)) return res.end(JSON.stringify({ data: { block: { hash: GENESIS } } }));
    const hash = (h: number) => h.toString(16).padStart(64, '0');
    if (/^\s*\{\s*block\s*\{/.test(query)) return res.end(JSON.stringify({ data: { block: { height, timestamp: Date.now(), hash: hash(height) } } }));
    const data: any = { head: { height }, at: { hash: hash(Number(/offset: \{ height: (\d+) \}/.exec(query)?.[1] ?? height)) }, g: { hash: GENESIS } };
    for (const [k, id] of Object.entries(variables ?? {})) { const h = landed.get(id as string); data[`t${k.slice(1)}`] = h ? [{ block: { height: h }, transactionResult: { status: 'SUCCESS' } }] : []; }
    return res.end(JSON.stringify({ data }));
  }
  res.statusCode = 404; res.end();
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const url = `http://localhost:${(server.address() as any).port}/`;

async function startBrowser(profile: string) {
  const proc = spawn(chromium.executablePath(), ['--headless=new', '--no-sandbox', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise<string>((ok, bad) => { let err = ''; proc.stderr.on('data', (d) => { err += d; const m = /DevTools listening on (ws:\S+)/.exec(err); if (m) ok(m[1]); }); proc.on('exit', () => bad(new Error('chromium exited: ' + err.slice(-300)))); });
  const browser = await chromium.connectOverCDP(ws);
  return { proc, browser, ctx: browser.contexts()[0] };
}
async function openPage(ctx: any) {
  const page = await ctx.newPage();
  const ready = new Promise<void>((r) => page.on('console', (m: any) => { if (m.text().includes('[page] ready')) r(); }));
  const errs: string[] = []; page.on('pageerror', (e: Error) => errs.push(e.message));
  await page.goto(url); await Promise.race([ready, new Promise((_, bad) => setTimeout(() => bad(new Error('page not ready: ' + errs.join('|'))), 8000))]);
  return page;
}

const out: string[] = [];
const log = (s: string) => { console.log(s); out.push(s); };
let failed = 0;
const check = (ok: boolean, msg: string) => { log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) failed++; };

async function run(label: 'guarded' | 'control') {
  const plain = label === 'control';
  js = await bundle(plain); landed.clear();
  const profile = mkdtempSync(path.join(tmpdir(), 'cg-plain-'));
  let b = await startBrowser(profile); const page = await openPage(b.ctx);
  const sub = new Promise<void>((r) => page.on('console', (m: any) => { if (/event submitted/.test(m.text())) r(); }));
  page.evaluate(() => (window as any).cg.call()).catch(() => {});
  await sub;
  const phase = await page.evaluate(() => (window as any).cg.pending());
  log(`[${label}] call reached submit; journal phases while alive: [${phase}]`);
  const d = await page.evaluate(() => (window as any).cg.dump());
  const t = scanText(d.text);
  log(`[${label}] A1 in-page dump: ${d.records} IndexedDB records (${d.summary}), localStorage ${d.ls} keys, sessionStorage ${d.ss} keys, ${d.text.length} chars -> marker hits ${t.total}${t.hits.length ? ' [' + t.hits.join('; ') + ']' : ''}`);
  const a2 = scanFiles(profile);
  log(`[${label}] A2 profile files (alive): ${a2.files} files / ${a2.bytes} bytes (IndexedDB: ${a2.idbFiles} files / ${a2.idbBytes} bytes) -> marker hits ${a2.total}${a2.hits.length ? ' [' + a2.hits.join('; ') + ']' : ''}`);
  b.proc.kill('SIGKILL'); await new Promise((r) => b.proc.once('exit', r));
  const bScan = scanFiles(profile);
  log(`[${label}] B  profile files after SIGKILL: ${bScan.files} files / ${bScan.bytes} bytes (IndexedDB: ${bScan.idbFiles} files / ${bScan.idbBytes} bytes) -> marker hits ${bScan.total}${bScan.hits.length ? ' [' + bScan.hits.join('; ') + ']' : ''}`);
  await new Promise((r) => setTimeout(r, LANDING_MS + 300));
  b = await startBrowser(profile); const p2 = await openPage(b.ctx);
  const before = await p2.evaluate(() => (window as any).cg.pending()); const rec = await p2.evaluate(() => (window as any).cg.reconcile());
  const d2 = await p2.evaluate(() => (window as any).cg.dump()); const t2 = scanText(d2.text);
  log(`[${label}] C1 after restart: journal [${before}] -> reconcile ${rec || '(nothing)'}; in-page dump ${d2.records} records -> hits ${t2.total}`);
  b.proc.kill('SIGKILL'); await new Promise((r) => b.proc.once('exit', r));
  const c2 = scanFiles(profile);
  log(`[${label}] C2 profile files after restart+reconcile: ${c2.files} files -> marker hits ${c2.total}${c2.hits.length ? ' [' + c2.hits.join('; ') + ']' : ''}`);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temp dir */ }
  return { phase, dump: t.total, records: d.records, alive: a2.total, killed: bScan.total, idbBytes: bScan.idbBytes, after: t2.total + c2.total };
}

log(`C-B3 plaintext scan, Chromium ${chromium.executablePath().split('/').slice(-3, -2)}, ${new Date().toISOString()}`);
log(`markers: string ${M.str} | arg ${M.str2} (call argument, not journaled) | bytes(24) hex ${BYTES_HEX} | bigint ${M.big}`);
log(`patterns searched: ${patterns.length} (utf8, utf16le, utf16be for string/arg/decimal/hex/base64; raw bytes; raw bytes widened to utf16)`);
const g = await run('guarded');
const c = await run('control');
log('--- verdict ---');
check(/submit/.test(g.phase), `guarded: journal entry existed at submit stage (phase [${g.phase}])`);
check(g.records >= 2, `guarded: IndexedDB had records to inspect (${g.records}), so 0 is not an empty-store artefact`);
check(g.dump === 0, `guarded: in-page dump marker hits = ${g.dump} (expect 0)`);
check(g.alive === 0, `guarded: profile files marker hits while alive = ${g.alive} (expect 0)`);
check(g.killed === 0, `guarded: profile files marker hits after SIGKILL = ${g.killed} (expect 0)`);
check(g.after === 0, `guarded: marker hits after restart+reconcile (dump + files) = ${g.after} (expect 0)`);
check(g.idbBytes > 0, `guarded: IndexedDB files on disk are non-empty (${g.idbBytes} bytes)`);
check(c.dump >= 1, `control (plaintext store): in-page dump marker hits = ${c.dump} (expect >= 1)`);
check(c.alive + c.killed >= 1, `control (plaintext store): profile-file marker hits alive/after SIGKILL = ${c.alive}/${c.killed} (expect >= 1: the file scan can find them)`);
log(failed ? `FAIL browser plaintext: ${failed} check(s) failed` : 'ok browser plaintext: guarded 0 hits in IndexedDB dump, storages and profile files; control found markers');
server.close();
process.exit(failed ? 1 : 0);
