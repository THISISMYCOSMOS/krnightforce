// Harness: third-party voting DApp (Tosin-webdev/midnight-voting-DApp @8e85260, contract + witnesses unchanged)
// driven through call-guard on a local undeployed devnet. Run with cwd = a "device" directory.
//   node <path>/test/vote.ts deploy | init <commitSecs> <revealSecs> | pk | add <pkHex> | advance | state
//   node <path>/test/vote.ts commit <yes|no> [--plain]   (CUT=after-submit|before-submit|net to cut the call)
//   node <path>/test/vote.ts reveal | reconcile | doctor
import path from 'node:path';
import fs from 'node:fs';
import net from 'node:net';
import { inspect } from 'node:util';
import { randomBytes } from 'node:crypto';
import WebSocket from 'ws';
import pino from 'pino';
import { MidnightWalletProvider } from '@midnightntwrk/testkit-js';
import { createMidnightProviders } from '@midnightntwrk/midnight-js-utils';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnightntwrk/midnight-js-node-zk-config-provider';
import { deployContract, submitCallTx } from '@midnightntwrk/midnight-js-contracts';
import { LedgerTransaction } from '@midnightntwrk/midnight-js-types';
import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import { ContractState } from '@midnightntwrk/midnight-js-protocol/v9/compact-runtime';
import * as RT from '@midnight-ntwrk/compact-runtime';
import * as V from './voting/managed/voting/contract/index.js';
import { witnesses, createVotingPrivateState, votingPrivateStateKey as PSID } from './voting/witnesses.ts';
import { createCallGuard, FileJournalStore } from '../src/index.ts';

(globalThis as any).WebSocket ??= WebSocket;
const HERE = path.dirname(new URL(import.meta.url).pathname);
const ZK = path.join(HERE, 'voting/managed/voting');
const ADDR = path.join(HERE, process.env.NET === 'preview' ? 'vote-addr-preview.txt' : 'vote-addr.txt');
const T0 = performance.now();
const log = (...a: unknown[]) => console.log(((performance.now() - T0) / 1000).toFixed(2).padStart(7) + 's', ...a);
const short = (e: unknown) => String((e as any)?.message ?? e).split('\n')[0].slice(0, 200);

const CUT = process.env.CUT ?? '';
const PREVIEW = process.env.NET === 'preview';
const env = PREVIEW ? {
  walletNetworkId: 'preview', networkId: 'preview',
  indexer: 'https://indexer.preview.midnight.network/api/v4/graphql', indexerWS: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws',
  node: 'https://rpc.preview.midnight.network', nodeWS: 'wss://rpc.preview.midnight.network', proofServer: 'http://localhost:6300', faucet: undefined,
} : {
  walletNetworkId: 'undeployed', networkId: 'undeployed',
  indexer: 'http://localhost:8088/api/v4/graphql', indexerWS: 'ws://localhost:8088/api/v4/graphql/ws',
  node: 'http://localhost:9944', nodeWS: 'ws://localhost:9944', proofServer: 'http://localhost:6300', faucet: undefined,
};
const SEED = PREVIEW ? fs.readFileSync(process.env.SEED_FILE ?? path.join(HERE, '..', '.preview-seed'), 'utf8').trim() : '0'.repeat(63) + '1';
const IDX_HOST = PREVIEW ? 'indexer.preview.midnight.network' : '127.0.0.1';
const IDX_PORT = PREVIEW ? 443 : 8088;
const PROXY_PORT = 18088;
let proxy: net.Server | null = null; const socks = new Set<net.Socket>();
if (CUT === 'net' && !PREVIEW) {
  proxy = net.createServer((c) => { const u = net.connect(IDX_PORT, IDX_HOST); socks.add(c); socks.add(u); c.pipe(u).pipe(c); c.on('error', () => {}); u.on('error', () => {}); });
  await new Promise<void>((r) => proxy!.listen(PROXY_PORT, '127.0.0.1', r));
}
const IDX = CUT === 'net' ? PROXY_PORT : 8088;
const compiled = CompiledContract.make('Voting', V.Contract).pipe(CompiledContract.withWitnesses(witnesses), CompiledContract.withCompiledFileAssets(ZK));
const pkOf = (sk: Uint8Array) => RT.persistentCommit(new RT.CompactTypeBytes(12), new TextEncoder().encode('vote:udao:pk'), sk);

// Preview: outbound HTTPS goes through a proxy, so the indexer link is cut at the provider instead of the socket.
let offline = false;
function cuttable(p: any) {
  return new Proxy(p, { get(t, k) { const v = t[k]; return typeof v !== 'function' ? v : (...a: unknown[]) => offline ? new Promise((_r, rej) => setTimeout(() => rej(new Error('network down (simulated)')), 3000)) : v.apply(t, a); } });
}
const logger = pino({ level: process.env.LOGLEVEL ?? 'warn' });
// WALLET_URL: use the long-lived wallet daemon (test/wallet-daemon.ts), like a browser DApp uses Lace.
async function remoteWallet(url: string) {
  const call = async (p: string, b?: unknown) => { const r = await fetch(url + p, { method: b ? 'POST' : 'GET', body: b ? JSON.stringify(b) : undefined }); const j = await r.json(); if (!r.ok) throw new Error('wallet: ' + j.error); return j; };
  const k = await call('/keys');
  return { supportedEras: ['v9'], getCoinPublicKey: () => k.coin, getEncryptionPublicKey: () => k.enc,
    balanceTx: async (tx: any, ttl?: Date) => { const j = await call('/balance', { era: tx.era, hex: Buffer.from(tx.serialize()).toString('hex'), ttl: ttl?.toISOString() }); return LedgerTransaction.fromBytes(j.era, 'Finalized', Buffer.from(j.hex, 'hex')); },
    submitTx: async (tx: any) => (await call('/submit', { era: tx.era, hex: Buffer.from(tx.serialize()).toString('hex') })).txId,
    stop: async () => {} };
}
const wallet: any = process.env.WALLET_URL ? await remoteWallet(process.env.WALLET_URL) : await MidnightWalletProvider.build(logger, env as any, SEED);
if (process.argv[2] === 'address') { console.log('ADDRESS', (wallet as any).unshieldedKeystore.getBech32Address().asString()); process.exit(0); }
if (!process.env.WALLET_URL) await wallet.start(true);
const zk = new NodeZkConfigProvider(ZK);
const providers: any = createMidnightProviders({
  privateStateProvider: levelPrivateStateProvider({ privateStateStoreName: 'ps', signingKeyStoreName: 'ps-signing-keys',
    privateStoragePasswordProvider: () => 'Device-Local-Pass#2026!', accountId: wallet.getCoinPublicKey() } as any),
  publicDataProvider: PREVIEW ? cuttable(indexerPublicDataProvider(env.indexer, env.indexerWS)) : indexerPublicDataProvider(`http://localhost:${IDX}/api/v4/graphql`, `ws://localhost:${IDX}/api/v4/graphql/ws`),
  zkConfigProvider: zk, proofProvider: httpClientProofProvider(env.proofServer, zk),
  walletProvider: wallet, midnightProvider: wallet, config: { networkId: env.networkId, ttlSeconds: Number(process.env.TTL ?? 3600) },
} as any);
log('wallet synced');

const cutNow = (why: string) => {
  if (CUT === 'net') {
    log(`${why} -> network to the indexer cut now; user gives up after 8 s`);
    if (PREVIEW) offline = true; else { proxy!.close(); for (const s of socks) s.destroy(); }
    setTimeout(() => { log('closed by user'); process.exit(0); }, 8000);
  } else { log(`${why} -> tab closed now`); process.exit(137); }
};
const guard = createCallGuard(providers, {
  indexerUri: `http://localhost:${IDX}/api/v4/graphql`,
  journal: new FileJournalStore(path.join(process.cwd(), 'call-guard-journal'), 'Device-Journal-Pass#2026!'),
  onEvent: (e) => {
    if (e.kind === 'journal') { log(`journal ${e.entry.id.slice(0, 8)} written (${e.entry.circuitId})`); if (CUT === 'before-submit') cutNow('before submit'); }
    if (e.kind === 'submitted') { log(`submitted ${e.entry.txIds?.[0]?.slice(0, 12)}…`); if (CUT === 'after-submit' || CUT === 'net') cutNow('after submit'); }
    if (e.kind === 'settled') log(`settled ${('id' in e.entry ? e.entry.id : e.entry.key).slice(0, 8)}: ${e.outcome} — ${e.detail} (${(e.ms / 1000).toFixed(2)} s)`);
  },
});
const addr = () => fs.readFileSync(ADDR, 'utf8').trim();
const local = () => providers.privateStateProvider.forContract(addr()).get(PSID);
const ledger = async () => V.ledger((await providers.publicDataProvider.queryContractState(addr())).contractState.deserialize({ v9: ContractState }).data);

async function plain(circuitId: string, args: unknown[] = []) {
  const t = performance.now();
  if (CUT === 'after-submit' || CUT === 'net') {
    const inner = providers.midnightProvider; const mp = Object.create(inner);
    mp.submitTx = async (tx: any) => { const id = await inner.submitTx.call(inner, tx); log(`submitted ${String(id).slice(0, 12)}…`); cutNow('after submit'); return id; };
    providers.midnightProvider = mp;
  }
  const r = await submitCallTx(providers, { compiledContract: compiled, contractAddress: addr(), circuitId, privateStateId: PSID, args } as any);
  log(`${circuitId} OK ${r.public.status} ${((performance.now() - t) / 1000).toFixed(2)} s`);
}
async function guarded(circuitId: string, args: unknown[] = []) {
  const t = performance.now();
  const r = await guard.callTx({ compiledContract: compiled, contractAddress: addr(), circuitId, privateStateId: PSID, args });
  log(`${circuitId} OK ${r.status} ${((performance.now() - t) / 1000).toFixed(2)} s (guarded)`);
}

const [cmd, ...args] = process.argv.slice(2);
try {
  if (cmd === 'deploy') {
    const d = await deployContract(providers, { compiledContract: compiled, privateStateId: PSID, initialPrivateState: createVotingPrivateState(new Uint8Array(randomBytes(32))) } as any);
    fs.writeFileSync(ADDR, d.deployTxData.public.contractAddress); log('deployed', d.deployTxData.public.contractAddress);
  } else if (cmd === 'init') {
    const now = BigInt(Math.floor(Date.now() / 1000));
    await plain('initialize', ['Should we test?', now + BigInt(args[0]), now + BigInt(args[1])]);
  } else if (cmd === 'pk') {
    let p = await local(); if (!p) { p = createVotingPrivateState(new Uint8Array(randomBytes(32))); await providers.privateStateProvider.forContract(addr()).set(PSID, p); }
    log('PK', Buffer.from(pkOf(p.secretKey)).toString('hex'));
  } else if (cmd === 'add') await plain('addVoter', [new Uint8Array(Buffer.from(args[0], 'hex'))]);
  else if (cmd === 'advance') await plain('advanceToReveal');
  else if (cmd === 'commit') args[1] === '--plain' ? await plain('voteCommit', [args[0] === 'yes']) : await guarded('voteCommit', [args[0] === 'yes']);
  else if (cmd === 'reveal') args[0] === '--plain' ? await plain('voteReveal') : await guarded('voteReveal');
  else if (cmd === 'reconcile') { const r = await guard.reconcile(); if (!r.length) log('reconcile: nothing journaled'); }
  else if (cmd === 'doctor') { const p = (await guard.pending()).entries; log(p.length ? p.map((e) => `${e.id.slice(0, 8)} ${e.circuitId} phase=${e.phase} tx=${e.txIds?.[0]?.slice(0, 12) ?? '-'} ttl=${e.ttl ?? '-'}`).join('\n') : 'doctor: nothing journaled'); }
  else if (cmd === 'state') { const l: any = await ledger(); const p = await local();
    log(`ledger state=${['setup', 'commit', 'reveal', 'final'][l.state]} yes=${l.yes} no=${l.no} | local voterState=${p ? ['initial', 'committed', 'revealed'][p.voterState] : 'NONE'} vote=${p?.vote}`); }
  else throw new Error('cmd?');
} catch (e) { log('ERR', (e as any)?.constructor?.name, short(e)); if (process.env.DEBUG) console.log(inspect(e).slice(0, 2000)); }
if (CUT !== 'net') { await wallet.stop().catch(() => {}); process.exit(0); }
