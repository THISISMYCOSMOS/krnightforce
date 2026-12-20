#!/usr/bin/env node
// call-guard doctor: read-only look at a device's journal. With --indexer, also asks the chain about each tx.
//   CALL_GUARD_PASSWORD=... node bin/call-guard.ts doctor --journal <dir> [--indexer http://host/api/v4/graphql]
// Settling (saving or dropping) is done by the DApp itself with guard.reconcile(): only it can open its private-state store.
import { FileJournalStore } from '../src/journal.ts';
import { indexerChain } from '../src/chain/indexer.ts';

const argv = process.argv.slice(2);
const flag = (n: string) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const [cmd] = argv;
if (cmd !== 'doctor' || !flag('journal')) { console.error('usage: CALL_GUARD_PASSWORD=... call-guard doctor --journal <dir> [--indexer <graphql url>]'); process.exit(2); }
const pw = process.env.CALL_GUARD_PASSWORD; if (!pw) { console.error('set CALL_GUARD_PASSWORD'); process.exit(2); }
const { entries, unreadable } = await new FileJournalStore(flag('journal')!, pw).list();
for (const u of unreadable) console.log(`- unreadable entry ${u.key.slice(0, 12)}…: ${u.error}`);
if (!entries.length && !unreadable.length) { console.log('No unsettled calls. Private state and chain agree as far as this journal knows.'); process.exit(0); }
const idx = flag('indexer');
const chain = idx ? indexerChain(idx) : undefined;
const here = chain ? await chain.genesis().catch(() => undefined) : undefined;
async function onChain(ids: string[]) {
  if (!chain) return '(not checked: no --indexer)';
  try {
    const a = await chain.observe(ids);
    return a.found ? `on chain, block ${a.found.blockHeight ?? '?'}, ${a.found.status} (chain time ${a.time.toISOString()})` : `indexer has none of its ids (chain time ${a.time.toISOString()})`;
  } catch (e) { return `no answer from the indexer: ${String((e as Error)?.message ?? e).slice(0, 80)}`; }
}
for (const e of entries) {
  console.log(`- ${e.circuitId} on ${e.contractAddress.slice(0, 12)}… (journal ${e.id.slice(0, 8)}, ${e.phase}, started ${e.createdAt})`);
  if (e.phase === 'reserved' || e.phase === 'built') { console.log(`  never sent (owner pid ${e.owner?.pid}): dropped on reconcile once that call is gone`); continue; }
  if (e.network && here && e.network !== here) { console.log(`  written on another network (genesis ${e.network.slice(0, 12)}…): kept; the DApp can discard() it`); continue; }
  if (e.txIds?.length) console.log(`  tx ${e.txIds[0].slice(0, 16)}…: ${await onChain(e.txIds)}`);
  console.log(`  TTL ${e.ttl ?? '?'}: run the DApp so guard.reconcile() can save or drop it`);
}
