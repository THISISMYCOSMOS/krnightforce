// The submit journal: at most ONE entry per (contract address, private state id), written BEFORE anything is
// proven or sent. The entry's file name is a hash of that pair and is created exclusively, so two calls on the
// same private state (two processes, two concurrent calls) cannot both be open: this is what stops the
// "second save overwrites the first change" case (midnight-js #1690).
// It holds the candidate private state, so it is encrypted like the SDK's own store (AES-256-GCM).
import { createCipheriv, createDecipheriv, randomBytes, scryptSync, createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, rmSync, existsSync, openSync, writeSync, closeSync } from 'node:fs';
import path from 'node:path';
import { encode, decode } from './codec.ts';

export type Phase =
  | 'reserved'    // slot taken, nothing built yet: safe to drop once the owner is gone
  | 'built'       // unproven tx built, nothing sent: safe to drop once the owner is gone
  | 'submitting'  // tx ids and TTL known, handed to the node (it may or may not have arrived): only the chain decides
  | 'submitted';  // node accepted it: only the chain decides

export interface Owner { pid: number; host: string; run: string }

export interface JournalEntry {
  key: string;             // hash(contractAddress, privateStateId): the file name, one open call per pair
  id: string;              // this call, for logs
  contractAddress: string;
  privateStateId: string;
  circuitId: string;
  phase: Phase;
  owner: Owner;            // who is running the call; only matters before submit
  prevHash?: string;       // hash of the stored private state when the call started
  nextHash?: string;       // hash of nextPrivateState (lets reconcile see "already saved")
  nextPrivateState?: unknown; // what the store must hold if the call lands
  txIds?: string[];        // every identifier of the finalized tx, known before submit
  ttl?: string;            // ISO; once CHAIN time passes it (plus a margin) the tx can no longer land
  network?: string;        // genesis hash of the network the call was made on
  createdAt: string;
  updatedAt: string;
}

export class JournalUnreadableError extends Error {
  key: string;
  constructor(key: string, cause: unknown) {
    super(`call-guard: journal entry ${key.slice(0, 12)}… cannot be read (wrong password or damaged file): ${String((cause as Error)?.message ?? cause).slice(0, 120)}. Calls on this private state are blocked until it is fixed or removed with discard().`);
    this.key = key;
  }
}

export interface JournalList { entries: JournalEntry[]; unreadable: { key: string; error: string }[] }

export interface JournalStore {
  /** Write e only if no entry with e.key exists. Atomic. Returns false if one exists. */
  create(e: JournalEntry): Promise<boolean>;
  /** Overwrite the entry with e.key, only if the stored entry is this call (same id). Throws JournalOwnershipError otherwise. */
  put(e: JournalEntry): Promise<void>;
  /** null if none. Throws JournalUnreadableError if it exists but cannot be read. */
  get(key: string): Promise<JournalEntry | null>;
  /** Every entry; unreadable ones are reported, never thrown, so one bad file does not block other contracts. */
  list(): Promise<JournalList>;
  /** Remove the entry. With id: only if the stored entry is that call (a late reconcile must not delete a newer call). */
  remove(key: string, id?: string): Promise<void>;
}

export class JournalOwnershipError extends Error {
  constructor(key: string) { super(`call-guard: journal entry ${key.slice(0, 12)}… now belongs to another call; not written`); }
}

export const keyOf = (contractAddress: string, privateStateId: string): string =>
  createHash('sha256').update(`${contractAddress}\u0000${privateStateId}`).digest('hex');

export const stateHash = (s: unknown): string =>
  createHash('sha256').update(s === null || s === undefined ? 'null' : encode(s)).digest('hex');

function seal(key: Buffer, plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return { iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex'), data: data.toString('base64') };
}
function open(key: Buffer, box: { iv: string; tag: string; data: string }): string {
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'hex'));
  d.setAuthTag(Buffer.from(box.tag, 'hex'));
  return Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8');
}

/** One encrypted file per (contract, private state). create() uses O_EXCL; put() writes tmp + rename. */
export class FileJournalStore implements JournalStore {
  private dir: string;
  private k: Buffer;
  constructor(dir: string, password: string) {
    if (!password || password.length < 12) throw new Error('journal password must be at least 12 characters');
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
    const saltFile = path.join(dir, 'salt');
    if (!existsSync(saltFile)) writeFileSync(saltFile, randomBytes(32).toString('hex'));
    this.k = scryptSync(password, Buffer.from(readFileSync(saltFile, 'utf8').trim(), 'hex'), 32);
  }
  private file(key: string) { return path.join(this.dir, `${key}.entry`); }
  private box(e: JournalEntry) { return JSON.stringify({ v: 2, ...seal(this.k, encode(e)) }); }
  async create(e: JournalEntry) {
    let fd: number;
    try { fd = openSync(this.file(e.key), 'wx'); } catch (err: any) { if (err?.code === 'EEXIST') return false; throw err; }
    try { writeSync(fd, this.box(e)); } finally { closeSync(fd); }
    return true;
  }
  async put(e: JournalEntry) {
    const cur = await this.get(e.key).catch(() => undefined);
    if (cur && cur.id !== e.id) throw new JournalOwnershipError(e.key);
    const tmp = `${this.file(e.key)}.${process.pid}.tmp`;
    writeFileSync(tmp, this.box(e));
    renameSync(tmp, this.file(e.key));
  }
  async get(key: string) {
    let raw: string;
    try { raw = readFileSync(this.file(key), 'utf8'); } catch (err: any) { if (err?.code === 'ENOENT') return null; throw err; }
    // An empty file is a create() cut between open and write (a crash in that instant): nothing was built, so none.
    if (raw.trim() === '') return null;
    try { return decode<JournalEntry>(open(this.k, JSON.parse(raw))); }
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

export class MemoryJournalStore implements JournalStore {
  m = new Map<string, string>();
  async create(e: JournalEntry) { if (this.m.has(e.key)) return false; this.m.set(e.key, encode(e)); return true; }
  async put(e: JournalEntry) {
    const cur = await this.get(e.key).catch(() => undefined);
    if (cur && cur.id !== e.id) throw new JournalOwnershipError(e.key);
    this.m.set(e.key, encode(e));
  }
  async get(key: string) {
    const s = this.m.get(key); if (s === undefined) return null;
    try { return decode<JournalEntry>(s); } catch (err) { throw new JournalUnreadableError(key, err); }
  }
  async list() {
    const out: JournalList = { entries: [], unreadable: [] };
    for (const key of this.m.keys()) {
      try { const e = await this.get(key); if (e) out.entries.push(e); } catch (err) { out.unreadable.push({ key, error: String((err as Error).message) }); }
    }
    return out;
  }
  async remove(key: string, id?: string) {
    if (id !== undefined) { const cur = await this.get(key).catch(() => undefined); if (cur && cur.id !== id) return; }
    this.m.delete(key);
  }
}
