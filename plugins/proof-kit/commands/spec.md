---
name: proof:spec
description: Before (or after) writing a Compact contract, decide which values must stay hidden, which facts may be revealed, which actions must not be linkable and who vouches for each input; write them as the leakage description (privacy-spec.json) that attack tests check, and give fix patterns when a test fails.
allowed-tools: Read, Write, Edit, Glob, Grep, Bash, AskUserQuestion
argument-hint: "[path/to/contract.compact]"
---

Write a privacy spec for a Compact contract. Load the `proof:proof-spec` skill first and follow it.

> Status: the design guide ([docs/design-guide.md](https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/design-guide.md), repository only) and the `proof:proof-spec` skill exist. The engine reads `privacy-spec.json` (`--spec`).

## Steps

The step numbers are the skill's (`SKILL.md`, "Flow").

1. Plan: restate the app, list the circuits, run the plan check (skill `references/design-tips.md`, Part D, and `references/field-worries.md`: a type per plan sentence, the lifecycle questions, who gains from the hiding). Ask only the four Midnight questions of the skill, one per reply, and check the plan for conflicts (skill step 1).
2. Data inventory with a proposal per item, then the gate: wait for the user's OK before any circuit design (skill step 2).
3. Ask the open questions, give the design proposal, and after the user agrees to part 2 write `privacy-spec.json` and `circuit-design.md` next to the contract (skill step 3). Stop and ask about every empty `bound by` and every empty recovery cell in `## Kept by the user`. Then run the design check (skill `references/design-tips.md`, Part B) and show the tested and untested items with their fixes.
4. Write and compile the skeleton (skill step 4). Write it next to `privacy-spec.json` so the attack and the Stop hook find the spec, and check that the project has `@midnight-ntwrk/compact-runtime` 0.21.0, the runtime Compact compiler 0.36.0 needs (`npm install @midnight-ntwrk/compact-runtime@0.21.0` if not; a plain install brings a newer runtime that rejects this compiler's output): without it the Stop hook cannot check the contract.
5. Run `/proof:attack`, then `/proof:map`. For each failure, apply the matching fix pattern from the skill's `references/patterns.md` (pitfall first), then rerun (skill step 5). When the run passes, still list the untested items from the design check.
