// Journal file is encrypted and survives a reopen. node test/journal.unit.ts
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FileJournalStore } from '../src/journal.ts';
const dir = mkdtempSync(path.join(tmpdir(), 'cg-'));
const secret = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 1, 2, 3, 4]);
const e = { id: 'x1', contractAddress: 'c', privateStateId: 'votingPrivateState', circuitId: 'voteCommit', phase: 'built' as const, prevHash: 'h',
  nextPrivateState: { secretKey: secret, vote: true, n: 5n }, createdAt: 'now', updatedAt: 'now' };
await new FileJournalStore(dir, 'correct horse battery').put(e);
const raw = readdirSync(dir).filter((f) => f.endsWith('.entry')).map((f) => readFileSync(path.join(dir, f), 'utf8')).join('');
for (const needle of ['votingPrivateState', 'deadbeef', 'voteCommit', '"vote"']) assert.ok(!raw.includes(needle), `plaintext leak: ${needle}`);
console.log('ok no plaintext on disk');
const back = await new FileJournalStore(dir, 'correct horse battery').get('x1');
assert.deepEqual(back?.nextPrivateState, e.nextPrivateState); console.log('ok reopen restores bigint/bytes');
await assert.rejects(new FileJournalStore(dir, 'wrong password here').get('x1')); console.log('ok wrong password refused');
