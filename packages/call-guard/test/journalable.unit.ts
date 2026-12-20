// I26: only values the journal codec carries exactly are journaled or compared by hash. node test/journalable.unit.ts
//  - assertJournalable accepts the allowed range and names the path of anything else
//  - stateHash ignores key order; decode(encode(x)) equals x over the allowed range
//  - callTx refuses a Map/Set/Date/class instance in the stored or the next private state BEFORE anything is journaled
//    or sent (node never called, journal empty, slot free for the next call)
//  - settle: a stored state outside the range is never decided by hash -> 'conflict', nothing written, entry kept
//  - resolve({ set }) refuses an out-of-range value before reading or writing anything
import assert from 'node:assert/strict';
import { createCallGuard, MemoryJournalStore, JournalValueError, assertJournalable, stateHash, type GuardEvent } from '../src/index.ts';
import { encode, decode } from '../src/core/codec.ts';
import { sha256hex } from '../src/core/hash.ts';

// ---- the range ----
class Point { x = 1; }
const ok: unknown[] = [undefined, null, true, false, 0, 1.5, -3, 'a', '', 'é\u{1F600}', 0n, -(2n ** 80n), new Uint8Array([1, 2]), new Uint8Array(0),
  [], [1, 'a', null, [2n]], {}, { a: 1, b: { c: [new Uint8Array([9])] } }, Object.assign(Object.create(null), { a: 1 }), { $b: 'x', other: 1 }, { $u: 1, $b: 2 }, { __proto__x: 1 }];
for (const v of ok) assert.doesNotThrow(() => assertJournalable(v), `should accept ${encode(v)}`);
const bad: [unknown, RegExp][] = [
  [new Map([[1, 2]]), /^state$/], [new Set([1]), /^state$/], [new Date(1), /^state$/], [new Point(), /^state$/],
  [{ votes: new Map() }, /^state\.votes$/], [{ a: [1, new Date(0)] }, /^state\.a\[1\]$/], [{ 'x y': new Set() }, /^state\["x y"\]$/],
  [NaN, /^state$/], [Infinity, /^state$/], [-0, /^state$/], [() => 1, /^state$/], [Symbol('s'), /^state$/],
  [new Uint16Array(1), /^state$/], [Buffer.from([1]), /^state$/], [new ArrayBuffer(1), /^state$/],
  [{ a: undefined }, /^state\.a$/], [[1, undefined], /^state\[1\]$/], [[1, , 3], /^state$|^state\[1\]$/],
  [{ $b: '5' }, /^state$/], [{ $u: 'ff' }, /^state$/], [{ n: { $u: 'ff' } }, /^state\.n$/],
  [Object.defineProperty({}, 'h', { value: 1, enumerable: false }), /^state\.h$/], [Object.defineProperty({}, 'g', { get: () => 1, enumerable: true }), /^state\.g$/],
  [{ [Symbol('k')]: 1 }, /^state$/], [Object.assign([1], { extra: 2 }), /^state$/],
];
for (const [v, path] of bad) assert.throws(() => assertJournalable(v), (e: any) => e instanceof JournalValueError && path.test(e.path) && /Nothing was sent/.test(e.message), `should refuse ${Object.prototype.toString.call(v)} at ${path}`);
const cyc: any = { a: {} }; cyc.a.b = cyc; assert.throws(() => assertJournalable(cyc), (e: any) => e instanceof JournalValueError && /cycle/.test(e.kind));
const shared = { s: 1 }; assert.doesNotThrow(() => assertJournalable({ a: shared, b: shared })); // a DAG is fine (copied on decode)
console.log(`ok I26 range: ${ok.length} allowed shapes accepted; Map/Set/Date/class/NaN/Infinity/-0/function/symbol/other typed arrays/Buffer/undefined/holes/tag-only objects/hidden or accessor/symbol keys/cycles refused with their path (${bad.length + 1} cases)`);

// ---- hash and round trip ----
assert.equal(stateHash({ a: 1, b: { x: 2n, y: [1] } }), stateHash({ b: { y: [1], x: 2n }, a: 1 }));
assert.equal(stateHash({ 2: 'a', 10: 'b', z: 1 }), stateHash(JSON.parse('{"z":1,"10":"b","2":"a"}')));
assert.notEqual(stateHash({ a: 1 }), stateHash({ a: 1n })); assert.notEqual(stateHash({ a: '1' }), stateHash({ a: 1 }));
assert.notEqual(stateHash(new Uint8Array([1])), stateHash([1])); assert.notEqual(stateHash({ a: [] }), stateHash({ a: {} }));
for (const v of ok) {
  if (v === undefined) continue;
  const plain = v && typeof v === 'object' && Object.getPrototypeOf(v) === null ? { ...(v as object) } : v; // decode gives Object.prototype
  assert.deepStrictEqual(decode(encode(v)), plain);
}
console.log('ok stateHash ignores key order (incl. integer-like keys), tells bigint/number/string and bytes/array apart; decode(encode(x)) deep-equals x');

// ---- guard ----
const store = new Map<string, any>();
const chain = new Map<string, any>();
let landOnSubmit = true; let sent = 0; let built = 0; let n = 0; let nextOf: (cur: any) => any = (cur) => ({ total: (cur?.total ?? 0n) + 1n });
const TTL = Date.parse('2026-12-19T13:00:00Z'); const now = new Date('2026-12-19T12:00:00Z');
const providers: any = {
  privateStateProvider: { forContract: () => ({ get: async (k: string) => store.get(k) ?? null, set: async (k: string, v: unknown) => { store.set(k, v); } }) },
  midnightProvider: { submitTx: async (f: any) => { sent++; if (landOnSubmit) chain.set(f.id, { status: 'SucceedEntirely', blockHeight: 7 }); return f.id; } },
};
const sdk = {
  createUnprovenCallTx: async () => { built++; return { private: { nextPrivateState: nextOf(store.get('ps')), unprovenTx: { id: `aa${++n}`, ttl: TTL } } }; },
  submitTxAsync: async (p: any, o: any) => p.midnightProvider.submitTx(o.unprovenTx),
  inspect: (f: any) => ({ txIds: [f.id], ttl: f.ttl, zswap: [], dust: [] }),
};
const fakeChain: any = { observe: async (ids: string[]) => { for (const id of ids) { const r = chain.get(id); if (r) return { time: now, found: { txId: id, ...r }, network: 'g1' }; } return { time: now, found: null, network: 'g1' }; }, genesis: async () => 'g1' };
const events: GuardEvent[] = [];
const j = new MemoryJournalStore();
const g = createCallGuard(providers, { journal: j, sdk, chain: fakeChain, waitMs: 5, pollMs: 1, onEvent: (e) => events.push(e) });
const call = () => g.callTx({ contractAddress: 'c1', privateStateId: 'ps', circuitId: 'vote', args: [] });
const open = async () => (await j.list()).entries.length;

// the reviewer's case 1: the call only changes a Map inside the state (prevHash would equal nextHash -> "already saved")
store.set('ps', { votes: {} });
for (const [what, mk, at] of [
  ['Map', (c: any) => ({ ...c, votes: new Map([['r1', true]]) }), 'nextPrivateState.votes'],
  ['Set', (c: any) => ({ ...c, seen: new Set([1]) }), 'nextPrivateState.seen'],
  ['Date', (c: any) => ({ ...c, at: new Date(5) }), 'nextPrivateState.at'],
  ['class instance', () => new Point(), 'nextPrivateState'],
  ['NaN', (c: any) => ({ ...c, score: NaN }), 'nextPrivateState.score'],
] as [string, (c: any) => any, string][]) {
  nextOf = mk; const s0 = sent, e0 = events.length;
  await assert.rejects(call(), (e: any) => e instanceof JournalValueError && e.path === at, what);
  assert.equal(sent, s0, `${what}: nothing sent`); assert.equal(await open(), 0, `${what}: journal empty`);
  assert.equal(events.length, e0, `${what}: no journal/submitted event`); assert.deepEqual(store.get('ps'), { votes: {} }, `${what}: store untouched`);
}
nextOf = (c) => ({ ...c, votes: { r1: true } });
const r = await call(); assert.equal(r.status, 'SucceedEntirely'); assert.deepEqual(store.get('ps'), { votes: { r1: true } }); assert.equal(await open(), 0);
console.log('ok I26 callTx: Map/Set/Date/class/NaN in nextPrivateState -> JournalValueError naming the path, node never called, journal empty, no event; the slot is free and a plain-object call then lands and is stored');

// out-of-range STORED state: refused before building
store.set('ps', { votes: new Map() }); const b0 = built, s1 = sent;
await assert.rejects(call(), (e: any) => e instanceof JournalValueError && e.path === 'stored private state.votes');
assert.equal(built, b0); assert.equal(sent, s1); assert.equal(await open(), 0);
console.log('ok I26 callTx: Map in the stored private state -> refused before building, nothing sent, journal empty');

// settle: the stored state became out of range while the call was pending -> conflict, nothing written, entry kept
store.set('ps', { votes: {} }); landOnSubmit = false; nextOf = (c) => ({ ...c, votes: { r2: false } });
await assert.rejects(call(), (e: any) => e.outcome === 'pending');
const pend = (await j.list()).entries[0]; chain.set(pend.txIds![0], { status: 'SucceedEntirely', blockHeight: 9 });
const appState = { votes: new Map([['r2', false]]) }; store.set('ps', appState); // the app wrote a Map meanwhile
const rec = await g.reconcile();
assert.equal(rec[0].outcome, 'conflict'); assert.match(rec[0].detail, /I26/); assert.match(rec[0].detail, /stored private state\.votes/);
assert.equal(store.get('ps'), appState); assert.equal(await open(), 1);
// resolve({ set }) with a Map: refused, nothing changed; resolve('store') saves the journaled (plain) candidate
await assert.rejects(g.resolve(pend.key, { set: { votes: new Map() } }), (e: any) => e instanceof JournalValueError && e.path === 'resolve({ set }).votes');
assert.equal(store.get('ps'), appState); assert.equal(await open(), 1);
await g.resolve(pend.key, 'store'); assert.deepEqual(store.get('ps'), { votes: { r2: false } }); assert.equal(await open(), 0);
console.log('ok I26 settle: stored state holding a Map is not decided by hash -> conflict (detail names the path), nothing written, entry kept; resolve({ set: Map }) refused, resolve("store") saves the plain candidate');

// key order: a store that hands keys back in another order still recognises "already saved" / prev
landOnSubmit = false; store.set('ps', { a: 1, b: 2 }); nextOf = (c) => ({ a: c.a + 1, b: c.b });
await assert.rejects(call(), (e: any) => e.outcome === 'pending');
const p2 = (await j.list()).entries[0]; chain.set(p2.txIds![0], { status: 'SucceedEntirely', blockHeight: 11 });
store.set('ps', { b: 2, a: 1 }); // same state, keys reordered by the store
assert.equal((await g.reconcile())[0].outcome, 'stored'); assert.deepEqual(store.get('ps'), { a: 2, b: 2 });
console.log('ok key order: stored state with reordered keys still matches prevHash -> stored (not conflict)');

// Fable F2 recommendation 1: an entry written by rc1 carries rc1-style hashes (SHA-256 of the journal text, key order
// as given). rc2 cannot match them -> conflict; resolve('store') must then save the candidate AND remove the entry
// (it used to save it and then throw a false "I5 violated", keeping the entry).
{
  const rc1Hash = (v: unknown) => sha256hex(encode(v)); // key order kept, as rc1 hashed
  const base = { secretKey: new Uint8Array([7]), voterState: 0n, vote: null }; // not in sorted key order
  landOnSubmit = false; store.set('ps', base); nextOf = (c) => ({ ...c, voterState: 1n, vote: true });
  await assert.rejects(call(), (e: any) => e.outcome === 'pending');
  const e = (await j.list()).entries[0];
  assert.notEqual(rc1Hash(e.nextPrivateState), stateHash(e.nextPrivateState), 'the test needs an rc1 hash that differs');
  await j.put({ ...e, prevHash: rc1Hash(base), nextHash: rc1Hash(e.nextPrivateState) }); // as rc1 would have journaled it
  chain.set(e.txIds![0], { status: 'SucceedEntirely', blockHeight: 13 });
  assert.equal((await g.reconcile())[0].outcome, 'conflict'); assert.deepEqual(store.get('ps'), base); assert.equal(await open(), 1);
  await g.resolve(e.key, 'store'); // no InvariantError
  assert.deepEqual(store.get('ps'), { secretKey: new Uint8Array([7]), voterState: 1n, vote: true }); assert.equal(await open(), 0);
  console.log('ok rc1 entry: rc1-style hashes -> conflict, nothing written; resolve("store") saves the candidate and removes the entry (no false I5)');
}
