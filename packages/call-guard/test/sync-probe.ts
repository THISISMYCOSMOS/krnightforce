// How long does a fresh wallet take to sync on Preview? node test/sync-probe.ts (NET=preview)
import fs from 'node:fs'; import path from 'node:path';
import WebSocket from 'ws'; import pino from 'pino';
import { MidnightWalletProvider } from '@midnightntwrk/testkit-js';
(globalThis as any).WebSocket ??= WebSocket;
const HERE = path.dirname(new URL(import.meta.url).pathname);
const env = { walletNetworkId: 'preview', networkId: 'preview', indexer: 'https://indexer.preview.midnight.network/api/v4/graphql', indexerWS: 'wss://indexer.preview.midnight.network/api/v4/graphql/ws',
  node: 'https://rpc.preview.midnight.network', nodeWS: 'wss://rpc.preview.midnight.network', proofServer: 'http://localhost:6300', faucet: undefined };
const seed = fs.readFileSync(path.join(HERE, '..', '.preview-seed'), 'utf8').trim();
const w: any = await MidnightWalletProvider.build(pino({ level: 'warn' }), env as any, seed);
await w.start(false);
const t0 = Date.now(); let last = 0;
w.wallet.state().subscribe((s: any) => {
  if (Date.now() - last < 30000) return; last = Date.now();
  const p = (x: any) => x?.progress ? `${x.progress.isStrictlyComplete()}:${JSON.stringify(x.progress, (_k, v) => typeof v === "bigint" ? String(v) : v).slice(0, 200)}` : "?";
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s shielded=${p(s.shielded)} unshielded=${p(s.unshielded)} dust=${p(s.dust)} protocol=${s.protocol?._tag} night=${JSON.stringify(s.unshielded?.balances ?? {})} dust=${s.dust?.balance?.(new Date())}`);
  if (s.shielded.progress.isStrictlyComplete() && s.unshielded.progress.isStrictlyComplete() && s.dust.progress.isStrictlyComplete()) { console.log('SYNCED'); process.exit(0); }
});
setTimeout(() => { console.log('gave up 20 min'); process.exit(1); }, 1_200_000);
