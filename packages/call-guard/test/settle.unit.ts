// Unit test of reconcile() decisions with fake providers (no chain). node test/settle.unit.ts
import assert from 'node:assert/strict';
import { createCallGuard, MemoryJournalStore } from '../src/index.ts';
import { stateHash } from '../src/journal.ts';

const store = new Map<string, unknown>();
const chain = new Map<string, { status: string; blockHeight: number }>();
const providers = {
  privateStateProvider: { forContract: () => ({ get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: unknown) => { store.set(k, v); } }) },
  publicDataProvider: { watchForTxData: async (id: string) => { const r = chain.get(id); if (!r) throw new Error('WatchTimeoutError'); return r; } },
};
const base = { contractAddress: 'c1', circuitId: 'voteCommit', createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T00:00:00Z' };
const now = new Date('2026-12-19T12:00:00Z');
const cases: [string, any, string, string?][] = [];
const j = new MemoryJournalStore();
store.set('a', { v: 1 }); store.set('b', { v: 1 }); store.set('c', { v: 1 }); store.set('d', { v: 1 }); store.set('e', { v: 1 }); store.set('f', { v: 9 });
const prev = stateHash({ v: 1 });
await j.put({ ...base, id: '1', privateStateId: 'a', phase: 'built', prevHash: prev, nextPrivateState: { v: 2 } });
await j.put({ ...base, id: '2', privateStateId: 'b', phase: 'submitted', prevHash: prev, nextPrivateState: { v: 2 }, txIds: ['tx-landed'], ttl: '2026-12-19T13:00:00Z' });
await j.put({ ...base, id: '3', privateStateId: 'c', phase: 'submitted', prevHash: prev, nextPrivateState: { v: 2 }, txIds: ['tx-failed'], ttl: '2026-12-19T13:00:00Z' });
await j.put({ ...base, id: '4', privateStateId: 'd', phase: 'submitted', prevHash: prev, nextPrivateState: { v: 2 }, txIds: ['tx-missing'], ttl: '2026-12-19T11:00:00Z' });
await j.put({ ...base, id: '5', privateStateId: 'e', phase: 'submitting', prevHash: prev, nextPrivateState: { v: 2 }, txIds: ['tx-missing2'], ttl: '2026-12-19T13:00:00Z' });
await j.put({ ...base, id: '6', privateStateId: 'f', phase: 'submitted', prevHash: prev, nextPrivateState: { v: 2 }, txIds: ['tx-landed2'], ttl: '2026-12-19T13:00:00Z' });
chain.set('tx-landed', { status: 'SucceedEntirely', blockHeight: 10 });
chain.set('tx-landed2', { status: 'SucceedEntirely', blockHeight: 11 });
chain.set('tx-failed', { status: 'FailEntirely', blockHeight: 12 });
const g = createCallGuard(providers, { journal: j, coinCheck: false, now: () => now });
const r = Object.fromEntries((await g.reconcile()).map((x) => [x.entry.id, x.outcome]));
const expect = { 1: 'dropped', 2: 'stored', 3: 'dropped', 4: 'dropped', 5: 'pending', 6: 'conflict' };
for (const [id, want] of Object.entries(expect)) { assert.equal(r[id], want, `entry ${id}`); console.log(`ok entry ${id}: ${want}`); }
assert.deepEqual(store.get('b'), { v: 2 }); assert.deepEqual(store.get('c'), { v: 1 }); assert.deepEqual(store.get('f'), { v: 9 });
assert.deepEqual((await j.list()).map((e) => e.id).sort(), ['5', '6']);
console.log('ok store and journal after reconcile');
