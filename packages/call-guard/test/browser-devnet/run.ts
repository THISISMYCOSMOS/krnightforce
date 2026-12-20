// B4: call-guard's browser entry in real Chromium against a REAL local Midnight devnet (node, indexer, proof server),
// third-party voting DApp, real midnight-js 6 providers in the page, wallet = devnet wallet daemon (Lace stand-in).
//   docker compose -f test/devnet/devnet.yml -f test/devnet/devnet.override.yml up -d
//   node test/browser-devnet/wallet-daemon.ts &        (wait for "wallet daemon on :7777")
//   node test/browser-devnet/run.ts                     (COMMIT_S=420 commit phase length; SMOKE=1 stops after setup)
// Each "device" is its own Chromium profile (own IndexedDB: private state + call-guard journal).
// Cases: A renderer crash (CDP Page.crash) right after 'submitted'; B whole-browser SIGKILL right after 'submitted',
// restart with the same profile; C cut before submit (right after 'journal'); D no cut; E plain SDK (no guard), cut
// after submit (control: the loss). Then reveal everywhere and check the tally.
import http from 'node:http';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { bundle } from './build.ts';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? '/opt/node-tools/node_modules/playwright/index.js');

const here = path.dirname(new URL(import.meta.url).pathname);
const ZK = path.join(here, '../voting/managed/voting');
const T0 = Date.now();
const out: string[] = [];
const log = (...a: unknown[]) => { const l = `${((Date.now() - T0) / 1000).toFixed(1).padStart(7)}s ${a.join(' ')}`; console.log(l); out.push(l); };
const verdicts: string[] = [];
const check = (name: string, ok: boolean, detail: string) => { const l = `${ok ? 'PASS' : 'FAIL'}  ${name}: ${detail}`; verdicts.push(l); log(l); };

// The wallet daemon (Lace stand-in) lives as long as this run: started here unless one already answers on :7777.
let daemon: ReturnType<typeof spawn> | null = null;
if (!(await fetch('http://localhost:7777/keys').then((r) => r.ok, () => false))) {
  daemon = spawn(process.execPath, [path.join(here, 'wallet-daemon.ts')], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise<void>((ok, bad) => { let buf = ''; daemon!.stdout!.on('data', (d) => { buf += d; for (const l of String(d).split('\n')) if (/^\d{4}-.*(submitted|ERR|synced|daemon on)/.test(l)) log('  [wallet]', l.trim().slice(0, 200)); if (buf.includes('wallet daemon on')) ok(); }); daemon!.on('exit', () => bad(new Error('wallet daemon exited'))); });
}
process.on('exit', () => daemon?.kill());
const b = await bundle(path.join(here, 'page.ts'));
log(`bundled page.js ${(b.js.length / 1e6).toFixed(1)} MB, wasm ${[...b.wasm.keys()].join(', ')}`);
const server = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x');
  if (u.pathname === '/') { res.setHeader('content-type', 'text/html'); return res.end('<!doctype html><title>B4</title><script type="module" src="/loader.js"></script>'); }
  if (u.pathname === '/favicon.ico') { res.statusCode = 204; return res.end(); }
  if (u.pathname === '/loader.js') { res.setHeader('content-type', 'text/javascript'); return res.end(b.loader); }
  if (u.pathname === '/page.js') { res.setHeader('content-type', 'text/javascript'); return res.end(b.js); }
  if (u.pathname.startsWith('/wasm/') && b.wasm.has(u.pathname.slice(6))) { res.setHeader('content-type', 'application/wasm'); return fs.createReadStream(b.wasm.get(u.pathname.slice(6))!).pipe(res); }
  const m = /^\/zk\/(keys|zkir|compiler)\/([\w.-]+)$/.exec(u.pathname);
  if (m && fs.existsSync(path.join(ZK, m[1], m[2]))) return fs.createReadStream(path.join(ZK, m[1], m[2])).pipe(res);
  res.statusCode = 404; res.end();
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const url = `http://localhost:${(server.address() as any).port}/`;

type B = { proc: ReturnType<typeof spawn>; browser: any; ctx: any; profile: string; name: string };
async function startBrowser(name: string, profile = mkdtempSync(path.join(tmpdir(), `b4-${name}-`))): Promise<B> {
  const proc = spawn(chromium.executablePath(), ['--headless=new', '--no-sandbox', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  process.on('exit', () => { try { proc.kill('SIGKILL'); } catch { /* gone */ } }); // also on a failed run
  const ws = await new Promise<string>((ok, bad) => { let err = ''; proc.stderr!.on('data', (d) => { err += d; const m = /DevTools listening on (ws:\S+)/.exec(err); if (m) ok(m[1]); }); proc.on('exit', () => bad(new Error('chromium exited: ' + err.slice(-300)))); });
  const browser = await chromium.connectOverCDP(ws);
  return { proc, browser, ctx: browser.contexts()[0], profile, name };
}
async function kill(x: B) { if (x.proc.exitCode === null) { const gone = new Promise((r) => x.proc.once('exit', r)); x.proc.kill('SIGKILL'); await gone; } }
async function openPage(x: B, addr: string) {
  const page = await x.ctx.newPage();
  const ready = new Promise<void>((ok, bad) => {
    page.on('console', (m: any) => { const t = m.text(); if (t.startsWith('[page]')) log(`  [${x.name}]`, t.slice(7)); else if (m.type() === 'error' || process.env.VERBOSE) log(`  [${x.name}] console.${m.type()}`, t.slice(0, 400)); if (t.includes('[page]') && t.includes(' ready ')) ok(); });
    page.on('pageerror', (e: any) => { log(`  [${x.name}] PAGEERROR`, String(e).slice(0, 400)); bad(e); });
  });
  page.on('requestfailed', (r: any) => log(`  [${x.name}] request failed ${r.url().slice(0, 120)} ${r.failure()?.errorText}`));
  await page.goto(`${url}?device=${x.name}`); await ready;
  if (addr) await page.evaluate((a: string) => (window as any).cg.setAddr(a), addr);
  return page;
}
const ev = (page: any, re: RegExp) => new Promise<string>((r) => page.on('console', (m: any) => { if (re.test(m.text())) r(m.text()); }));
const cg = (page: any, fn: string, ...args: any[]) => page.evaluate(([f, a]: [string, any[]]) => (window as any).cg[f](...a), [fn, args]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const within = <T>(p: Promise<T>, ms: number) => Promise.race([p, sleep(ms).then(() => undefined)]);
async function crashRenderer(x: B, page: any) {
  const crashed = new Promise((r) => page.once('crash', r));
  const cdp = await x.ctx.newCDPSession(page); within(cdp.send('Page.crash').catch(() => {}), 3000);
  await within(crashed, 5000);
}

// ---- setup: org deploys and opens the vote; each voter device makes its key, org registers it ----
const COMMIT_S = Number(process.env.COMMIT_S ?? 420), REVEAL_S = 3600;
const org = await startBrowser('org');
const op = await openPage(org, '');
const addr: string = await cg(op, 'deploy');
const now = Math.floor(Date.now() / 1000);
const commitDeadline = now + COMMIT_S;
log('initialize:', await cg(op, 'plain', 'initialize', ['Should we test?', { $b: String(commitDeadline) }, { $b: String(now + COMMIT_S + REVEAL_S) }]));
const dev: Record<string, B> = {};
for (const n of ['A', 'B', 'C', 'D', 'E']) {
  dev[n] = await startBrowser(n);
  const p = await openPage(dev[n], addr);
  const pk = await cg(p, 'pk'); await p.close();
  log(`voter ${n} pk ${pk.slice(0, 16)}… addVoter:`, await cg(op, 'plain', 'addVoter', [{ $u: pk }]));
}
if (process.env.SMOKE) { log('SMOKE done'); for (const x of [org, ...Object.values(dev)]) await kill(x); server.close(); process.exit(0); }

// ---- A: renderer crash right after 'submitted' ----
async function cutAfterSubmit(n: string, how: 'crash' | 'sigkill', vote: boolean) {
  let x = dev[n]; const p = await openPage(x, addr);
  const sub = ev(p, /event submitted/);
  const call = cg(p, 'call', 'voteCommit', [vote]).catch((e: any) => 'evaluate ended: ' + String(e).split('\n')[0]);
  const raced = await Promise.race([sub.then(() => 'sub'), call.then((r: string) => 'call ' + r)]);
  if (raced !== 'sub') { check(`${n} cut after submit (${how})`, false, `call ended before submit: ${raced}`); return; }
  if (how === 'crash') { await crashRenderer(x, p); log(`  ${n}: renderer crashed (CDP Page.crash) right after 'submitted'`); }
  else { await kill(x); log(`  ${n}: whole browser SIGKILLed right after 'submitted'`); }
  log(`  ${n}: the page's call promise -> ${await within(call, 3000) ?? '(never settled)'}`);
  await sleep(10_000); // the chain moves on while the tab is gone
  if (how === 'sigkill') { x = dev[n] = await startBrowser(n, x.profile); log(`  ${n}: browser restarted with the same profile`); }
  const p2 = await openPage(x, addr);
  const pend = await cg(p2, 'pending'), loc0 = await cg(p2, 'local');
  log(`  ${n}: reopen -> journal [${pend}], local ${loc0}`);
  const again = await cg(p2, 'call', 'voteCommit', [vote]);
  log(`  ${n}: new commit before reconcile -> ${again}`);
  const rec = await cg(p2, 'reconcile'); const loc = await cg(p2, 'local'); const pend2 = await cg(p2, 'pending');
  log(`  ${n}: reconcile -> ${rec}; local ${loc}; journal [${pend2}]`);
  check(`${n} guard, cut after submit (${how})`, pend === 'voteCommit:submitted' && loc0.startsWith('initial') && again.startsWith('busy') && /^stored/.test(rec) && loc.startsWith('committed') && pend2 === '',
    `journal after reopen [${pend}], new call ${again.split(':')[0]}, reconcile "${rec}", local ${loc}`);
  await p2.close();
}
await cutAfterSubmit('A', 'crash', true);
await cutAfterSubmit('B', 'sigkill', true);

// ---- C: cut before submit (right after the journal entry is written, before proving) ----
{
  const x = dev.C; const p = await openPage(x, addr);
  const j = ev(p, /event journal/);
  const call = cg(p, 'call', 'voteCommit', [true]).catch(() => '');
  await j; await crashRenderer(x, p); log(`  C: renderer crashed right after 'journal' (before proving/submit)`); void call;
  const p2 = await openPage(x, addr);
  const pend = await cg(p2, 'pending'); const rec = await cg(p2, 'reconcile'); const loc = await cg(p2, 'local');
  log(`  C: reopen -> journal [${pend}]; reconcile -> ${rec}; local ${loc}`);
  const again = await cg(p2, 'call', 'voteCommit', [true]); const loc2 = await cg(p2, 'local');
  log(`  C: vote again -> ${again}; local ${loc2}`);
  check('C guard, cut before submit', /^dropped/.test(rec) && loc.startsWith('initial') && again.startsWith('stored') && loc2.startsWith('committed'), `reconcile "${rec}", vote again ${again}, local ${loc2}`);
  await p2.close();
}
// ---- D: no cut ----
{
  const p = await openPage(dev.D, addr);
  const r = await cg(p, 'call', 'voteCommit', [false]); const loc = await cg(p, 'local');
  check('D guard, no cut', r.startsWith('stored') && loc.startsWith('committed'), `${r}, local ${loc}`);
  await p.close();
}
// ---- E: plain SDK, renderer crash right after submit (control) ----
{
  const x = dev.E; const p = await openPage(x, addr);
  const sub = ev(p, /plain submitted/);
  const call = cg(p, 'plain', 'voteCommit', [true], 'after-submit').catch(() => '');
  const raced = await Promise.race([sub.then(() => 'sub'), call.then((r: string) => 'call ' + r)]);
  if (raced !== 'sub') throw new Error('E: plain call ended before submit: ' + raced);
  await crashRenderer(x, p); log(`  E: renderer crashed right after the plain SDK's submit`);
  await sleep(10_000);
  const p2 = await openPage(x, addr);
  const loc = await cg(p2, 'local'); const led = await cg(p2, 'ledger');
  const again = await cg(p2, 'plain', 'voteCommit', [true]);
  log(`  E: reopen -> local ${loc}; ${led}; commit again -> ${again}`);
  check('E plain SDK, cut after submit (control)', loc.startsWith('initial') && /Already committed/.test(again), `local ${loc}, commit again "${again}" -> vote lost`);
  await p2.close();
}

// ---- reveal ----
const wait = commitDeadline * 1000 - Date.now() + 15_000;
if (wait > 0) { log(`waiting ${(wait / 1000).toFixed(0)} s for the commit deadline`); await sleep(wait); }
log('advanceToReveal:', await cg(op, 'plain', 'advanceToReveal', []));
for (const n of ['A', 'B', 'C', 'D']) {
  const p = await openPage(dev[n], addr);
  const r = await cg(p, 'call', 'voteReveal', []); const loc = await cg(p, 'local');
  check(`${n} reveal`, r.startsWith('stored') && loc.startsWith('revealed'), `${r}, local ${loc}`);
  await p.close();
}
{
  const p = await openPage(dev.E, addr);
  const r = await cg(p, 'plain', 'voteReveal', []);
  check('E reveal (control)', r.startsWith('error'), `"${r}"`);
  await p.close();
}
const tally = await cg(op, 'ledger');
check('tally', /yes=3 no=1/.test(tally), `${tally} (expected yes=3 no=1: A, B, C yes; D no; E's yes lost)`);

for (const x of [org, ...Object.values(dev)]) { await kill(x); try { rmSync(x.profile, { recursive: true, force: true }); } catch { /* temp */ } }
server.close();
log(`contract ${addr}`);
console.log('\n' + verdicts.join('\n'));
fs.writeFileSync(path.join(tmpdir(), 'b4-raw.txt'), out.join('\n') + '\n\n' + verdicts.join('\n') + '\n'); // raw copy; the curated log is test/logs/browser-devnet-B4.txt
process.exit(verdicts.some((v) => v.startsWith('FAIL')) ? 1 : 0);
