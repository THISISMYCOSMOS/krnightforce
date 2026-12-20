// Repro for T10 (found by test/twoproc/twoproc.ts, case 1): callTx treats a journal file that is EMPTY because another
// process is inside FileJournalStore.create() (between openSync('wx') and writeSync) as "empty leftover of a crash",
// removes it WITHOUT an id (guard.ts callTxLocked: `if (!other) { await journal.remove(key); continue; }`) and takes the
// slot. The other process's create() still returns true, but its bytes go to the unlinked inode: it believes it holds
// the slot while the file on disk is someone else's (I6, I9 across processes).
//   node test/twoproc/repro-empty-create.ts   -> exit 1 and "BUG" while the race exists, exit 0 once fixed
import { mkdtempSync, openSync, writeSync, closeSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCallGuard, FileJournalStore, keyOf } from '../../src/index.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'repro-empty-'));
const journal = new FileJournalStore(dir, 'repro-journal-password');
const key = keyOf('c1', 'ps');
const file = path.join(dir, `${key}.entry`);

// "process P" is inside create(): the exclusive open happened, the write has not yet.
const peerFd = openSync(file, 'wx');

let release!: () => void; const building = new Promise<void>((r) => { release = r; });
let reachedBuild!: () => void; const atBuild = new Promise<void>((r) => { reachedBuild = r; });
const sdk = {
  createUnprovenCallTx: async () => { reachedBuild(); await building; return { private: { nextPrivateState: { n: 1 }, unprovenTx: { id: 'aa', ttl: Date.now() + 60_000 } } }; },
  submitTxAsync: async () => { throw new Error('not reached in this repro'); },
  inspect: () => ({ txIds: ['aa'], ttl: Date.now() + 60_000, zswap: [], dust: [] }),
};
const providers = { privateStateProvider: { get: async () => null, set: async () => {} }, midnightProvider: { submitTx: async () => 'aa' } };
const chain: any = { genesis: async () => 'g1', observe: async () => ({ time: new Date(), found: null, network: 'g1' }) };
const g = createCallGuard(providers, { journal, sdk, chain });

// process Q (here: this guard) starts a call on the same private state while P's file is still empty
const q = g.callTx({ contractAddress: 'c1', privateStateId: 'ps', circuitId: 'x' }).catch((e) => e);
const who = await Promise.race([atBuild.then(() => 'Q reached build: it took the slot'), q.then((e) => `Q refused: ${String(e?.message ?? e).slice(0, 100)}`)]);
console.log(who);

// P finishes its create(): write + close on the fd it opened. P's create() returns true.
writeSync(peerFd, 'P-ENTRY-BYTES'); closeSync(peerFd);
const onDisk = await journal.get(key).catch((e) => `unreadable: ${e.message.slice(0, 60)}`);
const pLost = !readFileSync(file, 'utf8').includes('P-ENTRY-BYTES');
console.log(`file on disk now: ${typeof onDisk === 'string' ? onDisk : `entry ${onDisk?.id.slice(0, 8)} phase ${onDisk?.phase} owner pid ${onDisk?.owner.pid}`}; P's bytes on disk: ${!pLost}`);
release(); await q;
if (who.startsWith('Q reached build') && pLost) {
  console.log('BUG: Q removed a file another process was creating (id-less remove of an "empty leftover") and took the slot; P\'s create() returned true but its entry is gone. Both believe they own this private state.');
  process.exit(1);
}
console.log('ok: Q did not take the slot from a create() in progress');
