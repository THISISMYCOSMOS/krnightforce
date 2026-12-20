// Property-based checks of docs/INVARIANTS.md. node test/invariants.prop.ts
//  A. decide() over arbitrary entries and observations (I1 I2 I7 I8 I14 I15 I17 + time monotonicity).
//  B. regressions for gaps found while writing the invariants (I18 concurrent settle, I19 in-memory vs durable entry,
//     runtime checks I5 / I12-I13), I21 force discard over random journals of healthy and damaged entries.
//  C. random scenarios: createGuardCore + MemoryJournalStore + fake SDK + the REAL indexer reader (src/chain/indexer.ts)
//     over a fake GraphQL endpoint whose chain lands, never lands, fails, partly fails, fails then lands again (replay),
//     lags, goes down, catches up (lookups answered from an older snapshot than block fields), changes network; a wallet
//     that retries (1010 after the tx landed); fastDrop on in 1 of 4 scenarios (without replays/retries, its premise); calls cut at random points (crash = the call hangs forever and its process dies,
//     or an injected throw); random reconcile / resolve / discard / restart / network reset; damaged entries (no tx ids,
//     no TTL, broken TTL, no hex id) and discard(key, { force: true }); at the end every entry left must have a way out (I21). After every step the
//     journal, the private states and the events are checked against a reference model of what the chain did.
// Set FC_SEED / FC_RUNS to replay or widen a run.
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import { decide, otherScope, type EntryFacts, type Observation, type Decision } from '../src/core/decide.ts';
import { checkDecision, InvariantError, stuckReason } from '../src/core/invariants.ts';
import { createGuardCore, CallNotStoredError, PendingCallError, type GuardEvent } from '../src/guard.ts';
import { indexerChain } from '../src/chain/indexer.ts';
import { createCallGuard } from '../src/index.ts';
import { MemoryJournalStore } from '../src/journal/memory.ts';
import { BUSY, type JournalEntry, type JournalStore, type Liveness } from '../src/core/types.ts';
import { keyOf, stateHash } from '../src/core/hash.ts';
import { encode, decode, canonical, assertJournalable, JournalValueError } from '../src/core/codec.ts';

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
const scopeA = fc.option(fc.constantFrom('sA', 'sB'), { nil: undefined, freq: 2 }); // I27: entry / guard account (undefined: unscoped)
const isoA = fc.integer({ min: -H, max: H }).map((d) => new Date(T0 + d).toISOString());
const submittedA = fc.record({
  phase: fc.constantFrom('submitting' as const, 'submitted' as const),
  prevHash: hashA, nextHash: hashA,
  txIds: fc.option(fc.array(fc.constantFrom('t1', 't2'), { maxLength: 2 }), { nil: undefined }),
  ttl: fc.option(isoA, { nil: undefined }),
  network: fc.option(fc.constantFrom('gA', 'gB'), { nil: undefined }),
  scope: scopeA,
});
const preA = fc.record({ phase: fc.constantFrom('reserved' as const, 'built' as const), prevHash: hashA, nextHash: hashA, scope: scopeA });
const foundA = fc.option(fc.record({ txId: fc.constantFrom('t1', 't2'), status: fc.constantFrom('SucceedEntirely' as const, 'FailFallible' as const, 'FailEntirely' as const), blockHeight: fc.nat(100) }), { nil: null });
const chainA = fc.oneof(
  fc.record({ ok: fc.constant(false as const), why: fc.constantFrom('timeout', 'ECONNREFUSED') }),
  fc.record({ ok: fc.constant(true as const), answer: fc.record({ time: fc.integer({ min: -2 * H, max: 2 * H }).map((d) => new Date(T0 + d)), found: foundA }), network: fc.option(fc.constantFrom('gA', 'gB'), { nil: undefined }) }),
);
const postObsA = fc.record({ pre: fc.constant(false as const), chain: chainA, storedHash: hashA, scope: scopeA });
const preObsA = fc.record({ pre: fc.constant(true as const), ownerAlive: fc.boolean(), scope: scopeA });
const marginA = fc.integer({ min: 0, max: 300_000 });
const fastA = fc.boolean(); // GuardOptions.fastDrop
const caseA = fc.oneof(fc.tuple(preA as fc.Arbitrary<EntryFacts>, preObsA as fc.Arbitrary<Observation>), fc.tuple(submittedA as fc.Arbitrary<EntryFacts>, postObsA as fc.Arbitrary<Observation>));

function prop(name: string, arb: fc.Arbitrary<any>, p: (...a: any[]) => void, n = 3000) {
  if (modelOnly) return;
  fc.assert(fc.property(arb, (a: any) => { p(...a); }), { numRuns: runs(n), seed });
  console.log(`ok prop ${name}`);
}
const asEntry = (e: EntryFacts) => ({ key: 'k', id: 'i', contractAddress: 'c', privateStateId: 'p', circuitId: 'x', owner: { pid: 1, host: 'h', run: 'r' }, createdAt: '', updatedAt: '', ...e }) as JournalEntry;

// I15: total (every well-formed input gets a decision from the table) and deterministic and pure.
prop('I15 decide is total, deterministic and pure', fc.tuple(caseA, marginA, fastA), ([e, o], m, f) => {
  const e0 = structuredClone(e), o0 = structuredClone(o);
  const d = decide(e, o, m, f);
  assert.ok(OUTCOMES.has(d.outcome) && ACTIONS[d.outcome]?.includes(d.action) && typeof d.detail === 'string', JSON.stringify(d));
  assert.deepEqual(decide(e, o, m, f), d);
  assert.deepEqual(structuredClone(e), e0); assert.deepEqual(structuredClone(o), o0); // (fast-check records have a null prototype)
});
prop('I15 an observation of the wrong kind is refused, never guessed', fc.tuple(fc.oneof(fc.tuple(preA, postObsA), fc.tuple(submittedA, preObsA)), marginA), ([e, o], m) => {
  assert.throws(() => decide(e as EntryFacts, o as Observation, m), /decide: /);
});
// I1: delete only with proof.
prop('I1 delete only with chain proof or a dead pre-submit owner', fc.tuple(caseA, marginA, fastA), ([e, o], m, f) => {
  const d = decide(e, o, m, f);
  if (d.action !== 'delete') return;
  if (o.pre) { assert.equal(o.ownerAlive, false); return; }
  assert.ok(o.chain.ok, 'delete without an answer');
  const found = o.chain.answer.found;
  const late = o.chain.answer.time.getTime() > Date.parse(e.ttl!) + m;
  const proof = found ? (found.status === 'FailEntirely' && (f || late)) || (found.status === 'SucceedEntirely' && o.storedHash === e.nextHash) : late;
  assert.ok(proof, JSON.stringify({ e, o, d }));
});
// I2 + I8: save only on SucceedEntirely over exactly the state the call started from.
prop('I2/I8 save only on SucceedEntirely and only over prevHash', fc.tuple(caseA, marginA, fastA), ([e, o], m, f) => {
  const d = decide(e, o, m, f);
  if (o.pre) { assert.notEqual(d.action, 'save'); return; }
  if (d.action === 'save') {
    assert.ok(o.chain.ok && o.chain.answer.found?.status === 'SucceedEntirely');
    assert.equal(o.storedHash, e.prevHash); assert.notEqual(o.storedHash, e.nextHash);
  }
  const landed = o.chain.ok && o.chain.answer.found?.status === 'SucceedEntirely' && e.txIds?.length && e.ttl && !(e.network && o.chain.network && e.network !== o.chain.network) && !otherScope(e, o.scope);
  assert.equal(d.outcome === 'conflict', !!landed && o.storedHash !== e.prevHash && o.storedHash !== e.nextHash);
});
// I7: no answer, no change.
prop('I7 no chain answer => no action', fc.tuple(submittedA, postObsA.filter((o) => !o.chain.ok), marginA, fastA), (e, o, m, f) => {
  const d = decide(e, o, m, f);
  assert.equal(d.action, 'none'); assert.ok(d.outcome === 'offline' || d.outcome === 'undecidable' || (d.outcome === 'foreign' && otherScope(e, o.scope)));
});
// I27: another account's entry is foreign: no save, no delete, whatever the chain or the owner says (pre-submit too).
prop('I27 another account => foreign, no action', fc.tuple(caseA, marginA, fastA), ([e, o], m, f) => {
  const d = decide(e, o, m, f);
  if (otherScope(e, o.scope)) { assert.equal(d.outcome, 'foreign'); assert.equal(d.action, 'none'); assert.match(d.detail, /another account/); }
  else if (e.scope === undefined) assert.deepEqual(d, decide({ ...e, scope: undefined }, { ...o, scope: 'sX' } as Observation, m, f)); // unscoped entries: as before, whatever the guard's scope
});
// I14: foreign entries are kept.
prop('I14 another network => foreign, kept', fc.tuple(submittedA, postObsA, marginA, fastA), (e, o, m, f) => {
  const d = decide(e, o, m, f);
  const foreign = o.chain.ok && e.network && o.chain.network && e.network !== o.chain.network;
  if (foreign) assert.equal(d.action, 'none');
  if (foreign && e.txIds?.length && e.ttl) assert.equal(d.outcome, 'foreign');
});
// I17: retryAfterMs exactly for pending, never negative.
prop('I17 retryAfterMs defined iff pending, and >= 0', fc.tuple(caseA, marginA, fastA), ([e, o], m, f) => {
  const d = decide(e, o, m, f);
  assert.equal(d.retryAfterMs !== undefined, d.outcome === 'pending');
  if (d.outcome === 'pending') assert.ok(Number.isFinite(d.retryAfterMs) && d.retryAfterMs! >= 0, String(d.retryAfterMs));
});
// Time only moves a missing tx towards dropped, never back: pending at t => pending at any earlier t; dropped => dropped later.
prop('I1 time-monotone: a later chain time never revives, an earlier one never drops', fc.tuple(submittedA, postObsA.filter((o) => o.chain.ok && (!o.chain.answer.found || o.chain.answer.found.status === 'FailEntirely')), marginA, fc.integer({ min: 0, max: 2 * H }), fastA), (e, o, m, dt, f) => {
  const at = (ms: number) => decide(e, { ...o, chain: { ...(o.chain as any), answer: { ...(o.chain as any).answer, time: new Date(ms) } } }, m, f).outcome;
  const t = (o.chain as any).answer.time.getTime();
  if (at(t) === 'dropped') assert.equal(at(t + dt), 'dropped');
  if (at(t) === 'pending') assert.equal(at(t - dt), 'pending');
});
// The runtime restatement (src/core/invariants.ts checkDecision) accepts every decision decide() makes.
// Domain: guard.ts always reads storedHash when the chain shows SucceedEntirely (decide's precondition, INVARIANTS.md I15).
const guardDomain = ([e, o]: [EntryFacts, Observation]) => o.pre || !(o.chain.ok && o.chain.answer.found?.status === 'SucceedEntirely') || o.storedHash !== undefined;
prop('runtime checkDecision accepts every decide() result', fc.tuple(caseA.filter(guardDomain), marginA, fastA), ([e, o], m, f) => {
  checkDecision(asEntry(e), o, decide(e, o, m, f), m, f);
});
// FailEntirely (I1, review must-fix 4): before TTL + margin it is kept unless fastDrop; after, it is dropped either way.
prop('I1 FailEntirely: dropped before TTL + margin only with fastDrop', fc.tuple(submittedA.filter((e) => !!e.txIds?.length && !!e.ttl && !e.network && !e.scope), marginA, fc.integer({ min: -2 * H, max: 2 * H }), fastA), (e, m, dt, f) => {
  const time = new Date(Date.parse(e.ttl!) + m + dt);
  const d = decide(e, { pre: false, chain: { ok: true, answer: { time, found: { txId: 't1', status: 'FailEntirely', blockHeight: 5 } } } }, m, f);
  assert.equal(d.outcome, f || dt > 0 ? 'dropped' : 'pending', d.detail);
  assert.match(d.detail, /block 5 as FailEntirely/);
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
    [ok({ txId: 't1', status: 'FailEntirely' }), { outcome: 'dropped', action: 'delete', detail: '' }],                  // FailEntirely before TTL+margin, no fastDrop
  ];
  for (const [o, d] of bad) assert.throws(() => checkDecision({ ...e, phase: o.pre ? 'built' : 'submitted' }, o, d, 120_000), InvariantError);
  // FailEntirely before TTL+margin is accepted only with fastDrop; after TTL+margin either way
  const fe = (time: number): Observation => ({ pre: false, chain: { ok: true, answer: { time: new Date(time), found: { txId: 't1', status: 'FailEntirely' } } } });
  const del: Decision = { outcome: 'dropped', action: 'delete', detail: '' };
  checkDecision(e, fe(T0), del, 120_000, true); checkDecision(e, fe(T0 + 120_001), del, 120_000, false);
  assert.throws(() => checkDecision(e, fe(T0 + 120_000), del, 120_000, false), (x: any) => x instanceof InvariantError && x.id === 'I1');
  // I27: a save or delete of another account's entry (a decide() that lost its scope check), pre-submit too
  assert.throws(() => checkDecision({ ...e, scope: 'sA' }, { ...ok({ txId: 't1', status: 'SucceedEntirely' }, 'h0'), scope: 'sB' }, { outcome: 'stored', action: 'save', detail: '' }, 120_000), (x: any) => x instanceof InvariantError && x.id === 'I27');
  assert.throws(() => checkDecision({ ...e, phase: 'built', scope: 'sA' }, { pre: true, ownerAlive: false }, { outcome: 'dropped', action: 'delete', detail: '' }, 120_000), (x: any) => x instanceof InvariantError && x.id === 'I27');
  console.log('ok runtime checkDecision rejects 8 unsafe decisions (FailEntirely before TTL+margin only with fastDrop; another account\'s entry, I27)');
}
// Boundary noted in INVARIANTS.md (I17): exactly at TTL + margin the entry is still pending, with retryAfterMs 0.
if (!modelOnly) assert.deepEqual(decide({ phase: 'submitted', txIds: ['t'], ttl: new Date(T0).toISOString() }, { pre: false, chain: { ok: true, answer: { time: new Date(T0 + 1000), found: null } } }, 1000).retryAfterMs, 0);
if (!modelOnly) console.log('ok I17 boundary: chain time == TTL + margin -> pending, retryAfterMs 0 (documented)');
// I17 for damaged entries: an unparseable TTL is undecidable (like a missing one), never pending with retryAfterMs NaN.
if (!modelOnly) {
  for (const ttl of ['not-a-date', 'garbage', '2026-13-45T99:99:99Z']) for (const found of [null, { txId: 't', status: 'FailEntirely' as const }, { txId: 't', status: 'SucceedEntirely' as const }]) {
    const d = decide({ phase: 'submitted', txIds: ['t'], ttl, prevHash: 'a', nextHash: 'b' }, { pre: false, chain: { ok: true, answer: { time: new Date(T0), found } }, storedHash: 'a' }, 1000);
    assert.deepEqual([d.outcome, d.action, d.retryAfterMs], ['undecidable', 'none', undefined], `${ttl} ${found?.status}`);
  }
  console.log('ok I17 unparseable TTL -> undecidable, no retryAfterMs (empty answer, FailEntirely, SucceedEntirely alike)');
}

// I26 (journalable range): over random values of the allowed range, decode(encode(x)) deep-equals x and the state
// hash is injective (equal hashes <=> equal values; key order ignored). The leaf domain is kept small so equal and
// near-equal pairs (1 vs 1n vs "1", [] vs {}, bytes vs array, tag-like keys) actually meet. Any value with a Map, Set,
// Date, class instance, NaN, Infinity, -0, nested undefined or a tag-only object somewhere inside is refused.
{
  const keyJ = fc.constantFrom('a', 'b', '1', '10', '$b', '$u', 'x y');
  const leafJ = fc.oneof(fc.constant(null), fc.boolean(), fc.constantFrom('', '1', 'a', '$b'), fc.integer({ min: -2, max: 2 }), fc.constantFrom(0.5, -1.25, 1e21),
    fc.bigInt({ min: -2n, max: 2n }), fc.uint8Array({ maxLength: 2, max: 1 }));
  const noTagOnly = (o: Record<string, unknown>) => { const k = Object.keys(o); return !(k.length === 1 && (k[0] === '$b' || k[0] === '$u')); };
  const { treeJ } = fc.letrec<{ treeJ: unknown }>((tie) => ({
    treeJ: fc.oneof({ depthSize: 'small', withCrossShrink: true }, leafJ, fc.array(tie('treeJ'), { maxLength: 3 }),
      fc.dictionary(keyJ, tie('treeJ'), { maxKeys: 3, noNullPrototype: true }).filter(noTagOnly)),
  }));
  const eqJ = (x: unknown, y: unknown) => { try { assert.deepStrictEqual(x, y); return true; } catch { return false; } };
  prop('I26 allowed range: assertJournalable accepts, decode(encode(x)) deep-equals x', fc.tuple(treeJ), (x) => {
    assertJournalable(x); assert.deepStrictEqual(decode(encode(x)), x);
  });
  prop('I26 stateHash injective over the allowed range (equal hash <=> equal value, key order ignored)', fc.tuple(treeJ, treeJ), (x, y) => {
    assert.equal(canonical(x) === canonical(y), eqJ(x, y), `${canonical(x)} vs ${canonical(y)}`);
    assert.equal(stateHash(x) === stateHash(y), eqJ(x, y));
    const rev = decode(encode(x)); assert.equal(stateHash(rev), stateHash(x)); // what the journal gives back hashes the same
  });
  const poison = fc.constantFrom<[string, () => unknown]>(['Map', () => new Map([[1, 2]])], ['Set', () => new Set()], ['Date', () => new Date(0)],
    ['class', () => new (class P { a = 1; })()], ['NaN', () => NaN], ['Infinity', () => -Infinity], ['-0', () => -0], ['undefined', () => undefined],
    ['tag', () => ({ $u: 'ff' })], ['Uint16Array', () => new Uint16Array(1)]);
  prop('I26 a value outside the range anywhere inside is refused with its path', fc.tuple(treeJ, poison, fc.array(fc.oneof(keyJ, fc.nat({ max: 2 })), { maxLength: 3 })), (x, [what, make], steps) => {
    if (!steps.length && what === 'undefined') return; // undefined at the top means "no private state" (allowed)
    // put the poison at a path built from steps (objects: key, arrays: index), creating containers as needed
    const root: any = { r: x }; let cur: any = root; let k: string | number = 'r'; let path = 'state';
    for (const st of steps) {
      const box = typeof st === 'number' ? new Array(st + 1).fill(0) : {};
      cur[k] = box; cur = box; k = st; path += typeof st === 'number' ? `[${st}]` : /^[A-Za-z_$][\w$]*$/.test(st) ? `.${st}` : `[${JSON.stringify(st)}]`;
    }
    cur[k] = make();
    assert.throws(() => assertJournalable(root.r), (e: any) => e instanceof JournalValueError && (e.path === path || path.startsWith(e.path)) /* or a tag-only parent ({ $u: ... }) on the way */, path);
  });
}

// I21 (way out): an entry stuckReason() does not name is settled by decide() once the chain answers past TTL + margin, or
// left to resolve() only because the chain shows it landed (SucceedEntirely/FailFallible). Conversely an entry without
// tx ids or a valid TTL is never settled by an empty answer: only discard(key, { force: true }) removes it.
const damagedA = fc.record({
  phase: fc.constantFrom('reserved' as const, 'built' as const, 'submitting' as const, 'submitted' as const),
  prevHash: hashA, nextHash: hashA,
  txIds: fc.constantFrom(undefined, [] as string[], ['ab'], ['zz'], ['zz', 'ab'], ['0xab']),
  ttl: fc.oneof(isoA, fc.constantFrom(undefined, '', 'garbage', '2026-13-45')),
}, { requiredKeys: ['phase'] });
prop('I21 every entry stuckReason() does not name has a way out once the chain answers', fc.tuple(damagedA, foundA, hashA, marginA, fastA), (e, found, storedHash, m, f) => {
  const ent = asEntry(e as EntryFacts);
  if (e.phase === 'reserved' || e.phase === 'built') { assert.equal(decide(e as EntryFacts, { pre: true, ownerAlive: false }, m, f).action, 'delete'); return; }
  const ttlOk = typeof e.ttl === 'string' && Number.isFinite(Date.parse(e.ttl));
  const time = new Date((ttlOk ? Date.parse(e.ttl!) : T0) + m + 1);
  const d = decide(e as EntryFacts, { pre: false, chain: { ok: true, answer: { time, found } }, storedHash }, m, f);
  if (stuckReason(ent) === null) {
    const resolvable = (d.outcome === 'undecidable' || d.outcome === 'conflict') && (found?.status === 'SucceedEntirely' || found?.status === 'FailFallible');
    assert.ok(d.action !== 'none' || resolvable, `${JSON.stringify(e)} ${found?.status}: ${d.outcome}`);
  } else if (!e.txIds?.length || !ttlOk) {
    assert.ok(found !== null || d.action === 'none');
    if (found === null) assert.equal(d.action, 'none', `${JSON.stringify(e)}: an empty answer never settles a stuck entry`);
  }
});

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
  const sdk = { createUnprovenCallTx: async () => { const cur = store.get('ps'); const id = `ee${++n}`; return { private: { nextPrivateState: v(cur.total + 1, id, cur.tag), unprovenTx: { id, ttl: TTL } } }; },
    submitTxAsync: async (p: any, o: any) => p.midnightProvider.submitTx(o.unprovenTx), inspect: (f: any) => ({ txIds: [f.id], ttl: f.ttl, zswap: [], dust: [] }) };
  const fake: any = { observe: async (ids: string[]) => { for (const id of ids) { const r = chain.get(id); if (r) return { time: new Date(T0), found: { txId: id, ...r }, network: 'g' }; } return { time: new Date(T0), found: null, network: 'g' }; }, genesis: async () => 'g' };
  return { store, chain, j, providers, sdk, fake };
}
const callOpts = { contractAddress: 'c', privateStateId: 'ps', circuitId: 'x' };
if (!modelOnly) {
  // I18. Before: Node liveness had no in-process lock, so two reconciles (or reconcile + callTx's own settle) could settle
  // the same entry at once. A stale one read the old stored state, a new call landed and saved, then the stale one saved
  // its candidate over it: a landed SucceedEntirely state was lost (final total 1 instead of 2).
  const r = rig({ slowFirstGet: true });
  const v0 = v(0, 'init'), v1 = v(1, 'ee0', 'init');
  r.store.set('ps', v0); r.chain.set('ee0', { status: 'SucceedEntirely', blockHeight: 1 });
  await r.j.create({ key: keyOf('c', 'ps'), id: 'e1', contractAddress: 'c', privateStateId: 'ps', circuitId: 'x', phase: 'submitted', owner: { pid: 1, host: 'h', run: 'r' },
    prevHash: stateHash(v0), nextHash: stateHash(v1), nextPrivateState: v1, txIds: ['ee0'], ttl: new Date(TTL).toISOString(), network: 'g', createdAt: 'a', updatedAt: 'a' });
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
  r.sdk.submitTxAsync = async (p: any, o: any) => { await p.midnightProvider.submitTx(o.unprovenTx); return p.midnightProvider.submitTx({ ...o.unprovenTx, id: 'bb' }); };
  r.chain.clear(); r.providers.midnightProvider.submitTx = async (f: any) => f.id; // nothing lands yet
  const g = createCallGuard(r.providers, { journal: r.j, chain: r.fake, sdk: r.sdk, waitMs: 5, pollMs: 1 });
  await assert.rejects(g.callTx(callOpts), (e: any) => e instanceof InvariantError && e.id === 'I12');
  const left = (await r.j.list()).entries; assert.equal(left[0]?.phase, 'submitted'); assert.deepEqual(left[0]?.txIds, ['ee1']);
  console.log('ok I12/I13 runtime: second submit refused before it leaves; journal stays submitted with the first tx id');
}

const entryShape = (e: any) => ({ phase: e.phase, txIds: e.txIds, ttl: e.ttl, owner: !!e.owner, updatedAt: e.updatedAt });
if (!modelOnly) {
  // I21 force discard, over random journals of healthy and damaged entries with a chain that always answers:
  // reconcile, then resolve('drop') for landed ones, then discard(key, { force: true, reason }) leaves the journal empty;
  // force removes only stuckReason() entries whose tx the chain does not show landed, never touches private state, and
  // every removal is a 'resolved' event carrying the reason and a sanitized entry.
  const shapeA = fc.record({
    phase: fc.constantFrom('built', 'submitted', 'submitted', 'submitted'),
    ids: fc.constantFrom('ok', 'ok', 'none', 'empty', 'nonhex', 'mixed'),
    ttl: fc.constantFrom('ok', 'ok', 'none', 'garbage'),
    owner: fc.constantFrom('ok', 'ok', 'none', 'badtime'),
    status: fc.constantFrom(null, null, 'SucceedEntirely', 'FailFallible', 'FailEntirely'),
    stored: fc.constantFrom('prev', 'prev', 'other'),
    early: fc.boolean(), // also try force BEFORE reconcile, while settleable entries are still there
  });
  let runsN = 0, forced = 0;
  await fc.assert(fc.asyncProperty(fc.array(shapeA, { minLength: 1, maxLength: 5 }), async (shapes) => {
    runsN++;
    const j = new MemoryJournalStore(); const st = new Map<string, any>(); const status = new Map<string, string>(); const evs: GuardEvent[] = [];
    const chain: any = { genesis: async () => 'g', observe: async (ids: string[]) => {
      const hex = ids.filter((i) => /^[0-9a-f]+$/i.test(i)); if (!hex.length) throw new Error('observe: no tx id is hex');
      const id = hex.find((i) => status.has(i));
      return { time: new Date(T0 + 10 * H), found: id ? { txId: id, status: status.get(id), blockHeight: 1 } : null, network: 'g' };
    } };
    const liveness: Liveness = { me: () => ({ pid: 1, host: 'h', run: 'me' }), withLock: async (_k, fn) => fn(),
      alive: (o, u) => { if (!o || !Number.isFinite(Date.parse(u))) throw new Error('cannot tell'); return false; } };
    const providers = { privateStateProvider: { get: async (k: string) => st.get(k) ?? null, set: async (k: string, x: unknown) => { st.set(k, x); } } };
    const g = createGuardCore(providers, { journal: j, chain, liveness, sdk: {} as any, onEvent: (e) => evs.push(e) });
    const prev = { v: 0 }, next = { v: 1, secret: 'CANDIDATE' };
    for (const [i, sh] of shapes.entries()) {
      const ps = `p${i}`; const tx = `ab${i}`; st.set(ps, sh.stored === 'prev' ? prev : { v: 9 });
      if (sh.status) status.set(tx, sh.status);
      const e: any = { key: keyOf('c', ps), id: `e${i}`, contractAddress: 'c', privateStateId: ps, circuitId: 'x', phase: sh.phase, network: 'g',
        owner: sh.owner === 'none' ? undefined : { pid: 1, host: 'h', run: 'dead' }, createdAt: 'x', updatedAt: sh.owner === 'badtime' ? 'garbage' : new Date(T0).toISOString(),
        prevHash: stateHash(prev), nextHash: stateHash(next), nextPrivateState: next };
      if (sh.phase === 'submitted') {
        e.txIds = { ok: [tx], none: undefined, empty: [], nonhex: [`zz${i}`], mixed: [`zz${i}`, tx] }[sh.ids];
        e.ttl = { ok: new Date(T0).toISOString(), none: undefined, garbage: 'garbage' }[sh.ttl];
      }
      for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
      await j.put(e);
    }
    const forceOnce = async (e: JournalEntry, after: boolean) => {
      const before = JSON.stringify([...st]); const stuck = stuckReason(e);
      const landedTx = e.txIds?.some((t) => /^[0-9a-f]+$/i.test(t) && (status.get(t) === 'SucceedEntirely' || status.get(t) === 'FailFallible'));
      const n = evs.length;
      const r = await g.discard(e.key, { force: true, reason: 'prop' }).then((x) => ({ x }), (err) => ({ err }));
      if ('x' in r) {
        forced++;
        assert.ok(stuck, `force removed a settleable entry ${JSON.stringify(entryShape(e))}`);
        assert.ok(!landedTx, 'force removed an entry whose tx the chain shows landed');
        assert.equal(JSON.stringify([...st]), before, 'force changed private state');
        const ev = evs.slice(n).find((x) => x.kind === 'resolved') as any;
        assert.ok(ev && ev.action === 'force-discard' && /reason: prop/.test(ev.detail) && Object.isFrozen(ev.entry) && !JSON.stringify(ev).includes('CANDIDATE'));
      } else {
        assert.ok(await j.get(e.key), 'refused force changed the journal');
        assert.equal(JSON.stringify([...st]), before, 'refused force changed private state');
        if (after) assert.ok(!stuck || landedTx, `force refused a stuck entry: ${(r as any).err?.message}`);
        if (after) await g.resolve(e.key, 'drop'); // the other way out: landed (stuck with a hex id, or conflict / undecidable)
      }
    };
    for (const [i, e] of (await j.list()).entries.entries()) if (shapes[i]?.early) await forceOnce(e, false);
    await g.reconcile();
    for (const e of (await j.list()).entries) await forceOnce(e, true);
    assert.deepEqual((await j.list()).entries.map((e) => e.id), [], 'an entry was left with no way out');
  }), { numRuns: runs(500), seed });
  console.log(`ok I21 force discard over ${runsN} random journals (${forced} forced): journal always emptied; force only for stuck, never landed, state untouched, evented with reason`);
}
if (!modelOnly) {
  // indexer.ts read order (I1) and network (I14), against a scripted GraphQL endpoint.
  type Reply = (q: string, v: Record<string, string>) => any;
  const reader = (replies: Reply[]) => {
    const seen: { q: string; v: Record<string, string> }[] = [];
    const f = async (_u: string, init: { body: string }) => {
      const { query, variables } = JSON.parse(init.body); seen.push({ q: query, v: variables });
      const r = replies.shift(); if (!r) throw new Error('unexpected request');
      return { ok: true, status: 200, json: async () => ({ data: r(query, variables) }) };
    };
    return { c: indexerChain('http://indexer.invalid', 1000, f as any), seen };
  };
  const r1 = (height: number, ts: number, hash = `h${height}`) => () => ({ block: { height, timestamp: ts, hash } });
  const r2 = (o: { head: number; at?: string | null; g?: string; lists?: Record<string, any[]> }) => (_q: string, v: Record<string, string>) => {
    const d: any = { head: { height: o.head }, at: o.at === undefined ? { hash: 'h10' } : o.at === null ? null : { hash: o.at }, g: { hash: o.g ?? 'gen' } };
    for (const [k, id] of Object.entries(v)) d[k.replace('i', 't')] = o.lists?.[id] ?? [];
    return d;
  };
  const S = (status: string, height = 3) => ({ block: { height }, transactionResult: { status } });
  // time from R1 (the head BEFORE the lookups), network and found from R2; SUCCESS wins over an earlier FAILURE of the same bytes
  let x = reader([r1(10, T0), r2({ head: 12, lists: { ab: [S('FAILURE', 4), S('SUCCESS', 7)] } })]);
  let a = await x.c.observe(['ab']);
  assert.equal(a.time.getTime(), T0); assert.equal(a.network, 'gen'); assert.deepEqual(a.found, { txId: 'ab', status: 'SucceedEntirely', blockHeight: 7 });
  assert.ok(!x.seen[0].q.includes('transactions') && x.seen[1].q.includes('transactions') && /at: block\(offset: \{ height: 10 \}\)/.test(x.seen[1].q) && /g: block\(offset: \{ height: 0 \}\)/.test(x.seen[1].q));
  // empty lists: found null, still the time of R1
  x = reader([r1(10, T0 / 1000), r2({ head: 10 })]); a = await x.c.observe(['ab', 'cd']);
  assert.equal(a.found, null); assert.equal(a.time.getTime(), T0);
  // R2 from an indexer that does not hold block H1 of the same chain: no answer (throws), never "empty"
  for (const bad of [r2({ head: 9 }), r2({ head: 12, at: null }), r2({ head: 12, at: 'other' })]) {
    x = reader([r1(10, T0), bad]); await assert.rejects(x.c.observe(['ab']), /went back|no block 10 hash|changed between/);
  }
  // non-hex ids are skipped; all non-hex is an error, not an empty answer
  x = reader([r1(10, T0), r2({ head: 10, lists: { ab: [S('SUCCESS')] } })]); a = await x.c.observe(['not-hex', 'ab']);
  assert.equal(a.found?.txId, 'ab'); assert.deepEqual(Object.values(x.seen[1].v), ['ab']);
  x = reader([]); await assert.rejects(x.c.observe(['not-hex']), /no tx id is hex/);
  // genesis() is not cached: a network change in a long-lived process is seen
  x = reader([() => ({ block: { hash: 'g1' } }), () => ({ block: { hash: 'g2' } })]);
  assert.equal(await x.c.genesis(), 'g1'); assert.equal(await x.c.genesis(), 'g2');
  console.log('ok indexer: time from R1, lookups+network from R2, head/hash checked, SUCCESS first, non-hex skipped, genesis not cached');
  // Per-call detail (fix 4): segments and contract actions are asked in the lookup and carried in found; malformed ones
  // are left out (never an error, never a different status).
  const P = { block: { height: 5 }, transactionResult: { status: 'PARTIAL_SUCCESS', segments: [{ id: 0, success: true }, { id: 1, success: false }] },
    contractActions: [{ __typename: 'ContractCall', address: '0200ab', entryPoint: 'vote' }, { __typename: 'ContractDeploy', address: '0200cd' }] };
  x = reader([r1(10, T0), r2({ head: 10, lists: { ab: [P] } })]); a = await x.c.observe(['ab']);
  assert.deepEqual(a.found, { txId: 'ab', status: 'FailFallible', blockHeight: 5, segments: [{ id: 0, success: true }, { id: 1, success: false }],
    calls: [{ kind: 'ContractCall', address: '0200ab', entryPoint: 'vote' }, { kind: 'ContractDeploy', address: '0200cd' }] });
  assert.ok(/transactionResult \{ status segments \{ id success \} \} contractActions \{ __typename address \.\.\. on ContractCall \{ entryPoint \} \}/.test(x.seen[1].q));
  x = reader([r1(10, T0), r2({ head: 10, lists: { ab: [{ block: { height: 5 }, transactionResult: { status: 'SUCCESS', segments: 'junk' }, contractActions: [{ address: 7 }] }] } })]);
  a = await x.c.observe(['ab']); assert.deepEqual(a.found, { txId: 'ab', status: 'SucceedEntirely', blockHeight: 5 });
  console.log('ok indexer per-call detail: segments / contract calls carried in found, malformed ones left out (status unchanged)');
}

// ───────────────────────── C. random scenarios ─────────────────────────
type Fate = 'land' | 'never' | 'fail' | 'partial' | 'failThenLand'; // failThenLand: FailEntirely, then the same bytes land SucceedEntirely (no replay protection)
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
  fate: fc.constantFrom<Fate>('land', 'land', 'land', 'land', 'land', 'never', 'fail', 'partial', 'failThenLand'), againSec: fc.integer({ min: 1, max: 600 }),
  landSec: fc.oneof({ weight: 5, arbitrary: fc.constant(0) }, fc.constant(-1), fc.integer({ min: 0, max: 900 })), lagSec: fc.oneof({ weight: 4, arbitrary: fc.constant(0) }, fc.integer({ min: 0, max: 60 }), fc.constant(60)), // -1: lands exactly at its TTL
  ttlSec: fc.integer({ min: 30, max: 600 }), noTtl: fc.integer({ min: 0, max: 9 }).map((x) => x === 0), multiId: fc.boolean(),
  node: fc.constantFrom('ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'reject', 'lost', 'arrivedErr', 'retry1010'), cut: cutA, // retry1010: a wallet that retried; the first send landed, the retry got 1010
});
const stepA = fc.oneof(
  { weight: 18, arbitrary: callA },
  { weight: 9, arbitrary: fc.record({ t: fc.constant('advance' as const), sec: fc.oneof(fc.integer({ min: 1, max: 120 }), fc.integer({ min: 100, max: 1200 })) }) },
  { weight: 6, arbitrary: fc.record({ t: fc.constant('nearTtl' as const), sec: fc.integer({ min: -5, max: 200 }) }) }, // chain time to the newest tx's TTL + sec: the boundary
  { weight: 4, arbitrary: fc.record({ t: fc.constant('indexer' as const), down: fc.integer({ min: 0, max: 9 }).map((x) => x < 3) }) },
  // the indexer restarts and catches up: it is behindSec behind the head and gains stepSec DURING each request, so a
  // request's tx lookups are answered from an older snapshot than its block fields (the review's must-fix 1)
  { weight: 4, arbitrary: fc.record({ t: fc.constant('catchup' as const), behindSec: fc.integer({ min: 60, max: 1800 }), stepSec: fc.integer({ min: 30, max: 1800 }) }) },
  { weight: 12, arbitrary: fc.record({ t: fc.constant('reconcile' as const), cut: cutA }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('reconcile2' as const) }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('race' as const), call: callA.map((c) => ({ ...c, cut: null })) }) },
  { weight: 6, arbitrary: fc.record({ t: fc.constant('resolve' as const), ps: fc.constantFrom('a', 'b'), action: fc.constantFrom('store', 'drop', 'set') }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('restart' as const) }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('reset' as const) }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('discard' as const), ps: fc.constantFrom('a', 'b') }) },
  // a damaged entry (file damage, another writer; the guard never writes these): no tx ids, no TTL, broken TTL, no hex id (I21)
  { weight: 2, arbitrary: fc.record({ t: fc.constant('damage' as const), ps: fc.constantFrom('a', 'b'), how: fc.constantFrom('noIds', 'noTtl', 'badTtl', 'nonHex') }) },
  { weight: 2, arbitrary: fc.record({ t: fc.constant('force' as const), ps: fc.constantFrom('a', 'b') }) }, // discard(key, { force: true, reason })
  { weight: 3, arbitrary: fc.record({ t: fc.constant('external' as const), ps: fc.constantFrom('a', 'b'), delta: fc.integer({ min: 1, max: 9 }) }) }, // the app (or another device) writes the private state itself
  // I27: the wallet switches account (A <-> B): a new guard with the other scope and that account's own private-state
  // store, over the SAME journal. Both accounts start from the same states (the rc3 bug: B saved A's candidate).
  { weight: 3, arbitrary: fc.record({ t: fc.constant('account' as const) }) },
  // I27: the developer tries resolve / discard on the OTHER account's entry: must be refused, nothing changes
  { weight: 2, arbitrary: fc.record({ t: fc.constant('xresolve' as const), ps: fc.constantFrom('a', 'b'), action: fc.constantFrom('store', 'drop', 'discard') }) },
);
type Step = any;
const MARGIN = 120_000;

const stats = new Map<string, number>(); // shows the scenarios are not vacuous
const count = (k: string) => stats.set(k, (stats.get(k) ?? 0) + 1);
type St = 'SucceedEntirely' | 'FailFallible' | 'FailEntirely';
interface Tx { ids: string[]; tag: string; ps: string; acct: string; scope?: string; ttl: number; fate: Fate; landSec: number; againSec: number; lagSec: number; node: string; arrived: boolean; lands: { at: number; status: St }[]; network: string; entryId?: string }
const GQL: Record<St, string> = { SucceedEntirely: 'SUCCESS', FailFallible: 'PARTIAL_SUCCESS', FailEntirely: 'FAILURE' };
const BASE = T0 - 24 * H; // block height h has time BASE + h s (1 s blocks)
const heightAt = (t: number) => Math.floor((t - BASE) / 1000);

async function scenario(fastDrop: boolean, steps: Step[], scoped = false) {
  const initStates = () => new Map<string, any>([['a', v(0, 'init-a')], ['b', v(0, 'init-b')]]);
  const W = {
    now: T0, genesis: 'g0', down: false, n: 0, behind: 0, catchStep: 0,
    // I27: one private-state store per account (as levelPrivateStateProvider({ accountId })); `state` is the current account's.
    acct: 'A', stores: new Map<string, Map<string, any>>([['A', initStates()], ['B', initStates()]]),
    get state(): Map<string, any> { return this.stores.get(this.acct)!; },
    delta: new Map<string, number>([['init-a', 0], ['init-b', 0]]),
    parent: new Map<string, string | null>([['init-a', null], ['init-b', null]]),
    byId: new Map<string, Tx>(), byTag: new Map<string, Tx>(), txs: [] as Tx[],
    human: new Set<string>(),       // tags the developer handled with resolve/discard
    humanSet: new Set<string>(),    // states written by resolve({ set })
    external: new Set<string>(),    // states written outside call-guard
    knownLeft: new Set<string>(), // reservations left by a failed journal.remove (known gap I20)
    failGet: new Set<string>(),     // journal keys whose get() throws EIO (legacy-read failure, Fable F4 must-fix 1)
    inResolve: false, cut: null as Cut, cutCount: 0, hung: null as null | (() => void),
    violations: [] as string[], log: [] as string[],
  };
  const bad = (m: string) => { W.violations.push(m); };
  const sc = (acct = W.acct) => (scoped ? acct : undefined); // the guard's scope (unscoped scenarios: none, and no account switches)
  const inner = new MemoryJournalStore();
  const rawGet = (key: string) => inner.get(key).catch(() => null);
  // What an indexer that has indexed up to time `at` lists for this tx (each landing shows lagSec after its block).
  const listed = (tx: Tx, at: number) => tx.network !== W.genesis || !tx.arrived ? [] : tx.lands.filter((l) => l.at <= tx.ttl && l.at + tx.lagSec * 1000 <= at);
  const seen = (tx: Tx, ...st: St[]) => listed(tx, W.now).some((l) => st.includes(l.status)); // what a caught-up indexer shows now
  const visible = (tx: Tx) => seen(tx, 'SucceedEntirely');
  const landed = (tx: Tx) => tx.arrived && tx.lands.some((l) => l.status === 'SucceedEntirely' && l.at <= tx.ttl && l.at <= W.now); // on its own network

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
    get: async (k) => { if (W.failGet.has(k)) throw new Error('EIO: injected read failure'); return inner.get(k); },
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
        if (tx && tx.acct !== W.acct) bad(`I27 save of account ${tx.acct}'s candidate ${x.tag} into account ${W.acct}'s store`);
        if (!tx || !visible(tx)) bad(`I8 save of ${x.tag} whose tx is not SucceedEntirely on chain`);
      }
      W.state.set(k, x); await hook('set:after');
    },
  };
  const node = {
    async submitTx(f: any) {
      await hook('submit:before');
      const tx: Tx = f.tx;
      const e = await rawGet(keyOf('c', tx.ps, tx.scope));
      if (!e || e.phase !== 'submitting' || !tx.ids.every((i) => e.txIds?.includes(i)) || !f.ttl || e.ttl !== new Date(f.ttl).toISOString()) bad(`I3/I4/I10 bytes left without a durable submitting entry with ids+TTL (entry ${e?.phase})`);
      if (tx.node === 'reject') throw new Error('1010: Invalid Transaction: Custom error');
      if (tx.node === 'lost') throw new Error('socket hang up ECONNRESET');
      tx.arrived = true; tx.entryId = e?.id;
      const at = tx.landSec < 0 ? tx.ttl : W.now + tx.landSec * 1000;
      tx.lands = ({ land: [{ at, status: 'SucceedEntirely' }], never: [], fail: [{ at, status: 'FailEntirely' }], partial: [{ at, status: 'FailFallible' }],
        failThenLand: [{ at, status: 'FailEntirely' }, { at: at + tx.againSec * 1000, status: 'SucceedEntirely' }] } as Record<Fate, Tx['lands']>)[tx.fate];
      await hook('submit:after');
      if (tx.node === 'arrivedErr') throw new Error('ECONNRESET after send');
      if (tx.node === 'retry1010') throw new Error('1010: Invalid Transaction: Custom error (retry of a tx that already arrived)');
      return tx.ids[0];
    },
  };
  const sdk = {
    async createUnprovenCallTx(_p: any, o: any) {
      await hook('build');
      const s = o.step; const cur = await ps.get(o.privateStateId);
      const tag = `c${++W.n}`; const ids = s.multiId ? [`ab${W.n}`, `cd${W.n}`] : [`ab${W.n}`]; // hex, as real tx identifiers
      // fastDrop is only for wallets that never retry and chains without replays (its documented premise): no such worlds then
      const fate: Fate = fastDrop && s.fate === 'failThenLand' ? 'fail' : s.fate; const nodeB = fastDrop && s.node === 'retry1010' ? 'reject' : s.node;
      const tx: Tx = { ids, tag, ps: o.privateStateId, acct: W.acct, scope: sc(), ttl: W.now + s.ttlSec * 1000, fate, landSec: s.landSec, againSec: s.againSec, lagSec: s.lagSec, node: nodeB, arrived: false, lands: [], network: W.genesis };
      W.txs.push(tx); W.byTag.set(tag, tx); for (const i of ids) W.byId.set(i, tx);
      W.delta.set(tag, s.delta); W.parent.set(tag, cur.tag);
      return { private: { nextPrivateState: v(cur.total + s.delta, tag, cur.tag), unprovenTx: { tx, ttl: s.noTtl ? undefined : tx.ttl } } };
    },
    async submitTxAsync(p: any, o: any) { return p.midnightProvider.submitTx(o.unprovenTx); },
    inspect(f: any) { return { txIds: f.tx.ids, ttl: f.ttl, zswap: [], dust: [] }; },
  };
  // A fake indexer GraphQL endpoint behind the REAL indexerChain (src/chain/indexer.ts), so its read order is what is tested.
  // While catching up (W.behind > 0) the indexer gains catchStep DURING each request: block fields are answered from the
  // new head, tx lookups from the snapshot before (the worst order GraphQL allows between sibling fields).
  const blk = (t: number) => { const h = heightAt(t); return { height: h, timestamp: BASE + h * 1000, hash: `${W.genesis}:${h}` }; };
  const fakeFetch = async (_u: string, init: { body: string }) => {
    const { query, variables } = JSON.parse(init.body) as { query: string; variables: Record<string, string> };
    if (W.down) throw new Error('indexer request timed out');
    const data: any = {};
    if (query.includes('block(offset: { height: 0 }) { hash } }') && !query.includes('transactions')) data.block = { hash: W.genesis }; // genesis()
    else {
      await hook('observe');
      const before = W.now - W.behind; W.behind = Math.max(0, W.behind - W.catchStep); const head = blk(W.now - W.behind);
      if (!query.includes('transactions')) data.block = head; // R1
      else { // R2
        data.head = head; data.block = head; // (block: lets the pre-0.1.0 single-request reader run against this fake, for mutation checks)
        const h1 = Number(/at: block\(offset: \{ height: (\d+) \}\)/.exec(query)?.[1]);
        data.at = h1 <= head.height ? { hash: `${W.genesis}:${h1}` } : null;
        data.g = { hash: W.genesis };
        for (const [, alias, v] of query.matchAll(/(t\d+): transactions\(offset: \{ identifier: \$(i\d+) \}\)/g)) {
          const tx = W.byId.get(variables[v]);
          data[alias] = tx ? listed(tx, before).map((l) => ({ block: { height: heightAt(l.at) }, transactionResult: { status: GQL[l.status] } })) : [];
        }
      }
    }
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  const providers = { privateStateProvider: ps, midnightProvider: node };
  const events: GuardEvent[] = [];
  // I25: what leaves the guard (events, errors, reconcile results) carries no candidate state and no live journal object.
  const leak = (x: any, where: string) => {
    const ent = x?.entry;
    if (ent && 'id' in ent && ('nextPrivateState' in ent || !Object.isFrozen(ent) || (ent.txIds && !Object.isFrozen(ent.txIds)))) bad(`I25 ${where}: entry is not a frozen copy without nextPrivateState`);
    const dump = JSON.stringify({ message: x?.message, ...x }, (_k, v) => typeof v === 'bigint' ? String(v) : v);
    if (/"from":|nextPrivateState/.test(dump)) bad(`I25 ${where}: candidate private state left the guard`);
  };
  const liveRuns = new Set<string>(); let procN = 0;
  function proc() {
    const run = `run${++procN}`; liveRuns.add(run); const held = new Set<string>();
    const liveness: Liveness = {
      me: () => ({ pid: procN, host: 'sim', run }),
      alive: (o) => liveRuns.has(o.run),
      withLock: async (key, fn) => { if (held.has(key)) return BUSY; held.add(key); try { return await fn(); } finally { held.delete(key); } },
    };
    const onEvent = async (ev: GuardEvent) => { events.push(ev); leak(ev, `'${ev.kind}' event`); if (ev.kind === 'settled') count(ev.outcome); if (ev.kind === 'resolved') count(`resolve:${ev.action}`); };
    const chain = indexerChain('http://indexer.invalid/api/v4/graphql', 60_000, fakeFetch as any);
    return { run, guard: createGuardCore(providers, { journal, chain, sdk, liveness, waitMs: 2, pollMs: 1, ttlMarginMs: MARGIN, fastDrop, onEvent, scope: sc() }) };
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
  const snapshot = async () => ({ j: JSON.stringify((await inner.list()).entries.map((e) => [e.id, e.phase, e.txIds])), s: JSON.stringify([...W.stores].map(([a, m]) => [a, [...m].map(([k, x]) => [k, x.tag])])) });

  async function checkAll(where: string) {
    const { entries } = await inner.list();
    for (const e of entries) if (e.key !== keyOf(e.contractAddress, e.privateStateId, e.scope)) bad(`I6 entry under the wrong key`);
    for (const e of entries) { const tx = W.byId.get(e.txIds?.[0] ?? ''); if (tx && e.scope !== tx.scope) bad(`I27 entry scope ${e.scope} is not the scope of its call's guard (${tx.scope}, account ${tx.acct})`); }
    for (const [acct, store] of W.stores) for (const [ps, s] of store) {
      const k = `${acct}/${ps}`;
      const anc = ancestry(s.tag);
      // I8 (state level): the stored state is built only from txs that landed SucceedEntirely (or the developer's own choices).
      for (const t of anc) { const tx = W.byTag.get(t); if (tx && !landed(tx) && !W.human.has(t)) bad(`I8 ${k} holds ${t}, whose tx did not land (${tx.fate}, arrived ${tx.arrived})`); }
      const sum = anc.reduce((a, t) => a + (W.delta.get(t) ?? NaN), 0);
      if (sum !== s.total) bad(`I8 ${k} total ${s.total} is not the sum of its history ${sum}`);
    }
    // I1 (no loss): every tx that landed SucceedEntirely is in the stored history, still journaled, or handled by the developer.
    for (const tx of W.txs) {
      if (!landed(tx) || W.human.has(tx.tag)) continue;
      const inHistory = ancestry(W.stores.get(tx.acct)!.get(tx.ps).tag).includes(tx.tag);
      const journaled = entries.some((e) => e.txIds?.some((i) => tx.ids.includes(i)));
      if (!inHistory && !journaled) bad(`I1 ${tx.tag} landed SucceedEntirely but is neither stored nor journaled (${where})`);
    }
  }

  function checkResults(rs: any[]) {
    for (const r of rs) leak(r, 'result');
    // every entry, damaged ones included (an unparseable TTL is undecidable since T10 round 2, no NaN)
    for (const r of rs) if ((r.retryAfterMs !== undefined) !== (r.outcome === 'pending') || (r.outcome === 'pending' && !(r.retryAfterMs >= 0))) bad(`I17 ${r.outcome} with retryAfterMs ${r.retryAfterMs}`);
  }
  // The only runtime invariant a well-behaved world may trip: a store whose set() silently does nothing (I5).
  const unexpected = (e: any, cut: Cut) => e instanceof InvariantError && !(e.id === 'I5' && cut?.point === 'set:noop');
  async function afterCall(r: { v?: any; e?: any; crashed?: true }, s: Step) {
    if (r.crashed) return;
    if (r.e) leak(r.e, `callTx ${r.e.constructor?.name}`);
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

  W.log.push(`fastDrop ${fastDrop}`); if (fastDrop) count('fastDrop');
  for (const s of steps) {
    W.log.push(JSON.stringify(s));
    const before = await snapshot();
    const foreignBefore = (await inner.list()).entries.filter((e) => e.network && e.network !== W.genesis && (e.phase === 'submitting' || e.phase === 'submitted')).map((e) => e.id); // pre-submit: never sent, may go
    const downAll = W.down;
    const evFrom = events.length;
    if (s.t === 'call') {
      // I6/I27 upgrade (Fable F4): an unscoped entry for the same pair (readable or not) blocks a scoped call; nothing is sent.
      const legacy = scoped && inner.m.has(keyOf('c', s.ps)); const sentBefore = W.txs.filter((t) => t.arrived).length;
      const r = await op(() => P.guard.callTx({ contractAddress: 'c', privateStateId: s.ps, circuitId: 'x', step: s }), s.cut);
      count(r.v ? 'callTx:stored' : r.crashed ? 'callTx:crashed' : `callTx:${r.e?.constructor?.name}`);
      if (legacy) { count('upgrade:blocked'); if (r.v || W.txs.filter((t) => t.arrived).length !== sentBefore) bad('I6/I27 a scoped call went out beside an unscoped (legacy) entry of the same pair'); }
      await afterCall(r, s);
    } else if (s.t === 'advance') W.now += s.sec * 1000;
    else if (s.t === 'indexer') W.down = s.down;
    else if (s.t === 'catchup') { W.behind = Math.min(s.behindSec * 1000, W.now - BASE); W.catchStep = s.stepSec * 1000; count('catchup'); }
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
      const key = keyOf('c', s.ps, sc()); const e = await rawGet(key);
      const tx = e?.txIds?.length ? W.byId.get(e.txIds[0]) : undefined;
      const landedNow = !!tx && seen(tx, 'SucceedEntirely', 'FailFallible') && !W.down && e!.network === W.genesis;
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
    else if (s.t === 'upgrade') { if (!scoped) { scoped = true; kill(); count('upgrade'); } } // the app starts passing scope (rc3 -> rc4 journal)
    else if (s.t === 'failGet') { const k = keyOf('c', s.ps); if (s.on) W.failGet.add(k); else W.failGet.delete(k); }
    else if (s.t === 'account') { if (scoped) { W.acct = W.acct === 'A' ? 'B' : 'A'; kill(); count('account'); } }
    else if (s.t === 'xresolve') {
      if (scoped) {
        const key = keyOf('c', s.ps, W.acct === 'A' ? 'B' : 'A'); const e = await rawGet(key);
        const r = await op(() => (s.action === 'discard' ? P.guard.discard(key) : P.guard.resolve(key, s.action)));
        if (e) { count('xresolve'); if (!r.e) bad(`I27 ${s.action} of another account's entry accepted`); }
        const after = await snapshot();
        if (after.s !== before.s || after.j !== before.j) bad(`I27 refused cross-account ${s.action} changed state or journal`);
      }
    }
    else if (s.t === 'reset') W.genesis = `g${++W.n}`;
    else if (s.t === 'external') { const cur = W.state.get(s.ps); const tag = `x${++W.n}`; W.delta.set(tag, s.delta); W.parent.set(tag, cur.tag); W.external.add(tag); W.state.set(s.ps, v(cur.total + s.delta, tag, cur.tag)); }
    else if (s.t === 'damage') {
      const key = keyOf('c', s.ps, sc()); const e = await rawGet(key);
      if (e && (e.phase === 'submitting' || e.phase === 'submitted')) {
        const d: any = { ...e };
        if (s.how === 'noIds') delete d.txIds; else if (s.how === 'nonHex') d.txIds = (e.txIds ?? ['00']).map((i) => `zz-${i}`);
        else if (s.how === 'noTtl') delete d.ttl; else d.ttl = 'not-a-date';
        await inner.put(d); count(`damage:${s.how}`);
        // without a hex id the chain can never be asked: the model no longer holds the guard to I1 for this tx
        if (s.how === 'noIds' || s.how === 'nonHex') for (const i of e.txIds ?? []) { const tx = W.byId.get(i); if (tx) W.human.add(tx.tag); }
      }
    } else if (s.t === 'force') {
      const key = keyOf('c', s.ps, sc()); const e = await rawGet(key);
      const r = await op(() => P.guard.discard(key, { force: true, reason: 'model' }));
      if (!r.e && e) {
        count('force');
        if (stuckReason(e) === null && e.network === W.genesis) bad(`I21/I1 force discard removed an entry reconcile/resolve could settle (${e.phase})`);
        for (const i of e.txIds ?? []) { const tx = W.byId.get(i); if (tx) W.human.add(tx.tag); }
      }
      if (r.e && e && !(await rawGet(key))) bad('refused force discard removed the entry');
    } else if (s.t === 'discard') {
      const key = keyOf('c', s.ps, sc()); const e = await rawGet(key);
      const r = await op(() => P.guard.discard(key));
      if (!r.e && e) { if (e.network === W.genesis) bad('I14 discard removed a this-network entry'); for (const i of e.txIds ?? []) { const tx = W.byId.get(i); if (tx) W.human.add(tx.tag); } }
    }
    // I7: a step that ran with the indexer down changes neither private state nor any submitted entry.
    if (downAll && W.down && ['reconcile', 'reconcile2', 'resolve', 'call', 'race', 'discard', 'force'].includes(s.t)) {
      const after = await snapshot();
      const sub = (x: string) => JSON.parse(x).filter((r: any) => r[1] === 'submitting' || r[1] === 'submitted');
      if (after.s !== before.s || JSON.stringify(sub(after.j)) !== JSON.stringify(sub(before.j))) bad(`I7 step ${s.t} changed state or submitted entries while the indexer was down`);
    }
    // I14: foreign entries leave only through discard().
    if (s.t !== 'discard' && s.t !== 'force') { const now = new Set((await inner.list()).entries.map((e) => e.id)); for (const id of foreignBefore) if (!now.has(id)) bad('I14 a foreign-network entry was removed without discard()'); }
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
    W.down = false; W.now += 3 * H;
    for (const acct of scoped ? ['A', 'B'] : [W.acct]) { // I27: each account drains its own entries (the other's are foreign to it)
      W.acct = acct; kill();
      const r1 = await op(() => P.guard.reconcile()); const r2 = await op(() => P.guard.reconcile());
      if (r1.e || r2.e) bad(`drain reconcile threw ${String(r1.e ?? r2.e)}`);
      const stuckIds = new Set((await inner.list()).entries.filter((e) => stuckReason(e) !== null).map((e) => e.id)); // damaged: outside I24
      for (const x of r2.v ?? []) if (!['foreign', 'undecidable', 'conflict'].includes(x.outcome) && !stuckIds.has(x.entry?.id)) bad(`I24 drain: entry left as ${x.outcome}: ${x.detail}`);
      for (const x of r2.v ?? []) if (x.outcome === 'foreign' && x.entry?.scope === sc() && x.entry?.network === W.genesis) bad(`I24 drain: own-account entry left foreign: ${x.detail}`);
    }
    await checkAll('drain');
    // I21 drain: every entry left has a way out: discard (foreign), discard with force (stuck), resolve (landed).
    for (const e of (await inner.list()).entries) {
      if (e.scope !== undefined && e.scope !== sc()) { W.acct = e.scope; kill(); } // the way out of an account's entry is that account's guard
      const tag = (e.txIds ?? []).map((i) => W.byId.get(i)?.tag).find(Boolean);
      const way = e.network && e.network !== W.genesis ? () => P.guard.discard(e.key)
        : stuckReason(e) !== null ? () => P.guard.discard(e.key, { force: true, reason: 'drain' }).catch((err) => { if (/use resolve/.test(err.message)) return P.guard.resolve(e.key, 'drop'); throw err; })
        : () => P.guard.resolve(e.key, 'drop');
      if (tag) W.human.add(tag);
      const r = await op(way as () => Promise<unknown>);
      if (r.e) bad(`I21 drain: no way out for a ${e.phase} entry (${stuckReason(e) ?? 'settleable'}): ${String(r.e?.message ?? r.e).slice(0, 120)}`);
    }
    if ((await inner.list()).entries.length) bad('I21 drain: entries left after discard / force / resolve');
  }
  if (W.violations.length) throw new Error(`${W.violations.join('\n')}\n--- log ---\n${W.log.join('\n')}`);
}

// Fixed scenarios always run first: the indexer is catching up while a tx that landed is past TTL + margin. A tx lands
// 100 s after submit (TTL 300 s); the indexer restarts 900 s behind and gains 500 s per request; reconcile at TTL + 150 s.
// R1 reads the head at submit + 50 s, R2's lookups see submit + 50 s (tx not indexed yet: empty) while R2's block field
// is at submit + 550 s, past TTL + margin. Taking the time from the lookup request (the pre-fix single request) drops it.
const landedCall = { t: 'call', ps: 'a', delta: 1, fate: 'land', againSec: 1, landSec: 100, lagSec: 0, ttlSec: 300, noTtl: false, multiId: false, node: 'ok', cut: null };
const CATCHUP_EXAMPLES: [boolean, Step[]][] = [
  [false, [landedCall, { t: 'catchup', behindSec: 900, stepSec: 500 }, { t: 'nearTtl', sec: 150 }, { t: 'reconcile', cut: null }]],
  [false, [landedCall, { t: 'catchup', behindSec: 700, stepSec: 600 }, { t: 'nearTtl', sec: 130 }, { t: 'reconcile', cut: null }]],
  // one jump covers the whole gap: the pre-fix single request saw "empty" (lookup at submit - 550 s) next to a block time
  // of submit + 450 s, past TTL + margin, and dropped the landed tx
  [false, [landedCall, { t: 'catchup', behindSec: 1000, stepSec: 1000 }, { t: 'nearTtl', sec: 150 }, { t: 'reconcile', cut: null }]],
  // the same, but the network is reset while the process lives: the landed tx's entry must stay (foreign), never be dropped
  [false, [{ ...landedCall, landSec: 0, lagSec: 60 }, { t: 'reset' }, { t: 'nearTtl', sec: 600 }, { t: 'reconcile', cut: null }]],
];
const t0 = performance.now();
const ACCOUNT_EXAMPLES: [boolean, Step[], boolean][] = [
  // the A11 reproduction: A's call lands, A's process dies before the save, the wallet switches to B (same journal,
  // same initial states), B reconciles. rc3 saved A's candidate into B's store and deleted A's entry.
  [false, [{ ...landedCall, landSec: 0, cut: { kind: 'crash', point: 'observe', nth: 1 } }, { t: 'account' }, { t: 'reconcile', cut: null }, { t: 'xresolve', ps: 'a', action: 'drop' }, { t: 'account' }, { t: 'reconcile', cut: null }], true],
];
// Fable F4 recommendation 8 (upgrade, mixed): an unscoped (rc3) guard's call lands and its process dies before the save;
// the app restarts passing scope. The scoped guard's calls on that pair are refused while the legacy entry is there,
// also while reading it fails (EIO: fail closed, must-fix 1); its reconcile settles the legacy entry; then calls go on.
const UPGRADE_EXAMPLES: [boolean, Step[], boolean][] = [
  [false, [{ ...landedCall, landSec: 0, cut: { kind: 'crash', point: 'observe', nth: 1 } }, { t: 'upgrade' },
    { t: 'failGet', ps: 'a', on: true }, { ...landedCall, landSec: 0 }, { t: 'failGet', ps: 'a', on: false },
    { ...landedCall, landSec: 0 }, { t: 'call', ps: 'b', delta: 2, fate: 'land', againSec: 1, landSec: 0, lagSec: 0, ttlSec: 300, noTtl: false, multiId: false, node: 'ok', cut: null },
    { t: 'reconcile', cut: null }, { ...landedCall, landSec: 0 }], false],
  // the same with fastDrop, and the legacy entry still pending (not landed yet) when the scoped guard starts
  [true, [{ ...landedCall, landSec: 30, cut: { kind: 'crash', point: 'observe', nth: 1 } }, { t: 'upgrade' }, { ...landedCall, landSec: 0 },
    { t: 'advance', sec: 60 }, { t: 'reconcile', cut: null }, { ...landedCall, landSec: 0 }], false],
];
await fc.assert(fc.asyncProperty(fc.integer({ min: 0, max: 3 }).map((x) => x === 0), fc.array(stepA, { minLength: 1, maxLength: 30 }), fc.integer({ min: 0, max: 2 }).map((x) => x !== 0), scenario),
  { numRuns: runs(3000), seed, examples: [...CATCHUP_EXAMPLES.map(([f, st]) => [f, st, false] as [boolean, Step[], boolean]), ...ACCOUNT_EXAMPLES, ...UPGRADE_EXAMPLES] });
console.log(`ok model: ${runs(3000)} random scenarios (cut at random points, chain lands/never/fails/partial/fail-then-lands/lags/down/catches up, wallet retry 1010, fastDrop on/off, reconcile/resolve/discard/restart/reset, damaged entries + force discard, account switches over one journal (scope, I27) in 2 of 3; ${CATCHUP_EXAMPLES.length} fixed catch-up/genesis + ${ACCOUNT_EXAMPLES.length} account-switch + ${UPGRADE_EXAMPLES.length} upgrade (legacy unscoped entry, then scoped guard) scenarios first), invariants held after every step, every leftover entry had a way out (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
console.log(`   seen: ${[...stats].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
