# Where a value goes, by what it is

Read in step 2 to propose a place for each value of the data inventory, and in step 3 for the building block. Each row says whether `/proof-kit:attack` tests it; for untested rows, the design check (`design-check.md`) is the only check.

Three places, as the map shows them:

- **device only**: the value never leaves the user's device and nothing derived from it reaches the chain.
- **proof only**: the value goes into the proof; the chain sees only a commitment, a fact, or a tag derived from it. Split this place in two when you explain it: a **masked** value (commitment with a fresh nonce: two equal values look different) and a **tag** (hash or nullifier without a fresh nonce: equal values give equal tags, so actions with the same value are linkable).
- **on chain**: the value itself is on the public ledger.

How the places line up with the other tables: "hide" and "leave off chain" in the data inventory are **device only** (`visibility: hidden`, nothing derived on chain) or **proof only** (`hidden` with a commitment or tag on chain); "show to one verifier" is **proof only** with `visibility: verifier`; "show to everyone" is **on chain** (`public`), or **proof only** when only a fact or a branch leaves (`fact`, `path`).

| What the value is | Default place | Building block | Common slip | Engine |
| --- | --- | --- | --- | --- |
| Personal attribute with a small range (age, birth year, grade, PIN, region code) | proof only, masked; reveal a fact if the app needs one | `persistentCommit(value, nonce)`; `disclose(value >= k)` | hashing it (`persistentHash`), which anyone can invert by trying every value | tested: A2 recovers it, A1 checks the fact against the spec; only within the candidate budget (12000 by default), so give a `Uint` type and a spec `range` of the unit the app needs (`privacy-spec.md`, "Range and the engine budget") |
| Identifier (plate number, document number, email) | proof only, masked, or leave off chain; if the app must stop the same identifier registering twice, a tag (deterministic) mixed with an operator secret, because a fresh-nonce commitment cannot detect duplicates | commitment with nonce, or `hash([tag, operatorSecret, id])` | hashing it alone: the identifier space is often small enough to try | mostly untested: a `Bytes` or `Field` value counts as a high-entropy secret unless its name contains a low-entropy word (pin, phone, zip, ...), and even then only short digit strings are tried; a small value hashed together with it then shows as masked. Keep small values in their own `Uint` with a spec `range` |
| Secret key or member secret | device only | stored as a domain-separated key hash; caller proves knowledge | `ownPublicKey()` instead of a secret | untested (caller identity) |
| Nonce | device only, one per value | witness, read once | constant, zero, derived from the value itself, derived from another long-lived secret, or reused for two values | constant or derived from the value: tested (A2); derived from another secret, or reused: untested (it shows as masked) |
| One-time action ("once per season") | proof only, tag | nullifier `hash([tag, scope, secret])` | scope missing, a caller-supplied scope the circuit never compares with the ledger, or the same tag across scopes | untested (A3 planned) |
| A choice that changes a public total | see `patterns.md`, "Hidden inputs, public total" | the option the user picks | a hidden choice selecting which counter moves | tested: A5 against the spec |
| Membership in a group | proof only | Merkle path whose leaf is computed from the caller's secret | path not tied to the caller; tiny group | path: tested (T4) only for a path witness of type `MerkleTreePath` that takes at least one argument; a no-argument path witness, membership by a `Set` and group size are untested |
| A result computed from other values (score, total, eligibility) | recompute in the circuit | raw inputs as witnesses, checked arithmetic | accepting the result as a witness | untested when the witness is read once (`design-check.md`, item 3) |
| Today's date or the current round | on chain, set by an operator; or block-time bounds | an operator-set ledger field the circuit compares with; `blockTimeGte` gives only a lower bound, so a window ("this season") needs an upper bound too | taken from the caller as an argument or witness and never compared with the ledger | untested (T3 out of scope) |
| Something only one party must see (insurer, office) | proof only, masked; opening handed over off chain | commitment + `shareWith` in the spec | putting it on chain because one party needs it | reported, not a failure: `verifierChecks` is `ok` when a masked value or a tag of it is on chain (a plain hash counts too; A2 checks that separately), `missing` does not fail the run |

Use this table to fill the "Proposal" and "Why" cells of the data inventory. Name the place in the user's words; the building block stays in the mechanism column.
