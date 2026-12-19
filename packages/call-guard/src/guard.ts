// call-guard: keeps one contract call whole, from build to proof to submit to block to private-state save.
// Core: a submit journal written before proving, so a call cut off after submit (tab closed, process died,
// network dropped) can be settled later: landed -> store the new private state; never landed -> drop it.
// Side check: same-coin conflict with another in-flight tx of this wallet.
import { randomUUID } from 'node:crypto';
import { createUnprovenCallTx, submitTx } from '@midnightntwrk/midnight-js-contracts';
import { Transaction } from '@midnightntwrk/ledger-v9';
import { type JournalEntry, type JournalStore, stateHash } from './journal.ts';
import { InflightRegistry, nullifiersOf, type Conflict } from './inflight.ts';

export type GuardEvent =
  | { kind: 'journal'; entry: JournalEntry }
  | { kind: 'submitted'; entry: JournalEntry }
  | { kind: 'settled'; entry: JournalEntry; outcome: Outcome; detail: string; ms: number };

export type Outcome = 'stored' | 'dropped' | 'pending' | 'conflict';

export class PendingCallError extends Error {
  entry: JournalEntry;
  constructor(entry: JournalEntry) {
    super(`call-guard: an earlier "${entry.circuitId}" call on this contract is not settled yet (journal ${entry.id}, phase ${entry.phase}). Run reconcile() first.`);
    this.entry = entry;
  }
}
export class CoinConflictError extends Error {
  conflicts: Conflict[];
  constructor(conflicts: Conflict[]) {
    const c = conflicts[0];
    super(`call-guard: this transaction spends the same ${c.dust.length ? 'DUST' : 'shielded'} coin as "${c.other.label}" (pid ${c.other.pid}, ${((Date.now() - c.other.at) / 1000).toFixed(1)} s ago). Only one can land; not submitted.`);
    this.conflicts = conflicts;
  }
}

export interface GuardOptions {
  journal: JournalStore;
  /** Margin after the tx TTL before "not found" means "will never land". Default 120 s. */
  ttlMarginMs?: number;
  /** How long reconcile waits on the indexer per tx id. Default 10 s. */
  lookupTimeoutMs?: number;
  coinCheck?: boolean | InflightRegistry;
  onEvent?: (e: GuardEvent) => void;
  now?: () => Date;
}

// biome-ignore lint: providers/options follow midnight-js generics; kept loose for a skeleton
type Providers = any; type CallOptions = any;

export function createCallGuard(providers: Providers, opts: GuardOptions) {
  const journal = opts.journal;
  const now = opts.now ?? (() => new Date());
  const margin = opts.ttlMarginMs ?? 120_000;
  const lookup = opts.lookupTimeoutMs ?? 10_000;
  const registry = opts.coinCheck === false ? null : opts.coinCheck instanceof InflightRegistry ? opts.coinCheck : new InflightRegistry();
  const emit = (e: GuardEvent) => opts.onEvent?.(e);
  const ps = (addr: string) => providers.privateStateProvider.forContract ? providers.privateStateProvider.forContract(addr) : providers.privateStateProvider;

  async function update(e: JournalEntry, patch: Partial<JournalEntry>) {
    Object.assign(e, patch, { updatedAt: now().toISOString() });
    await journal.put(e);
  }

  /** Same options as midnight-js submitCallTx (privateStateId required). Returns the finalized record. */
  async function callTx(options: CallOptions) {
    const { contractAddress, privateStateId, circuitId } = options;
    if (!privateStateId) throw new Error('call-guard: callTx needs privateStateId (calls without private state need no guard)');
    const open = (await journal.list()).find((e) => e.contractAddress === contractAddress && e.privateStateId === privateStateId);
    if (open) throw new PendingCallError(open);

    const prev = await ps(contractAddress).get(privateStateId);
    const unproven = await createUnprovenCallTx(providers, options);
    const entry: JournalEntry = {
      id: randomUUID(), contractAddress, privateStateId, circuitId, phase: 'built',
      prevHash: stateHash(prev), nextPrivateState: unproven.private.nextPrivateState,
      createdAt: now().toISOString(), updatedAt: now().toISOString(),
    };
    await journal.put(entry);
    emit({ kind: 'journal', entry });

    // Wrap only this call's submit: learn the tx ids before the bytes leave, then hand them over.
    const inner = providers.midnightProvider;
    const midnightProvider = Object.create(inner);
    midnightProvider.submitTx = async (finalized: any) => {
        const tx = finalized.deserialize({ v9: Transaction });
        const txIds: string[] = [...tx.identifiers()].map(String);
        const ttls = [...tx.intents.values()].map((i: any) => i.ttl.getTime());
        const ttl = ttls.length ? new Date(Math.min(...ttls)).toISOString() : undefined;
        if (registry) {
          const n = nullifiersOf(tx);
          const conflicts = await registry.claim({ label: entry.id, pid: process.pid, at: Date.now(), ttl: ttls.length ? Math.min(...ttls) : Date.now() + 3_600_000, ...n });
          if (conflicts.length) throw new CoinConflictError(conflicts);
        }
        await update(entry, { phase: 'submitting', txIds, ttl });
        const id = await inner.submitTx.call(inner, finalized);
        if (!txIds.includes(String(id))) await update(entry, { txIds: [String(id), ...txIds] });
        await update(entry, { phase: 'submitted' });
        emit({ kind: 'submitted', entry });
        return id;
    };
    const t = performance.now();
    try {
      const record = await submitTx({ ...providers, midnightProvider }, { unprovenTx: unproven.private.unprovenTx, circuitId });
      if (record.status === 'SucceedEntirely') await ps(contractAddress).set(privateStateId, entry.nextPrivateState);
      await journal.remove(entry.id);
      emit({ kind: 'settled', entry, outcome: record.status === 'SucceedEntirely' ? 'stored' : 'dropped', detail: `landed, ${record.status}`, ms: performance.now() - t });
      return record;
    } catch (err) {
      // Not handed to the node -> nothing can land -> drop. Handed over -> keep for reconcile.
      if (entry.phase === 'built') { await journal.remove(entry.id); }
      throw err;
    } finally {
      await registry?.release(entry.id).catch(() => {});
    }
  }

  async function settle(e: JournalEntry): Promise<{ outcome: Outcome; detail: string }> {
    if (e.phase === 'built' || !e.txIds?.length) {
      await journal.remove(e.id);
      return { outcome: 'dropped', detail: 'never handed to the node' };
    }
    for (const id of e.txIds) {
      try {
        // Own bound as well: on Preview, watchForTxData({ timeout }) for a tx that never landed did not return (12/19).
        let timer: ReturnType<typeof setTimeout> | undefined;
        const rec = await Promise.race([
          providers.publicDataProvider.watchForTxData(id, { timeout: lookup }),
          new Promise<never>((_r, rej) => { timer = setTimeout(() => rej(new Error('lookup timeout')), lookup + 2000); }),
        ]).finally(() => clearTimeout(timer));
        if (rec.status !== 'SucceedEntirely') { await journal.remove(e.id); return { outcome: 'dropped', detail: `landed but ${rec.status}: private state unchanged` }; }
        const current = await ps(e.contractAddress).get(e.privateStateId);
        if (stateHash(current) !== e.prevHash) return { outcome: 'conflict', detail: `landed (block ${rec.blockHeight ?? '?'}), but the stored private state changed since the call began: not overwritten` };
        await ps(e.contractAddress).set(e.privateStateId, e.nextPrivateState);
        await journal.remove(e.id);
        return { outcome: 'stored', detail: `landed in block ${rec.blockHeight ?? '?'} but was never saved: saved now` };
      } catch { /* not found within the lookup window: try the next id */ }
    }
    if (e.ttl && now().getTime() > new Date(e.ttl).getTime() + margin) {
      await journal.remove(e.id);
      return { outcome: 'dropped', detail: `not on chain and its TTL (${e.ttl}) has passed: it can no longer land` };
    }
    return { outcome: 'pending', detail: `not on chain yet; it can still land until ${e.ttl ?? 'its TTL'}` };
  }

  /** Settle every journaled call. Call it on startup, before the first guarded call. */
  async function reconcile() {
    const out = [];
    for (const e of await journal.list()) {
      const t = performance.now();
      const r = await settle(e);
      emit({ kind: 'settled', entry: e, outcome: r.outcome, detail: r.detail, ms: performance.now() - t });
      out.push({ entry: e, ...r, ms: performance.now() - t });
    }
    return out;
  }

  /** Read-only: what is journaled right now. */
  const pending = () => journal.list();

  return { callTx, reconcile, pending };
}
