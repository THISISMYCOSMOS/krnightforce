// Browser liveness: one Web Lock per private state ("call-guard:<key>"), held for a whole callTx and for each
// reconcile step. A closed or crashed tab releases its locks, so if we get the lock, no live call owns the entry.
// A frozen tab keeps its lock: the entry stays busy until that tab is discarded or comes back.
import { type Liveness, BUSY } from '../core/types.ts';

export function webLocksLiveness(): Liveness {
  const locks = (globalThis as any).navigator?.locks;
  if (!locks?.request) throw new Error('call-guard: Web Locks are not available (browsers need https or localhost)');
  const run = globalThis.crypto.randomUUID();
  return {
    me: () => ({ pid: 0, host: 'browser-tab', run }),
    alive: () => false, // only asked while holding the lock: whoever wrote the entry is gone
    withLock: (key, fn) => locks.request(`call-guard:${key}`, { ifAvailable: true }, (lock: unknown) => (lock ? fn() : BUSY)),
  };
}
