// call-guard: keeps one contract call whole, from build to proof to submit to block to private-state save.
// "If the chain moved, the device follows." A journal entry is written before proving; a call cut off after
// submit (tab closed, process died, network dropped, user gave up waiting) is settled later from the chain.
//
// The decisions themselves live in core/decide.ts (pure); this file gathers observations and carries out actions.
// No node: or browser APIs here: the Node (index.ts) and browser (browser.ts) entry points inject journal and liveness.
import { type JournalEntry, type JournalStore, type Liveness, type EntryInfo, entryInfo, JournalUnreadableError, BUSY } from './core/types.ts';
import { keyOf, stateHash } from './core/hash.ts';
import { assertJournalable, JournalValueError } from './core/codec.ts';
import { nullifiersOf } from './core/nullifiers.ts';
import { decide, isPreSubmit, validTtl, otherScope, type Outcome, type Observation, type ChainAnswer } from './core/decide.ts';
import { indexerChain, type ChainReader } from './chain/indexer.ts';
import { InvariantError, invariant, checkTransition, checkSubmittable, checkDecision, normTxId, stuckReason } from './core/invariants.ts';
export { InvariantError } from './core/invariants.ts';
export { JournalValueError, assertJournalable } from './core/codec.ts';
export type { Outcome } from './core/decide.ts';

// I25: every entry handed out (events, errors, reconcile results) is a frozen copy without nextPrivateState (entryInfo).
export type GuardEvent =
  | { kind: 'journal'; entry: EntryInfo }
  | { kind: 'submitted'; entry: EntryInfo }
  | { kind: 'settled'; entry: EntryInfo | { key: string }; outcome: Outcome; detail: string; ms: number; windowMs?: number }
  | { kind: 'resolved'; key: string; action: string; entry?: EntryInfo; detail?: string };

/** discard(key, { force: true, reason }): the human escape for an entry the chain can never settle (I21). */
export interface DiscardOptions {
  force?: boolean; reason?: string;
  /** I27: discard(key, { force: true, reason, allowOtherScope: true }) is the only way to remove another account's entry here. */
  allowOtherScope?: boolean;
}
/** What discard() removed; the same record is emitted as a 'resolved' event. */
export interface DiscardRecord { key: string; action: 'discard' | 'force-discard'; entry?: EntryInfo; detail: string }

export class PendingCallError extends Error {
  entry: EntryInfo;
  constructor(entry: Partial<JournalEntry> | EntryInfo, why: string) {
    const info = entryInfo(entry as Partial<JournalEntry>);
    super(`call-guard: ${why} ("${info.circuitId}", journal ${String(info.id).slice(0, 8)}, phase ${info.phase}).`);
    this.entry = info;
  }
}
/** The call was submitted but its private state is not stored (yet). outcome says why; the entry is kept unless dropped. */
export class CallNotStoredError extends Error {
  entry!: EntryInfo; outcome!: Outcome; detail!: string; retryAfterMs?: number;
  constructor(entry: Partial<JournalEntry> | EntryInfo, outcome: Outcome, detail: string, retryAfterMs?: number) {
    super(`call-guard: ${outcome}: ${detail}`);
    Object.assign(this, { entry: entryInfo(entry as Partial<JournalEntry>), outcome, detail, retryAfterMs });
  }
}
export interface Conflict { other: { label: string; pid: number }; zswap: string[]; dust: string[] }
/** Side check registry (Node: InflightRegistry). */
export interface CoinRegistry {
  claim(r: { label: string; pid: number; at: number; ttl: number; zswap: string[]; dust: string[] }): Promise<Conflict[]>;
  release(label: string): Promise<void>;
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
  /** Indexer GraphQL URL (v4). Chain time and tx results come from it. Required unless chain is given. */
  indexerUri?: string;
  /** Chain reader (tests, or a custom one). observe() must throw when it gets no explicit answer. */
  chain?: ChainReader;
  /** How often callTx asks the chain while waiting for the block. Default 1 s (as the SDK). */
  pollMs?: number;
  /** After the tx TTL, chain time must pass this margin before "not found" means "will never land". Default 120 s. */
  ttlMarginMs?: number;
  /** How long callTx waits for the block after submit before throwing CallNotStoredError('pending'). Default 120 s. */
  waitMs?: number;
  /** Timeout of one indexer request. Default 10 s. */
  lookupMs?: number;
  /** A pre-submit entry older than this is treated as abandoned whoever owns it. Default 30 min. */
  maxBuildMs?: number;
  /**
   * Delete at once when the node refuses the tx (1010 / Invalid Transaction) or the chain records it FailEntirely.
   * Default false: such entries are kept and settled from the chain (dropped once chain time passes TTL + margin),
   * because FailEntirely leaves no replay protection (the same bytes can still land) and a wallet that retries
   * internally can report 1010 for a tx that already landed. Only if your wallet never retries and you accept the
   * replay premise.
   */
  fastDrop?: boolean;
  /** Side check: refuse a tx that spends a coin another in-flight tx spends. Default off. Node entry accepts true. */
  coinCheck?: false | CoinRegistry;
  /** Who owns an entry and whether it is alive. Given by the entry point (Node: processes, browser: Web Locks). */
  liveness: Liveness;
  onEvent?: (e: GuardEvent) => void;
  sdk?: Sdk;
  /**
   * I27: the account this guard works for. Recommended: walletProvider.getCoinPublicKey() (the value midnight-js uses
   * as the private-state store's accountId), or your own account id. Not secret (it is in events and pending()).
   * When set, it is written into every entry and mixed into the journal key; an entry written for another scope is
   * 'foreign' (kept, never saved into this account's store or deleted), and resolve()/discard() refuse it
   * (only discard({ force: true, reason, allowOtherScope: true }) goes on, under its own rules). Entries without a scope (rc3 and earlier, or a guard without scope)
   * are settled as before. Pass it whenever one journal store can see more than one account; once passed, keep passing it.
   */
  scope?: string;
}

/** The node said the tx is invalid: it was not accepted and never will be. Transport errors are NOT this. */
export const isNodeRejection = (e: any) => /Invalid Transaction|\b1010\b/i.test(String(e?.message ?? e)) && !/ECONN|ETIMEDOUT|socket|network/i.test(String(e?.message ?? e));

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

type Providers = any; type CallOptions = any;

export function createGuardCore(providers: Providers, opts: GuardOptions) {
  const journal = opts.journal;
  const margin = opts.ttlMarginMs ?? 120_000;
  const waitMs = opts.waitMs ?? 120_000;
  const lookupMs = opts.lookupMs ?? 10_000;
  const pollMs = opts.pollMs ?? 1_000;
  const fastDrop = opts.fastDrop ?? false;
  const scope = opts.scope;
  if (scope !== undefined && (typeof scope !== 'string' || !scope)) throw new Error('call-guard: scope must be a non-empty string (e.g. walletProvider.getCoinPublicKey())');
  if (!opts.chain && !opts.indexerUri) throw new Error('call-guard: give indexerUri (the chain decides when a missing tx can be dropped; a local clock is never used)');
  const chain: ChainReader = opts.chain ?? indexerChain(opts.indexerUri!, lookupMs);
  const registry = opts.coinCheck || null;
  const live = opts.liveness;
  if (!live) throw new Error('call-guard: liveness missing (import createCallGuard from the package entry point)');
  // I18: the liveness lock (in-process / Web Locks) and, if the journal has one, its cross-process lock (FileJournalStore).
  // fn gets held(): false once the journal saw its cross-process lock taken over (callTx then sends nothing).
  const withLock = <T>(key: string, fn: (held: () => boolean) => Promise<T>): Promise<T | typeof BUSY> => live.withLock(key, async () => {
    const release = journal.hold ? await journal.hold(key) : null;
    if (journal.hold && !release) return BUSY;
    try { return await fn(() => !release?.lost?.()); } finally { await release?.(); }
  });
  let sdk: Sdk | undefined = opts.sdk;
  const emit = (e: GuardEvent) => { try { opts.onEvent?.(e); } catch { /* a UI handler must not break the call */ } };
  const ps = (addr: string) => providers.privateStateProvider.forContract ? providers.privateStateProvider.forContract(addr) : providers.privateStateProvider;
  const iso = () => new Date().toISOString();

  /** Rewrite the entry. The in-memory entry changes only after the write succeeded, so it never claims more than the journal holds (I19). */
  async function update(e: JournalEntry, patch: Partial<JournalEntry>) {
    const next = { ...e, ...patch, updatedAt: iso() };
    checkTransition(e, next);
    await journal.put(next);
    Object.assign(e, next);
  }

  const why = (err: unknown) => String((err as Error)?.message ?? err).slice(0, 120);

  /**
   * One look at the chain for this entry. Never throws: no answer is { ok: false }.
   * The network comes from the same indexer request as the lookups (I14): a cached or separately read genesis could
   * belong to another network than the answer.
   */
  async function look(e: JournalEntry): Promise<Extract<Observation, { pre: false }>['chain']> {
    try {
      const answer = await chain.observe(e.txIds!);
      if (e.network && !answer.network) return { ok: false, why: 'the chain reader gave no network (genesis hash) with its answer' };
      return { ok: true, answer, network: answer.network };
    } catch (err) { return { ok: false, why: why(err) }; }
  }

  /**
   * Read-only per-call detail (Fable triage fix 4): which segments succeeded and which entry points the tx called, as
   * the indexer reports them. Appended to the detail text only; decide() never sees it (no automatic save or drop).
   */
  function callInfo(found: ChainAnswer['found'] | undefined): string {
    // Never throws (Fable F4 recommendation 2): a custom ChainReader may give any shape. Malformed segments / calls are
    // left out; the decision and the save are already done when this runs, and a throw here would report them 'offline'.
    try {
      if (!found || typeof found !== 'object') return '';
      const f = found as { segments?: unknown; calls?: unknown };
      const segs = Array.isArray(f.segments) ? f.segments.filter((g: any) => g && typeof g === 'object' && (typeof g.id === 'number' || typeof g.id === 'string') && typeof g.success === 'boolean') : [];
      const cls = Array.isArray(f.calls) ? f.calls.filter((c: any) => c && typeof c === 'object' && typeof c.address === 'string' && c.address) : [];
      const seg = segs.length ? `segments ${segs.map((g: any) => `${String(g.id).slice(0, 8)} ${g.success ? 'ok' : 'failed'}`).join(', ')}` : '';
      const calls = cls.length ? `calls ${cls.map((c: any) => `${c.address.length > 16 ? `${c.address.slice(0, 12)}…` : c.address}${typeof c.entryPoint === 'string' && c.entryPoint ? `:${c.entryPoint.slice(0, 40)}` : ` (${typeof c.kind === 'string' ? c.kind.slice(0, 40) : 'ContractAction'})`}`).join(', ')}` : '';
      const parts = [seg, calls].filter(Boolean);
      return parts.length ? ` [indexer: ${parts.join('; ')}]` : '';
    } catch { return ''; }
  }

  /** Decide one entry and carry out the decision. ans: a chain answer already in hand (callTx's wait loop). */
  async function settle(e: JournalEntry, ans?: Extract<Observation, { pre: false }>['chain']): Promise<{ outcome: Outcome; detail: string; found?: ChainAnswer['found']; retryAfterMs?: number }> {
    let o: Observation;
    let outOfRange: JournalValueError | undefined;
    const other = otherScope(e, scope); // I27: another account's entry is neither looked up nor compared with this account's store
    if (isPreSubmit(e)) o = { pre: true, ownerAlive: live.alive(e.owner, e.updatedAt), scope };
    else {
      const c = other ? { ok: false as const, why: 'entry of another account' } : !e.txIds?.length || !validTtl(e.ttl) ? { ok: false as const, why: 'no tx ids or no valid TTL' } : ans ?? await look(e);
      let storedHash: string | undefined;
      if (c.ok && c.answer.found?.status === 'SucceedEntirely') {
        const stored = await ps(e.contractAddress).get(e.privateStateId);
        // I26: a stored state outside the journalable range can't be compared by hash (a Map hashes as {}). It can't
        // be the journaled prev or next (both are in range), so it is marked as "changed": decide() gives 'conflict'
        // (nothing written, entry kept, resolve() decides). Never 'already saved', never a save over it.
        try { assertJournalable(stored, 'stored private state'); storedHash = stateHash(stored); }
        catch (err) { if (!(err instanceof JournalValueError)) throw err; outOfRange = err; storedHash = `out-of-range:${err.path}`; }
      }
      o = { pre: false, chain: c, storedHash, scope };
    }
    let d = decide(e, o, margin, fastDrop);
    checkDecision(e, o, d, margin, fastDrop);
    if (outOfRange && d.outcome === 'conflict') d = { ...d, detail: `${d.detail.split(',')[0]}, but the stored private state holds ${outOfRange.kind} at ${outOfRange.path}, which cannot be compared (I26): not overwritten, entry kept; decide with resolve()` };
    if (d.action === 'save') {
      await ps(e.contractAddress).set(e.privateStateId, e.nextPrivateState);
      invariant(stateHash(await ps(e.contractAddress).get(e.privateStateId)) === e.nextHash, 'I5', 'private state not saved, journal entry kept');
    }
    if (d.action !== 'none') await journal.remove(e.key, e.id);
    const found = !o.pre && o.chain.ok ? o.chain.answer.found : undefined;
    return { outcome: d.outcome, detail: d.detail + callInfo(found), retryAfterMs: d.retryAfterMs, found };
  }

  /** callTx after submit: ask the chain every pollMs until the tx shows up or waitMs passes (the SDK waits forever). */
  async function waitLanding(e: JournalEntry) {
    const end = performance.now() + waitMs;
    let last = await look(e);
    while (!(last.ok && last.answer.found) && performance.now() + pollMs < end) {
      await new Promise((r) => setTimeout(r, pollMs));
      const next = await look(e);
      if (next.ok || !last.ok) last = next; // keep the latest explicit answer over a later failure
    }
    return settle(e, last);
  }

  /** Same options as midnight-js submitCallTx (privateStateId required). Returns { txId, status, blockHeight } once the new private state is stored. */
  async function callTx(options: CallOptions) {
    const { contractAddress, privateStateId } = options;
    if (!privateStateId) throw new Error('call-guard: callTx needs privateStateId (calls without private state need no guard)');
    const key = keyOf(contractAddress, privateStateId, scope);
    const r = await withLock(key, (held) => callTxLocked(options, key, held));
    if (r === BUSY) {
      const other = await journal.get(key).catch(() => null);
      throw new PendingCallError(other ?? ({ id: '--------', circuitId: '?', phase: 'reserved' } as JournalEntry), 'another call or reconcile on this private state is running (this process, another process or another tab)');
    }
    return r;
  }

  async function callTxLocked(options: CallOptions, key: string, held: () => boolean = () => true) {
    const { contractAddress, privateStateId, circuitId } = options;
    sdk ??= await loadSdk();
    const network = await chain.genesis(); // before anything is reserved: no indexer, no call
    const entry: JournalEntry = {
      key, id: globalThis.crypto.randomUUID(), contractAddress, privateStateId, circuitId, phase: 'reserved', network,
      ...(scope !== undefined ? { scope } : {}), owner: live.me(), createdAt: iso(), updatedAt: iso(),
    };
    // I27 upgrade: an unscoped entry (written before scope was passed) for the same pair still holds this private state's
    // open call. It is settled by reconcile() as before; until then no scoped call starts beside it.
    if (scope !== undefined) {
      // Not caught (Fable F4 must-fix 1): an unreadable legacy entry or a failed read blocks this call, as on the own slot
      // below; discard(legacy key) or a working read lets it go on. Reading it as "none" would open a second call.
      const legacy = await journal.get(keyOf(contractAddress, privateStateId)); // throws: blocked until fixed or discarded
      if (legacy && legacy.scope === undefined) throw new PendingCallError(legacy, 'an earlier call on this private state, journaled without a scope, is not settled yet; run reconcile()');
    }
    // 1. Take the slot. One open call per private state, across processes.
    for (let attempt = 0; !(await journal.create(entry)); attempt++) {
      const other = await journal.get(key); // throws JournalUnreadableError: blocked until fixed or discarded
      // Gone again (settled meanwhile) or provable debris the store did not clear yet: try again a few times. Never
      // removed here without an id: a file that reads as none may be another process's create() in progress (I9).
      if (!other) { if (attempt < 3) continue; throw new PendingCallError({ id: '--------', circuitId: '?', phase: 'reserved' } as JournalEntry, 'the journal slot of this private state is being written by another process (or holds an empty file younger than a minute)'); }
      if (attempt === 0 && isPreSubmit(other) && !live.alive(other.owner, other.updatedAt)) { await journal.remove(key, other.id); continue; }
      throw new PendingCallError(other, other.phase === 'reserved' || other.phase === 'built'
        ? 'another call on this private state is in progress (other tab, process or a concurrent call)'
        : 'an earlier call on this private state was submitted and is not settled yet; run reconcile()');
    }

    let rejected = false;
    const t0 = performance.now(); let tSubmit = 0;
    try {
      // 2. Build, journal the candidate state BEFORE proving.
      const prev = await ps(contractAddress).get(privateStateId);
      // I26: both states must survive the journal and the hash exactly, else refuse before anything is journaled or
      // sent (the slot is freed below: pre-submit). A Map/Set/Date would silently become {} (state lost or corrupted).
      assertJournalable(prev, 'stored private state');
      const unproven = await sdk.createUnprovenCallTx(providers, options);
      const next = unproven.private.nextPrivateState;
      assertJournalable(next, 'nextPrivateState');
      await update(entry, { phase: 'built', prevHash: stateHash(prev), nextHash: stateHash(next), nextPrivateState: next });
      emit({ kind: 'journal', entry: entryInfo(entry) });

      // 3. Wrap only this call's submit: learn tx ids and TTL before the bytes leave.
      const inner = providers.midnightProvider;
      const midnightProvider = Object.create(inner);
      midnightProvider.submitTx = async (finalized: any) => {
        const info = sdk!.inspect(finalized);
        if (!info.ttl) throw new Error('call-guard: transaction has no TTL, so a missing tx could never be dropped safely; not submitted');
        // I21: only hex ids are journaled (the chain can only answer for those). 0x is stripped; anything else: not sent.
        const txIds = (info.txIds ?? []).map(normTxId);
        if (!txIds.length || txIds.some((t) => t === null)) throw new Error(`call-guard: transaction id ${txIds.length ? `"${String(info.txIds[txIds.indexOf(null)]).slice(0, 20)}" is not hex` : 'missing'}, so the chain could never be asked about it; not submitted`);
        info.txIds = txIds as string[];
        if (registry) {
          const conflicts = await registry.claim({ label: entry.id, pid: entry.owner.pid, at: Date.now(), ttl: info.ttl, zswap: info.zswap, dust: info.dust });
          if (conflicts.length) throw new CoinConflictError(conflicts);
        }
        // Fable F2 recommendation 3: the cross-process hold was broken and re-taken by another process (this one was
        // frozen past holdStaleMs): it may be settling this key now, so nothing is sent (still pre-submit: entry dropped).
        if (!held()) throw new PendingCallError(entry, 'the cross-process lock of this private state was taken over by another process while this call was building; not submitted');
        const ttl = new Date(info.ttl).toISOString();
        await update(entry, { phase: 'submitting', txIds: info.txIds, ttl });
        checkSubmittable(await journal.get(key), entry.id, info.txIds, ttl);
        let id: unknown;
        try { id = await inner.submitTx.call(inner, finalized); }
        catch (err) { if (isNodeRejection(err)) rejected = true; throw err; }
        tSubmit = performance.now();
        // The node's own id is added only if it is hex (after stripping 0x); the inspected ids are already journaled (I21).
        const nid = normTxId(typeof id === 'string' ? id : String(id));
        await update(entry, { phase: 'submitted', txIds: nid === null || entry.txIds!.includes(nid) ? entry.txIds : [nid, ...entry.txIds!] });
        emit({ kind: 'submitted', entry: entryInfo(entry) });
        return id;
      };
      await sdk.submitTxAsync({ ...providers, midnightProvider }, { unprovenTx: unproven.private.unprovenTx, circuitId });
    } catch (err) {
      // Not handed over: nothing can land, drop. Refused by the node (1010): dropped at once only with fastDrop; by
      // default it is settled from the chain like a transport error (a retrying wallet can report 1010 for a tx that
      // already landed), so it stays pending until chain time passes TTL + margin.
      await registry?.release(entry.id).catch(() => {});
      if (err instanceof InvariantError) throw err; // change nothing more; reconcile() decides from the chain
      if (isPreSubmit(entry) || (rejected && fastDrop)) { await journal.remove(key, entry.id).catch(() => {}); throw err; }
      // Handed over but the submit call failed (transport error or node refusal): it may still land. Ask the chain once.
      const r = await settleOrKeep(entry, () => settle(entry));
      emit({ kind: 'settled', entry: entryInfo(entry), outcome: r.outcome, detail: `${r.detail} (submit reported: ${String((err as Error)?.message ?? err).slice(0, 80)})`, ms: performance.now() - t0 });
      if (r.outcome === 'stored') return r.found;
      throw new CallNotStoredError(entry, r.outcome, rejected ? `${r.detail} (the node refused it: ${why(err)})` : r.detail, r.retryAfterMs);
    }

    // 4. Wait for the block, bounded (the SDK waits forever). Then settle exactly as reconcile would.
    try {
      const r = await settleOrKeep(entry, () => waitLanding(entry));
      emit({ kind: 'settled', entry: entryInfo(entry), outcome: r.outcome, detail: r.detail, ms: performance.now() - t0, windowMs: tSubmit ? performance.now() - tSubmit : undefined });
      if (r.outcome === 'stored') return r.found;
      throw new CallNotStoredError(entry, r.outcome, r.detail, r.retryAfterMs);
    } finally {
      await registry?.release(entry.id).catch(() => {});
    }
  }

  /**
   * callTx's settle: a failing private-state store (set/get) or journal remove is reported as 'offline' with the entry
   * kept (reconcile() settles it later), never as a bare error. InvariantError passes through unchanged.
   */
  async function settleOrKeep(e: JournalEntry, run: () => ReturnType<typeof settle>): ReturnType<typeof settle> {
    try { return await run(); }
    catch (err) {
      if (err instanceof InvariantError) throw err;
      return { outcome: 'offline', detail: `not settled: ${why(err)}; the journal entry is kept, run reconcile()` };
    }
  }

  /** Settle every journaled call. Call it on startup and when the network comes back. */
  async function reconcile() {
    const { entries, unreadable } = await journal.list();
    const out: { key: string; entry?: EntryInfo; outcome: Outcome; detail: string; ms: number; retryAfterMs?: number }[] = [];
    for (const u of unreadable) {
      out.push({ key: u.key, outcome: 'unreadable', detail: u.error, ms: 0 });
      emit({ kind: 'settled', entry: { key: u.key }, outcome: 'unreadable', detail: u.error, ms: 0 });
    }
    let broken: unknown; // I23: one entry's failure must not stop the others; an InvariantError is rethrown at the end
    for (const e of entries) {
      const t = performance.now();
      let got;
      try { got = await withLock(e.key, async () => { const cur = await journal.get(e.key).catch(() => null); return cur?.id === e.id ? settle(cur) : null; }); }
      catch (err) {
        if (err instanceof InvariantError) broken ??= err;
        got = { outcome: 'offline' as Outcome, detail: `not settled this time (${err instanceof InvariantError ? 'invariant' : 'error'}): ${String((err as Error)?.message ?? err).slice(0, 120)}`, retryAfterMs: undefined };
      }
      if (got === null) continue; // settled or replaced meanwhile
      const r = got === BUSY ? { outcome: 'busy' as Outcome, detail: 'another call or reconcile is working on this private state (this process or another tab)', retryAfterMs: undefined } : got;
      const ms = performance.now() - t;
      const info = entryInfo(e);
      emit({ kind: 'settled', entry: info, outcome: r.outcome, detail: r.detail, ms });
      out.push({ key: e.key, entry: info, outcome: r.outcome, detail: r.detail, ms, retryAfterMs: r.retryAfterMs });
    }
    if (broken) throw broken;
    return out;
  }

  /**
   * The developer's decision for a 'conflict' or 'undecidable' entry. The chain is asked again first:
   * allowed only when it shows the tx landed (SucceedEntirely or FailFallible). Never runs on its own.
   * 'store' saves the journaled next state, 'drop' keeps the stored one, { set } stores a merged state.
   */
  async function resolve(key: string, action: 'store' | 'drop' | { set: unknown }) {
    if (typeof action === 'object') assertJournalable(action?.set, 'resolve({ set })'); // I26: before anything is read or written
    const r = await withLock(key, () => resolveLocked(key, action));
    if (r === BUSY) throw new Error('call-guard: another call or reconcile on this private state is running (this process or another tab); try again');
  }
  async function resolveLocked(key: string, action: 'store' | 'drop' | { set: unknown }) {
    const e = await journal.get(key);
    if (!e) throw new Error(`call-guard: no journal entry ${key.slice(0, 12)}…`);
    if (otherScope(e, scope)) throw new Error(`call-guard: this entry was written for another account (scope ${String(e.scope).slice(0, 12)}…); resolve() it with a guard for that account. Nothing is changed`);
    if (isPreSubmit(e) || !e.txIds?.length) throw new Error('call-guard: resolve() is only for submitted calls the chain has answered; this one was never sent (reconcile drops it)');
    const c = await look(e);
    if (!c.ok) throw new Error(`call-guard: cannot ask the chain, so nothing is changed: ${c.why}`);
    if (c.network && e.network && c.network !== e.network) throw new Error('call-guard: entry is from another network; use discard()');
    const s = c.answer.found?.status;
    if (s !== 'SucceedEntirely' && s !== 'FailFallible') throw new Error(`call-guard: the chain shows ${s ?? 'no such tx yet'}; resolve() is only for landed calls (conflict or undecidable). Run reconcile().`);
    if (action !== 'drop') {
      const value = action === 'store' ? e.nextPrivateState : action.set;
      // Compared with the hash of the value just written, not e.nextHash: an rc1 entry carries an rc1-style (key order)
      // hash, which would report a false I5 after a successful store (Fable F2 recommendation 1). For an rc2+ entry the
      // two are equal (the journaled candidate is in the I26 range).
      const want = stateHash(value);
      await ps(e.contractAddress).set(e.privateStateId, value);
      // I5 for resolve: the store must hold what was written before the entry goes.
      invariant(stateHash(await ps(e.contractAddress).get(e.privateStateId)) === want, 'I5', 'resolve: private state not saved, journal entry kept');
    }
    await journal.remove(key, e.id);
    emit({ kind: 'resolved', key, action: typeof action === 'string' ? action : 'set' });
  }

  /**
   * Remove an entry that can't be settled here. Without force: unreadable (wrong password, damaged file) or written on
   * another network. With { force: true, reason }: also a readable entry that reconcile() can never settle (I21,
   * stuckReason: no tx ids, no hex id, no or broken TTL; pre-submit without owner / updatedAt). Never runs on its own.
   * force never removes an entry the chain could still settle, nor one whose tx the chain shows landed (use resolve()),
   * and refuses when the chain can't be asked about its ids. Every removal emits a 'resolved' event (with the sanitized
   * entry and the reason) and returns the same record; the candidate private state goes with the entry.
   */
  async function discard(key: string, opts?: DiscardOptions): Promise<DiscardRecord | null> {
    if (opts?.force && !(typeof opts.reason === 'string' && opts.reason.trim())) throw new Error('call-guard: discard(key, { force: true }) needs a reason (it is put in the resolved event)');
    const r = await withLock(key, () => discardLocked(key, opts));
    if (r === BUSY) throw new Error('call-guard: another call or reconcile on this private state is running (this process or another tab); try again');
    return r;
  }
  async function discardLocked(key: string, opts?: DiscardOptions): Promise<DiscardRecord | null> {
    const done = (rec: DiscardRecord) => { emit({ kind: 'resolved', ...rec }); return rec; };
    let e: JournalEntry | null;
    try { e = await journal.get(key); }
    catch (err) {
      if (!(err instanceof JournalUnreadableError)) throw err;
      await journal.remove(key);
      return done({ key, action: 'discard', detail: `unreadable: ${why(err)}${opts?.reason ? `; reason: ${opts.reason}` : ''}` });
    }
    if (!e) return null;
    // I27: another account's entry is that account's to settle. Only discard(key, { force: true, reason, allowOtherScope: true }) goes on, under its own rules below.
    // Fable F4 recommendation 3: force alone is not enough for another account's entry (a healthy entry of another account
    // that is also from another network would go); it also needs allowOtherScope: true, and then the rules below apply.
    if (otherScope(e, scope) && !(opts?.force && opts.allowOtherScope === true)) throw new Error(`call-guard: this entry was written for another account (scope ${String(e.scope).slice(0, 12)}…); reconcile() or resolve() it with a guard for that account${opts?.force ? ', or pass allowOtherScope: true with force and reason' : ''}. Nothing is changed`);
    const here = await chain.genesis();
    if (e.network && e.network !== here) {
      await journal.remove(key, e.id);
      return done({ key, action: 'discard', entry: entryInfo(e), detail: `written on another network (genesis ${e.network.slice(0, 12)}…)${opts?.reason ? `; reason: ${opts.reason}` : ''}` });
    }
    const stuck = stuckReason(e);
    if (!stuck) throw new Error('call-guard: entry is readable and from this network; use reconcile() or resolve()');
    if (!opts?.force) throw new Error(`call-guard: entry is readable and from this network; use reconcile() or resolve(). It can never be settled from the chain (${stuck}): only discard(key, { force: true, reason }) removes it, losing its candidate private state`);
    // I1 for force: if any id can be asked, the chain must answer and must not show it landed.
    if (!isPreSubmit(e) && e.txIds?.some((t) => normTxId(t) === t)) {
      let a: ChainAnswer;
      try { a = await chain.observe(e.txIds); }
      catch (err) { throw new Error(`call-guard: cannot ask the chain about this entry's tx ids, so nothing is changed: ${why(err)}`); }
      if (e.network && a.network !== e.network) throw new Error('call-guard: the chain answer is not from this entry\'s network; nothing is changed');
      const s = a.found?.status;
      if (s === 'SucceedEntirely' || s === 'FailFallible') throw new Error(`call-guard: the chain shows this tx landed (${s}); use resolve(), not discard()`);
    }
    await journal.remove(key, e.id);
    return done({ key, action: 'force-discard', entry: entryInfo(e), detail: `${stuck}; reason: ${opts.reason!.trim()}` });
  }

  /** Read-only: what is journaled right now (sanitized copies, I25; the raw store is the caller's own JournalStore). */
  const pending = async () => { const l = await journal.list(); return { entries: l.entries.map(entryInfo), unreadable: l.unreadable }; };

  return { callTx, reconcile, resolve, discard, pending };
}
