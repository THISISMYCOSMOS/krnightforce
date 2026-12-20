# call-guard (0.1.0) — English summary

A wrapper for midnight-js 6 that makes one Midnight contract call finish the whole path **prove → submit → block → save private state**, even if the app is interrupted in the middle.
In this document an **interruption** (a "cut" in log names and code comments) means the tab closes, the process crashes or the network drops before the call is finished.
This is a short English summary. The full documentation, with every limit and every log reference, is the Korean [README.md](README.md).

Design: [DESIGN.md](DESIGN.md) · Invariants: [docs/INVARIANTS.md](docs/INVARIANTS.md) · When not to use it: [docs/WHEN-NOT.md](docs/WHEN-NOT.md) (Korean; summary below)

## The gap it fills

midnight-js `submitTx` saves the new private state only **after** it has seen the transaction land in a block. If the tab closes, the process dies or the connection drops after the transaction was handed to the wallet but before that save, the transaction is on chain while the device still holds the old private state. Later calls from that stale state keep failing; in a voting DApp, the vote is lost. (The SDK docs say so: "Private state updates are NOT stored".)

The window is not short. On Preview (testkit wallet, 5 uninterrupted runs) it was **≈21.5 s median from hand-off to the wallet to save, and ≈0.4 s from the wallet's submit call returning to save** (the time the Midnight node accepted the transaction was not recorded). Most of the 21.5 s is waiting for the wallet's submit call to return. On a local devnet (browser test) submit → saved was about 1 s.

midnight-js issue #807 (Durable Transactions) covers this problem and is still open (checked 2026-12-20: no linked PR, not in v6.0.0 release notes). call-guard is an implementation of what #807 describes. **If the official SDK absorbs this, use the official feature.**

How it works, in one line: before proving, the new private state is written AES-256-GCM-encrypted to a journal; right **before** submitting, the transaction id and TTL are written; after an interruption, `reconcile()` asks the indexer and saves the state only when the chain proves the call landed.

## Install

Not published to npm yet. Build a tarball from the repository and install it. Building inside the repo creates `node_modules/` and `dist/` there (both git-ignored), so copy the package folder first if you want to keep the repo clean.

```sh
cp -r /path/to/krnightforce/packages/call-guard /tmp/call-guard-build   # use the absolute path of your clone
cd /tmp/call-guard-build
npm install                                   # build tools (tsc etc.); an npm audit warning here is harmless
npm pack --pack-destination /tmp              # prepack builds dist/ and writes /tmp/proof-kit-call-guard-0.1.0.tgz
cd <your DApp folder> && npm install /tmp/proof-kit-call-guard-0.1.0.tgz   # npm creates package.json if the folder has none
```

- Import name is `@proof-kit/call-guard` (the file name `proof-kit-call-guard` is npm's rendering of it).
- Requires Node 22.18 or later. Peer dependencies: `@midnightntwrk/midnight-js-contracts` ^6.0.0 and `@midnightntwrk/ledger-v9` (npm 7+ installs them automatically). Only midnight-js 6.0.x was tested.
- Check an install (read-only): `CALL_GUARD_PASSWORD=... npx call-guard doctor --journal <journal dir>` (`CALL_GUARD_PASSWORD` is the journal password, needed to decrypt entries; with no journal folder it only says so and creates nothing)

## Try it without the SDK

No wallet, proof server or indexer needed: this shows "interruption after submit → rerun → `stored`" with the package alone. Save it as `try-call-guard.mjs` in the folder where you installed the package. The fake chain, providers and SDK below are everything call-guard actually calls. (Same code as the Korean README; only comments and printed labels are translated.)

```js
// try-call-guard.mjs: run call-guard alone, without midnight-js.
//   node try-call-guard.mjs cut   # call → kill the process right after the Midnight node accepted the tx (the interruption)
//   node try-call-guard.mjs       # rerun → reconcile() asks the chain and saves the new state (stored)
//   node try-call-guard.mjs call  # call without an interruption: callTx returns { txId, status, blockHeight }
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createCallGuard, FileJournalStore } from '@proof-kit/call-guard';

const load = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {});
const save = (f, v) => writeFileSync(f, JSON.stringify(v));
const mode = process.argv[2];

// 1) Fake chain (ChainReader). Transactions the fake Midnight node accepted live in fake-chain.json; it answers like an indexer.
const chain = {
  async genesis() { return 'fake-genesis'; },                       // network name (the real one is the block-0 hash)
  async observe(txIds) {                                            // must throw if it cannot answer
    const landed = load('fake-chain.json');
    const id = txIds.find((t) => landed[t]);
    return {
      time: new Date(),                                             // chain time (the real one is the head block time)
      network: 'fake-genesis',
      found: id ? { txId: id, status: 'SucceedEntirely', blockHeight: landed[id] } : null, // null = an explicit "not there"
    };
  },
};

// 2) providers. call-guard calls only these two directly (the rest is passed through to the SDK).
const providers = {
  privateStateProvider: {                                           // forContract(addr) is used if present
    async get(id) { return load('fake-state.json')[id] ?? null; },
    async set(id, v) { const s = load('fake-state.json'); s[id] = v; save('fake-state.json', s); },
  },
  midnightProvider: {
    async submitTx(tx) {                                            // the fake Midnight node accepts it and puts it in a block at once
      const landed = load('fake-chain.json');
      landed[tx.id] = Object.keys(landed).length + 1;
      save('fake-chain.json', landed);
      if (mode === 'cut') { console.log('node accepted the tx → cutting the process here'); process.exit(1); }
      return tx.id;
    },
  },
};

// 3) Fake SDK (the sdk option of createCallGuard). For real, call-guard loads midnight-js-contracts + ledger-v9 itself.
const sdk = {
  async createUnprovenCallTx(_providers, o) {                       // unproven tx + new private state
    const cur = (await providers.privateStateProvider.get(o.privateStateId)) ?? { votes: 0 };
    return { private: { nextPrivateState: { votes: cur.votes + 1 },
      unprovenTx: { id: randomBytes(32).toString('hex'), ttl: Date.now() + 600_000 } } }; // ttl: time in ms (now + 10 min)
  },
  async submitTxAsync(p, o) { return p.midnightProvider.submitTx(o.unprovenTx); }, // proving and signing skipped
  inspect: (tx) => ({ txIds: [tx.id], ttl: tx.ttl, zswap: [], dust: [] }),         // tx id (hex) and TTL (ms)
};

const guard = createCallGuard(providers, {
  journal: new FileJournalStore('./journal', 'demo-password-123'), // password of 12+ characters
  chain,                                                            // for real: indexerUri: '<indexer GraphQL v4 URL>'
  sdk,                                                              // for real: leave it out
});

console.log('reconcile:', (await guard.reconcile()).map((r) => `${r.outcome} (${r.detail})`));
if (mode) console.log('callTx:', await guard.callTx({ contractAddress: 'c1', privateStateId: 'ps1', circuitId: 'vote', args: [] }));
console.log('private state:', await providers.privateStateProvider.get('ps1'), '/ journal:', (await guard.pending()).entries.length, 'entries');
```

Output (package tarball installed in a fresh folder, Node 22.23; the `callTx:` line is shortened to one line and `txId` differs each run):

```text
$ node try-call-guard.mjs cut
reconcile: []
node accepted the tx → cutting the process here
$ node try-call-guard.mjs
reconcile: [ 'stored (landed in block 1; saved)' ]
private state: { votes: 1 } / journal: 0 entries
$ node try-call-guard.mjs call
reconcile: []
callTx: { txId: '…', status: 'SucceedEntirely', blockHeight: 2 }
private state: { votes: 2 } / journal: 0 entries
```

The first run dies after the transaction reached the "chain" but before the save; a plain SDK would lose `votes: 1` here. The rerun matches journal and chain and ends `stored`. To start over, delete `journal/`, `fake-chain.json` and `fake-state.json`.

### Other outcomes: `dropped`, `pending`, `offline`

Each is a one-line edit to the file above; start over (delete the three files) before each.

- **`dropped`, interrupted before the transaction reached the node.** Make the first statement of the fake SDK's `submitTxAsync` `if (mode === 'precut') process.exit(1);`, then run `node try-call-guard.mjs precut` and `node try-call-guard.mjs`. Result: `reconcile: [ 'dropped (never handed to the node)' ]`, private state `null`, journal 0 entries.
- **`pending`, then `dropped`, interrupted while handing the transaction over.** Make the first statement of the fake `submitTx` `if (mode === 'lost') process.exit(1);` (the process dies after the journal recorded the transaction id, but the node never got it). `node try-call-guard.mjs lost` then `node try-call-guard.mjs` gives `pending (not on chain yet; it can still land until …)` and keeps the journal entry: call-guard decides `dropped` only after chain time passes the transaction's TTL (10 min in this example) plus the margin (120 s). To skip the wait, move the fake chain's clock forward: in `chain.observe` change `time: new Date()` to `time: new Date(Date.now() + (process.env.LATER ? 3_600_000 : 0))` and run `LATER=1 node try-call-guard.mjs`. Result: `dropped (… past its TTL … (+120 s): it can no longer land)`, journal 0 entries.
- **`offline`, the chain cannot be reached.** Make the first statement of `chain.observe` `if (process.env.DOWN) throw new Error('fetch failed');`, then run `node try-call-guard.mjs cut` and `DOWN=1 node try-call-guard.mjs`. Result: `reconcile: [ 'offline (no answer from the chain: fetch failed)' ]`, journal 1 entry kept. Run `node try-call-guard.mjs` without `DOWN` and it ends `stored`.

These were run from the installed tarball (`test/logs/try-variants-en-0.1.0.txt`). The Korean README also has a table mapping each fake to its real counterpart (Korean).

## Adopting it with the real SDK (Node)

Preconditions:

- Pass `indexerUri`, the indexer's GraphQL v4 URL: call-guard asks it whether the transaction landed and reads chain time from it (or pass your own `chain`).
- Set `providers.config.ttlSeconds`, the transaction's time-to-live: after it (plus the margin) a transaction not on chain can no longer land, so call-guard can decide `dropped`. Keep it short (e.g. 600) so an interrupted call is settled within minutes rather than staying `pending`.
- Keep private state as plain values (no `Map`, `Set`, `Date`, class instances, `Buffer`; otherwise `callTx` throws `JournalValueError` before sending anything).
- Pass `scope` if more than one account can see the same journal.

The margin after the TTL is the `ttlMarginMs` option of `createCallGuard` (default 120 000 ms); `waitMs` (default 120 000 ms) bounds how long `callTx` waits for the block.

```ts
import { createCallGuard, FileJournalStore, PendingCallError, CallNotStoredError, InvariantError } from '@proof-kit/call-guard';

const providers = { /* your existing midnight-js providers */ config: { networkId: 'preview', ttlSeconds: 600 } };
const guard = createCallGuard(providers, {
  journal: new FileJournalStore('./call-guard-journal', password), // 12+ characters
  indexerUri: 'https://indexer.preview.midnight.network/api/v4/graphql',
});

await guard.reconcile(); // once at start-up: settle calls interrupted last time

try {
  const found = await guard.callTx({ compiledContract, contractAddress, circuitId, privateStateId, args }); // instead of submitCallTx
  // { txId, status: 'SucceedEntirely', blockHeight }, returned only after the new private state is saved
} catch (e) {
  if (e instanceof PendingCallError) showBusy(e.message);                           // not sent: another call on the same state is open
  else if (e instanceof CallNotStoredError) showPending(e.outcome, e.retryAfterMs); // handed to the Midnight node, not saved yet; the journal keeps it
  else if (e instanceof InvariantError) throw e;                                    // call-guard bug: stops, deletes nothing
  else showNotSent(e);                                                              // failed before reaching the Midnight node; state unchanged, safe to retry
}
```

Browser: import from `@proof-kit/call-guard/browser` and use `IndexedDbJournalStore('my-dapp', password)`; pass `scope: providers.walletProvider.getCoinPublicKey()`. Needs a secure context (https or localhost). In the voting DApp we adopted it in, the real `git diff` was 15 source lines added, 3 removed (plus 1 line in `package.json`).

## The 9 outcomes

Values of `reconcile()` results' `outcome` and of `CallNotStoredError.outcome` (`busy` and `unreadable` come only from `reconcile()`). Show end users text chosen by `outcome`, not the developer-facing `detail` string.

| Outcome | Meaning | Journal | What the end user should see |
|---|---|---|---|
| `stored` | Transaction fully succeeded and the new private state is saved | removed | "Done." |
| `dropped` | Interrupted before reaching the Midnight node, or chain time passed TTL + margin (`ttlMarginMs`, default 120 s) with no successful tx. Private state unchanged | removed | "This request was not applied. Please try again." Retrying cannot double-apply |
| `pending` | Indexer says "not there" but TTL + margin has not passed | kept | "Checking your request; this can take a few minutes." Buttons using the same state are locked |
| `offline` | The chain (indexer) could not be reached | kept | "Connection lost; we'll check again when you're back online. Closing the app keeps the record." |
| `undecidable` | Partly succeeded (`FailFallible`) | kept | "Only part of the request was applied; this needs review by the app's operator." An operator decides with `resolve()`, never the end user automatically |
| `conflict` | Landed, but the saved private state changed in the meantime | kept | "This overlaps with a change made elsewhere; choose which to keep." Never overwritten automatically |
| `busy` | Another live call (tab or process) holds this entry | kept | "In progress in another window." Retry later automatically |
| `unreadable` | Journal entry cannot be decrypted (wrong password, damaged file) | kept | "Cannot open the recovery record; check your password." `discard()` needs a **permanent-loss** warning |
| `foreign` | Entry from another network (different genesis) or another account (`scope`) | kept | "A record left from another network or account." Same permanent-loss warning before `discard()` |

Rule: delete only when the chain proves it, never overwrite a saved state that differs from the starting one, and make no decision when the chain cannot be reached.

Recovery calls for the entries `reconcile()` keeps (the key is the entry's journal key, from `guard.pending()` or the reconcile result):

- `guard.resolve(key, 'store' | 'drop' | { set: value })`: for `conflict` and `undecidable`. Accepted only when the chain shows the transaction landed. `'store'` keeps this call's new state, `'drop'` keeps the stored one, `{ set }` saves a merged value.
- `guard.discard(key)`: removes an `unreadable` or `foreign` entry only. `guard.discard(key, { force: true, reason })` removes a damaged entry the chain can never settle; another account's entry also needs `allowOtherScope: true`. Both are irreversible: the entry's new private state is lost for good.

## Key limits

1. **No incident from a real user has been recorded.** All evidence comes from deliberate interruptions; the real loss rate per call is unknown.
2. **Not tested with the Lace wallet** (testkit wallet instead), and **only midnight-js 6.0.x**.
3. **The ≈21.5 s window** was measured with the testkit wallet, one contract, 5 uninterrupted runs, from hand-off to the wallet to save. A faster wallet may shorten it.
4. **Changes made on another device are not detected**; only this device's journal and store are seen.
5. **Relies on the indexer showing only finalized blocks**, and on a single indexer (replicas at different heights behind a load balancer were not tested).
6. **Power loss / OS crash not tested**; the file journal relies on fsync ordering and a local file system with atomic `link()`/`rename()`.
7. **Private state values are a closed set** (see preconditions); out-of-range values block the call before anything is sent.
8. **No timeout on build/proving**; only waiting for the block is bounded (`waitMs`, default 120 s).
9. **Old entries written without `scope` are not protected** per account; reconcile them before switching. Changing or removing `scope` later is not blocked by code.
10. **Virtual-user tests are a stand-in** for a human study, not one. Of 26 third-party DApps surveyed, 6 actually need a journal (their private state cannot be re-derived; see [docs/WHEN-NOT.md](docs/WHEN-NOT.md), Korean).
11. **The comparison with hand-written journals is thin.** A 33-line journal that knows the key trick (record the transaction id right before submitting) matched call-guard in every reproduced cell but one, a transaction that never reached the node, with 1–4 runs per cell. The journals were written by models in a developer role, and the call-guard arm was a pre-0.1.0 build (0.0.2 plus an indexer timeout), not 0.1.0.
12. **CI does not run call-guard's tests** (the repository's only workflow is `ci-proof-kit.yml`). Every result here was run by hand; logs are in `test/logs/`. The Preview interruption runs used rc1 and rc4; the final 0.1.0 code (= rc5) was not re-run on Preview.

The Korean README lists all 15 limits plus every remaining gap from the invariants document.

## When not to use it

- Private state can be re-derived from a master secret plus public values (derive it instead; that is better than this package).
- All state is on chain (no private state changes). `callTx` refuses calls without `privateStateId`.

Details and a quick decision checklist: [docs/WHEN-NOT.md](docs/WHEN-NOT.md) (Korean).

## Test evidence (summary)

Log paths are in the repository (`test/` is not in the package).

| Test | Result | Log |
|---|---|---|
| `npm test` (fake SDK/chain, properties, model) | ok 139, not ok 0; model test 30000 random scenarios passed | `test/logs/npm-test-F5.txt`, `test/logs/npm-test-0.1.0.txt` |
| Mutation test | 12/12 documented mutants caught (extra probes 21/21) | `test/logs/mutants-F5.txt` |
| Two OS processes, same file journal | 3 cases × 50 rounds, all 50/50 on each of 7 seeds (1 seed on the final code, 6 on earlier builds): landed-state overwrite 0, landed tx dropped 0 | `test/logs/twoproc-F5.txt` and earlier |
| Real Chromium (close, reload, renderer crash, kill, two tabs, two accounts) | 8/8 | `test/logs/browser-B3-F5.txt` |
| Browser journal plaintext | 0 hits in IndexedDB and profile files (control run found them) | `test/logs/browser-plaintext-F5.txt` |
| Real indexer assumptions (read-only) | Preview 8/8, local devnet 8/8, 100 consecutive reads without mismatch | `test/logs/indexer-live-F5.txt`, `test/logs/indexer-live-devnet-F5.txt` |
| Browser + local devnet | 11/11; plain SDK control lost the vote; final tally yes 3, no 1 | `test/logs/browser-devnet-F.txt` |
| Node + local devnet | 5/5; plain SDK lost the vote, call-guard `stored`/`dropped` as designed | `test/logs/devnet-F5.txt` |
| Preview public network, random interruptions | Plain SDK lost 12/12 interrupted runs, call-guard recovered 13/13, wrong save 0 (pre-0.1.0 build). rc4 re-run: 12 interruptions, stored 10, dropped 2, wrong save 0, landed tx dropped 0, chain and device state match 15/15 | `test/logs/preview-RESULT.md`, `test/logs/v010/RESULT-rc4.md` |
| Hand-written journals vs call-guard (Preview) | After hand-off to the wallet: hand-written journals A·B lost 12/12, call-guard recovered 7/7. Journal C (knew the key trick) stayed stuck over 7 min in 2/2 runs where the tx never reached the node. 1–4 runs per cell | `test/logs/3arm-RESULT.md` |

Full test table, how to re-run the tests, and the change log: [README.md](README.md) (Korean).
