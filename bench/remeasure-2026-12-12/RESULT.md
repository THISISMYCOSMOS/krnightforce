# 고친 뒤 재측정 (2026-12-12)

블라인드 측정이 아닙니다. S1과 S2–S10 세트는 12/11 측정에서 이미 열렸고, 엔진에서 고친 곳(이름으로 가정한 엔트로피, 해시 없는 곱셈, 공격자가 아는 값으로 가린 값, 분기 안 witness, `range` 무시)은 그 측정의 놓침 원인을 보고 골랐습니다. 이 숫자는 같은 세트에 맞춰 고친 엔진을 같은 세트로 다시 잰 결과입니다. 새 세트로 잰 성능이 아닙니다.

- 엔진: 브랜치 `claude/project-thread-iq7bml` 커밋 107fb8b([PR 26](https://github.com/THISISMYCOSMOS/krnightforce/pull/26)). 비교 기준은 12/11 측정 엔진 3f036cb.
- 대상: S1 4쌍, S2–S10 36쌍, 구멍 판과 고친 판 80개 계약. 컴파일러 0.36.0(`--skip-zk`), 런타임 0.21.0.
- 세트 평문은 측정 컨테이너에서만 풀었고 저장소와 공유 폴더에는 두지 않았습니다. 이 폴더에는 쌍 이름, 구멍 번호, 엔진 출력 위치만 있습니다.
- 실패를 구멍에 맞추는 규칙은 12/11 측정과 같습니다. 새로 맞춘 행은 측정 세션(Claude Opus)이 작성자 설명(HOLES.md)과 대조했습니다. 사용자 확인 전입니다.
- 구멍별 결과: [holes.json](holes.json)(`before`는 12/11 확정 판정, `status`는 이번 결과).

## 숫자

| 세트 | 시험 가능한 구멍 중 찾음 | 회로를 시험 못 함 | 엔진 범위 밖 | 고친 판 실패(원시) |
| --- | --- | --- | --- | --- |
| S1 | 3/4 (전 2/4) | 5 (전 5) | 2 | 9 (전 9) |
| S2–S10 | 38/49 (전 31/47) | 14 (전 16) | 34 | 22 (전 25) |
| 합계 | 41/53 (전 33/51) | 19 | 36 | 31 (전 34) |

| 기준 | S1 | S2–S10 |
| --- | --- | --- |
| J1 시험 가능한 구멍을 모두 찾음 | 3/4, 불통과 | 38/49, 불통과 |
| J3 고친 판 실패 0 | 9건, 불통과 | 22건, 불통과 |

D3(계약당 10초 이하)는 다시 재지 않았습니다. 가장 느린 계약(S4 gig-delivery-bonus 구멍 판)을 단독으로 돌리면 63.5초로, 12/11 측정의 84.6초보다 짧지만 여전히 불통과입니다.

## 새로 찾은 구멍 (8개)

| 세트·쌍 | 구멍 | 실패 |
| --- | --- | --- |
| S1 rental-prequal | H1 | issueCertificate `witness:bureauGradeFor` RECOVERABLE op 4 (대역 값으로 대입) |
| S4 wage-advance | H3 | postAccrual `arg:accrued` RECOVERABLE op 7 |
| S6 union-dues | H2 | payDues `arg:month` RECOVERABLE op 8, op 12 (회원 비밀이 공개된 명단 leaf로만 들어감) |
| S6 union-dues | H3 | claimRelief `witness:monthsBehind` RECOVERABLE op 17 (`monthsBehind * 45`) |
| S7 coffee-origin | H1 | registerLot `witness:farmNumber` RECOVERABLE op 13, proveOrigin op 8 (대역 값으로 대입) |
| S10 benefit-claim | H1 | claim `witness:household_size` RECOVERABLE op 20 (`90 * size`) |
| S10 petition-signing | H1 | sign `witness:resident_number` RECOVERABLE op 8, op 12 (대역 값으로 대입) |
| S10 petition-signing | H2 | sign `witness:resident_district` EXPOSED op 21, op 25 |

12/11에 찾은 구멍은 모두 이번에도 찾았습니다.

## 남은 놓침

S1 1개, S2–S10 11개입니다.

| 세트·쌍 | 구멍 | 이유 |
| --- | --- | --- |
| S1 sealed-auction | H1 | 해시를 거꾸로 푼 실패가 구멍 회로가 아닌 다른 회로에서만 나옴(엄격하게 셈, 전과 같음) |
| S2 home-lab-kit | H1 | 이번에 회로가 실행되어 시험 가능해짐. 분기로 결과가 드러나는 것을 찾았지만 명세가 그 분기 공개(`kind: path`)를 허용함 |
| S2 home-lab-kit | H2 | 이번에 시험 가능해짐. 값이 0과 1뿐이라 다른 값을 넣으면 분기도 바뀌어, 커밋 값만 따로 비교하지 못함 |
| S4 reference-credential | H1 | 발급자가 체인 밖에서 아는 leaf. 명세가 공개라고 적지 않음 |
| S5 forecast-league | H1 | `ownPublicKey()`는 witness도 인자도 아니라 엔진 입력 밖 |
| S5 forecast-league | H3 | 범주 논란(두 호출 사이의 불일치) |
| S5 send-ladder | H2 | 범주 논란(`checkRoot` 누락, 권한 구멍) |
| S6 treasury-cosign | H2 | 범주 논란(연결, A3) |
| S7 coffee-origin | H3 | leaf를 체인 밖에서 해시해 준비 호출이 넣음. registerLot이 확인하는 루트는 공개값이라 아무것도 드러내지 않음 |
| S8 lecture-attendance | H2 | 학적 담당이 넣는 명단 leaf. 명세가 enrol의 `arg:student` 공개를 허용하지 않아 공개값으로 보지 않음 |
| S9 closing-escrow | H1 | 명세가 그 공개를 허용함 |
| S9 utility-billing | H1 | 원인 미확인. 이전·새 검침값을 바꾼 실행이 모두 실패함(둘의 기준값이 같음) |

coffee-origin H3은 이번 재측정의 중간 실행에서 registerLot op 3(Merkle 루트)으로 맞았습니다. 그 실패는 엔진이 준비 호출로 leaf 하나짜리 트리를 만들어서 생긴 헛 대입이었고, 고친 뒤 사라져 놓침으로 셉니다.

## 고친 판 실패 31건

측정 세션이 회로 코드를 하나씩 읽고 나눈 것입니다. 사람이 확인하기 전입니다.

| 묶음 | 건수 | 내용 |
| --- | --- | --- |
| 실제 구멍으로 보임 (T2) | 11 | 한 호출이 같은 비밀을 두 번 읽고 뒤의 읽기가 앞의 확인에 묶이지 않음. 등록 확인에 쓴 비밀과 다른 비밀로 nullifier·영수증을 만들 수 있어 중복 투표·중복 청구가 됨. anon-poll vote, physio-cap stateSalt, tax-donation receiptNonce, reference-credential, condo-proxy, treasury-cosign, union-dues 2, coffee-origin farmSecret, utility-billing 검침값 2 |
| 실제 구멍으로 보임 (T4) | 5 | 경로의 leaf를 호출자 값과 비교하지 않아 다른 사람의 경로로 통과함. physio-cap 2, coffee-origin, gift-voucher, utility-billing |
| 명세가 허용하지 않은 공개 | 15 | 인자를 그대로 공개했는데 명세의 `mayReveal`에 없음(anon-poll pollId 4, rx-refill 4, contractor-timesheet 1), 허용 조건을 문장으로만 적음(forecast-league 2, send-ladder 1), 이름으로 엔트로피를 가정한 인자(lecture-attendance enrol 1), 명세가 비밀 키 공개를 허용해 해시로 되찾은 연도(tax-donation 2) |
| 엔진 헛 실패 | 0 | 12/11에 있던 4건(credit-gate-microloan 3, physio-cap treatmentCode 1)은 이번에 고침 |

J3는 원시 수로 판정하므로 불통과입니다. 남은 31건 가운데 엔진 헛 실패로 확인된 것은 없습니다. 실제 구멍 16건은 작성자가 고친 판에 남긴 구멍으로 보이고, 15건은 명세를 고치면 사라지는 것입니다.

## 재측정 중 고친 엔진 헛 실패

| 커밋 | 무엇 |
| --- | --- |
| a5c7946 | 같은 타입 값이 같은 기준값을 써서 공개값처럼 보인 것, 작은 숫자가 상태 인코딩에 우연히 나타난 것, 명세가 앞선 호출에 공개를 허용한 인자(명단 leaf)를 공개로 보지 않은 것 |
| 107fb8b | Merkle 루트: 준비 호출이 후보마다 다른 트리를 만들어 루트가 달라 보인 것. 바꿀 수 없는 비밀: 등록된 키와 맞춰 보는 비밀은 다른 값으로 실행이 안 되어 가림으로 세지 않던 것 |

S0와 시나리오 12쌍은 107fb8b 전후로 결과가 같습니다. 엔진 시험 187개가 통과합니다.
