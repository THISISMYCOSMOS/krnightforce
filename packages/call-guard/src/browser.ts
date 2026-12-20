// Browser entry point: IndexedDB journal, Web Locks between tabs. No node: imports.
// Needs a secure context (https or localhost) for WebCrypto, Web Locks and randomUUID.
import { createGuardCore, type GuardOptions } from './guard.ts';
import { webLocksLiveness } from './lock/weblocks.ts';

export type BrowserGuardOptions = Omit<GuardOptions, 'liveness' | 'coinCheck'> & { liveness?: GuardOptions['liveness'] };

export function createCallGuard(providers: any, opts: BrowserGuardOptions) {
  if ((globalThis as any).isSecureContext === false) throw new Error('call-guard: needs a secure context (https or localhost)');
  return createGuardCore(providers, { ...opts, coinCheck: false, liveness: opts.liveness ?? webLocksLiveness() });
}
export { isNodeRejection, PendingCallError, CallNotStoredError, InvariantError, JournalValueError, assertJournalable, type GuardOptions, type GuardEvent, type DiscardOptions, type DiscardRecord, type Sdk } from './guard.ts';
export { decide, type Outcome, type ChainAnswer, type TxStatus, type Segment, type ContractCallInfo } from './core/decide.ts';
export { indexerChain, type ChainReader } from './chain/indexer.ts';
export { JournalUnreadableError, JournalOwnershipError, entryInfo, type EntryInfo, type JournalStore, type JournalEntry, type Liveness } from './core/types.ts';
export { keyOf, stateHash } from './core/hash.ts';
export { IndexedDbJournalStore } from './journal/indexeddb.ts';
export { MemoryJournalStore } from './journal/memory.ts';
