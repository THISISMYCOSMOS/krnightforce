# call-guard 재검토 F5 (C-A6, 0.1.0-rc5)

- 검토자: Fable(독립 검토). 2026-12-20.
- 본 커밋: `0dc8493`(가지 `claude/project-thread-m2hx9r`, 코드는 `695617b`와 같음, 작업 트리 깨끗함). 앞선 검토는 `docs/FABLE-REVIEW-F4.md`(rc4, 보류·필수 1).
- 본 범위: `git diff 97965a6 695617b -- src test`. `src`에서 바뀐 파일은 `src/guard.ts` 하나예요(+25/−10).
- 표기: **실행** = 이번에 직접 돌림. **읽음** = 코드·로그를 읽음. **추론** = 돌리지 않고 미루어 판단.
- 검토용 스크립트와 출력은 저장소 밖 `/tmp/f4probe/`(rc4 탐침 그대로), `/tmp/f5probe/q1.ts`, `/tmp/f5-*.txt`에만 있어요. 저장소에서는 이 파일만 새로 썼고 커밋하지 않았어요.

## 결론: 채택 (코드 필수 0개)

F4의 필수 1은 닫혔어요. 올림 검사가 읽기 실패를 삼키지 않고, rc4에서 호출이 나가던 두 탐침(P3·P3b)이 이제 둘 다 막혀요(실행). 권장 2·3의 코드 변경(`callInfo`, `allowOtherScope`)에서 새로 깨진 불변 조건은 찾지 못했어요(실행).

C-A6과 따로, **C-H1에 문서 필수 1개**가 있어요. `0dc8493`이 README에 넣은 rc4 Preview 숫자가 C-H1 대조표에 없어요. 숫자 자체는 로그와 같아요(실행). 코드와 무관하고 표 두 줄로 닫혀요.

## 직접 돌린 것

| 무엇 | 명령 | 결과 |
|---|---|---|
| C-A1 | `npm test` (0dc8493) | 종료 코드 0, `ok` 139줄, `not ok` 0줄. `npm-test-F5.txt`와 같은 개수 |
| C-A1 둘째 | `FC_RUNS=30000 FC_ONLY=model node test/invariants.prop.ts` | 종료 코드 0, 30000개 통과(26.9초). `upgrade` 2, `upgrade:blocked` 3 |
| C-A3 | `node test/mutants.ts --ref HEAD` | 기준선 통과, 12/12, 덤 21/21(X19 `.catch` 되살림, X20 `callInfo` 던짐, X21 `allowOtherScope` 뺌 포함), 되돌린 뒤 모두 통과, 종료 코드 0 |
| rc4 탐침 다시 | `/tmp/f4probe/p1.ts`, `p9.ts` (현재 `src`) | 아래 절마다 |
| 새 탐침 | `/tmp/f5probe/q1.ts` | 아래 절마다 |
| rc4 Preview 기록 다시 셈 | `preview-rc4-cuts.jsonl`(13줄), `preview-rc4-lost.jsonl`(2줄) | 아래 C-V3 |

돌리지 않은 것: 브라우저 시험, devnet 5경우, 2프로세스 시험, 인덱서 실망 시험, Preview 끊김 시험. 이들은 F5 로그의 표본 줄만 읽었어요.

## 필수 1(rc4)이 닫혔는지

`src/guard.ts:269`에서 `.catch(() => null)`이 빠졌어요. 같은 탐침을 현재 코드에 돌린 결과예요(실행).

- P3(옛 키에 읽을 수 없는 항목): `scope` 호출이 `JournalUnreadableError`로 막혀요. 저장소 `{ votes: 0 }` 그대로, 전송 0. rc4에서는 호출이 나가 저장됐어요.
- P3b(옛 키 `get`이 `EIO`): `scope` 호출이 `EIO`로 막혀요. 일지에는 옛 항목 하나만 남고, 읽기가 되면 `reconcile`이 `stored`로 정리해요.
- 시험: `settle.unit.ts`의 두 경우(읽을 수 없는 항목, `EIO`)가 전송 0·예약 0을 확인하고, X19가 옛 식을 잡아요(`settle.unit.ts`와 모델 둘 다).
- 문서: INVARIANTS I6(`:116`)이 닫힌 실패를 적었고 코드와 같아요.

## 권장 8개의 반영

| # | 내용 | 결과 |
|---|---|---|
| 1 | `scope` 전제를 문서로 | 반영. I6·I27 남은 틈 ②에 양방향 전제와 코드로 막지 않은 이유가 있어요(읽음). 동작은 그대로예요: P1·P2에서 둘째 호출이 여전히 나가요(실행). 문서와 같아요 |
| 2 | `callInfo`가 던지지 않게 | 반영. 아래 절 |
| 3 | 다른 계정 항목의 `force` | 반영. 아래 절 |
| 4 | I5 "형식" | 반영(`INVARIANTS.md:109`, 읽음) |
| 5 | `docs/DEMO.md:16` | 반영("가장 그럴듯한 원인 … 따로 증명하지 않았어요", 읽음) |
| 6 | README의 `segments: null`·옛 인덱서 | 반영(`README.md:252`, 읽음) |
| 7 | Preview 증거를 rc4로 | 반영. 인덱서 100회 로그(`indexer-live-F5.txt`, 읽음), 끊김 재시험(`RESULT-rc4.md`, 다시 셈) |
| 8 | 모델에 올림 경우 | 반영. 고정 시나리오 2개가 `upgrade`·`failGet` 단계를 써요. 무작위 생성기는 이 두 단계를 만들지 않아요(30000개에서 `upgrade` 2번, 권장 3) |

### `allowOtherScope` 좁힘 (실행, `q1.ts` Q1–Q3)

B의 guard가 A의 항목을 지우려는 다섯 경우 모두에서 B의 저장소 접근은 0건, A의 저장소는 그대로였어요.

| A의 항목 | `allowOtherScope`만 | `force` + `allowOtherScope: 1` | `force` + `reason` + `allowOtherScope: true` |
|---|---|---|---|
| 멀쩡함, 같은 망 | 거부 | 거부 | 거부("use reconcile() or resolve()"), 체인 조회 0 |
| 손상(TTL), 착지함 | 거부 | 거부 | 거부("landed … use resolve()") |
| 손상(TTL), 체인에 없음 | 거부 | 거부 | 지움(`force-discard`, 이벤트 1) |
| 손상(TTL), 체인 못 물음 | 거부 | 거부 | 거부, 아무것도 안 바뀜 |
| 멀쩡함, 다른 망 | 거부 | 거부 | 지움(`discard`, 이벤트 1) |

- `scope` 없는 guard도 `scope` 있는 항목에는 같은 규칙이에요(`force`만으로 거부).
- 자기 계정의 멀쩡한 항목에는 `allowOtherScope`가 아무 효과도 없어요(거부 그대로).
- 예전에 `force`만으로 되던 경로는 이제 전부 거부라서 좁아지기만 했어요. I1(착지한 거래 안 버림)·I21 규칙은 그 뒤에 그대로 적용돼요.

### `callInfo` (실행, `p1.ts` P5 · `q1.ts` Q4)

- rc4에서 틀리게 알리던 세 꼴(`segments: [null]`, `calls: [{ kind }]`, `segments: 'zzz'`): 이제 `callTx`가 정상으로 돌아오고 `reconcile`도 `stored`예요. 저장·일지 삭제와 알림이 맞아요.
- 접근하면 던지는 `Proxy` 원소: `stored`, 세부 정보는 빠져요.
- `p9.ts`의 인덱서 답 12가지: 결과가 rc4 때와 같아요(`indexerChain`은 바뀌지 않았어요).
- `callInfo`는 저장과 일지 삭제가 끝난 뒤 `detail` 글자에만 쓰여요(`guard.ts:227-228`, 읽음). 판정에는 닿지 않아요.
- 남은 것 둘(권장 2): 개수 제한이 없어서 직접 만든 `ChainReader`가 구간 5000개를 주면 `detail`이 43,934자, 호출 5000개면 30,041자가 돼요. 16자 이하 주소는 줄바꿈·제어 문자가 그대로 들어가요(`"a\nb\u001b[31m"`). 둘 다 상태는 맞고 `indexerChain` 기본 경로에서는 인덱서가 그런 답을 줘야만 생겨요.

## C-V3: rc4 Preview 결과가 rc5를 덮는지

- **"rc5는 `decide`·인덱서 조회를 안 바꿨다"는 맞아요**(실행): `git diff 97965a6 695617b -- src`는 `src/guard.ts`뿐이고, `src/core/decide.ts`·`src/chain/indexer.ts`·`bin`은 차이가 없어요.
- `guard.ts`에서 바뀐 세 곳 중 Preview 시험 경로(`scope` 없음)에 걸리는 것은 `callInfo`뿐이에요. 올림 검사는 `scope`를 줄 때만, `allowOtherScope`는 다른 계정 항목의 `discard`에만 돌아요(읽음). `callInfo`는 `detail` 글자만 만들고, 기록에 남은 꼴(`calls d595ec34b002…:use`)은 rc5에서도 같은 글자가 나와요(추론: 같은 꼴의 입력을 P5에서 돌려 확인했고, Preview에 rc5로 다시 돌리지는 않았어요).
- 기록을 다시 셌어요(실행): 15줄. 지갑에 넘긴 뒤 끊김 5/5 `stored`, 무작위 시점 5회 중 끊김 2회 `stored`·안 끊긴 3회 정상 저장, 인덱서 끊김 3/3 `stored`, 노드에 안 감 2/2 `pending` 9번 뒤 `dropped`. 끊긴 12회의 인덱서 없는 첫 시도는 12/12 `offline`, `before`=`after`. `after`=`seq` 15/15, `ff` 15줄 모두 `null`. `RESULT-rc4.md`·README `:360`·CRITERIA-EVIDENCE `:47`의 숫자와 같아요.
- 한계 둘. 기록 줄에 판 번호나 커밋이 없어요. rc4 이상이라는 것은 `detail`의 `[indexer: calls …]`(rc4에서 생긴 글자)로만 알 수 있어요. 시험 장치(`trials-v010.ts`, `rolling-v010.ts`)는 이 가지에 없고 `e5b2852`는 이 저장소 사본에 없어서 읽지 못했어요.

판단: rc4 결과로 C-V3을 두는 것은 근거가 있어요.

## 기준 표본 확인

| 기준 | 본 것 | 결과 |
|---|---|---|
| C-A1 | 실행 | 맞음(139줄, 30000개). 근거 줄 `npm-test-F5.txt:2`도 같음 |
| C-A2 | `grep -c "지켜지지 않음"` = 0, 대응표 27줄(실행) | 맞음. F4가 짚은 I6 문장과 코드의 어긋남은 닫혔어요. `guard.ts` 줄 번호 인용은 옛 것(권장 1) |
| C-A3 | 실행 | 맞음(12/12, 21/21). `mutants-F5.txt:105-106`도 같음 |
| C-V3 | 기록 다시 셈(실행), 코드 차이(실행) | 맞음. 위 절 |
| C-H1 | 대조표에서 README `:360` 줄을 찾음(읽음) | **어긋남.** 아래 필수 |

## 필수 (C-H1, 문서 1개. 코드 필수는 0개)

1. **`docs/CRITERIA-EVIDENCE.md:79` — 대조표가 README `:360`의 rc4 Preview 숫자를 안 덮어요.**
   - 왜: C-H1은 README의 모든 숫자에 근거 파일과 줄이 있는 대조표를 요구해요(`COMPLETION-CRITERIA.md:73`). `0dc8493`이 README `:360`에 "끊김 12회, stored 10·dropped 2, FailFallible 0, 15/15"를 더했는데 표의 그 줄은 `cd83ca5` 숫자와 `RESULT.md`만 적고 "맞음"이에요. C-H1 줄(`:39`)은 아직 "rc4/rc5 끊김 재시험 대기"라고 적어서 `:47`·`COMPLETION-CRITERIA.md:157`과도 어긋나요.
   - 고침: `:79`에 rc4 숫자와 근거(`test/logs/v010/RESULT-rc4.md:4`, `:9-13`, `:15-16`)를 더해요. `:39`의 "재시험 대기"를 "rc4 재시험 `RESULT-rc4.md` 반영"으로 바꿔요. 숫자는 로그와 같으니 표만 고치면 돼요.

## 권장

1. **INVARIANTS의 `guard.ts` 줄 번호**: I27 "지키는 곳"(`INVARIANTS.md:299`)의 `:193-206`, `:253-258`, `:394`, `:440`은 rc4 줄이에요. 지금은 `:204`, `:264-271`, `:407`, `:455`예요. `:346`의 `src/guard.ts:209`도 `:220`이에요.
2. **`callInfo`에 상한**(`src/guard.ts:191-194`): 구간·호출을 앞 몇 개(예: 16개)만 싣고 나머지는 "+N"으로, 주소·진입점에서 제어 문자를 빼요. `detail`은 이벤트와 오류 글자로 나가요.
3. **모델의 무작위 생성기에 `upgrade`·`failGet` 단계**: 지금은 고정 시나리오 2개에서만 돌아요. 섞인 순서(올림 뒤 계정 전환, 읽기 실패 중 `reconcile`)는 무작위로 안 나와요.
4. **Preview 기록에 판 표시**: 다음에 돌릴 때 jsonl 줄이나 `RESULT` 머리에 `package.json` 판과 커밋을 적고, 시험 장치를 이 가지에도 두거나 `RESULT-rc4.md`에 가지 이름과 커밋을 적어요.
