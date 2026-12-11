---
name: proof:attack
description: Run privacy attack tests on a Compact contract by executing it in the local simulator (A1 exposure, A2 recovery, A5 path, T2 split witness, T4 foreign Merkle path). Writes each failure as a replay test (proof-attack.test.ts); attack-plan.md and privacy-baseline.json are planned. Verdicts come only from the engine output.
allowed-tools: Bash, Read, Glob, Grep, Write
argument-hint: "[path/to/contract.compact]"
---

Run privacy attack tests on a Compact contract. Load the `proof:proof-attack` skill first and follow its rules.

## Step 1: Find the contract

If `$ARGUMENTS` gives a path, use it. Otherwise:

```bash
find . -name "*.compact" -not -path "*/node_modules/*" -not -path "*/managed/*"
```

Pick the top-level contracts (files with `export circuit` or a constructor). Confirm the list with the user when there is more than one.

## Step 2: Compile

```bash
compact compile --skip-zk <contract.compact> <out-dir>
```

If compilation fails, report the compiler error and stop. Do not guess what the contract would do.

## Step 3: Run the engine

```bash
node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" attack <out-dir> --source <contract.compact> --json --out <out-dir>/report.json
```

Use the spec the user agreed to: if `privacy-spec.json` (from `/proof:spec`) is not next to the contract, add `--spec <path>`. When the report's `spec` is null, say first that this run was judged without the user's promise (every direct disclosure passes as declared).

This is the engine bundled with the plugin; no npm install is needed. It loads the contract's runtime from the project, so if it reports `Cannot find module '@midnight-ntwrk/compact-runtime'` or `Version mismatch: compiled code expects X`, tell the user to run `npm install @midnight-ntwrk/compact-runtime@X` in the project (0.21.0 for Compact compiler 0.36.0) and stop. Do not run attacks by hand and do not judge results yourself.

## Step 4: Write the replay test

If the run found failures and the project already has `vitest` (in `package.json`), write them as a test next to the contract. Without `vitest`, do not write the file: say in one line that a replay test can be written once `vitest` is installed, so the user does not get a file that cannot run:

```bash
node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" export <out-dir> --source <contract.compact> --out <contract-dir>/proof-attack.test.ts
```

It reruns the attack and writes one vitest test per failure that replays it with the Compact runtime and the compiled contract only. Exit 1 means some failures could not be written; report which. The project needs `vitest` to run the file.

## Step 5: Report

Save the JSON from Step 3 (`--out <out-dir>/report.json`, or the JSON it printed) and sort it into meanings and next actions:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/next-steps.mjs" <out-dir>/report.json
```

Report exactly what the engine says, in this order, and for every item give the meaning and the next action from that output (rules in the skill's `references/next-steps.md`):

- failures (`EXPOSED`, `RECOVERABLE`, `PARTIAL`, `UNBOUND`) with circuit, hidden input, kind, where/location and detail
- `UNTESTABLE` circuits and inputs with the engine's reason
- notes that need a person (assumed entropy, setup-follow, unchecked spec entries, missing verifier checks)
- passes as counts only, with the untested count next to them: a run with no failures is "not reproduced by this attack list", never "safe"
- the list of files written (`proof-attack.test.ts` if Step 4 ran)

End with one line: the single next step you recommend first (the first failure's next action, or the first untestable item's when there are no failures).

Never add findings the engine did not report, never call something "suspected", and never upgrade or downgrade a verdict. For fixes, use the `proof:proof-spec` skill (fix patterns, pitfalls first).
