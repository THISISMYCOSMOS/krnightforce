# Verdicts

Every verdict comes from executing the contract in the local runtime (compiled with `--skip-zk`; no proof is made). Each attack runs single calls; the engine varies one hidden input at a time (witness values and circuit arguments; struct fields and vector elements separately), holding everything else fixed, and compares what lands on chain: the public transcript of the call, or the ledger state after the constructor.

## Report fields

The report has `units` (one per circuit, plus `<constructor>`). Each unit has `status` (`tested` or `untestable` with a `reason`) and `inputs`. Each input has `input` (`witness:<name>` or `arg:<name>`, struct fields as `.field`), `type`, `entropy`, `status`, and `findings`. Each finding has:

- `kind`: `EXPOSED`, `RECOVERABLE`, `PARTIAL`, `TAG`, `MASKED`, `UNBOUND` (T2: a witness read more than once accepts different values per read; T4: a Merkle path of another enrolled leaf is accepted; always a failure, criterion 10)
- `where`: `value`, `path`, `ledger` (constructor state) or `result` (return value)
- `location`: transcript op index (`op 3`), ledger cell (`cell 1`), `shape` or `result`
- `attack`: `A1`, `A2`, `A5`, `T2` or `T4`
- `derived` (`hash` / `direct`), `disclosure` (`declared` / `spec` / null)
- `onChain`, `failure`, `criteria` (design criteria a failure breaks), `detail`, `evidence`

Only `failure: true` counts.

## Kinds

| Kind | How the engine decides it |
| --- | --- |
| `EXPOSED` | The varied value appears verbatim in the observation in at least two samples. |
| `RECOVERABLE` | The observation is one-to-one in the value, and trying candidates (the whole domain for small types, otherwise a dictionary up to the budget, default 12000) reproduced the base observation with the true value first. |
| `PARTIAL` | Two different values gave the same observation (a property leaks, e.g. `x > 100`), or a different candidate matched before the true one. |
| `MASKED` | The observation changes with the value, but also changes when only another input named as a secret (a salt, nonce, key, `r`) changes. A public key or an id does not mask; nor does a secret that reaches the hash only through a value already on chain (then the value is tried as usual). No enumeration is attempted. |
| `UNBOUND` | Attack T4 (foreign path): a Merkle path witness was answered with the path of another enrolled leaf than the one the call asked for (after another witness, usually the caller's secret, changed), and the call still succeeded. The path is not tied to the caller. Always a failure, criterion 10. The deployment and setup calls keep the base values (the victim's); a path the call binds stays plumbing and gets no input of its own. Attack T2 (split witness). The circuit read this witness more than once in one call, and the call still succeeded when the first read, or the later reads, got a different value. Each read is a separate private input, so the value checked (against a commitment, an owner key) and the value used (in a fact, a nullifier) can differ. Always a failure, criterion 10; `mayReveal` does not cover it. Reads are counted per witness and arguments: a witness that takes an argument and is called with different ones is several inputs and is not flagged; the same arguments twice are. A no-argument witness meant to return fresh randomness on each call is flagged too, on purpose: each call is an unbound input, so read it once. `location` is the read count (with the arguments, if any). If A1 could not vary the input (one read is bound by a check), T2 still tests it: the input counts as tested and keeps A1's note. |
| `TAG` | The observation is one-to-one in the value but was not recovered: either the value is high-entropy (a key, salt, id), or a guessable value was not found within the budget (the detail says which). Same value, same tag, so it matters for linking (A3). When the value is a `Bytes` or `Field` whose name has neither a secret word (`secret`, `key`, `salt`, `nonce`, ...) nor a low-entropy word, its high entropy is only assumed; when no candidate was tried (no numeric `range` in the spec): the finding carries `evidence.entropyAssumed`, prints as "tag (entropy assumed from the name: not tried)", and is counted in `summary.assumed`. It is not a failure and does not change the exit code. |

`where` says where the difference appeared: `value` (a value in the transcript), `path` (which ledger cell was touched, or a different sequence of operations; attack A5), `ledger` (constructor state), `result` (the circuit's return value).

Return values go to the caller (the DApp or calling contract), not on chain: the transaction carries only a commitment to inputs and outputs. Findings at `result` have `onChain: false` and never fail.

`status: "untestable"` is not a kind. A unit is untestable when its base run fails (the reason is the error); an input is untestable when every varied run fails or its type cannot be built (opaque types, contract references). Untestable is never a pass; it is gray in the map.

Verdicts rest only on runs that happened:

- **Run cap.** Each unit has a hard cap on runs (budget + 2000 by default, setup calls, probes and retries included). A run the cap refuses never happened. If the cap cut an input's samples or its recovery short and no failure was found from the runs that did happen, the input is untestable with the reason "run cap reached". If a failure was found, it stays, with `evidence.capped`.
- **Recovery position.** A2 reports `RECOVERABLE` only when the true value was reached among the candidates that actually ran. A base value past them (a threshold from the source, a large number with no spec range) is "not recovered within N candidates (the value lies beyond them)", never recovered.
- **Follow mode.** Setup calls normally stay fixed while an input varies. Only an input that cannot vary with them fixed (probed with spread samples, values next to the base, the source constants and their offsets, the spec range bounds) is attacked with the setup calls following it. Such an input carries the note "tested with setup calls following this input; leaks through the setup-written value cannot be seen". A difference that equals a value the following setup call wrote may be that write read back, or a real leak of the same value; the engine cannot tell which cell wrote it, so the verdict stands and the finding carries `evidence.setupWrote` and "check by hand". T2 split runs refused by the run cap make the input untestable rather than clean.

## Failure rule

A failure is leakage outside the leakage description: something lands on chain that `privacy-spec.json` does not allow (`mayReveal`), or a value is recovered through a hash or commitment, which fails with or without a spec. Each finding also carries:

- `derived`: `"hash"` when every differing value was an output of the runtime's hash or commitment functions in that run (the engine logs `persistentHash`, `persistentCommit`, `transientHash`, `transientCommit` while it runs), otherwise `"direct"`.
- `disclosure`: why a failure kind is not a failure — `"declared"` (no spec; the code disclosed it directly) or `"spec"` (`mayReveal` allows it) — or `null`. A `"spec"` finding with `derived: "hash"` keeps the mark but is still a failure, printed as "allowed by spec, but recovered from a hash".

| Situation | With `privacy-spec.json` | Without it |
| --- | --- | --- |
| Value, fact or path revealed directly (`derived: "direct"`) | Fails unless `mayReveal` covers it | `disclosure: "declared"`, not a failure |
| Value recovered through a hash or commitment (`derived: "hash"`) | Fails, even when `mayReveal` covers it | Fails (the compiler trusted it to hide) |
| Masked by a secret, or a tag | Pass | Pass |
| Linked actions listed in `unlinkable` | Not checked (no linking attack); counted in `summary.unchecked` | — |

`mayReveal` coverage is by circuit + input: `kind: "value"` covers `EXPOSED` and `RECOVERABLE`, `"fact"` covers `PARTIAL`, `"path"` covers any failure at `where: "path"`. The `fact` text is for people; the engine does not evaluate it.

The CLI takes `--spec <file>`; without it, `privacy-spec.json` next to the contract source is used if present (`--no-spec` turns this off).

## Verifier checks

For each `hidden` entry with `shareWith` in the leakage description, the report has a `verifierChecks` entry: `ok` with the circuits where a finding on that input has `onChain: true` and kind `MASKED` or `TAG` (a nonce-masked or hashed value of it lands on chain, so the named party can check the opening it gets off chain), or `missing` when there is none. Struct fields count for their parent input. These come from findings only, never from the source.

A `missing` check is not a privacy failure: it does not change `failure`, `summary.failures` or the exit code. It is counted in `summary.verifierMissing` and printed as `verifier check: <input> → <party>: MISSING`. On the map, the input node shows `verifier: <party>` (its Korean twin with `PROOFKIT_LANG=ko`).

## Map colors

The labels below are the English ones; with `PROOFKIT_LANG=ko` the map uses their twins in the `ko` table of `scripts/labels.mjs`.

| Color | Kinds |
| --- | --- |
| `hidden` | no difference in any sample |
| `proof only` | `MASKED`, `TAG` (except a `TAG` with `evidence.entropyAssumed`) |
| `public` | `disclosure` is `"spec"` or `"declared"` |
| `at risk` | failures |
| `not tested`, gray | untestable, or a `TAG` with `evidence.entropyAssumed` (recovery not tried) |

## Scope

Each attack runs single calls with one hidden input varied at a time; leaks that need several inputs varied together, or several calls compared, are not tried, and linking across calls is not tested. `MASKED` and an entropy-assumed `TAG` depend on identifier names (secret words such as `secret`, `key`, `salt`, `nonce`), so a misleading name can change them. Of the witness-trust attacks, T2 covers only witnesses read more than once in a call, and T4 only Merkle path witnesses answered from the ledger; other false-witness, impersonation and caller-time attacks are out of scope (code review covers them: `compact-core:audit-compact`). A pass means "not reproduced by this attack list", not "safe". Fee addresses, unshielded tokens, network metadata, wallets and proving servers are out of scope.
