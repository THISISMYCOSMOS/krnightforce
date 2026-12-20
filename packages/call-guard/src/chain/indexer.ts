// Reads the chain from the indexer's GraphQL endpoint (v4). Browser and Node: fetch only.
// observe() asks, in ONE request, for the latest block time and for each tx id. It returns found: null only when the
// indexer explicitly answered with empty lists. Any failure (HTTP, GraphQL error, malformed data, timeout) throws, and
// the caller treats it as "no answer" (offline), never as "not found".
//
// Why one request is safe even if the server resolves the fields in any order: a tx can only land in a block whose time
// is <= its TTL, and the indexer indexes blocks in order. If the block time we read is past TTL + margin (2 min), the
// block holding the tx (if any) was indexed at least 2 min of chain time earlier, so the tx lookup must see it.
import type { ChainAnswer, TxStatus } from '../core/decide.ts';

export interface ChainReader {
  observe(txIds: string[]): Promise<ChainAnswer>;
  /** Hash of block 0: tells networks apart (a devnet restart or a testnet reset changes it). */
  genesis(): Promise<string>;
}

const STATUS: Record<string, TxStatus> = { SUCCESS: 'SucceedEntirely', PARTIAL_SUCCESS: 'FailFallible', FAILURE: 'FailEntirely' };
const HEX = /^[0-9a-fA-F]+$/;

export function indexerChain(uri: string, timeoutMs = 10_000): ChainReader {
  async function post(query: string, variables: Record<string, unknown> = {}) {
    const r = await fetch(uri, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) throw new Error(`indexer HTTP ${r.status}`);
    const j = await r.json();
    if (j?.errors?.length) throw new Error(`indexer error: ${String(j.errors[0]?.message ?? 'unknown').slice(0, 120)}`);
    if (!j?.data) throw new Error('indexer returned no data');
    return j.data;
  }
  let genesis: Promise<string> | undefined;
  return {
    async observe(txIds) {
      if (!txIds.length) throw new Error('observe: no tx ids');
      for (const id of txIds) if (!HEX.test(id)) throw new Error(`observe: tx id is not hex: ${id.slice(0, 20)}`);
      const vars: Record<string, unknown> = {};
      const fields = txIds.map((id, i) => { vars[`i${i}`] = id; return `t${i}: transactions(offset: { identifier: $i${i} }) { block { height } ... on RegularTransaction { transactionResult { status } } }`; });
      const q = `query (${txIds.map((_, i) => `$i${i}: HexEncoded!`).join(', ')}) { block { height timestamp } ${fields.join(' ')} }`;
      const d = await post(q, vars);
      const ts = d?.block?.timestamp;
      if (typeof ts !== 'number') throw new Error('indexer returned no block timestamp');
      const time = new Date(ts < 1e12 ? ts * 1000 : ts);
      for (let i = 0; i < txIds.length; i++) {
        const list = d[`t${i}`];
        if (!Array.isArray(list)) throw new Error(`indexer returned no list for tx ${txIds[i].slice(0, 16)}`);
        if (!list.length) continue;
        const raw = list[0]?.transactionResult?.status;
        const status = STATUS[raw];
        if (!status) throw new Error(`indexer returned unknown status ${String(raw)}`);
        return { time, found: { txId: txIds[i], status, blockHeight: list[0]?.block?.height } };
      }
      return { time, found: null };
    },
    genesis() {
      genesis ??= post('{ block(offset: { height: 0 }) { hash } }').then((d) => {
        const h = d?.block?.hash; if (typeof h !== 'string' || !h) throw new Error('indexer returned no genesis hash'); return h;
      }).catch((e) => { genesis = undefined; throw e; });
      return genesis;
    },
  };
}
