---
name: proof:attack
description: Run privacy attack tests on a Compact contract by executing it in the local simulator (A1 exposure, A2 recovery, A5 path, T2 split witness, T4 foreign Merkle path). Writes each failure as a replay test (proof-attack.test.ts); attack-plan.md and privacy-baseline.json are planned. Verdicts come only from the engine output.
allowed-tools: Bash, Read, Glob, Grep, Write
argument-hint: "[path/to/contract.compact]"
---

Run privacy attack tests on a Compact contract (`$ARGUMENTS`: the contract path, if given). Load the `proof:proof-attack` skill and follow it: it runs `scripts/run-attack.sh`, and its rules decide how to report. Never add findings the engine did not report.
