// FileJournalStore across real OS processes (T3 bugs 1 and 2, I6 I9 I18) and the read-only open (doctor).
//   node test/journal-xproc.unit.ts
// Children are this same file forked with a mode argument; every shared thing is the journal folder itself.
import assert from 'node:assert/strict';
import { fork, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync, readdirSync, statSync, utimesSync, readFileSync } from 'node:fs';
import { tmpdir, hostname } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FileJournalStore, createCallGuard, PendingCallError, keyOf, type JournalEntry } from '../src/index.ts';

const HERE = fileURLToPath(import.meta.url);
const PW = 'xproc-journal-password';
const entry = (key: string, id: string, phase: JournalEntry['phase'] = 'reserved', extra: Partial<JournalEntry> = {}): JournalEntry => ({
  key, id, contractAddress: 'c', privateStateId: 'ps', circuitId: 'x', phase, owner: { pid: process.pid, host: hostname(), run: 'r' },
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), ...extra,
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------- children ----------------
if (process.argv[2] === 'churn') {
  // create / check / remove the same key as fast as possible; report any create() that returned true for a file not ours
  const [dir, tag, n] = [process.argv[3], process.argv[4], Number(process.argv[5])];
  const j = new FileJournalStore(dir, PW); const key = 'k-churn';
  let won = 0, lost = 0;
  for (let i = 0; i < n; i++) {
    const id = `${tag}-${i}`;
    if (await j.create(entry(key, id))) {
      won++;
      const cur = await j.get(key);
      if (cur?.id !== id) lost++;
      await j.put({ ...entry(key, id, 'built') });
      const again = await j.get(key);
      if (again?.id !== id || again.phase !== 'built') lost++;
      await j.remove(key, id);
    } else {
      // someone else's: a remove with my (wrong) id must never delete it
      await j.remove(key, id);
    }
  }
  process.send!({ won, lost }); process.exit(0);
}
if (process.argv[2] === 'hold') {
  const j = new FileJournalStore(process.argv[3], PW);
  const rel = await j.hold(process.argv[4]);
  process.send!({ held: !!rel });
  process.on('message', async () => { await rel?.(); process.send!({ released: true }); process.exit(0); });
} else if (process.argv[2] === 'sleep') {
  setTimeout(() => {}, 60_000);
} else {
  await main();
}

async function main() {
  // 1. Two processes churn create/put/remove on ONE key; a third (this one) samples the file: never empty, never lost.
  {
    const dir = mkdtempSync(path.join(tmpdir(), 'xproc-churn-'));
    new FileJournalStore(dir, PW); // salt first
    const N = 400;
    const kids = ['a', 'b'].map((t) => fork(HERE, ['churn', dir, t, String(N)]));
    const results = kids.map((k) => new Promise<any>((r) => { k.on('message', r); k.on('exit', (code) => r({ won: 0, lost: 0, crashed: code })); }));
    let samples = 0, empty = 0; let done = false;
    Promise.all(results).then(() => { done = true; });
    const f = path.join(dir, 'k-churn.entry');
    while (!done) { try { if (statSync(f).size === 0) empty++; samples++; } catch { /* absent */ } await new Promise((r) => setImmediate(r)); }
    const [ra, rb] = await Promise.all(results);
    assert.equal(ra.crashed ?? rb.crashed, undefined, `a churn process died (exit ${ra.crashed ?? rb.crashed})`);
    assert.equal(empty, 0, 'a visible journal file was empty');
    assert.equal(ra.lost + rb.lost, 0, 'a process lost an entry it created (removed or overwritten by the other)');
    assert.ok(ra.won > 0 && rb.won > 0, `both should win sometimes (${ra.won}, ${rb.won})`);
    assert.equal(existsSync(f), false);
    const left = readdirSync(dir).filter((x) => x !== 'salt');
    assert.deepEqual(left, [], `left over: ${left}`);
    console.log(`ok 2 processes x ${N} create/put/remove on one key: wins ${ra.won}+${rb.won}, 0 lost, ${samples} samples, 0 empty files seen, nothing left over`);
  }

  // 2. Empty file: provable debris only when older than a minute; never removed by the guard without an id.
  {
    const dir = mkdtempSync(path.join(tmpdir(), 'xproc-empty-'));
    const j = new FileJournalStore(dir, PW);
    const key = keyOf('c', 'ps'); const f = path.join(dir, `${key}.entry`);
    writeFileSync(f, '');
    assert.equal(await j.create(entry(key, 'young')), false); assert.equal(readFileSync(f, 'utf8'), '');
    const g = createCallGuard({ privateStateProvider: { get: async () => null, set: async () => {} } }, {
      journal: j, chain: { genesis: async () => 'g', observe: async () => ({ time: new Date(), found: null, network: 'g' }) } as any,
      sdk: { createUnprovenCallTx: async () => { throw new Error('must not build'); }, submitTxAsync: async () => 'x', inspect: () => ({ txIds: [], zswap: [], dust: [] }) },
    });
    await assert.rejects(g.callTx({ contractAddress: 'c', privateStateId: 'ps', circuitId: 'x' }), PendingCallError);
    assert.equal(existsSync(f), true); assert.equal(readFileSync(f, 'utf8'), '');
    const old = new Date(Date.now() - 2 * 60_000); utimesSync(f, old, old);
    assert.equal(await j.create(entry(key, 'after-debris')), true); assert.equal((await j.get(key))?.id, 'after-debris');
    console.log('ok empty journal file: younger than a minute kept (create false, callTx refused, file untouched); older is debris, cleared by create()');
  }

  // 3. put / remove are id-conditional under the operation lock; put re-creates a removed entry only through link().
  {
    const dir = mkdtempSync(path.join(tmpdir(), 'xproc-put-'));
    const j = new FileJournalStore(dir, PW);
    await j.create(entry('k', 'one'));
    await j.remove('k', 'two'); assert.equal((await j.get('k'))?.id, 'one');
    await assert.rejects(j.put(entry('k', 'two', 'built')), /belongs to another call/);
    await j.remove('k', 'one'); assert.equal(await j.get('k'), null);
    await j.put(entry('k', 'one', 'built')); assert.equal((await j.get('k'))?.phase, 'built'); // re-created (name was free)
    await j.remove('k'); await j.create(entry('k', 'three'));
    await assert.rejects(j.put(entry('k', 'one', 'submitting')), /belongs to another call/); assert.equal((await j.get('k'))?.id, 'three');
    console.log('ok put/remove id-conditional; put re-creates a removed entry only if the name is still free');
  }

  // 4. Locks: a live holder blocks; a dead pid, a lock from before boot, a garbage lock, an old other-host lock are broken.
  {
    const dir = mkdtempSync(path.join(tmpdir(), 'xproc-lock-'));
    const j = new FileJournalStore(dir, PW, { holdStaleMs: 5_000 });
    const sleeper = spawn(process.execPath, [HERE, 'sleep'], { stdio: 'ignore' });
    await sleep(100);
    const lockOf = (o: object) => JSON.stringify({ host: hostname(), run: 'x', at: Date.now(), n: 'n', ...o });
    const hold = path.join(dir, 'k.hold');
    writeFileSync(hold, lockOf({ pid: sleeper.pid }));
    assert.equal(await j.hold('k'), null, 'live holder (same host) must block');
    writeFileSync(hold, lockOf({ pid: process.pid, run: 'not-this-run' }));
    let rel = await j.hold('k'); assert.ok(rel, 'same pid, other run: a previous process with this pid'); await rel!(); assert.equal(existsSync(hold), false);
    writeFileSync(hold, lockOf({ pid: sleeper.pid, at: 1 }));
    rel = await j.hold('k'); assert.ok(rel, 'taken before the last boot'); await rel!();
    writeFileSync(hold, 'garbage{');
    rel = await j.hold('k'); assert.ok(rel, 'garbage lock'); await rel!();
    writeFileSync(hold, lockOf({ pid: 1, host: 'other-host' }));
    assert.equal(await j.hold('k'), null, 'other host, fresh: cannot be checked, wait for the bound');
    writeFileSync(hold, lockOf({ pid: 1, host: 'other-host', at: Date.now() - 6_000 }));
    rel = await j.hold('k'); assert.ok(rel, 'other host, older than holdStaleMs'); await rel!();
    // operation lock: remove waits for a live holder, then goes once the holder dies
    await j.create(entry('k', 'one'));
    const op = path.join(dir, 'k.lock');
    writeFileSync(op, lockOf({ pid: sleeper.pid }));
    let removed = false; const p = j.remove('k', 'one').then(() => { removed = true; });
    await sleep(150); assert.equal(removed, false, 'remove must wait while a live process holds the operation lock'); assert.ok(await j.get('k'));
    sleeper.kill('SIGKILL'); await new Promise((r) => sleeper.on('exit', r));
    await p; assert.equal(await j.get('k'), null); assert.equal(existsSync(op), false);
    console.log('ok locks: live holder blocks (hold null, remove waits); dead pid / reused pid of this run / before boot / garbage / old other-host lock broken');
  }

  // 5. The guard holds the cross-process lock (I18): while another process holds a key, reconcile says busy and callTx refuses.
  {
    const dir = mkdtempSync(path.join(tmpdir(), 'xproc-guard-'));
    const j = new FileJournalStore(dir, PW);
    const key = keyOf('c', 'ps');
    await j.create(entry(key, 'sub', 'submitted', { txIds: ['aa'], ttl: new Date(Date.now() + 60_000).toISOString(), network: 'g' }));
    const kid = fork(HERE, ['hold', dir, key]);
    const msg = () => new Promise<any>((r) => kid.once('message', r));
    assert.deepEqual(await msg(), { held: true });
    const g = createCallGuard({ privateStateProvider: { get: async () => null, set: async () => {} } }, {
      journal: j, chain: { genesis: async () => 'g', observe: async () => ({ time: new Date(), found: null, network: 'g' }) } as any,
      sdk: { createUnprovenCallTx: async () => { throw new Error('must not build'); }, submitTxAsync: async () => 'x', inspect: () => ({ txIds: [], zswap: [], dust: [] }) },
    });
    const r1 = await g.reconcile(); assert.equal(r1[0].outcome, 'busy');
    await assert.rejects(g.callTx({ contractAddress: 'c', privateStateId: 'ps', circuitId: 'x' }), /another process/);
    kid.send('release'); assert.deepEqual(await msg(), { released: true });
    const r2 = await g.reconcile(); assert.equal(r2[0].outcome, 'pending');
    assert.equal(existsSync(path.join(dir, `${key}.hold`)), false);
    console.log('ok guard takes the journal\'s cross-process hold: other process holding the key -> reconcile busy, callTx refused; released -> settles');
  }

  // 6. Read-only open: never creates the folder or the salt, never writes; listInfo has no plaintext.
  {
    const missing = path.join(tmpdir(), `xproc-missing-${process.pid}`);
    assert.throws(() => FileJournalStore.open(missing, PW, { readOnly: true }), /no journal folder/); assert.equal(existsSync(missing), false);
    const bare = mkdtempSync(path.join(tmpdir(), 'xproc-bare-'));
    assert.throws(() => FileJournalStore.open(bare, PW, { readOnly: true }), /no salt file/); assert.deepEqual(readdirSync(bare), []);
    const dir = mkdtempSync(path.join(tmpdir(), 'xproc-ro-'));
    const w = new FileJournalStore(dir, PW);
    await w.create(entry('k', 'one', 'built', { nextPrivateState: { secret: 'PLAINTEXT-MARK' } }));
    const before = readdirSync(dir).map((f) => `${f}:${statSync(path.join(dir, f)).mtimeMs}`).sort();
    const ro = FileJournalStore.open(dir, PW, { readOnly: true });
    assert.equal((await ro.get('k'))?.id, 'one');
    const info = await ro.listInfo();
    assert.equal(info.entries.length, 1); assert.ok(!JSON.stringify(info).includes('PLAINTEXT-MARK')); assert.ok(Object.isFrozen(info.entries[0]));
    await assert.rejects(ro.create(entry('k2', 'x')), /read-only/); await assert.rejects(ro.put(entry('k', 'one', 'built')), /read-only/);
    await assert.rejects(ro.remove('k'), /read-only/); await assert.rejects(ro.hold('k'), /read-only/);
    assert.deepEqual(readdirSync(dir).map((f) => `${f}:${statSync(path.join(dir, f)).mtimeMs}`).sort(), before);
    console.log('ok read-only open: missing folder / missing salt refused without writing; get/listInfo work, listInfo has no nextPrivateState; writes refused; folder unchanged');
  }
}
