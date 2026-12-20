// B4 page: call-guard's browser entry with REAL midnight-js 6 providers against the local devnet.
//   indexer public data provider (localhost:8088), http proof provider (localhost:6300), zk config over HTTP from the
//   test server (/zk = test/voting/managed/voting), private state in IndexedDB (idb-private-state.ts), wallet = the
//   devnet wallet daemon over HTTP (Lace stand-in). Exposes window.cg for the Playwright driver (run.ts).
import { createCallGuard, IndexedDbJournalStore, PendingCallError, CallNotStoredError } from '../../src/browser.ts';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { ZKConfigProvider, createProverKey, createVerifierKey, createZKIR, LedgerTransaction } from '@midnightntwrk/midnight-js-types';
import { deployContract, submitCallTx } from '@midnightntwrk/midnight-js-contracts';
import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import { ContractState } from '@midnightntwrk/midnight-js-protocol/v9/compact-runtime';
import * as RT from '@midnight-ntwrk/compact-runtime';
import * as V from '../voting/managed/voting/contract/index.js';
import { witnesses, createVotingPrivateState, votingPrivateStateKey as PSID } from '../voting/witnesses.ts';
import { idbPrivateStateProvider } from './idb-private-state.ts';

const T0 = performance.now();
const log = (...a: unknown[]) => console.log('[page]', ((performance.now() - T0) / 1000).toFixed(2) + 's', ...a);
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));
const INDEXER = 'http://localhost:8088/api/v4/graphql';

class FetchZkConfigProvider extends ZKConfigProvider<string> {
  constructor(private base: string) { super(); }
  private async get_(p: string) { const r = await fetch(`${this.base}/${p}`); if (!r.ok) throw new Error(`zk fetch ${p}: ${r.status}`); return new Uint8Array(await r.arrayBuffer()); }
  async getZKIR(c: string) { return createZKIR(await this.get_(`zkir/${c}.bzkir`)); }
  async getProverKey(c: string) { return createProverKey(await this.get_(`keys/${c}.prover`)); }
  async getVerifierKey(c: string) { return createVerifierKey(await this.get_(`keys/${c}.verifier`)); }
  async getArtifactRuntimeVersion() { return (await (await fetch(`${this.base}/compiler/contract-info.json`)).json())['runtime-version']; }
}

async function remoteWallet(url: string) {
  const call = async (p: string, b?: unknown) => { const r = await fetch(url + p, { method: b ? 'POST' : 'GET', body: b ? JSON.stringify(b) : undefined }); const j = await r.json(); if (!r.ok) throw new Error('wallet: ' + j.error); return j; };
  const k = await call('/keys');
  return { supportedEras: ['v9'], getCoinPublicKey: () => k.coin, getEncryptionPublicKey: () => k.enc,
    balanceTx: async (tx: any, ttl?: Date) => { const j = await call('/balance', { era: tx.era, hex: toHex(tx.serialize()), ttl: ttl?.toISOString() }); return LedgerTransaction.fromBytes(j.era, 'Finalized', fromHex(j.hex)); },
    submitTx: async (tx: any) => (await call('/submit', { era: tx.era, hex: toHex(tx.serialize()) })).txId };
}

const q = new URLSearchParams(location.search);
const device = q.get('device') ?? 'dev';
const wallet: any = await remoteWallet('http://localhost:7777'); // entry module: its own TLA is fine (nothing imports it)
const zk = new FetchZkConfigProvider(location.origin + '/zk');
const providers: any = {
  privateStateProvider: idbPrivateStateProvider('ps-' + device),
  publicDataProvider: indexerPublicDataProvider(INDEXER, 'ws://localhost:8088/api/v4/graphql/ws'),
  zkConfigProvider: zk, proofProvider: httpClientProofProvider('http://localhost:6300', zk),
  walletProvider: wallet, midnightProvider: wallet, config: { networkId: 'undeployed', ttlSeconds: 3600 },
};
const compiled = CompiledContract.make('Voting', V.Contract).pipe(CompiledContract.withWitnesses(witnesses), CompiledContract.withCompiledFileAssets('/zk')) as any;
const pkOf = (sk: Uint8Array) => RT.persistentCommit(new RT.CompactTypeBytes(12), new TextEncoder().encode('vote:udao:pk'), sk);
const short = (e: unknown) => String((e as any)?.message ?? e).split('\n')[0].slice(0, 300);

const guard = createCallGuard(providers, {
  journal: new IndexedDbJournalStore('cg-journal-' + device, 'Device-Journal-Pass#2026!'), indexerUri: INDEXER,
  onEvent: (e) => {
    if (e.kind === 'journal') log(`event journal ${e.entry.id.slice(0, 8)} (${e.entry.circuitId})`);
    else if (e.kind === 'submitted') log(`event submitted ${e.entry.txIds?.[0]?.slice(0, 16)}`);
    else if (e.kind === 'settled') log(`event settled ${e.outcome} — ${e.detail} (${(e.ms / 1000).toFixed(2)} s)`);
    else log('event', e.kind);
  },
});
let addr = '';
const local = () => providers.privateStateProvider.forContract(addr).get(PSID);
const states = ['initial', 'committed', 'revealed'];

(window as any).cg = {
  setAddr: (a: string) => { addr = a; },
  /** Org device: deploy a fresh voting contract (plain SDK). */
  deploy: async () => {
    const sk = crypto.getRandomValues(new Uint8Array(32));
    const d = await deployContract(providers, { compiledContract: compiled, privateStateId: PSID, initialPrivateState: createVotingPrivateState(sk) } as any);
    addr = d.deployTxData.public.contractAddress; log('deployed', addr); return addr;
  },
  /** Plain SDK call (organizer ops, and the no-guard control). cut='after-submit' logs a marker after submit for the driver. */
  plain: async (circuitId: string, args: any[] = [], cut = '') => {
    const t = performance.now();
    let p = providers;
    if (cut === 'after-submit') {
      const mp = Object.create(wallet); mp.submitTx = async (tx: any) => { const id = await wallet.submitTx(tx); log(`plain submitted ${String(id).slice(0, 16)}`); return id; };
      p = { ...providers, midnightProvider: mp };
    }
    try { const r = await submitCallTx(p, { compiledContract: compiled, contractAddress: addr, circuitId, privateStateId: PSID, args: revive(args) } as any); log(`${circuitId} OK ${r.public.status} ${((performance.now() - t) / 1000).toFixed(2)} s (plain)`); return 'ok:' + r.public.status; }
    catch (e) { log(`${circuitId} ERR ${short(e)}`); return 'error:' + short(e); }
  },
  /** Voter device: make (or keep) a private state with a fresh secret key; returns the voter's public key (hex). */
  pk: async () => {
    let p = await local(); if (!p) { p = createVotingPrivateState(crypto.getRandomValues(new Uint8Array(32))); await providers.privateStateProvider.forContract(addr).set(PSID, p); }
    return toHex(pkOf(p.secretKey));
  },
  call: async (circuitId: string, args: any[] = []) => {
    const t = performance.now();
    try { const r = await guard.callTx({ compiledContract: compiled, contractAddress: addr, circuitId, privateStateId: PSID, args: revive(args) }); log(`${circuitId} OK ${r.status} ${((performance.now() - t) / 1000).toFixed(2)} s (guarded)`); return 'stored:' + r.status; }
    catch (e) { const s = e instanceof PendingCallError ? 'busy:' + short(e) : e instanceof CallNotStoredError ? 'notstored:' + e.outcome : 'error:' + short(e); log(`${circuitId} ${s}`); return s; }
  },
  reconcile: async () => (await guard.reconcile()).map((r: any) => `${r.outcome}${r.detail ? ' — ' + r.detail : ''}`).join(' | '),
  pending: async () => (await guard.pending()).entries.map((e: any) => `${e.circuitId}:${e.phase}`).join(','),
  local: async () => { const p = await local(); return p ? `${states[p.voterState]} vote=${p.vote}` : 'NONE'; },
  ledger: async () => { const l: any = V.ledger((await providers.publicDataProvider.queryContractState(addr)).contractState.deserialize({ v9: ContractState }).data);
    return `state=${['setup', 'commit', 'reveal', 'final'][l.state]} yes=${l.yes} no=${l.no}`; },
};
// Playwright passes JSON: {"$b":"123"} -> bigint, {"$u":"hex"} -> Uint8Array.
function revive(a: any): any { return Array.isArray(a) ? a.map(revive) : a && typeof a === 'object' ? ('$b' in a ? BigInt(a.$b) : '$u' in a ? fromHex(a.$u) : a) : a; }
log('ready', device);
