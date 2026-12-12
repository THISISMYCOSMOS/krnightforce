---
name: proof:proof-map
description: Use when drawing or explaining the privacy map of a Compact (Midnight) contract — the plan map (where each value was promised to go, what the runs showed, where they differ, what was not tested), the Mermaid engine map "hidden value → circuit → what lands on chain", or a holed and a fixed version side by side; also right after /proof:spec to show the promise before any run. Korean triggers include 프라이버시 지도, 기획 지도, 엔진 지도, 숨김 위치, 취약 버전과 수정 버전 비교. Results come only from the engine report.
version: 0.0.2
---

# Proof Kit: privacy map

> Paths under `docs/`, `bench/` and `packages/` name files in the [krnightforce repository](https://github.com/THISISMYCOSMOS/krnightforce), not in the plugin or the user's project; do not search for them.

The map shows each hidden input, the circuits that use it, and what each circuit leaves on chain. Every color is copied from the proof-kit engine report (`attack --json`). You run the command and explain the picture; you never color anything yourself.

## When NOT to use

- Deciding what should be hidden or how to fix a leak: use `proof:proof-spec`.
- Running attacks or reading individual findings: use `proof:proof-attack`.
- Network, wallet, proving-server or fee privacy: out of scope. Say so.

## Pitfalls (read first)

1. **Never color a node from the source code.** Results come only from a report. With no report, the plan map shows the spec's promises only, each marked `실행 전`; the engine map needs a report (`/proof:attack` first).
2. **Gray (시험 못 함) is not a pass.** Name the engine's reason.
3. **Green or blue is not "safe".** It means "not reproduced by this attack list".
4. **One input, several circuits**: the left node takes the worst outcome (위험 > 시험 못 함 > 공개 > 증명만 > 숨김). Point to the right-hand node that caused it.

## Plan map (default)

`scripts/plan-map.mjs` writes one HTML page from `privacy-spec.json` and zero, one or two engine reports. With zero (right after `/proof:spec`) every result is `실행 전` and sections 2 and 3 become one line saying nothing is checked yet.

The page is a board, not a list. Top to bottom: where the work is (기획 문장 › 값 배치 › 실행 결과), one status line, a `방금 변경됨` line after a live reload, then one row per plan step, top to bottom, with who acts. Each row has two sides split by a blue line: on the left the values that stay private (`비공개`: my device and inside the proof), on the right what crosses onto the chain (`공개` values, and `조건만 증명` chips that say only the condition in words). Values with no place yet sit on the line as dashed `위치 미정` chips; a step done by people off chain reads `체인 밖에서 진행`. The column heads count `비공개 n개` and `공개 n개 · 조건 n개`. Before any run every value reads `실행 전`; after a run, a value that differs from the promise turns red with one line saying how it leaks (`약속과 다름`), and values the run did not test are dimmed (`테스트 안 함`). Clicking a chip opens its details under the step (place, reason, and for a red chip what happened, what to change, and a sentence to ask Claude); code and evidence stay behind `자세히`. A value the plan never named but the code takes is marked `약속에 없음`; a promised value the code no longer takes is `코드에 없음`. When an open page reloads, only the values that changed move, and scroll and open details are kept.

1. **내 약속**: each value in the place the spec promises (내 기기에만 = `hidden` and not in `mayReveal`; 조건만 증명 = `mayReveal` kind `fact`, or `path` shown as "어느 칸을 골랐는지만 공개"; 체인에 공개 = kind `value`), with the run result beside it: 약속과 다름 (a failure), 미시험, 공개, 가린 값만 체인에, 체인 기록에 흔적 없음. Values the report has but the spec does not are listed apart. Steps that took no hidden input are named in one small line (비밀을 쓰지 않는 단계), not as untested.
2. **약속과 다른 곳**: every failure, and only failures, in the red count. A fixed tag on an action the spec calls unlinkable (`link-clue`) is a clue, not an attack result: it is listed below under `연결 단서`, never in the count, so a contract with no failure shows no red number. Each has its meaning and next step (from `scripts/next-steps.mjs`, Korean rows) and the engine evidence folded.
3. **시험 안 한 범위**: untested counts, always shown, with the attack list and "다른 값 없음은 안전 증명 아님".

**The map draws itself while the plan is made.** A PostToolUse hook (`scripts/hooks/redraw-map.mjs`) redraws `privacy-map.html` beside any `privacy-spec.json` that is written, from the spec alone and with `--live`, so an open page reloads by itself. A draft spec is fine: with only a `story` the page shows the steps and lists the values named in `story.labels` as `위치 미정` chips on the line (no place yet), with a progress line (steps, values with a place, values without). The Stop hook redraws the same page with the engine report after it attacks a changed contract. Run the command below yourself only for two versions side by side, a different output file, or a report the hooks did not make. After the spec changes, the page reads `실행 전` again until the next run: a result under an older spec is not shown as current.

**The flow is the first line.** The plan steps sit in order at the top (for example 발급 › 양도 › 입장); pressing one highlights the values that move in it and says who sees what then (`story.steps[].uses`, `seen`). Under the plan, three folds: `누가 무엇을 아나` (the who-knows table, open until the user confirms it), `이 설계의 한계` (on-site limits, one added per reply) and `추천으로 정한 것` (every decision the user did not make, to be reviewed once before code). A change request that collides with a promise shows as a box `해결할 충돌` with what leaks and the two options, and the headline counts it. None of these is tested by a run.

**The plan check is on the plan.** Above section 1 the page lists the plan sentences. Each carries its sentence type from `story.steps[].type` (본인 값의 사실, 집단 소속, 1회 제한, 합계, 비교, 시각, 현실 사실, 취소); a sentence of type 합계, 비교, 현실 사실 or 취소 reads `미결정` with what it needs until `steps[].needs` records the user's choice. Below them one line gives the lifecycle answers (종료, 탈퇴, 분실, 재발급, 변경, 동시 호출); `not handled` reads `미처리`. A line `숨김의 이득` shows what each role gains from the hiding (`story.benefit`) and reads open when the adopting role gains nothing; a line `약속 충돌` lists promises that cannot both hold (`story.conflicts`), `미결정` until the user picks. None of this is tested by a run, and section 3 says so. When you explain the map, read out every `미결정` and `미처리` before the places.

**When the map is already there.** If `privacy-map.html` already sits beside the spec, the hooks drew it (on every spec save, and after every attack the Stop hook runs): point the user to it instead of drawing it again, unless they ask for two versions side by side or a specific report. It is the latest result, not always a result of the current code: when the last Stop hook said a contract does not compile or the engine could not run, the map shows another contract's result or, with no result, the spec alone (every value `실행 전`). A folder has one map; with several contracts beside one spec it shows the one that most needs attention, and the Stop hook names it. Say which contract the map shows, and that a contract that did not compile was not tested.

Step names and value names come from `story` in the spec (`steps[].does`, `labels`). Explain it top to bottom: the promise, then each difference, then what was not tested. When there are no differences, still read out the untested line.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/plan-map.mjs" --spec privacy-spec.json [report.json [report-b.json]] \
  [--title "취약 버전" --title "수정 버전"] --out privacy-map.html [--live]
```

`--live` writes `privacy-map.html.live.js` beside the page; the open page asks for it every two seconds and reloads when the map was rewritten. Both files are generated: they can be left out of git.

## Engine detail map (Mermaid)

### Colors

| Color | Report fields |
| --- | --- |
| 숨김 (hidden) | no on-chain finding for the input in that circuit |
| 증명만 (proof only) | `MASKED` or `TAG` on chain, no failure |
| 공개 (public) | a finding with `disclosure` `"spec"` or `"declared"`, no failure |
| 위험 (at risk) | any finding with `failure: true` (`EXPOSED`, `RECOVERABLE`, `PARTIAL`, `UNBOUND`) |
| 시험 못 함 (untestable) | unit or input `status: "untestable"` |

### Running

```bash
# one contract
node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" map <compiled-dir | report.json> --out privacy-map.md
# holed and fixed side by side (same leakage description for both)
node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" map <holed-dir> <fixed-dir> --spec privacy-spec.json \
  --title "구멍 판" --title "고친 판" --out privacy-map.md
```

A compiled directory is attacked first (with `--spec`, or `privacy-spec.json` next to the source); a `.json` argument is read as an existing report. The output is Markdown with one Mermaid block per report and a Korean legend.

## Explaining the map

Go from left to right: the red inputs first (which circuit, which attack, the criterion from `proof:proof-attack`), then gray, then the rest by count. When comparing two versions, say which nodes changed color and which change in the contract caused it; for the fix itself, use `proof:proof-spec`.

Example (Korean, repository only): [map-health-credential.md](https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/design-guide/map-health-credential.md).

Writing the README "Privacy" section from the map is planned, not available; say so if asked.
