// The decision table, as a pure function: no I/O, no node: or browser APIs. guard.ts gathers the observations,
// calls decide(), then carries out the action. Order follows DESIGN.md / docs/DECISIONS.md.
//
// Principles:
//  1. Never drop unless the chain proves the tx can't land: not handed to the node, or an EXPLICIT answer for its ids
//     whose chain time is past TTL + margin (empty, or FailEntirely). A lookup that hangs, times out or errors is NOT
//     "not found". FailEntirely before TTL + margin is not proof by default: it leaves no replay protection in the
//     ledger, so the same bytes can still land. fastDrop (opt-in) drops FailEntirely at once.
//  2. If the chain can't be asked, don't decide (offline): keep the entry.
//  3. Never overwrite a private state that changed since the call began (conflict).

export type Outcome =
  | 'stored'       // landed SucceedEntirely: new private state saved (or already saved)
  | 'dropped'      // can never land, or failed entirely: private state unchanged
  | 'pending'      // explicit "not found", chain time before TTL + margin: wait
  | 'offline'      // the chain could not be asked (or gave no answer): wait
  | 'undecidable'  // landed partly (FailFallible): the developer decides with resolve()
  | 'conflict'     // landed, but the stored private state changed meanwhile: the developer decides with resolve()
  | 'busy'         // another live call owns this pre-submit entry
  | 'unreadable'   // entry cannot be decrypted: discard() or fix the password
  | 'foreign';     // entry was written on another network (genesis differs): kept, shown, discard() to remove

export type TxStatus = 'SucceedEntirely' | 'FailFallible' | 'FailEntirely';

/**
 * One answer from the chain for a set of tx ids. found === null means the indexer explicitly answered "none of these".
 * time: chain time read BEFORE the lookups (indexer.ts). network: genesis hash read in the same request as the lookups.
 */
export interface ChainAnswer { time: Date; found: { txId: string; status: TxStatus; blockHeight?: number } | null; network?: string }

export interface EntryFacts {
  phase: 'reserved' | 'built' | 'submitting' | 'submitted';
  prevHash?: string; nextHash?: string; txIds?: string[]; ttl?: string; network?: string;
}

export type Observation =
  | { pre: true; ownerAlive: boolean }
  | { pre: false; chain: { ok: true; answer: ChainAnswer; network?: string } | { ok: false; why: string }; storedHash?: string };

export interface Decision { outcome: Outcome; action: 'none' | 'delete' | 'save'; detail: string; retryAfterMs?: number }

export const isPreSubmit = (e: EntryFacts) => e.phase === 'reserved' || e.phase === 'built';
/** A TTL the decision can use: an ISO string Date.parse reads. A broken one is treated as missing (I17, I21). */
export const validTtl = (ttl: unknown): ttl is string => typeof ttl === 'string' && ttl !== '' && Number.isFinite(Date.parse(ttl));

/** fastDrop: drop a FailEntirely at once instead of waiting for TTL + margin (GuardOptions.fastDrop, default false). */
export function decide(e: EntryFacts, o: Observation, marginMs: number, fastDrop = false): Decision {
  if (isPreSubmit(e)) {
    if (o.pre !== true) throw new Error('decide: pre-submit entry needs an owner observation');
    return o.ownerAlive
      ? { outcome: 'busy', action: 'none', detail: 'another call on this private state is still being built' }
      : { outcome: 'dropped', action: 'delete', detail: 'never handed to the node' };
  }
  if (o.pre !== false) throw new Error('decide: submitted entry needs a chain observation');
  if (!e.txIds?.length || !e.ttl) return { outcome: 'undecidable', action: 'none', detail: 'submitted without tx ids or TTL: cannot be decided from the chain' };
  if (!validTtl(e.ttl)) return { outcome: 'undecidable', action: 'none', detail: `submitted with an unparseable TTL "${String(e.ttl).slice(0, 30)}": cannot be decided from the chain` };
  if (!o.chain.ok) return { outcome: 'offline', action: 'none', detail: `no answer from the chain: ${o.chain.why}` };
  if (e.network && o.chain.network && e.network !== o.chain.network) {
    return { outcome: 'foreign', action: 'none', detail: `written on another network (genesis ${e.network.slice(0, 12)}…, now ${o.chain.network.slice(0, 12)}…): kept; discard() it if that network is gone` };
  }
  const { time, found } = o.chain.answer;
  const deadline = new Date(e.ttl).getTime() + marginMs;
  const late = time.getTime() > deadline;
  if (found) {
    const at = `block ${found.blockHeight ?? '?'}`;
    if (found.status === 'FailEntirely') {
      if (fastDrop || late) return { outcome: 'dropped', action: 'delete', detail: `landed in ${at} as FailEntirely: nothing changed${fastDrop && !late ? ' (fastDrop)' : `; chain time ${time.toISOString()} is past its TTL ${e.ttl} (+${marginMs / 1000} s), so the same bytes can no longer land`}` };
      return { outcome: 'pending', action: 'none', detail: `landed in ${at} as FailEntirely, which leaves no replay protection: the same bytes could still land until ${e.ttl} (+${marginMs / 1000} s); kept until then (chain time ${time.toISOString()})`, retryAfterMs: deadline - time.getTime() };
    }
    if (found.status === 'FailFallible') return { outcome: 'undecidable', action: 'none', detail: `landed in ${at} as FailFallible: part of the call may be on chain; decide with resolve()` };
    if (o.storedHash === e.nextHash) return { outcome: 'stored', action: 'delete', detail: `landed in ${at}; already saved` };
    if (o.storedHash !== e.prevHash) return { outcome: 'conflict', action: 'none', detail: `landed in ${at}, but the stored private state changed since the call began: not overwritten; decide with resolve()` };
    return { outcome: 'stored', action: 'save', detail: `landed in ${at}; saved` };
  }
  if (late) {
    return { outcome: 'dropped', action: 'delete', detail: `the indexer has none of its ids and chain time ${time.toISOString()} is past its TTL ${e.ttl} (+${marginMs / 1000} s): it can no longer land` };
  }
  return { outcome: 'pending', action: 'none', detail: `not on chain yet; it can still land until ${e.ttl} (chain time ${time.toISOString()})`, retryAfterMs: deadline - time.getTime() };
}
