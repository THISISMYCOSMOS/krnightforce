// B3: real Chromium, the browser journal under four ways a tab goes away, two tabs at once, two accounts in one
// profile (I27), and reloads during recovery.
//   node test/browser/run.ts
// A fake indexer (GraphQL) lands each submitted tx LANDING_MS after submit. The tab is cut right after the
// "submitted" event, before the tx lands. Next start: reconcile() must store the new state (votes 0 -> 1).
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? 'playwright'); // preinstalled globally in CI images

const here = path.dirname(new URL(import.meta.url).pathname);
const js = (await build({ entryPoints: [path.join(here, 'page.ts')], bundle: true, platform: 'browser', format: 'esm', write: false, logLevel: 'silent', external: ['@midnightntwrk/*'] })).outputFiles[0].text;
const LANDING_MS = 1500;
let slowMs = 0, gqlHits = 0; // case 8: a slow indexer keeps reconcile() in flight while the tab is reloaded
const landed = new Map<string, number>(); // id -> block height
let height = 100;
const GENESIS = 'ab'.repeat(32);
const server = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  if (req.url === '/') { res.setHeader('content-type', 'text/html'); return res.end('<!doctype html><script type="module" src="/page.js"></script>'); }
  if (req.url === '/page.js') { res.setHeader('content-type', 'text/javascript'); return res.end(js); }
  if (req.url === '/submit') { const { id } = JSON.parse(body); setTimeout(() => landed.set(id, ++height), LANDING_MS); return res.end('{}'); }
  if (req.url === '/graphql') {
    const { query, variables } = JSON.parse(body);
    gqlHits++; if (slowMs) await new Promise((r) => setTimeout(r, slowMs));
    res.setHeader('content-type', 'application/json');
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

// Chromium we can SIGKILL: spawned by us with a persistent profile, driven over CDP.
async function startBrowser(profile: string) {
  const proc = spawn(chromium.executablePath(), ['--headless=new', '--no-sandbox', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ws = await new Promise<string>((ok, bad) => { let err = ''; proc.stderr.on('data', (d) => { err += d; const m = /DevTools listening on (ws:\S+)/.exec(err); if (m) ok(m[1]); }); proc.on('exit', () => bad(new Error('chromium exited: ' + err.slice(-300)))); });
  const browser = await chromium.connectOverCDP(ws);
  return { proc, browser, ctx: browser.contexts()[0] };
}
async function openPage(ctx: any) {
  const page = await ctx.newPage();
  const ready = new Promise<void>((r) => page.on('console', (m: any) => { if (m.text().includes('[page] ready')) r(); }));
  await page.goto(url); await ready;
  await page.evaluate(() => (window as any).cg.init());
  return page;
}
const submitted = (page: any) => new Promise<void>((r) => page.on('console', (m: any) => { if (/event submitted/.test(m.text())) r(); }));
const results: string[] = [];
const within = <T>(p: Promise<T>, ms = 3000) => Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);
async function stop(b: Awaited<ReturnType<typeof startBrowser>>, profile: string) {
  const gone = new Promise((r) => (b.proc.exitCode !== null ? r(0) : b.proc.once('exit', r)));
  b.proc.kill('SIGKILL'); await gone;
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temp dir; leave it */ }
}

async function trial(name: string, cut: (b: Awaited<ReturnType<typeof startBrowser>>, page: any) => Promise<Awaited<ReturnType<typeof startBrowser>>>) {
  const profile = mkdtempSync(path.join(tmpdir(), 'cg-prof-'));
  let b = await startBrowser(profile);
  let page = await openPage(b.ctx);
  assert.equal(await page.evaluate(() => (window as any).cg.votes()), '0');
  const sub = submitted(page);
  page.evaluate(() => (window as any).cg.call()).catch(() => {});
  await sub;                                       // tx handed over, not landed yet (LANDING_MS)
  b = await cut(b, page);
  await new Promise((r) => setTimeout(r, LANDING_MS + 300)); // the chain moves on while the tab is gone
  const p2 = await openPage(b.ctx);
  const before = await p2.evaluate(() => (window as any).cg.pending());
  const rec = await p2.evaluate(() => (window as any).cg.reconcile());
  const votes = await p2.evaluate(() => (window as any).cg.votes());
  const line = `${name}: journal after restart [${before}] -> reconcile ${rec || '(nothing)'} -> votes ${votes}`;
  console.log(line); results.push(line);
  assert.equal(votes, '1', name); assert.equal(await p2.evaluate(() => (window as any).cg.pending()), '');
  await stop(b, profile);
}

await trial('1 normal tab close', async (b, page) => { await page.close(); return b; });
await trial('2 reload', async (b, page) => { await page.reload(); await page.close(); return b; });
await trial('3 renderer crash', async (b, page) => {
  const crashed = new Promise((r) => page.once('crash', r));
  const cdp = await b.ctx.newCDPSession(page); within(cdp.send('Page.crash').catch(() => {}));
  await within(crashed, 5000); return b;
});
await trial('4 whole browser SIGKILL, same profile', async (b, _page) => {
  const profile = (b.proc.spawnargs.find((a) => a.startsWith('--user-data-dir=')) as string).split('=')[1];
  b.proc.kill('SIGKILL'); await new Promise((r) => b.proc.once('exit', r));
  return startBrowser(profile);
});

// Two tabs, same private state, at the same time: one call runs, the other is refused (busy); no lost update.
{
  const profile = mkdtempSync(path.join(tmpdir(), 'cg-prof-'));
  const b = await startBrowser(profile);
  const [p1, p2] = [await openPage(b.ctx), await openPage(b.ctx)];
  const [r1, r2] = await Promise.all([p1.evaluate(() => (window as any).cg.call()), p2.evaluate(() => (window as any).cg.call())]);
  const votes = await p1.evaluate(() => (window as any).cg.votes());
  const line = `5 two tabs at once: [${r1}] [${r2}] -> votes ${votes}`; console.log(line); results.push(line);
  assert.deepEqual([r1, r2].sort(), ['busy', 'stored:SucceedEntirely']); assert.equal(votes, '1');
  // While tab 1 is mid-call, tab 2's reconcile must not touch it (session restore case).
  const sub = submitted(p1); const call = p1.evaluate(() => (window as any).cg.call()); await sub;
  const rec = await p2.evaluate(() => (window as any).cg.reconcile());
  assert.equal(await call, 'stored:SucceedEntirely'); assert.equal(await p1.evaluate(() => (window as any).cg.votes()), '2');
  const line2 = `6 reconcile in tab 2 during tab 1's call: ${rec} -> tab 1 still stores, votes 2`; console.log(line2); results.push(line2);
  assert.equal(rec, 'busy');
  await stop(b, profile);
}
// 7 (I27): two accounts in one browser profile share the journal (same IndexedDB name and password). Account A's tab
// is closed right after submit; the user comes back on account B: B's reconcile must leave A's entry alone (foreign) and
// B's private state untouched. Back on account A, the entry is stored into A's state.
{
  const profile = mkdtempSync(path.join(tmpdir(), 'cg-prof-'));
  const b = await startBrowser(profile);
  const p1 = await openPage(b.ctx); await p1.evaluate(() => (window as any).cg.account('A'));
  const sub = submitted(p1); p1.evaluate(() => (window as any).cg.call()).catch(() => {}); await sub; await p1.close();
  await new Promise((r) => setTimeout(r, LANDING_MS + 300));
  const p2 = await openPage(b.ctx); await p2.evaluate(() => (window as any).cg.account('B'));
  const pend = await p2.evaluate(() => (window as any).cg.pending());
  const recB = await p2.evaluate(() => (window as any).cg.reconcile());
  const votesB = await p2.evaluate(() => (window as any).cg.votes());
  const leftB = await p2.evaluate(() => (window as any).cg.pending());
  await p2.evaluate(() => (window as any).cg.account('A'));
  const recA = await p2.evaluate(() => (window as any).cg.reconcile());
  const votesA = await p2.evaluate(() => (window as any).cg.votes());
  await p2.evaluate(() => (window as any).cg.account('B')); const votesB2 = await p2.evaluate(() => (window as any).cg.votes());
  const line = `7 two accounts, one profile: A's tab closed after submit [${pend}] -> on B reconcile ${recB}, B votes ${votesB}, journal [${leftB}] -> on A reconcile ${recA}, A votes ${votesA}, B votes ${votesB2}`;
  console.log(line); results.push(line);
  assert.equal(pend, 'submitted@A'); assert.equal(recB, 'foreign'); assert.equal(votesB, '0'); assert.equal(leftB, 'submitted@A');
  assert.equal(recA, 'stored'); assert.equal(votesA, '1'); assert.equal(votesB2, '0'); assert.equal(await p2.evaluate(() => (window as any).cg.pending()), '');
  await stop(b, profile);
}

// 8 (Fable triage fix 5): cut again during recovery. The tab is reloaded right after submit, then three times in a row
// while reconcile() is still waiting for the (slow) indexer. The final reconcile must store it: votes 1, journal empty.
{
  const profile = mkdtempSync(path.join(tmpdir(), 'cg-prof-'));
  const b = await startBrowser(profile);
  const page = await openPage(b.ctx);
  const reloadReady = async () => {
    const ready = new Promise<void>((r) => { const h = (m: any) => { if (m.text().includes('[page] ready')) { page.off('console', h); r(); } }; page.on('console', h); });
    await page.reload(); await ready; await page.evaluate(() => (window as any).cg.init());
  };
  const sub = submitted(page); page.evaluate(() => (window as any).cg.call()).catch(() => {}); await sub;
  await reloadReady();
  slowMs = 1500; const cuts: string[] = [];
  for (let i = 1; i <= 3; i++) {
    const before = gqlHits;
    const pend = await page.evaluate(() => (window as any).cg.pending());
    page.evaluate(() => (window as any).cg.reconcile()).catch(() => {});
    for (let w = 0; gqlHits === before && w < 150; w++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(gqlHits > before, `reload ${i}: reconcile never reached the indexer`);
    cuts.push(`[${pend}] reload during reconcile`);
    await reloadReady();
  }
  slowMs = 0;
  await new Promise((r) => setTimeout(r, LANDING_MS + 300));
  const before = await page.evaluate(() => (window as any).cg.pending());
  const rec = await page.evaluate(() => (window as any).cg.reconcile());
  const votes = await page.evaluate(() => (window as any).cg.votes());
  const line = `8 reload after submit, then 3 reloads while reconcile runs: ${cuts.join(' -> ')} -> [${before}] reconcile ${rec} -> votes ${votes}`;
  console.log(line); results.push(line);
  assert.equal(rec, 'stored'); assert.equal(votes, '1'); assert.equal(await page.evaluate(() => (window as any).cg.pending()), '');
  await stop(b, profile);
}
server.close();
console.log(`ok browser: ${results.length} trials passed (Chromium ${chromium.executablePath().split('/').slice(-3, -2)})`);
