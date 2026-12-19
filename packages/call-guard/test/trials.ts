// Cut trials on a real network. The DApp process is cut at a RANDOM moment (not at the submit), the wallet daemon stays up.
//   NET=preview WALLET_URL=http://127.0.0.1:7777 node test/trials.ts <plan>   plan e.g. "base:3,close-plain:10,close-guard:10,net-guard:10,net-plain:5"
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
const HERE = path.dirname(new URL(import.meta.url).pathname);
const DEV = process.env.DEV ?? '/tmp/pv/dev';
fs.mkdirSync(DEV, { recursive: true });
const LOG = path.join(DEV, '..', `trials-${new Date().toISOString().replace(/[:.]/g, '')}.jsonl`);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
function run(args: string[], env: Record<string, string> = {}, killAfterMs?: number, killOnEvent?: { re: RegExp; delayMs: [number, number] }) {
  return new Promise<{ events: [number, string][]; results: any[]; killedAt?: number; ms: number }>((res) => {
    const t0 = Date.now(); const events: [number, string][] = []; const results: any[] = []; let killedAt: number | undefined; let buf = '';
    const c = spawn(process.execPath, [path.join(HERE, 'rolling.ts'), ...args], { cwd: DEV, env: { ...process.env, ...env } });
    const kill = () => { if (c.exitCode === null) { killedAt = Date.now() - t0; c.kill('SIGKILL'); } };
    if (killAfterMs !== undefined) setTimeout(kill, killAfterMs);
    c.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1);
      if (l.startsWith('EVENT ')) { const s = l.slice(6); events.push([Date.now() - t0, s.replace(/^\d+ /, '')]); if (killOnEvent && killOnEvent.re.test(s)) setTimeout(kill, rnd(...killOnEvent.delayMs)); }
      if (l.startsWith('RESULT ')) results.push(JSON.parse(l.slice(7))); } });
    c.stderr.on('data', () => {});
    c.on('exit', () => res({ events, results, killedAt, ms: Date.now() - t0 }));
  });
}
const state = async () => (await run(['state'])).results[0];
async function settleAll(maxMs = 900_000) {
  const t = Date.now(); let last: any;
  for (;;) { last = (await run(['reconcile'])).results[0]; const s = await state(); if (!s.journal || Date.now() - t > maxMs) return { reconcile: last, state: s, waitedMs: Date.now() - t }; await new Promise((r) => setTimeout(r, 20000)); }
}
if (!fs.existsSync(path.join(DEV, '..', 'rolling-addr.txt'))) console.log('deploy', JSON.stringify((await run(['deploy'])).results));
console.log('adopt', JSON.stringify((await run(['adopt'])).results));
const plan = (process.argv[2] ?? 'base:3').split(',').map((p) => { const [k, n] = p.split(':'); return [k, Number(n)] as const; });
const queue: string[] = []; for (const [k, n] of plan) for (let i = 0; i < n; i++) queue.push(k);
queue.sort(() => Math.random() - 0.5); // interleave arms so network conditions are shared
let i = 0;
for (const kind of queue) {
  i++;
  const [mode, arm] = kind === 'base' ? ['none', 'guard'] : kind.split('-');
  const flag = arm === 'plain' ? ['--plain'] : [];
  const before = await state();
  let r;
  if (mode === 'none') r = await run(['call', ...flag]);
  else if (mode === 'close') r = await run(['call', ...flag], {}, rnd(5_000, 35_000));            // tab closed at a random moment while the call is running (~27 s on Preview)
  else r = await run(['call', ...flag], { CUT_NET_AFTER_SUBMIT: '1' }, undefined, { re: /^submitted/, delayMs: [2_000, 20_000] }); // network drops at submit, user gives up 2–20 s later
  const cut = r.killedAt !== undefined || mode === 'net';
  if (cut && arm === 'plain') await new Promise((res) => setTimeout(res, 60_000)); // the wallet may still land it: judge after it had time to
  const after1 = await state();
  const settle = arm === 'guard' ? await settleAll() : { state: after1 };
  const s = settle.state;
  const lateLanding = Number(s.uses) > Number(after1.uses);
  const landed = Number(s.uses) > Number(before.uses);
  const verdict = Number(s.seq) === Number(s.uses) ? (landed ? 'landed+saved' : 'not landed, consistent') : 'LOST (on chain, not saved)';
  if (verdict.startsWith('LOST')) await run(['repair']);
  const bal = r.events.find((e) => e[1] === 'balanced')?.[0]; const sub = r.events.find((e) => e[1].startsWith('submitted'))?.[0]; const saved = r.events.find((e) => e[1] === 'saved')?.[0];
  const rec = { i, kind, killedAt: r.killedAt ?? null, balancedAt: bal ?? null, submittedAt: sub ?? null, sendWindowMs: bal && saved ? saved - bal : null, savedAt: saved ?? null, windowMs: sub && saved ? saved - sub : null,
    before: before.uses, after: s.uses, verdict, lateLanding, reconcile: (settle as any).reconcile?.reconcile ?? null, err: r.results[0]?.err ?? null };
  fs.appendFileSync(LOG, JSON.stringify(rec) + '\n');
  console.log(`#${i} ${kind} kill=${rec.killedAt} bal=${rec.balancedAt} sub=${rec.submittedAt} saved=${rec.savedAt} -> ${verdict}${rec.reconcile ? ' | ' + JSON.stringify(rec.reconcile) : ''}${rec.err ? ' | err ' + rec.err : ''}`);
}
console.log('log', LOG);
