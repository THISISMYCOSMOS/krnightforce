# call-guard 0.1.0 (cd83ca5) Preview 끊김 재측정: 뒤집는 조건 3 (2026-12-20)

## 한 줄
**뒤집는 조건 3에 해당하지 않아요.** 15회 중 끊긴 13회에서 잘못 저장 0, 착지한 거래 버림 0, 덮어쓰기 0이었어요.

## 결과
| 칸 | 회차 | 끊김 | 최종 결과 |
|---|---|---|---|
| 지갑에 넘긴 뒤, 제출이 돌아오기 전 끊김 | 5 | 5 | stored 5 |
| 무작위 시점(5~35초) 끊김 | 5 | 3 | stored 3, 끊기기 전에 끝난 2회는 callTx가 정상 저장 |
| 제출이 돌아온 뒤 인덱서 끊김, 2~20초 뒤 포기 | 3 | 3 | stored 3 |
| 넘기다 끊겨 노드에 안 감(TTL 120초) | 2 | 2 | pending 9번 뒤 dropped 2(약 4~5분), 체인 사용 횟수 그대로 |
| 끊긴 회차마다 먼저 인덱서 없이 복구 시도 | 13 | - | offline 13, 일지 13개 모두 유지, 기기 상태 안 바뀜 |

- 결과별 개수(끊긴 13회의 최종): stored 11, dropped 2, pending·offline은 중간 단계로만 나옴, busy·undecidable·conflict·unreadable 0.
- 판정: 매 회차 체인 사용 횟수 = 기기 seq(15/15). dropped 2회는 모두 체인 사용 횟수가 늘지 않은 회차예요.

## 조건과 한계
- krnightforce 가지 claude/project-thread-m2hx9r cd83ca5 트리에서 실행했어요. 장치는 이 폴더의 rolling-v010.ts·trials-v010.ts예요(그 트리의 test/에 놓고 돌림). 오프라인은 indexerChain을 감싼 chain 주입과 provider 차단으로 흉내 냈어요.
- Preview, midnight-js 6.0.0, 증명 서버 9.0.2, compactc 0.37.0, 자체 rolling 계약, 상주 지갑, TTL 600초(노드에 안 간 칸은 120초).
- TTL 경계에서 늦게 착지하는 거래는 이번에도 만들지 못했어요. 실제 브라우저와 Lace로 한 시험도 아니에요.
