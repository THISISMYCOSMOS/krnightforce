# call-guard 0.1.0-rc4 (97965a6) Preview 끊김 재측정: 뒤집는 조건 3, 고친 뒤 (2026-12-20)

## 한 줄
**뒤집는 조건 3에 해당하지 않아요.** 15회 중 끊긴 12회에서 잘못 저장 0, 착지한 거래 버림 0, 덮어쓰기 0이었어요. FailFallible은 0회예요.

## 결과
| 칸 | 회차 | 끊김 | 최종 결과 |
|---|---|---|---|
| 지갑에 넘긴 뒤, 제출이 돌아오기 전 끊김 | 5 | 5 | stored 5 |
| 무작위 시점(5~35초) 끊김 | 5 | 2 | stored 2, 끊기기 전에 끝난 3회는 callTx가 정상 저장 |
| 제출이 돌아온 뒤 인덱서 끊김, 2~20초 뒤 포기 | 3 | 3 | stored 3 |
| 넘기다 끊겨 노드에 안 감(TTL 120초) | 2 | 2 | pending 여러 번 뒤 dropped 2, 체인 사용 횟수 그대로 |
| 끊긴 회차마다 먼저 인덱서 없이 복구 시도 | 12 | - | offline 12, 일지 모두 유지, 기기 상태 안 바뀜 |

- 결과별 개수(끊긴 12회의 최종): stored 10, dropped 2. busy·undecidable·conflict·unreadable·foreign은 0이에요.
- 매 회차 체인 사용 횟수 = 기기 seq(15/15). detail 끝에 인덱서 호출 정보가 붙었어요(예: `landed in block 625200; saved [indexer: calls d595ec34b002…:use]`).
- scope는 넘기지 않았어요. 장치와 조건은 RESULT.md(cd83ca5 회차)와 같고, 그 트리의 test/에 rolling-v010.ts·trials-v010.ts를 놓고 돌렸어요(trials는 detail·FailFallible 기록을 추가한 판).
- 한계: TTL 경계에서 늦게 착지하는 거래는 이번에도 못 만들었어요. 실제 브라우저와 Lace로 한 시험도 아니에요.
