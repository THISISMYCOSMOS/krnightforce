# Design tips

`patterns.md` is read after a test fails. This file is read before: in step 1 to check the plan (Part D), in step 2 to propose a place for each value, and in step 3 to check the design table before the skeleton. Each tip says whether `/proof:attack` tests it. Most design mistakes a first-time builder makes are ones the engine does not test yet; for those, this check is the only one, so say so.

## Part A. Where a value goes, by what it is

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
| A result computed from other values (score, total, eligibility) | recompute in the circuit | raw inputs as witnesses, checked arithmetic | accepting the result as a witness | untested when the witness is read once (see Part B, 3) |
| Today's date or the current round | on chain, set by an operator; or block-time bounds | an operator-set ledger field the circuit compares with; `blockTimeGte` gives only a lower bound, so a window ("this season") needs an upper bound too | taken from the caller as an argument or witness and never compared with the ledger | untested (T3 out of scope) |
| Something only one party must see (insurer, office) | proof only, masked; opening handed over off chain | commitment + `shareWith` in the spec | putting it on chain because one party needs it | reported, not a failure: `verifierChecks` is `ok` when a masked value or a tag of it is on chain (a plain hash counts too; A2 checks that separately), `missing` does not fail the run |

Use this table to fill the "Proposal" and "Why" cells of the data inventory. Name the place in the user's words; the building block stays in the mechanism column.

## Part B. Design check before the skeleton

Run these against `circuit-design.md` and `privacy-spec.json` once, right after both are saved in step 3 and before the skeleton. Show only the items that apply, in the user's words, most important first; for each, give the row, the fix (from `patterns.md`) and whether `/proof:attack` tests it. If a fix changes what a circuit reveals (items 7, 11), show part 2 of the proposal again and ask for agreement before updating the files. Do not write "pass" for any item: this is a reading of the design, not a test.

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
| 13 | Several people writing the same ledger cell at the same time | a circuit that reads and then writes one plain field (a highest bid, a cursor) and that many callers use at once (D2, question 5) | prefer `Counter` increments and `Set` or tree inserts to read-then-write on one field; `HistoricMerkleTree` when members enrol while others prove; tell the user a call that fails in the fallible phase still pays its fee | untested; the exact conflict rules were not checked here |
| 14 | A secret or nonce with no recovery | an empty `recovery` cell in `## Kept by the user` | Part D3; `patterns.md`, "People who leave" | untested |
| 15 | A user's secret created or read on someone else's device | an issue or enrol circuit, called by the issuer, that reads the member's secret or nullifier key as a witness | the member creates the secret on their own device and sends only a commitment or leaf; keep the nullifier secret separate from any commitment opening the issuer holds | untested |

Example (`bench/scenarios/split-witness/fixed/pass.compact`; `answer.json` expects no engine failures for it; the items below are a reading of the code, not an engine run):
- `redeem` takes `season` as an argument and never compares it with the ledger, so a member can name a new season for each use (items 6, 9).
- `redeem` discloses the pass commitment that `issue` inserted, so every use of one pass is linkable to its issue and to each other (item 7).
- `issue` reads `birth_year` and `pass_secret` on the issuer's device, and `pass_secret` is both the commitment nonce and the nullifier secret, so the issuer can compute every tag of the member (items 5, 15).

## Part C. How to report it

1. After the design check, list the items that apply, grouped: **tested** (these will be decided by `/proof:attack`) and **untested** (only this reading checks them).
2. After `/proof:attack` passes, say "the engine found no failures in what it tests", then list the untested items that applied. Never say the design is safe, and never drop the untested list because the attack passed.
3. In Korean, use these labels (plain nouns, no verb endings): `시험 대상` for tested items, `미시험` for untested items, counted as `미시험 {n}건`. For each untested item: `미시험 · {row} · {mistake} · {fix}`. `미시험` here means the engine has no attack for it; the map's `시험 못 함` means an attack exists but could not run on that input. Keep the two apart.
4. Attack ids (A2, T4) in the Engine column are for you and the files. Toward the user, say "the attack test checks this" or "no attack test checks this" (`SKILL.md`, "Talking to a first-time builder", rule 2).
5. Report every row of `## App promises (not checked)` in `circuit-design.md` with the untested items, as `미시험 · 앱 약속 · {promise}`, before and after the attack run. A run of the contract cannot see the DApp's witness code, so a pass never covers them.
6. When the user accepts an untested item as it is, write it in `acceptedLeakage` (for a leak) or as `accepted: <reason>` in `## Design gaps` (for a missing binding).

## Part D. Plan check, before the inventory

Run this in step 1, before asking "Is this right?". A first-time builder writes the plan as sentences about the service; some of those sentences do not hold as one circuit, and some sentences the design will need are missing. Nothing in this part is tested by `/proof:attack`: it is a reading of the plan. Say so.

### D1. A type for every plan sentence

Give each sentence of the plan one type and show the user the last two columns in their words.

| Type (`story.steps[].type`) | Example sentence | How it holds | What it needs |
| --- | --- | --- | --- |
| `own-fact` | "19 or over" | one circuit, a fact about the caller's own hidden value | someone to vouch for the value (`patterns.md`, "Someone must vouch for a credential") |
| `membership` | "members only" | one circuit plus an enrol circuit | who enrols; the group size is the anonymity set |
| `once` | "once per season" | one circuit with a scoped nullifier | the unit of "once"; a secret the user keeps (D3) |
| `total` | "only the tally is public" | pick one option of "Hidden inputs, public total" | the choices become public, or one tallier is trusted |
| `compare` | "the highest bid wins" | pick one option of "Compare hidden values of several people" | two calls per person and a rule for those who do not open, or an organizer who sees every value |
| `time` | "after the deadline", "for over a year" | an operator-set public value or `blockTimeGte` | where the time comes from; the bound becomes public |
| `real-world` | "really attended" | not by a proof | a party that checks it and vouches (pitfall 9) |
| `cancel` | "a member who leaves cannot enter" | pick one option of "People who leave" | a way to void what was issued |

A sentence that fits no type is asked about, not forced into one. A sentence of type `total`, `compare`, `real-world` or `cancel` never passes silently: name what it needs before the user agrees to the plan.

### D2. Lifecycle questions

First-time builders plan the day everything works. `leaves`, `loses` and `reissue` are asked, one per reply, each with an example from their app, and each answer says what happens to the hidden value (the secret or nonce the user keeps): does the old one still pass, can the user prove again, who can tell the old and the new entry belong to one person. `ends`, `changes` and `rush` are set by recommendation and marked "(assumed)" unless the plan makes them a real choice. An answer of "nothing" is recorded too. If the user does not know, carry on with the recommended answer marked "(assumed — please confirm)". Save the answers in `story.lifecycle`.

| Key | Question | Why it matters for the design |
| --- | --- | --- |
| `ends` | When is this over (a deadline, the end of a season), and who says what time it is? | a `time` sentence and its source |
| `leaves` | What happens when someone leaves or loses the right? | "People who leave" |
| `loses` | Must a user who loses or changes their device be able to go on? What becomes of the secret that was on it? | D3 recovery |
| `reissue` | If a new entry is issued, is the old one voided, and who learns that both belong to the same person? | a way to void the old entry; reissue by a party that knows the person conflicts with "nobody knows who holds it" |
| `changes` | What may change later: the operator's key, a rule, a threshold? | "Plan for change at deployment" |
| `rush` | Which action do many people take at the same moment? | Part B, 13 |

### D3. What the user keeps

In step 3, when `circuit-design.md` is written, fill `## Kept by the user` from the witness rows: every `secret-key`, every nonce, every secret behind a nullifier.

| value | created at | needed by | if lost | recovery |
| --- | --- | --- | --- | --- |
| member secret | enrolment | enter | cannot enter | reissue: operator enrols a new leaf; the old leaf stays valid (accepted) |
| bid nonce | bid | reveal | cannot open the bid | none: the bid is void |

`recovery` uses the answer to `loses`. An empty cell is a design gap. Tell the user this table is the list of things their app must store on the device and back up; the proof cannot be made again without them.

### D5. Who gains from the hiding

Ask once, after the lifecycle questions: which side must adopt this (deploy it, pay for it, change its process), and what does each side gain from the value being hidden? Save it as `story.benefit`: `adopter` (one of `story.actors`), `gains` (one line per actor, `"nothing"` when that side gains nothing). If the adopter gains nothing the hiding helps one side only; say so, and offer the usual ways out: find what the adopter gains (less data to guard, a rule it must meet, users it would otherwise lose), let the adopter see one more fact, or keep it as it is on purpose (write the user's reason in `benefit.accepted`). The map marks it open until the adopter gains something or `accepted` is written.

Two promises that cannot both hold go to `story.conflicts[]` as `between` (the two promises in the user's words); when the user picks, write the choice in `chosen`. Common pairs: reissue after loss against "nobody knows who holds it"; a public total against one hidden choice per transaction; "the operator cannot see it" against "the operator checks it".

### D4. How to report it

In Korean, plain nouns: `기획 점검` for this part, one line per item as `{유형} · {기획 문장} · {필요한 것}`; an item still open is `미결정`, counted as `미결정 {n}건`; lifecycle answers the user did not handle are `미처리`. All items of this part are `미시험`.
