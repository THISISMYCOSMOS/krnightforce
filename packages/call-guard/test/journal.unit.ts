// Journal file: encrypted, survives a reopen, one open entry per private state, bad files reported not thrown.
// node test/journal.unit.ts
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FileJournalStore, JournalUnreadableError, keyOf } from '../src/journal.ts';
const dir = mkdtempSync(path.join(tmpdir(), 'cg-'));
const secret = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 1, 2, 3, 4]);
const key = keyOf('c', 'votingPrivateState');
const e = { key, id: 'x1', contractAddress: 'c', privateStateId: 'votingPrivateState', circuitId: 'voteCommit', phase: 'built' as const,
  owner: { pid: 1, host: 'h', run: 'r' }, prevHash: 'h', nextPrivateState: { secretKey: secret, vote: true, n: 5n }, createdAt: 'now', updatedAt: 'now' };
const s = new FileJournalStore(dir, 'correct horse battery');
assert.equal(await s.create(e), true);
assert.equal(await s.create({ ...e, id: 'x2' }), false); console.log('ok second open call on the same private state refused');
const raw = readdirSync(dir).filter((f) => f.endsWith('.entry')).map((f) => readFileSync(path.join(dir, f), 'utf8')).join('');
for (const needle of ['votingPrivateState', 'deadbeef', 'voteCommit', '"vote"']) assert.ok(!raw.includes(needle), `plaintext leak: ${needle}`);
console.log('ok no plaintext on disk');
const back = await new FileJournalStore(dir, 'correct horse battery').get(key);
assert.deepEqual(back?.nextPrivateState, e.nextPrivateState); assert.equal(back?.id, 'x1'); console.log('ok reopen restores bigint/bytes');
await assert.rejects(new FileJournalStore(dir, 'wrong password here').get(key), JournalUnreadableError); console.log('ok wrong password refused');
const l = await new FileJournalStore(dir, 'wrong password here').list();
assert.equal(l.entries.length, 0); assert.equal(l.unreadable.length, 1); console.log('ok list reports unreadable instead of throwing');
writeFileSync(path.join(dir, `${keyOf('c', 'other')}.entry`), '');
assert.equal(await s.get(keyOf('c', 'other')), null); console.log('ok empty leftover of a crash inside create() reads as none');
