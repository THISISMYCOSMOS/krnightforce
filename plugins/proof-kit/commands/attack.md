---
name: proof-kit:attack
description: Run privacy attack tests on a Compact contract by executing it in the local runtime (--skip-zk, no proof; single calls, one hidden input varied at a time; no linking across calls; some entropy judged from identifier names) against its privacy-spec.json — A1 exposure, A2 recovery, A5 path, T2 split witness, T4 foreign Merkle path. Writes the failures as a replay test (proof-attack.test.ts). Findings come only from the engine output.
allowed-tools: Bash, Read, Glob, Grep, Write
argument-hint: "[path/to/contract.compact]"
---

Run privacy attack tests on a Compact contract (`$ARGUMENTS`: the contract path, if given). Load the `proof-kit:proof-attack` skill and follow it: it runs `scripts/run-attack.sh`, and its rules decide how to report. Never add findings the engine did not report.
