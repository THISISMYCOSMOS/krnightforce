# Fix patterns

Each pattern lists the pitfall first, then the fix, then the attack that checks it. Holed/fixed example pairs live in `bench/scenarios/` and `docs/design-guide/examples/`; all compile with Compact 0.36.0. Probe ids (p04b, ...) refer to `docs/design-guide/compiler-probe/`.

## Hide a value: salted commitment

- Pitfall: `disclose(persistentHash(value))` compiles (p04b). If the value has a small range (age, code, PIN, coordinates in a known box), hashing candidates recovers it.
- Pitfall: `persistentCommit(value, constant)` compiles without `disclose()` (p05b). So do a salt derived from the secret (p05c, p19). The compiler assumes the salt is random; it is not checked.
- Pitfall: reusing one salt for two commitments links them.
- Fix: a fresh random nonce per value, supplied as a witness and kept by the user: `persistentCommit(value, nonce())`.
- Checked by: A2 (recovery). Examples: `bench/scenarios/health-claim-hash`, `bench/scenarios/constant-salt`.

## Reveal only a fact

- Pitfall: disclosing the whole value (or a whole struct, p26) when the design needs one fact.
- Fix: `disclose(age >= 18)`, and list the fact under `mayReveal` in the spec.
- Checked by: A1 against the spec. Example: `bench/scenarios/predicate-disclosure`.

## Do not choose ledger cells by a hidden value

- Pitfall: `if (disclose(choice)) yes.increment(1) else no.increment(1)` shows which cell moved.
- Fix: store a commitment to the choice, or reveal the choice on purpose and hide only who made it. Pick one of the options in "Hidden inputs, public total" below.
- Checked by: A5 against the spec. Example: `bench/scenarios/vote-branch`.

## One action per member, unlinkable: scoped nullifier

- Pitfall: a nullifier that hashes only the secret is the same in every poll and links all of one member's actions.
- Fix: `persistentHash([domainTag, scope, secret])` where scope is the poll or round id.
- Checked by: A3 (planned). Example: `docs/design-guide/examples/nullifier-fixed.compact`.

## Prove ownership

- Pitfall: `assert(ownPublicKey() == owner)` — the caller supplies `ownPublicKey()`, and storing it (p21, compiles) links every action of the owner.
- Fix: store a domain-separated hash of an owner secret; check knowledge of the secret. Prefer OpenZeppelin `ZOwnablePK` in real contracts.
- Examples: `docs/design-guide/examples/owner-holed.compact`, `owner-fixed.compact`.

## Someone must vouch for a credential

- Pitfall: anyone can register a credential for any value, so proofs about it prove nothing.
- Fix: only an issuer fixed at deployment can issue; the issuer proves knowledge of its secret.
- Examples: `docs/design-guide/examples/issuer-holed.compact`, `issuer-fixed.compact`.
- Not covered: signature-based issuance. Its standard-library usage was not confirmed for compiler 0.36.0.

## Read a secret witness once

- Pitfall: a circuit that calls the same witness twice (once in an ownership check, once in a nullifier) gets two independent private inputs. The prover can return the real secret to the check and anything to the nullifier, so "one per owner" stops holding. It compiles. Probe p29 runs it: three repeat submissions with a split witness are all accepted; tests with an honest witness never notice.
- Fix: read it once into a local and pass that local to every use (`const s = secret(); assert(key(s) == owner); ... hash([tag, scope, s])`). Probe p29b: the same split witness is rejected.
- Checked by: T2 (split witness), `UNBOUND`. Example: `bench/scenarios/split-witness`. The diagnostic `packages/proof-kit/scripts/count-witness-reads.mts` lists read counts without a verdict. Three of the seven bench scenarios had this mistake until 2026-11-24 (`docs/design-guide/lessons-first-build.md`).

## Recompute in the circuit; do not accept a result

- Pitfall: the circuit takes a score, total or eligibility computed elsewhere and only commits to it. The commitment fixes the value but proves nothing about how it was computed (criterion 10: nobody vouches for it).
- Fix: take the raw inputs (or the previous state's opening) as witnesses and recompute the result in the circuit; assert it equals the candidate. Use checked integer arithmetic (`Uint` with a range-checked cast), not `Field`, so totals cannot wrap around.

## All records, not just one

- Pitfall: a Merkle membership proof shows one record is in the set. It does not show every record was processed, in order, once.
- Fix: put the record count inside each leaf, and assert `record.index == pathIndex(path) == cursor` per step; finish only when `cursor == count`. Use different domain tags for leaves and inner nodes (and for each kind of hash: rule, state, record) so one kind cannot pass as another.

## Decide the unit of "once"

- Pitfall: a nullifier built from the current state is new whenever the state changes, so "one application per period" is not enforced on chain; a nullifier built from the secret alone links every action (see scoped nullifier above).
- Fix: put exactly the unit you mean into the nullifier: `hash([tag, period or round, secret])` for "once per period". Write the unit in the design; if it is enforced off chain, say so.

## Keep what a verifier will re-check

- Pitfall: a single ledger slot (`resultCommitment`) overwritten by each new submission. A verifier who stored an older opening can no longer check it against the chain.
- Fix: key it by the submission's nullifier (`Map<nullifier, commitment>`), so each result stays checkable.

## Show the verifier only

- Pitfall: putting exact values on the public ledger because one party (an insurer, an office) needs them.
- Fix: store `persistentCommit(values, nonce)` on chain and give that party the opening off chain; the party recomputes the commitment and compares. Everyone else sees only the commitment.

## Plan for change at deployment

- Pitfall: a value fixed in the constructor (a rule hash, an issuer key) cannot change. When the rule gets a new version, the stored state is bound to the old one and nothing can move it.
- Fix: decide before deploying whether the value can change. If it can, add an authorized circuit that rebinds the state to the new value, and test the move.

## Hidden inputs, public total

- Pitfall: "each choice is secret, the total is public" cannot both hold per transaction. If one call adds one choice to a public counter, the counter's change is the choice.
- Options (the user picks; write the choice in the design):

| Option | On chain | Who learns each choice | Cost |
| --- | --- | --- | --- |
| Reveal the choice, hide the chooser | membership proof + scoped nullifier; the call moves the counter for its choice | everyone, but not who made it | in a small group, call times can point to a person; `mayReveal` kind `path` on the choice |
| Commit, then reveal after a deadline | first a commitment per choice (with nullifier), then each holder opens it and the counter moves | everyone after the deadline, still not who | two calls per person; unopened choices are not counted |
| One tallier only | commitments; the tallier gets each opening off chain (`shareWith`) and publishes the total | the tallier sees every choice | nobody else can check the total |

- A secret choice with a total anyone can check needs a separate protocol (homomorphic or mix-based tallying). proof-kit has no pattern for it; say so instead of improvising one.
- Checked by: A5 against the spec (the choice must be declared `path` in the first option and hidden in the others).

## The one who vouches sees the value

- Pitfall: the party that checks a value in the real world (an ID card, an income document) learns it. If that same party is the one the value must be hidden from, the design cannot hide it.
- Fix: let a different party vouch: an issuer checks the document once and writes a commitment; the party that must not learn the value only sees the proof of a fact against that commitment. Write the issuer as `bound by: issuer: ...` and in `vouchedBy`. If no such issuer exists, say that the goal changes.

## Membership in a group

- Use a Merkle tree to prove "one of the registered members".
- Pitfall: a tiny group hides almost nothing (official docs: "a tree with three leaves gives almost no privacy").
- Pitfall: branching on the result of `checkRoot` leaves the result bit in the transcript (midnight-expert compact-privacy-disclosure).
- Pitfall: the path proves that some leaf is in the tree, not that it is the caller's. If the circuit never compares `path.leaf` with the leaf it computes from the caller's secret, a non-member submits a registered member's path (leaves are public) with any secret, and every new secret gives a new nullifier. This hole appeared in two of the four first builds of the baseline experiment (`#7`).
- Fix: compute the leaf from the secret inside the circuit and assert `path.leaf == leafOf(sk)` before `checkRoot`; derive the nullifier from the same secret. In `circuit-design.md`, the path's `bound by` is `ledger: members root, leaf = leafOf(secret)`.
- Checked by: T4 (foreign path). The setup enrolls one leaf; the attack changes the caller's secret and answers the path witness with the enrolled leaf's path. `member-holed` fails (`UNBOUND`, criterion 10); `member-fixed` passes.
- Examples: `docs/design-guide/examples/member-holed.compact`, `member-fixed.compact`.
