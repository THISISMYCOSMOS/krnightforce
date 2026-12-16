# Design check before the skeleton

Most design mistakes a first-time builder makes are ones the engine does not test yet; for those, this reading is the only check, so say so.

Run these against `circuit-design.md` and `privacy-spec.json` once, right after both are saved in step 3 and before the skeleton. Show only the items that apply, in the user's words, most important first; for each, give the row, the fix (from `patterns.md`) and whether `/proof-kit:attack` tests it. If a fix changes what a circuit reveals (items 7, 11), show part 2 of the proposal again and ask for agreement before updating the files. Do not write "pass" for any item: this is a reading of the design, not a test.

| # | Mistake | How to spot it in the design table | Fix (`patterns.md`) | Engine |
| --- | --- | --- | --- | --- |
| 1 | A small-range value hashed, or committed with a constant salt or one derived from the value | a `hidden` row whose `on chain as` is a hash, or whose nonce row has a `bound by` other than `free: fresh random` | "Hide a value: salted commitment" | tested (A2), within the candidate budget; a salt derived from another secret is item 5 |
| 2 | One secret witness read twice in a call | not visible in the table (one row per circuit and input); check it while writing the skeleton (`skeleton.md`, rule 1) | "Read a secret witness once" | tested (T2), reported when the call still succeeds with split values |
| 3 | A witness read once that nothing constrains | the `## Design gaps` list, plus any `free:` on a value that should be vouched for; copy the gaps here, do not ask twice | "Recompute in the circuit", "Someone must vouch for a credential" | untested; this table is the only check |
| 4 | A Merkle path not tied to the caller | a path row whose `bound by` does not say `leaf = leafOf(secret)` | "Membership in a group" | tested (T4) for a `MerkleTreePath` witness with an argument; otherwise untested |
| 5 | The same nonce or salt for two values, or a salt derived from another secret | two commitments whose nonce rows name the same witness or secret; a secret used both as a commitment nonce and inside a nullifier | "Hide a value: salted commitment" | untested (shows as masked) |
| 6 | A nullifier without a scope, or with a caller-supplied scope the circuit never checks | a `nullifier` row with no scope, or whose scope is an `arg` with no `bound by` against the ledger (a current-round field, a registered poll set) | "One action per member, unlinkable", "Decide the unit of once" | untested (A3 planned) |
| 7 | A value disclosed in one call that equals a value written in another call | the same commitment or tag in `on chain as` of two circuits (issue writes it, redeem discloses it again) | reveal a nullifier at use, not the stored commitment; list the link in `acceptedLeakage` if it stays | untested (A3 planned) |
| 8 | Authorization by caller identity | `ownPublicKey()` in any row, or an owner field holding a public key | "Prove ownership" | untested |
| 9 | Time or round from the caller | a date, period or round as `arg` or witness that the circuit never compares with a ledger field or block-time bounds | "Decide the unit of once"; compare with an operator-set field, or bound the window on both sides | untested |
| 10 | A tiny anonymity set | membership in a group the user expects to stay small (a club of 20) | warn; add the group size to `acceptedLeakage` | untested |
| 11 | A hidden fact leaked through a call that succeeds or fails | an `assert` on a hidden value that the design does not list as a fact | list the fact under `mayReveal`, or move the check to the issuer | untested (A1 sees only successful calls) |
| 12 | A circuit returning a hidden value to the DApp | a return value derived from a hidden input | return only what the calling DApp may see (criterion 3) | not on chain; not a failure |
| 13 | Several people writing the same ledger cell at the same time | a circuit that reads and then writes one plain field (a highest bid, a cursor) and that many callers use at once (lifecycle question `rush`, `plan-check.md`) | prefer `Counter` increments and `Set` or tree inserts to read-then-write on one field; `HistoricMerkleTree` when members enrol while others prove; tell the user a call that fails in the fallible phase still pays its fee | untested; the exact conflict rules were not checked here |
| 14 | A secret or nonce with no recovery | an empty `recovery` cell in `## Kept by the user` | `circuit-design.md`, `## Kept by the user`; `patterns.md`, "People who leave" | untested |
| 15 | A user's secret created or read on someone else's device | an issue or enrol circuit, called by the issuer, that reads the member's secret or nullifier key as a witness | the member creates the secret on their own device and sends only a commitment or leaf; keep the nullifier secret separate from any commitment opening the issuer holds | untested |

Example (`bench/scenarios/split-witness/fixed/pass.compact`; `answer.json` expects no engine failures for it; the items below are a reading of the code, not an engine run):
- `redeem` takes `season` as an argument and never compares it with the ledger, so a member can name a new season for each use (items 6, 9).
- `redeem` discloses the pass commitment that `issue` inserted, so every use of one pass is linkable to its issue and to each other (item 7).
- `issue` reads `birth_year` and `pass_secret` on the issuer's device, and `pass_secret` is both the commitment nonce and the nullifier secret, so the issuer can compute every tag of the member (items 5, 15).

## How to report it

1. After the design check, list the items that apply, grouped: **tested** (these will be decided by `/proof-kit:attack`) and **untested** (only this reading checks them).
2. After `/proof-kit:attack` passes, say "the engine found no failures in what it tests", then list the untested items that applied. Never say the design is safe, and never drop the untested list because the attack passed.
3. Use these labels (plain nouns): `tested` for tested items, `untested` for untested items, counted as `untested {n}`; for each untested item: `untested · {row} · {mistake} · {fix}`. `untested` here means the engine has no attack for it; the map's `not tested` means an attack exists but could not run on that input. Keep the two apart. When the conversation is in Korean, use these labels (plain nouns, no verb endings): `시험 대상` for tested items, `미시험` for untested items, counted as `미시험 {n}건`. For each untested item: `미시험 · {row} · {mistake} · {fix}`. `미시험` here means the engine has no attack for it; the map's `시험 못 함` means an attack exists but could not run on that input. Keep the two apart.
4. Attack ids (A2, T4) in the Engine column are for you and the files. Toward the user, say "the attack test checks this" or "no attack test checks this" (`SKILL.md`, "Talking to a first-time builder", rule 2).
5. Report every row of `## App promises (not checked)` in `circuit-design.md` with the untested items, as `untested · app promise · {promise}` (Korean: `미시험 · 앱 약속 · {promise}`), before and after the attack run. A run of the contract cannot see the DApp's witness code, so a pass never covers them.
6. When the user accepts an untested item as it is, write it in `acceptedLeakage` (for a leak) or as `accepted: <reason>` in `## Design gaps` (for a missing binding).
