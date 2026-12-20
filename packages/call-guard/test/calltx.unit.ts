// callTx() flow with a fake SDK and fake chain: every exception path. node test/calltx.unit.ts
import assert from 'node:assert/strict';
import { hostname } from 'node:os';
import { createCallGuard, MemoryJournalStore, PendingCallError, CallNotStoredError, keyOf, type GuardEvent } from '../src/index.ts';

const TTL = Date.parse('2026-12-19T13:00:00Z');
let chainNow = new Date('2026-12-19T12:00:00Z');
const store = new Map<string, any>();
const chain = new Map<string, any>();
let nodeBehaviour: 'accept' | 'reject' | 'transport' | 'retry1010' | 'failEntirely' = 'accept';
let landOnSubmit = true; let n = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const providers: any = {
  privateStateProvider: { forContract: () => ({ get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: unknown) => { store.set(k, v); } }) },
  midnightProvider: { submitTx: async (f: any) => {
    if (nodeBehaviour === 'reject') throw new Error('1010: Invalid Transaction: Custom error: 239');
    if (nodeBehaviour === 'retry1010') { chain.set(f.id, { status: 'SucceedEntirely', blockHeight: 98 }); throw new Error('1010: Invalid Transaction: Custom error: 170'); } // a wallet that retried: the first send landed
    if (nodeBehaviour === 'failEntirely') { chain.set(f.id, { status: 'FailEntirely', blockHeight: 8 }); return f.id; }
    if (nodeBehaviour === 'transport') { if (landOnSubmit) chain.set(f.id, { status: 'SucceedEntirely', blockHeight: 99 }); throw new Error('socket hang up ECONNRESET'); }
    if (landOnSubmit) chain.set(f.id, { status: 'SucceedEntirely', blockHeight: 7 });
    return f.id;
  } },
};
const sdk = {
  createUnprovenCallTx: async (_p: any, o: any) => { await sleep(20); if (o.args?.[0] === 'boom') throw new Error('witness threw'); const cur = store.get('ps') ?? { total: 0n };
    // the candidate state carries marker bytes: I25 checks they never leave the guard through an event or an error
    return { private: { nextPrivateState: { total: cur.total + BigInt(o.args?.[0] ?? 1), secret: 'CANDIDATE-SECRET', sk: new Uint8Array([0xde, 0xad, 0xbe, 0xef]) },
      unprovenTx: { id: o.args?.[1] === 'idOverride' ? o.args[2] : `ee${++n}`, ttl: o.args?.[1] === 'nottl' ? undefined : TTL } } }; }, // hex ids, as real ones
  submitTxAsync: async (p: any, o: any) => p.midnightProvider.submitTx(o.unprovenTx),
  inspect: (f: any) => ({ txIds: [f.id], ttl: f.ttl, zswap: [], dust: [] }),
};
const events: GuardEvent[] = [];
const errors: unknown[] = []; // every error callTx threw, for the I25 check at the end
const caught = <T>(p: Promise<T>) => p.catch((e) => { errors.push(e); throw e; });
const j = new MemoryJournalStore();
const fakeChain: any = { observe: async (ids: string[]) => { for (const id of ids) { const r = chain.get(id) ?? chain.get(`0x${id}`); if (r) return { time: chainNow, found: { txId: id, ...r }, network: 'g1' }; } return { time: chainNow, found: null, network: 'g1' }; }, genesis: async () => 'g1' };
const g = createCallGuard(providers, { journal: j, sdk, chain: fakeChain, waitMs: 5, pollMs: 1, onEvent: (e) => events.push(e) });
const call = (...args: unknown[]) => caught(g.callTx({ contractAddress: 'c1', privateStateId: 'ps', circuitId: 'deposit', args }));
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
const ct = g; const gOff = createCallGuard(providers, { journal: j, sdk, chain: { observe: async () => { throw new Error('ECONNREFUSED'); }, genesis: async () => 'g1' } as any, waitMs: 5, pollMs: 1 });
await assert.rejects(caught(gOff.callTx({ contractAddress: 'c1', privateStateId: 'ps', circuitId: 'deposit', args: [1] })), (e: any) => e.outcome === 'offline');
assert.equal(await open(), 1); chainNow = new Date(TTL + 180_000); await ct.reconcile(); chainNow = new Date('2026-12-19T12:00:00Z'); console.log('ok indexer unreachable: offline, kept');

// 6. node refuses the tx as invalid. Default: kept and settled from the chain (pending until TTL + margin, then dropped).
landOnSubmit = true; nodeBehaviour = 'reject';
await assert.rejects(call(1), (e: any) => e instanceof CallNotStoredError && e.outcome === 'pending' && /node refused it: 1010/.test(e.detail) && e.retryAfterMs > 0);
assert.equal(await open(), 1); console.log('ok node rejection (default): pending, entry kept, slot blocked');
chainNow = new Date(TTL + 60_000); assert.equal((await g.reconcile())[0].outcome, 'pending');
chainNow = new Date(TTL + 180_000); assert.equal((await g.reconcile())[0].outcome, 'dropped'); assert.equal(await open(), 0);
chainNow = new Date('2026-12-19T12:00:00Z'); console.log('ok node rejection (default): dropped only after chain time passes TTL + margin');
// 6b. fastDrop: the old behaviour, dropped at once
const gFast = createCallGuard(providers, { journal: j, sdk, chain: fakeChain, waitMs: 5, pollMs: 1, fastDrop: true, onEvent: (e) => events.push(e) });
const callFast = (...args: unknown[]) => caught(gFast.callTx({ contractAddress: 'c1', privateStateId: 'ps', circuitId: 'deposit', args }));
await assert.rejects(callFast(1), /Invalid Transaction/); assert.equal(await open(), 0); console.log('ok node rejection (fastDrop): dropped at once, slot free');
// 6c. a wallet that retries internally: the first send landed, the retry got 1010. Default: the chain shows it, stored.
nodeBehaviour = 'retry1010'; const t6 = store.get('ps').total;
rec = await call(3); assert.equal(rec.status, 'SucceedEntirely'); assert.equal(store.get('ps').total, t6 + 3n); assert.equal(await open(), 0);
console.log('ok 1010 from a retrying wallet after the tx landed (default): stored, nothing lost');
// ... with fastDrop the landed state is lost: that is the premise fastDrop asks you to accept.
await assert.rejects(callFast(4), /Invalid Transaction/); assert.equal(store.get('ps').total, t6 + 3n); assert.equal(await open(), 0);
console.log('ok same with fastDrop: entry deleted although the tx landed (documented premise)');
nodeBehaviour = 'accept';
// 6d. the chain records FailEntirely. Default: pending until TTL + margin (the same bytes could land again), then dropped.
nodeBehaviour = 'failEntirely'; const t6d = store.get('ps').total;
await assert.rejects(call(1), (e: any) => e instanceof CallNotStoredError && e.outcome === 'pending' && /FailEntirely/.test(e.detail) && e.retryAfterMs > 0);
assert.equal(await open(), 1); assert.equal(store.get('ps').total, t6d);
// the same bytes land again before TTL: the SUCCESS record wins, stored
const feTx = (await j.list()).entries[0].txIds![0]; chain.set(feTx, { status: 'SucceedEntirely', blockHeight: 9 });
assert.equal((await g.reconcile())[0].outcome, 'stored'); assert.equal(store.get('ps').total, t6d + 1n);
console.log('ok FailEntirely (default): pending, kept; the same bytes landing later are stored');
await assert.rejects(call(1), (e: any) => e.outcome === 'pending');
chainNow = new Date(TTL + 60_000); assert.equal((await g.reconcile())[0].outcome, 'pending');
chainNow = new Date(TTL + 180_000); const rFE = (await g.reconcile())[0]; assert.equal(rFE.outcome, 'dropped'); assert.match(rFE.detail, /block 8 as FailEntirely/);
chainNow = new Date('2026-12-19T12:00:00Z'); assert.equal(store.get('ps').total, t6d + 1n);
console.log('ok FailEntirely (default): dropped after TTL + margin, found record in detail');
const eFast = await callFast(1).then(() => null, (e) => e);
assert.ok(eFast instanceof CallNotStoredError && eFast.outcome === 'dropped'); assert.equal(await open(), 0);
console.log('ok FailEntirely (fastDrop): dropped at once');
nodeBehaviour = 'accept';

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

// 12. I21: a non-hex tx id is never journaled. 0x-prefixed hex is normalized; anything else is refused before sending.
{
  let sent = 0; const realSubmit = providers.midnightProvider.submitTx;
  providers.midnightProvider.submitTx = async (f: any) => { sent++; return realSubmit(f); };
  await assert.rejects(call(1, 'idOverride', 'not-hex!'), /not hex.*not submitted/); assert.equal(sent, 0); assert.equal(await open(), 0);
  await assert.rejects(call(1, 'idOverride', '0xzz'), /not hex/); assert.equal(sent, 0); assert.equal(await open(), 0);
  await assert.rejects(call(1, 'idOverride', ''), /not hex/); assert.equal(sent, 0);
  console.log('ok I21 non-hex tx id: refused before sending, nothing sent, slot free');
  const t12 = store.get('ps').total;
  const seen: string[][] = []; const put0 = j.put.bind(j); j.put = async (e: any) => { if (e.txIds) seen.push([...e.txIds]); return put0(e); };
  rec = await call(1, 'idOverride', '0xABCD12'); assert.equal(rec.txId, 'ABCD12'); assert.equal(store.get('ps').total, t12 + 1n);
  assert.ok(seen.length && seen.every((ids) => ids.every((i) => /^[0-9a-fA-F]+$/.test(i))), `journaled ids ${JSON.stringify(seen)}`);
  console.log('ok I21 0x-prefixed id: journaled without 0x, looked up, stored');
  // the node answers with a non-hex id after accepting: the inspected (hex) ids stay, the node's id is not journaled
  seen.length = 0; providers.midnightProvider.submitTx = async (f: any) => { sent++; await realSubmit(f); return 'node-said-this'; };
  rec = await call(1); assert.equal(rec.status, 'SucceedEntirely');
  assert.ok(seen.every((ids) => !ids.includes('node-said-this'))); console.log('ok I21 non-hex id from the node: not journaled, settled by the inspected ids');
  j.put = put0; providers.midnightProvider.submitTx = realSubmit;
}

// 13. ps.set throws while callTx settles: CallNotStoredError('offline'), entry kept, 'settled' event; reconcile stores it later.
{
  const t13 = store.get('ps').total; const ev0 = events.length;
  const realFor = providers.privateStateProvider.forContract; let failSet = true;
  providers.privateStateProvider.forContract = () => { const p = realFor(); return { ...p, set: async (k: string, v: unknown) => { if (failSet) throw new Error('store locked'); return p.set(k, v); } }; };
  await assert.rejects(call(1), (e: any) => e instanceof CallNotStoredError && e.outcome === 'offline' && /store locked/.test(e.detail) && e.retryAfterMs === undefined);
  assert.equal(await open(), 1); assert.equal(store.get('ps').total, t13);
  assert.ok(events.slice(ev0).some((e) => e.kind === 'settled' && e.outcome === 'offline'), 'no settled event');
  failSet = false; assert.equal((await g.reconcile())[0].outcome, 'stored'); assert.equal(store.get('ps').total, t13 + 1n);
  providers.privateStateProvider.forContract = realFor;
  console.log('ok ps.set fails during settle: CallNotStoredError offline, entry kept, settled event; reconcile stores it');
}

// 14. I25: no plaintext candidate state leaves the guard (events, errors, reconcile results, pending()); handed-out entries
//     are frozen copies, so a caller mutating them cannot change what the guard writes next.
{
  // a handler that tries to rewrite the entry of the 'journal' event must not change the next journal write
  const writes: any[] = []; const put0 = j.put.bind(j); j.put = async (e: any) => { writes.push(structuredClone(e)); return put0(e); };
  const gMut = createCallGuard(providers, { journal: j, sdk, chain: fakeChain, waitMs: 5, pollMs: 1, onEvent: (e) => {
    events.push(e);
    if (e.kind === 'journal') {
      const x: any = e.entry;
      assert.equal(Reflect.set(x, 'phase', 'submitted'), false); assert.equal(Reflect.set(x, 'nextHash', 'evil'), false); assert.equal(Reflect.set(x, 'circuitId', 'evil'), false);
      assert.throws(() => { x.txIds?.push('ff'); x.owner.run = 'evil'; });
    }
  } });
  const t14 = store.get('ps').total;
  rec = await caught(gMut.callTx({ contractAddress: 'c1', privateStateId: 'ps', circuitId: 'deposit', args: [1] })); assert.equal(store.get('ps').total, t14 + 1n);
  assert.ok(writes.length >= 2 && writes.every((w) => w.circuitId === 'deposit' && w.nextHash !== 'evil' && w.owner.run !== 'evil'));
  assert.deepEqual(writes.map((w) => w.phase), ['built', 'submitting', 'submitted']);
  j.put = put0;
  // an error's entry: frozen, and mutating it leaves the journal entry as it was
  landOnSubmit = false;
  const err: any = await call(1).then(() => null, (e) => e); assert.ok(err instanceof CallNotStoredError && err.outcome === 'pending');
  const before = await j.get(err.entry.key);
  assert.ok(Object.isFrozen(err.entry) && Object.isFrozen(err.entry.txIds)); assert.equal(Reflect.set(err.entry, 'ttl', 'x'), false);
  assert.throws(() => err.entry.txIds.push('ff'));
  const pend = await g.pending(); assert.ok(pend.entries.every((e: any) => !('nextPrivateState' in e) && Object.isFrozen(e)));
  const rr = await g.reconcile(); assert.equal(rr[0].outcome, 'pending'); assert.ok(Object.isFrozen(rr[0].entry) && !('nextPrivateState' in rr[0].entry!));
  const after = await j.get(err.entry.key); assert.deepEqual(after, before);
  chain.set(after!.txIds![0], { status: 'SucceedEntirely', blockHeight: 30 }); assert.equal((await g.reconcile())[0].outcome, 'stored'); landOnSubmit = true;
  // PendingCallError: sanitized too
  await j.put({ ...before!, id: 'blocker', updatedAt: new Date().toISOString() });
  const pe: any = await call(1).then(() => null, (e) => e); assert.ok(pe instanceof PendingCallError && Object.isFrozen(pe.entry) && !('nextPrivateState' in pe.entry));
  await j.remove(before!.key, 'blocker');
  // every event and every error of this whole file: no candidate bytes, no nextPrivateState key
  const dump = (x: unknown) => JSON.stringify(x, (_k, v) => typeof v === 'bigint' ? `${v}n` : v instanceof Uint8Array ? Buffer.from(v).toString('hex') : v);
  const out = [...events, ...errors.map((e: any) => ({ message: e?.message, ...e })), ...rr, pend];
  assert.ok(events.length > 20 && errors.length > 10, `scenarios too thin: ${events.length} events, ${errors.length} errors`);
  for (const x of out) {
    const s = dump(x);
    for (const needle of ['CANDIDATE-SECRET', 'deadbeef', 'nextPrivateState']) assert.ok(!s.includes(needle), `I25 leak of ${needle} in ${s.slice(0, 200)}`);
    const ent = (x as any).entry; if (ent && 'id' in ent) assert.ok(Object.isFrozen(ent), 'I25 handed-out entry is not frozen');
  }
  console.log(`ok I25 ${events.length} events + ${errors.length} errors + reconcile/pending: no candidate-state bytes, entries frozen copies; mutating them changes no journal write`);
}
