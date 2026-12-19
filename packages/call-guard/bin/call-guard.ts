#!/usr/bin/env node
// call-guard doctor: read-only look at a device's journal. With --indexer, also asks the chain about each tx.
//   CALL_GUARD_PASSWORD=... node bin/call-guard.ts doctor --journal <dir> [--indexer http://host/api/v4/graphql]
// Settling (saving or dropping) is done by the DApp itself with guard.reconcile(): only it can open its private-state store.
import { FileJournalStore } from '../src/journal.ts';

const argv = process.argv.slice(2);
const flag = (n: string) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const [cmd] = argv;
if (cmd !== 'doctor' || !flag('journal')) { console.error('usage: CALL_GUARD_PASSWORD=... call-guard doctor --journal <dir> [--indexer <graphql url>]'); process.exit(2); }
const pw = process.env.CALL_GUARD_PASSWORD; if (!pw) { console.error('set CALL_GUARD_PASSWORD'); process.exit(2); }
const { entries, unreadable } = await new FileJournalStore(flag('journal')!, pw).list();
for (const u of unreadable) console.log(`- unreadable entry ${u.key.slice(0, 12)}…: ${u.error}`);
if (!entries.length && !unreadable.length) { console.log('No unsettled calls. Private state and chain agree as far as this journal knows.'); process.exit(0); }
const idx = flag('indexer');
async function onChain(id: string) {
  if (!idx) return '(not checked: no --indexer)';
  const q = `{ transactions(offset: { identifier: "${id}" }) { hash block { height } ... on RegularTransaction { transactionResult { status } } } }`;
  try {
    const r = await (await fetch(idx, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: q }) })).json();
    const t = r?.data?.transactions?.[0];
    return t ? `on chain, block ${t.block?.height}, ${t.transactionResult?.status ?? 'status ?'}` : 'not on chain';
  } catch (e) { return `indexer error: ${String(e).slice(0, 80)}`; }
}
for (const e of entries) {
  console.log(`- ${e.circuitId} on ${e.contractAddress.slice(0, 12)}… (journal ${e.id.slice(0, 8)}, ${e.phase}, started ${e.createdAt})`);
  if (e.phase === 'reserved' || e.phase === 'built') { console.log(`  never sent (owner pid ${e.owner?.pid}): dropped on reconcile once that call is gone`); continue; }
  for (const id of e.txIds ?? []) console.log(`  tx ${id.slice(0, 16)}…: ${await onChain(id)}`);
  console.log(`  TTL ${e.ttl ?? '?'}: run the DApp so guard.reconcile() can save or drop it`);
}
