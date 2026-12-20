// Journal types shared by every store and by the guard. No node: or browser APIs.
export type Phase =
  | 'reserved'    // slot taken, nothing built yet: safe to drop once the owner is gone
  | 'built'       // unproven tx built, nothing sent: safe to drop once the owner is gone
  | 'submitting'  // tx ids and TTL known, handed to the node (it may or may not have arrived): only the chain decides
  | 'submitted';  // node accepted it: only the chain decides

export interface Owner { pid: number; host: string; run: string }

export interface JournalEntry {
  key: string;             // hash([scope,] contractAddress, privateStateId): the file name, one open call per pair (per account with scope)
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
  scope?: string;          // I27: the account the call was made for (GuardOptions.scope). Absent: an unscoped (rc3 or scope-less) entry
  createdAt: string;
  updatedAt: string;
}

/**
 * What leaves the guard about an entry (errors, events, reconcile results): a frozen copy WITHOUT nextPrivateState (I25).
 * Plaintext private state stays inside the guard and the journal; nothing a caller holds aliases journal state.
 */
export type EntryInfo = Readonly<Omit<JournalEntry, 'nextPrivateState' | 'owner' | 'txIds'> & { owner?: Readonly<Owner>; txIds?: readonly string[] }>;

/** I25: frozen, sanitized copy of an entry (tolerates partial objects, e.g. a BUSY placeholder). */
export function entryInfo(e: Partial<JournalEntry>): EntryInfo {
  const out: Record<string, unknown> = {};
  for (const k of ['key', 'id', 'contractAddress', 'privateStateId', 'circuitId', 'phase', 'prevHash', 'nextHash', 'ttl', 'network', 'scope', 'createdAt', 'updatedAt'] as const) {
    if (e[k] !== undefined) out[k] = e[k];
  }
  if (e.txIds) out.txIds = Object.freeze(e.txIds.map(String));
  if (e.owner) out.owner = Object.freeze({ pid: e.owner.pid, host: e.owner.host, run: e.owner.run });
  return Object.freeze(out) as EntryInfo;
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
  /**
   * Optional cross-process lock for one private state, held by the guard around a whole callTx / reconcile / resolve /
   * discard (I18) on top of Liveness.withLock. Returns a release function, or null at once if another live holder has it.
   * FileJournalStore implements it (lock file); IndexedDB needs none (Web Locks already span tabs).
   * The release function may carry lost(): true once the store saw the lock taken over by another process (the guard
   * then sends nothing more under it).
   */
  hold?(key: string): Promise<HoldRelease | null>;
}

/** What hold() returns: release the lock; lost() (optional) is true once the lock was seen taken over by someone else. */
export type HoldRelease = (() => Promise<void>) & { lost?: () => boolean };

export class JournalOwnershipError extends Error {
  constructor(key: string) { super(`call-guard: journal entry ${key.slice(0, 12)}… now belongs to another call; not written`); }
}


/** Who runs a call, and whether that call is still alive. Node: process id; browser: Web Locks per private state. */
export interface Liveness {
  me(): Owner;
  /** Is the call that owns a pre-submit entry still running? Called only while holding withLock(key) (browser). */
  alive(o: Owner, updatedAt: string): boolean;
  /** Run fn holding the per-private-state lock, or return BUSY at once if another live call holds it. */
  withLock<T>(key: string, fn: () => Promise<T>): Promise<T | typeof BUSY>;
}
export const BUSY = Symbol('call-guard busy');
