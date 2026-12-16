---
name: proof-kit:proof-attack
description: Use when checking whether values a Compact (Midnight) contract means to hide end up on chain — running the privacy attack tests (/proof-kit:attack), reading a proof-kit engine report, or answering "does this contract leak X?". Also triggers on Korean requests (누출, 드러나는지, 숨김 확인, 공격 시험, 프라이버시 시험). Verdicts come from running the contract in the local runtime (single calls, one hidden input varied at a time), within the scope this skill states.
version: 0.1.0
---

# Proof Kit: privacy attack tests

> Paths under `bench/`, `docs/design-guide/examples/` and `packages/` name files in this plugin's source repository, not in the plugin or the user's project; do not search for them.

The proof-kit engine runs a compiled Compact contract in the local runtime and attacks it. It decides pass or fail. You run it, read its output, and explain it. You never judge privacy yourself.

## What a verdict covers

- The contract is compiled with `--skip-zk` and executed in `@midnight-ntwrk/compact-runtime`; no proof is made or verified.
- Each attack runs **single calls** and varies **one hidden input at a time**, holding the others fixed, then compares what lands on chain (the call's public transcript, or the ledger after the constructor). Leaks that need two inputs to vary together, or several calls read side by side, are not tried.
- **Linking across calls is not tested.** A `TAG` (same value, same on-chain tag) is reported, not attacked.
- Whether a value counts as high-entropy partly comes from its **identifier name**: `MASKED` needs another input named as a secret (`secret`, `key`, `salt`, `nonce`, `r`, ...), and a `Bytes`/`Field` tag with no such word has its entropy *assumed* (`evidence.entropyAssumed`). When a verdict rests on a name, say so.
- A pass therefore means "not reproduced by this attack list", never "safe".

## When NOT to use

- A security review of the code (witness trust, `ownPublicKey()` gating, missing authorization, sealed fields): `compact-core:compact-security`, or the full audit `/compact-core:audit-compact`.
- A checklist code review of a contract, its witnesses or tests: `compact-core:compact-review`.
- How `disclose()` works, fixing a disclosure compile error, or Midnight's privacy model in general: `compact-core:compact-privacy-disclosure`.
- Checking one claim about Compact or Midnight ("does this circuit reveal x?", "is this API real?"): `midnight-verify` (`/midnight-verify:verify`); this skill tests a whole contract against its spec.
- Deciding what to hide, or how to fix a leak: `proof-kit:proof-spec` (fix patterns).
- The privacy map: `proof-kit:proof-map`.
- Fee addresses, unshielded tokens, network metadata, wallets, proving servers: out of scope. Say so.
- Compile errors about `disclose()`: fix the compile first (`compact-core:compact-privacy-disclosure` explains the rules).

## Rules

1. **When reporting engine results, only engine verdicts are findings.** Do not add leaks reasoned from the source to a proof-kit report ("this hash looks unsalted" is not an engine finding), and do not write "suspected", "possible" or "may leak" about what the engine ran. When the user asks for more than the engine found, say what the engine covers; a concern from reading the code belongs to a code review (`compact-core:audit-compact`) or the design check (`proof-kit:proof-spec`), named as such and as untested by this engine, never as a proof-kit finding.
2. **A pass is not "safe".** Say "not reproduced by this attack list", and give the untested count beside it.
3. **No spec, say it first.** When the report's `spec` is null, the first thing you say is that this run was judged without the user's promise, so every direct disclosure passed as declared. Then suggest `/proof-kit:spec`.
4. **`UNTESTABLE` is not a pass.** Report it in its own list with the engine's reason. **`TAG` is not a failure** by itself; it matters only for linking.
5. **Never make a failure disappear by editing the spec yourself.** Adding or widening a `mayReveal` entry is the user's decision, with their reason; ask. Do not edit the generated test file, and do not change engine settings to hide a failure.
6. **Only what the engine does exists.** There is no `accept` command, no baseline file (`privacy-baseline.json`), no attack plan file (`attack-plan.md`) and no README "Privacy" section writer. If asked, say they are not available; do not write such files by hand as if the engine made them. An intended disclosure goes in `privacy-spec.json` `mayReveal`, with the user's reason.
7. **No compiler, no engine, no verdict.** If a step cannot run, report which and stop.

## Running

```bash
bash "${CLAUDE_PLUGIN_ROOT}/scripts/run-attack.sh" <contract.compact> [--spec <privacy-spec.json>]
```

If the user named no contract, find the top-level ones (`find . -name "*.compact" -not -path "*/node_modules/*" -not -path "*/managed/*"`, files with `export circuit` or a constructor) and confirm the list when there is more than one. Without `--spec` the script finds the spec the way the Stop hook does (a spec whose `contract` field names it, else `<name>.privacy-spec.json` or `privacy-spec.json` beside the contract); pass `--spec` only to use another one. Run it from the project root.

The script compiles (`--skip-zk`), checks the project's `@midnight-ntwrk/compact-runtime`, runs the bundled engine, prints the spec line first, writes `proof-attack.test.ts` next to the contract when there are failures and the project has `vitest`, and prints each item's meaning and next action. Exit 0: no failures and every input tested; 1: failures; 3: no failures but some inputs untestable (not a pass: report them); 2: a line starting `STOP:` says what could not run, so report it and stop.

When the user hands you an existing `report.json`, do not rerun: `node "${CLAUDE_PLUGIN_ROOT}/scripts/next-steps.mjs" report.json` gives the meanings and next actions.

**Compile it yourself first when you changed it.** The script (and the Stop hook) compile in their own process, which does not show in the transcript. When you wrote or edited the contract in this session, first run `compact compile --skip-zk <contract> <out-dir>` (or `compactc --skip-zk`) in its own Bash call: you see the compiler's own messages, and compact-core's Stop hook, if installed, counts only a compile it finds in the transcript.

**The Stop hook.** At the end of a turn the plugin's Stop hook attacks the changed contracts that a `privacy-spec.json` judges (at most 3 per stop, `PROOFKIT_STOP_MAX`, and none started after about 20 s, `PROOFKIT_STOP_BUDGET`) and blocks the stop when one fails, cannot be tested, or does not compile; each content is reported once, and a reattempt is never blocked. A contract without a spec is left alone, and so is everything outside a Midnight project. `PROOFKIT_STOP_HOOK=off` turns it off; `.proofkit-ignore` at the project root lists paths it skips. When it blocks, report its items like the script's, then fix or explain.

## Reporting

Report exactly what the engine says, in this order, with each item's meaning and next action from the script output (all rows: `references/next-steps.md`). The script's output is English; reply in the user's language, keeping kinds, row ids and file names as printed:

1. Failures (`failure: true` only): circuit, hidden input, kind, where/location, detail.
2. Untestable units and inputs, with the engine's reason.
3. Notes that need a person (assumed entropy, setup-follow, unchecked spec entries, missing verifier checks).
4. Passes as counts only, with the untested count next to them.
5. Files written (`proof-attack.test.ts`).

End with one line: the single next step you recommend first. For fixes, use `proof-kit:proof-spec` (pitfall first).

How the engine decides each `kind` and the report fields: `references/verdicts.md`.

## Tests outlive the plugin

`proof-attack.test.ts` needs only `vitest`, `@midnight-ntwrk/compact-runtime` and the compiled contract, so it runs in `npm test`, pre-push and CI without this plugin. It fails while the hole is there. A fix that keeps the circuit's calls makes it pass (checked for T4: the holed test passes against the fixed build); a fix that changes the calls or the witnesses makes its recorded setup stop running, and the test says so. Then export again (`node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" export <out-dir> --source <contract.compact> --out <file>`) instead of reading the old test as still failing. Tell the user to commit it. Write it only when the project has `vitest`; otherwise say in one line that it can be written once `vitest` is installed (the script does this check).
