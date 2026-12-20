# call-guard 0.1.0 제출 요약 / Submission summary

판: `@proof-kit/call-guard` 0.1.0(코드 = 0.1.0-rc5 `695617b`, 판 고정 커밋 `8633d48`), 가지 `claude/project-thread-m2hx9r`. 작성 2026-12-20. npm에는 공개하지 않았어요(`"private": true`).

---

## 한국어

### 문제
- **누구:** 금액·잔액·누적 값처럼 다시 계산할 수 없는 값을 비공개 상태에 두는 Midnight DApp 개발자와 그 사용자. 조사한 제3자 DApp 26개 중 일지가 꼭 필요한 것은 6개예요(README 한계 9, DESIGN.md).
- **무엇이 깨지나:** 계약 호출을 지갑에 넘긴 뒤 저장되기 전에 앱이 사라지면(탭 닫기, 프로세스 종료, 연결 끊김) 거래는 체인에 들어갔는데 기기의 비공개 상태는 옛 값으로 남아요. 다음 호출은 계속 실패하고, 투표 DApp이면 표가 사라져요. 공식 가이드도 이때 비공개 상태는 저장되지 않고 복구는 수작업이라고 적어요.
- **기대는 Midnight 메커니즘(R01):** (1) Compact witness가 만든 **비공개 상태는 기기에만 있고** 체인 기록으로 다시 계산할 수 없어요. (2) 그래서 확정 전에는 맞는 상태가 둘(옛 상태 / 새 후보)이고, midnight-js는 `watchForTxData`로 확정을 본 **뒤에** `privateStateProvider.set`을 불러 하나를 골라요. 그 사이가 틈이에요.
- **이 메커니즘이 없는 체인에서는 가치가 사라져요.** Ethereum·Solana는 계약·계정 상태가 전부 체인에 있어 다시 읽으면 끝나요. Cardano는 datum이 공개 데이터이고 거래를 만든 쪽이 제출 전에 이미 알아서 "확정 뒤 저장" 순서가 없어요. 같은 구조를 가진 Miden 같은 체인에서 유지되는 것은 12/20 R01 해석상 탈락 사유가 아니에요. 그래서 "Midnight에서 호출마다 생기는 틈"이라고 말하고, Midnight에만 있는 문제라고는 말하지 않아요.

### call-guard가 하는 일
midnight-js 6의 호출 한 번을 감싸요. 증명 **전에** 바뀔 비공개 상태를 암호화해 일지에 적고, 노드에 넘기기 **직전에** 거래 번호와 TTL을 적고, 확정되면 저장한 뒤 일지를 지워요. 끊기면 다음 실행의 `reconcile()`이 인덱서에 물어 저장하거나 버려요. 원칙 셋: 체인이 증명할 때만 버리고, 체인에 못 물으면 판정하지 않고(`offline`), 시작 때와 다른 저장 상태는 덮어쓰지 않아요(`conflict`). Node(파일 일지)와 브라우저(IndexedDB + 탭 잠금) 진입점, 읽기 전용 `doctor` CLI가 있어요. #807이 다루는 문제의 한 구현이고, 공식이 흡수하면 그걸 쓰라고 README에 적었어요.

### 숫자와 근거
| 숫자 | 근거 파일 |
|---|---|
| 틈: 지갑에 넘긴 뒤 → 저장 중앙값 21.5초(18.5~22.3초, 끊김 없는 5회, testkit 지갑). 제출 반환 → 저장은 0.4초 | `test/logs/preview-run2.txt`, README 한계 4 |
| Preview 끊김: 일반 SDK 12/12 분실, call-guard 13/13 복구, 잘못 저장 0(0.1.0 이전 판) | `test/logs/preview-RESULT.md` |
| 0.1.0-rc1(cd83ca5) Preview: 끊김 13회, stored 11·dropped 2, 잘못 저장·착지한 거래 버림·덮어쓰기 0, 15/15 일치 | `test/logs/v010/RESULT.md` |
| rc4(97965a6) Preview: 끊김 12회, stored 10·dropped 2, 위 셋과 FailFallible 0, 15/15 일치 | `test/logs/v010/RESULT-rc4.md` |
| 3군: call-guard를 안 본 직접 일지 A·B는 지갑에 넘긴 뒤 끊김 12/12 분실, call-guard 같은 칸 7/7 복구 | `test/logs/3arm-RESULT.md` |
| 3군: 요령을 아는 33줄 일지 C는 노드에 안 간 거래 2/2에서 7분 넘게 막힘, call-guard는 2/2를 체인 시간 TTL+60초 뒤 버림(약 3~4분; 3군 시험 판의 여유 60초, 0.1.0 기본값은 120초) | `test/logs/3arm-RESULT.md` |
| 로컬 devnet, 남이 만든 투표 DApp: 5경우 5/5, call-guard 쪽 잃음·잘못 저장 0 | `test/logs/devnet-F5.txt` |
| 브라우저(Chromium) + devnet: 렌더러 크래시·SIGKILL 포함 11/11 (0.1.0-rc1, 61ff2ce) | `test/logs/browser-devnet-F.txt` |
| 끼우는 변경: 투표 DApp 소스 +15/−3줄(`package.json` +1) | `test/logs/adopt-diff-F.txt` |
| `npm test` ok 139·not ok 0, 망가뜨리기 12/12(덤 21/21), 두 프로세스 3경우×50회 모두 50/50(0.1.0 코드에서 씨앗 1개, 앞선 판까지 합쳐 씨앗 7개) | `test/logs/npm-test-0.1.0.txt`, `mutants-F5.txt`, `twoproc-F5.txt`와 앞선 `twoproc-*.txt` |

### 뒤집는 조건 셋: 지금 판정
| 조건 | 판정 | 근거 | 확인 날짜 |
|---|---|---|---|
| 1. midnight-js에 #807 구현이 병합되거나 오류 없는 끊김 복구가 공식 릴리스에 들어감 | 해당 없음 | #807 열림·연결 PR 없음, v6.0.0(12-03) 노트에 없음, main `0651bb3`에도 없음(`docs/outbound/807-check.md`) | 2026-12-20. 제출이 12/22보다 늦으면 다시 봐야 함 |
| 2. 직접 일지가 재현한 예외 칸 전부에서 call-guard와 같은 결과 | 해당 없음 | A·B 12/12 분실, C는 1칸(노드에 안 간 거래)에서 2/2 막힘(`test/logs/3arm-RESULT.md`) | 2026-12-20 |
| 3. 고친 뒤에도 공개망에서 올바른 상태를 덮어쓰거나 살아 있는 거래를 실패로 판정 | 해당 없음 | rc1 끊김 13회·rc4 끊김 12회 모두 0. 최종 0.1.0(= rc5)은 Preview에서 다시 돌리지 않았어요(판정·인덱서 조회 코드가 rc4와 같음, docs/FABLE-REVIEW-F5.md C-V3)(`test/logs/v010/RESULT.md`, `RESULT-rc4.md`) | 2026-12-20 |

### 한계 (먼저 읽어 주세요)
1. **사람이 실제로 겪은 기록은 0건이에요.** 근거는 모두 일부러 끊은 시험이에요.
2. **호출당 실제 유실 빈도는 몰라요.** 말할 수 있는 것은 "비공개 상태를 바꾸는 호출마다 약 21.5초 틈이 열린다"까지예요. 이 값도 testkit 지갑 기준이라 Lace에서는 짧을 수 있어요.
3. **Lace 지갑으로는 시험하지 않았어요.** 브라우저 시험도 시험 지갑을 연결했어요. midnight-js는 6.0.x에서만 시험했어요. Preview 끊김 시험은 rc1과 rc4로 했고, 최종 0.1.0(= rc5)은 Preview에서 다시 돌리지 않았어요.
4. **요령을 아는 33줄 일지와 갈린 칸은 하나뿐이고 칸당 1~4회예요.** 큰 차이(12/12 대 7/7)만 믿을 만해요. 직접 일지는 모델이 개발자 역할로 쓴 것이고, 3군 시험의 call-guard는 0.1.0이 아니라 0.0.2에 조회 시간 제한을 더한 판이에요. 저장 직후 죽음·부분 성공(FailFallible) 칸은 Preview에서 재현하지 못했어요. 가치는 코드 양보다 "어디서 적고 언제 버리나"라는 지식과 그것을 실제 망에서 시험한 기록이에요.
5. **CI는 call-guard를 돌리지 않아요**(`.github/workflows/`에 `ci-proof-kit.yml`만 있음). 시험은 손으로 돌렸고 로그는 `test/logs/`에 있어요.
6. 가상 사용자 시험은 대용 검증이고 사람 시험이 아니에요. 한계 15개 전부는 README "한계" 절에 있어요(위 1–3·6과 겹침).

### 완료 기준
**27개 중 27개 통과**(0.1.0, 열린 것 0개): [docs/CRITERIA-EVIDENCE.md](CRITERIA-EVIDENCE.md), 기준 정의 [docs/COMPLETION-CRITERIA.md](COMPLETION-CRITERIA.md).

### 링크
- 저장소: https://github.com/THISISMYCOSMOS/krnightforce/tree/claude/project-thread-m2hx9r/packages/call-guard
- 데모 영상: 프로젝트 파일의 `demo-0.1.0.mp4`. Recorded on a local devnet with a test wallet daemon (not Lace); deliberate cuts; captions only, no audio; page labels are in Korean. The caption "the tab dies at the same moment" means the same step (right after submit), not the same second (left 0:34, right 0:51). Some number-scene notes (pre-0.1.0 build, final tally yes 3 / no 1, submit → saved about 1 s) appear in Korean only.
- 영문 README: [README.en.md](../README.en.md) · 한국어 README: [README.md](../README.md)

---

## English

### The problem
- **Who:** developers (and their users) of Midnight DApps that keep values in private state that cannot be recomputed, such as amounts, balances or running totals. Of 26 third-party DApps we read, 6 strictly need a journal (README limit 9, DESIGN.md).
- **What breaks:** if the app goes away after a call is handed to the wallet but before it is saved (tab closed, process killed, connection lost), the transaction lands on chain while the device keeps the old private state. Later calls keep failing; in a voting DApp the vote is lost. The official guide says the private state is not stored in this case and recovery is a manual job.
- **The Midnight mechanism it relies on:** (1) private state produced by Compact witnesses **lives only on the device** and cannot be rebuilt from chain data. (2) So before finality there are two candidate states (old / new), and midnight-js picks one by calling `privateStateProvider.set` only **after** `watchForTxData` sees the transaction finalized. The gap is in between.
- **Without that mechanism the value disappears.** On Ethereum and Solana all contract/account state is on chain; the app just re-reads it. On Cardano the datum is public and known to the builder before submission, so there is no "save after finality" step. Chains with the same design, such as Miden, keep the gap; that does not weaken the argument, because the test is whether the value disappears on chains without the mechanism. We describe it as "a gap that opens on every Midnight call", not as a problem unique to Midnight.

### What call-guard does
It wraps one midnight-js 6 call. Before proving it writes the next private state, encrypted, to a journal; right before handing the transaction to the node it records the transaction id and TTL; after finality it saves and clears the entry. After an interruption (tab closed, crash, network loss), `reconcile()` on the next run asks the indexer and saves or drops. Three rules: drop only when the chain proves it, never decide when the chain cannot be asked (`offline`), never overwrite a stored state that differs from the starting one (`conflict`). Entry points for Node (file journal) and the browser (IndexedDB + tab lock), plus a read-only `doctor` CLI. It is one implementation of the problem midnight-js #807 describes; the README says to use the official feature if it lands.

### Numbers and sources
| Number | Source |
|---|---|
| Gap: handed to wallet → saved, median 21.5 s (18.5–22.3 s, 5 uncut runs, testkit wallet). Submit returned → saved: 0.4 s | `test/logs/preview-run2.txt`, README limit 4 |
| Preview cuts: plain SDK lost 12/12, call-guard recovered 13/13, 0 wrong saves (pre-0.1.0 build) | `test/logs/preview-RESULT.md` |
| 0.1.0-rc1 build (cd83ca5) on Preview: 13 cuts, stored 11 / dropped 2, 0 wrong saves, 0 landed tx dropped, 0 overwrites, 15/15 match | `test/logs/v010/RESULT.md` |
| rc4 (97965a6) on Preview: 12 cuts, stored 10 / dropped 2, the same three at 0, FailFallible 0, 15/15 match | `test/logs/v010/RESULT-rc4.md` |
| 3-arm: hand-written journals A and B (written without seeing call-guard) lost 12/12 cuts after hand-off; call-guard recovered 7/7 in the same cells | `test/logs/3arm-RESULT.md` |
| 3-arm: informed 33-line journal C stayed blocked for over 7 min on 2/2 transactions that never reached the node; call-guard dropped 2/2 once chain time passed TTL+60 s (about 3–4 min; 60 s margin in the build used for this test, 0.1.0 defaults to 120 s) | `test/logs/3arm-RESULT.md` |
| Local devnet, a third-party voting DApp: 5/5 cases, 0 lost and 0 wrong saves on the call-guard side | `test/logs/devnet-F5.txt` |
| Browser (Chromium) + devnet, incl. renderer crash and SIGKILL: 11/11 (0.1.0-rc1, 61ff2ce) | `test/logs/browser-devnet-F.txt` |
| Adoption diff in the voting DApp: +15/−3 source lines (`package.json` +1) | `test/logs/adopt-diff-F.txt` |
| `npm test` 139 ok / 0 not ok; mutants 12/12 (extra 21/21); two processes 3 cases × 50 rounds, all 50/50 (1 seed on the 0.1.0 code, 7 seeds counting earlier builds) | `test/logs/npm-test-0.1.0.txt`, `mutants-F5.txt`, `twoproc-F5.txt` and earlier `twoproc-*.txt` |

### The three overturn conditions: current verdict
| Condition | Verdict | Evidence | Checked |
|---|---|---|---|
| 1. A #807 implementation is merged into midnight-js, or recovery from error-free interruptions ships in an official release | Not met | #807 open, no linked PR; not in v6.0.0 (12-03) notes; not on main `0651bb3` (`docs/outbound/807-check.md`) | 2026-12-20; must be re-checked if submission is after 12/22 |
| 2. A hand-written journal matches call-guard in every exception cell it reproduced | Not met | A/B lost 12/12; C blocked 2/2 in one cell (tx never reached the node) (`test/logs/3arm-RESULT.md`) | 2026-12-20 |
| 3. After fixes, call-guard overwrites a correct state or declares a live transaction failed on a public network | Not met | 0 in 13 cuts (rc1) and 12 cuts (rc4). The final 0.1.0 code (= rc5) was not re-run on Preview; its decision and indexer-query code is identical to rc4 (docs/FABLE-REVIEW-F5.md, C-V3) (`test/logs/v010/RESULT.md`, `RESULT-rc4.md`) | 2026-12-20 |

### Limits (read these first)
1. **No human-reported incident so far.** All evidence comes from deliberate cuts.
2. **The real per-call loss rate is unknown.** What we can say is that a ~21.5 s gap opens on every call that changes private state, and that figure is for the testkit wallet; Lace may be shorter.
3. **Not tested with the Lace wallet.** The browser tests also used a test wallet. Only midnight-js 6.0.x was tested. The Preview interruption runs used rc1 and rc4; the final 0.1.0 code (= rc5) was not re-run on Preview.
4. **Only one cell differs from an informed 33-line journal, with 1–4 runs per cell.** Only the large gap (12/12 vs 7/7) is solid. The hand-written journals were written by a model in a developer role, and the 3-arm call-guard was 0.0.2 plus an indexer timeout, not 0.1.0. The "die right after save" and partial-success (FailFallible) cells were not reproduced on Preview. The value is the knowledge of where to write and when to drop, tested on a real network, more than the amount of code.
5. **CI does not run call-guard** (`.github/workflows/` has only `ci-proof-kit.yml`). Tests were run by hand; logs are in `test/logs/`.
6. Virtual-user trials are agent stand-ins, not human tests. All 15 limits (overlapping 1–3 and 6 above) are in the Korean README "한계" section; README.en.md has a 12-item summary.

### Completion criteria
**27 of 27 pass** (0.1.0, 0 open): [docs/CRITERIA-EVIDENCE.md](CRITERIA-EVIDENCE.md); definitions in [docs/COMPLETION-CRITERIA.md](COMPLETION-CRITERIA.md).

### Links
- Repository: https://github.com/THISISMYCOSMOS/krnightforce/tree/claude/project-thread-m2hx9r/packages/call-guard
- Demo video: `demo-0.1.0.mp4` in the project files. Recorded on a local devnet with a test wallet daemon (not Lace); deliberate cuts; captions only, no audio; page labels are in Korean. The caption "the tab dies at the same moment" means the same step (right after submit), not the same second (left 0:34, right 0:51). Some number-scene notes (pre-0.1.0 build, final tally yes 3 / no 1, submit → saved about 1 s) appear in Korean only.
- English README: [README.en.md](../README.en.md) · Korean README: [README.md](../README.md)

---

## 부록: SPEC(v2) 빈 자리 채움

| SPEC 자리 | 채운 값 | 근거 |
|---|---|---|
| 04-3 틈 "약 21초(18.5~22.3초)", 구간 이름 | 21.5초(18.5~22.3초), 구간은 "지갑에 넘긴 뒤 → 저장"(제출 반환 → 저장 0.4초) | README 한계 4 정정 |
| 08 "비교 시험 스레드가 칸별로 재는 중" | A·B 12/12 분실, C는 1칸 2/2 막힘, call-guard 재현한 칸 모두 0 | `test/logs/3arm-RESULT.md` |
| 15 "직접 일지 대비 차이" | 위와 같음. 차이는 1칸(노드에 안 간 거래) | 같음 |
| 18-4 "직접 일지와의 칸별 비교" | 위 3군 숫자 | 같음 |
| 19 기술적: 바꾸는 코드 줄 수 | +15/−3(`package.json` +1) | `test/logs/adopt-diff-F.txt` |
| 19 사용자: 끊긴 뒤 다음 호출 성공률 | 일반 SDK 0/12, call-guard 13/13. 0.1.0-rc1 재시험: 끊긴 13회 모두 맞게 정리(stored 11, dropped 2), 15/15 일치 | `preview-RESULT.md`, `v010/RESULT.md` |
| 19 비교: 칸별 틀린 판정 | call-guard 0(재현한 칸 전부) | `3arm-RESULT.md`, README 비교 표 |
| 칸별 숫자 [대기 거래 성급한 실패] | A·B 0/4, C 0/2, call-guard 0/2 | README 비교 V표 |
| [두 탭] | 두 프로세스로 잼: A 무효, B 0/1, C 안 돌림, call-guard 0/2 | 같음 |
| [TTL 모름] | A 0/1, C 2/2(막힘), call-guard 0/2 | 같음 |
| [인덱서 멈춤] | 모두 일지 지킴(틀림 0), 회차 수 기록 없음 | 같음 |
| 뒤집는 조건 셋 판정 | 위 표, 셋 다 해당 없음(2026-12-20) | 위 표 |

못 채운 자리:
- **[저장 직후 죽음 _/_]**, **[부분 성공 _/_]**: Preview에서 재현하지 못함(단위·모델 시험만). 숫자 없이 "재현 못 함"으로 둠.
- **[인덱서 멈춤]의 회차 수**: 기록이 없음.
- **"두 탭"**: 실제 두 탭이 아니라 두 프로세스로만 잼(동시 호출 4회 무효).
- **"언제까지"(공식 마감)**: 아직 모름. 임시 1/3.
- **SPEC 06 근거 표의 "Level 저장소 README", 10번 "약 5,200개 중 59" 회로 수**: 저장소 안 로그가 없어 이 문서에서 숫자로 쓰지 않음.
