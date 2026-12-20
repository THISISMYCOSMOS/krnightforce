// C-A5: two real OS processes share ONE FileJournalStore directory, ONE private-state store and ONE (fake) chain.
// Three cases, 50 rounds each: (1) both callTx at once, (2) both reconcile at once, (3) one callTx while the other reconciles.
// Checked after every round (journal drained by one process first): landed-state overwrites 0, a live peer's journal
// entry removed 0, landed tx dropped 0, every SucceedEntirely tx is in the stored history, nothing unlanded is stored.
//
//   node test/twoproc/twoproc.ts            (SEED=<n> ROUNDS=<n> CASES=1,2,3 LOG=<file> optional; default log: a fresh <tmp>/twoproc-log-*/twoproc.txt)
//
// The fakes are patterned on test/calltx.unit.ts, but every piece of shared state lives in files so both processes see it:
//   <dir>/journal/   the real FileJournalStore (same password in both)
//   <dir>/ps/<id>    private state {total, txs[]}: candidate = base + this tx id, so the stored txs ARE the save history
//   <dir>/chain/<tx> {status, at, key, base}: the chain decides at submit whether/when the tx lands (at <= TTL)
//   <dir>/violations.jsonl  detectors in both children append here (O_APPEND, one line per write)
// Chain time is wall-clock time (Date.now) in both processes. TTL = build + 400 ms, margin 300 ms, callTx waits 120 ms.
import { fork, type ChildProcess } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, renameSync, existsSync, readdirSync, appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { createCallGuard, FileJournalStore, CallNotStoredError, PendingCallError, keyOf, type JournalEntry, type JournalStore, type GuardEvent } from '../../src/index.ts';

const HERE = fileURLToPath(import.meta.url);
const PASSWORD = 'twoproc-journal-password';
const CONTRACT = 'c-twoproc';
const NETWORK = 'g-twoproc';
const TTL_MS = 400, MARGIN_MS = 300, WAIT_MS = 120, POLL_MS = 10;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- shared files ----------
type PState = { total: number; txs: string[] };
type ChainRec = { status: 'SucceedEntirely' | 'FailEntirely'; at: number; key: string; base: number; by: number };
const readJson = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e: any) { if (e?.code === 'ENOENT') return null; throw e; } };
const writeAtomic = (f: string, v: unknown) => { const t = `${f}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`; writeFileSync(t, JSON.stringify(v)); renameSync(t, f); };
const isPrefix = (a: string[], b: string[]) => a.length <= b.length && a.every((x, i) => b[i] === x);
function chainRecs(dir: string): Map<string, ChainRec> {
  const m = new Map<string, ChainRec>();
  for (const f of readdirSync(path.join(dir, 'chain'))) if (!f.endsWith('.tmp')) { const r = readJson<ChainRec>(path.join(dir, 'chain', f)); if (r) m.set(f, r); }
  return m;
}

// ==================== child ====================
async function child() {
  const dir = process.argv[3]; const role = Number(process.argv[4]); const seed = Number(process.argv[5]);
  let rand = rng(seed * 7919 + role);
  const psDir = path.join(dir, 'ps'), chainDir = path.join(dir, 'chain'), vio = path.join(dir, 'violations.jsonl');
  let ctx = { case: 0, round: 0 };
  const violation = (kind: string, info: unknown) => appendFileSync(vio, JSON.stringify({ kind, role, pid: process.pid, ...ctx, info }) + '\n');

  // private state store with async latency (a real store is async; the latency widens read-decide-write windows)
  const store = {
    get: async (id: string) => { const v = readJson<PState>(path.join(psDir, id)); await sleep(rand() * 10); return v; },
    set: async (id: string, v: PState) => {
      await sleep(rand() * 10);
      const cur = readJson<PState>(path.join(psDir, id));
      // detector: a save must extend the stored history; otherwise a landed (saved) state is being overwritten
      if (cur && !isPrefix(cur.txs, v.txs)) violation('overwrite-landed-state', { id, stored: cur.txs, writing: v.txs });
      writeAtomic(path.join(psDir, id), v);
    },
  };
  const providers: any = {
    privateStateProvider: { forContract: () => store },
    midnightProvider: { submitTx: async (f: any) => {
      // the chain decides now whether and when the tx lands (always at or before its TTL)
      const now = Date.now();
      const b = f.behaviour as string; let rec: ChainRec | null = null;
      if (b === 'now') rec = { status: 'SucceedEntirely', at: now + Math.floor(rand() * 60), key: f.psId, base: f.base, by: role };
      if (b === 'late') rec = { status: 'SucceedEntirely', at: Math.min(f.ttl, now + WAIT_MS + 30 + Math.floor(rand() * 150)), key: f.psId, base: f.base, by: role };
      if (b === 'fail') rec = { status: 'FailEntirely', at: now + Math.floor(rand() * 60), key: f.psId, base: f.base, by: role };
      if (rec) writeAtomic(path.join(chainDir, f.id), rec);
      await sleep(rand() * 5);
      return f.id;
    } },
  };
  let forced: string[] = [];
  const pickBehaviour = () => forced.shift() ?? (() => { const x = rand(); return x < 0.6 ? 'now' : x < 0.8 ? 'late' : x < 0.9 ? 'never' : 'fail'; })();
  const sdk = {
    createUnprovenCallTx: async (_p: any, o: any) => {
      const cur = (await store.get(o.privateStateId)) ?? { total: 0, txs: [] };
      const id = Array.from({ length: 16 }, () => Math.floor(rand() * 256).toString(16).padStart(2, '0')).join('');
      await sleep(rand() * 20); // proving
      return { private: { nextPrivateState: { total: cur.total + 1, txs: [...cur.txs, id] },
        unprovenTx: { id, ttl: Date.now() + TTL_MS, behaviour: pickBehaviour(), psId: o.privateStateId, base: cur.txs.length } } };
    },
    submitTxAsync: async (p: any, o: any) => p.midnightProvider.submitTx(o.unprovenTx),
    inspect: (f: any) => ({ txIds: [f.id], ttl: f.ttl, zswap: [], dust: [] }),
  };
  const chain: any = {
    genesis: async () => NETWORK,
    observe: async (ids: string[]) => {
      const time = new Date(); await sleep(rand() * 3);
      let best: any = null;
      for (const id of ids) { const r = readJson<ChainRec>(path.join(chainDir, id)); if (r && r.at <= time.getTime()) { if (!best || r.status === 'SucceedEntirely') best = { txId: id, status: r.status, blockHeight: r.at % 100000 }; } }
      return { time, found: best, network: NETWORK };
    },
  };

  // journal wrapper: detects "my live entry was removed or replaced by the other process" before each of my writes
  const real = new FileJournalStore(path.join(dir, 'journal'), PASSWORD);
  const mine = new Map<string, { id: string; phase: string; txIds?: string[]; ttl?: string }>();
  async function checkMine(key: string, where: string) {
    const m = mine.get(key); if (!m) return;
    let cur: JournalEntry | null | 'unreadable';
    try { cur = await real.get(key); } catch { cur = 'unreadable'; }
    if (cur !== 'unreadable' && cur?.id === m.id) return;
    mine.delete(key);
    // legitimate only if the peer settled it from the chain: landed and saved, or provably can no longer land
    let legit = false; let why = '';
    if (m.phase === 'submitting' || m.phase === 'submitted') {
      for (const t of m.txIds ?? []) {
        const r = readJson<ChainRec>(path.join(chainDir, t));
        if (r?.status === 'SucceedEntirely') { legit = storedHas(t); why = legit ? 'landed and saved' : 'landed but NOT saved'; }
        else { legit = Date.now() > Date.parse(m.ttl!) + MARGIN_MS; why = legit ? 'past TTL+margin' : `not landed (${r?.status ?? 'none'}) and before TTL+margin`; }
      }
    } else why = `pre-submit (${m.phase}) entry of a live owner`;
    if (!legit) violation('peer-removed-live-entry', { where, key: key.slice(0, 12), myId: m.id, phase: m.phase, now: cur === 'unreadable' ? 'unreadable' : cur ? `other id ${cur.id.slice(0, 8)} (${cur.phase})` : 'gone', why });
  }
  const storedHas = (t: string) => readdirSync(psDir).some((f) => !f.endsWith('.tmp') && readJson<PState>(path.join(psDir, f))?.txs.includes(t));
  // SABOTAGE (self-check of this test only, never in the C-A5 run): create=ignore O_EXCL, remove=ignore the id
  const sabotage = process.env.SABOTAGE ?? '';
  const journal: JournalStore = {
    create: async (e) => { if (sabotage === 'create') await real.remove(e.key); const ok = await real.create(e); if (ok) mine.set(e.key, { id: e.id, phase: e.phase }); return ok; },
    put: async (e) => { await checkMine(e.key, `before put(${e.phase})`); await real.put(e); mine.set(e.key, { id: e.id, phase: e.phase, txIds: e.txIds, ttl: e.ttl }); },
    get: (k) => real.get(k),
    list: () => real.list(),
    remove: async (k, id) => { await real.remove(k, sabotage === 'remove' ? undefined : id); const m = mine.get(k); if (m && (id === undefined || m.id === id)) mine.delete(k); },
  };

  const outcomes: Record<string, number> = {};
  const bump = (k: string) => { outcomes[k] = (outcomes[k] ?? 0) + 1; };
  const onEvent = (e: GuardEvent) => {
    if (e.kind !== 'settled' || !('txIds' in e.entry)) return;
    for (const t of e.entry.txIds ?? []) {
      const r = readJson<ChainRec>(path.join(chainDir, t));
      if (e.outcome === 'dropped' && r?.status === 'SucceedEntirely') violation('dropped-landed-tx', { tx: t, detail: e.detail });
      if (e.outcome === 'stored' && r?.status !== 'SucceedEntirely') violation('stored-unlanded-tx', { tx: t, detail: e.detail });
    }
  };
  const g = createCallGuard(providers, { journal, sdk, chain, waitMs: WAIT_MS, pollMs: POLL_MS, ttlMarginMs: MARGIN_MS, onEvent });

  async function oneCall(psId: string) {
    try { await g.callTx({ contractAddress: CONTRACT, privateStateId: psId, circuitId: 'inc', args: [] }); bump('call:stored'); }
    catch (e: any) {
      if (e instanceof CallNotStoredError) bump(`call:${e.outcome}`);
      else if (e instanceof PendingCallError) bump('call:refused-busy');
      else { bump('call:error'); violation('callTx-unexpected-error', { msg: String(e?.message ?? e).slice(0, 300) }); }
    }
    await checkMine(keyOf(CONTRACT, psId), 'after callTx');
  }
  async function oneReconcile() {
    try { for (const r of await g.reconcile()) bump(`rec:${r.outcome}`); }
    catch (e: any) { bump('rec:error'); violation('reconcile-threw', { msg: String(e?.message ?? e).slice(0, 300) }); }
  }
  const waitStart = async (at: number, jitter: number) => { await sleep(Math.max(0, at - Date.now())); await sleep(rand() * jitter); };

  process.on('message', async (m: any) => {
    ctx = { case: m.case, round: m.round };
    rand = rng(seed * 7919 + role * 104729 + m.case * 1000 + m.round);
    for (const k of Object.keys(outcomes)) delete outcomes[k];
    try {
      if (m.op === 'call') {
        forced = [...(m.forced ?? [])];
        await waitStart(m.startAt, m.jitter);
        for (let i = 0; i < m.n; i++) await oneCall(m.psIds[i % m.psIds.length]);
      } else if (m.op === 'reconcileLoop') {
        await waitStart(m.startAt, m.jitter);
        const end = Date.now() + m.maxMs; let iters = 0;
        for (;;) {
          await oneReconcile(); iters++;
          if (m.stopFile && existsSync(m.stopFile)) { await oneReconcile(); break; }
          if (!m.stopFile && (await real.list()).entries.length === 0 && iters >= 2) break;
          if (Date.now() > end) break;
          await sleep(rand() * 15);
        }
        bump(`rec:iterations=${iters}`);
      } else if (m.op === 'housekeep') {
        const end = Date.now() + 5000;
        while ((await real.list()).entries.length && Date.now() < end) { await oneReconcile(); await sleep(40); }
      } else if (m.op === 'exit') { process.exit(0); }
      process.send!({ ok: true, outcomes: { ...outcomes } });
    } catch (e: any) { process.send!({ ok: false, error: String(e?.stack ?? e) }); }
  });
  process.send!({ ready: true });
}

// ==================== parent ====================
async function parent() {
  const seed = Number(process.env.SEED ?? Date.now() % 1_000_000);
  const rounds = Number(process.env.ROUNDS ?? 50);
  const cases = (process.env.CASES ?? '1,2,3').split(',').map(Number);
  const dir = mkdtempSync(path.join(tmpdir(), 'twoproc-'));
  // Default log in the temp dir: a rerun never overwrites a committed log under test/logs (give LOG= to keep one).
  const logFile = process.env.LOG ?? path.join(mkdtempSync(path.join(tmpdir(), 'twoproc-log-')), 'twoproc.txt');
  for (const d of ['journal', 'ps', 'chain']) mkdirSync(path.join(dir, d), { recursive: true });
  const vioFile = path.join(dir, 'violations.jsonl'); writeFileSync(vioFile, '');
  const lines: string[] = [];
  const log = (s: string) => { console.log(s); lines.push(s); };
  const sh = (c: string) => { try { return execSync(c, { cwd: path.dirname(HERE), encoding: 'utf8' }).trim(); } catch { return '?'; } };
  log(`# twoproc C-A5  ${new Date().toISOString()}`);
  log(`# commit ${sh('git rev-parse --short HEAD')}; src/ working tree: ${sh('git status --short -- ../../src | tr "\\n" " "') || 'clean'}`);
  log(`# node ${process.version}, ${process.platform}; seed ${seed}; rounds ${rounds}; dir ${dir}`);
  if (process.env.SABOTAGE) log(`# SABOTAGE=${process.env.SABOTAGE}: self-check run with a deliberately broken journal wrapper; expected to FAIL`);
  log(`# TTL ${TTL_MS} ms, margin ${MARGIN_MS} ms, waitMs ${WAIT_MS}, pollMs ${POLL_MS}; behaviours now 60% late 20% never 10% fail 10% (unless forced)`);

  const kids: ChildProcess[] = [];
  const pending = new Map<ChildProcess, (m: any) => void>();
  for (const role of [0, 1]) {
    const c = fork(HERE, ['child', dir, String(role), String(seed)], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    c.on('message', (m: any) => { const r = pending.get(c); if (r) { pending.delete(c); r(m); } });
    c.on('exit', (code) => { if (code) { log(`child ${role} exited with ${code}`); process.exitCode = 1; } });
    kids.push(c);
  }
  const ask = (c: ChildProcess, m: any) => new Promise<any>((res) => { pending.set(c, res); if (m) c.send(m); });
  await Promise.all(kids.map((c) => ask(c, null))); // ready
  log(`# children pid ${kids[0].pid} and ${kids[1].pid} (separate OS processes)`);
  const verifier = new FileJournalStore(path.join(dir, 'journal'), PASSWORD);
  const prng = rng(seed);
  let vioSeen = 0;
  const summary: string[] = [];
  let anyFail = false;

  async function verify(caseNo: number, round: number, keys: string[]) {
    const bad: string[] = [];
    const left = await verifier.list();
    if (left.entries.length || left.unreadable.length) bad.push(`journal not drained: ${left.entries.map((e) => `${e.phase}/${e.id.slice(0, 8)}`).join(',')} unreadable ${left.unreadable.length}`);
    const recs = chainRecs(dir);
    for (const k of keys) {
      const st = readJson<PState>(path.join(dir, 'ps', k)) ?? { total: 0, txs: [] };
      const landed = [...recs].filter(([, r]) => r.key === k && r.status === 'SucceedEntirely').map(([t]) => t);
      const lost = landed.filter((t) => !st.txs.includes(t));
      const wrong = st.txs.filter((t) => !landed.includes(t));
      if (lost.length) bad.push(`${k}: landed but not in stored history: ${lost.map((t) => t.slice(0, 8)).join(',')}`);
      if (wrong.length) bad.push(`${k}: stored but never landed: ${wrong.map((t) => t.slice(0, 8)).join(',')}`);
      if (new Set(st.txs).size !== st.txs.length || st.total !== st.txs.length) bad.push(`${k}: history malformed total=${st.total} txs=${st.txs.length}`);
      const bases = new Map<number, number>();
      for (const [, r] of recs) if (r.key === k && r.status === 'SucceedEntirely') bases.set(r.base, (bases.get(r.base) ?? 0) + 1);
      for (const [b, n] of bases) if (n > 1) bad.push(`${k}: ${n} landed txs built on the same base (history length ${b}): two calls were open at once`);
    }
    const all = readFileSync(vioFile, 'utf8').split('\n').filter(Boolean);
    for (const v of all.slice(vioSeen)) bad.push(`detector: ${v.slice(0, 400)}`);
    vioSeen = all.length;
    return bad;
  }

  const caseNames: Record<number, string> = { 1: 'concurrent callTx', 2: 'concurrent reconcile', 3: 'callTx in one process while the other reconciles' };
  for (const caseNo of cases) {
    log(`\n## case ${caseNo}: ${caseNames[caseNo]}`);
    let clean = 0; const totals: Record<string, number> = {};
    const add = (o: Record<string, number>) => { for (const [k, v] of Object.entries(o)) if (!k.startsWith('rec:iterations')) totals[k] = (totals[k] ?? 0) + v; };
    for (let round = 1; round <= rounds; round++) {
      const base = { case: caseNo, round };
      const startAt = Date.now() + 40;
      let keys: string[]; let res: any[];
      if (caseNo === 1) {
        // both processes call the same private state(s) at the same moment, two calls each
        keys = prng() < 0.5 ? ['psA'] : ['psA', 'psB'];
        res = await Promise.all(kids.map((c) => ask(c, { ...base, op: 'call', psIds: keys, n: 2, startAt, jitter: 15 })));
      } else if (caseNo === 2) {
        // process 0 leaves submitted entries (tx lands after callTx gave up, never lands, or FailEntirely), then both reconcile at once
        keys = ['psA', 'psB', 'psC'];
        const pool = ['late', 'late', 'never', 'fail', 'now'];
        const forced = keys.map(() => pool[Math.floor(prng() * pool.length)]);
        const setup = await ask(kids[0], { ...base, op: 'call', psIds: keys, n: keys.length, forced, startAt: 0, jitter: 0 });
        add(setup.outcomes ?? {});
        res = await Promise.all(kids.map((c) => ask(c, { ...base, op: 'reconcileLoop', maxMs: 1500, startAt: Date.now() + 20, jitter: 10 })));
      } else {
        // roles alternate: the caller makes 3 calls on one private state, the other reconciles in a loop until it is done
        keys = ['psA']; const caller = kids[round % 2], rec = kids[1 - (round % 2)];
        const stopFile = path.join(dir, `stop-${caseNo}-${round}`);
        const pr = ask(rec, { ...base, op: 'reconcileLoop', stopFile, maxMs: 10_000, startAt, jitter: 5 });
        const pc = ask(caller, { ...base, op: 'call', psIds: keys, n: 3, startAt, jitter: 10 });
        const rc = await pc; writeFileSync(stopFile, '');
        res = [rc, await pr];
      }
      for (const r of res) { if (!r.ok) { log(`round ${round}: child error ${r.error}`); anyFail = true; } add(r.outcomes ?? {}); }
      const hk = await ask(kids[0], { ...base, op: 'housekeep' }); add(Object.fromEntries(Object.entries(hk.outcomes ?? {}).map(([k, v]) => [`housekeep ${k}`, v as number])));
      const bad = await verify(caseNo, round, keys);
      if (bad.length) { anyFail = true; log(`round ${round}: FAIL`); for (const b of bad) log(`  ${b}`); }
      else clean++;
    }
    const tline = Object.entries(totals).sort().map(([k, v]) => `${k}=${v}`).join(' ');
    log(`outcomes: ${tline}`);
    const line = `case ${caseNo} (${caseNames[caseNo]}): ${clean}/${rounds} rounds clean`;
    log(line); summary.push(line);
  }
  // overall counters straight from the shared files
  const recs = chainRecs(dir);
  const landed = [...recs.values()].filter((r) => r.status === 'SucceedEntirely').length;
  log(`\n## summary (seed ${seed})`);
  for (const s of summary) log(s);
  const v = readFileSync(vioFile, 'utf8').split('\n').filter(Boolean);
  const byKind: Record<string, number> = {};
  for (const x of v) { const k = JSON.parse(x).kind; byKind[k] = (byKind[k] ?? 0) + 1; }
  log(`txs on chain ${recs.size} (SucceedEntirely ${landed}); detector hits: ${Object.keys(byKind).length ? Object.entries(byKind).map(([k, n]) => `${k}=${n}`).join(' ') : 'none'}`);
  log(anyFail ? 'RESULT: FAIL' : 'RESULT: PASS (landed-state overwrite 0, live peer entry removed 0, landed tx dropped 0)');
  for (const c of kids) c.send({ op: 'exit', case: 0, round: 0 });
  writeFileSync(logFile, lines.join('\n') + '\n');
  console.log(`log: ${logFile}`);
  if (!process.env.KEEP) rmSync(dir, { recursive: true, force: true });
  process.exitCode = anyFail ? 1 : 0;
}

if (process.argv[2] === 'child') await child(); else await parent();
