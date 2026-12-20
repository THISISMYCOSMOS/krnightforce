// Browser journal: one encrypted record per (contract, private state) in IndexedDB. Every write is one readwrite
// transaction with durability 'strict' (Chrome's default is relaxed), and a call goes on only after the
// transaction completes. create() uses add(): it fails if the key exists. put/remove check the entry id inside
// the same transaction, so they are exact even across tabs.
import { encode, decode } from '../core/codec.ts';
import { deriveKey, newSalt, seal, unseal } from '../core/seal.ts';
import { type JournalEntry, type JournalStore, type JournalList, JournalUnreadableError, JournalOwnershipError } from '../core/types.ts';

const ENTRIES = 'entries'; const META = 'meta';
const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
const done = (t: IDBTransaction) => new Promise<void>((ok, bad) => { t.oncomplete = () => ok(); t.onerror = () => bad(t.error ?? new Error('transaction failed')); t.onabort = () => bad(t.error ?? new Error('transaction aborted')); });

export class IndexedDbJournalStore implements JournalStore {
  private db: Promise<IDBDatabase>;
  private k: Promise<CryptoKey>;
  constructor(dbName: string, password: string, idb: IDBFactory = (globalThis as any).indexedDB) {
    if (!idb) throw new Error('call-guard: IndexedDB is not available');
    if (!password || password.length < 12) throw new Error('journal password must be at least 12 characters');
    this.db = new Promise((ok, bad) => {
      const r = idb.open(dbName, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(ENTRIES); r.result.createObjectStore(META); };
      r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
    });
    this.k = this.db.then(async (db) => {
      // Salt: created once, inside one transaction (add fails if another tab created it first).
      const t = db.transaction(META, 'readwrite', { durability: 'strict' } as any);
      const m = t.objectStore(META);
      let salt = await req(m.get('salt')) as string | undefined;
      if (!salt) { salt = newSalt(); m.add(salt, 'salt'); }
      await done(t).catch(async () => { salt = undefined; });
      if (!salt) salt = await req(db.transaction(META).objectStore(META).get('salt')) as string;
      return deriveKey(password, salt);
    });
    this.k.catch(() => {});
  }
  private async tx(mode: IDBTransactionMode) {
    const db = await this.db;
    const t = db.transaction(ENTRIES, mode, { durability: 'strict' } as any);
    return { t, s: t.objectStore(ENTRIES) };
  }
  private async open(key: string, raw: unknown): Promise<JournalEntry | null> {
    if (raw === undefined || raw === null) return null;
    try { return decode<JournalEntry>(await unseal(await this.k, String(raw))); } catch (err) { throw new JournalUnreadableError(key, err); }
  }
  async create(e: JournalEntry) {
    const box = await seal(await this.k, encode(e));
    // readwrite transactions on one store run one at a time (also across tabs): check-then-add is exact.
    const { t, s } = await this.tx('readwrite');
    if (await req(s.getKey(e.key)) !== undefined) { t.abort(); return false; }
    s.add(box, e.key); s.put(e.id, `${e.key}#id`);
    await done(t); return true;
  }
  async put(e: JournalEntry) {
    const box = await seal(await this.k, encode(e));
    // Read the current entry's id in the same transaction. Its decryption is async, so the id is kept beside the
    // box as a plain field (the id is a random UUID: no private data).
    const { t, s } = await this.tx('readwrite');
    const cur = await req(s.get(`${e.key}#id`)) as string | undefined;
    if (cur && cur !== e.id) { t.abort(); throw new JournalOwnershipError(e.key); }
    s.put(box, e.key); s.put(e.id, `${e.key}#id`);
    await done(t);
  }
  async get(key: string) {
    const { s } = await this.tx('readonly');
    return this.open(key, await req(s.get(key)));
  }
  async list() {
    const { s } = await this.tx('readonly');
    const [keys, vals] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]);
    const out: JournalList = { entries: [], unreadable: [] };
    for (let i = 0; i < keys.length; i++) {
      const k = String(keys[i]); if (k.endsWith('#id')) continue;
      try { const e = await this.open(k, vals[i]); if (e) out.entries.push(e); } catch (err) { out.unreadable.push({ key: k, error: String((err as Error).message).slice(0, 200) }); }
    }
    out.entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return out;
  }
  async remove(key: string, id?: string) {
    const { t, s } = await this.tx('readwrite');
    if (id !== undefined) {
      const cur = await req(s.get(`${key}#id`)) as string | undefined;
      if (cur && cur !== id) { t.abort(); return; }
    }
    s.delete(key); s.delete(`${key}#id`);
    await done(t);
  }
}
