// Three-arm cut trials on a real network: plain SDK vs a developer's own short journal (A, B: written blind by two
// separate model "developers", test/naive/) vs call-guard. Same harness and contract as trials.ts.
//   NET=preview WALLET_URL=http://127.0.0.1:7777 node test/trials3.ts "close-plain:4,close-a:4,..."
// cells: pre (cut while building/proving) | hand (cut after the tx is handed to the wallet, before submit returns)
//        close (cut at a random moment 5-35 s) | net (indexer lost right after submit returns, user quits 2-20 s later)
//        lost (connection lost while handing over, TTL 120 s: the tx never reaches the node)
//        conc (two processes call the same private state at once)
// Every journaled arm is first asked to recover while the network is down (offline cell), then normally.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
const HERE = path.dirname(new URL(import.meta.url).pathname);
const DEV = process.env.DEV ?? '/tmp/pv/dev';
fs.mkdirSync(DEV, { recursive: true });
const LOG = path.join(DEV, '..', `trials-v010-${new Date().toISOString().replace(/[:.]/g, '')}.jsonl`);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Run = { events: [number, string][]; results: any[]; killedAt?: number; ms: number };
function run(args: string[], env: Record<string, string> = {}, killAfterMs?: number, killOn?: { re: RegExp; delayMs: [number, number] }): Promise<Run> {
  return new Promise((res) => {
    const t0 = Date.now(); const events: [number, string][] = []; const results: any[] = []; let killedAt: number | undefined; let buf = '';
    const c = spawn(process.execPath, [path.join(HERE, 'rolling-v010.ts'), ...args], { cwd: DEV, env: { ...process.env, ...env } });
    const kill = () => { if (c.exitCode === null) { killedAt = Date.now() - t0; c.kill('SIGKILL'); } };
    if (killAfterMs !== undefined) setTimeout(kill, killAfterMs);
    c.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1);
      if (l.startsWith('EVENT ')) { const s = l.slice(6).replace(/^\d+ /, ''); events.push([Date.now() - t0, s]); if (killOn && killOn.re.test(s)) setTimeout(kill, rnd(...killOn.delayMs)); }
      if (l.startsWith('RESULT ')) results.push(JSON.parse(l.slice(7))); } });
    c.stderr.on('data', () => {});
    c.on('exit', () => res({ events, results, killedAt, ms: Date.now() - t0 }));
  });
}
const state = async () => (await run(['state'])).results[0];
const flagOf = (arm: string) => arm === 'guard' ? [] : [`--${arm}`];
const jcount = (s: any, arm: string) => arm === 'guard' ? s.journal : arm === 'plain' ? 0 : s[arm];
async function settle(arm: string, maxMs = 600_000) {
  const t = Date.now(); const steps: string[] = []; const details: string[] = [];
  // offline cell: recovery attempted with the indexer unreachable must not decide anything
  const s0 = await state();
  const off = await run(['reconcile', ...flagOf(arm)], { CUT_NET_FROM_START: '1' }, 90_000);
  const s1 = await state();
  const offline = { before: jcount(s0, arm), after: jcount(s1, arm), seqChanged: String(s0.seq) !== String(s1.seq), said: JSON.stringify(off.results[0]?.reconcile ?? off.results[0]?.err ?? (off.killedAt ? 'hung (killed at 90 s)' : null)).slice(0, 160) };
  for (;;) {
    const r = await run(['reconcile', ...flagOf(arm)], {}, 150_000);
    for (const x of r.results[0]?.reconcile ?? []) details.push(String(x.detail ?? x.outcome).slice(0, 400));
    steps.push(JSON.stringify(r.results[0]?.reconcile?.map((x: any) => x.outcome) ?? r.results[0]?.err ?? (r.killedAt ? 'hung' : null)).slice(0, 120));
    const s = await state();
    if (!jcount(s, arm) || Date.now() - t > maxMs) return { offline, steps, details, state: s, stuck: jcount(s, arm) > 0, waitedMs: Date.now() - t };
    await sleep(20_000);
  }
}
if (!fs.existsSync(path.join(DEV, '..', 'rolling-addr.txt'))) console.log('deploy', JSON.stringify((await run(['deploy'])).results));
console.log('adopt', JSON.stringify((await run(['adopt'])).results));
const plan = (process.argv[2] ?? 'close-guard:1').split(',').map((p) => { const [k, n] = p.split(':'); return [k, Number(n)] as const; });
const queue: string[] = []; for (const [k, n] of plan) for (let i = 0; i < n; i++) queue.push(k);
queue.sort(() => Math.random() - 0.5);
let i = 0;
for (const kind of queue) {
  i++;
  const [cell, arm] = kind.split('-');
  const flag = arm === 'plain' ? ['--plain'] : flagOf(arm);
  const before = await state();
  let r: Run; let r2: Run | undefined;
  if (cell === 'pre') r = await run(['call', ...flag], {}, rnd(500, 2500));
  else if (cell === 'hand') r = await run(['call', ...flag], {}, undefined, { re: /^handing/, delayMs: [1_000, 15_000] });
  else if (cell === 'lost') r = await run(['call', ...flag], { DROP_AT_HAND: '1', TTL: '120' }, undefined, { re: /^handing/, delayMs: [2_000, 3_000] }); // connection lost while handing over: the tx never reaches the node
  else if (cell === 'close') r = await run(['call', ...flag], {}, rnd(5_000, 35_000));
  else if (cell === 'net') r = await run(['call', ...flag], { CUT_NET_AFTER_SUBMIT: '1' }, undefined, { re: /^submitted/, delayMs: [2_000, 20_000] });
  else [r, r2] = await Promise.all([run(['call', ...flag], {}, 300_000), run(['call', ...flag], {}, 300_000)]);
  const cut = r.killedAt !== undefined || cell === 'net';
  if (cut || cell === 'conc') await sleep(60_000); // the wallet may still land a cut tx: give it time before judging
  const set = arm === 'plain' ? { state: await state() } as any : await settle(arm, cell === 'lost' ? 420_000 : 600_000);
  const s = set.state;
  const landed = Number(s.uses) - Number(before.uses);
  const verdict = Number(s.seq) === Number(s.uses) ? (landed ? `landed x${landed}, saved` : 'not landed, consistent') : 'LOST (on chain, not saved)';
  const ev = (re: RegExp, x = r) => x.events.find((e) => re.test(e[1]))?.[0] ?? null;
  const rec = { i, kind, cell, arm, killedAt: r.killedAt ?? null, handingAt: ev(/^handing/), submittedAt: ev(/^submitted/), savedAt: ev(/^saved/),
    before: before.uses, after: s.uses, seq: s.seq, verdict, stuck: set.stuck ?? false, offline: set.offline ?? null, steps: set.steps ?? null, details: set.details ?? null, ff: /FailFallible/.test(JSON.stringify(set.details ?? '') + JSON.stringify(r.events)) ? JSON.stringify(set.details) + JSON.stringify(r.events.filter((e) => /FailFallible/.test(e[1]))) : null,
    err: r.results[0]?.err ?? null, err2: r2 ? (r2.results[0]?.err ?? 'ok') : undefined };
  fs.appendFileSync(LOG, JSON.stringify(rec) + '\n');
  console.log(`#${i} ${kind} kill=${rec.killedAt} hand=${rec.handingAt} sub=${rec.submittedAt} -> ${verdict}${rec.stuck ? ' STUCK' : ''} | off=${JSON.stringify(rec.offline)} | ${JSON.stringify(rec.steps)}${rec.err ? ' | err ' + rec.err : ''}${r2 ? ' | err2 ' + rec.err2 : ''}`);
  // clean up so the next trial starts consistent
  if (verdict.startsWith('LOST')) await run(['repair']);
  for (const d of ['naive-a', 'naive-b', 'naive-c']) fs.rmSync(path.join(DEV, d), { recursive: true, force: true });
}
console.log('log', LOG);
