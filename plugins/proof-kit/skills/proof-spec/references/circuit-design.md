# Circuit design table (`circuit-design.md`)

The design proposal (`design-output.md`) is read once in chat. This file keeps the circuit design next to the contract, one row per circuit and input, so the skeleton, a reviewer and a later comparison with the engine report all start from the same table. Write it in step 3, right after the user agrees to part 2 of the proposal and before the skeleton. Save it next to `privacy-spec.json`.

## Rules

1. **Fixed words.** Section headings, column headers and the values of the `kind`, `visibility`, `pattern` and `holds` columns use the words listed below, so tools can read the file later. Every other cell is free text in the user's language.
2. **One row per circuit and input.** An input used by two circuits gets a row in each, because what binds it can differ (the issuer at issue time, a stored commitment at verification).
3. **Every witness has a `bound by` cell.** It names what constrains the value: a commitment the issuer or operator wrote, ledger state, or a secret behind a stored key (`skeleton.md` rule 8, criterion 10). A value the user may choose freely is written `free: <why>`, so the choice is on record. An empty cell or `none` is a design gap.
4. **Gaps stop the design.** List every gap under `## Design gaps` and ask who vouches. Do not write the skeleton while a gap is open, unless the user accepts it in words; then write `accepted: <the user's reason>` on that line.
5. **The table records intent, not results.** Never write "safe", "checked" or "passes" in it. Pass and fail come only from the engine report. `bound by` is guidance (criterion 10); the engine checks only two parts of it, a witness read twice in one call (T2) and a Merkle path that is not the caller's own (T4).
6. **Keep it in step with the spec.** When the design changes (a fork comparison, a fix after a failing test), update this table and `privacy-spec.json` together. Every `hidden` row should have a matching `hidden` entry in the spec, and every `fact`, `path` or `public` row a `mayReveal` entry for that circuit. A `fact` or `path` witness is also listed under `hidden` (only the fact or the branch may leave, not the value), with its `range`. A `public` arg needs only the `mayReveal` entry.
7. **Helper witnesses get rows too.** Nonces, secrets and Merkle paths are witnesses: give each a row and a `bound by`. Typical cells: a nonce is `free: fresh random per value, kept by <who>`; a secret behind a stored key is `stored key: <field>`; a member secret is `ledger: <tree> root, leaf = leafOf(secret)`; a path is `ledger: <tree> root, leaf = leafOf(secret)` (T4 checks this one). They go under `hidden` in the spec without a `range`.
8. **`pattern` for a fact row** is the building block that binds the value, usually `commit` (the fact is checked against a stored commitment). There is no `fact` pattern.
9. **What the user keeps.** Every `secret-key` witness, every nonce and every secret that feeds a nullifier gets a row under `## Kept by the user`: when it is created, which circuits need it, what the user can no longer do if it is lost, and how it is recovered. `none` is a valid recovery, written with the consequence the user accepts (`none: the bid is void`). An empty recovery cell is a design gap (rule 4). `recovery` uses the user's answer to the lifecycle question `loses` (`plan-check.md`). Tell the user this table is the list of things their app must store on the device and back up; the proof cannot be made again without them. Example rows: `member secret | enrolment | enter | cannot enter | reissue: operator enrols a new leaf; the old leaf stays valid (accepted)` and `bid nonce | bid | reveal | cannot open the bid | none: the bid is void`.
10. **What the app must keep, outside the contract.** The engine runs the circuits with its own witness values, never the user's DApp code, so promises that live in that code are never checked. List them under `## App promises (not checked)`, one row per promise that applies to this design, with where in the app it must hold. Start from these three and drop a row only when the design has no such value:
    - a nonce or salt is made fresh once per value and stored, never regenerated or reused;
    - a secret is not sent to a server, written to a log or put in an analytics event;
    - a witness returns the same value every time it is read in one call (T2 checks the circuit side only, not the DApp's witness function).
    Every row is reported as untested, before and after `/proof:attack` (`design-check.md`, "How to report it").

## Format

```markdown
# Circuit design: <app name>

## Circuits
| circuit | caller | changes on ledger |
| --- | --- | --- |

## Inputs
| circuit | input | kind | visibility | on chain as | pattern | bound by |
| --- | --- | --- | --- | --- | --- | --- |

## Ledger fields
| field | type | written by | holds | reader learns |
| --- | --- | --- | --- | --- |

## Kept by the user
| value | created at | needed by | if lost | recovery |
| --- | --- | --- | --- | --- |

## App promises (not checked)
| promise | value | where in the app |
| --- | --- | --- |

## Design gaps
- none
```

Column values:

| Column | Values |
| --- | --- |
| `kind` | `witness` (the DApp supplies it, unseen by others) or `arg` (a circuit argument) |
| `visibility` | `hidden` (nothing about it leaves the device), `fact` (only a fact about it is revealed, e.g. "18 or over"), `path` (which ledger cell or branch it selects is revealed, e.g. which counter a vote moves; `mayReveal` kind `path`), `public` (the value itself is revealed), `verifier` (opened to one verifier off chain, `shareWith`) |
| `on chain as` | the ledger field and form it ends up in, e.g. `credentials (commitment)`, or `—` when nothing is written |
| `pattern` | `commit`, `nullifier`, `merkle-member`, `secret-key` (a key hash is stored; the caller proves it knows the secret), `none`, or `other: <name>` |
| `bound by` | e.g. `issuer: issuer_commit`, `ledger: credentials[id]`, `stored key: adminKeyHash`, `free: the voter's own choice` |
| `holds` | `value`, `commitment`, `nullifier`, `key-hash`, `merkle-tree`, `counter`, `set-of-ids`, or `other: <what>` |
| `if lost` | what the user can no longer do, in the app's words: "cannot enter", "cannot open the bid" |
| `recovery` | `reissue: <who, and what happens to the old entry>`, `backup: <where>`, or `none: <what the user accepts>` |
| `reader learns` | every ledger field is public; say in words what anyone reading it learns, e.g. "which credential ids belong to adults" |

## Example

`bench/scenarios/health-credential/circuit-design.md` is the table for the health credential walkthrough (`docs/design-guide/walkthrough-health-credential.md`). It has no membership or nullifier rows; for those, use the rows in rule 7 and the cells given in `patterns.md` ("Membership in a group", "One action per member").
