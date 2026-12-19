// The submit journal: one entry per guarded call, written BEFORE anything is proven or sent.
// It holds the candidate private state, so it is encrypted like the SDK's own store (AES-256-GCM).
import { createCipheriv, createDecipheriv, randomBytes, scryptSync, createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import { encode, decode } from './codec.ts';

export type Phase =
  | 'built'       // unproven tx built, nothing sent: safe to drop
  | 'submitting'  // tx ids known, handed to the node (it may or may not have arrived)
  | 'submitted';  // node accepted it; waiting for the block

export interface JournalEntry {
  id: string;
  contractAddress: string;
  privateStateId: string;
  circuitId: string;
  phase: Phase;
  prevHash: string;        // hash of the stored private state when the call started
  nextPrivateState: unknown; // what the store must hold if the call lands
  txIds?: string[];        // every identifier of the finalized tx, known before submit
  ttl?: string;            // ISO; after this (plus a margin) the tx can no longer land
  createdAt: string;
  updatedAt: string;
}

export interface JournalStore {
  put(e: JournalEntry): Promise<void>;
  get(id: string): Promise<JournalEntry | null>;
  list(): Promise<JournalEntry[]>;
  remove(id: string): Promise<void>;
}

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

/** One encrypted file per entry, written atomically (tmp + rename), so a crash never leaves half an entry. */
export class FileJournalStore implements JournalStore {
  private dir: string;
  private key: Buffer;
  constructor(dir: string, password: string) {
    if (!password || password.length < 12) throw new Error('journal password must be at least 12 characters');
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
    const saltFile = path.join(dir, 'salt');
    if (!existsSync(saltFile)) writeFileSync(saltFile, randomBytes(32).toString('hex'));
    this.key = scryptSync(password, Buffer.from(readFileSync(saltFile, 'utf8').trim(), 'hex'), 32);
  }
  private file(id: string) { return path.join(this.dir, `${id}.entry`); }
  async put(e: JournalEntry) {
    const tmp = this.file(e.id) + '.tmp';
    writeFileSync(tmp, JSON.stringify({ v: 1, ...seal(this.key, encode(e)) }));
    renameSync(tmp, this.file(e.id));
  }
  async get(id: string) {
    if (!existsSync(this.file(id))) return null;
    return decode<JournalEntry>(open(this.key, JSON.parse(readFileSync(this.file(id), 'utf8'))));
  }
  async list() {
    const ids = readdirSync(this.dir).filter((f) => f.endsWith('.entry')).map((f) => f.slice(0, -6));
    const out: JournalEntry[] = [];
    for (const id of ids) { const e = await this.get(id); if (e) out.push(e); }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async remove(id: string) { rmSync(this.file(id), { force: true }); }
}

export class MemoryJournalStore implements JournalStore {
  private m = new Map<string, string>();
  async put(e: JournalEntry) { this.m.set(e.id, encode(e)); }
  async get(id: string) { const s = this.m.get(id); return s ? decode<JournalEntry>(s) : null; }
  async list() { return [...this.m.values()].map((s) => decode<JournalEntry>(s)); }
  async remove(id: string) { this.m.delete(id); }
}
