// call-guard: keeps one contract call whole, from build to proof to submit to block to private-state save.
// "If the chain moved, the device follows." A journal entry is written before proving; a call cut off after
// submit (tab closed, process died, network dropped, user gave up waiting) is settled later from the chain.
//
// Exception rules (DESIGN.md):
//  1. Never drop unless the chain proves it can't land: not handed to the node, recorded as FailEntirely,
//     refused by the node as invalid, or CHAIN time past the tx TTL (+ margin). Never by a local timer.
//  2. If the chain can't be asked, don't decide (offline): keep the entry, retry later.
//  3. Never overwrite a private state that changed since the call began (conflict): keep, let the developer decide.
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { type JournalEntry, type JournalStore, type Owner, keyOf, stateHash, JournalUnreadableError } from './journal.ts';
import { InflightRegistry, nullifiersOf, type Conflict } from './inflight.ts';

export type Outcome =
  | 'stored'       // landed SucceedEntirely: new private state saved
  | 'dropped'      // can never land (or failed entirely): private state unchanged
  | 'pending'      // not seen yet, chain time before TTL: wait
  | 'offline'      // the chain could not be asked (indexer unreachable or erroring): wait
  | 'undecidable'  // landed partly (FailFallible): the developer decides with resolve()
  | 'conflict'     // landed, but the stored private state changed meanwhile: the developer decides with resolve()
  | 'busy'         // another live call (process) owns this private state
  | 'unreadable';  // entry cannot be decrypted: discard() or fix the password

export type GuardEvent =
  | { kind: 'journal'; entry: JournalEntry }
  | { kind: 'submitted'; entry: JournalEntry }
  | { kind: 'settled'; entry: JournalEntry | { key: string }; outcome: Outcome; detail: string; ms: number; windowMs?: number }
  | { kind: 'resolved'; key: string; action: string };

export class PendingCallError extends Error {
  entry: JournalEntry;
  constructor(entry: JournalEntry, why: string) {
    super(`call-guard: ${why} ("${entry.circuitId}", journal ${entry.id.slice(0, 8)}, phase ${entry.phase}).`);
    this.entry = entry;
  }
}
/** The call was submitted but its private state is not stored (yet). outcome says why; the entry is kept unless dropped. */
export class CallNotStoredError extends Error {
  entry: JournalEntry; outcome: Outcome; detail: string; retryAfterMs?: number;
  constructor(entry: JournalEntry, outcome: Outcome, detail: string, retryAfterMs?: number) {
    super(`call-guard: ${outcome}: ${detail}`);
    Object.assign(this, { entry, outcome, detail, retryAfterMs });
  }
}
export class CoinConflictError extends Error {
  conflicts: Conflict[];
  constructor(conflicts: Conflict[]) {
    const c = conflicts[0];
    super(`call-guard: this transaction spends the same ${c.dust.length ? 'DUST' : 'shielded'} coin as "${c.other.label}" (pid ${c.other.pid}). Only one can land; not submitted.`);
    this.conflicts = conflicts;
  }
}

/** What call-guard needs from midnight-js. Injected in tests; loaded lazily otherwise. */
export interface Sdk {
  createUnprovenCallTx(providers: any, options: any): Promise<any>;
  submitTxAsync(providers: any, options: any): Promise<string>;
  inspect(finalized: any): { txIds: string[]; ttl?: number; zswap: string[]; dust: string[] };
}

export interface GuardOptions {
  journal: JournalStore;
  /** Indexer GraphQL URL: chain time comes from its latest block. Required unless chainTime is given. */
  indexerUri?: string;
  /** Chain time source (tests, or a custom one). Must throw if the chain can't be asked. */
  chainTime?: () => Promise<Date>;
  /** After the tx TTL, chain time must pass this margin before "not found" means "will never land". Default 120 s. */
  ttlMarginMs?: number;
  /** How long callTx waits for the block after submit before throwing CallNotStoredError('pending'). Default 120 s. */
  waitMs?: number;
  /** How long reconcile looks for each tx on the indexer. Default 10 s. */
  lookupMs?: number;
  /** A pre-submit entry older than this is treated as abandoned whoever owns it. Default 30 min. */
  maxBuildMs?: number;
  /** Side check: refuse a tx that spends a coin another in-flight tx of this machine spends. Default off. */
  coinCheck?: boolean | InflightRegistry;
  onEvent?: (e: GuardEvent) => void;
  sdk?: Sdk;
}

const HOST = hostname();
const RUN = randomUUID(); // tells a restarted process (same pid, e.g. pid 1 in a container) from the old one

/** Is the call that owns a pre-submit entry still running? */
export function ownerAlive(o: Owner, updatedAt: string, maxBuildMs: number, now = Date.now()): boolean {
  if (now - new Date(updatedAt).getTime() > maxBuildMs) return false;
  if (o.host !== HOST) return true; // can't see that machine: wait for maxBuildMs
  if (o.pid === process.pid) return o.run === RUN;
  try { process.kill(o.pid, 0); return true; } catch (e: any) { return e?.code === 'EPERM'; }
}

const isWatchTimeout = (e: any) => e?.name === 'WatchTimeoutError' || /WatchTimeout/i.test(String(e?.code ?? '')) || /WatchTimeoutError/.test(String(e?.message ?? ''));
/** The node said the tx is invalid: it was not accepted and never will be. Transport errors are NOT this. */
export const isNodeRejection = (e: any) => /Invalid Transaction|\b1010\b/i.test(String(e?.message ?? e)) && !/ECONN|ETIMEDOUT|socket|network/i.test(String(e?.message ?? e));
const statusOf = (rec: any): string => String(rec?.status ?? rec?.public?.status ?? '');

async function loadSdk(): Promise<Sdk> {
  const c: any = await import('@midnightntwrk/midnight-js-contracts');
  const { Transaction }: any = await import('@midnightntwrk/ledger-v9');
  return {
    createUnprovenCallTx: c.createUnprovenCallTx,
    submitTxAsync: c.submitTxAsync,
    inspect(finalized: any) {
      const tx = finalized.deserialize({ v9: Transaction });
      const ttls = [...tx.intents.values()].map((i: any) => i.ttl.getTime());
      return { txIds: [...tx.identifiers()].map(String), ttl: ttls.length ? Math.min(...ttls) : undefined, ...nullifiersOf(tx) };
    },
  };
}

export function indexerChainTime(uri: string, timeoutMs = 10_000) {
  return async () => {
    const r = await fetch(uri, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: '{ block { height timestamp } }' }), signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) throw new Error(`indexer HTTP ${r.status}`);
    const ts = (await r.json())?.data?.block?.timestamp;
    if (typeof ts !== 'number') throw new Error('indexer returned no block timestamp');
    return new Date(ts < 1e12 ? ts * 1000 : ts);
  };
}

type Providers = any; type CallOptions = any;

export function createCallGuard(providers: Providers, opts: GuardOptions) {
  const journal = opts.journal;
  const margin = opts.ttlMarginMs ?? 120_000;
  const waitMs = opts.waitMs ?? 120_000;
  const lookupMs = opts.lookupMs ?? 10_000;
  const maxBuildMs = opts.maxBuildMs ?? 30 * 60_000;
  if (!opts.chainTime && !opts.indexerUri) throw new Error('call-guard: give indexerUri (chain time decides when a missing tx can be dropped; a local clock is never used)');
  const chainTime = opts.chainTime ?? indexerChainTime(opts.indexerUri!, lookupMs);
  const registry = !opts.coinCheck ? null : opts.coinCheck instanceof InflightRegistry ? opts.coinCheck : new InflightRegistry();
  let sdk: Sdk | undefined = opts.sdk;
  const emit = (e: GuardEvent) => { try { opts.onEvent?.(e); } catch { /* a UI handler must not break the call */ } };
  const ps = (addr: string) => providers.privateStateProvider.forContract ? providers.privateStateProvider.forContract(addr) : providers.privateStateProvider;
  const iso = () => new Date().toISOString();

  async function update(e: JournalEntry, patch: Partial<JournalEntry>) {
    Object.assign(e, patch, { updatedAt: iso() });
    await journal.put(e);
  }

  /** Decide one entry from the chain. Never throws for chain trouble: that is 'offline'. */
  async function settle(e: JournalEntry, lookFor = lookupMs): Promise<{ outcome: Outcome; detail: string; record?: any; retryAfterMs?: number }> {
    if (e.phase === 'reserved' || e.phase === 'built') {
      if (ownerAlive(e.owner, e.updatedAt, maxBuildMs)) return { outcome: 'busy', detail: 'another call on this private state is still being built' };
      await journal.remove(e.key);
      return { outcome: 'dropped', detail: 'never handed to the node' };
    }
    if (!e.txIds?.length || !e.ttl) return { outcome: 'undecidable', detail: 'submitted without tx ids or TTL: cannot be decided from the chain' };
    // Chain time FIRST: if the chain was already past the TTL before we looked, a miss below is final.
    let t: Date;
    try { t = await chainTime(); } catch (err) { return { outcome: 'offline', detail: `cannot read chain time: ${String((err as Error)?.message ?? err).slice(0, 100)}` }; }
    for (const id of e.txIds) {
      let rec: any;
      // Own bound as well: on Preview, watchForTxData({ timeout }) for a tx that has not landed did not return (12/19, PR 38).
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        rec = await Promise.race([
          providers.publicDataProvider.watchForTxData(id, { timeout: lookFor }),
          new Promise<never>((_r, rej) => { timer = setTimeout(() => rej(Object.assign(new Error('WatchTimeoutError (call-guard bound)'), { name: 'WatchTimeoutError' })), lookFor + 2000); }),
        ]).finally(() => clearTimeout(timer));
      }
      catch (err) {
        if (isWatchTimeout(err)) continue;
        return { outcome: 'offline', detail: `indexer error: ${String((err as Error)?.message ?? err).slice(0, 100)}` };
      }
      const status = statusOf(rec);
      const at = `block ${rec.blockHeight ?? '?'}`;
      if (status === 'FailEntirely') { await journal.remove(e.key); return { outcome: 'dropped', detail: `landed in ${at} as FailEntirely: nothing changed`, record: rec }; }
      if (status !== 'SucceedEntirely') return { outcome: 'undecidable', detail: `landed in ${at} as ${status}: part of the call may be on chain; decide with resolve()`, record: rec };
      const h = stateHash(await ps(e.contractAddress).get(e.privateStateId));
      if (h === e.nextHash) { await journal.remove(e.key); return { outcome: 'stored', detail: `landed in ${at}; already saved`, record: rec }; }
      if (h !== e.prevHash) return { outcome: 'conflict', detail: `landed in ${at}, but the stored private state changed since the call began: not overwritten; decide with resolve()`, record: rec };
      await ps(e.contractAddress).set(e.privateStateId, e.nextPrivateState);
      await journal.remove(e.key);
      return { outcome: 'stored', detail: `landed in ${at}; saved`, record: rec };
    }
    const deadline = new Date(e.ttl).getTime() + margin;
    if (t.getTime() > deadline) { await journal.remove(e.key); return { outcome: 'dropped', detail: `not on chain and chain time ${t.toISOString()} is past its TTL ${e.ttl} (+${margin / 1000} s): it can no longer land` }; }
    return { outcome: 'pending', detail: `not on chain yet; it can still land until ${e.ttl} (chain time ${t.toISOString()})`, retryAfterMs: deadline - t.getTime() };
  }

  /** Same options as midnight-js submitCallTx (privateStateId required). Returns the finalized record once the new private state is stored. */
  async function callTx(options: CallOptions) {
    const { contractAddress, privateStateId, circuitId } = options;
    if (!privateStateId) throw new Error('call-guard: callTx needs privateStateId (calls without private state need no guard)');
    sdk ??= await loadSdk();
    const key = keyOf(contractAddress, privateStateId);
    const entry: JournalEntry = {
      key, id: randomUUID(), contractAddress, privateStateId, circuitId, phase: 'reserved',
      owner: { pid: process.pid, host: HOST, run: RUN }, createdAt: iso(), updatedAt: iso(),
    };
    // 1. Take the slot. One open call per private state, across processes.
    for (let attempt = 0; !(await journal.create(entry)); attempt++) {
      const other = await journal.get(key); // throws JournalUnreadableError: blocked until fixed or discarded
      if (!other) { await journal.remove(key); continue; } // empty leftover of a crash inside create()
      if (attempt === 0 && (other.phase === 'reserved' || other.phase === 'built') && !ownerAlive(other.owner, other.updatedAt, maxBuildMs)) { await journal.remove(key); continue; }
      throw new PendingCallError(other, other.phase === 'reserved' || other.phase === 'built'
        ? 'another call on this private state is in progress (other tab, process or a concurrent call)'
        : 'an earlier call on this private state was submitted and is not settled yet; run reconcile()');
    }

    let rejected = false;
    const t0 = performance.now(); let tSubmit = 0;
    try {
      // 2. Build, journal the candidate state BEFORE proving.
      const prev = await ps(contractAddress).get(privateStateId);
      const unproven = await sdk.createUnprovenCallTx(providers, options);
      const next = unproven.private.nextPrivateState;
      await update(entry, { phase: 'built', prevHash: stateHash(prev), nextHash: stateHash(next), nextPrivateState: next });
      emit({ kind: 'journal', entry });

      // 3. Wrap only this call's submit: learn tx ids and TTL before the bytes leave.
      const inner = providers.midnightProvider;
      const midnightProvider = Object.create(inner);
      midnightProvider.submitTx = async (finalized: any) => {
        const info = sdk!.inspect(finalized);
        if (!info.ttl) throw new Error('call-guard: transaction has no TTL, so a missing tx could never be dropped safely; not submitted');
        if (registry) {
          const conflicts = await registry.claim({ label: entry.id, pid: process.pid, at: Date.now(), ttl: info.ttl, zswap: info.zswap, dust: info.dust });
          if (conflicts.length) throw new CoinConflictError(conflicts);
        }
        await update(entry, { phase: 'submitting', txIds: info.txIds, ttl: new Date(info.ttl).toISOString() });
        let id: unknown;
        try { id = await inner.submitTx.call(inner, finalized); }
        catch (err) { if (isNodeRejection(err)) rejected = true; throw err; }
        tSubmit = performance.now();
        await update(entry, { phase: 'submitted', txIds: entry.txIds!.includes(String(id)) ? entry.txIds : [String(id), ...entry.txIds!] });
        emit({ kind: 'submitted', entry });
        return id;
      };
      await sdk.submitTxAsync({ ...providers, midnightProvider }, { unprovenTx: unproven.private.unprovenTx, circuitId });
    } catch (err) {
      // Not handed over, or refused by the node as invalid: nothing can land. Otherwise keep it for the chain to decide.
      await registry?.release(entry.id).catch(() => {});
      if (entry.phase === 'reserved' || entry.phase === 'built' || rejected) { await journal.remove(key).catch(() => {}); throw err; }
      // Handed over but the submit call failed (transport error): it may still land. Ask the chain once, briefly.
      const r = await settle(entry, lookupMs);
      emit({ kind: 'settled', entry, outcome: r.outcome, detail: `${r.detail} (submit reported: ${String((err as Error)?.message ?? err).slice(0, 80)})`, ms: performance.now() - t0 });
      if (r.outcome === 'stored') return r.record;
      throw new CallNotStoredError(entry, r.outcome, r.detail, r.retryAfterMs);
    }

    // 4. Wait for the block, bounded (the SDK waits forever). Then settle exactly as reconcile would.
    try {
      const r = await settle(entry, waitMs);
      emit({ kind: 'settled', entry, outcome: r.outcome, detail: r.detail, ms: performance.now() - t0, windowMs: tSubmit ? performance.now() - tSubmit : undefined });
      if (r.outcome === 'stored') return r.record;
      throw new CallNotStoredError(entry, r.outcome, r.detail, r.retryAfterMs);
    } finally {
      await registry?.release(entry.id).catch(() => {});
    }
  }

  /** Settle every journaled call. Call it on startup and when the network comes back. */
  async function reconcile() {
    const { entries, unreadable } = await journal.list();
    const out: { key: string; entry?: JournalEntry; outcome: Outcome; detail: string; ms: number; retryAfterMs?: number }[] = [];
    for (const u of unreadable) {
      out.push({ key: u.key, outcome: 'unreadable', detail: u.error, ms: 0 });
      emit({ kind: 'settled', entry: { key: u.key }, outcome: 'unreadable', detail: u.error, ms: 0 });
    }
    for (const e of entries) {
      const t = performance.now();
      const r = await settle(e);
      const ms = performance.now() - t;
      emit({ kind: 'settled', entry: e, outcome: r.outcome, detail: r.detail, ms });
      out.push({ key: e.key, entry: e, outcome: r.outcome, detail: r.detail, ms, retryAfterMs: r.retryAfterMs });
    }
    return out;
  }

  /**
   * The developer's decision for an 'undecidable' or 'conflict' entry (or any entry they choose to close):
   * 'store' saves the journaled next state, 'drop' keeps the stored one, { set } stores a merged state.
   * Only for SUBMITTED entries the chain already answered; it never runs on its own.
   */
  async function resolve(key: string, action: 'store' | 'drop' | { set: unknown }) {
    const e = await journal.get(key);
    if (!e) throw new Error(`call-guard: no journal entry ${key.slice(0, 12)}…`);
    if (action === 'store') await ps(e.contractAddress).set(e.privateStateId, e.nextPrivateState);
    else if (typeof action === 'object') await ps(e.contractAddress).set(e.privateStateId, action.set);
    await journal.remove(key);
    emit({ kind: 'resolved', key, action: typeof action === 'string' ? action : 'set' });
  }

  /** Remove an unreadable entry (wrong password, damaged file). Its candidate state is lost; the stored state is kept. */
  async function discard(key: string) {
    try { await journal.get(key); throw new Error('call-guard: entry is readable; use resolve()'); }
    catch (err) { if (!(err instanceof JournalUnreadableError)) throw err; }
    await journal.remove(key);
    emit({ kind: 'resolved', key, action: 'discard' });
  }

  /** Read-only: what is journaled right now. */
  const pending = () => journal.list();

  return { callTx, reconcile, resolve, discard, pending, settle };
}
