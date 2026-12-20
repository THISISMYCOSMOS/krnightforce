// Node entry point: file journal, process liveness, optional coin registry.
import { createGuardCore, type GuardOptions } from './guard.ts';
import { nodeLiveness } from './lock/owner.ts';
import { InflightRegistry } from './inflight.ts';

export type NodeGuardOptions = Omit<GuardOptions, 'liveness' | 'coinCheck'> & { coinCheck?: boolean | InflightRegistry; liveness?: GuardOptions['liveness'] };

export function createCallGuard(providers: any, opts: NodeGuardOptions) {
  const coinCheck = !opts.coinCheck ? false : opts.coinCheck instanceof InflightRegistry ? opts.coinCheck : new InflightRegistry();
  return createGuardCore(providers, { ...opts, coinCheck, liveness: opts.liveness ?? nodeLiveness(opts.maxBuildMs) });
}
export { isNodeRejection, PendingCallError, CallNotStoredError, InvariantError, JournalValueError, assertJournalable, CoinConflictError, type GuardOptions, type GuardEvent, type DiscardOptions, type DiscardRecord, type Sdk, type CoinRegistry } from './guard.ts';
export { decide, type Outcome, type ChainAnswer, type TxStatus, type Decision, type Observation, type Segment, type ContractCallInfo } from './core/decide.ts';
export { indexerChain, type ChainReader } from './chain/indexer.ts';
export { JournalUnreadableError, JournalOwnershipError, entryInfo, type EntryInfo, type JournalStore, type JournalEntry, type JournalList, type Liveness } from './core/types.ts';
export { keyOf, stateHash } from './core/hash.ts';
export { FileJournalStore } from './journal/file.ts';
export { MemoryJournalStore } from './journal/memory.ts';
export { ownerAlive, nodeLiveness } from './lock/owner.ts';
export { InflightRegistry } from './inflight.ts';
