// IndexedDB journal with fake-indexeddb: same rules as the file journal. node test/idb.unit.ts
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { IndexedDbJournalStore } from '../src/journal/indexeddb.ts';
import { JournalUnreadableError, JournalOwnershipError } from '../src/core/types.ts';
import { keyOf } from '../src/core/hash.ts';
const key = keyOf('c', 'ps');
const e = { key, id: 'a', contractAddress: 'c', privateStateId: 'ps', circuitId: 'vote', phase: 'built' as const, owner: { pid: 0, host: 'browser-tab', run: 'r' },
  nextPrivateState: { sk: new Uint8Array([9, 9]), n: 5n }, createdAt: '1', updatedAt: '1' };
const s = new IndexedDbJournalStore('cg', 'correct horse battery');
assert.equal(await s.create(e), true);
assert.equal(await s.create({ ...e, id: 'b' }), false); console.log('ok exclusive create');
assert.deepEqual((await new IndexedDbJournalStore('cg', 'correct horse battery').get(key))?.nextPrivateState, e.nextPrivateState); console.log('ok reopen restores bigint/bytes');
await assert.rejects(new IndexedDbJournalStore('cg', 'wrong password here').get(key), JournalUnreadableError);
assert.equal((await new IndexedDbJournalStore('cg', 'wrong password here').list()).unreadable.length, 1); console.log('ok wrong password: unreadable, listed not thrown');
await s.put({ ...e, phase: 'submitting' }); assert.equal((await s.get(key))?.phase, 'submitting');
await assert.rejects(s.put({ ...e, id: 'b' }), JournalOwnershipError);
await s.remove(key, 'b'); assert.ok(await s.get(key));
await s.remove(key, 'a'); assert.equal(await s.get(key), null); console.log('ok put/remove conditional on entry id');
assert.equal(await s.create({ ...e, id: 'c' }), true); assert.equal((await s.list()).entries.length, 1); console.log('ok slot free again after remove');
