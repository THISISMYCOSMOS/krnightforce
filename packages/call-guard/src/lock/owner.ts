// Node liveness: an entry's owner is a process (pid, host, a random id per run). The exclusive journal file is the lock.
import { hostname } from 'node:os';
import { type Liveness, type Owner, BUSY } from '../core/types.ts';

const HOST = hostname();
const RUN = globalThis.crypto.randomUUID(); // tells a restarted process (same pid, e.g. pid 1 in a container) from the old one
// Keys this process is calling or settling right now (I18). Process-global through Symbol.for, so two copies of the package
// in one process (duplicated node_modules, ESM + bundled copy) share one registry instead of each locking only itself.
const HELD: Set<string> = ((globalThis as any)[Symbol.for('call-guard.held')] ??= new Set<string>());

/** Is the call that owns a pre-submit entry still running? */
export function ownerAlive(o: Owner, updatedAt: string, maxBuildMs: number, now = Date.now()): boolean {
  if (now - new Date(updatedAt).getTime() > maxBuildMs) return false;
  if (o.host !== HOST) return true; // can't see that machine: wait for maxBuildMs
  if (o.pid === process.pid) return o.run === RUN;
  try { process.kill(o.pid, 0); return true; } catch (e: any) { return e?.code === 'EPERM'; }
}

export function nodeLiveness(maxBuildMs = 30 * 60_000): Liveness {
  return {
    me: () => ({ pid: process.pid, host: HOST, run: RUN }),
    alive: (o, updatedAt) => ownerAlive(o, updatedAt, maxBuildMs),
    withLock: async (key, fn) => { // in-process: one settle/call per private state at a time (I18); across processes the O_EXCL file
      if (HELD.has(key)) return BUSY;
      HELD.add(key);
      try { return await fn(); } finally { HELD.delete(key); }
    },
  };
}
