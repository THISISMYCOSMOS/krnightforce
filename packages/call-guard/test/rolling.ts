// One-call harness for repeated cut trials (own contract: rolling commitment, private state {sk, seq}).
// Needs the wallet daemon (WALLET_URL). cwd = device dir.  node test/rolling.ts deploy|call [--plain]|reconcile|state|repair
import path from 'node:path'; import fs from 'node:fs'; import { randomBytes } from 'node:crypto';
import WebSocket from 'ws';
import { createMidnightProviders } from '@midnightntwrk/midnight-js-utils';
import { levelPrivateStateProvider } from '@midnightntwrk/midnight-js-level-private-state-provider';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnightntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnightntwrk/midnight-js-node-zk-config-provider';
import { deployContract, submitCallTx } from '@midnightntwrk/midnight-js-contracts';
import { LedgerTransaction } from '@midnightntwrk/midnight-js-types';
import { CompiledContract } from '@midnightntwrk/midnight-js-protocol/v9/compact-js';
import { ContractState } from '@midnightntwrk/midnight-js-protocol/v9/compact-runtime';
import * as R from './rolling/managed/contract/index.js';
import { createCallGuard, FileJournalStore, indexerChainTime } from '../src/index.ts';
import * as NA from './naive/A_FILE.ts'; import * as NB from './naive/B_FILE.ts'; import * as NC from './naive/C_informed.ts';
(globalThis as any).WebSocket ??= WebSocket;
const HERE = path.dirname(new URL(import.meta.url).pathname);
const ZK = path.join(HERE, 'rolling/managed');
const ADDR = path.join(process.cwd(), '..', 'rolling-addr.txt');
const PSID = 'rolling';
const T0 = Date.now();
const out = (o: Record<string, unknown>) => console.log('RESULT ' + JSON.stringify({ t: Date.now() - T0, ...o }, (_k, v) => typeof v === 'bigint' ? String(v) : v));
const ev = (s: string) => console.log(`EVENT ${Date.now() - T0} ${s}`);
const IDX = process.env.NET === 'preview' ? 'https://indexer.preview.midnight.network/api/v4/graphql' : 'http://localhost:8088/api/v4/graphql';
const NETID = process.env.NET === 'preview' ? 'preview' : 'undeployed';
let offline = !!process.env.CUT_NET_FROM_START;
const cuttable = (p: any) => new Proxy(p, { get(t, k) { const v = t[k]; return typeof v !== 'function' ? v : (...a: unknown[]) => offline ? new Promise((_r, rej) => setTimeout(() => rej(new Error('network down (simulated)')), 3000)) : v.apply(t, a); } });
const url = process.env.WALLET_URL!;
const call = async (p: string, b?: unknown) => { const r = await fetch(url + p, { method: b ? 'POST' : 'GET', body: b ? JSON.stringify(b) : undefined }); const j = await r.json(); if (!r.ok) throw new Error('wallet: ' + j.error); return j; };
const k = await call('/keys');
const wallet: any = { supportedEras: ['v9'], getCoinPublicKey: () => k.coin, getEncryptionPublicKey: () => k.enc,
  balanceTx: async (tx: any, ttl?: Date) => { const j = await call('/balance', { era: tx.era, hex: Buffer.from(tx.serialize()).toString('hex'), ttl: ttl?.toISOString() }); ev('balanced'); return LedgerTransaction.fromBytes(j.era, 'Finalized', Buffer.from(j.hex, 'hex')); },
  submitTx: async (tx: any) => { ev('handing'); if (process.env.DROP_AT_HAND) await new Promise(() => {}); const id = (await call('/submit', { era: tx.era, hex: Buffer.from(tx.serialize()).toString('hex') })).txId; ev('submitted ' + id); if (process.env.CUT_NET_AFTER_SUBMIT) { offline = true; ev('network cut'); } return id; } };
const zk = new NodeZkConfigProvider(ZK);
const witnesses = { secretKey: ({ privateState: p }: any) => [p, p.sk], currentSeq: ({ privateState: p }: any) => [p, p.seq], rolled: ({ privateState: p }: any) => [{ ...p, seq: p.seq + 1n }, []] };
const compiled = CompiledContract.make('Rolling', R.Contract).pipe(CompiledContract.withWitnesses(witnesses as any), CompiledContract.withCompiledFileAssets(ZK));
const providers: any = createMidnightProviders({
  privateStateProvider: levelPrivateStateProvider({ privateStateStoreName: 'ps', signingKeyStoreName: 'ps-signing-keys', privateStoragePasswordProvider: () => 'Device-Local-Pass#2026!', accountId: k.coin } as any),
  publicDataProvider: cuttable(indexerPublicDataProvider(IDX, IDX.replace(/^http/, 'ws') + '/ws')),
  zkConfigProvider: zk, proofProvider: httpClientProofProvider('http://localhost:6300', zk),
  walletProvider: wallet, midnightProvider: wallet, config: { networkId: NETID, ttlSeconds: Number(process.env.TTL ?? 600) } } as any);
const chainT = indexerChainTime(IDX); const NAIVE: Record<string, any> = { '--a': NA, '--b': NB, '--c': NC };
const guard = createCallGuard(providers, { journal: new FileJournalStore(path.join(process.cwd(), 'journal'), 'Device-Journal-Pass#2026!'), coinCheck: false, ttlMarginMs: 60_000,
  chainTime: () => offline ? Promise.reject(new Error('network down (simulated)')) : chainT(),
  onEvent: (e: any) => ev(e.kind === 'settled' ? `settled ${e.outcome} ${e.detail}` : e.kind) });
const ndir = (f: string) => path.join(process.cwd(), 'naive' + f.slice(1));
const njournal = (f: string) => fs.existsSync(ndir(f)) ? fs.readdirSync(ndir(f)).filter((x) => x.endsWith('.json')).length : 0;
const addr = () => fs.readFileSync(ADDR, 'utf8').trim();
const ps = () => providers.privateStateProvider.forContract(addr());
const chain = async () => R.ledger((await providers.publicDataProvider.queryContractState(addr())).contractState.deserialize({ v9: ContractState }).data);
const [cmd, flag] = process.argv.slice(2);
try {
  if (cmd === 'deploy') {
    const sk = new Uint8Array(randomBytes(32));
    const d = await deployContract(providers, { compiledContract: compiled, privateStateId: PSID, initialPrivateState: { sk, seq: 0n } } as any);
    fs.writeFileSync(ADDR, d.deployTxData.public.contractAddress); fs.writeFileSync(ADDR + '.sk', Buffer.from(sk).toString('hex'));
    out({ deployed: d.deployTxData.public.contractAddress });
  } else if (cmd === 'adopt') { // give this device the deployer's private state (device dirs share one contract)
    await ps().set(PSID, { sk: new Uint8Array(Buffer.from(fs.readFileSync(ADDR + '.sk', 'utf8').trim(), 'hex')), seq: BigInt((await chain()).uses) }); out({ adopted: true });
  } else if (cmd === 'call') {
    if (NAIVE[flag]) { await NAIVE[flag].journaledCall(providers, { compiledContract: compiled, contractAddress: addr(), circuitId: 'use', privateStateId: PSID }, ndir(flag)); ev('saved'); out({ ok: true }); }
    else if (flag === '--plain') { const r = await submitCallTx(providers, { compiledContract: compiled, contractAddress: addr(), circuitId: 'use', privateStateId: PSID } as any); ev('saved'); out({ ok: r.public.status }); }
    else { const r = await guard.callTx({ compiledContract: compiled, contractAddress: addr(), circuitId: 'use', privateStateId: PSID }); ev('saved'); out({ ok: r.status }); }
  } else if (cmd === 'reconcile' && NAIVE[flag]) { out({ reconcile: [{ outcome: await NAIVE[flag].recover(providers, addr(), PSID, ndir(flag)) }] }); }
  else if (cmd === 'reconcile') { const r = await guard.reconcile(); out({ reconcile: r.map((x) => ({ outcome: x.outcome, detail: x.detail, ms: Math.round(x.ms) })) }); }
  else if (cmd === 'state') { const c: any = await chain(); const p = await ps().get(PSID); out({ uses: c.uses, seq: p?.seq ?? null, journal: (await guard.pending()).entries.length, a: njournal('--a'), b: njournal('--b'), c: njournal('--c') }); }
  else if (cmd === 'repair') { const c: any = await chain(); const p = await ps().get(PSID); await ps().set(PSID, { ...p, seq: BigInt(c.uses) }); out({ repaired: true }); }
} catch (e) { out({ err: String((e as any)?.message ?? e).split('\n')[0].slice(0, 200) }); }
process.exit(0);
