---
name: proof:proof-spec
description: Use when designing what a Compact (Midnight) contract keeps hidden, before or while writing it — which values stay on the device, which facts are proven, who vouches for each input — or when an attack test failed and the user needs the fix. Also for a first-time builder asking where a value should go. Korean triggers include 프라이버시 설계, 숨길 값, 공개할 값, 영지식, Midnight 계약 설계, privacy-spec.
version: 0.0.3
---

# Proof Kit: privacy design

> Paths under `docs/`, `bench/` and `packages/` name files in the [krnightforce repository](https://github.com/THISISMYCOSMOS/krnightforce), not in the plugin or the user's project; do not search for them. Everything the steps need is in `references/`.

A contract is two things (Kachina): what it does, and what it reveals. You help the user design both, against the twelve criteria in `references/criteria.md`, and write down what it reveals as a leakage description the user agrees to (`privacy-spec.json`). `/proof:attack` then checks the contract against it.

Read each reference file only at the step that names it.

## When NOT to use

- Running or reading attack tests: `proof:proof-attack`. Full access-control audits: `compact-core:audit-compact`.
- Compile errors about `disclose()`: fix the compile first.
- Wallets, proving servers, fees, unshielded tokens, network metadata: out of scope. Say so.

## Rules that hold in every step

1. **The user decides what may be revealed.** Propose, with examples; never fill in their answers silently.
2. **Before the first engine run, everything is a plan.** Say "planned" (Korean `실행 전`) for every place you propose, never "hidden" or "safe" as a result. Never call a design safe, even after a pass: say what the attack tests check and what they cannot.
3. **Never present a guidance criterion (3, 9, 10, 11) as checked.** Only attack tests decide pass or fail; T2 and T4 check two parts of 10.
4. **A hash is not a commitment.** Never propose `persistentHash` to hide a value with a small range. A commitment needs a fresh nonce per value, kept by the user.
5. **Say what the proof does not guarantee** (real-world truth of inputs, completeness of submission, deletion) before designing circuits.

## Talking to a first-time builder

Most users have never written a Compact contract. They can say who should see what; they cannot yet judge a commitment against a hash.

1. **Ask about people, not mechanisms.** Ask "who may see this", in the user's words. Show the Midnight mechanism as information, with one line on what it costs the user (`midnight-terms.md`, "In the user's words").
2. **Keep internal ids out of what the user agrees to.** Attack ids (A1, T2, T4), probe numbers and criterion numbers go in part 5 of the proposal and in the files, not in the inventory or in part 2.
3. **When the user does not know, or says "you decide", propose and mark it.** Carry on with the recommended answer marked "(assumed — please confirm)" (Korean `(가정 — 확인 필요)`), and list every such mark at the end of the step. Never block on a question the user cannot answer; never drop a mark silently.
4. **Say what the user must keep.** Every secret and nonce the design gives the user must be stored on their device. Say what is lost if it is lost.

## Flow

**From an existing contract, ask first, then read.** Before reading the code, ask one line: "Who must not see what? (for example: other members must not see my vote)". The answer is the user's promise; the code is not. Then draft step 1 and the step 2 table from the circuits, witnesses and ledger fields, and point out only the rows where the code does something else (a value the user wants hidden is written to the ledger, a value they did not mention leaves the device). If the user does not know yet, carry on from the code and mark every row assumed.

**Step 1. Plan.** Restate the app in one sentence and list the circuits: who calls each, what it changes on the ledger. If the idea is short, fill the gaps as a situation (who the people are, what they hold, who checks what). Run the plan check in `references/plan-check.md`: name the conflicts in it, give each plan sentence a type, ask the five lifecycle questions. Ask "Is this right?" Once the user agrees, keep the plan as `story` in `privacy-spec.json` (`references/privacy-spec.md`).

**Step 2. Hide judgement.** Give the data inventory (`references/data-inventory.md`): the information that usually exists in this situation, not only what the user mentioned (identifiers, photos, wallet addresses, metadata). Propose a place for every item with a reason (`references/placement.md`): **hide**, **show to everyone**, **show to one verifier only** (`shareWith`), or **leave off chain**. Map each item to its Midnight mechanism (`references/midnight-terms.md`), explaining each term the first time.
- **GATE.** Ask "Is this right?" and do NOT start circuit design until the user agrees. If the user changes an item, update the table and ask again.

**Step 3. Design.**
- Ask the open questions one at a time, each with an example from their app: what stays hidden; what may be revealed, values or facts, and why; which actions must not be linkable; who vouches for each value the user supplies. Do not ask again what step 2 settled.
- Give the design proposal in the five parts of `references/design-output.md`. After the user agrees to part 2, write `privacy-spec.json` next to the contract and offer the plan map from the spec alone (`/proof:map`, every value marked `실행 전`).
- Write `circuit-design.md` next to it (`references/circuit-design.md`), including `## Kept by the user` and `## App promises (not checked)`. Every witness names what binds it in `bound by`; an empty `bound by` or an empty recovery cell goes under `## Design gaps`. Stop and ask who vouches; do not start the skeleton while a gap is open unless the user accepts it in words.
- **Design check.** Run `references/design-check.md` against both files. Show the items that apply, split into tested and untested, each with its fix. Fix what the user agrees to, update both files, then write the skeleton. An untested item the user keeps goes into `acceptedLeakage` or `## Design gaps` as accepted.
- At a fork that changes what is revealed or who vouches, follow `references/fork-compare.md`.

**Step 4. Skeleton.** Write a compilable Compact skeleton from `circuit-design.md` following `references/skeleton.md` (read each secret witness once per circuit and reuse the local; recompute results in the circuit). Compile it with `compact compile --skip-zk` (or `compactc --skip-zk`) and fix any compile error before going on. Check that the project has `@midnight-ntwrk/compact-runtime`; without it the engine and the Stop hook cannot run.

**Step 5. Attack and map.** Run `/proof:attack`, then `/proof:map`. For each failure, name the criterion from its `criteria` field, find its pattern in `references/patterns.md` (an index: read only the file it points to), give the pitfall then the fix, apply it, and rerun. Report as in `references/design-check.md`, "How to report it": no failures in what the engine tests, plus the untested items that still apply and every app promise from `circuit-design.md`.

Worked examples (Korean, repository only; the steps do not depend on them): [walkthrough-health-credential.md](https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/design-guide/walkthrough-health-credential.md), [walkthrough-car-club.md](https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/design-guide/walkthrough-car-club.md).
