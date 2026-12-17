---
name: proof-kit:spec
description: Before (or after) writing a Compact contract, decide which values must stay hidden, which facts may be revealed, which actions must not be linkable and who vouches for each input; write them as the leakage description (privacy-spec.json) that attack tests check, and give fix patterns when a test fails.
allowed-tools: Read, Write, Edit, Glob, Grep, Bash, AskUserQuestion
argument-hint: "[path/to/contract.compact]"
---

Write the privacy design and `privacy-spec.json` for a Compact contract (`$ARGUMENTS`: the contract path, if given; otherwise start from the user's idea). Load the `proof-kit:proof-spec` skill and follow its flow from the step that fits. Stop at its gate for the user's OK before any circuit design.
