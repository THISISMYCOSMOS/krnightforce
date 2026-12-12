# Fix patterns (index)

Find the pattern here, then read only the file it is in. Each pattern gives the pitfall first, then the fix, then the attack that checks it. Other files cite a pattern as `patterns.md`, "<name>"; the name is the section heading in the file below.

## From an engine failure

| Failure (`kind`, `attack`) | Pattern | File |
| --- | --- | --- |
| `EXPOSED` (A1) on a value that should stay hidden | "Reveal only a fact", or "Hide a value: salted commitment" | `patterns-hiding.md` |
| `RECOVERABLE` (A2): a hash or a constant salt | "Hide a value: salted commitment" | `patterns-hiding.md` |
| `PARTIAL` (A1): more than the declared fact | "Reveal only a fact" | `patterns-hiding.md` |
| `where: path` (A5): a hidden value picks a ledger cell or branch | "Do not choose ledger cells by a hidden value"; for tallies, "Hidden inputs, public total" | `patterns-hiding.md`, `patterns-plan.md` |
| `UNBOUND` (T2): a witness read more than once | "Read a secret witness once" | `patterns-hiding.md` |
| `UNBOUND` (T4): a foreign Merkle path accepted | "Membership in a group" | `patterns-identity.md` |

## From the plan or the design check

| Pattern | File |
| --- | --- |
| "Hide a value: salted commitment", "Reveal only a fact", "Do not choose ledger cells by a hidden value", "Read a secret witness once", "Recompute in the circuit; do not accept a result", "Show the verifier only" | `patterns-hiding.md` |
| "The one who vouches sees the value", "Someone must vouch for a credential", "Membership in a group", "One action per member, unlinkable: scoped nullifier", "Decide the unit of "once"", "Prove ownership" | `patterns-identity.md` |
| "Hidden inputs, public total", "Compare hidden values of several people", "People who leave", "All records, not just one", "Keep what a verifier will re-check", "Plan for change at deployment" | `patterns-plan.md` |

proof-kit has no pattern for a secret choice with a total anyone can check, or for comparing values hidden from everyone (organizer included): those need a separate protocol. Say so instead of improvising one.
