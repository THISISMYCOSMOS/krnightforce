# Fix patterns: who vouches, members, once

Read when a failure is UNBOUND from T4, in step 1 when a plan sentence is `own-fact`, `membership` or `once`, and in the design check (items 3, 4, 6, 8). Each pattern lists the pitfall first, then the fix, then the attack that checks it. Holed/fixed example pairs live in `bench/scenarios/` and `docs/design-guide/examples/` (repository only); probe ids (p04b, ...) name the compiler probes a rule was checked with (`criteria.md`).

## The one who vouches sees the value

- Pitfall: the party that checks a value in the real world (an ID card, an income document) learns it. If that same party is the one the value must be hidden from, the design cannot hide it.
- Fix: let a different party vouch: an issuer checks the document once and writes a commitment; the party that must not learn the value only sees the proof of a fact against that commitment. Write the issuer as `bound by: issuer: ...` and in `vouchedBy`. If no such issuer exists, say that the goal changes.

## Someone must vouch for a credential

- Pitfall: anyone can register a credential for any value, so proofs about it prove nothing.
- Fix: only an issuer fixed at deployment can issue; the issuer proves knowledge of its secret.
- Examples: `docs/design-guide/examples/issuer-holed.compact`, `issuer-fixed.compact`.
- Not covered: signature-based issuance. Its standard-library usage was not confirmed for compiler 0.36.1.

## Membership in a group

- Use a Merkle tree to prove "one of the registered members".
- Pitfall: a tiny group hides almost nothing (official docs: "a tree with three leaves gives almost no privacy").
- Pitfall: branching on the result of `checkRoot` leaves the result bit in the transcript (midnight-expert compact-privacy-disclosure).
- Pitfall: the path proves that some leaf is in the tree, not that it is the caller's. If the circuit never compares `path.leaf` with the leaf it computes from the caller's secret, a non-member submits a registered member's path (leaves are public) with any secret, and every new secret gives a new nullifier. This hole appeared in two of the four first builds of the baseline experiment (`#7`).
- Fix: compute the leaf from the secret inside the circuit and assert `path.leaf == leafOf(sk)` before `checkRoot`; derive the nullifier from the same secret. In `circuit-design.md`, the path's `bound by` is `ledger: members root, leaf = leafOf(secret)`.
- Checked by: T4 (foreign path). The setup enrolls one leaf; the attack changes the caller's secret and answers the path witness with the enrolled leaf's path. `member-holed` fails (`UNBOUND`, criterion 10); `member-fixed` passes.
- Examples: `docs/design-guide/examples/member-holed.compact`, `member-fixed.compact`.

## One action per member, unlinkable: scoped nullifier

- Pitfall: a nullifier that hashes only the secret is the same in every poll and links all of one member's actions.
- Fix: `persistentHash([domainTag, scope, secret])` where scope is the poll or round id.
- Pitfall: the scope comes from the caller (a `season` argument) and the circuit never checks it. The caller names a new scope for each use, so "once per season" does not hold. A scope argument is fine when the circuit compares it with the ledger: `assert(season == current_season)` on an operator-set field, or membership in a set of registered polls. `blockTimeGte` alone gives only a lower bound; a window needs an upper bound too.
- Pitfall: at use, disclosing the commitment that was stored at issue (to show it is in the set) links every use to the issue and to each other. Reveal only the scoped nullifier at use; prove membership with a Merkle path, not by disclosing the stored value.
- Checked by: untested (no linking attack). Check it in the design table (`design-check.md`, item 6 and 7). Example: `docs/design-guide/examples/nullifier-fixed.compact`.

## Decide the unit of "once"

- Pitfall: a nullifier built from the current state is new whenever the state changes, so "one application per period" is not enforced on chain; a nullifier built from the secret alone links every action (see scoped nullifier above).
- Fix: put exactly the unit you mean into the nullifier: `hash([tag, period or round, secret])` for "once per period". Write the unit in the design; if it is enforced off chain, say so.

## Prove ownership

- Pitfall: `assert(ownPublicKey() == owner)` — the caller supplies `ownPublicKey()`, and storing it (p21, compiles) links every action of the owner.
- Fix: store a domain-separated hash of an owner secret; check knowledge of the secret. Prefer OpenZeppelin `ZOwnablePK` in real contracts.
- Checked by: untested (caller identity). Check it in the design table (`design-check.md`, item 8).
- Examples: `docs/design-guide/examples/owner-holed.compact`, `owner-fixed.compact`.
