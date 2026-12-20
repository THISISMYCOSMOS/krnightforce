// Test page: the real browser entry (IndexedDB journal, Web Locks, indexer reader) with a fake SDK and a fake indexer
// served by run.ts. Exposes window.cg for the test driver.
import { createCallGuard, IndexedDbJournalStore, PendingCallError, CallNotStoredError } from '../../src/browser.ts';

const log = (...a: unknown[]) => console.log('[page]', ...a);
const hex = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
// Private state store: localStorage (as simple as a DApp's own store; the journal is what is under test).
const enc = (v: any) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? { $b: String(x) } : x));
const dec = (s: string | null) => (s === null ? null : JSON.parse(s, (_k, x) => (x && typeof x === 'object' && typeof x.$b === 'string' ? BigInt(x.$b) : x)));
// I27 case: cg.account(name) switches to another account (its own private-state store, a guard with scope = name) over
// the SAME journal (same IndexedDB name and password). Without it: no scope, one store (the other trials).
let acct: string | undefined;
const psKey = (k: string) => 'ps:' + (acct ? acct + ':' : '') + k;
const ps = { get: async (k: string) => dec(localStorage.getItem(psKey(k))), set: async (k: string, v: unknown) => localStorage.setItem(psKey(k), enc(v)) };
const providers: any = {
  privateStateProvider: { forContract: () => ps },
  midnightProvider: { submitTx: async (f: any) => { const r = await fetch('/submit', { method: 'POST', body: JSON.stringify({ id: f.id, ttl: f.ttl }) }); if (!r.ok) throw new Error('submit failed'); return f.id; } },
};
const sdk = {
  createUnprovenCallTx: async (_p: any, o: any) => {
    const cur = (await ps.get(o.privateStateId)) ?? { votes: 0n };
    await new Promise((r) => setTimeout(r, 200)); // "proving"
    return { private: { nextPrivateState: { votes: cur.votes + 1n }, unprovenTx: { id: hex(), ttl: Date.now() + 10 * 60_000 } } };
  },
  submitTxAsync: async (p: any, o: any) => p.midnightProvider.submitTx(o.unprovenTx),
  inspect: (f: any) => ({ txIds: [f.id], ttl: f.ttl, zswap: [], dust: [] }),
};
const make = (scope?: string) => createCallGuard(providers, {
  journal: new IndexedDbJournalStore('cg-test', 'test-journal-password-1'), indexerUri: location.origin + '/graphql', sdk, waitMs: 60_000, pollMs: 200,
  onEvent: (e) => log('event', e.kind, (e as any).outcome ?? '', (e as any).entry?.phase ?? ''), ...(scope ? { scope } : {}),
});
let guard = make();
(window as any).cg = {
  init: async () => { if ((await ps.get('vote')) === null) await ps.set('vote', { votes: 0n }); },
  account: async (name: string) => { acct = name; guard = make(name); if ((await ps.get('vote')) === null) await ps.set('vote', { votes: 0n }); },
  votes: async () => String((await ps.get('vote'))?.votes),
  call: async () => { try { const r = await guard.callTx({ contractAddress: 'c1', privateStateId: 'vote', circuitId: 'vote', args: [] }); return 'stored:' + r.status; }
    catch (e) { return e instanceof PendingCallError ? 'busy' : e instanceof CallNotStoredError ? 'notstored:' + e.outcome : 'error:' + (e as Error).message; } },
  reconcile: async () => (await guard.reconcile()).map((r) => r.outcome).join(','),
  pending: async () => (await guard.pending()).entries.map((e) => e.phase + (e.scope ? '@' + e.scope : '')).join(','),
};
log('ready');
