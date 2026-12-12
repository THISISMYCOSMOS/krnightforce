---
name: proof:proof-attack
description: Use when checking whether values a Compact (Midnight) contract means to hide really stay hidden on chain — running the privacy attack tests (/proof:attack), reading a proof-kit engine report, or answering "does this contract leak X?". Korean triggers include 누출, 드러나는지, 숨김 확인, 공격 시험, 프라이버시 시험, report.json. Verdicts come only from executing the contract in the local simulator.
version: 0.0.2
---

# Proof Kit: privacy attack tests

> Paths under `docs/`, `bench/` and `packages/` name files in the [krnightforce repository](https://github.com/THISISMYCOSMOS/krnightforce), not in the plugin or the user's project; do not search for them.

The proof-kit engine runs a compiled Compact contract in the local simulator and attacks it. It decides pass or fail. You run it, read its output, and explain it. You never judge privacy yourself.

## When NOT to use

- Access-control and witness-trust audits (`ownPublicKey()` gating, missing authorization): `compact-core:audit-compact`.
- Deciding what to hide, or how to fix a leak: `proof:proof-spec` (fix patterns).
- The privacy map: `proof:proof-map`.
- Fee addresses, unshielded tokens, network metadata, wallets, proving servers: out of scope. Say so.
- Compile errors about `disclose()`: the compiler's job; fix the compile first.

## Rules

1. **Only engine verdicts are findings.** Do not reason about leaks from the source ("this hash looks unsalted" is not a finding), and never write "suspected", "possible" or "may leak". When the user asks for more than the engine found, say the engine is the only judge; a concern from reading the code can be named only as untested (`proof:proof-spec`, design check), never as a leak.
2. **A pass is not "safe".** Say "not reproduced by this attack list", and give the untested count beside it.
3. **No spec, say it first.** When the report's `spec` is null, the first thing you say is that this run was judged without the user's promise, so every direct disclosure passed as declared. Then suggest `/proof:spec`.
4. **`UNTESTABLE` is not a pass.** Report it in its own list with the engine's reason. **`TAG` is not a failure** by itself; it matters only for linking.
5. **Never make a failure disappear by editing the spec yourself.** Adding or widening a `mayReveal` entry is the user's decision, with their reason; ask. Do not edit the generated test file, and do not change engine settings to hide a failure.
6. **Planned is not available.** `accept`, `privacy-baseline.json`, `attack-plan.md` and the README "Privacy" section are planned, not in the engine. Say so; do not write those files by hand as if the engine made them.
7. **No compiler, no engine, no verdict.** If a step cannot run, report which and stop.

## Running

```bash
bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-attack.sh" <contract.compact> [--spec <privacy-spec.json>]
```

If the user named no contract, find the top-level ones (`find . -name "*.compact" -not -path "*/node_modules/*" -not -path "*/managed/*"`, files with `export circuit` or a constructor) and confirm the list when there is more than one. Without `--spec` the script finds the spec the way the Stop hook does (`<name>.privacy-spec.json` or `privacy-spec.json` beside the contract, or a spec elsewhere whose `contract` names it); pass `--spec` only to use another one. Run it from the project root.

The script compiles (`--skip-zk`), checks the project's `@midnight-ntwrk/compact-runtime`, runs the bundled engine, prints the spec line first, writes `proof-attack.test.ts` next to the contract when there are failures and the project has `vitest`, and prints each item's meaning and next action. Exit 0: no failures and every input tested; 1: failures; 3: no failures but some inputs untestable (not a pass: report them); 2: a line starting `STOP:` says what could not run, so report it and stop.

When the user hands you an existing `report.json`, do not rerun: `node "${CLAUDE_PLUGIN_ROOT}/scripts/next-steps.mjs" report.json` gives the meanings and next actions.

## Reporting

Report exactly what the engine says, in this order, with each item's meaning and next action from the script output (Korean rows: `references/next-steps.md`):

1. Failures (`failure: true` only): circuit, hidden input, kind, where/location, detail.
2. Untestable units and inputs, with the engine's reason.
3. Notes that need a person (assumed entropy, setup-follow, unchecked spec entries, missing verifier checks).
4. Passes as counts only, with the untested count next to them.
5. Files written (`proof-attack.test.ts`).

End with one line: the single next step you recommend first. For fixes, use `proof:proof-spec` (pitfall first).

How the engine decides each `kind` and the report fields: `references/verdicts.md`.

## Tests outlive the plugin

`proof-attack.test.ts` needs only `vitest`, `@midnight-ntwrk/compact-runtime` and the compiled contract, so it runs in `npm test`, pre-push and CI without this plugin. It fails while the hole is there. Its header says it passes once the contract is fixed; that was checked for T4 only, so if a T2 test still fails after the fix, export again (`node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" export <out-dir> --source <contract.compact> --out <file>`). Tell the user to commit it. Write it only when the project has `vitest`; otherwise say in one line that it can be written once `vitest` is installed (the script does this check).
