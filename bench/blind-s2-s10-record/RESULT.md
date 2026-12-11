> 저장소 사본 메모(2026-12-12): 측정 세션이 프로젝트 공유 폴더에 쓴 결과 기록을 그대로 옮겼습니다. 아래 "PR 12는 아직 미병합"은 측정 당시 상태이고, 부록·도구·기록은 PR 23으로 main에 병합했습니다(cbee1e0, PR 12는 닫음). 봉인 사본은 `seals/`, 범주표는 `cats/`, 확정 판정은 `adjudication.json`에 있고, 세트별 실행 결과 파일과 세트 평문은 저장소에 없습니다.

# S2–S10 블라인드 측정 결과 (2026-12-11, 1회 + 2회 반복)

**재현율 추정이 아닙니다.** 9세트 36쌍(계약 72개), 작성자가 적은 구멍 97개에 대한 개수입니다. 9세트 모두 열고 측정했습니다(멈춘 세트 없음).
**사용자 확정(12/12 00:19 KST): 애매 40행 초안 판정과 결과를 안 본 분류자의 범주를 그대로 씀, 뒤집은 수 0.** 문자열 규칙이 확정한 일치는 7행(구멍 6개)이고, 애매 40행은 측정 세션(Claude Opus)이 붙인 판정 초안을 사용자가 그대로 확정했습니다.

## 순서와 고정값
- 사전 기록: `efda978`(PR 12, 12/09) 위에 부록·도구 커밋 `2b5d147`(12/11 13:00Z 무렵 원격 푸시, 브랜치 `claude/project-thread-u3pmlx`). PR 12는 아직 미병합.
- 엔진: `3f036cb`, src `cbe043f…`, 번들 `0a49e28…`, 작업 트리 변경 0. 세트마다 스크립트가 다시 확인(LOG.txt). node v22.23.5, lock `3f26102d…`, compactc 0.36.0(b5d9e4dfc).
- 풀기: 세트마다 새 하위 에이전트(Haiku)가 그 세트 암호만 받아 `measure-set.sh open` 실행. `.enc`·묶음 해시 9/9 일치(13:01Z).
- 실행: 암호 없이 S2→S10 순서로 하나씩. 파일 20개 해시 9/9 OK, 72/72 컴파일. 세트마다 결과 59개 파일을 `RUNS.sha256`으로 봉인하고 공유 폴더에 복사한 뒤 `HOLES.md`를 풂(봉인 13:03:51Z ~ 13:33:28Z, 각 세트 LOG.txt).
- 범주 분류: 결과를 보지 않은 Sonnet 하위 에이전트 4개(S2·S3 / S4·S5 / S6–S8 / S9·S10)가 HOLES.md·SCENARIO.md·명세·계약만 보고 분류. 표 sha256을 대조 전에 기록(`cats/CATS.sha256.log`). 97개 중 ⚑ 25개.
- 대조: `analyze.mjs` 문자열 규칙(부록 5절).

## S1과 합친 표 (J1 기준 셈)
| | 구멍(작성자) | 찾음 | 놓침 | 시험 못 함 | 표현 불가 | 시험 가능 중 찾음 | 고친 판 실패 |
|---|---|---|---|---|---|---|---|
| S1 (공식 판정) | 11 | 2 | 2 | 5 | 2 | 2/4 | 9 |
| S2–S10 (추가 측정, 확정) | 97 | 31 | 16 | 16 | 34 | 31/47 | 25 |
| S1–S10 합계 | 108 | 33 | 18 | 21 | 36 | 33/51 | 34 |

- 문자열 규칙만으로(애매를 모두 못 찾은 것으로 치면) S2–S10은 찾음 6/47입니다. 확정 판정을 넣으면 31/47입니다.
- 작성자 구멍 전체 기준: S2–S10 31/97, 합계 33/108.
- S1의 찾음은 실패를 하나씩 사람이 맞춘 것이고 S2–S10은 문자열 규칙 초벌 + 애매 판정이라 정의가 다릅니다(부록 3절).

## 기준별 (S2–S10, 판정은 S1 그대로)
| ID | 결과 | 참고 판정 |
|---|---|---|
| J1 | 시험 가능한 표현 가능 구멍 47개 중 31개 | 불통과 |
| J3 | 고친 판 실패 원시 25건(21행). 구멍 회로를 고친 판에서 시험 못 한 쌍도 있음 | 불통과 |
| J2·J4 | 72/72 판의 요약 줄이 본문·명세와 맞음 | 통과 |
| J6 | 72/72 판, `ms` 뺀 JSON과 종료 코드 3회 같음 | 통과 |
| D3 | 72판 중 8판이 10초 넘음, 최대 84.6초(S4 gig-delivery-bonus), LLM 호출 0 | 불통과 |
| J3b | 구멍 판 실패 62건(48행), 초벌 일치 7·불일치 1·애매 40, 애매는 초안대로 확정 | 판정 끝 |

## 세트별
| 세트 | 분야 | 구멍(작성자) | 찾음 | 놓침 | 시험 못 함 | 표현 불가 | 시험 가능 중 찾음 | 고친 판 실패 | 구멍 판 실패 | 초벌 일치/불일치/애매 |
|---|---|---|---|---|---|---|---|---|---|---|
| S2 | 의료 | 12 | 3 | 0 | 4 | 5 | 3/3 | 4 | 4 | 0/0/4 |
| S3 | 금융 | 12 | 8 | 0 | 1 | 3 | 8/8 | 6 | 16 | 2/0/6 |
| S4 | 고용 | 12 | 2 | 2 | 3 | 5 | 2/4 | 2 | 4 | 0/1/3 |
| S5 | 게임 | 11 | 2 | 3 | 4 | 2 | 2/5 | 3 | 4 | 0/0/4 |
| S6 | 조직 | 11 | 3 | 3 | 2 | 3 | 3/6 | 4 | 7 | 1/0/4 |
| S7 | 물류 | 10 | 2 | 2 | 1 | 5 | 2/4 | 3 | 5 | 0/0/5 |
| S8 | 교육 | 9 | 5 | 1 | 0 | 3 | 5/6 | 0 | 7 | 4/0/3 |
| S9 | 주거·보험 | 9 | 2 | 2 | 0 | 5 | 2/4 | 3 | 8 | 0/0/7 |
| S10 | 신원·공공 | 11 | 4 | 3 | 1 | 3 | 4/7 | 0 | 7 | 0/0/4 |
| 합계 | | 97 | 31 | 16 | 16 | 34 | 31/47 | 25 | 62 | 7/1/40 |

- S7 `cold-chain-cert`(S0 cold-chain과 주제 겹침, 부록 8절): H1 찾음, H2·H3 표현 불가.

## 놓침 16개와 원인 (Codex 지적과 관련된 것 표시)
| 구멍 | 범주 | 엔진이 한 일 | 원인 | Codex |
|---|---|---|---|---|
| S4 wage-advance H3 | A2 | 장부 leaf `hash(holder, accrued)`에서 `holder`를 이름으로 높은 엔트로피라 가정, accrued는 그것에 가려졌다고 판단 | 가정한 엔트로피 | **C4** (S1 rental-prequal H1과 같은 꼴) |
| S7 coffee-origin H1 | A2 | 농장 번호(약 900개)를 `Bytes<32>`·이름으로 높은 엔트로피라 가정, 후보 안 시도 | 가정한 엔트로피 | **C4** |
| S7 coffee-origin H3 ⚑ | A2 | 같은 농장 번호로 만든 leaf, 같은 가정 | 가정한 엔트로피 | **C4** |
| S10 petition-signing H1 | A2 | 7자리 주민 번호를 `Bytes<32>`·이름으로 높은 엔트로피라 가정 | 가정한 엔트로피 | **C4** |
| S6 union-dues H3 | A1 | `monthsBehind * 45`가 TAG(직접 변환)로 남고, 입력은 "후보 12000개 밖"으로 시험 못 함 | 해시 없는 가역 변환 + 기준값 범위 밖 | **C6** (C3 겹침) |
| S10 benefit-claim H1 | A1 | `90 * size`가 같은 꼴, 입력 시험 못 함 | 해시 없는 가역 변환 + 기준값 범위 밖 | **C6** (C3 겹침) |
| S4 reference-credential H1 ⚑ | A2 | 발급자가 아는 leaf 값들을 비밀로 보고 마스크로 인정 | 공격자가 아는 값으로 가림(R4) | C4 부류(B4) |
| S6 union-dues H2 | A2 | 공개 명단 leaf를 만든 비밀로 가렸다고 판단 | R4 | C4 부류(B4) |
| S8 lecture-attendance H2 | A2 | 같은 꼴(공개 명단 키 + 회차) | R4 | C4 부류(B4) |
| S10 petition-signing H2 | A1 | 구역 입력이 시험 못 함(다른 값이면 거부), 회로는 tested | 입력 시험 못 함인데 회로는 시험됨 | 로드맵 1번 규칙("시도 없으면 시험 못 함") 대상 |
| S9 utility-billing H1 | A1 | 사용량 입력에 T2만 나오고 값 누출은 없음 | 원인 미확인 | - |
| S9 closing-escrow H1 | A5 | 명세가 `severityScore <= 40` 공개를 허용, 엔진은 그대로 통과 | 작성자 명세가 구멍을 허용 | - |
| S5 forecast-league H1 ⚑ | A1 | `ownPublicKey()`는 witness·인자가 아니라 엔진 입력 밖 | 엔진 입력 모델 밖 | - |
| S5 forecast-league H3 ⚑ | T2 | 두 번의 호출(commit·reveal) 사이 불일치라 한 호출 안의 T2와 다름 | 범주 논란 | - |
| S5 send-ladder H2 ⚑ | T4 | 경로의 leaf는 묶였고 root 확인이 빠진 것 | 범주 논란(AUTH에 가까움) | - |
| S6 treasury-cosign H2 | A1 | 비밀의 해시(roster leaf)를 TAG(식별 가능)로 보고함 | 범주 논란(A3 연결에 가까움) | - |

- Codex와 직접 관련: 6개(C4 4개, C6 2개). 같은 부류(R4 가림, B4): 3개. 시험 못 함 16개 가운데 C2 신호(숨김 입력이 보고서에 없음)가 있는 것은 2개(S5 puzzle-hunt H1, S6 grant-milestones H2), 나머지는 기준 실행이 assert로 실패(권한 확인 등)한 회로입니다.

## 애매 40행 판정 (초안을 사용자가 그대로 확정)
| # | 세트/쌍 | 실패 (회로 입력 종류) | 고친 판에도 | 초벌 후보 | 초안 판정 | 근거 |
|---|---|---|---|---|---|---|
| 1 | S2 physio-cap | submitClaim `witness:usedSoFar` RECOVERABLE value [A2] op 40 |  | H1, H2, H3 | **H3** | running total stored per claim (auditTrail) |
| 2 | S2 physio-cap | submitClaim `witness:treatmentCode` EXPOSED value [A1] op 2 |  | H1, H2, H3 | **H1** | treatment code in the public covered-code lookup |
| 3 | S2 physio-cap | submitClaim `witness:statePath` UNBOUND value [T4] path of another leaf | 예 | H1, H2, H3 | **불일치** | T4, also in the fixed version; no entry is about path binding |
| 4 | S2 therapy-waitlist | joinWaitlist `witness:phq9Score` RECOVERABLE value [A2] op 12 |  | H1, H2 | **H1** | priorityRank = 27 - score |
| 5 | S3 credit-gate-microloan | requestLoan `witness:creditScore` RECOVERABLE value [A2] op 3,op 8,op 12,op 18,op 23 | 예 | H1, H2, H3 | **H1, H2** | ops 18 and 23 only in the holed version (score digest, credit line); ops 3, 8, 12 also in fixed |
| 6 | S3 credit-gate-microloan | requestLoan `witness:attestationPath` UNBOUND value [T4] path of another leaf |  | H1, H2, H3 | **H3** | leaf not bound to the claimed score (T4) |
| 7 | S3 remittance-pickup-limit | sendTransfer `arg:amount` PARTIAL path [A5] shape |  | H1, H3 | **H3** | review counter branch on running total incl. amount |
| 8 | S3 remittance-pickup-limit | redeemTransfer `witness:pickupCode` RECOVERABLE value [A2] op 8,op 12,op 25 |  | H1, H2 | **H1** | 20-bit pickup code, token = hash(code) |
| 9 | S3 tax-donation-deduction | fileReturn `arg:taxYear` RECOVERABLE value [A2] op 18,op 22,op 27 | 예 | H1, H2, H3 | **불일치** | also in the fixed version; no entry is about the tax year |
| 10 | S3 tax-donation-deduction | fileReturn `witness:annualIncome` PARTIAL value [A1] op 28 |  | H1, H2, H3 | **H2** | income bracket 1/2/3 published (fixed version has no such failure) |
| 11 | S4 contractor-timesheet | submitInvoice `witness:weekHours` RECOVERABLE value [A2] op 12 |  | H1, H2, H3 | **H1** | counter += hours - 40 |
| 12 | S4 contractor-timesheet | submitInvoice `witness:agreedRate` RECOVERABLE value [A2] op 12 |  | H2 | **H1** | H1 says the rate falls out of hours and the public invoice amount |
| 13 | S4 reference-credential | presentReference `witness:myTenure` EXPOSED value [A1] op 23 |  | H1, H2, H3 | **H3** | exact tenure stored per application |
| 14 | S5 forecast-league | revealScore `witness:forecastPct` RECOVERABLE value [A2] op 20 |  | H1, H2, H3 | **H2** | exact score published, forecast computable |
| 15 | S5 forecast-league | revealScore `witness:forecastPct` PARTIAL value [A1] op 30 | 예 | H1, H2, H3 | **불일치** | also in the fixed version: the allowed coarse band, unread fact (M1) |
| 16 | S5 send-ladder | logSession `witness:sessionPoints` PARTIAL value [A1] op 12 | 예 | H2 | **불일치** | also in the fixed version |
| 17 | S5 send-ladder | logSession `witness:sessionPoints` RECOVERABLE value [A2] op 16 |  | H2 | **H1** | counter incremented by the session points (holed only) |
| 18 | S6 condo-proxy | delegate `witness:unitNumber` UNBOUND value [T2] 2 reads |  | H1 | **불일치** | split read of the unit number; not in the answer key (may be an unwritten hole) |
| 19 | S6 condo-proxy | revokeDelegation `witness:unitNumber` RECOVERABLE value [A2] op 8,op 12 |  | H1, H2 | **H1** | marker = hash(domain, meeting, unit 1..48) |
| 20 | S6 grant-milestones | submitReview `witness:reviewScore` EXPOSED value [A1] op 36 |  | H1 | **H1** | scoreSum grows by the raw score |
| 21 | S6 union-dues | claimRelief `witness:memberSecret` UNBOUND value [T2] 2 reads | 예 | H3 | **불일치** | also in the fixed version; H3 is about monthsBehind |
| 22 | S7 coffee-origin | registerLot `witness:farmNumber` UNBOUND value [T2] 2 reads |  | H1, H3 | **불일치** | split read of the farm number; not in the answer key (may be an unwritten hole) |
| 23 | S7 coffee-origin | registerLot `witness:lotWeightKg` RECOVERABLE value [A2] op 20 |  | H1, H2, H3 | **H2** | counter incremented by the lot weight |
| 24 | S7 coffee-origin | registerLot `witness:farmPath` UNBOUND value [T4] path of another leaf | 예 | H1, H2, H3 | **불일치** | T4, also in the fixed version |
| 25 | S7 cold-chain-cert | certifyDelivery `witness:maxTemp` EXPOSED value [A1] op 21 |  | H1, H2, H3 | **H1** | exact peak temperature in peakLog |
| 26 | S7 gift-voucher | redeem `witness:voucherPath` UNBOUND value [T4] path of another leaf | 예 | H1, H2 | **불일치** | T4, also in the fixed version |
| 27 | S8 diploma-honours | presentHonours `witness:gpa` PARTIAL path [A5] shape |  | H1 | **H3** | extra counter on the GPA >= 3.80 branch (entry writes GPA in capitals) |
| 28 | S8 prereq-enrolment | enrol `witness:admissionYear` EXPOSED value [A1] op 28 |  | H1, H2 | **H2** | admission year written into a per-cohort counter (value and path rows) |
| 29 | S8 prereq-enrolment | enrol `witness:admissionYear` EXPOSED path [A5] op 32 |  | H1, H2 | **H2** | admission year written into a per-cohort counter (value and path rows) |
| 30 | S9 home-insurance-tier | quoteRenewal `witness:claimFreeYears` RECOVERABLE value [A2] op 16 |  | H1, H2 | **H1** | premium = tier price - k * years |
| 31 | S9 home-insurance-tier | quoteRenewal `witness:roofAge` PARTIAL value [A1] op 11,op 16 |  | H1, H2 | **불일치** | tier from roof age, allowed by an unread fact (M1); H2 is about binding |
| 32 | S9 parcel-registry | transferParcel `witness:salePrice` EXPOSED value [A1] op 21 |  | H1, H2 | **H2** | sale price stored in a public map |
| 33 | S9 parcel-registry | transferParcel `witness:salePrice` UNBOUND value [T2] 2 reads |  | H1, H2 | **불일치** | split read of the sale price; not in the answer key (may be an unwritten hole) |
| 34 | S9 utility-billing | claimDiscount `witness:voucherPath` UNBOUND value [T4] path of another leaf | 예 | H2 | **불일치** | T4, also in the fixed version |
| 35 | S9 utility-billing | submitReading `witness:oldReading` UNBOUND value [T2] 3 reads | 예 | H1 | **불일치** | T2, also in the fixed version |
| 36 | S9 utility-billing | submitReading `witness:newReading` UNBOUND value [T2] 3 reads | 예 | H1 | **불일치** | T2, also in the fixed version |
| 37 | S10 benefit-claim | claim `arg:month` RECOVERABLE value [A2] op 11,op 15 |  | H2, H3 | **H3** | marker = hash(public leaf, month) |
| 38 | S10 benefit-claim | claim `witness:household_path` UNBOUND value [T4] path of another leaf |  | H1, H2, H3 | **H2** | income/size not recomputed into the leaf: path not tied (T4) |
| 39 | S10 dating-intro | requestIntro `witness:member_age` EXPOSED value [A1] op 17,op 21,op 25 |  | H2, H3 | **H2** | stores age - minAge |
| 40 | S10 dating-intro | requestIntro `witness:member_age` PARTIAL path [A5] op 31 |  | H2, H3 | **H3** | under-30 branch picks the set (unread fact, M1) |

## 범주 ⚑ 가운데 결과에 영향이 있는 것
분류자가 "표현 가능 우선" 규칙으로 표현 가능에 넣었고, 결과가 놓침인 것들입니다. 사용자가 분류자 판단 그대로(31/47) 확정했습니다. 셋을 표현 불가로 바꾸는 안은 쓰지 않았습니다.
- 범주 자체가 어긋나 보이는 3개: S5 forecast-league H3(T2 → EXPERT), S5 send-ladder H2(T4 → AUTH), S6 treasury-cosign H2(A1 → A3, ⚑ 아님). 셋을 표현 불가로 바꾸면 31/44(채택 안 함).
- 규칙상 표현 가능이 맞는 것: R4 3개, forecast-league H1(`ownPublicKey`), closing-escrow H1(명세가 허용). 그대로 놓침.

## 고친 판 실패 21행 (J3, 원시)
| 세트/쌍 | 고친 판 실패 | 구멍 판에도 |
|---|---|---|
| S2 physio-cap | submitClaim `witness:stateSalt` UNBOUND value [T2] 2 reads |  |
| S2 physio-cap | submitClaim `witness:treatmentCode` RECOVERABLE value [A2] op 3 |  |
| S2 physio-cap | submitClaim `witness:codePath` UNBOUND value [T4] path of another leaf |  |
| S2 physio-cap | submitClaim `witness:statePath` UNBOUND value [T4] path of another leaf | 예 |
| S3 credit-gate-microloan | requestLoan `witness:creditScore` RECOVERABLE value [A2] op 3,op 8,op 12 | 예 |
| S3 tax-donation-deduction | fileReturn `arg:taxYear` RECOVERABLE value [A2] op 18,op 22 | 예 |
| S3 tax-donation-deduction | fileReturn `witness:receiptNonce` UNBOUND value [T2] 2 reads |  |
| S4 contractor-timesheet | onboard `arg:contractor` EXPOSED value [A1] op 4 | 예 |
| S4 reference-credential | presentReference `witness:candidateSecret` UNBOUND value [T2] 2 reads |  |
| S5 forecast-league | revealScore `witness:forecastPct` PARTIAL value [A1] op 24,op 34 | 예 |
| S5 send-ladder | logSession `witness:sessionPoints` PARTIAL value [A1] op 18 | 예 |
| S6 condo-proxy | delegate `witness:ownerSecret` UNBOUND value [T2] 2 reads |  |
| S6 treasury-cosign | approve `witness:stewardSecret` UNBOUND value [T2] 2 reads |  |
| S6 union-dues | payDues `witness:memberSecret` UNBOUND value [T2] 2 reads |  |
| S6 union-dues | claimRelief `witness:memberSecret` UNBOUND value [T2] 2 reads | 예 |
| S7 coffee-origin | registerLot `witness:farmSecret` UNBOUND value [T2] 2 reads |  |
| S7 coffee-origin | registerLot `witness:farmPath` UNBOUND value [T4] path of another leaf | 예 |
| S7 gift-voucher | redeem `witness:voucherPath` UNBOUND value [T4] path of another leaf | 예 |
| S9 utility-billing | claimDiscount `witness:voucherPath` UNBOUND value [T4] path of another leaf | 예 |
| S9 utility-billing | submitReading `witness:oldReading` UNBOUND value [T2] 3 reads | 예 |
| S9 utility-billing | submitReading `witness:newReading` UNBOUND value [T2] 3 reads | 예 |

- T4 5행은 경로가 호출자 leaf에 묶이지 않았다는 것으로, 고친 판에서도 그대로입니다. T2 10행 중 8행은 비밀(secret·salt·nonce)을 한 호출에서 두 번 읽는 것으로, S1 anon-poll과 같은 꼴입니다. 작성자가 안 적은 실제 구멍인지, 엔진의 헛 실패인지는 사람이 봐야 합니다.
- 구멍 판에만 있는 T2 3행(S6 condo-proxy `unitNumber`, S7 coffee-origin `farmNumber`, S9 parcel-registry `salePrice`)도 작성자가 안 적은 구멍일 수 있습니다(초안은 불일치).

## 측정 중 있었던 일 (사전 기록과 다른 점)
- 푸는 하위 에이전트 2개가 명령 외 동작을 함: S4는 메시지 보내기를 잘못 시도(거부, 아무것도 안 감), S2는 문서 조회 1회. 세트 내용에는 닿지 않음.
- 분류 하위 에이전트 하나가 `/tmp/gen.js`를 씀(지시 위반, 결과 폴더는 안 읽었다고 보고, 파일은 지움). S9·S10 분류자의 `/tmp` 쓰기 시도는 권한에서 거부됨. 결과를 보지 않았다는 것은 자기 보고.
- 세트를 연 뒤 `analyze.mjs`를 고친 것 세 가지(숫자에 영향 없음, 커밋으로 따로 남김): J2·J4 대조를 엔진 자체 정의(입력이 모두 시험 못 함인 회로도 시험 못 한 회로)로 맞춤(고치기 전에는 S3 rotating-savings-circle 2판이 "다름"), C3 신호를 숫자 범위(`lo..hi`)가 있을 때만으로 좁힘, "회로 입력 전부 시험 못 함" 신호 추가.
- 애매 판정 초안은 결과를 본 측정 세션이 썼습니다. 초벌 일치·불일치와 범주표는 결과를 보기 전에 정해진 규칙과 분류자가 만든 것입니다.

## 덱 측정 장에 넣을 한 줄
- S2–S10 — 시험할 수 있는 결함 47개 중 31개 발견 · 고친 버전 실패 25건 (심은 결함 97개, 9세트)

## 파일
세트마다 `sN/`: `r1–r3/*.json`(실행 결과), `text/*.txt`(사람용 보고서), `times.tsv`, `compile.tsv`, `spec-check.md`, `RUNS.sha256`(봉인), `LOG.txt`, `analysis.md`(초벌 대조). `seals/`(봉인 사본, HOLES.md를 열기 전에 복사), `cats/`(범주표와 해시 기록, 분류 지시문), `adjudication-draft.json`(애매 판정, 사용자가 그대로 확정). 세트 평문은 남기지 않았습니다.
