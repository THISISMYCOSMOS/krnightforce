// Node journal: one encrypted file per (contract, private state).
//
// Across processes (I6, I9, I18), with no window where a half-written or someone else's file is visible:
//  - create(): the sealed entry is written to a unique tmp file and fsynced, then link()ed to its final name. link fails
//    with EEXIST if the name exists, so taking the slot is atomic AND the visible file always has its full content
//    (an O_EXCL open followed by a write left an empty file visible to other processes; T3 bug 1).
//  - put()/remove(): the read-check-write runs under a short per-key operation lock (<key>.lock, itself created by
//    link() with the owner's pid/host/run inside). A newer entry can therefore not be created between the id check
//    and the rename/unlink by another put/remove (T3 bug 2). create() takes no lock: it can only add a name that does
//    not exist, and put()/remove() never re-create a name under the lock except through link() (EEXIST = not ours).
//  - hold(): the guard's cross-process per-key lock (<key>.hold) for a whole callTx / settle (I18). Non-blocking:
//    null when another live process holds it. The holder rewrites its time every holdStaleMs / 3, so only a hold
//    nobody refreshes (dead holder on another host, a frozen process) is ever broken by age.
//  A lock whose holder is provably gone (same host and the pid is dead or was reused by this run, written before the
//  last boot) or older than its bound (other hosts can't be checked) is broken with rename-verify (see breakStale).
// Durability (I3): data is fsynced before it is made visible (tmp fsync, then link / rename), and the directory is
// fsynced after the name changes, so an OS crash or power cut cannot roll back a write that returned.
import { mkdirSync, readFileSync, renameSync, readdirSync, rmSync, existsSync, openSync, writeSync, closeSync, fsyncSync, linkSync, statSync, unlinkSync } from 'node:fs';
import { hostname, uptime } from 'node:os';
import path from 'node:path';
import { encode, decode } from '../core/codec.ts';
import { deriveKey, newSalt, seal, unseal } from '../core/seal.ts';
import { type JournalEntry, type JournalStore, type JournalList, type EntryInfo, type Owner, type HoldRelease, entryInfo, JournalUnreadableError, JournalOwnershipError } from '../core/types.ts';
import { nodeLiveness } from '../lock/owner.ts';

/** fsync a directory so a create/rename/unlink in it survives an OS crash. Platforms that can't (Windows: EISDIR/EPERM on
 *  opening or syncing a directory; some filesystems: EINVAL/ENOTSUP) are skipped: the file data itself is still synced. */
export function syncDir(dir: string) {
  let fd: number;
  try { fd = openSync(dir, 'r'); } catch (err: any) { if (DIR_SYNC_UNSUPPORTED.has(err?.code)) return; throw err; }
  try { fsyncSync(fd); } catch (err: any) { if (!DIR_SYNC_UNSUPPORTED.has(err?.code)) throw err; } finally { closeSync(fd); }
}
const DIR_SYNC_UNSUPPORTED = new Set(['EISDIR', 'EPERM', 'EINVAL', 'ENOTSUP', 'EBADF']);

const uid = () => globalThis.crypto.randomUUID();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const readOrNull = (f: string) => { try { return readFileSync(f, 'utf8'); } catch (err: any) { if (err?.code === 'ENOENT') return null; throw err; } };

/** Write data to a unique tmp file next to `final` (fsynced if sync), then link it to `final`. false: `final` exists. */
function linkNew(final: string, data: string, sync: boolean): boolean {
  const tmp = `${final}.${uid()}.tmp`;
  const fd = openSync(tmp, 'wx');
  try { writeSync(fd, data); if (sync) fsyncSync(fd); } finally { closeSync(fd); }
  try { linkSync(tmp, final); return true; }
  catch (err: any) { if (err?.code === 'EEXIST') return false; throw err; }
  finally { rmSync(tmp, { force: true }); }
}

/** Debris: an empty .entry file is only left by a crash inside create() of call-guard before T10 round 2 (the first
 *  0.1.0-rc1 package: open 'wx', then write).
 *  The current create() never shows an empty file, but an old process may still be inside that window, so an empty file
 *  counts as debris only once it is older than this. */
export const EMPTY_DEBRIS_MS = 60_000;
/** Operation locks (put/remove) are held for milliseconds; one older than this is broken even if its holder can't be checked. */
const OP_LOCK_STALE_MS = 30_000;
/** How long put/remove wait for the operation lock before throwing. */
const OP_LOCK_WAIT_MS = 15_000;

interface LockRec { pid: number; host: string; run: string; at: number }

export interface FileJournalOptions {
  /** Open an existing journal without writing anything: no mkdir, no salt file; create/put/remove/hold throw. */
  readOnly?: boolean;
  /** A hold (cross-process per-key lock of a callTx / settle) not refreshed for this long is broken even if its holder
   *  looks alive (another host, a reused pid, a frozen process). A live holder refreshes it every holdStaleMs / 3.
   *  Default 30 min, the default maxBuildMs. */
  holdStaleMs?: number;
}

/** One encrypted file per (contract, private state). See the header for the cross-process rules. */
export class FileJournalStore implements JournalStore {
  private dir: string;
  private k: Promise<CryptoKey>;
  readonly readOnly: boolean;
  private holdStaleMs: number;
  private me: Owner;

  /** Open (read-only) an existing journal: throws if the folder or its salt file is missing; never writes anything. */
  static open(dir: string, password: string, opts: FileJournalOptions = {}) { return new FileJournalStore(dir, password, opts); }

  constructor(dir: string, password: string, opts: FileJournalOptions = {}) {
    if (!password || password.length < 12) throw new Error('journal password must be at least 12 characters');
    this.dir = dir;
    this.readOnly = !!opts.readOnly;
    const stale = opts.holdStaleMs ?? 30 * 60_000;
    // Infinity/NaN would make the refresh interval overflow to 1 ms (the hold file rewritten hundreds of times a second).
    if (typeof stale !== 'number' || !Number.isFinite(stale) || stale <= 0) throw new Error(`call-guard: holdStaleMs must be a finite positive number of milliseconds (got ${String(stale)})`);
    this.holdStaleMs = stale;
    this.me = nodeLiveness().me();
    const saltFile = path.join(dir, 'salt');
    if (this.readOnly) {
      if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`call-guard: no journal folder at ${dir}`);
      if (!existsSync(saltFile)) throw new Error(`call-guard: the journal folder ${dir} has no salt file, so it cannot be decrypted`);
    } else {
      mkdirSync(dir, { recursive: true });
      // linked from a complete tmp file: another process never reads a half-written (empty) salt
      if (!existsSync(saltFile)) { linkNew(saltFile, newSalt(), true); syncDir(dir); }
    }
    this.k = deriveKey(password, readFileSync(saltFile, 'utf8').trim());
    this.k.catch(() => {}); // surfaced on first use
  }
  private file(key: string) { return path.join(this.dir, `${key}.entry`); }
  private async box(e: JournalEntry) { return seal(await this.k, encode(e)); }
  private writable() { if (this.readOnly) throw new Error('call-guard: this journal was opened read-only'); }

  async create(e: JournalEntry) {
    this.writable();
    const box = await this.box(e);
    for (let attempt = 0; ; attempt++) {
      if (linkNew(this.file(e.key), box, true)) { syncDir(this.dir); return true; }
      // Taken. Only provable debris (empty AND older than EMPTY_DEBRIS_MS) is cleared, under the key's operation lock.
      if (attempt > 0 || !(await this.clearDebris(e.key))) return false;
    }
  }

  /** Remove the key's file only if it is empty and old (debris of an old create() crash). true if removed. */
  private async clearDebris(key: string) {
    const f = this.file(key);
    const isDebris = () => { try { const s = statSync(f); return s.size === 0 && Date.now() - s.mtimeMs > EMPTY_DEBRIS_MS; } catch { return false; } };
    if (!isDebris()) return false;
    return this.withOpLock(key, async () => { if (!isDebris()) return false; rmSync(f, { force: true }); syncDir(this.dir); return true; });
  }

  async put(e: JournalEntry) {
    this.writable();
    const box = await this.box(e);
    await this.withOpLock(e.key, async () => {
      const f = this.file(e.key);
      let cur: JournalEntry | null | undefined;
      try { cur = await this.read(e.key); } catch { cur = undefined; } // unreadable: overwritten as before (no id to compare)
      if (cur && cur.id !== e.id) throw new JournalOwnershipError(e.key);
      if (cur === null && !existsSync(f)) {
        // Gone (settled or dropped meanwhile): re-created only if still free, never over a create() that won the name.
        if (!linkNew(f, box, true)) throw new JournalOwnershipError(e.key);
      } else {
        // The name exists and is ours (or unreadable/empty debris): nobody can replace or remove it while we hold the lock.
        const tmp = `${f}.${uid()}.tmp`;
        const fd = openSync(tmp, 'wx');
        try { writeSync(fd, box); fsyncSync(fd); } finally { closeSync(fd); }
        renameSync(tmp, f);
      }
      syncDir(this.dir);
    });
  }

  get(key: string) { return this.read(key); }
  /** get() without the overridable method: what put/remove check under the operation lock. */
  private async read(key: string): Promise<JournalEntry | null> {
    const raw = readOrNull(this.file(key));
    // Empty: debris of an old create() crash (see EMPTY_DEBRIS_MS); nothing was built, so none.
    if (raw === null || raw.trim() === '') return null;
    let e: JournalEntry;
    try { e = decode<JournalEntry>(await unseal(await this.k, raw)); }
    catch (err) { throw new JournalUnreadableError(key, err); }
    // An entry sealed for another key (a file copied or renamed in the folder) is not this private state's call.
    if (e?.key !== key) throw new JournalUnreadableError(key, new Error(`entry key ${String(e?.key).slice(0, 12)}… does not match its file name`));
    return e;
  }

  async list() {
    const out: JournalList = { entries: [], unreadable: [] };
    for (const f of readdirSync(this.dir).filter((f) => f.endsWith('.entry'))) {
      const key = f.slice(0, -6);
      try { const e = await this.get(key); if (e) out.entries.push(e); }
      catch (err) { out.unreadable.push({ key, error: String((err as Error).message).slice(0, 200) }); }
    }
    out.entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return out;
  }

  /** list() without plaintext: every readable entry as EntryInfo (no nextPrivateState), unreadable ones reported. */
  async listInfo(): Promise<{ entries: EntryInfo[]; unreadable: JournalList['unreadable'] }> {
    const { entries, unreadable } = await this.list();
    return { entries: entries.map(entryInfo), unreadable };
  }

  async remove(key: string, id?: string) {
    this.writable();
    if (id !== undefined) { // cheap pre-check without the lock; the check that counts is repeated under it
      const pre = await this.get(key).catch(() => undefined);
      if (pre === null && !existsSync(this.file(key))) return;
      if (pre && pre.id !== id) return;
    }
    await this.withOpLock(key, async () => {
      if (id !== undefined) { const cur = await this.read(key).catch(() => undefined); if (cur && cur.id !== id) return; }
      rmSync(this.file(key), { force: true });
      syncDir(this.dir);
    });
  }

  /**
   * The cross-process per-key lock the guard holds for a whole callTx / reconcile / resolve / discard of one private
   * state (I18). Returns a release function, or null at once if another live holder has it.
   */
  async hold(key: string): Promise<HoldRelease | null> {
    this.writable();
    const f = path.join(this.dir, `${key}.hold`);
    let token = this.tryLock(f, this.holdStaleMs);
    if (!token) return null;
    // A live holder refreshes its hold well before holdStaleMs, so only a holder that stopped (dead, frozen, other host
    // gone) is ever broken by age; a long build/prove or wait no longer loses the lock (Fable recommendation 3).
    // A file that is no longer ours (broken as stale while this process was frozen, re-taken by another) is marked lost:
    // the guard checks it right before submit and sends nothing (Fable F2 recommendation 3). Refreshing stops then.
    // The interval is clamped to setInterval's maximum (a larger one would overflow to 1 ms).
    let lost = false;
    const timer = setInterval(() => {
      try { const next = this.refresh(f, token!); if (next === null) { lost = true; clearInterval(timer); } else token = next; } catch { /* next tick */ }
    }, Math.min(2 ** 31 - 1, Math.max(10, Math.floor(this.holdStaleMs / 3))));
    (timer as any).unref?.();
    const release: HoldRelease = async () => { clearInterval(timer); this.unlock(f, token!); };
    release.lost = () => lost || readOrNull(f) !== token;
    return release;
  }

  /** Rewrite our own lock file with a new time (atomic rename). null if it is no longer ours (broken and re-taken). */
  private refresh(f: string, token: string): string | null {
    if (readOrNull(f) !== token) return null;
    const next = JSON.stringify({ ...this.me, at: Date.now(), n: uid() });
    const tmp = `${f}.${uid()}.tmp`;
    const fd = openSync(tmp, 'wx');
    try { writeSync(fd, next); } finally { closeSync(fd); }
    // Not atomic with the read: a holder that was frozen longer than holdStaleMs can wake between the read and the
    // rename after another process broke and re-took the lock, and then overwrites that lock (a very narrow window;
    // two holders can overlap then, see README "겹칠 수 있어요"). A live, running holder refreshes long before that.
    try { renameSync(tmp, f); } catch (err) { rmSync(tmp, { force: true }); throw err; }
    return next;
  }

  // ---------- locks ----------

  private async withOpLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const f = path.join(this.dir, `${key}.lock`);
    const end = Date.now() + OP_LOCK_WAIT_MS;
    let token: string | null;
    while (!(token = this.tryLock(f, OP_LOCK_STALE_MS))) {
      if (Date.now() > end) throw new Error(`call-guard: journal entry ${key.slice(0, 12)}… is locked by another process (${f}); try again`);
      await sleep(1 + Math.random() * 3);
    }
    try { return await fn(); } finally { this.unlock(f, token); }
  }

  /** Take lock file f (linked from a complete tmp file). Returns its content (the token) or null if a live holder has it. */
  private tryLock(f: string, staleMs: number): string | null {
    const token = JSON.stringify({ ...this.me, at: Date.now(), n: uid() });
    for (let attempt = 0; attempt < 2; attempt++) {
      if (linkNew(f, token, false)) return token;
      const seen = readOrNull(f);
      if (seen === null) continue; // released meanwhile
      if (!this.stale(seen, staleMs)) return null;
      this.breakStale(f, seen);
    }
    return null;
  }

  private unlock(f: string, token: string) {
    // Only our own lock: if it was broken as stale and re-taken, the file is someone else's now.
    if (readOrNull(f) === token) rmSync(f, { force: true });
  }

  /** Is the lock content `seen` provably abandoned? */
  private stale(seen: string, staleMs: number): boolean {
    let r: LockRec;
    try { r = JSON.parse(seen); } catch { return true; } // never written by us half-way (linked whole): garbage
    if (typeof r?.at !== 'number' || typeof r?.pid !== 'number') return true;
    const now = Date.now();
    if (now - r.at > staleMs) return true;
    if (r.at < now - uptime() * 1000) return true; // taken before the last boot
    if (r.host !== hostname()) return false; // can't see that machine: wait for the bound
    if (r.pid === process.pid) return r.run !== this.me.run;
    try { process.kill(r.pid, 0); return false; } catch (e: any) { return e?.code !== 'EPERM'; }
  }

  /**
   * Break a stale lock without removing a fresh one taken meanwhile: rename it away (atomic), then check that what was
   * renamed is the stale content seen. If not, someone took a fresh lock in between: link it back (if the name is free).
   */
  private breakStale(f: string, seen: string) {
    const away = `${f}.${uid()}.stale`;
    try { renameSync(f, away); } catch (err: any) { if (err?.code === 'ENOENT') return; throw err; }
    try {
      if (readOrNull(away) !== seen) { try { linkSync(away, f); } catch (err: any) { if (err?.code !== 'EEXIST') throw err; } }
    } finally { try { unlinkSync(away); } catch { /* gone */ } }
  }
}
