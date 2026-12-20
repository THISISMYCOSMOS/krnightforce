#!/usr/bin/env node
// call-guard doctor: read-only look at a device's journal, one line per entry. With --indexer, also asks the chain.
//   CALL_GUARD_PASSWORD=... npx call-guard doctor --journal <dir> [--indexer http://host/api/v4/graphql]
// Read-only: it never creates the folder or its salt file and never writes, renames or removes an entry.
// Settling (saving or dropping) is done by the DApp itself with guard.reconcile(): only it can open its private-state store.
// The journal is opened with FileJournalStore.open(dir, pw, { readOnly: true }) (never mkdirs, never writes the salt or a
// lock) and read with listInfo(): EntryInfo has no nextPrivateState, so no plaintext private state is ever in hand here.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { FileJournalStore, type EntryInfo } from '../src/journal.ts';
import { indexerChain } from '../src/chain/indexer.ts';
import { stuckReason } from '../src/core/invariants.ts';

const USAGE = 'usage: CALL_GUARD_PASSWORD=<journal password, 12+ chars> npx call-guard doctor --journal <dir> [--indexer <graphql url>]';
const fail = (msg: string, code = 2): never => { console.error(`call-guard doctor: ${msg}`); process.exit(code); };

const argv = process.argv.slice(2);
const flag = (n: string) => { const i = argv.indexOf(`--${n}`); const v = i >= 0 ? argv[i + 1] : undefined; return v && !v.startsWith('--') ? v : undefined; };
if (argv.includes('--help') || argv.includes('-h')) { console.log(USAGE); process.exit(0); }
const dir = flag('journal');
if (argv[0] !== 'doctor' || !dir) { console.error(USAGE); process.exit(2); }
const pw = process.env.CALL_GUARD_PASSWORD;
if (!pw) fail(`set CALL_GUARD_PASSWORD to the journal password the DApp uses\n${USAGE}`);
if (pw!.length < 12) fail(`CALL_GUARD_PASSWORD is ${pw!.length} characters; journal passwords are at least 12. Use the same password the DApp gives FileJournalStore.`);
if (!existsSync(dir!) || !statSync(dir!).isDirectory()) fail(`no journal folder at ${dir} (nothing was created)`);

const short = (s: string | undefined, n = 12) => (s ? `${s.slice(0, n)}…` : '?');
const isEmptyFile = (f: string) => { try { return readFileSync(path.join(dir!, f), 'utf8').trim() === ''; } catch { return false; } };

async function main() {
  const files = readdirSync(dir!).filter((f) => f.endsWith('.entry') && !isEmptyFile(f)); // empty = crash inside create(): none
  let entries: EntryInfo[] = [];
  let unreadable: { key: string; error: string }[] = [];
  if (!existsSync(path.join(dir!, 'salt'))) {
    // Without the salt no entry can be decrypted (the read-only open refuses such a folder).
    unreadable = files.map((f) => ({ key: f.slice(0, -6), error: 'the folder has no salt file, so it cannot be decrypted' }));
  } else {
    ({ entries, unreadable } = await FileJournalStore.open(dir!, pw!, { readOnly: true }).listInfo());
  }
  console.log(`call-guard doctor: ${path.resolve(dir!)}: ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}, ${unreadable.length} unreadable (read-only)`);
  for (const u of unreadable) console.log(`- unreadable ${short(u.key)}: ${u.error.replace(/\s+/g, ' ')}`);
  if (!entries.length && !unreadable.length) { console.log('- nothing journaled: no unsettled calls. Private state and chain agree as far as this journal knows.'); return; }

  const idx = flag('indexer');
  const chain = idx ? indexerChain(idx) : undefined;
  let here: string | undefined; let hereWhy = '';
  if (chain) { try { here = await chain.genesis(); } catch (e) { hereWhy = String((e as Error)?.message ?? e).slice(0, 80); } }
  if (chain) console.log(here ? `  indexer network: genesis ${short(here)}` : `  indexer network: unknown (${hereWhy})`);

  for (const e of entries) {
    const head = `${e.circuitId} on ${short(e.contractAddress)} (journal ${e.id.slice(0, 8)}, ${e.phase}, started ${e.createdAt}, network ${e.network ? short(e.network) : '?'})`;
    const settle = `TTL ${e.ttl ?? '?'}; run the DApp so guard.reconcile() can save or drop it`;
    let line: string;
    const stuck = stuckReason(e as any);
    if (stuck) {
      // I21: reconcile() can never settle it. discard refuses if the chain shows its tx landed (then resolve()).
      line = `stuck: ${head}: ${stuck}; reconcile() can never settle it. If the chain does not show it landed, the DApp removes it with guard.discard('${e.key}', { force: true, reason: '<why>' }) (its candidate private state is lost; discard refuses a landed tx: use resolve())`;
    } else if (e.phase === 'reserved' || e.phase === 'built') {
      line = `never sent: ${head}: owner pid ${e.owner?.pid ?? '?'}; dropped on reconcile once that call is gone`;
    } else if (e.network && here && e.network !== here) {
      line = `other network: ${head}: indexer is on genesis ${short(here)}; kept; the DApp can discard() it if that network is gone`;
    } else if (!chain) {
      line = `not checked: ${head}: tx ${short(e.txIds![0], 16)}; no --indexer given; ${settle}`;
    } else {
      try {
        const a = await chain.observe([...e.txIds!]);
        if (e.network && a.network && e.network !== a.network) line = `other network: ${head}: indexer is on genesis ${short(a.network)}; kept; the DApp can discard() it if that network is gone`;
        else if (a.found) line = `on chain: ${head}: tx ${short(a.found.txId, 16)} in block ${a.found.blockHeight ?? '?'}, ${a.found.status} (chain time ${a.time.toISOString()}); ${settle}`;
        else line = `not on chain: ${head}: indexer has none of its ids (chain time ${a.time.toISOString()}); ${settle}`;
      } catch (err) {
        line = `no answer: ${head}: indexer: ${String((err as Error)?.message ?? err).slice(0, 80)}; ${settle}`;
      }
    }
    console.log(`- ${line}`);
  }
}

try { await main(); } catch (e) { fail(String((e as Error)?.message ?? e).slice(0, 200), 1); }
