// Property-based checks of docs/INVARIANTS.md. node test/invariants.prop.ts
//  A. decide() over arbitrary entries and observations (I1 I2 I7 I8 I14 I15 I17 + time monotonicity).
//  B. regressions for gaps found while writing the invariants (I18 concurrent settle, I19 in-memory vs durable entry,
//     runtime checks I5 / I12-I13).
//  C. random scenarios: createGuardCore + MemoryJournalStore + fake SDK + a fake chain that lands, never lands, fails,
//     partly fails, lags, goes down; calls cut at random points (crash = the call hangs forever and its process dies,
//     or an injected throw); random reconcile / resolve / discard / restart / network reset. After every step the
//     journal, the private states and the events are checked against a reference model of what the chain did.
// Set FC_SEED / FC_RUNS to replay or widen a run.
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import { decide, type EntryFacts, type Observation, type Decision } from '../src/core/decide.ts';
import { checkDecision, InvariantError } from '../src/core/invariants.ts';
import { createGuardCore, CallNotStoredError, PendingCallError, type GuardEvent } from '../src/guard.ts';
import { createCallGuard } from '../src/index.ts';
import { MemoryJournalStore } from '../src/journal/memory.ts';
import { BUSY, type JournalEntry, type JournalStore, type Liveness } from '../src/core/types.ts';
import { keyOf, stateHash } from '../src/core/hash.ts';

const T0 = Date.parse('2026-12-19T12:00:00Z');
const H = 3_600_000;
const seed = process.env.FC_SEED ? Number(process.env.FC_SEED) : undefined;
const modelOnly = process.env.FC_ONLY === 'model'; // mutation testing of the model alone
const runs = (n: number) => (process.env.FC_RUNS ? Number(process.env.FC_RUNS) : n);
const OUTCOMES = new Set(['stored', 'dropped', 'pending', 'offline', 'undecidable', 'conflict', 'busy', 'unreadable', 'foreign']);
// outcome -> actions decide() may pair it with (decision table in DESIGN.md)
const ACTIONS: Record<string, string[]> = { stored: ['save', 'delete'], dropped: ['delete'], pending: ['none'], offline: ['none'], undecidable: ['none'], conflict: ['none'], busy: ['none'], foreign: ['none'] };

// ───────────────────────── A. decide() ─────────────────────────
const hashA = fc.option(fc.constantFrom('h0', 'h1', 'h2'), { nil: undefined });
const isoA = fc.integer({ min: -H, max: H }).map((d) => new Date(T0 + d).toISOString());
const submittedA = fc.record({
  phase: fc.constantFrom('submitting' as const, 'submitted' as const),
  prevHash: hashA, nextHash: hashA,
  txIds: fc.option(fc.array(fc.constantFrom('t1', 't2'), { maxLength: 2 }), { nil: undefined }),
  ttl: fc.option(isoA, { nil: undefined }),
  network: fc.option(fc.constantFrom('gA', 'gB'), { nil: undefined }),
});
const preA = fc.record({ phase: fc.constantFrom('reserved' as const, 'built' as const), prevHash: hashA, nextHash: hashA });
const foundA = fc.option(fc.record({ txId: fc.constantFrom('t1', 't2'), status: fc.constantFrom('SucceedEntirely' as const, 'FailFallible' as const, 'FailEntirely' as const), blockHeight: fc.nat(100) }), { nil: null });
const chainA = fc.oneof(
  fc.record({ ok: fc.constant(false as const), why: fc.constantFrom('timeout', 'ECONNREFUSED') }),
  fc.record({ ok: fc.constant(true as const), answer: fc.record({ time: fc.integer({ min: -2 * H, max: 2 * H }).map((d) => new Date(T0 + d)), found: foundA }), network: fc.option(fc.constantFrom('gA', 'gB'), { nil: undefined }) }),
);
const postObsA = fc.record({ pre: fc.constant(false as const), chain: chainA, storedHash: hashA });
const preObsA = fc.record({ pre: fc.constant(true as const), ownerAlive: fc.boolean() });
const marginA = fc.integer({ min: 0, max: 300_000 });
const caseA = fc.oneof(fc.tuple(preA as fc.Arbitrary<EntryFacts>, preObsA as fc.Arbitrary<Observation>), fc.tuple(submittedA as fc.Arbitrary<EntryFacts>, postObsA as fc.Arbitrary<Observation>));

function prop(name: string, arb: fc.Arbitrary<any>, p: (...a: any[]) => void, n = 3000) {
  if (modelOnly) return;
  fc.assert(fc.property(arb, (a: any) => { p(...a); }), { numRuns: runs(n), seed });
  console.log(`ok prop ${name}`);
}
const asEntry = (e: EntryFacts) => ({ key: 'k', id: 'i', contractAddress: 'c', privateStateId: 'p', circuitId: 'x', owner: { pid: 1, host: 'h', run: 'r' }, createdAt: '', updatedAt: '', ...e }) as JournalEntry;

// I15: total (every well-formed input gets a decision from the table) and deterministic and pure.
prop('I15 decide is total, deterministic and pure', fc.tuple(caseA, marginA), ([e, o], m) => {
  const e0 = structuredClone(e), o0 = structuredClone(o);
  const d = decide(e, o, m);
  assert.ok(OUTCOMES.has(d.outcome) && ACTIONS[d.outcome]?.includes(d.action) && typeof d.detail === 'string', JSON.stringify(d));
  assert.deepEqual(decide(e, o, m), d);
  assert.deepEqual(structuredClone(e), e0); assert.deepEqual(structuredClone(o), o0); // (fast-check records have a null prototype)
});
prop('I15 an observation of the wrong kind is refused, never guessed', fc.tuple(fc.oneof(fc.tuple(preA, postObsA), fc.tuple(submittedA, preObsA)), marginA), ([e, o], m) => {
  assert.throws(() => decide(e as EntryFacts, o as Observation, m), /decide: /);
});
// I1: delete only with proof.
prop('I1 delete only with chain proof or a dead pre-submit owner', fc.tuple(caseA, marginA), ([e, o], m) => {
  const d = decide(e, o, m);
  if (d.action !== 'delete') return;
  if (o.pre) { assert.equal(o.ownerAlive, false); return; }
  assert.ok(o.chain.ok, 'delete without an answer');
  const f = o.chain.answer.found;
  const proof = f ? f.status === 'FailEntirely' || (f.status === 'SucceedEntirely' && o.storedHash === e.nextHash)
    : o.chain.answer.time.getTime() > Date.parse(e.ttl!) + m;
  assert.ok(proof, JSON.stringify({ e, o, d }));
});
// I2 + I8: save only on SucceedEntirely over exactly the state the call started from.
prop('I2/I8 save only on SucceedEntirely and only over prevHash', fc.tuple(caseA, marginA), ([e, o], m) => {
  const d = decide(e, o, m);
  if (o.pre) { assert.notEqual(d.action, 'save'); return; }
  if (d.action === 'save') {
    assert.ok(o.chain.ok && o.chain.answer.found?.status === 'SucceedEntirely');
    assert.equal(o.storedHash, e.prevHash); assert.notEqual(o.storedHash, e.nextHash);
  }
  const landed = o.chain.ok && o.chain.answer.found?.status === 'SucceedEntirely' && e.txIds?.length && e.ttl && !(e.network && o.chain.network && e.network !== o.chain.network);
  assert.equal(d.outcome === 'conflict', !!landed && o.storedHash !== e.prevHash && o.storedHash !== e.nextHash);
});
// I7: no answer, no change.
prop('I7 no chain answer => no action', fc.tuple(submittedA, postObsA.filter((o) => !o.chain.ok), marginA), (e, o, m) => {
  const d = decide(e, o, m);
  assert.equal(d.action, 'none'); assert.ok(d.outcome === 'offline' || d.outcome === 'undecidable');
});
// I14: foreign entries are kept.
prop('I14 another network => foreign, kept', fc.tuple(submittedA, postObsA, marginA), (e, o, m) => {
  const d = decide(e, o, m);
  const foreign = o.chain.ok && e.network && o.chain.network && e.network !== o.chain.network;
  if (foreign) assert.equal(d.action, 'none');
  if (foreign && e.txIds?.length && e.ttl) assert.equal(d.outcome, 'foreign');
});
// I17: retryAfterMs exactly for pending, never negative.
prop('I17 retryAfterMs defined iff pending, and >= 0', fc.tuple(caseA, marginA), ([e, o], m) => {
  const d = decide(e, o, m);
  assert.equal(d.retryAfterMs !== undefined, d.outcome === 'pending');
  if (d.outcome === 'pending') assert.ok(Number.isFinite(d.retryAfterMs) && d.retryAfterMs! >= 0, String(d.retryAfterMs));
});
// Time only moves a missing tx towards dropped, never back: pending at t => pending at any earlier t; dropped => dropped later.
prop('I1 time-monotone: a later chain time never revives, an earlier one never drops', fc.tuple(submittedA, postObsA.filter((o) => o.chain.ok && !o.chain.answer.found), marginA, fc.integer({ min: 0, max: 2 * H })), (e, o, m, dt) => {
  const at = (ms: number) => decide(e, { ...o, chain: { ...(o.chain as any), answer: { time: new Date(ms), found: null } } }, m).outcome;
  const t = (o.chain as any).answer.time.getTime();
  if (at(t) === 'dropped') assert.equal(at(t + dt), 'dropped');
  if (at(t) === 'pending') assert.equal(at(t - dt), 'pending');
});
// The runtime restatement (src/core/invariants.ts checkDecision) accepts every decision decide() makes.
// Domain: guard.ts always reads storedHash when the chain shows SucceedEntirely (decide's precondition, INVARIANTS.md I15).
const guardDomain = ([e, o]: [EntryFacts, Observation]) => o.pre || !(o.chain.ok && o.chain.answer.found?.status === 'SucceedEntirely') || o.storedHash !== undefined;
prop('runtime checkDecision accepts every decide() result', fc.tuple(caseA.filter(guardDomain), marginA), ([e, o], m) => {
  checkDecision(asEntry(e), o, decide(e, o, m), m);
});
// ... and rejects the unsafe ones (a decision table edited by mistake).
if (!modelOnly) {
  const e = asEntry({ phase: 'submitted', prevHash: 'h0', nextHash: 'h1', txIds: ['t1'], ttl: new Date(T0).toISOString() });
  const ok = (found: any, storedHash?: string): Observation => ({ pre: false, chain: { ok: true, answer: { time: new Date(T0), found } }, storedHash });
  const bad: [Observation, Decision][] = [
    [ok(null), { outcome: 'dropped', action: 'delete', detail: '' }],                                                   // empty, before TTL+margin
    [{ pre: false, chain: { ok: false, why: 'x' } }, { outcome: 'dropped', action: 'delete', detail: '' }],               // no answer
    [ok({ txId: 't1', status: 'FailFallible' }), { outcome: 'stored', action: 'save', detail: '' }],                     // save on FailFallible
    [ok({ txId: 't1', status: 'SucceedEntirely' }, 'h9'), { outcome: 'stored', action: 'save', detail: '' }],            // overwrite
    [{ pre: true, ownerAlive: true }, { outcome: 'dropped', action: 'delete', detail: '' }],                             // live owner
  ];
  for (const [o, d] of bad) assert.throws(() => checkDecision({ ...e, phase: o.pre ? 'built' : 'submitted' }, o, d, 120_000), InvariantError);
  console.log('ok runtime checkDecision rejects 5 unsafe decisions');
}
// Boundary noted in INVARIANTS.md (I17): exactly at TTL + margin the entry is still pending, with retryAfterMs 0.
if (!modelOnly) assert.deepEqual(decide({ phase: 'submitted', txIds: ['t'], ttl: new Date(T0).toISOString() }, { pre: false, chain: { ok: true, answer: { time: new Date(T0 + 1000), found: null } } }, 1000).retryAfterMs, 0);
if (!modelOnly) console.log('ok I17 boundary: chain time == TTL + margin -> pending, retryAfterMs 0 (documented)');

// ───────────────────────── B. regressions ─────────────────────────
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const TTL = T0 + H;
const v = (total: number, tag: string, from: string | null = null) => ({ total, tag, from });
function rig(opts: { slowFirstGet?: boolean; failPut?: string } = {}) {
  const store = new Map<string, any>(); const chain = new Map<string, any>(); let slow = !!opts.slowFirstGet; let n = 0;
  const j = new MemoryJournalStore(); const put = j.put.bind(j); let failPut = opts.failPut;
  j.put = async (e: JournalEntry) => { if (e.phase === failPut) { failPut = undefined; throw new Error('disk full'); } return put(e); };
  const providers: any = {
    privateStateProvider: { forContract: () => ({
      get: async (k: string) => { const x = store.get(k) ?? null; if (slow) { slow = false; await sleep(40); } return x; },
      set: async (k: string, x: unknown) => { store.set(k, x); } }) },
    midnightProvider: { submitTx: async (f: any) => { chain.set(f.id, { status: 'SucceedEntirely', blockHeight: 1 }); return f.id; } },
  };
  const sdk = { createUnprovenCallTx: async () => { const cur = store.get('ps'); const id = `tx${++n}`; return { private: { nextPrivateState: v(cur.total + 1, id, cur.tag), unprovenTx: { id, ttl: TTL } } }; },
    submitTxAsync: async (p: any, o: any) => p.midnightProvider.submitTx(o.unprovenTx), inspect: (f: any) => ({ txIds: [f.id], ttl: f.ttl, zswap: [], dust: [] }) };
  const fake: any = { observe: async (ids: string[]) => { for (const id of ids) { const r = chain.get(id); if (r) return { time: new Date(T0), found: { txId: id, ...r } }; } return { time: new Date(T0), found: null }; }, genesis: async () => 'g' };
  return { store, chain, j, providers, sdk, fake };
}
const callOpts = { contractAddress: 'c', privateStateId: 'ps', circuitId: 'x' };
if (!modelOnly) {
  // I18. Before: Node liveness had no in-process lock, so two reconciles (or reconcile + callTx's own settle) could settle
  // the same entry at once. A stale one read the old stored state, a new call landed and saved, then the stale one saved
  // its candidate over it: a landed SucceedEntirely state was lost (final total 1 instead of 2).
  const r = rig({ slowFirstGet: true });
  const v0 = v(0, 'init'), v1 = v(1, 'tx0', 'init');
  r.store.set('ps', v0); r.chain.set('tx0', { status: 'SucceedEntirely', blockHeight: 1 });
  await r.j.create({ key: keyOf('c', 'ps'), id: 'e1', contractAddress: 'c', privateStateId: 'ps', circuitId: 'x', phase: 'submitted', owner: { pid: 1, host: 'h', run: 'r' },
    prevHash: stateHash(v0), nextHash: stateHash(v1), nextPrivateState: v1, txIds: ['tx0'], ttl: new Date(TTL).toISOString(), network: 'g', createdAt: 'a', updatedAt: 'a' });
  const g = createCallGuard(r.providers, { journal: r.j, chain: r.fake, sdk: r.sdk, waitMs: 5, pollMs: 1 });
  const slowOne = g.reconcile();
  await sleep(5);
  await g.reconcile();
  const second = await g.callTx(callOpts).then((x) => x, (e) => e);
  await slowOne;
  const landedAll = second?.status === 'SucceedEntirely' ? 2 : 1; // if the second call landed, its state must be the stored one
  assert.equal(r.store.get('ps').total, landedAll, 'a landed state was overwritten by a stale concurrent settle');
  console.log(`ok I18 concurrent settle in one process: serialized (second call ${second?.status ?? second?.constructor?.name}), no landed state overwritten`);
}
if (!modelOnly) {
  // I19. Before: update() changed the in-memory entry before journal.put. A failed write at 'submitting' (nothing sent)
  // left memory saying submitting and the journal saying built: callTx threw CallNotStoredError('pending', "can still
  // land") for a tx that was never sent, and the live-owned 'built' entry blocked this private state for maxBuildMs (30 min).
  const r = rig({ failPut: 'submitting' }); r.store.set('ps', v(0, 'init'));
  const g = createCallGuard(r.providers, { journal: r.j, chain: r.fake, sdk: r.sdk, waitMs: 5, pollMs: 1 });
  const e1 = await g.callTx(callOpts).then(() => null, (e) => e);
  assert.ok(e1 && !(e1 instanceof CallNotStoredError) && /disk full/.test(e1.message), `wrong report: ${e1?.message}`);
  assert.equal((await r.j.list()).entries.length, 0, 'reservation left behind');
  assert.equal((await g.callTx(callOpts)).status, 'SucceedEntirely');
  console.log('ok I19 journal write fails before submit: error reported as is, slot freed, next call goes through');
}
if (!modelOnly) {
  // I5 runtime check: a private state store that "saves" without saving must not lose the journal entry.
  const r = rig(); r.store.set('ps', v(0, 'init'));
  r.providers.privateStateProvider = { forContract: () => ({ get: async (k: string) => r.store.get(k) ?? null, set: async () => {} }) };
  const g = createCallGuard(r.providers, { journal: r.j, chain: r.fake, sdk: r.sdk, waitMs: 5, pollMs: 1 });
  await assert.rejects(g.callTx(callOpts), (e: any) => e instanceof InvariantError && e.id === 'I5');
  assert.equal((await r.j.list()).entries.length, 1); console.log('ok I5 runtime: save that did not persist -> InvariantError, journal entry kept');
}
if (!modelOnly) {
  // I12/I13 runtime check: an SDK that hands a second, different tx to submitTx after the first was accepted must not
  // rewind the journal to 'submitting' or forget the first tx id (it may land). midnight-js 6 calls submitTx once.
  const r = rig(); r.store.set('ps', v(0, 'init'));
  r.sdk.submitTxAsync = async (p: any, o: any) => { await p.midnightProvider.submitTx(o.unprovenTx); return p.midnightProvider.submitTx({ ...o.unprovenTx, id: 'other' }); };
  r.chain.clear(); r.providers.midnightProvider.submitTx = async (f: any) => f.id; // nothing lands yet
  const g = createCallGuard(r.providers, { journal: r.j, chain: r.fake, sdk: r.sdk, waitMs: 5, pollMs: 1 });
  await assert.rejects(g.callTx(callOpts), (e: any) => e instanceof InvariantError && e.id === 'I12');
  const left = (await r.j.list()).entries; assert.equal(left[0]?.phase, 'submitted'); assert.deepEqual(left[0]?.txIds, ['tx1']);
  console.log('ok I12/I13 runtime: second submit refused before it leaves; journal stays submitted with the first tx id');
}

// ───────────────────────── C. random scenarios ─────────────────────────
type Fate = 'land' | 'never' | 'fail' | 'partial';
type Cut = { kind: 'crash' | 'fail'; point: string; nth: number } | null;
const CRASH_POINTS = ['build', 'inspect', 'put:built:before', 'put:built:after', 'put:submitting:before', 'put:submitting:after', 'submit:before', 'submit:after',
  'put:submitted:before', 'put:submitted:after', 'observe', 'psget', 'set:before', 'set:after', 'remove:before', 'remove:after', 'create:after'];
const FAIL_POINTS = ['build', 'put:built:before', 'put:submitting:before', 'put:submitted:before', 'observe', 'psget', 'set:before', 'remove:before', 'set:noop'];
const cutA: fc.Arbitrary<Cut> = fc.option(fc.oneof(
  fc.record({ kind: fc.constant('crash' as const), point: fc.constantFrom(...CRASH_POINTS), nth: fc.integer({ min: 1, max: 2 }) }),
  fc.record({ kind: fc.constant('fail' as const), point: fc.constantFrom(...FAIL_POINTS), nth: fc.integer({ min: 1, max: 2 }) }),
), { nil: null, freq: 4 }); // a cut in about 1 of 4 operations
const callA = fc.record({
  t: fc.constant('call' as const), ps: fc.constantFrom('a', 'b'), delta: fc.integer({ min: 1, max: 9 }),
  fate: fc.constantFrom<Fate>('land', 'land', 'land', 'land', 'land', 'never', 'fail', 'partial'),
  landSec: fc.oneof({ weight: 5, arbitrary: fc.constant(0) }, fc.constant(-1), fc.integer({ min: 0, max: 900 })), lagSec: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, fc.integer({ min: 0, max: 60 }), fc.constant(60)), // -1: lands exactly at its TTL
  ttlSec: fc.integer({ min: 30, max: 600 }), noTtl: fc.integer({ min: 0, max: 9 }).map((x) => x === 0), multiId: fc.boolean(),
  node: fc.constantFrom('ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'reject', 'lost', 'arrivedErr'), cut: cutA,
});
const stepA = fc.oneof(
  { weight: 18, arbitrary: callA },
  { weight: 9, arbitrary: fc.record({ t: fc.constant('advance' as const), sec: fc.oneof(fc.integer({ min: 1, max: 120 }), fc.integer({ min: 100, max: 1200 })) }) },
  { weight: 6, arbitrary: fc.record({ t: fc.constant('nearTtl' as const), sec: fc.integer({ min: -5, max: 200 }) }) }, // chain time to the newest tx's TTL + sec: the boundary
  { weight: 4, arbitrary: fc.record({ t: fc.constant('indexer' as const), down: fc.integer({ min: 0, max: 9 }).map((x) => x < 3) }) },
  { weight: 12, arbitrary: fc.record({ t: fc.constant('reconcile' as const), cut: cutA }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('reconcile2' as const) }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('race' as const), call: callA.map((c) => ({ ...c, cut: null })) }) },
  { weight: 6, arbitrary: fc.record({ t: fc.constant('resolve' as const), ps: fc.constantFrom('a', 'b'), action: fc.constantFrom('store', 'drop', 'set') }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('restart' as const) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('reset' as const) }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('discard' as const), ps: fc.constantFrom('a', 'b') }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('external' as const), ps: fc.constantFrom('a', 'b'), delta: fc.integer({ min: 1, max: 9 }) }) }, // the app (or another device) writes the private state itself
);
type Step = any;
const MARGIN = 120_000;

const stats = new Map<string, number>(); // shows the scenarios are not vacuous
const count = (k: string) => stats.set(k, (stats.get(k) ?? 0) + 1);
interface Tx { ids: string[]; tag: string; ps: string; ttl: number; fate: Fate; landSec: number; lagSec: number; node: string; arrived: boolean; landAt?: number; network: string; entryId?: string }

async function scenario(steps: Step[]) {
  const W = {
    now: T0, genesis: 'g0', down: false, n: 0,
    state: new Map<string, any>([['a', v(0, 'init-a')], ['b', v(0, 'init-b')]]),
    delta: new Map<string, number>([['init-a', 0], ['init-b', 0]]),
    parent: new Map<string, string | null>([['init-a', null], ['init-b', null]]),
    byId: new Map<string, Tx>(), byTag: new Map<string, Tx>(), txs: [] as Tx[],
    human: new Set<string>(),       // tags the developer handled with resolve/discard
    humanSet: new Set<string>(),    // states written by resolve({ set })
    external: new Set<string>(),    // states written outside call-guard
    knownLeft: new Set<string>(), // reservations left by a failed journal.remove (known gap I20)
    inResolve: false, cut: null as Cut, cutCount: 0, hung: null as null | (() => void),
    violations: [] as string[], log: [] as string[],
  };
  const bad = (m: string) => { W.violations.push(m); };
  const inner = new MemoryJournalStore();
  const rawGet = (key: string) => inner.get(key).catch(() => null);
  const visible = (tx: Tx) => tx.network === W.genesis && tx.arrived && tx.fate !== 'never' && tx.landAt !== undefined && tx.landAt <= tx.ttl && W.now >= tx.landAt + tx.lagSec * 1000;
  const landed = (tx: Tx) => tx.arrived && tx.fate === 'land' && tx.landAt !== undefined && tx.landAt <= tx.ttl && tx.landAt <= W.now; // on its own network
  const status = (tx: Tx) => ({ land: 'SucceedEntirely', fail: 'FailEntirely', partial: 'FailFallible' } as const)[tx.fate as 'land'];

  async function hook(point: string) {
    const c = W.cut;
    if (!c || c.point !== point || ++W.cutCount !== c.nth) return false;
    if (c.kind === 'fail') { if (point === 'set:noop') return true; throw new Error(`injected failure at ${point}`); }
    W.log.push(`crash at ${point}`); count('crash'); W.hung?.(); return new Promise<never>(() => {});
  }
  const RANK: Record<string, number> = { reserved: 0, built: 1, submitting: 2, submitted: 3 };
  const journal: JournalStore = {
    async create(e) { const r = await inner.create(e); await hook('create:after'); return r; },
    async put(e) {
      await hook(`put:${e.phase}:before`);
      const cur = await rawGet(e.key);
      if (cur && cur.id !== e.id) bad(`I9 put over another call's entry (${cur.id} by ${e.id})`);
      if (cur && cur.id === e.id && (RANK[e.phase] < RANK[cur.phase] || (cur.txIds ?? []).some((t) => !e.txIds?.includes(t)) || (cur.ttl && cur.ttl !== e.ttl))) bad(`I12/I13 journal rewrite went back: ${cur.phase}->${e.phase}`);
      if ((e.phase === 'submitting' || e.phase === 'submitted') && (!e.txIds?.length || !e.ttl)) bad('I4 submitting without tx ids / TTL');
      await inner.put(e); await hook(`put:${e.phase}:after`);
    },
    get: (k) => inner.get(k),
    list: () => inner.list(),
    async remove(key, id) {
      await hook('remove:before');
      if (id === undefined && (await rawGet(key))) bad('I9 remove without id while an entry exists');
      await inner.remove(key, id); await hook('remove:after');
    },
  };
  const ps = {
    get: async (k: string) => { await hook('psget'); return W.state.get(k) ?? null; },
    set: async (k: string, x: any) => {
      await hook('set:before');
      if (await hook('set:noop')) return;
      if (!W.inResolve) {
        const cur = W.state.get(k);
        if (x.from !== cur.tag) bad(`I2 save of ${x.tag} over ${cur.tag}, it was built on ${x.from}`);
        const tx = W.byTag.get(x.tag);
        if (!tx || !visible(tx) || tx.fate !== 'land') bad(`I8 save of ${x.tag} whose tx is not SucceedEntirely on chain`);
      }
      W.state.set(k, x); await hook('set:after');
    },
  };
  const node = {
    async submitTx(f: any) {
      await hook('submit:before');
      const tx: Tx = f.tx;
      const e = await rawGet(keyOf('c', tx.ps));
      if (!e || e.phase !== 'submitting' || !tx.ids.every((i) => e.txIds?.includes(i)) || !f.ttl || e.ttl !== new Date(f.ttl).toISOString()) bad(`I3/I4/I10 bytes left without a durable submitting entry with ids+TTL (entry ${e?.phase})`);
      if (tx.node === 'reject') throw new Error('1010: Invalid Transaction: Custom error');
      if (tx.node === 'lost') throw new Error('socket hang up ECONNRESET');
      tx.arrived = true; tx.landAt = tx.landSec < 0 ? tx.ttl : W.now + tx.landSec * 1000; tx.entryId = e?.id;
      await hook('submit:after');
      if (tx.node === 'arrivedErr') throw new Error('ECONNRESET after send');
      return tx.ids[0];
    },
  };
  const sdk = {
    async createUnprovenCallTx(_p: any, o: any) {
      await hook('build');
      const s = o.step; const cur = await ps.get(o.privateStateId);
      const tag = `c${++W.n}`; const ids = s.multiId ? [`t${W.n}`, `t${W.n}x`] : [`t${W.n}`];
      const tx: Tx = { ids, tag, ps: o.privateStateId, ttl: W.now + s.ttlSec * 1000, fate: s.fate, landSec: s.landSec, lagSec: s.lagSec, node: s.node, arrived: false, network: W.genesis };
      W.txs.push(tx); W.byTag.set(tag, tx); for (const i of ids) W.byId.set(i, tx);
      W.delta.set(tag, s.delta); W.parent.set(tag, cur.tag);
      return { private: { nextPrivateState: v(cur.total + s.delta, tag, cur.tag), unprovenTx: { tx, ttl: s.noTtl ? undefined : tx.ttl } } };
    },
    async submitTxAsync(p: any, o: any) { return p.midnightProvider.submitTx(o.unprovenTx); },
    inspect(f: any) { return { txIds: f.tx.ids, ttl: f.ttl, zswap: [], dust: [] }; },
  };
  const chain = {
    async observe(ids: string[]) {
      if (W.down) throw new Error('indexer request timed out');
      await hook('observe');
      for (const i of ids) { const tx = W.byId.get(i); if (tx && visible(tx)) return { time: new Date(W.now), found: { txId: i, status: status(tx), blockHeight: 1 } }; }
      return { time: new Date(W.now), found: null };
    },
    async genesis() { if (W.down) throw new Error('indexer request timed out'); return W.genesis; },
  };
  const providers = { privateStateProvider: ps, midnightProvider: node };
  const events: GuardEvent[] = [];
  const liveRuns = new Set<string>(); let procN = 0;
  function proc() {
    const run = `run${++procN}`; liveRuns.add(run); const held = new Set<string>();
    const liveness: Liveness = {
      me: () => ({ pid: procN, host: 'sim', run }),
      alive: (o) => liveRuns.has(o.run),
      withLock: async (key, fn) => { if (held.has(key)) return BUSY; held.add(key); try { return await fn(); } finally { held.delete(key); } },
    };
    const onEvent = async (ev: GuardEvent) => { events.push(ev); if (ev.kind === 'settled') count(ev.outcome); if (ev.kind === 'resolved') count(`resolve:${ev.action}`); };
    return { run, guard: createGuardCore(providers, { journal, chain, sdk, liveness, waitMs: 2, pollMs: 1, ttlMarginMs: MARGIN, onEvent }) };
  }
  let P = proc();
  const kill = () => { liveRuns.delete(P.run); P = proc(); };

  /** Run one guard operation; a crash point makes it hang forever, which kills its process. */
  async function op<T>(f: () => Promise<T>, cut: Cut = null): Promise<{ v?: T; e?: any; crashed?: true }> {
    W.cut = cut; W.cutCount = 0;
    let hung!: () => void; const crashed = new Promise<{ crashed: true }>((r) => { hung = () => r({ crashed: true }); }); W.hung = hung;
    const r = await Promise.race([f().then((x) => ({ v: x }), (e) => ({ e })), crashed]);
    W.cut = null; W.hung = null;
    if ('crashed' in r) kill();
    return r;
  }

  const ancestry = (tag: string) => { const out: string[] = []; for (let t: string | null | undefined = tag; t; t = W.parent.get(t)) out.push(t); return out; };
  const snapshot = async () => ({ j: JSON.stringify((await inner.list()).entries.map((e) => [e.id, e.phase, e.txIds])), s: JSON.stringify([...W.state].map(([k, x]) => [k, x.tag])) });

  async function checkAll(where: string) {
    const { entries } = await inner.list();
    for (const e of entries) if (e.key !== keyOf(e.contractAddress, e.privateStateId)) bad(`I6 entry under the wrong key`);
    for (const [k, s] of W.state) {
      const anc = ancestry(s.tag);
      // I8 (state level): the stored state is built only from txs that landed SucceedEntirely (or the developer's own choices).
      for (const t of anc) { const tx = W.byTag.get(t); if (tx && !landed(tx) && !W.human.has(t)) bad(`I8 ${k} holds ${t}, whose tx did not land (${tx.fate}, arrived ${tx.arrived})`); }
      const sum = anc.reduce((a, t) => a + (W.delta.get(t) ?? NaN), 0);
      if (sum !== s.total) bad(`I8 ${k} total ${s.total} is not the sum of its history ${sum}`);
    }
    // I1 (no loss): every tx that landed SucceedEntirely is in the stored history, still journaled, or handled by the developer.
    for (const tx of W.txs) {
      if (!landed(tx) || W.human.has(tx.tag)) continue;
      const inHistory = ancestry(W.state.get(tx.ps).tag).includes(tx.tag);
      const journaled = entries.some((e) => e.txIds?.some((i) => tx.ids.includes(i)));
      if (!inHistory && !journaled) bad(`I1 ${tx.tag} landed SucceedEntirely but is neither stored nor journaled (${where})`);
    }
  }

  function checkResults(rs: any[]) {
    for (const r of rs) if ((r.retryAfterMs !== undefined) !== (r.outcome === 'pending') || (r.outcome === 'pending' && !(r.retryAfterMs >= 0))) bad(`I17 ${r.outcome} with retryAfterMs ${r.retryAfterMs}`);
  }
  // The only runtime invariant a well-behaved world may trip: a store whose set() silently does nothing (I5).
  const unexpected = (e: any, cut: Cut) => e instanceof InvariantError && !(e.id === 'I5' && cut?.point === 'set:noop');
  async function afterCall(r: { v?: any; e?: any; crashed?: true }, s: Step) {
    if (r.crashed) return;
    if (unexpected(r.e, s.cut)) bad(`runtime ${r.e.message}`);
    if (r.v) { const st = W.state.get(s.ps); const tx = W.byTag.get(st.tag); if (!tx || tx.ps !== s.ps || !visible(tx)) bad('callTx returned stored but the stored state is not its landed candidate'); }
    if (r.e instanceof CallNotStoredError) {
      checkResults([r.e]);
      const cur = await rawGet(r.e.entry.key);
      const kept = !['dropped', 'stored'].includes(r.e.outcome);
      if (kept && (cur?.id !== r.e.entry.id || cur.phase !== r.e.entry.phase)) bad(`I19 callTx reported ${r.e.outcome}/${r.e.entry.phase} but the journal holds ${cur?.phase ?? 'nothing'}`);
    }
    // A finished call (any error) leaves no reservation owned by a live process: otherwise the slot is blocked for nothing.
    // (Known gap, INVARIANTS.md I20: if journal.remove itself fails here, the reservation stays until maxBuildMs.)
    const left = (await inner.list()).entries.filter((e) => (e.phase === 'reserved' || e.phase === 'built') && liveRuns.has(e.owner.run) && !W.knownLeft.has(e.id));
    if (s.cut?.kind === 'fail' && s.cut.point === 'remove:before') { for (const e of left) W.knownLeft.add(e.id); return; }
    for (const e of left) bad(`I20 finished callTx left a live ${e.phase} reservation (${r.e?.message?.slice(0, 60)})`);
  }

  for (const s of steps) {
    W.log.push(JSON.stringify(s));
    const before = await snapshot();
    const foreignBefore = (await inner.list()).entries.filter((e) => e.network && e.network !== W.genesis && (e.phase === 'submitting' || e.phase === 'submitted')).map((e) => e.id); // pre-submit: never sent, may go
    const downAll = W.down;
    const evFrom = events.length;
    if (s.t === 'call') {
      const r = await op(() => P.guard.callTx({ contractAddress: 'c', privateStateId: s.ps, circuitId: 'x', step: s }), s.cut);
      count(r.v ? 'callTx:stored' : r.crashed ? 'callTx:crashed' : `callTx:${r.e?.constructor?.name}`);
      await afterCall(r, s);
    } else if (s.t === 'advance') W.now += s.sec * 1000;
    else if (s.t === 'indexer') W.down = s.down;
    else if (s.t === 'nearTtl') { const last = W.txs[W.txs.length - 1]; if (last) W.now = Math.max(W.now, last.ttl + s.sec * 1000); }
    else if (s.t === 'reconcile') {
      const r = await op(() => P.guard.reconcile(), s.cut);
      if (r.v) checkResults(r.v); if (unexpected(r.e, s.cut)) bad(`runtime ${r.e.message}`);
    } else if (s.t === 'reconcile2') {
      const rs = await Promise.allSettled([P.guard.reconcile(), P.guard.reconcile()]);
      for (const x of rs) if (x.status === 'fulfilled') checkResults(x.value); else if (x.reason instanceof InvariantError) bad(`runtime ${x.reason.message}`);
    } else if (s.t === 'race') {
      const [c, rc] = await Promise.allSettled([P.guard.callTx({ contractAddress: 'c', privateStateId: s.call.ps, circuitId: 'x', step: s.call }), P.guard.reconcile()]);
      await afterCall(c.status === 'fulfilled' ? { v: c.value } : { e: c.reason }, s.call);
      if (rc.status === 'fulfilled') checkResults(rc.value);
    } else if (s.t === 'resolve') {
      const key = keyOf('c', s.ps); const e = await rawGet(key);
      const tx = e?.txIds?.length ? W.byId.get(e.txIds[0]) : undefined;
      const landedNow = !!tx && visible(tx) && (tx.fate === 'land' || tx.fate === 'partial') && !W.down && e!.network === W.genesis;
      const cur = W.state.get(s.ps);
      const action = s.action === 'set' ? { set: v(cur.total + 1000, `s${++W.n}`, cur.tag) } : s.action;
      if (typeof action === 'object') { W.delta.set(action.set.tag, 1000); W.parent.set(action.set.tag, cur.tag); W.humanSet.add(action.set.tag); }
      W.inResolve = true;
      const r = await op(() => P.guard.resolve(key, action));
      W.inResolve = false;
      if (!r.e && !landedNow) bad(`I11 resolve accepted while the chain shows no landing (${tx?.fate}, visible ${tx && visible(tx)})`);
      if (!r.e && e) { W.human.add(tx?.tag ?? ''); for (const t of ancestry(cur.tag)) W.human.add(t); }
      if (r.e && (await snapshot()).s !== before.s) bad('I11 refused resolve changed the private state');
    } else if (s.t === 'restart') kill();
    else if (s.t === 'reset') W.genesis = `g${++W.n}`;
    else if (s.t === 'external') { const cur = W.state.get(s.ps); const tag = `x${++W.n}`; W.delta.set(tag, s.delta); W.parent.set(tag, cur.tag); W.external.add(tag); W.state.set(s.ps, v(cur.total + s.delta, tag, cur.tag)); }
    else if (s.t === 'discard') {
      const key = keyOf('c', s.ps); const e = await rawGet(key);
      const r = await op(() => P.guard.discard(key));
      if (!r.e && e) { if (e.network === W.genesis) bad('I14 discard removed a this-network entry'); for (const i of e.txIds ?? []) { const tx = W.byId.get(i); if (tx) W.human.add(tx.tag); } }
    }
    // I7: a step that ran with the indexer down changes neither private state nor any submitted entry.
    if (downAll && W.down && ['reconcile', 'reconcile2', 'resolve', 'call', 'race'].includes(s.t)) {
      const after = await snapshot();
      const sub = (x: string) => JSON.parse(x).filter((r: any) => r[1] === 'submitting' || r[1] === 'submitted');
      if (after.s !== before.s || JSON.stringify(sub(after.j)) !== JSON.stringify(sub(before.j))) bad(`I7 step ${s.t} changed state or submitted entries while the indexer was down`);
    }
    // I14: foreign entries leave only through discard().
    if (s.t !== 'discard') { const now = new Set((await inner.list()).entries.map((e) => e.id)); for (const id of foreignBefore) if (!now.has(id)) bad('I14 a foreign-network entry was removed without discard()'); }
    // I22: events report durable facts only.
    for (const ev of events.slice(evFrom)) {
      if (ev.kind === 'journal' || ev.kind === 'submitted') {
        const cur = await rawGet(ev.entry.key);
        if (cur && cur.id === ev.entry.id && RANK[cur.phase] < RANK[ev.kind === 'journal' ? 'built' : 'submitted']) bad(`I22 '${ev.kind}' event before the journal held it`);
      }
    }
    await checkAll(s.t);
    if (W.violations.length) break;
  }
  // I24 drain: indexer back, everyone gone, chain time far past every TTL. Only foreign, undecidable and conflict may remain.
  if (!W.violations.length) {
    W.down = false; W.now += 3 * H; kill();
    const r1 = await op(() => P.guard.reconcile()); const r2 = await op(() => P.guard.reconcile());
    if (r1.e || r2.e) bad(`drain reconcile threw ${String(r1.e ?? r2.e)}`);
    for (const x of r2.v ?? []) if (!['foreign', 'undecidable', 'conflict'].includes(x.outcome)) bad(`I24 drain: entry left as ${x.outcome}: ${x.detail}`);
    await checkAll('drain');
  }
  if (W.violations.length) throw new Error(`${W.violations.join('\n')}\n--- log ---\n${W.log.join('\n')}`);
}

const t0 = performance.now();
await fc.assert(fc.asyncProperty(fc.array(stepA, { minLength: 1, maxLength: 30 }), scenario), { numRuns: runs(3000), seed });
console.log(`ok model: ${runs(3000)} random scenarios (cut at random points, chain lands/never/fails/partial/lags/down, reconcile/resolve/discard/restart/reset), invariants held after every step (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
console.log(`   seen: ${[...stats].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
