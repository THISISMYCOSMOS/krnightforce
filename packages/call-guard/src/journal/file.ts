// Node journal: one encrypted file per (contract, private state). create() is O_EXCL, put() is tmp + rename.
// put/remove are conditional on the entry id (read-check-write; best effort across processes, exact within one).
import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, rmSync, existsSync, openSync, writeSync, closeSync } from 'node:fs';
import path from 'node:path';
import { encode, decode } from '../core/codec.ts';
import { deriveKey, newSalt, seal, unseal } from '../core/seal.ts';
import { type JournalEntry, type JournalStore, type JournalList, JournalUnreadableError, JournalOwnershipError } from '../core/types.ts';

/** One encrypted file per (contract, private state). create() uses O_EXCL; put() writes tmp + rename. */
export class FileJournalStore implements JournalStore {
  private dir: string;
  private k: Promise<CryptoKey>;
  constructor(dir: string, password: string) {
    if (!password || password.length < 12) throw new Error('journal password must be at least 12 characters');
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
    const saltFile = path.join(dir, 'salt');
    if (!existsSync(saltFile)) { try { writeFileSync(saltFile, newSalt(), { flag: 'wx' }); } catch (e: any) { if (e?.code !== 'EEXIST') throw e; } }
    this.k = deriveKey(password, readFileSync(saltFile, 'utf8').trim());
    this.k.catch(() => {}); // surfaced on first use
  }
  private file(key: string) { return path.join(this.dir, `${key}.entry`); }
  private async box(e: JournalEntry) { return seal(await this.k, encode(e)); }
  async create(e: JournalEntry) {
    const box = await this.box(e); // encrypt first: the exclusive open and the write are then back to back
    let fd: number;
    try { fd = openSync(this.file(e.key), 'wx'); } catch (err: any) { if (err?.code === 'EEXIST') return false; throw err; }
    try { writeSync(fd, box); } finally { closeSync(fd); }
    return true;
  }
  async put(e: JournalEntry) {
    const cur = await this.get(e.key).catch(() => undefined);
    if (cur && cur.id !== e.id) throw new JournalOwnershipError(e.key);
    const tmp = `${this.file(e.key)}.${process.pid}.tmp`;
    writeFileSync(tmp, await this.box(e));
    renameSync(tmp, this.file(e.key));
  }
  async get(key: string) {
    let raw: string;
    try { raw = readFileSync(this.file(key), 'utf8'); } catch (err: any) { if (err?.code === 'ENOENT') return null; throw err; }
    // An empty file is a create() cut between open and write (a crash in that instant): nothing was built, so none.
    if (raw.trim() === '') return null;
    try { return decode<JournalEntry>(await unseal(await this.k, raw)); }
    catch (err) { throw new JournalUnreadableError(key, err); }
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
  async remove(key: string, id?: string) {
    if (id !== undefined) { const cur = await this.get(key).catch(() => undefined); if (cur && cur.id !== id) return; }
    rmSync(this.file(key), { force: true });
  }
}

