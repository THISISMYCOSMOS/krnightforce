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

// I3 durability: create() fsyncs the file and then the directory; put() fsyncs the tmp file BEFORE rename and the
// directory AFTER it. Traced by patching node:fs (syncBuiltinESMExports updates the ESM bindings file.ts imported).
{
  const { createRequire, syncBuiltinESMExports } = await import('node:module');
  const fs = createRequire(import.meta.url)('node:fs');
  const orig = { openSync: fs.openSync, fsyncSync: fs.fsyncSync, renameSync: fs.renameSync, closeSync: fs.closeSync, linkSync: fs.linkSync };
  const log: string[] = []; const fdPath = new Map<number, string>(); let dirSyncError: string | null = null;
  fs.openSync = (p: string, ...r: any[]) => { const fd = orig.openSync(p, ...r); fdPath.set(fd, String(p)); return fd; };
  fs.fsyncSync = (fd: number) => {
    const p = fdPath.get(fd)!; const isDir = !p.endsWith('.tmp') && !p.endsWith('.entry');
    if (isDir && dirSyncError) { const e: any = new Error(dirSyncError); e.code = dirSyncError; throw e; }
    log.push(`fsync:${isDir ? 'dir' : p.endsWith('.tmp') ? 'tmp' : 'entry'}`); return orig.fsyncSync(fd);
  };
  fs.renameSync = (a: string, b: string) => { log.push('rename'); return orig.renameSync(a, b); };
  // links of lock files (<key>.lock, not fsynced) are left out: only the entry and salt names matter for I3
  fs.linkSync = (a: string, b: string) => { if (/\.entry$|salt$/.test(String(b))) log.push(`link:${String(b).endsWith('salt') ? 'salt' : 'entry'}`); return orig.linkSync(a, b); };
  syncBuiltinESMExports();
  try {
    const d2 = mkdtempSync(path.join(tmpdir(), 'cg-sync-')); const s2 = new FileJournalStore(d2, 'correct horse battery');
    assert.deepEqual(log, ['fsync:tmp', 'link:salt', 'fsync:dir'], `salt: ${log}`); log.length = 0;
    const e2 = { ...e, key: keyOf('c', 'sync') };
    await s2.create(e2); assert.deepEqual(log, ['fsync:tmp', 'link:entry', 'fsync:dir'], `create: ${log}`);
    log.length = 0; await s2.put({ ...e2, phase: 'submitting' as any });
    assert.deepEqual(log, ['fsync:tmp', 'rename', 'fsync:dir'], `put: ${log}`);
    // platforms that cannot fsync a directory (Windows: EISDIR / EPERM): skipped, the write still succeeds
    for (const code of ['EISDIR', 'EPERM']) { dirSyncError = code; await s2.put({ ...e2, phase: 'submitted' as any }); }
    assert.equal((await s2.get(e2.key))?.phase, 'submitted');
    // any other directory fsync error is a real failure and is reported
    dirSyncError = 'EIO'; await assert.rejects(s2.put({ ...e2, phase: 'submitted' as any }), /EIO/); dirSyncError = null;
    console.log('ok I3 file journal: salt and create write a tmp file, fsync it, link it (never visible half-written), then fsync the dir; put fsyncs tmp before rename and dir after; EISDIR/EPERM on dir fsync tolerated, EIO reported');
  } finally { Object.assign(fs, orig); syncBuiltinESMExports(); }
}
