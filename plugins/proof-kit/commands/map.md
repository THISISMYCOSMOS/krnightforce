---
name: proof:map
description: Draw the plan map (an HTML page: where each value was promised to go, what the runs showed, where they differ and what was not tested) from the latest attack results and privacy-spec.json, or from the spec alone before any run, with a Mermaid engine map as detail. Can switch between a holed and a fixed version. Writing the README "Privacy" section is planned.
allowed-tools: Bash, Read, Write, Edit
argument-hint: "[path/to/contract.compact]"
---

Draw the privacy map from attack results. Load the `proof:proof-map` skill first.

## Step 1: Get results

Use the latest engine JSON (`attack ... --json`). The map's results are drawn only from engine results; never color a node from reading the code.

If there are no results yet (right after `/proof:spec`, before the contract compiles), draw the plan map from `privacy-spec.json` alone: every value is placed where the spec promises it and marked `실행 전` (not run yet). Tell the user that nothing is checked until `/proof:attack` runs.

## Step 2: Render the plan map

If `privacy-map.html` already sits beside the spec, the hooks drew it (on every spec save, and after every attack the Stop hook runs): point the user to it instead of drawing it again, unless they ask for two versions side by side or a specific report. It is the latest result, not always a result of the current code: when the last Stop hook said a contract does not compile or the engine could not run, the map shows another contract's result or, with no result, the spec alone (every value `실행 전`). A folder has one map; with several contracts beside one spec it shows the one that most needs attention, and the Stop hook names it. Say which contract the map shows, and that a contract that did not compile was not tested.

The plan map is the default: one HTML page with (1) the user's promise per value (my device only, proven as a condition only, public on chain) with the run result beside each, (2) where the run differs from the promise, with the meaning and next step, (3) what was not tested.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/plan-map.mjs" --spec privacy-spec.json [<report.json> [<report-b.json>]] \
  [--title "취약 버전" --title "수정 버전"] --out privacy-map.html
```

`<report.json>` is the engine JSON from `/proof:attack` (`attack ... --json --out <out-dir>/report.json`). Give a second report to switch between two versions or two designs. Without `--spec` every value is listed as "not in the spec". Tell the user the file path and to open it in a browser.

## Step 3: Engine detail map (optional)

When the user wants the circuit-by-circuit wiring, draw the Mermaid map:

```bash
node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" map <out-dir | report.json> [<fixed-out-dir | report.json>] [--spec privacy-spec.json] --out privacy-map.md
```

Colors: hidden, proof-only, public, at risk, and gray for "시험 못 함" (untestable).

## Step 4: README (planned)

Insert or update the `## Privacy` section in the project README with the map, the intended-disclosure list (from the reasons in `privacy-spec.json`), and the out-of-scope note. Show the diff to the user before writing.
