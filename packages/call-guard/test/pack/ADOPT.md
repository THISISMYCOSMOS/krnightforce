# Adopting call-guard in a DApp: minimal diff

Assumes the DApp already calls `submitCallTx(providers, { compiledContract, contractAddress, circuitId, privateStateId, args })`
and already has a `providers` object. Browser DApp shown; for Node swap the import and journal store (marked).

```diff
+ import { createCallGuard, IndexedDbJournalStore, PendingCallError, CallNotStoredError } from '@proof-kit/call-guard/browser';  // Node: '@proof-kit/call-guard' + FileJournalStore
+ const guard = createCallGuard(providers, {
+   journal: new IndexedDbJournalStore('my-dapp', password),          // Node: new FileJournalStore('./journal', password)  (password >= 12 chars)
+   indexerUri: INDEXER_GRAPHQL_URL,
+ });
+ await guard.reconcile();                                           // once at startup: settle calls cut off last session

  async function deposit(n) {
-   return submitCallTx(providers, { compiledContract, contractAddress, circuitId: 'deposit', privateStateId, args: [n] });
+   try {
+     return await guard.callTx({ compiledContract, contractAddress, circuitId: 'deposit', privateStateId, args: [n] });
+   } catch (e) {
+     if (e instanceof PendingCallError) { showBusy(e.message); return; }                    // an earlier call on this state is unsettled / in progress
+     if (e instanceof CallNotStoredError) { showPending(e.outcome, e.retryAfterMs); return; } // sent but not yet confirmed; journal keeps it
+     throw e;
+   }
  }
```

## Line count (honest)

| Item | Lines added | Lines removed |
|---|---|---|
| import | 1 | 0 |
| create guard (multi-line as written above) | 4 | 0 |
| `reconcile()` at startup | 1 | 0 |
| replace `submitCallTx` call | 1 | 1 |
| try/catch + two handlers + closing | 5 | 0 |
| **Total** | **12** (8 if the create call and error handling are written on single lines) | **1** |

Not counted: `showBusy`/`showPending` UI (app-specific, 0 to ~10 lines), choosing/storing the journal password,
and `package.json` (+1 dependency line). Each extra call site only repeats the replace line (+1/-1) if error handling is shared in one wrapper.
`doctor` needs no code: `CALL_GUARD_PASSWORD=... npx call-guard doctor --journal <dir> [--indexer <url>]`.
