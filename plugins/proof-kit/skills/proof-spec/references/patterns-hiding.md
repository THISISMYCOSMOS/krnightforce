# Fix patterns: hiding values

Read when a failure is EXPOSED, RECOVERABLE, PARTIAL or a path finding (A1, A2, A5), or UNBOUND from T2, and in step 3 for the building block of each value. Each pattern lists the pitfall first, then the fix, then the attack that checks it. Holed/fixed example pairs live in `bench/scenarios/` and `docs/design-guide/examples/` (repository only); probe ids (p04b, ...) refer to `docs/design-guide/compiler-probe/`.

## Hide a value: salted commitment

- Pitfall: `disclose(persistentHash(value))` compiles (p04b). If the value has a small range (age, code, PIN, coordinates in a known box), hashing candidates recovers it.
- Pitfall: `persistentCommit(value, constant)` compiles without `disclose()` (p05b). So do a salt derived from the secret (p05c, p19). The compiler assumes the salt is random; it is not checked.
- Pitfall: reusing one salt for two commitments links them.
- Fix: a fresh random nonce per value, supplied as a witness and kept by the user: `persistentCommit(value, nonce())`.
- Checked by: A2 (recovery) for a hash or a constant salt. Salt reuse across two values is untested; check it in the design table (`design-check.md`, item 5). Examples: `bench/scenarios/health-claim-hash`, `bench/scenarios/constant-salt`.

## Reveal only a fact

- Pitfall: disclosing the whole value (or a whole struct, p26) when the design needs one fact.
- Fix: `disclose(age >= 18)`, and list the fact under `mayReveal` in the spec.
- Checked by: A1 against the spec. Example: `bench/scenarios/predicate-disclosure`.

## Do not choose ledger cells by a hidden value

- Pitfall: `if (disclose(choice)) yes.increment(1) else no.increment(1)` shows which cell moved.
- Fix: store a commitment to the choice, or reveal the choice on purpose and hide only who made it. Pick one of the options in "Hidden inputs, public total" below.
- Checked by: A5 against the spec. Example: `bench/scenarios/vote-branch`.

## Read a secret witness once

- Pitfall: a circuit that calls the same witness twice (once in an ownership check, once in a nullifier) gets two independent private inputs. The prover can return the real secret to the check and anything to the nullifier, so "one per owner" stops holding. It compiles. Probe p29 runs it: three repeat submissions with a split witness are all accepted; tests with an honest witness never notice.
- Fix: read it once into a local and pass that local to every use (`const s = secret(); assert(key(s) == owner); ... hash([tag, scope, s])`). Probe p29b: the same split witness is rejected.
- Checked by: T2 (split witness), `UNBOUND`. Example: `bench/scenarios/split-witness`. The diagnostic `packages/proof-kit/scripts/count-witness-reads.mts` lists read counts without a verdict. Three of the seven bench scenarios had this mistake until 2026-11-24 (`docs/design-guide/lessons-first-build.md`).

## Recompute in the circuit; do not accept a result

- Pitfall: the circuit takes a score, total or eligibility computed elsewhere and only commits to it. The commitment fixes the value but proves nothing about how it was computed (criterion 10: nobody vouches for it).
- Fix: take the raw inputs (or the previous state's opening) as witnesses and recompute the result in the circuit; assert it equals the candidate. Use checked integer arithmetic (`Uint` with a range-checked cast), not `Field`, so totals cannot wrap around.
- Checked by: T2 only when the witness is read twice. A witness read once and bound by nothing is untested; the `bound by` column is the check (`design-check.md`, item 3).

## Show the verifier only

- Pitfall: putting exact values on the public ledger because one party (an insurer, an office) needs them.
- Fix: store `persistentCommit(values, nonce)` on chain and give that party the opening off chain; the party recomputes the commitment and compares. Everyone else sees only the commitment.
