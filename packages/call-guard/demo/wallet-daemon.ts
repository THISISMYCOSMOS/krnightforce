// T9 demo wallet (Lace stand-in). Copy of test/browser-devnet/wallet-daemon.ts with the seed and port configurable,
// so the demo does not share track B4's wallet (seed …01, :7777) — rule 6 of docs/WORK-TRACKS.md.
//   DEMO_SEED (default 0…03, a funded genesis seed of the local devnet; testkit's LocalTestEnvironment lists 01–04)
//   DEMO_WALLET_PORT (default 7787)
import http from 'node:http';
import WebSocket from 'ws'; import pino from 'pino';
import { MidnightWalletProvider } from '@midnightntwrk/testkit-js';
import { LedgerTransaction } from '@midnightntwrk/midnight-js-types';
import { firstValueFrom } from 'rxjs';
(globalThis as any).WebSocket ??= WebSocket;
const SEED = process.env.DEMO_SEED ?? '0'.repeat(63) + '3';
const PORT = Number(process.env.DEMO_WALLET_PORT ?? 7787);
const env = { walletNetworkId: 'undeployed', networkId: 'undeployed',
  indexer: 'http://localhost:8088/api/v4/graphql', indexerWS: 'ws://localhost:8088/api/v4/graphql/ws',
  node: 'http://localhost:9944', nodeWS: 'ws://localhost:9944', proofServer: 'http://localhost:6300', faucet: undefined };
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);
const w: any = await MidnightWalletProvider.build(pino({ level: process.env.LOGLEVEL ?? 'warn' }), env as any, SEED);
await w.start(true);
log('synced');
const body = (req: http.IncomingMessage) => new Promise<any>((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b ? JSON.parse(b) : {})); });
let queue = Promise.resolve(); // one balance/submit at a time: all pages share one seed (and its DUST)
const serial = <T>(f: () => Promise<T>) => { const p = queue.then(f, f); queue = p.then(() => {}, () => {}); return p; };
http.createServer(async (req, res) => {
  res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-headers', '*');
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
  try {
    let out: unknown;
    if (req.url === '/keys') out = { coin: w.getCoinPublicKey(), enc: w.getEncryptionPublicKey() };
    else if (req.url === '/balance') { const j = await body(req); out = await serial(async () => { const tx = LedgerTransaction.fromBytes(j.era, 'Unbound', Buffer.from(j.hex, 'hex'));
      const f = await w.balanceTx(tx, j.ttl ? new Date(j.ttl) : undefined); return { era: f.era, hex: Buffer.from(f.serialize()).toString('hex') }; }); log('balanced'); }
    else if (req.url === '/submit') { const j = await body(req); out = await serial(async () => { const tx = LedgerTransaction.fromBytes(j.era, 'Finalized', Buffer.from(j.hex, 'hex'));
      return { txId: await w.submitTx(tx) }; }); log('submitted', (out as any).txId); }
    else if (req.url === '/state') { const s: any = await firstValueFrom(w.wallet.state()); out = { dust: String(s.dust.balance(new Date())) }; }
    else { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out, (_k, v) => typeof v === 'bigint' ? String(v) : v));
  } catch (e) { log('ERR', req.url, String(e).slice(0, 300)); res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: String(e).slice(0, 500) })); }
}).listen(PORT, '127.0.0.1', () => log(`wallet daemon on :${PORT}`));
