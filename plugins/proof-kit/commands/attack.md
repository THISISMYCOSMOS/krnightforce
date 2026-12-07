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
node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" attack <out-dir> --source <contract.compact> --json
```

This is the engine bundled with the plugin; no npm install is needed. It loads the contract's runtime from the project, so if it reports `Cannot find module '@midnight-ntwrk/compact-runtime'`, tell the user to run `npm install @midnight-ntwrk/compact-runtime` in the project and stop. Do not run attacks by hand and do not judge results yourself.

## Step 4: Write the replay test

If the run found failures, write them as a test next to the contract:

```bash
node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" export <out-dir> --source <contract.compact> --out <contract-dir>/proof-attack.test.ts
```

It reruns the attack and writes one vitest test per failure that replays it with the Compact runtime and the compiled contract only. Exit 1 means some failures could not be written; report which. The project needs `vitest` to run the file.

## Step 5: Report

Read the JSON. Report exactly what it says:

- failures (`EXPOSED`, `RECOVERABLE`, `PARTIAL`, `UNBOUND`) with circuit, hidden input, kind, where/location and detail
- `UNTESTABLE` circuits with the engine's reason
- the list of files written (`proof-attack.test.ts` if Step 4 ran)

Never add findings the engine did not report, never call something "suspected", and never upgrade or downgrade a verdict. For fixes, use the `proof:proof-spec` skill (fix patterns, pitfalls first).
