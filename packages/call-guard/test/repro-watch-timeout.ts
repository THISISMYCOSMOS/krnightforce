// Repro: watchForTxData(txId, { timeout }) never settles for a tx that never lands.
// node test/repro-watch-timeout.ts
//
// Uses the real @midnightntwrk/midnight-js-indexer-public-data-provider (the version in node_modules)
// against a mock GraphQL indexer on 127.0.0.1 that answers every TX_ID_QUERY with an explicit empty list,
// i.e. "this transaction is not on chain". Nothing is sent to Preview or to a devnet.
//
// Cases (each observed for OBSERVE_MS; a case "hangs" if the promise has not settled by then):
//   A  { timeout: BOUND }    the call call-guard 0.0.2 made (12/19 Preview finding)
//   B  { maxWaitMs: BOUND }  the option the 6.x WatchOptions type actually declares
//   C  no options            documented to wait indefinitely
// Exit code 0 when the observations match the expectation written below; 1 otherwise.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { indexerPublicDataProvider } from '@midnightntwrk/midnight-js-indexer-public-data-provider';

const BOUND = 1500;
const OBSERVE_MS = Number(process.env.OBSERVE_MS ?? 6000);
const POLL = 200;
const TX = '00'.repeat(32) + 'deadbeef'; // never lands

const pkgVer = (n: string) =>
  JSON.parse(readFileSync(new URL(`../node_modules/${n}/package.json`, import.meta.url), 'utf8')).version;

// Mock indexer: every query gets {"data":{"transactions":[]}} (explicit empty answer). Counts requests.
let polls = 0;
const server = createServer((rq, rs) => {
  let body = '';
  rq.on('data', (c) => (body += c));
  rq.on('end', () => {
    if (body.includes('TX_ID_QUERY')) polls++;
    rs.writeHead(200, { 'content-type': 'application/json' });
    rs.end(JSON.stringify({ data: { transactions: [] } }));
  });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const port = (server.address() as AddressInfo).port;

// The provider wants a WebSocket for subscriptions. graphql-ws connects lazily and watchForTxData only polls
// over HTTP, so no socket is opened in this repro.

type Outcome = { settled: 'resolved' | 'rejected' | 'hang'; ms: number; detail: string; polls: number };
async function run(label: string, options: unknown): Promise<Outcome> {
  const pdp = indexerPublicDataProvider({
    queryURL: `http://127.0.0.1:${port}/api/v4/graphql`,
    subscriptionURL: `ws://127.0.0.1:${port}/api/v4/graphql/ws`,
    webSocket: WebSocket as any,
    pollInterval: POLL,
  } as any);
  polls = 0;
  const t0 = performance.now();
  let out: Outcome;
  try {
    // `as any` mirrors 0.0.2: the options object was not checked against WatchOptions at the call site.
    const p = (pdp.watchForTxData as any)(TX, options).then(
      (v: unknown) => ({ settled: 'resolved' as const, detail: JSON.stringify(v).slice(0, 80) }),
      (e: any) => ({ settled: 'rejected' as const, detail: `${e?.name}: ${e?.message}` }),
    );
    const timer = new Promise<{ settled: 'hang'; detail: string }>((r) =>
      setTimeout(() => r({ settled: 'hang', detail: `still pending after ${OBSERVE_MS} ms` }), OBSERVE_MS));
    const r = await Promise.race([p, timer]);
    out = { ...r, ms: Math.round(performance.now() - t0), polls };
  } finally {
    await (pdp as any).dispose?.().catch(() => {});
  }
  console.log(`${label.padEnd(26)} -> ${out.settled.padEnd(8)} ${String(out.ms).padStart(5)} ms  polls=${out.polls}  ${out.detail}`);
  return out;
}

console.log(`midnight-js-indexer-public-data-provider ${pkgVer('@midnightntwrk/midnight-js-indexer-public-data-provider')}, ` +
  `midnight-js-types ${pkgVer('@midnightntwrk/midnight-js-types')}, node ${process.version}`);
console.log(`mock indexer 127.0.0.1:${port} answers every TX_ID_QUERY with transactions: [] ; bound=${BOUND} ms observe=${OBSERVE_MS} ms poll=${POLL} ms`);

const a = await run(`A { timeout: ${BOUND} }`, { timeout: BOUND });
const b = await run(`B { maxWaitMs: ${BOUND} }`, { maxWaitMs: BOUND });
const c = await run('C (no options)', undefined);
server.close();

// Expectation (from reading the 6.0.0 source): `timeout` is not a WatchOptions key, so it is ignored and A
// behaves like C (never settles, keeps polling). `maxWaitMs` bounds the wait with WatchTimeoutError.
const ok =
  a.settled === 'hang' && a.polls > 2 &&
  c.settled === 'hang' &&
  b.settled === 'rejected' && /WatchTimeout|within 1500 ms/.test(b.detail) && b.ms < BOUND + 1000;
console.log(ok
  ? 'RESULT: reproduced. { timeout } is silently ignored (A hangs like C); { maxWaitMs } rejects at the bound (B).'
  : 'RESULT: expectation NOT met; read the lines above.');
process.exit(ok ? 0 : 1);
