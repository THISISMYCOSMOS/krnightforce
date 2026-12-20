// Repro for T10 (found by test/twoproc/twoproc.ts, case 3): FileJournalStore.remove(key, id) checks the id with get() and
// then rmSync()s the path. Between the two, another process can remove that entry and create a NEW one under the same key
// (its next call); the late rmSync then deletes the other process's new, live entry (I9 across processes; file.ts:2
// calls this "best effort"). In the two-process run the reconciler settled the caller's old entry (remove with the old
// id) while the caller had already settled it itself and reserved its next call: the new reserved entry vanished.
// The window is widened here by pausing inside remove()'s own get() (subclass override; remove calls this.get).
//   node test/twoproc/repro-stale-remove.ts   -> exit 1 and "BUG" while the race exists, exit 0 once fixed
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FileJournalStore, type JournalEntry } from '../../src/index.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'repro-stale-'));
const PW = 'repro-journal-password';
let gate: Promise<void> | null = null; let paused!: () => void; const atPause = new Promise<void>((r) => { paused = r; });
class SlowGet extends FileJournalStore { // process R (the reconciler): its id check is slow
  override async get(key: string) { const v = await super.get(key); if (gate) { paused(); await gate; } return v; }
}
const r = new SlowGet(dir, PW);
const o = new FileJournalStore(dir, PW); // process O (the owner of the calls)
const entry = (id: string, phase: JournalEntry['phase']): JournalEntry => ({ key: 'k1', id, contractAddress: 'c1', privateStateId: 'ps', circuitId: 'x', phase, owner: { pid: 1, host: 'h', run: 'r' }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });

await o.create(entry('old', 'submitted'));
let open!: () => void; gate = new Promise<void>((res) => { open = res; });
const late = r.remove('k1', 'old');        // R: settles the old call; reads the entry, id matches...
await atPause;
await o.remove('k1', 'old');               // O: settled the old call itself
await o.create(entry('new', 'reserved'));  // O: reserves its next call
gate = null; open(); await late;           // R: ...and now unlinks the path
const now = await o.get('k1');
console.log(`after R's remove('k1', 'old'): ${now ? `entry ${now.id} (${now.phase}) still there` : 'O\'s new entry is GONE'}`);
if (!now) { console.log('BUG: remove(key, id) deleted a newer entry with a different id (read-check-unlink is not atomic across processes).'); process.exit(1); }
console.log('ok: a remove with the old id did not delete the new entry');
