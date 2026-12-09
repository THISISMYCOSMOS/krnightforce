---
name: proof:map
description: Draw the plan map (an HTML page: where each value was promised to go, what the runs showed, where they differ and what was not tested) from the latest attack results and privacy-spec.json, or from the spec alone before any run, with a Mermaid engine map as detail. Can switch between a holed and a fixed version. Writing the README "Privacy" section is planned.
allowed-tools: Bash, Read, Write, Edit
argument-hint: "[path/to/contract.compact]"
---

Draw the privacy map (`$ARGUMENTS`: the contract path, if given). Load the `proof:proof-map` skill and follow it. Without engine results, draw the plan map from `privacy-spec.json` alone and say nothing is checked until `/proof:attack` runs.
