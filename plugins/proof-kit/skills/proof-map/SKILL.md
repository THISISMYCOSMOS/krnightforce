---
name: proof-kit:proof-map
description: Use when drawing or explaining the privacy map of a Compact (Midnight) contract — the plan map (where each value was promised to go, what the runs showed, where they differ, what was not tested), the Mermaid engine map "hidden value → circuit → what lands on chain", or a holed and a fixed version side by side; also right after /proof-kit:spec to show the promise before any run. Also triggers on Korean requests (프라이버시 지도, 기획 지도, 엔진 지도, 숨김 위치, 취약 버전과 수정 버전 비교). Results come only from the engine report.
version: 0.1.0
---

# Proof Kit: privacy map

> Paths under `bench/`, `docs/design-guide/examples/` and `packages/` name files in this plugin's source repository, not in the plugin or the user's project; do not search for them.

The map shows each hidden input, the circuits that use it, and what each circuit leaves on chain. Every color is copied from the proof-kit engine report (`attack --json`). You run the command and explain the picture; you never color anything yourself.

## When NOT to use

- Deciding what should be hidden or how to fix a leak: use `proof-kit:proof-spec`.
- Running attacks or reading individual findings: use `proof-kit:proof-attack`.
- A code-reading security review or audit, with no spec: `compact-core:compact-security` or `/compact-core:audit-compact`; a checklist code review: `compact-core:compact-review`.
- Midnight's privacy model or `disclose()` rules in general: `compact-core:compact-privacy-disclosure`. Checking one claim: `midnight-verify` (`/midnight-verify:verify`).
- Network, wallet, proving-server or fee privacy: out of scope. Say so.

## Language

The map is drawn in English by default. With `PROOFKIT_LANG=ko` in Claude Code's environment (for example `"env": { "PROOFKIT_LANG": "ko" }` in `.claude/settings.json`) the plan map, the engine map and the hooks' redraws are in Korean (hook messages to Claude stay English); every label comes from one table (`scripts/labels.mjs`, and the engine's `src/labels.ts`). Reply in the user's language, but quote each label exactly as the map shows it (the English term below by default), so the user can find it on the page. Offer `PROOFKIT_LANG=ko` once to a user who writes in Korean; do not set it yourself.

## Pitfalls (read first)

1. **Never color a node from the source code.** Results come only from a report. With no report, the plan map shows the spec's promises only, each marked `not run yet`; the engine map needs a report (`/proof-kit:attack` first).
2. **Gray (`not tested`) is not a pass.** Name the engine's reason.
3. **Green or blue is not "safe".** It means "not reproduced by this attack list".
4. **One input, several circuits**: the left node takes the worst outcome (`at risk` > `not tested` > `public` > `proof only` > `hidden`). Point to the right-hand node that caused it.

## Plan map (default)

`scripts/plan-map.mjs` writes one HTML page from `privacy-spec.json` and zero, one or two engine reports. With zero (right after `/proof-kit:spec`) every result is `not run yet` and the result sections become one line saying nothing is checked yet.

The page is a board, not a list. Top to bottom: where the work is (`Plan` › `Places` › `Run results`), one status line, a `Just changed` line after a live reload, then one row per plan step with who acts. Each row has two sides split by a blue line: on the left the values that stay private (`Private`: your device and inside the proof), on the right what crosses onto the chain (`Public` values, and `condition only` chips that say only the condition in words). Values with no place yet sit on the line as dashed `no place yet` chips; a step done by people off chain reads `happens off chain`. The column heads count `Private n` and `Public n · conditions n`. Before any run every value reads `not run yet`; after a run, a value that differs from the promise turns red with one line saying how it leaks (`differs from the promise`), and values the run did not test are dimmed (`not tested`). Clicking a chip opens its details under the step (place, reason, and for a red chip what happened, what to change, and a sentence to ask Claude); code and evidence stay behind `Details`. A value the plan never named but the code takes is marked `not in the promise`; a promised value the code no longer takes is `not in the code`. When an open page reloads, only the values that changed move, and scroll and open details are kept.

1. **The promise**: each value in the place the spec promises (`On my device only` = `hidden` and not in `mayReveal`; `Condition only` = `mayReveal` kind `fact`, or `path`, shown as "only the chosen cell or branch is public"; `Public on chain` = kind `value`), with the run result beside it. Values the report has but the spec does not are listed apart. Steps that took no hidden input are named in one small line, not as untested.
2. **Results that differ from the promise**: every failure, and only failures, in the red count. A fixed tag on an action the spec calls unlinkable (`link-clue`) is a clue, not an attack result: it is listed under `Linking clues`, never in the count, so a contract with no failure shows no red number. Each has its meaning and next step (from `scripts/next-steps.mjs`) and the engine evidence folded.
3. **What was not tested**: untested counts, always shown, with the attack list. No difference is not proof of safety.
4. **Who checks each promise**: Proof Kit's run, the `midnight-expert review area` (what `/audit-compact` reviews; its results are never read here), or `No checking tool`.

**The map draws itself while the plan is made.** A PostToolUse hook (`scripts/hooks/redraw-map.sh`, which calls `redraw-map.mjs`) redraws `privacy-map.html` beside any `privacy-spec.json` that is written, from the spec alone and with `--live`, so an open page reloads by itself. A draft spec is fine: with only a `story` the page shows the steps and lists the values named in `story.labels` as `no place yet` chips on the line, with a progress line. The Stop hook redraws the same page with the engine report after it attacks a changed contract. Both hooks do nothing outside a Midnight project (a `.compact` file, a package.json naming `@midnight-ntwrk/*`, a git remote naming midnight, or a `privacy-spec.json`). Run the command below yourself only for two versions side by side, a different output file, or a report the hooks did not make. After the spec changes, the page reads `not run yet` again until the next run: a result under an older spec is not shown as current.

**The flow is the first line.** The plan steps sit in order at the top; pressing one highlights the values that move in it and says who sees what then (`story.steps[].uses`, `seen`). Under the plan, three folds: `What each participant knows` (open until the user confirms it), `Limits of this design` (on-site limits, one added per reply) and `Set by recommendation` (every decision the user did not make, to be reviewed once before code). A change request that collides with a promise shows as a box `Conflict to resolve` with what leaks and the options, and the headline counts it. None of these is tested by a run.

**The plan check is on the plan.** The page lists the plan sentences. Each carries its sentence type from `story.steps[].type` (fact about one's own value, group membership, once only, total, comparison, time, real-world fact, cancellation); a sentence of type total, comparison, real-world fact or cancellation reads `undecided` with what it needs until `steps[].needs` records the user's choice. Below them one line gives the lifecycle answers (ends, leaves, loses it, reissue, changes, simultaneous calls); `not handled` stays `not handled`. A line `Benefit of privacy` shows what each role gains from the hiding (`story.benefit`) and reads open when the adopting role gains nothing; a line `Conflicting promises` lists promises that cannot both hold (`story.conflicts`), `undecided` until the user picks. The open items are gathered in a `Decide first` box. None of this is tested by a run, and the untested section says so. When you explain the map, read out every `undecided` and `not handled` before the places.

**When the map is already there.** If `privacy-map.html` already sits beside the spec, the hooks drew it: point the user to it instead of drawing it again, unless they ask for two versions side by side or a specific report. It is the latest result, not always a result of the current code: when the last Stop hook said a contract does not compile or the engine could not run, the map shows another contract's result or, with no result, the spec alone (every value `not run yet`). A folder has one map; with several contracts beside one spec it shows the one that most needs attention, and the Stop hook names it. Say which contract the map shows, and that a contract that did not compile was not tested.

Step names and value names come from `story` in the spec (`steps[].does`, `labels`), in the user's own words and language. Explain it top to bottom: the promise, then each difference, then what was not tested. When there are no differences, still read out the untested line.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/plan-map.mjs" --spec privacy-spec.json [report.json [report-b.json]] \
  [--title "holed" --title "fixed"] --out privacy-map.html [--live]
```

`--live` writes a small stamp script, `.proofkit-cache/privacy-map.html.live.js` in the page's folder; the open page asks for it every two seconds and reloads when the map was rewritten. The cache folder has its own `.gitignore`, so only the page shows in git status. The page is the user's to keep: it can be committed or left out of git.

## Engine detail map (Mermaid)

### Colors

| Color | Report fields |
| --- | --- |
| `hidden` | no on-chain finding for the input in that circuit |
| `proof only` | `MASKED` or `TAG` on chain, no failure |
| `public` | a finding with `disclosure` `"spec"` or `"declared"`, no failure |
| `at risk` | any finding with `failure: true` (`EXPOSED`, `RECOVERABLE`, `PARTIAL`, `UNBOUND`) |
| `not tested` | unit or input `status: "untestable"` |

### Running

```bash
# one contract
node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" map <compiled-dir | report.json> --out privacy-map.md
# holed and fixed side by side (same leakage description for both)
node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" map <holed-dir> <fixed-dir> --spec privacy-spec.json \
  --title "holed" --title "fixed" --out privacy-map.md
```

A compiled directory is attacked first (with `--spec`, or `privacy-spec.json` next to the source); a `.json` argument is read as an existing report. The output is Markdown with one Mermaid block per report and a legend (English, or Korean with `PROOFKIT_LANG=ko`).

## Explaining the map

Go from left to right: the red inputs first (which circuit, which attack, the criterion from `proof-kit:proof-attack`), then gray, then the rest by count. When comparing two versions, say which nodes changed color and which change in the contract caused it; for the fix itself, use `proof-kit:proof-spec`.

The plugin does not write a README "Privacy" section from the map; say so if asked.
