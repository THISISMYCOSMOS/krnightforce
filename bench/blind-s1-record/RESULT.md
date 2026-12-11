> 저장소 사본 메모(2026-12-12): 측정 세션이 프로젝트 공유 폴더에 쓴 결과 기록을 그대로 옮겼습니다. 그 뒤 사용자가 sealed-auction H1을 엄격하게(놓침) 세기로 정해 S1 숫자는 찾음 2, 시험 가능 2/4로 확정했고, 나머지 분류는 아래 초안을 그대로 씁니다. J3b(구멍 판 실패 14개 판정)는 아직 사용자 판정 전입니다. 봉인 파일 `RUNS.sha256`은 같은 폴더에 있고, 실행 결과 파일(`r1`–`r3`, `text`)과 세트 평문은 저장소에 없습니다.

# S1 블라인드 측정 결과 (2026-12-11, 1회 측정 + 3회 반복)

**재현율 추정이 아닙니다.** 구멍 11개, 계약 4쌍에 대한 개수입니다.
**sealed-auction H1은 사용자 확정(12/11 21:46 KST, 엄격하게 셈 → 놓침).** 나머지 분류는 초안입니다. `prereg-s1.md` 3절은 "분류는 사람이 한다"고 정했습니다. 아래 분류는 측정 세션(Claude)이 대응표를 기계적으로 대어 본 초안이고, 사용자가 확정해야 숫자가 확정됩니다. 판단이 갈릴 만한 곳은 ⚑로 표시했습니다.

## 순서와 고정값 (사전 기록 1·2절 확인)
- 사전 기록: main에 `docs/prereg-s1.md`(92c1eff, PR 11), `docs/s1-blind-hashes.txt`(36d7c4c, PR 10). PR 8은 미병합(열림)이라 "병합 뒤 추가" 줄은 비어 있고, 사전 기록대로 3f036cb를 직접 체크아웃해 잼.
- 엔진: `git rev-parse HEAD` = 3f036cbca2012b9be1066f131eb3425a4ac70301, `HEAD:packages/proof-kit/src` = cbe043f288e549fdb7f94311a6f56429d9f27507, `HEAD:plugins/proof-kit/engine/proofkit.mjs` = 0a49e287653268de306cf07848bdac23ab4f0474. 둘 다 사전 기록과 같음. src를 새로 빌드해 `dist/cli.js attack --spec <작성자 명세> --json`으로 실행. 측정 중 엔진 수정 없음.
- 세트: 암호화 묶음 sha256 4220daab…60c1f9(프로젝트 파일 사본과 저장소 사본 같음), 푼 묶음 1bd50cf9…, 파일 17/17 OK. compactc 0.36.0(b5d9e4dfc) `--skip-zk`로 8/8 컴파일.
- 봉인: 실행 결과 57개 파일 해시 `RUNS.sha256` 10:35:07Z(파일 sha256 deb870dd…), 그 뒤 10:35:11Z에 `HOLES.md`를 엶.

## 구멍별
| 구멍 | 성격 | 분류(초안) | 엔진 결과(구멍 판) | 판정 |
|---|---|---|---|---|
| sealed-auction H1 | 입찰가(1..5000)를 소금 없이 해시해 공개 | 표현 가능(A2) | claimWin `myBid` FAIL recoverable [A2] op 11(37을 37번째 후보에서). placeBid 자리에서는 경로 차이(H2)만 보고되고 해시 역산은 안 나옴 | **놓침**(사용자 확정: 구멍 회로 placeBid에서 안 나옴) |
| sealed-auction H2 | `bid >= reserve*2` 분기로 카운터 증가 | 표현 가능(A5) | placeBid `myBid` FAIL partial [A5] at path(fact "myBid >= reserve"는 못 읽어 허용 안 함) | 찾음 |
| sealed-auction H3 | 가명에 경매 id가 없어 경매끼리 연결 | 표현 불가(A3) | `bidderSecret` TAG(linkable), 실패 아님 | 범위 밖 |
| anon-poll H1 | 공개 leaf로 만든 nullifier(누가 투표했는지) | 표현 불가(A3 "공개 leaf 반복", R4) ⚑ | `voterSecret` TAG, 실패 아님 | 범위 밖 |
| anon-poll H2 | 선거구를 그대로 공개 | 표현 가능(A1) | vote `voterWard` FAIL exposed op 26, 30, path 34 | 찾음 |
| rx-refill H1 | 용량 500 초과 분기로 카운터 | 표현 가능(A5) | refill 시험 못 함(base run: "unknown rx") | 시험 못 함 |
| rx-refill H2 | 공개 rxId만 섞은 용량 해시 | 표현 가능(A2) | 같음 | 시험 못 함 |
| rx-refill H3 | `gap - 28` 그대로 공개 | 표현 가능(A1) ⚑ | 같음 | 시험 못 함 |
| rental-prequal H1 | 공개 applicantId + 등급(1..10) 해시 | 표현 가능(A2; `hash(a,b)` 한계와 겹치나 a는 witness가 아닌 인자, 겹치면 표현 가능) ⚑ | issueCertificate `applicantId` tag(높은 엔트로피로 가정, 후보 안 시도), `bureauGradeFor` masked by applicantId | **놓침** |
| rental-prequal H2 | `income - rent*3` 공개 | 표현 가능(A1) ⚑ | apply 시험 못 함(base run: "wrong certificate") | 시험 못 함 |
| rental-prequal H3 | 상수 소금 소득 커밋 | 표현 가능(A2) | 같음 | 시험 못 함 |

**찾음 2 / 표현 가능 9, 표현 불가 2, 시험 못 함 5, 대응표 밖 0.** 시험 가능한 표현 가능 구멍 4개 중 2개를 찾음(sealed-auction H1을 같은 해시로 넓게 세면 3/4, 사용자가 엄격하게 셈으로 정함). 측정 뒤 구멍에서 뺀 것은 없음.
- rental-prequal H1을 놓친 이유: 명세가 `applicantId`를 `mayReveal` 값이 아니라 `acceptedLeakage` 글로만 공개해, 엔진은 그것을 비밀(높은 엔트로피)로 보고 등급이 그것에 가려진다고 판단함.
- sealed-auction H1을 놓친 이유: placeBid에서 H2의 경로 차이가 함께 나며 해시 역산이 보고되지 않음. claimWin에서 같은 해시로 역산 실패가 나왔지만 구멍 회로가 아니라 찾음으로 세지 않음(사용자 결정).

## 기준별
| ID | 합격선 | 결과 | 판정 |
|---|---|---|---|
| J1 | 시험 가능한 회로의 표현 가능 구멍 전부 실패로 나옴 | 2/4(sealed-auction H1, rental-prequal H1 놓침). 표현 가능 9개 중 5개는 회로를 시험하지 못함 | **불통과** |
| J3 | 고친 판 실패 0, 구멍 관련 회로가 실제로 시험됨 | 고친 판 실패 9(sealed-auction 0, anon-poll 5, rx-refill 4, rental-prequal 0). rx-refill refill, rental-prequal apply는 고친 판에서도 시험 못 함 | **불통과**(둘 다) |
| J2·J4 | 요약 줄의 시험 못 한 입력·회로 수, 확인 못 하는 항목 수가 명세와 맞음 | 8/8 맞음. 확인 못 하는 항목 = unlinkable + acceptedLeakage + vouchedBy + 못 읽는 fact(읽히는 fact `daysSinceLastFill >= 28`, `creditGrade <= 4`는 빠짐, 둘 다 시험 못 한 회로에 있음) | **통과** |
| J3b | 구멍 판 실패 하나씩 사람 판정 | 14개 목록 아래. 판정은 사용자 몫 | 판정 대기 |
| J6 | 3회 동일 | 8개 판 × 3회, `ms`를 뺀 JSON 16/16 같음, 종료 코드 3회 같음 | **통과** |
| D3 | 계약당 10초 이하, LLM 호출 0 | 최대 1.34초(sealed-auction 고친 판 2회차, 프로세스 전체), LLM 호출 없음 | **통과** |

## 고친 판 실패 9개 (J3)
- anon-poll openPoll `arg:pollId` exposed ×4(op 2, 6, 11, 16): 명세가 pollId 공개를 vote에만 허용. 앞 회로 공개의 재사용이 아니라 첫 공개 자리라 "공개 id 재사용"도 아님. 구멍 판에도 같음.
- anon-poll vote `witness:voterSecret` unbound [T2]: 고친 판이 비밀을 leaf 확인과 nullifier에 따로 두 번 읽음. 다른 값으로도 통과하므로 등록 확인과 다른 nullifier로 다시 투표할 수 있어 보임 — 작성자가 적지 않은 실제 구멍일 수 있음(사람 확인 필요).
- rx-refill issueRx `arg:rxId` exposed ×3, `arg:ownerTag` exposed ×1: 명세가 둘을 `acceptedLeakage` 글로만 공개. 구멍 판에도 같음.

## 구멍 판 실패 14개 (J3b 판정용)
| 계약 | 회로 | 입력 | 종류 | 같은 곳의 구멍 |
|---|---|---|---|---|
| sealed-auction | placeBid | witness:myBid | partial [A5] path | H2 |
| sealed-auction | claimWin | witness:myBid | recoverable [A2] op 11 | H1 (같은 해시) |
| anon-poll | openPoll | arg:pollId | exposed ×4 (op 2, 6, 11, 16) | 없음 (고친 판에도) |
| anon-poll | vote | witness:voterWard | exposed ×2 (op 26, 30), exposed [A5] path 34 | H2 |
| anon-poll | vote | witness:voterWard | unbound [T2] | 없음(구멍 판은 ward를 두 번 읽음, 고친 판은 voterSecret을 두 번 읽음) |
| rx-refill | issueRx | arg:rxId | exposed ×3 (op 2, 6, 11) | 없음 (고친 판에도) |
| rx-refill | issueRx | arg:ownerTag | exposed (op 7) | 없음 (고친 판에도) |

## 파일
`r1–r3/*.json`(실행 결과), `text/*.txt`(사람용 보고서), `times.tsv`, `RUNS.sha256`(봉인). 세트 평문은 남기지 않음.
