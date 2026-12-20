// Runtime checks for the invariants in docs/INVARIANTS.md. Cheap and always on; no node: or browser APIs.
// guard.ts calls them right before an irreversible step (save, journal remove, handing bytes to the node).
// A failed check throws InvariantError BEFORE that step, so nothing further changes; the journal entry stays
// and a later reconcile() decides again from the chain.
import type { JournalEntry } from './types.ts';
import type { Decision, Observation } from './decide.ts';

export class InvariantError extends Error {
  id: string;
  constructor(id: string, msg: string) {
    super(`call-guard: invariant ${id} violated: ${msg}. Nothing further was changed; please report this.`);
    this.name = 'InvariantError';
    this.id = id;
  }
}

export function invariant(cond: unknown, id: string, msg: string): asserts cond {
  if (!cond) throw new InvariantError(id, msg);
}

const RANK = { reserved: 0, built: 1, submitting: 2, submitted: 3 } as const;

/** I12/I13: a journal rewrite keeps the same call, never moves the phase back, never forgets a tx id, never changes TTL or hashes once set. */
export function checkTransition(from: JournalEntry, to: JournalEntry) {
  invariant(from.key === to.key && from.id === to.id, 'I12', 'a journal rewrite changed key or id');
  invariant(RANK[to.phase] >= RANK[from.phase], 'I12', `phase moved back ${from.phase} -> ${to.phase}`);
  invariant(!from.txIds || from.txIds.every((t) => to.txIds?.includes(t)), 'I13', 'a recorded tx id was dropped from the journal');
  invariant(!from.ttl || from.ttl === to.ttl, 'I13', 'a recorded TTL was changed');
  invariant(!from.prevHash || (from.prevHash === to.prevHash && from.nextHash === to.nextHash), 'I13', 'prevHash/nextHash changed after built');
}

const HEX = /^[0-9a-fA-F]+$/;
/**
 * I21: a tx id the guard may journal is non-empty hex (the indexer looks up only hex ids, so a non-hex id could never be
 * answered and its entry would have no way out). A leading 0x is stripped if the rest is hex. null: not a tx id.
 */
export function normTxId(id: unknown): string | null {
  if (typeof id !== 'string') return null;
  const s = /^0x/i.test(id) ? id.slice(2) : id;
  return HEX.test(s) ? s : null;
}

/** I3/I4: right before the bytes leave, the DURABLE entry is this call, phase submitting, with every tx id and the TTL. */
export function checkSubmittable(durable: JournalEntry | null, id: string, txIds: string[], ttl: string) {
  invariant(durable && durable.id === id, 'I3', 'no durable journal entry for this call before submit');
  invariant(durable.phase === 'submitting', 'I3', `durable phase is ${durable.phase}, not submitting, before submit`);
  invariant(txIds.length > 0 && txIds.every((t) => durable.txIds?.includes(t)), 'I4', 'tx ids not durably recorded before submit');
  invariant(txIds.every((t) => normTxId(t) === t), 'I21', 'a non-hex tx id would be journaled: the chain could never answer for it');
  invariant(durable.ttl === ttl && Number.isFinite(Date.parse(ttl)), 'I4', 'TTL not durably recorded before submit');
}

/**
 * I1/I2/I7/I8: an independent restatement of what decide() may do. Checked on every decision before it is carried out.
 * - save   ⇒ chain answered SucceedEntirely and the stored state is exactly the one the call started from;
 * - delete ⇒ dead pre-submit owner, or an explicit chain answer that proves it (already saved, empty past TTL+margin,
 *   FailEntirely past TTL+margin; FailEntirely before that only with fastDrop: it leaves no replay protection);
 * - no chain answer, foreign network ⇒ no action.
 */
export function checkDecision(e: JournalEntry, o: Observation, d: Decision, marginMs: number, fastDrop = false) {
  if (d.action === 'none') return;
  if (o.pre) { invariant(d.action === 'delete' && !o.ownerAlive, 'I1', `pre-submit entry ${d.action} with a live owner`); return; }
  invariant(o.chain.ok, 'I7', `${d.action} without a chain answer`);
  invariant(!(e.network && o.chain.network && e.network !== o.chain.network), 'I14', `${d.action} of a foreign-network entry`);
  const found = o.chain.answer.found;
  if (d.action === 'save') {
    invariant(found?.status === 'SucceedEntirely', 'I8', `save while the chain shows ${found?.status ?? 'nothing'}`);
    invariant(o.storedHash !== undefined && o.storedHash === e.prevHash, 'I2', 'save over a stored state that is not the one the call started from');
    return;
  }
  const late = !!e.ttl && o.chain.answer.time.getTime() > Date.parse(e.ttl) + marginMs;
  const proven = found
    ? (found.status === 'FailEntirely' && (late || fastDrop)) || (found.status === 'SucceedEntirely' && o.storedHash === e.nextHash)
    : late;
  invariant(proven, 'I1', `delete without chain proof (${found?.status ?? 'empty answer'}, ttl ${e.ttl})`);
}
