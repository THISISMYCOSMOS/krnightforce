# Fix patterns: plans that do not fit one circuit

Read in step 1 when a plan sentence is `total`, `compare` or `cancel`, or a lifecycle answer needs a design (`leaves`, `changes`). Each pattern lists the pitfall first, then the fix, then the attack that checks it. Holed/fixed example pairs live in `bench/scenarios/` and `docs/design-guide/examples/` (repository only); probe ids (p04b, ...) name the compiler probes a rule was checked with (`criteria.md`).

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

## Compare hidden values of several people

- Pitfall: "the highest bid wins and losing bids stay secret", "rank the scores without showing them". A proof is made on one person's device from that person's private state and the public ledger; it cannot read another person's hidden value. No single circuit compares values that are hidden from everyone.
- Options (the user picks; write the choice in the design):

| Option | On chain | Who learns each value | Cost |
| --- | --- | --- | --- |
| Commit, then reveal after a deadline | a commitment per person before the deadline; after it each holder opens theirs and the circuit keeps the best so far | everyone, after the deadline | two calls per person; a holder who loses the nonce or chooses not to open drops out, so decide what happens to them (deposit, forfeit); values are hidden only until the deadline |
| One organizer only | commitments; each holder gives the opening to the organizer off chain (`shareWith`); the organizer publishes the result | the organizer sees every value | nobody else can check the result unless the winning opening is published |
| Reveal the values, hide who | values on chain with a membership proof and a scoped nullifier | everyone, but not whose | the values themselves are public from the start |

- Comparing values that stay hidden from everyone, organizer included, needs a separate protocol (multi-party computation). proof-kit has no pattern for it; say so instead of improvising one. The official Private Reserve Auction example keeps bids public and hides only the reserve.
- The deadline needs a time source: an operator-set ledger field or `blockTimeGte` (`midnight-terms.md`, "Identity and time"); never a time the caller supplies.
- Checked by: A2 on each commitment (a bid has few candidates when the app fixes a step and a range). The comparison across people is untested: the engine runs one identity per call.

## People who leave

- Pitfall: "members only" is designed, "former members no longer" is not. `HistoricMerkleTree` accepts proofs against earlier roots and is not suited to items that are often removed or replaced (official docs, "Private data"). A member who left may keep a path that still verifies.
- Options (the user picks; write the choice in the design):

| Option | How | Cost |
| --- | --- | --- |
| A new tree per period | members are enrolled again each season; the circuit checks only the current season's tree | every member re-enrols; the period becomes the unit of "once" |
| Revocation list | the operator publishes a tag per removed member; the use circuit proves its own tag is not in the set | the operator must know which tag belongs to whom, so enrolment is not anonymous towards the operator; this shape has not been compiled here, write it as a fork and compile both |
| Not handled on chain | removal is enforced elsewhere (at the door, by the backend) or not at all | write it under `## Design gaps` as `accepted: <reason>` |

- A lost device is the same question from the other side: reissuing a credential needs a way to void the old one, which is one of the rows above (`circuit-design.md`, `## Kept by the user`, `recovery`).
- Checked by: nothing. Revocation and expiry are untested.

## All records, not just one

- Pitfall: a Merkle membership proof shows one record is in the set. It does not show every record was processed, in order, once.
- Fix: put the record count inside each leaf, and assert `record.index == pathIndex(path) == cursor` per step; finish only when `cursor == count`. Use different domain tags for leaves and inner nodes (and for each kind of hash: rule, state, record) so one kind cannot pass as another.

## Keep what a verifier will re-check

- Pitfall: a single ledger slot (`resultCommitment`) overwritten by each new submission. A verifier who stored an older opening can no longer check it against the chain.
- Fix: key it by the submission's nullifier (`Map<nullifier, commitment>`), so each result stays checkable.

## Plan for change at deployment

- Pitfall: a value fixed in the constructor (a rule hash, an issuer key) cannot change. When the rule gets a new version, the stored state is bound to the old one and nothing can move it.
- Fix: decide before deploying whether the value can change. If it can, add an authorized circuit that rebinds the state to the new value, and test the move.
