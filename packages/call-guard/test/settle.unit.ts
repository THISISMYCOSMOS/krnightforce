// reconcile()/resolve() decisions with fake providers (no chain). node test/settle.unit.ts
import assert from 'node:assert/strict';
import { createCallGuard, MemoryJournalStore, keyOf, stateHash, InvariantError } from '../src/index.ts';
import { BUSY } from '../src/core/types.ts';
import { hostname } from 'node:os';

const store = new Map<string, unknown>();
const chain = new Map<string, { status: string; blockHeight: number }>();
const broken = new Set<string>();
let hang = false; let genesis = 'g-preview';
const providers = {
  privateStateProvider: { forContract: () => ({ get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: unknown) => { store.set(k, v); } }) },
};
// Fake indexer: explicit empty answer unless broken (error) or hanging (no answer at all).
const fakeChain = (time: () => Date) => ({
  observe: async (ids: string[]) => {
    if (hang) throw new Error('indexer request timed out');
    for (const id of ids) { if (broken.has(id)) throw new Error('indexer error: boom'); const r = chain.get(id); if (r) return { time: time(), found: { txId: id, ...r }, network: genesis }; }
    return { time: time(), found: null, network: genesis };
  },
  genesis: async () => genesis,
});
const DEAD = { pid: 2 ** 22 + 7, host: hostname(), run: 'old' };
const LIVE = { pid: process.ppid, host: hostname(), run: 'x' };
const t = (s: string) => `2026-12-19T${s}:00.000Z`;
let chainNow = new Date(t('12:00'));
const j = new MemoryJournalStore();
const v1 = { v: 1n, bytes: new Uint8Array([1]) }; const v2 = { v: 2n, bytes: new Uint8Array([2]) };
async function add(ps: string, phase: any, extra: any = {}) {
  store.set(ps, extra.stored ?? v1);
  await j.put({ key: keyOf('c1', ps), id: ps, contractAddress: 'c1', privateStateId: ps, circuitId: 'deposit', phase, owner: extra.owner ?? DEAD,
    prevHash: stateHash(v1), nextHash: stateHash(v2), nextPrivateState: v2, txIds: extra.tx ? [extra.tx] : undefined, ttl: extra.ttl ?? t('13:00'),
    network: extra.network ?? 'g-preview', createdAt: t('11:59'), updatedAt: extra.updatedAt ?? new Date().toISOString() });
}
await add('built-dead', 'built');
await add('built-live', 'built', { owner: LIVE });
await add('built-stale', 'built', { owner: LIVE, updatedAt: t('09:00') });
await add('landed', 'submitted', { tx: 'tx-ok' });
await add('landed-saved', 'submitted', { tx: 'tx-ok2', stored: v2 });
await add('landed-changed', 'submitted', { tx: 'tx-ok3', stored: { v: 9n } });
await add('failed', 'submitted', { tx: 'tx-fail' });
await add('partial', 'submitted', { tx: 'tx-partial' });
await add('missing-ttl-passed', 'submitted', { tx: 'tx-none1', ttl: t('11:00') });
await add('missing-before-ttl', 'submitted', { tx: 'tx-none2', ttl: t('13:00') });
await add('submitting-missing', 'submitting', { tx: 'tx-none3', ttl: t('13:00') });
await add('indexer-error', 'submitted', { tx: 'tx-broken' });
await add('other-net', 'submitted', { tx: 'tx-none4', network: 'g-old-devnet' });
j.m.set('bad-key', 'not json at all');
chain.set('tx-ok', { status: 'SucceedEntirely', blockHeight: 10 });
chain.set('tx-ok2', { status: 'SucceedEntirely', blockHeight: 11 });
chain.set('tx-ok3', { status: 'SucceedEntirely', blockHeight: 12 });
chain.set('tx-fail', { status: 'FailEntirely', blockHeight: 13 });
chain.set('tx-partial', { status: 'FailFallible', blockHeight: 14 });
broken.add('tx-broken');

const g = createCallGuard(providers, { journal: j, chain: fakeChain(() => chainNow) as any, sdk: {} as any });
const r = Object.fromEntries((await g.reconcile()).map((x) => [x.entry?.id ?? x.key, x]));
const expect: Record<string, string> = {
  'built-dead': 'dropped', 'built-live': 'busy', 'built-stale': 'dropped',
  landed: 'stored', 'landed-saved': 'stored', 'landed-changed': 'conflict', failed: 'pending', partial: 'undecidable',
  'missing-ttl-passed': 'dropped', 'missing-before-ttl': 'pending', 'submitting-missing': 'pending', 'indexer-error': 'offline', 'bad-key': 'unreadable', 'other-net': 'foreign',
};
for (const [id, want] of Object.entries(expect)) { assert.equal(r[id]?.outcome, want, `${id}: ${r[id]?.detail}`); console.log(`ok ${id}: ${want} — ${r[id].detail}`); }
assert.deepEqual(store.get('landed'), v2); assert.deepEqual(store.get('landed-changed'), { v: 9n }); assert.deepEqual(store.get('failed'), v1); assert.deepEqual(store.get('partial'), v1);
assert.ok(r['missing-before-ttl'].retryAfterMs! > 0);
const left = (await j.list()).entries.map((e) => e.id).sort();
assert.deepEqual(left, ['built-live', 'failed', 'indexer-error', 'landed-changed', 'missing-before-ttl', 'other-net', 'partial', 'submitting-missing']);
console.log('ok store and journal after reconcile');

// The old prototype dropped a tx after 15 s unseen. The local clock is now far past the TTL (12/19 13:00 vs real time),
// but chain time is not: still pending. Only chain time past TTL + margin drops it.
chainNow = new Date(t('13:01'));
{ const rr = await g.reconcile(); for (const id of ['missing-before-ttl', 'failed']) assert.equal(rr.find((x) => x.entry?.id === id)?.outcome, 'pending'); }
console.log('ok within margin after TTL: still pending (empty answer, and FailEntirely by default)');
chainNow = new Date(t('13:03'));
{ const rr = await g.reconcile(); for (const id of ['missing-before-ttl', 'failed']) assert.equal(rr.find((x) => x.entry?.id === id)?.outcome, 'dropped'); }
assert.deepEqual(store.get('failed'), v1); console.log('ok chain time past TTL + margin: dropped (empty answer, and FailEntirely by default)');
// fastDrop: FailEntirely is dropped at once, before TTL.
{
  await add('failed-fast', 'submitted', { tx: 'tx-fail' }); chainNow = new Date(t('12:00'));
  const gf = createCallGuard(providers, { journal: j, chain: fakeChain(() => chainNow) as any, sdk: {} as any, fastDrop: true });
  assert.equal((await g.reconcile()).find((x) => x.entry?.id === 'failed-fast')?.outcome, 'pending');
  assert.equal((await gf.reconcile()).find((x) => x.entry?.id === 'failed-fast')?.outcome, 'dropped');
  console.log('ok FailEntirely before TTL: pending by default, dropped with fastDrop');
}
// The network must come with the answer (I14): a reader that leaves it out gets no decision for an entry with a network.
{
  await add('no-net', 'submitted', { tx: 'tx-none7', ttl: t('11:00') }); chainNow = new Date(t('23:00'));
  const gn = createCallGuard(providers, { journal: j, chain: { observe: async () => ({ time: chainNow, found: null }), genesis: async () => genesis } as any, sdk: {} as any });
  const rn = (await gn.reconcile()).find((x) => x.entry?.id === 'no-net');
  assert.equal(rn?.outcome, 'offline'); assert.match(rn!.detail, /no network/); assert.ok(await j.get(keyOf('c1', 'no-net')));
  assert.equal((await g.reconcile()).find((x) => x.entry?.id === 'no-net')?.outcome, 'dropped');
  console.log('ok answer without network: offline, kept; with network: decided');
}
// A lookup that hangs/times out is NOT "not found": even long past TTL nothing is dropped (Fable 12/20, must-fix 1).
await add('hung', 'submitted', { tx: 'tx-none5', ttl: t('11:00') });
hang = true; chainNow = new Date(t('23:00'));
assert.equal((await g.reconcile()).find((x) => x.entry?.id === 'hung')?.outcome, 'offline'); hang = false;
assert.ok((await j.get(keyOf('c1', 'hung')))); console.log('ok hung lookup long past TTL: offline, kept (never dropped)');
assert.equal((await g.reconcile()).find((x) => x.entry?.id === 'hung')?.outcome, 'dropped'); console.log('ok explicit empty answer past TTL: dropped');
// Chain can't be asked: never decided.
const g2 = createCallGuard(providers, { journal: j, chain: { observe: async () => { throw new Error('ECONNREFUSED'); }, genesis: async () => { throw new Error('ECONNREFUSED'); } } as any, sdk: {} as any });
assert.equal((await g2.reconcile()).find((x) => x.entry?.id === 'landed-changed')?.outcome, 'offline'); console.log('ok indexer unreachable: offline, kept');

// The developer decides undecidable/conflict entries. resolve() asks the chain again and refuses anything not landed.
await add('fresh', 'submitted', { tx: 'tx-none6', ttl: '2027-01-01T00:00:00.000Z' });
await assert.rejects(g.resolve(keyOf('c1', 'fresh'), 'store'), /only for landed calls/); assert.deepEqual(store.get('fresh'), v1);
await assert.rejects(g.resolve(keyOf('c1', 'built-live'), 'store'), /never sent/);
await assert.rejects(g2.resolve(keyOf('c1', 'partial'), 'store'), /cannot ask the chain/); console.log('ok resolve refused: not landed / never sent / chain unreachable');
await g.resolve(keyOf('c1', 'partial'), 'drop'); assert.deepEqual(store.get('partial'), v1);
await g.resolve(keyOf('c1', 'landed-changed'), { set: { v: 11n } }); assert.deepEqual(store.get('landed-changed'), { v: 11n });
await g.discard('bad-key');
await assert.rejects(g.discard(keyOf('c1', 'fresh')), /use reconcile/);
await g.discard(keyOf('c1', 'other-net')); assert.equal(await j.get(keyOf('c1', 'other-net')), null); console.log('ok discard: other-network entry yes, this-network entry no');
assert.deepEqual((await j.list()).unreadable, []); console.log('ok resolve drop / set, discard unreadable');
// A late reconcile must not delete a newer call's entry (two tabs restored together, Fable must-fix 3).
const k9 = keyOf('c1', 'late'); store.set('late', v1);
const old = { key: k9, id: 'old-call', contractAddress: 'c1', privateStateId: 'late', circuitId: 'x', phase: 'built' as const, owner: DEAD, createdAt: t('10:00'), updatedAt: t('10:00') };
await j.put(old);
await j.remove(k9, 'old-call'); await j.put({ ...old, id: 'new-call', owner: LIVE, updatedAt: new Date().toISOString() });
await j.remove(k9, 'old-call'); assert.equal((await j.get(k9))?.id, 'new-call');
await assert.rejects(j.put({ ...old }), /another call/); console.log('ok remove/put by entry id: a late reconcile leaves the newer call alone');
assert.throws(() => createCallGuard(providers, { journal: j }), /indexerUri/); console.log('ok no chain time source: refused');

// I23: one entry whose private-state store throws does not stop reconcile from settling the others.
{
  const j3 = new MemoryJournalStore();
  const st = new Map<string, unknown>([['ok', v1], ['bad', v1]]);
  const p3 = { privateStateProvider: { forContract: () => ({ get: async (k: string) => { if (k === 'bad') throw new Error('store locked'); return st.get(k) ?? null; }, set: async (k: string, v: unknown) => { st.set(k, v); } }) } };
  for (const id of ['bad', 'ok']) await j3.put({ key: keyOf('c3', id), id, contractAddress: 'c3', privateStateId: id, circuitId: 'x', phase: 'submitted', owner: DEAD,
    prevHash: stateHash(v1), nextHash: stateHash(v2), nextPrivateState: v2, txIds: ['tx-ok'], ttl: t('13:00'), network: 'g-preview', createdAt: id === 'bad' ? t('10:00') : t('10:01'), updatedAt: t('10:00') });
  const g3 = createCallGuard(p3, { journal: j3, chain: fakeChain(() => new Date(t('12:00'))) as any, sdk: {} as any });
  const out = Object.fromEntries((await g3.reconcile()).map((x) => [x.entry?.id, x.outcome]));
  assert.equal(out.ok, 'stored'); assert.equal(out.bad, 'offline'); assert.deepEqual(st.get('ok'), v2); assert.ok(await j3.get(keyOf('c3', 'bad')));
  console.log('ok I23 one failing entry: others still settled, failing one kept (offline)');
}

// I5 for resolve: the stored state is read back and must hash to what was written before the entry is removed.
{
  const j5 = new MemoryJournalStore(); const st = new Map<string, unknown>([['r', { v: 9n }]]); let mode: 'noop' | 'other' | 'ok' = 'noop';
  const p5 = { privateStateProvider: { forContract: () => ({ get: async (k: string) => st.get(k) ?? null,
    set: async (k: string, v: unknown) => { if (mode === 'ok') st.set(k, v); else if (mode === 'other') st.set(k, { v: 123n }); } }) } };
  await j5.put({ key: keyOf('c5', 'r'), id: 'r', contractAddress: 'c5', privateStateId: 'r', circuitId: 'x', phase: 'submitted', owner: DEAD,
    prevHash: stateHash(v1), nextHash: stateHash(v2), nextPrivateState: v2, txIds: ['tx-partial'], ttl: t('13:00'), network: 'g-preview', createdAt: t('10:00'), updatedAt: t('10:00') });
  const g5 = createCallGuard(p5, { journal: j5, chain: fakeChain(() => new Date(t('12:00'))) as any, sdk: {} as any });
  const k5 = keyOf('c5', 'r');
  await assert.rejects(g5.resolve(k5, 'store'), (e: any) => e instanceof InvariantError && e.id === 'I5'); assert.ok(await j5.get(k5));
  mode = 'other';
  await assert.rejects(g5.resolve(k5, { set: { v: 5n } }), (e: any) => e instanceof InvariantError && e.id === 'I5'); assert.ok(await j5.get(k5));
  mode = 'ok'; await g5.resolve(k5, 'store'); assert.deepEqual(st.get('r'), v2); assert.equal(await j5.get(k5), null);
  console.log('ok I5 resolve: a store that did not keep the written state -> InvariantError, entry kept; a real save removes it');
}

// HELD (I18) is process-global: two copies of the package in one process share the in-process lock.
{
  const a = await import('../src/lock/owner.ts?copy=a'); const b = await import('../src/lock/owner.ts?copy=b');
  assert.notEqual(a.nodeLiveness, b.nodeLiveness, 'test needs two module instances');
  const la = a.nodeLiveness(); const lb = b.nodeLiveness();
  let inner: unknown;
  await la.withLock('k-held', async () => { inner = await lb.withLock('k-held', async () => 'ran'); });
  assert.equal(inner, BUSY); assert.equal(await lb.withLock('k-held', async () => 'ran'), 'ran');
  console.log('ok HELD shared across two copies of the package (Symbol.for registry): second copy sees BUSY');
}

// I21: discard(key, { force: true, reason }) is the human way out for a readable entry the chain can never settle
// (damaged file or another writer: no tx ids, no hex id, no or broken TTL; pre-submit without owner). It never runs on
// its own, needs a reason, emits a 'resolved' event with the sanitized entry, and refuses anything reconcile() or
// resolve() can still settle, a tx the chain shows landed, and an entry whose ids the chain can't be asked about.
{
  const j6 = new MemoryJournalStore(); const st = new Map<string, unknown>(); const evs: any[] = []; const cand = { secret: 'CANDIDATE-SECRET' };
  const answers: Record<string, string> = { 'aa01': 'SucceedEntirely', 'aa02': 'FailEntirely' }; // aa00: none; ee00: indexer error
  const ch = { genesis: async () => 'g-preview', observe: async (ids: string[]) => {
    if (ids.includes('ee00')) throw new Error('indexer error: boom');
    if (!ids.some((i) => /^[0-9a-f]+$/i.test(i))) throw new Error('observe: no tx id is hex'); // as indexerChain
    const id = ids.find((i) => answers[i]);
    return { time: new Date(t('23:00')), found: id ? { txId: id, status: answers[id], blockHeight: 5 } : null, network: 'g-preview' };
  } };
  const p6 = { privateStateProvider: { forContract: () => ({ get: async (k: string) => st.get(k) ?? null, set: async (k: string, x: unknown) => { st.set(k, x); } }) } };
  const g6 = createCallGuard(p6, { journal: j6, chain: ch as any, sdk: {} as any, onEvent: (e) => evs.push(e) });
  const put6 = async (id: string, over: any) => { st.set(id, v1); const e: any = { key: keyOf('c6', id), id, contractAddress: 'c6', privateStateId: id, circuitId: 'x', phase: 'submitted', owner: DEAD,
    prevHash: stateHash(v1), nextHash: stateHash(cand), nextPrivateState: cand, txIds: ['aa00'], ttl: t('11:00'), network: 'g-preview', createdAt: t('10:00'), updatedAt: t('10:00'), ...over };
    for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
    await j6.put(e); return keyOf('c6', id); };
  const k = {
    noIds: await put6('no-ids', { txIds: undefined }), emptyIds: await put6('empty-ids', { txIds: [] }), noTtl: await put6('no-ttl', { ttl: undefined }),
    badTtl: await put6('bad-ttl', { ttl: 'not-a-date' }), badTtlLanded: await put6('bad-ttl-landed', { ttl: 'not-a-date', txIds: ['aa01'] }),
    badTtlFail: await put6('bad-ttl-fail', { ttl: 'garbage', txIds: ['aa02'] }), badTtlOffline: await put6('bad-ttl-offline', { ttl: 'garbage', txIds: ['ee00'] }),
    nonHex: await put6('non-hex', { txIds: ['zz-not-hex', '0xab'] }), healthy: await put6('healthy', { ttl: '2027-01-01T00:00:00.000Z' }),
    preNoOwner: await put6('pre-no-owner', { phase: 'built', owner: undefined, updatedAt: new Date().toISOString(), txIds: undefined, ttl: undefined }),
    preBadTime: await put6('pre-bad-time', { phase: 'reserved', owner: { pid: 1, host: 'elsewhere', run: 'r' }, updatedAt: 'yesterday', txIds: undefined, ttl: undefined }),
    preLive: await put6('pre-live', { phase: 'built', owner: LIVE, updatedAt: new Date().toISOString(), txIds: undefined, ttl: undefined }),
  };
  // Before: reconcile can't settle the damaged ones, however long it waits (chain time is far past every TTL).
  const before = Object.fromEntries((await g6.reconcile()).map((x) => [x.entry?.id, x.outcome]));
  // An unparseable TTL is treated like a missing one (I17: never pending with retryAfterMs NaN): undecidable, whatever the chain says.
  for (const id of ['no-ids', 'empty-ids', 'no-ttl', 'bad-ttl', 'bad-ttl-fail', 'bad-ttl-offline', 'bad-ttl-landed']) assert.equal(before[id], 'undecidable', id);
  const res = await g6.reconcile();
  for (const r of res) if (r.outcome !== 'pending') assert.equal(r.retryAfterMs, undefined, `${r.entry?.id}: retryAfterMs only for pending`);
  assert.ok(res.filter((r) => r.entry?.id?.startsWith('bad-ttl')).every((r) => /unparseable TTL/.test(r.detail)));
  for (const id of ['non-hex', 'pre-no-owner']) assert.equal(before[id], 'offline', id);
  assert.equal(before['pre-bad-time'], 'busy'); assert.equal(before['pre-live'], 'busy'); assert.equal(before.healthy, 'pending');
  st.set('bad-ttl-landed', { v: 77n }); // now with a conflicting stored state as well
  console.log('ok I21 damaged entries: reconcile alone never settles them (undecidable incl. unparseable TTL, no NaN retryAfterMs / offline / busy)');

  // Never silently: plain discard refuses and names the escape; force without a reason refuses; nothing changes.
  await assert.rejects(g6.discard(k.noIds), /force: true/);
  await assert.rejects(g6.discard(k.noIds, { force: true }), /needs a reason/);
  await assert.rejects(g6.discard(k.noIds, { force: true, reason: '  ' }), /needs a reason/);
  assert.ok(await j6.get(k.noIds)); assert.equal(evs.filter((e) => e.kind === 'resolved').length, 0);
  console.log('ok I21 force discard needs { force: true } and a reason; refusals change nothing and emit nothing');

  // Refused: anything the chain can still settle, a landed tx (resolve instead), a chain that can't be asked, a live pre-submit owner.
  await assert.rejects(g6.discard(k.healthy, { force: true, reason: 'x' }), /use reconcile/);
  await assert.rejects(g6.discard(k.preLive, { force: true, reason: 'x' }), /use reconcile/);
  await assert.rejects(g6.discard(k.badTtlLanded, { force: true, reason: 'x' }), /landed \(SucceedEntirely\); use resolve/);
  await assert.rejects(g6.discard(k.badTtlOffline, { force: true, reason: 'x' }), /cannot ask the chain/);
  for (const key of [k.healthy, k.preLive, k.badTtlLanded, k.badTtlOffline]) assert.ok(await j6.get(key));
  assert.equal(evs.filter((e) => e.kind === 'resolved').length, 0);
  console.log('ok I21 force refused: decidable entry, live owner, tx landed on chain, chain unreachable (entries kept)');
  // The landed one has its way out through resolve() (needs tx ids, not a TTL).
  await g6.resolve(k.badTtlLanded, 'store'); assert.deepEqual(st.get('bad-ttl-landed'), cand); assert.equal(await j6.get(k.badTtlLanded), null);
  console.log('ok I21 landed tx with a broken TTL leaves through resolve()');

  // Accepted: every stuck entry; journaled as a 'resolved' event with the sanitized entry and the reason; state untouched.
  const stuck = ['noIds', 'emptyIds', 'noTtl', 'badTtl', 'badTtlFail', 'nonHex', 'preNoOwner', 'preBadTime'] as const;
  for (const name of stuck) {
    const id = (await j6.get(k[name]))!.id; const n = evs.length;
    const rec = await g6.discard(k[name], { force: true, reason: `operator ticket 42 (${name})` });
    assert.equal(await j6.get(k[name]), null, name); assert.deepEqual(st.get(id), v1, `${name}: private state unchanged`);
    assert.equal(rec?.action, 'force-discard'); assert.equal(rec?.entry?.id, id); assert.match(rec!.detail, /operator ticket 42/);
    const ev = evs.slice(n).find((e) => e.kind === 'resolved'); assert.deepEqual(ev, { kind: 'resolved', ...rec });
    assert.ok(Object.isFrozen(rec!.entry) && !('nextPrivateState' in rec!.entry!)); assert.ok(!JSON.stringify(ev).includes('CANDIDATE-SECRET'));
  }
  assert.equal(await g6.discard(k.noIds, { force: true, reason: 'again' }), null); // already gone: nothing to do, no event
  assert.deepEqual((await j6.list()).entries.map((e) => e.id).sort(), ['bad-ttl-offline', 'healthy', 'pre-live']);
  console.log(`ok I21 force discard removes all ${stuck.length} stuck shapes; 'resolved' event = returned record (sanitized entry + reason); private state unchanged`);
}

// I27 (Fable triage A11, Astra "account switch"): two accounts share one journal store (same dbName/password or folder).
// Account A's call lands but is cut before the save; the wallet switches to account B, whose private-state store is its
// own (midnight-js levelPrivateStateProvider({ accountId })). rc3 (no scope): with the same initial state B's reconcile
// SAVED A's candidate into B's store and deleted A's entry (A lost its state, B got a wrong one); with different initial
// states it was a 'conflict' that B could resolve('drop'), losing A's candidate. With scope: 'foreign', nothing written.
{
  const mkStore = (init: any) => { let v = init; return { get: async () => v, set: async (_k: string, x: any) => { v = x; } }; };
  const landedAt: Record<string, number> = {}; let down = false; let n = 0;
  const ch = { genesis: async () => 'g', observe: async (ids: string[]) => { if (down) throw new Error('indexer down'); const id = ids.find((x) => landedAt[x]);
    return { time: new Date(), network: 'g', found: id ? { txId: id, status: 'SucceedEntirely' as const, blockHeight: landedAt[id] } : null }; } };
  const mk = (journal: MemoryJournalStore, store: any, who: string, scope: string | undefined, evs: any[] = []) => {
    const prov: any = { privateStateProvider: store, midnightProvider: { submitTx: async (tx: any) => { landedAt[tx.id] = ++n; return tx.id; } } };
    const sdk: any = { createUnprovenCallTx: async (_p: any, o: any) => { const cur = await store.get(o.privateStateId); return { private: { nextPrivateState: { ...cur, owner: who, votes: (cur?.votes ?? 0) + 1 }, unprovenTx: { id: `${who === 'A' ? 'aa' : 'bb'}${String(++n).padStart(4, '0')}`, ttl: Date.now() + 600_000 } } }; },
      submitTxAsync: async (p: any, o: any) => p.midnightProvider.submitTx(o.unprovenTx), inspect: (tx: any) => ({ txIds: [tx.id], ttl: tx.ttl, zswap: [], dust: [] }) };
    return createCallGuard(prov, { journal, chain: ch as any, sdk, waitMs: 30, pollMs: 5, onEvent: (e) => evs.push(e), ...(scope !== undefined ? { scope } : {}) });
  };
  const call = { contractAddress: 'c-acct', privateStateId: 'ps1', circuitId: 'vote' };
  // A's call: lands on chain, but the indexer is down while callTx waits, so the save never happens (process "dies").
  const cutA = async (gA: any) => { down = true; await assert.rejects(gA.callTx(call), (e: any) => e.outcome === 'offline'); down = false; };
  for (const [name, a0, b0] of [['same initial state', { votes: 0 }, { votes: 0 }], ['different initial state', { votes: 0, sk: 'A' }, { votes: 0, sk: 'B' }]] as const) {
    // rc3 behaviour, kept as the reproduction: no scope.
    {
      const jr = new MemoryJournalStore(); const sA = mkStore({ ...a0 }), sB = mkStore({ ...b0 });
      await cutA(mk(jr, sA, 'A', undefined));
      const r = await mk(jr, sB, 'B', undefined).reconcile();
      if (name === 'same initial state') { assert.equal(r[0].outcome, 'stored'); assert.equal((await sB.get()).owner, 'A'); assert.equal((await jr.list()).entries.length, 0); }
      else assert.equal(r[0].outcome, 'conflict');
      console.log(`ok I27 repro without scope (${name}): B's reconcile -> ${r[0].outcome}${name === 'same initial state' ? ", A's candidate saved into B's store, A's entry deleted" : ''}`);
    }
    const jr = new MemoryJournalStore(); const sA = mkStore({ ...a0 }), sB = mkStore({ ...b0 }); const evB: any[] = [];
    const gA = mk(jr, sA, 'A', 'acct-A'); const gB = mk(jr, sB, 'B', 'acct-B', evB);
    await cutA(gA);
    const [eA] = (await jr.list()).entries;
    assert.equal(eA.scope, 'acct-A'); assert.equal(eA.key, keyOf('c-acct', 'ps1', 'acct-A')); assert.notEqual(eA.key, keyOf('c-acct', 'ps1'));
    const r = await gB.reconcile();
    assert.equal(r.length, 1); assert.equal(r[0].outcome, 'foreign'); assert.match(r[0].detail, /another account/); assert.equal(r[0].entry?.scope, 'acct-A');
    assert.deepEqual(await sB.get(), b0); assert.deepEqual(await sA.get(), a0); assert.ok(await jr.get(eA.key));
    // B can neither resolve nor (plainly or by force) discard it; nothing changes.
    await assert.rejects(gB.resolve(eA.key, 'drop'), /another account/); await assert.rejects(gB.resolve(eA.key, 'store'), /another account/);
    await assert.rejects(gB.discard(eA.key), /another account/);
    await assert.rejects(gB.discard(eA.key, { force: true, reason: 'x' }), /another account.*allowOtherScope/); // rc5: force alone is refused for another account
    await assert.rejects(gB.discard(eA.key, { force: true, reason: 'x', allowOtherScope: true }), /use reconcile/); // and then force keeps its rules: a settleable entry is refused
    assert.ok(await jr.get(eA.key)); assert.deepEqual(await sB.get(), b0); assert.equal(evB.filter((e) => e.kind === 'resolved').length, 0);
    assert.deepEqual((await gB.pending()).entries.map((e) => e.scope), ['acct-A']);
    // B's own call on the same contract and private-state id has its own slot (not blocked by A's entry) and stores in B.
    const rb = await gB.callTx(call); assert.equal(rb.status, 'SucceedEntirely'); assert.equal((await sB.get()).owner, 'B'); assert.equal((await sB.get()).votes, 1);
    // Back on account A: its entry is settled into A's store.
    const ra = await gA.reconcile();
    assert.equal(ra.length, 1); assert.equal(ra[0].outcome, 'stored'); assert.equal((await sA.get()).owner, 'A'); assert.equal((await sA.get()).votes, 1);
    assert.equal((await jr.list()).entries.length, 0);
    console.log(`ok I27 with scope (${name}): B's reconcile -> foreign, B's store untouched, A's entry kept; B's resolve/discard refused; B's own call stores in B; A's reconcile -> stored in A`);
  }
  // A guard without scope does not settle a scoped entry either (once scope is passed, keep passing it).
  {
    const jr = new MemoryJournalStore(); const sA = mkStore({ votes: 0 });
    await cutA(mk(jr, sA, 'A', 'acct-A'));
    assert.equal((await mk(jr, mkStore({ votes: 0 }), 'X', undefined).reconcile())[0].outcome, 'foreign');
    assert.equal((await mk(jr, sA, 'A', 'acct-A').reconcile())[0].outcome, 'stored');
    console.log('ok I27 a guard without scope sees a scoped entry as foreign');
  }
  // Backward compatibility: an unscoped (rc3) entry is settled by a scoped guard as before, and blocks a new scoped call on
  // the same pair until then (one open call per private state across the upgrade).
  {
    const jr = new MemoryJournalStore(); const sA = mkStore({ votes: 0 });
    await cutA(mk(jr, sA, 'A', undefined));
    const gS = mk(jr, sA, 'A', 'acct-A');
    await assert.rejects(gS.callTx(call), /without a scope/);
    const r = await gS.reconcile(); assert.equal(r[0].outcome, 'stored'); assert.equal((await sA.get()).votes, 1);
    assert.equal((await gS.callTx(call)).status, 'SucceedEntirely'); assert.equal((await sA.get()).votes, 2);
    console.log('ok I27 upgrade: an unscoped entry blocks a scoped call on the same pair, is settled by the scoped guard as before, then calls go on');
  }
  // Fable F4 must-fix 1: the legacy check fails closed. An unreadable unscoped entry (e.g. written with another password)
  // or a failing read of it (EIO) blocks the scoped call: nothing reserved, nothing sent. discard(legacy key) lets it go on.
  {
    const jr = new MemoryJournalStore(); const sA = mkStore({ votes: 0 });
    const lk = keyOf('c-acct', 'ps1'); jr.m.set(lk, 'not a journal entry');
    let sent = 0; const gS = mk(jr, sA, 'A', 'acct-A'); const nBefore = n;
    await assert.rejects(gS.callTx(call), (e: any) => e?.name === 'JournalUnreadableError' || /unreadable|cannot be read/i.test(e?.message));
    sent = n - nBefore; assert.equal(sent, 0); assert.equal(jr.m.size, 1); assert.deepEqual(await sA.get(), { votes: 0 });
    assert.equal((await gS.discard(lk))?.action, 'discard');
    assert.equal((await gS.callTx(call)).status, 'SucceedEntirely'); assert.equal((await sA.get()).votes, 1);
    console.log('ok I27 upgrade fail closed: an unreadable unscoped entry blocks a scoped call (0 sent, nothing reserved); discard(legacy key) then the call goes on');
  }
  {
    const jr = new MemoryJournalStore(); const sA = mkStore({ votes: 0 });
    await cutA(mk(jr, sA, 'A', undefined)); // a landed, unsaved unscoped entry
    const lk = keyOf('c-acct', 'ps1'); const og = jr.get.bind(jr); let fail = true;
    jr.get = async (k: string) => { if (fail && k === lk) throw new Error('EIO: i/o error'); return og(k); };
    const gS = mk(jr, sA, 'A', 'acct-A'); const landedBefore = Object.keys(landedAt).length;
    await assert.rejects(gS.callTx(call), /EIO/);
    assert.equal(Object.keys(landedAt).length, landedBefore, 'a scoped call was sent while the legacy read failed');
    assert.equal(jr.m.size, 1); assert.deepEqual(await sA.get(), { votes: 0 });
    fail = false;
    await assert.rejects(gS.callTx(call), /without a scope/);
    const r = await gS.reconcile(); assert.equal(r[0].outcome, 'stored'); assert.equal((await sA.get()).votes, 1);
    assert.equal((await gS.callTx(call)).status, 'SucceedEntirely'); assert.equal((await sA.get()).votes, 2);
    console.log('ok I27 upgrade fail closed: get() of the unscoped entry throws EIO -> scoped call refused (0 sent); once readable it is settled as before');
  }
  // Fable F4 recommendation 3: force alone does not remove another account's entry, even one from another network; it
  // takes allowOtherScope: true (with force and reason), then the usual force rules apply. This account's store is untouched.
  {
    const jr = new MemoryJournalStore(); const sA = mkStore({ votes: 0 }); const sB = mkStore({ votes: 0 });
    await cutA(mk(jr, sA, 'A', 'acct-A'));
    const [eA] = (await jr.list()).entries; await jr.put({ ...eA, network: 'g-other' }); // A's healthy entry, from another network
    const evs: any[] = []; const gB = mk(jr, sB, 'B', 'acct-B', evs);
    await assert.rejects(gB.discard(eA.key), /another account/);
    await assert.rejects(gB.discard(eA.key, { force: true, reason: 'cleanup' }), /another account.*allowOtherScope/);
    assert.equal((await jr.list()).entries.length, 1); assert.equal(evs.filter((e) => e.kind === 'resolved').length, 0);
    const rec = await gB.discard(eA.key, { force: true, reason: 'A was retired', allowOtherScope: true });
    assert.equal(rec?.action, 'discard'); assert.match(rec!.detail, /another network.*reason: A was retired/);
    assert.equal((await jr.list()).entries.length, 0); assert.deepEqual(await sB.get(), { votes: 0 }); assert.deepEqual(await sA.get(), { votes: 0 });
    console.log("ok I27 force discard of another account's entry: refused without allowOtherScope (even from another network), removed with it; no store touched");
  }
  assert.throws(() => createCallGuard({}, { journal: new MemoryJournalStore(), chain: ch as any, scope: '' }), /scope must be/);
  // Per-call detail from the indexer (fix 4) is shown in the detail text only.
  {
    const jr = new MemoryJournalStore(); const st = mkStore({ votes: 0 });
    const ch2 = { genesis: async () => 'g', observe: async (ids: string[]) => ({ time: new Date(), network: 'g', found: { txId: ids[0], status: 'FailFallible' as const, blockHeight: 3,
      segments: [{ id: 0, success: true }, { id: 1, success: false }], calls: [{ kind: 'ContractCall', address: '0200abcdef0123456789', entryPoint: 'vote' }] } }) };
    const prov: any = { privateStateProvider: st, midnightProvider: { submitTx: async (tx: any) => tx.id } };
    const sdk: any = { createUnprovenCallTx: async () => ({ private: { nextPrivateState: { votes: 1 }, unprovenTx: { id: 'cc01', ttl: Date.now() + 600_000 } } }), submitTxAsync: async (p: any, o: any) => p.midnightProvider.submitTx(o.unprovenTx), inspect: (tx: any) => ({ txIds: [tx.id], ttl: tx.ttl, zswap: [], dust: [] }) };
    const g7 = createCallGuard(prov, { journal: jr, chain: ch2 as any, sdk, waitMs: 20, pollMs: 5 });
    await assert.rejects(g7.callTx(call), (e: any) => e.outcome === 'undecidable' && /\[indexer: segments 0 ok, 1 failed; calls 0200abcdef01…:vote\]$/.test(e.detail));
    assert.deepEqual(await st.get(), { votes: 0 }); assert.equal((await jr.list()).entries.length, 1);
    console.log('ok per-call detail: segments and entry points shown in the detail, decision unchanged (undecidable, kept)');
  }
  // Fable F4 recommendation 2: a custom ChainReader that gives malformed segments / calls: the call is stored and reported
  // 'stored' (callInfo never throws; the malformed parts are left out). Before: stored, entry gone, but reported 'offline'.
  for (const [name, extra] of [['segments [null]', { segments: [null] }], ['calls [{ kind }]', { calls: [{ kind: 'ContractCall' }] }], ["segments 'zzz'", { segments: 'zzz' }],
    ['mixed', { segments: [null, { id: 1 }, { id: 2, success: true }], calls: [null, { address: 5 }, { address: '0300ff', entryPoint: 7 }] }]] as const) {
    const jr = new MemoryJournalStore(); const st = mkStore({ votes: 0 }); const evs: any[] = [];
    const ch3 = { genesis: async () => 'g', observe: async (ids: string[]) => ({ time: new Date(), network: 'g', found: { txId: ids[0], status: 'SucceedEntirely' as const, blockHeight: 3, ...extra } as any }) };
    const prov: any = { privateStateProvider: st, midnightProvider: { submitTx: async (tx: any) => tx.id } };
    const sdk: any = { createUnprovenCallTx: async () => ({ private: { nextPrivateState: { votes: 1 }, unprovenTx: { id: 'cd01', ttl: Date.now() + 600_000 } } }), submitTxAsync: async (p: any, o: any) => p.midnightProvider.submitTx(o.unprovenTx), inspect: (tx: any) => ({ txIds: [tx.id], ttl: tx.ttl, zswap: [], dust: [] }) };
    const g8 = createCallGuard(prov, { journal: jr, chain: ch3 as any, sdk, waitMs: 20, pollMs: 5, onEvent: (e) => evs.push(e) });
    const r = await g8.callTx(call); assert.equal(r.status, 'SucceedEntirely');
    assert.deepEqual(await st.get(), { votes: 1 }); assert.equal((await jr.list()).entries.length, 0);
    const ev = evs.find((e) => e.kind === 'settled'); assert.equal(ev.outcome, 'stored');
    if (name === 'mixed') assert.match(ev.detail, /\[indexer: segments 2 ok; calls 0300ff \(ContractAction\)\]$/);
    else assert.doesNotMatch(ev.detail, /\[indexer/);
  }
  console.log('ok per-call detail from a custom ChainReader with malformed segments / calls: stored and reported stored (malformed parts left out)');
}
