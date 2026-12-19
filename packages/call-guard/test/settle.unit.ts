// reconcile()/resolve() decisions with fake providers (no chain). node test/settle.unit.ts
import assert from 'node:assert/strict';
import { createCallGuard, MemoryJournalStore, keyOf, stateHash } from '../src/index.ts';
import { hostname } from 'node:os';

const store = new Map<string, unknown>();
const chain = new Map<string, { status: string; blockHeight: number }>();
const broken = new Set<string>();
const timeout = () => Object.assign(new Error('WatchTimeoutError: no data within timeout'), { name: 'WatchTimeoutError' });
const providers = {
  privateStateProvider: { forContract: () => ({ get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: unknown) => { store.set(k, v); } }) },
  publicDataProvider: { watchForTxData: async (id: string) => { if (broken.has(id)) throw new Error('ProviderEraUnsupportedError'); const r = chain.get(id); if (!r) throw timeout(); return r; } },
};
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
    createdAt: t('11:59'), updatedAt: extra.updatedAt ?? new Date().toISOString() });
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
j.m.set('bad-key', 'not json at all');
chain.set('tx-ok', { status: 'SucceedEntirely', blockHeight: 10 });
chain.set('tx-ok2', { status: 'SucceedEntirely', blockHeight: 11 });
chain.set('tx-ok3', { status: 'SucceedEntirely', blockHeight: 12 });
chain.set('tx-fail', { status: 'FailEntirely', blockHeight: 13 });
chain.set('tx-partial', { status: 'FailFallible', blockHeight: 14 });
broken.add('tx-broken');

const g = createCallGuard(providers, { journal: j, chainTime: async () => chainNow, lookupMs: 5, sdk: {} as any });
const r = Object.fromEntries((await g.reconcile()).map((x) => [x.entry?.id ?? x.key, x]));
const expect: Record<string, string> = {
  'built-dead': 'dropped', 'built-live': 'busy', 'built-stale': 'dropped',
  landed: 'stored', 'landed-saved': 'stored', 'landed-changed': 'conflict', failed: 'dropped', partial: 'undecidable',
  'missing-ttl-passed': 'dropped', 'missing-before-ttl': 'pending', 'submitting-missing': 'pending', 'indexer-error': 'offline', 'bad-key': 'unreadable',
};
for (const [id, want] of Object.entries(expect)) { assert.equal(r[id]?.outcome, want, `${id}: ${r[id]?.detail}`); console.log(`ok ${id}: ${want} — ${r[id].detail}`); }
assert.deepEqual(store.get('landed'), v2); assert.deepEqual(store.get('landed-changed'), { v: 9n }); assert.deepEqual(store.get('failed'), v1); assert.deepEqual(store.get('partial'), v1);
assert.ok(r['missing-before-ttl'].retryAfterMs! > 0);
const left = (await j.list()).entries.map((e) => e.id).sort();
assert.deepEqual(left, ['built-live', 'indexer-error', 'landed-changed', 'missing-before-ttl', 'partial', 'submitting-missing']);
console.log('ok store and journal after reconcile');

// The old prototype dropped a tx after 15 s unseen. The local clock is now far past the TTL (12/19 13:00 vs real time),
// but chain time is not: still pending. Only chain time past TTL + margin drops it.
chainNow = new Date(t('13:01'));
assert.equal((await g.reconcile()).find((x) => x.entry?.id === 'missing-before-ttl')?.outcome, 'pending'); console.log('ok within margin after TTL: still pending');
chainNow = new Date(t('13:03'));
assert.equal((await g.reconcile()).find((x) => x.entry?.id === 'missing-before-ttl')?.outcome, 'dropped'); console.log('ok chain time past TTL + margin: dropped');
// Chain can't be asked: never decided.
const g2 = createCallGuard(providers, { journal: j, chainTime: async () => { throw new Error('ECONNREFUSED'); }, lookupMs: 5, sdk: {} as any });
assert.equal((await g2.reconcile()).find((x) => x.entry?.id === 'landed-changed')?.outcome, 'offline'); console.log('ok indexer unreachable: offline, kept');

// The developer decides undecidable/conflict entries.
await g.resolve(keyOf('c1', 'partial'), 'drop'); assert.deepEqual(store.get('partial'), v1);
await g.resolve(keyOf('c1', 'landed-changed'), { set: { v: 11n } }); assert.deepEqual(store.get('landed-changed'), { v: 11n });
await g.discard('bad-key');
assert.deepEqual((await j.list()).unreadable, []); console.log('ok resolve drop / set, discard unreadable');
assert.throws(() => createCallGuard(providers, { journal: j }), /indexerUri/); console.log('ok no chain time source: refused');
