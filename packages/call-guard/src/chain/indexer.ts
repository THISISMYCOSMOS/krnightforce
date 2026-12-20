// Reads the chain from the indexer's GraphQL endpoint (v4). Browser and Node: fetch only.
// observe() returns found: null only when the indexer explicitly answered with empty lists. Any failure (HTTP,
// GraphQL error, malformed data, timeout, a head that went backwards) throws, and the caller treats it as
// "no answer" (offline), never as "not found".
//
// Read order (docs/INVARIANTS.md I1). observe() makes TWO requests, strictly one after the other:
//   R1  { block { height timestamp hash } }                    -> head H1, chain time T1, hash1
//   R2  head: block { height }                                 -> H2, must be >= H1
//       at: block(offset: { height: H1 }) { hash }             -> must equal hash1 (same chain, same block)
//       g:  block(offset: { height: 0 }) { hash }              -> network (genesis), I14
//       t0..tn: transactions(offset: { identifier }) ...       -> the lookups
// The answer's time is T1 (from R1); found: null is taken only from R2.
//
// Why: a tx can only land in a block whose time is <= its TTL, so if T1 > TTL + margin, any block holding the tx has
// a height < H1. The indexer indexes blocks in order, a block together with its transactions, and its indexed height
// never goes back. R2 starts after R1 has finished, so every field of R2, the lookups included, is resolved against an
// indexed height >= H1: the block holding the tx, if any, is visible to the lookup. The order of fields INSIDE R2 does
// not matter. (The old single request was wrong while the indexer was catching up: the lookup could be resolved at
// an older height than the block field in the same request, giving "empty" next to a time past TTL + margin.)
// Premises: the indexer commits a block together with its transactions, and one indexer's height never goes back.
// H2 >= H1 and the hash at H1 are checked so that R2 is answered by an indexer that holds block H1 of the same chain
// (a lagging replica, a network reset or a reorg between R1 and R2 makes them fail: no answer).
//
// Residual risk (documented, not solved): behind a load balancer with replicas at different heights, R2 could reach
// a replica that is itself catching up THROUGH H1 while R2 runs: head/at resolved after it reached H1, the lookups
// before. The checks above narrow this to "a replica that crossed H1 during R2"; they cannot exclude it, because GraphQL
// gives no order between sibling fields. Point indexerUri at one indexer (or sticky sessions) to remove it.
// Per-call detail (read only, Fable triage fix 4): the lookup also asks transactionResult.segments { id success } and
// contractActions { __typename address ... on ContractCall { entryPoint } } (field names checked against the Preview
// v4 schema by introspection, 2026-12-20). They go into ChainAnswer.found as segments / calls, are shown in event and
// result detail, and are never used to decide: a missing or malformed one is left out, never an error.
import type { ChainAnswer, TxStatus, Segment, ContractCallInfo } from '../core/decide.ts';

export interface ChainReader {
  /** One explicit answer for these tx ids, with the chain time and the network (genesis hash) it was read on. Throws when there is no explicit answer. */
  observe(txIds: string[]): Promise<ChainAnswer>;
  /** Hash of block 0: tells networks apart (a devnet restart or a testnet reset changes it). Not cached. */
  genesis(): Promise<string>;
}

const STATUS: Record<string, TxStatus> = { SUCCESS: 'SucceedEntirely', PARTIAL_SUCCESS: 'FailFallible', FAILURE: 'FailEntirely' };
/** When an id has several results (the same bytes can land again after a FailEntirely), the best one wins. */
const RANK: Record<TxStatus, number> = { SucceedEntirely: 0, FailFallible: 1, FailEntirely: 2 };
const HEX = /^[0-9a-fA-F]+$/;
/** Detail only: well-formed items are kept, anything else is dropped (undefined when nothing usable). */
function segmentsOf(x: unknown): Segment[] | undefined {
  if (!Array.isArray(x)) return undefined;
  const out = x.filter((g) => Number.isSafeInteger(g?.id) && typeof g?.success === 'boolean').map((g) => ({ id: g.id as number, success: g.success as boolean }));
  return out.length ? out : undefined;
}
function callsOf(x: unknown): ContractCallInfo[] | undefined {
  if (!Array.isArray(x)) return undefined;
  const out = x.filter((c) => typeof c?.address === 'string' && c.address).map((c) => ({ kind: typeof c.__typename === 'string' ? c.__typename : 'ContractAction', address: c.address as string, ...(typeof c.entryPoint === 'string' ? { entryPoint: c.entryPoint as string } : {}) }));
  return out.length ? out : undefined;
}

type Fetch = (input: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export function indexerChain(uri: string, timeoutMs = 10_000, fetchImpl: Fetch = (u, i) => globalThis.fetch(u, i)): ChainReader {
  async function post(query: string, variables: Record<string, unknown> = {}) {
    const r = await fetchImpl(uri, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) throw new Error(`indexer HTTP ${r.status}`);
    const j = await r.json();
    if (j?.errors?.length) throw new Error(`indexer error: ${String(j.errors[0]?.message ?? 'unknown').slice(0, 120)}`);
    if (!j?.data) throw new Error('indexer returned no data');
    return j.data;
  }
  const hashOf = (b: any, what: string) => { const h = b?.hash; if (typeof h !== 'string' || !h) throw new Error(`indexer returned no ${what} hash`); return h; };
  return {
    async observe(txIds) {
      const ids = txIds.filter((id) => typeof id === 'string' && HEX.test(id));
      if (!ids.length) throw new Error(txIds.length ? `observe: no tx id is hex (${String(txIds[0]).slice(0, 20)}…)` : 'observe: no tx ids');
      // R1: chain time first.
      const d1 = await post('{ block { height timestamp hash } }');
      const h1 = d1?.block?.height, ts = d1?.block?.timestamp;
      if (!Number.isSafeInteger(h1) || h1 < 0) throw new Error('indexer returned no block height');
      if (typeof ts !== 'number' || !Number.isFinite(ts)) throw new Error('indexer returned no block timestamp');
      const hash1 = hashOf(d1.block, 'head block');
      const time = new Date(ts < 1e12 ? ts * 1000 : ts);
      // R2: lookups, network and the head again, strictly after R1.
      const vars: Record<string, unknown> = {};
      const fields = ids.map((id, i) => { vars[`i${i}`] = id; return `t${i}: transactions(offset: { identifier: $i${i} }) { block { height } ... on RegularTransaction { transactionResult { status segments { id success } } contractActions { __typename address ... on ContractCall { entryPoint } } } }`; });
      const q = `query (${ids.map((_, i) => `$i${i}: HexEncoded!`).join(', ')}) { head: block { height } at: block(offset: { height: ${h1} }) { hash } g: block(offset: { height: 0 }) { hash } ${fields.join(' ')} }`;
      const d = await post(q, vars);
      const h2 = d?.head?.height;
      if (!Number.isSafeInteger(h2) || h2 < h1) throw new Error(`indexer head went back (${h1} -> ${String(h2)}): no answer`);
      if (hashOf(d.at, `block ${h1}`) !== hash1) throw new Error(`indexer block ${h1} changed between two reads (network reset or reorg): no answer`);
      const network = hashOf(d.g, 'genesis');
      let found: ChainAnswer['found'] = null;
      for (let i = 0; i < ids.length; i++) {
        const list = d[`t${i}`];
        if (!Array.isArray(list)) throw new Error(`indexer returned no list for tx ${ids[i].slice(0, 16)}`);
        for (const item of list) {
          const raw = item?.transactionResult?.status;
          const status = STATUS[raw];
          if (!status) throw new Error(`indexer returned unknown status ${String(raw)}`);
          if (!found || RANK[status] < RANK[found.status]) {
            const segments = segmentsOf(item?.transactionResult?.segments), calls = callsOf(item?.contractActions);
            found = { txId: ids[i], status, blockHeight: item?.block?.height, ...(segments ? { segments } : {}), ...(calls ? { calls } : {}) };
          }
        }
      }
      return { time, found, network };
    },
    async genesis() {
      return hashOf((await post('{ block(offset: { height: 0 }) { hash } }'))?.block, 'genesis');
    },
  };
}
