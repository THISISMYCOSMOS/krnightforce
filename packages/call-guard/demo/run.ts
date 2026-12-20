// T9: one command that replays demo scenes 1–3 (docs/DEMO.md) on the REAL local devnet, split screen, cut points fixed.
// Reuses the B4 harness (test/browser-devnet/build.ts bundler, idb-private-state.ts; page/daemon adapted copies here).
//
//   node demo/run.ts --dry        bundle the demo page and parse the number scene from docs/DEMO.md; no devnet, no tx
//   node demo/run.ts              full run (devnet must be up: node :9944, indexer :8088, proof server :6300)
//   RECORD=demo/out/demo.mp4 xvfb-run -a -s "-screen 0 1920x1080x24" node demo/run.ts     record the screen (ffmpeg x11grab)
//
// Env: DEMO_SEED (default 0…03), DEMO_WALLET_PORT (7787), DEMO_W/DEMO_H screen size (1920x1080), HEADLESS=1 (no windows,
// checks only), RECORD=<file.mp4> (needs DISPLAY and ffmpeg), INTRO_S=8, CUT_WAIT_S=10, HOLD_S=10, NUM_S=22.
//
// Fixed cut points (same as B4): plain = renderer crash (CDP Page.crash) right after the wallet's submitTx returned;
// guard = renderer crash right after call-guard's 'submitted' event; scene 3 = renderer crash right after the 'journal'
// event (before proving). Never during 'submitting' (SPEC 18). Every scene is checked; exit 1 on any FAIL.
import http from 'node:http';
import fs from 'node:fs';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { bundle } from '../test/browser-devnet/build.ts';

const here = path.dirname(new URL(import.meta.url).pathname);
const ZK = path.join(here, '../test/voting/managed/voting');
const DEMO_MD = path.join(here, '../docs/DEMO.md');
const DRY = process.argv.includes('--dry');
const HEADLESS = !!process.env.HEADLESS;
const W = Number(process.env.DEMO_W ?? 1920), H = Number(process.env.DEMO_H ?? 1080);
const PORT = Number(process.env.DEMO_WALLET_PORT ?? 7787);
const S = (k: string, d: number) => Number(process.env[k] ?? d) * 1000;
const INTRO = S('INTRO_S', 8), CUT_WAIT = S('CUT_WAIT_S', 10), HOLD = S('HOLD_S', 10), NUM = S('NUM_S', 22);

const T0 = Date.now(); let REC0 = 0;
const out: string[] = [];
const stamp = () => `${((Date.now() - T0) / 1000).toFixed(1).padStart(7)}s${REC0 ? ` rec ${((Date.now() - REC0) / 1000).toFixed(1).padStart(6)}s` : '            '}`;
const log = (...a: unknown[]) => { const l = `${stamp()} ${a.join(' ')}`; console.log(l); out.push(l); };
const verdicts: string[] = [];
const check = (name: string, ok: boolean, detail: string) => { const l = `${ok ? 'PASS' : 'FAIL'}  ${name}: ${detail}`; verdicts.push(l); log(l); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const within = <T>(p: Promise<T>, ms: number) => Promise.race([p, sleep(ms).then(() => undefined)]);

// ---------- number scene: read from docs/DEMO.md between the markers (T13 fills the values there) ----------
function numbers() {
  const md = fs.readFileSync(DEMO_MD, 'utf8');
  const m = /<!-- numbers:start -->([\s\S]*?)<!-- numbers:end -->/.exec(md);
  if (!m) throw new Error('docs/DEMO.md: numbers block (<!-- numbers:start --> … <!-- numbers:end -->) not found');
  const rows = m[1].split('\n').map((l) => l.trim()).filter((l) => l.startsWith('|') && !/^\|\s*-/.test(l)).slice(1) // drop header
    .map((l) => l.slice(1, -1).split('|').map((c) => c.trim()));
  return { rows, placeholders: rows.filter((r) => r.some((c) => c.includes('〔'))).length };
}
const numbersHtml = () => {
  const { rows, placeholders } = numbers();
  const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
  return `<!doctype html><meta charset="utf-8"><title>숫자</title><style>body{margin:0;font:20px/1.25 system-ui,"Noto Sans KR",sans-serif;background:#111;color:#eee;padding:14px 40px;overflow:hidden}
h1{font-size:34px;margin:0 0 8px}table{border-collapse:collapse;width:100%}td{padding:6px 8px;border-bottom:1px solid #333}td:nth-child(2){color:#ffd54f;font-weight:700}
td:nth-child(3){color:#999;font:15px ui-monospace,monospace}.warn{color:#ff8a80;font-size:24px;margin-top:20px}</style>
<h1>By the numbers / 숫자로 보면</h1><table>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>
${placeholders ? `<p class="warn">자리 표시 ${placeholders}개 — T13이 채우기 전이라 최종 녹화에 쓰지 않아요</p>` : ''}`;
};

// ---------- bundle (same bundler as B4) ----------
const b = await bundle(path.join(here, 'page.ts'));
log(`bundled demo page.js ${(b.js.length / 1e6).toFixed(1)} MB, wasm ${[...b.wasm.keys()].join(', ')}`);
const nb = numbers();
log(`number scene: ${nb.rows.length} rows, ${nb.placeholders} with placeholders`);
if (DRY) { log('DRY done (no devnet, no browser, no transaction)'); process.exit(0); }

// ---------- devnet + wallet ----------
const up = async (u: string) => fetch(u).then(() => true, () => false);
for (const [n, u] of [['node', 'http://localhost:9944/health'], ['indexer', 'http://localhost:8088/api/v4/graphql'], ['proof server', 'http://localhost:6300/version']])
  if (!(await up(u))) { console.error(`${n} not reachable at ${u}. Start the devnet first (docs/DEMO.md "준비").`); process.exit(2); }
let daemon: ChildProcess | null = null;
if (!(await fetch(`http://localhost:${PORT}/keys`).then((r) => r.ok, () => false))) {
  daemon = spawn(process.execPath, [path.join(here, 'wallet-daemon.ts')], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, DEMO_WALLET_PORT: String(PORT) } });
  await new Promise<void>((ok, bad) => { let buf = ''; daemon!.stdout!.on('data', (d) => { buf += d; for (const l of String(d).split('\n')) if (/^\d{4}-.*(submitted|ERR|synced|daemon on)/.test(l)) log('  [wallet]', l.trim().slice(0, 200)); if (buf.includes('wallet daemon on')) ok(); }); daemon!.on('exit', () => bad(new Error('wallet daemon exited'))); });
}
process.on('exit', () => daemon?.kill());

const server = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x');
  if (u.pathname === '/') { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end('<!doctype html><meta charset="utf-8"><title>demo</title><body></body><script type="module" src="/loader.js"></script>'); }
  if (u.pathname === '/numbers') { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end(numbersHtml()); }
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
const WALLET = `http://localhost:${PORT}`;

// ---------- browsers (one Chromium profile per device; headed so the screen can be recorded) ----------
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? '/opt/node-tools/node_modules/playwright/index.js');
type Dev = { proc: ChildProcess; ctx: any; profile: string; name: string; side: string };
// Hidden windows are moved off-screen (not minimized): under xvfb there is no window manager to minimize or raise.
const hw = Math.floor(W / 2);
const half = { L: { left: 0, top: 0, width: hw, height: H }, R: { left: hw, top: 0, width: W - hw, height: H }, F: { left: 0, top: 0, width: W, height: H }, off: { left: W + 50, top: 0, width: hw, height: H } };
async function startBrowser(name: string, side: string, headless = HEADLESS): Promise<Dev> {
  const profile = mkdtempSync(path.join(tmpdir(), `demo-${name}-`));
  const args = [headless ? '--headless=new' : '', '--no-sandbox', '--test-type', '--no-first-run', '--no-default-browser-check', '--hide-crash-restore-bubble',
    '--force-device-scale-factor=1', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'].filter(Boolean);
  const proc = spawn(chromium.executablePath(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
  process.on('exit', () => { try { proc.kill('SIGKILL'); } catch { /* gone */ } });
  const ws = await new Promise<string>((ok, bad) => { let err = ''; proc.stderr!.on('data', (d) => { err += d; const m = /DevTools listening on (ws:\S+)/.exec(err); if (m) ok(m[1]); }); proc.on('exit', () => bad(new Error('chromium exited: ' + err.slice(-300)))); });
  const browser = await chromium.connectOverCDP(ws);
  return { proc, ctx: browser.contexts()[0], profile, name, side };
}
async function place(x: Dev, page: any, where: keyof typeof half) {
  if (HEADLESS) return;
  const s = await x.ctx.newCDPSession(page);
  const { windowId } = await s.send('Browser.getWindowForTarget');
  await s.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
  await s.send('Browser.setWindowBounds', { windowId, bounds: half[where] });
  await s.detach().catch(() => {});
}
async function openPage(x: Dev, addr: string, where?: keyof typeof half) {
  const page = await x.ctx.newPage();
  for (const old of x.ctx.pages()) if (old !== page && old.url() === 'about:blank') await old.close().catch(() => {});
  const ready = new Promise<void>((ok, bad) => {
    page.on('console', (m: any) => { const t = m.text(); if (t.startsWith('[page]')) log(`  [${x.name}]`, t.slice(7)); else if (m.type() === 'error' || process.env.VERBOSE) log(`  [${x.name}] console.${m.type()}`, t.slice(0, 400)); if (t.includes('[page]') && t.includes(' ready ')) ok(); });
    page.on('pageerror', (e: any) => { log(`  [${x.name}] PAGEERROR`, String(e).slice(0, 400)); bad(e); });
  });
  await page.goto(`${url}?device=${x.name}&side=${x.side}&wallet=${encodeURIComponent(WALLET)}`); await ready;
  if (where) await place(x, page, where);
  if (addr) await page.evaluate((a: string) => (window as any).cg.setAddr(a), addr);
  return page;
}
const ev = (page: any, re: RegExp) => new Promise<string>((r) => page.on('console', (m: any) => { if (re.test(m.text())) r(m.text()); }));
const cg = (page: any, fn: string, ...args: any[]) => page.evaluate(([f, a]: [string, any[]]) => (window as any).cg[f](...a), [fn, args]);
// Caption = English subtitle (first line) + Korean (second line); the driver writes nothing else on the panels.
const caption = (page: any, en: string, ko = '') => cg(page, 'caption', ko ? `${en}\n${ko}` : en).catch(() => {});
async function crashRenderer(x: Dev, page: any) {
  const crashed = new Promise((r) => page.once('crash', r));
  const cdp = await x.ctx.newCDPSession(page); within(cdp.send('Page.crash').catch(() => {}), 3000);
  await within(crashed, 5000);
}

// ---------- pre-roll (not recorded): deploy, open the vote, register the three voter devices ----------
log('PRE-ROLL (not recorded): deploy x2 + initialize x2 + addVoter x3, about 2.5 minutes (docs/DEMO.md)');
const org = await startBrowser('org', 'org', true);
const op = await openPage(org, '');
const addr: string = await cg(op, 'deploy');
const now = Math.floor(Date.now() / 1000), COMMIT_S = 3600;
log('initialize:', await cg(op, 'plain', 'initialize', ['Should we test?', { $b: String(now + COMMIT_S) }, { $b: String(now + 2 * COMMIT_S) }]));
// The left (plain) device votes in its own instance of the same contract. Two voteCommit calls proved at the same time against
// one instance conflict (each inserts into the same Merkle tree), so the one that lands second fails as FailFallible
// (first recording attempt, 2026-12-20: the guard side landed as FailFallible and reconcile correctly said "undecidable").
const addrL: string = await cg(op, 'deploy');
log('initialize (left instance):', await cg(op, 'plain', 'initialize', ['Should we test?', { $b: String(now + COMMIT_S) }, { $b: String(now + 2 * COMMIT_S) }]));
const L = await startBrowser('L', 'plain'), R = await startBrowser('R', 'guard'), C = await startBrowser('C', 'guard');
const pages: Record<string, any> = {};
const addrOf = (x: Dev) => (x === L ? addrL : addr);
for (const [x, where] of [[L, 'L'], [R, 'R'], [C, 'off']] as const) {
  await cg(op, 'setAddr', addrOf(x));
  pages[x.name] = await openPage(x, addrOf(x), where);
  const pk = await cg(pages[x.name], 'pk');
  log(`voter ${x.name} (${x.side}) pk ${pk.slice(0, 16)}… addVoter:`, await cg(op, 'plain', 'addVoter', [{ $u: pk }]));
}
for (const x of [L, R]) { await cg(pages[x.name], 'refresh'); await caption(pages[x.name], 'Ready: same voting DApp, same wallet, same devnet', '준비됨 — 같은 투표 DApp, 같은 지갑, 같은 devnet'); }

// ---------- recording ----------
let rec: ChildProcess | null = null;
if (process.env.RECORD) {
  if (!process.env.DISPLAY) { console.error('RECORD needs a DISPLAY (run under xvfb-run or a desktop session)'); process.exit(2); }
  fs.mkdirSync(path.dirname(path.resolve(process.env.RECORD)), { recursive: true });
  rec = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'x11grab', '-video_size', `${W}x${H}`, '-framerate', '30', '-i', process.env.DISPLAY,
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', process.env.RECORD], { stdio: ['pipe', 'inherit', 'inherit'] });
  await sleep(1000);
}
REC0 = Date.now();
log(`REC START${rec ? ' -> ' + process.env.RECORD : ' (no RECORD: screen not captured)'}`);

// Scene 0: intro
log('SCENE 0 intro');
await caption(pages.L, 'Left: plain SDK. Vote, then the tab dies right after submit.', '왼쪽: 기본 SDK. 투표하고, 제출 직후 탭이 죽어요');
await caption(pages.R, 'Right: call-guard. Same vote, the tab dies at the same moment.', '오른쪽: call-guard. 똑같이 투표하고, 같은 순간 탭이 죽어요');
await sleep(INTRO);

// Scenes 1 + 2: same vote on both sides, renderer crash right after submit on each side
log('SCENE 1+2 vote, cut right after submit (plain: wallet submitTx returned; guard: submitted event)');
async function voteAndCut(x: Dev, guarded: boolean) {
  const p = pages[x.name];
  const sub = ev(p, guarded ? /event submitted/ : /plain submitted/);
  const call = (guarded ? cg(p, 'call', 'voteCommit', [true]) : cg(p, 'plain', 'voteCommit', [true], 'after-submit')).catch((e: any) => 'evaluate ended: ' + String(e).split('\n')[0]);
  const raced = await Promise.race([sub.then(() => 'sub'), call.then((r: string) => 'call ' + r)]);
  if (raced !== 'sub') { check(`${x.name} cut after submit`, false, `call ended before submit: ${raced}`); return false; }
  await crashRenderer(x, p); log(`  ${x.name}: renderer crashed right after submit (CUT)`);
  return true;
}
const [okL, okR] = await Promise.all([voteAndCut(L, false), voteAndCut(R, true)]);
log(`  both tabs gone; waiting ${CUT_WAIT / 1000} s while the chain moves on`);
await sleep(CUT_WAIT);
for (const x of [L, R]) { const crashed = pages[x.name]; pages[x.name] = await openPage(x, addrOf(x), x.name === 'L' ? 'L' : 'R'); await crashed.close().catch(() => {}); }
log('  reopened both');
if (okL) {
  const p = pages.L;
  await caption(p, 'Reopened. What does this device know about its vote?', '다시 열었어요. 이 기기의 내 표는?');
  const loc = await cg(p, 'local'); const led = await cg(p, 'ledger');
  const again = await cg(p, 'plain', 'voteCommit', [true]);
  log(`  L: reopen -> local ${loc}; ${led}; commit again -> ${again}`);
  await caption(p, 'Vote lost: the commit is on chain, but the secret needed to reveal it is not on this device.', '표를 잃었어요: 커밋은 체인에 있는데 공개에 필요한 비밀이 이 기기에 없어요');
  check('SCENE 1 plain SDK loses the vote', loc.startsWith('initial') && /Already committed/.test(again), `local ${loc}, commit again "${again}"`);
}
if (okR) {
  const p = pages.R;
  await caption(p, 'Reopened. The journal still holds the submitted call.', '다시 열었어요. 일지에 제출된 호출이 남아 있어요');
  const pend = await cg(p, 'pending'), loc0 = await cg(p, 'local');
  const again = await cg(p, 'call', 'voteCommit', [true]);
  await caption(p, 'New calls are blocked until it is settled, then reconcile().', '정리 전에는 새 호출을 막아요 → reconcile()');
  const r = await cg(p, 'reconcile'); const loc = await cg(p, 'local'); const pend2 = await cg(p, 'pending');
  log(`  R: reopen -> journal [${pend}], local ${loc0}; new call -> ${again.split(':')[0]}; reconcile -> ${r}; local ${loc}; journal [${pend2}]`);
  await caption(p, 'Recovered: landing confirmed on chain, private state saved.', '되살렸어요: 체인에서 착지를 확인하고 비공개 상태를 저장했어요');
  check('SCENE 2 call-guard recovers', pend === 'voteCommit:submitted' && loc0.startsWith('initial') && again.startsWith('busy') && /^stored/.test(r) && loc.startsWith('committed') && pend2 === '',
    `journal after reopen [${pend}], new call ${again.split(':')[0]}, reconcile "${r}", local ${loc}`);
}
await sleep(HOLD);

// Scene 3: cut before proving -> dropped -> vote again works (device C takes the right half)
log('SCENE 3 cut right after the journal entry (before proving)');
await place(R, pages.R, 'off'); await place(C, pages.C, 'R');
await caption(pages.L, '');
{
  let p = pages.C;
  await cg(p, 'refresh'); await caption(p, 'Scene 3: what if it is cut before proving?', '장면 3: 증명 전에 끊기면?');
  const j = ev(p, /event journal/);
  void cg(p, 'call', 'voteCommit', [true]).catch(() => '');
  await j; await crashRenderer(C, p); log('  C: renderer crashed right after journal (CUT, before proving/submit)');
  await sleep(2000);
  const crashed = p; p = pages.C = await openPage(C, addr, 'R'); await crashed.close().catch(() => {});
  const pend = await cg(p, 'pending');
  const r = await cg(p, 'reconcile'); const loc = await cg(p, 'local');
  log(`  C: reopen -> journal [${pend}]; reconcile -> ${r}; local ${loc}`);
  await caption(p, 'Never handed to the node: dropped. Clear it and vote again.', '노드에 간 적 없음 → dropped. 지우고 다시 투표해요');
  const again = await cg(p, 'call', 'voteCommit', [true]); const loc2 = await cg(p, 'local');
  log(`  C: vote again -> ${again}; local ${loc2}`);
  await caption(p, 'Vote again: stored.', '다시 투표 → stored');
  check('SCENE 3 cut before proof is dropped, vote again works', /^dropped/.test(r) && loc.startsWith('initial') && again.startsWith('stored') && loc2.startsWith('committed'),
    `journal after reopen [${pend}], reconcile "${r}", vote again ${again}, local ${loc2}`);
}

// Number scene (values from docs/DEMO.md; T13 fills them from the logs, C-H1)
log('SCENE 4 numbers (from docs/DEMO.md)');
const np = await C.ctx.newPage(); await np.goto(url + 'numbers'); await place(L, pages.L, 'off'); await place(C, np, 'F');
await sleep(NUM);
const recS = (Date.now() - REC0) / 1000;
log(`REC END ${recS.toFixed(1)} s ${recS <= 130 ? '(<= 130 s)' : '(OVER 130 s — shorten INTRO_S/HOLD_S/NUM_S)'}`);
if (rec) { rec.stdin!.write('q'); await new Promise((r) => rec!.once('exit', r)); }

await cg(op, 'setAddr', addr);
const tally = await cg(op, 'ledger');
log(`chain after the demo: ${tally} (yes/no are counted at reveal, which the demo does not run)`);
for (const x of [org, L, R, C]) { try { x.proc.kill('SIGKILL'); } catch { /* gone */ } try { rmSync(x.profile, { recursive: true, force: true }); } catch { /* temp */ } }
server.close();
log(`contracts: right/C ${addr}, left ${addrL}; seed ${process.env.DEMO_SEED ? '(DEMO_SEED)' : '0…03'}; wallet :${PORT}`);
if (nb.placeholders) log(`WARN number scene still has ${nb.placeholders} placeholder rows: not a final recording`);
console.log('\n' + verdicts.join('\n'));
const fails = verdicts.filter((v) => v.startsWith('FAIL')).length + (verdicts.length < 3 ? 1 : 0);
console.log(fails ? '\nNOT OK — do not use this recording' : '\nOK — all scenes checked');
fs.mkdirSync(path.join(here, 'out'), { recursive: true });
const logFile = path.join(here, 'out', `demo-run-${new Date(T0).toISOString().replace(/[:.]/g, '-')}.txt`);
fs.writeFileSync(logFile, out.join('\n') + '\n\n' + verdicts.join('\n') + `\nexit=${fails ? 1 : 0}\n`);
console.log('log:', logFile);
process.exit(fails ? 1 : 0);
