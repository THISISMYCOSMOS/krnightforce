// callTx() flow with a fake SDK and fake chain: every exception path. node test/calltx.unit.ts
import assert from 'node:assert/strict';
import { hostname } from 'node:os';
import { createCallGuard, MemoryJournalStore, PendingCallError, CallNotStoredError, keyOf, type GuardEvent } from '../src/index.ts';

const TTL = Date.parse('2026-12-19T13:00:00Z');
let chainNow = new Date('2026-12-19T12:00:00Z');
const store = new Map<string, any>();
const chain = new Map<string, any>();
let nodeBehaviour: 'accept' | 'reject' | 'transport' = 'accept';
let landOnSubmit = true; let n = 0;
const timeout = () => Object.assign(new Error('no data'), { name: 'WatchTimeoutError' });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const providers: any = {
  privateStateProvider: { forContract: () => ({ get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: unknown) => { store.set(k, v); } }) },
  publicDataProvider: { watchForTxData: async (id: string, o: { timeout: number }) => { const r = chain.get(id); if (r) return r; await sleep(Math.min(o.timeout, 5)); throw timeout(); } },
  midnightProvider: { submitTx: async (f: any) => {
    if (nodeBehaviour === 'reject') throw new Error('1010: Invalid Transaction: Custom error: 239');
    if (nodeBehaviour === 'transport') { if (landOnSubmit) chain.set(f.id, { status: 'SucceedEntirely', blockHeight: 99 }); throw new Error('socket hang up ECONNRESET'); }
    if (landOnSubmit) chain.set(f.id, { status: 'SucceedEntirely', blockHeight: 7 });
    return f.id;
  } },
};
const sdk = {
  createUnprovenCallTx: async (_p: any, o: any) => { await sleep(20); if (o.args?.[0] === 'boom') throw new Error('witness threw'); const cur = store.get('ps') ?? { total: 0n };
    return { private: { nextPrivateState: { total: cur.total + BigInt(o.args?.[0] ?? 1) }, unprovenTx: { id: `tx-${++n}`, ttl: o.args?.[1] === 'nottl' ? undefined : TTL } } }; },
  submitTxAsync: async (p: any, o: any) => p.midnightProvider.submitTx(o.unprovenTx),
  inspect: (f: any) => ({ txIds: [f.id], ttl: f.ttl, zswap: [], dust: [] }),
};
const events: GuardEvent[] = [];
const j = new MemoryJournalStore();
const g = createCallGuard(providers, { journal: j, sdk, chainTime: async () => chainNow, waitMs: 5, lookupMs: 5, onEvent: (e) => events.push(e) });
const call = (...args: unknown[]) => g.callTx({ contractAddress: 'c1', privateStateId: 'ps', circuitId: 'deposit', args });
const open = async () => (await j.list()).entries.length;

store.set('ps', { total: 0n });
// 1. happy path
let rec = await call(5); assert.equal(rec.status, 'SucceedEntirely'); assert.equal(store.get('ps').total, 5n); assert.equal(await open(), 0);
assert.ok(events.some((e) => e.kind === 'settled' && e.outcome === 'stored' && typeof e.windowMs === 'number')); console.log('ok landed: stored, journal empty, submit->store window reported');

// 2. two concurrent calls on the same private state: one refused, no overwrite
const [a, b] = await Promise.allSettled([call(10), call(100)]);
assert.equal([a, b].filter((x) => x.status === 'fulfilled').length, 1);
assert.ok([a, b].some((x) => x.status === 'rejected' && x.reason instanceof PendingCallError));
assert.ok([15n, 105n].includes(store.get('ps').total)); console.log(`ok concurrent call refused (busy); total ${store.get('ps').total}, nothing overwritten`);

// 3. not seen within waitMs, chain time before TTL: pending, kept, next call blocked; later the chain shows it -> stored
landOnSubmit = false; const before = store.get('ps').total;
await assert.rejects(call(1), (e: any) => e instanceof CallNotStoredError && e.outcome === 'pending' && e.retryAfterMs > 0);
assert.equal(await open(), 1); assert.equal(store.get('ps').total, before);
await assert.rejects(call(1), (e: any) => e instanceof PendingCallError && /not settled/.test(e.message)); console.log('ok unseen tx: pending (not failed), next call blocked');
const pendingTx = (await j.list()).entries[0].txIds![0];
chain.set(pendingTx, { status: 'SucceedEntirely', blockHeight: 20 });
assert.equal((await g.reconcile())[0].outcome, 'stored'); assert.equal(store.get('ps').total, before + 1n); console.log('ok it lands later: reconcile stores it');

// 4. same, but it never lands: dropped only when chain time passes TTL + margin
await assert.rejects(call(1), (e: any) => e.outcome === 'pending');
chainNow = new Date(TTL + 60_000); assert.equal((await g.reconcile())[0].outcome, 'pending');
chainNow = new Date(TTL + 180_000); assert.equal((await g.reconcile())[0].outcome, 'dropped'); assert.equal(store.get('ps').total, before + 1n);
chainNow = new Date('2026-12-19T12:00:00Z'); console.log('ok never lands: dropped only after chain time passes TTL + margin');

// 5. indexer unreachable after submit: offline, kept
const ct = g; const gOff = createCallGuard(providers, { journal: j, sdk, chainTime: async () => { throw new Error('ECONNREFUSED'); }, waitMs: 5, lookupMs: 5 });
await assert.rejects(gOff.callTx({ contractAddress: 'c1', privateStateId: 'ps', circuitId: 'deposit', args: [1] }), (e: any) => e.outcome === 'offline');
assert.equal(await open(), 1); chainNow = new Date(TTL + 180_000); await ct.reconcile(); chainNow = new Date('2026-12-19T12:00:00Z'); console.log('ok indexer unreachable: offline, kept');

// 6. node refuses the tx as invalid: dropped at once
landOnSubmit = true; nodeBehaviour = 'reject';
await assert.rejects(call(1), /Invalid Transaction/); assert.equal(await open(), 0); console.log('ok node rejection: dropped, slot free');

// 7. transport error after handing it over, but it did land: ask the chain, store
nodeBehaviour = 'transport'; const t7 = store.get('ps').total;
rec = await call(2); assert.equal(store.get('ps').total, t7 + 2n); assert.equal(await open(), 0); console.log('ok submit reported a socket error but tx landed: stored');
nodeBehaviour = 'accept';

// 8. failure while building (before anything is sent): nothing kept
await assert.rejects(call('boom'), /witness threw/); assert.equal(await open(), 0); console.log('ok failure before submit: dropped');

// 9. tx without TTL is never sent
await assert.rejects(call(1, 'nottl'), /no TTL/); assert.equal(await open(), 0); console.log('ok no TTL: refused before submit');

// 10. a crashed process left a reservation: the next call takes over
await j.put({ key: keyOf('c1', 'ps'), id: 'old', contractAddress: 'c1', privateStateId: 'ps', circuitId: 'deposit', phase: 'built', owner: { pid: 2 ** 22 + 9, host: hostname(), run: 'gone' }, createdAt: 'x', updatedAt: new Date().toISOString() });
await call(1); assert.equal(await open(), 0); console.log('ok dead owner reservation taken over');
// 11. same pid but an earlier run (container restart, pid 1): also dead
await j.put({ key: keyOf('c1', 'ps'), id: 'old2', contractAddress: 'c1', privateStateId: 'ps', circuitId: 'deposit', phase: 'reserved', owner: { pid: process.pid, host: hostname(), run: 'previous-run' }, createdAt: 'x', updatedAt: new Date().toISOString() });
await call(1); assert.equal(await open(), 0); console.log('ok same pid, earlier run: taken over');
