// Live premises check against the real Preview indexer. READ ONLY: queries only, never sends a transaction.
// Run: node test/indexer-live.ts [indexerUri]   (>= 1 s between requests; 100 observe() rounds take ~3 min)
import { indexerChain } from '../src/chain/indexer.ts';

const URI = process.argv[2] ?? 'https://indexer.preview.midnight.network/api/v4/graphql';
const ROUNDS = Number(process.env.ROUNDS ?? 100);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let last = 0;
let retries = 0;
async function gql(query: string, variables: Record<string, unknown> = {}): Promise<any> {
  for (let a = 1; ; a++) {
    try { return await gql1(query, variables); } catch (e: any) {
      if (a >= 3 || !/timeout|fetch failed/i.test(String(e?.message ?? e) + String(e?.name))) throw e;
      retries++; console.log(`  transport retry ${a} (${e?.name}: ${e?.message}) -- not a premise result`);
    }
  }
}
async function gql1(query: string, variables: Record<string, unknown> = {}) {
  const wait = last + 1100 - Date.now(); if (wait > 0) await sleep(wait); last = Date.now();
  const r = await fetch(URI, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(15000) });
  const text = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${text.slice(0, 200)}`);
  return JSON.parse(text);
}
// Rate-limited fetch for the reader under test too.
const chain = indexerChain(URI, 15000, async (u, i) => { const w = last + 1100 - Date.now(); if (w > 0) await sleep(w); last = Date.now(); return globalThis.fetch(u, i); });
const results: [string, boolean, string][] = [];
const rec = (name: string, ok: boolean, ev: string) => { results.push([name, ok, ev]); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${ev}`); };
console.log(`indexer ${URI}\nstart ${new Date().toISOString()}`);

// Find a real tx identifier: walk back from the head until a block holds a RegularTransaction.
let known: { id: string; height: number; raw: any } | null = null;
const head = (await gql('{ block { height hash } }')).data.block;
console.log(`head ${head.height} ${head.hash}`);
for (let h = head.height; h > head.height - 400 && !known; h--) {
  const d = await gql(`{ block(offset:{height:${h}}) { height transactions { __typename ... on RegularTransaction { identifiers transactionResult { status } } } } }`);
  const tx = d.data?.block?.transactions?.find((t: any) => t.identifiers?.length);
  if (tx) known = { id: tx.identifiers[0], height: h, raw: tx };
}
if (!known) { console.log('no regular tx found in last 400 blocks'); process.exit(2); }
console.log(`known tx ${known.id} @ block ${known.height}: ${JSON.stringify(known.raw)}`);

// P2: unknown identifier -> explicit empty list (raw) and found:null (reader)
const unknown = 'ab'.repeat(32);
const raw = await gql('query($i: HexEncoded!){ transactions(offset:{identifier:$i}) { block { height } } }', { i: unknown });
rec('P2 unknown id: raw answer is explicit []', Array.isArray(raw.data?.transactions) && raw.data.transactions.length === 0 && !raw.errors, JSON.stringify(raw));
const a2 = await chain.observe([unknown]);
rec('P2 unknown id: observe() found===null', a2.found === null, `found=${JSON.stringify(a2.found)} time=${a2.time.toISOString()}`);

// P1: known tx found with status via reader
const a1 = await chain.observe([known.id]);
const expect = ({ SUCCESS: 'SucceedEntirely', PARTIAL_SUCCESS: 'FailFallible', FAILURE: 'FailEntirely' } as any)[known.raw.transactionResult?.status];
rec('P1 known tx found with status', a1.found?.txId === known.id && a1.found.status === expect && a1.found.blockHeight === known.height, `found=${JSON.stringify(a1.found)} expected status=${expect} height=${known.height}`);
const a1b = await chain.observe([unknown, known.id]);
rec('P1 known tx found next to an unknown id', a1b.found?.txId === known.id, `found=${JSON.stringify(a1b.found)}`);

// P5 (rc4, Fable triage fix 4): the lookup's per-call detail (segments, contract actions) is accepted by this indexer's
// schema and observe() carries it as the raw query shows it. Detail only: P1 above already checked the status.
const rawDetail = await gql('query($i: HexEncoded!){ transactions(offset:{identifier:$i}) { ... on RegularTransaction { transactionResult { status segments { id success } } contractActions { __typename address ... on ContractCall { entryPoint } } } } }', { i: known.id });
const rd = rawDetail.data?.transactions?.[0];
const wantSeg = Array.isArray(rd?.transactionResult?.segments) && rd.transactionResult.segments.length ? rd.transactionResult.segments.map((g: any) => ({ id: g.id, success: g.success })) : undefined;
const wantCalls = Array.isArray(rd?.contractActions) && rd.contractActions.length ? rd.contractActions.map((c: any) => ({ kind: c.__typename, address: c.address, ...(c.entryPoint ? { entryPoint: c.entryPoint } : {}) })) : undefined;
rec('P5 per-call detail (segments, contractActions) accepted and carried by observe()', !rawDetail.errors && JSON.stringify(a1.found?.segments) === JSON.stringify(wantSeg) && JSON.stringify(a1.found?.calls) === JSON.stringify(wantCalls),
  `raw=${JSON.stringify(rd)} observe.segments=${JSON.stringify(a1.found?.segments)} observe.calls=${JSON.stringify(a1.found?.calls)}`);

// P4: genesis
const g = await gql('{ block(offset:{height:0}) { height hash } }');
const gh = g.data?.block?.hash;
const gr = await chain.genesis();
rec('P4 genesis hash readable (height 0)', typeof gh === 'string' && /^[0-9a-f]{64}$/.test(gh) && g.data.block.height === 0 && gr === gh && a1.network === gh, `hash=${gh} genesis()=${gr} observe.network=${a1.network}`);
console.log('P4 "two networks differ" needs a second network (devnet): not checked here (Preview only).');

// P3: two-step read, repeated. Raw R1/R2 replicate the shape in src/chain/indexer.ts, and observe() runs the real code.
let bad: string[] = [], hmax = 0, throws: string[] = [], transport: string[] = [];
for (let n = 1; n <= ROUNDS; n++) {
  const r1 = (await gql('{ block { height timestamp hash } }')).data.block;
  const r2 = (await gql(`{ head: block { height } at: block(offset:{height:${r1.height}}) { hash } g: block(offset:{height:0}) { hash } }`)).data;
  if (r2.head.height < r1.height) bad.push(`#${n} head went back ${r1.height}->${r2.head.height}`);
  if (r2.at?.hash !== r1.hash) bad.push(`#${n} hash@${r1.height} ${r2.at?.hash} != ${r1.hash}`);
  if (r1.height < hmax) bad.push(`#${n} R1 height not monotonic ${hmax}->${r1.height}`);
  hmax = Math.max(hmax, r1.height);
  try { await chain.observe([unknown]); } catch (e: any) { (/timeout|fetch failed|HTTP 5/i.test(e.message) ? transport : throws).push(`#${n} ${e.message}`); }
  if (n % 20 === 0) console.log(`  ..${n}/${ROUNDS} h=${r1.height}`);
}
rec(`P3 ${ROUNDS} raw R1/R2 rounds: R2.head>=R1.height, same hash at H1, R1 monotonic`, bad.length === 0, bad.length ? bad.slice(0, 10).join(' | ') : `0 violations, final height ${hmax}`);
rec(`P3 ${ROUNDS} observe() calls: no premise-check throw (head back / hash change / bad data)`, throws.length === 0, `${throws.length} premise throws ${throws.slice(0, 10).join(' | ')}; transport failures (timeout, fail-closed as designed, not premise): ${transport.length} ${transport.join(' | ')}`);

console.log(`end ${new Date().toISOString()}\n${results.filter((r) => r[1]).length}/${results.length} PASS`);
process.exit(results.every((r) => r[1]) ? 0 : 1);
