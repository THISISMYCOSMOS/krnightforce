# call-guard 최종 검토 (T14, C-A6)

- 검토자: Fable(독립 검토, 앞선 검토의 결론은 쓰지 않음). 2026-12-20.
- 본 커밋: F = `f227fd1`(가지 `claude/project-thread-m2hx9r`, 작업 트리 깨끗함). `src/`는 `f878a55`·`cd83ca5`와 같아요(`git diff` 빈 출력으로 확인).
- 기준: `docs/INVARIANTS.md`(I1–I25, 조건별 검사 대응표), `docs/COMPLETION-CRITERIA.md`(27개). 점수 없음.
- 표기: **실행** = 이번 검토에서 직접 돌려 봄. **읽음** = 코드·로그를 읽어 확인. **추론** = 돌리지 않고 미루어 판단.

## 결론: 보류 (필수 2개)

판정 핵심(체인 증명 없이는 안 버림, 답 없으면 안 정함, 덮어쓰기 거부, 프로세스·탭 사이 잠금)은 코드와 시험이 문서대로 맞물려 있고, 직접 다시 돌린 시험도 모두 통과했어요. 그런데 **목록에 없는 불변 조건 하나가 실제로 깨져 있어요**(필수 1: 비공개 상태에 `Map`·`Set`·`Date`가 있으면 조용히 잃거나 망가뜨림). 그리고 C-U3의 증거가 통과 조건과 맞지 않아요(필수 2). 둘을 고치면 채택할 수 있다고 봐요. 필수 1은 `src/`를 고치므로, 규칙 3에 따라 "F에서 다시" 기준(A1, A3, A5, R1, B1, B3, U1)을 새 커밋에서 다시 돌려야 해요.

## 직접 돌린 것

| 무엇 | 명령 | 결과 |
|---|---|---|
| C-A1 | `npm test` (f227fd1) | 종료 코드 0, `ok` 111줄, `not ok` 0줄. 모델 3000개 통과. `npm-test-F.txt:3`과 같은 개수 |
| C-A5 | `node test/twoproc/twoproc.ts` | 씨앗 648940, 3경우 모두 50/50, "landed-state overwrite 0, live peer entry removed 0, landed tx dropped 0" |
| C-A3 | `node test/mutants.ts --ref HEAD` | 기준선 통과, 12/12, 덤 13/13. `mutants-F.txt:84-85`와 같음 |
| 필수 1 재현 | 검토용 스크립트(저장소 밖, 아래에 요지) | 끊김 없는 호출에서 새 상태가 저장 안 됨 / 복구 때 `Map`이 `{}`로 저장됨 |
| `hold` 한도 | 검토용 스크립트(저장소 밖) | 같은 호스트의 **살아 있는** 주인의 `hold`도 `holdStaleMs` 뒤 깨짐(권장 3) |

덧붙임: `twoproc.ts`는 기본으로 `test/logs/twoproc.txt`에 써서, 돌리면 커밋된 증거 파일이 바뀌어요. 이번에는 `git checkout`으로 되돌렸어요(권장 8).

## 필수

### 필수 1. `Map`·`Set`·`Date`(그 밖의 클래스 인스턴스)가 든 비공개 상태를 조용히 잃거나 망가뜨려요 (실행)

- **자리:** `src/core/codec.ts:11-18`(`encode`), `src/core/hash.ts:43`(`stateHash`), `src/guard.ts:230-233`(후보 상태를 일지에 적기 전에 아무 검사 없음), `src/guard.ts:169, 175`와 `:352`(I2·I5 검사가 이 해시에 기댐).
- **무엇:** `encode`는 `bigint`와 `Uint8Array`만 따로 적고 나머지는 `JSON.stringify`에 맡겨요. 그래서 `Map`·`Set`·`Date`는 내용과 상관없이 `{}`가 돼요(대체 함수가 `this[k]`의 원래 값을 돌려줘서 `Date.toJSON`도 안 불려요). `NaN`·`Infinity`는 `null`이 돼요. 실행 결과: `stateHash(new Map([[1,2]])) === stateHash(new Map())`, `stateHash({d:new Date(1)}) === stateHash({d:new Date(2)})`.
- **결과 두 가지(둘 다 재현):**
  1. **끊김이 없어도 잃어요.** 상태가 `{ votes: Map }`이고 호출이 `Map` 안만 바꾸면 `prevHash === nextHash`예요. 착지 뒤 `decide`가 "already saved"(`decide.ts:71`)를 골라 저장 없이 일지를 지우고, `callTx`는 `SucceedEntirely`를 돌려줘요. 재현 출력: `settled detail: landed in block 7; already saved | stored votes size: 0 (expected 1)`.
  2. **복구가 상태를 망가뜨려요.** 다른 칸도 같이 바뀌는 상태(`{ votes: Map, n }`)에서 제출 뒤 끊기면, `reconcile`이 일지에서 되읽은 값(`votes: {}`)을 저장해요. 재현 출력: `reconcile: stored: landed in block 9; saved` → 저장된 상태 `{ votes: {}, n: 2 }`, `votes instanceof Map`은 `false`. I5의 다시 읽기 검사도 같은 해시를 써서 통과해요.
- **왜 불변 조건·기준 위반인가:** I5·I8이 지키려는 "착지한 거래의 새 상태가 기기에 있다"가 깨지는데, 런타임 검사·속성·모델·두 프로세스 시험 어디에도 안 걸려요(시험의 상태가 모두 숫자·`bigint`·바이트·문자열이에요). README의 중심 주장(잃음·잘못 저장 0)과 COMPLETION-CRITERIA 0절의 "끝났다"에 어긋나요. 문서 어디에도 "쓸 수 있는 값의 종류"가 없어요(`grep`으로 확인). midnight-js의 Level 비공개 상태 공급자는 superjson을 쓰므로(`node_modules/.../midnight-js-level-private-state-provider/package.json:39`) 이런 값이 든 상태는 SDK에서 정상이에요. 실제 DApp에서 얼마나 흔한지는 **추론**(조사 안 함)이지만, 조용한 손실이라 빈도와 상관없이 막아야 해요.
- **빠진 불변 조건(새로 적을 것, 가칭 I26):** "일지에 적는 후보 상태 `x`에 대해 `decode(encode(x))`는 `x`와 같은 값이고, 지원하는 값 범위에서 `stateHash(x) = stateHash(y) ⇒ x = y`. 범위 밖의 값이 든 상태로는 보내지 않아요."
- **고치는 법(작은 쪽, 닫힌 실패):**
  1. `src/core/codec.ts`에 `assertJournalable(value)`를 더해요. 허용: `null`, 불리언, 문자열, 유한한 수, `bigint`, `Uint8Array`, 배열(빈 칸 없음), 원형이 `Object.prototype`/`null`인 객체(단 열쇠가 `$b`나 `$u` 하나뿐인 객체는 거부: `decode`가 `bigint`·바이트로 바꿔 버려요). 그 밖(`Map`, `Set`, `Date`, 다른 TypedArray, 클래스 인스턴스, 함수, `NaN`·`Infinity`)은 경로를 담아 던져요.
  2. `src/guard.ts:230-233`에서 `prev`와 `next`에 부르고, 그 뒤에 `built`를 적어요. 던지면 제출 전이라 항목이 지워지고 아무것도 안 나가요(`:270`). `resolve(key, { set })`의 값(`:348`)과 `settle`의 저장 상태 읽기(`:169`, 범위 밖이면 `conflict`로)에도 써요.
  3. 시험: unit(범위 밖 상태 → 보내지 않음, 일지 0건, 노드 호출 0회), prop(지원 범위의 무작위 값에서 왕복이 같고 해시가 같으면 값이 같음), 변이 1개(검사를 빼면 잡히는지). INVARIANTS.md 목록·대응표, README "쓰는 법" 전제와 한계, `docs/JOURNAL-FORMAT.md`에 값의 범위를 적어요.
  - 큰 쪽 대안: 코덱에 `Map`·`Set`·`Date` 표지를 더하고 열쇠 순서를 정렬해요. 일지 형식이 바뀌니 이번 판에는 권하지 않아요.

### 필수 2. C-U3의 증거가 통과 조건("README와 꾸러미만 받고")과 맞지 않아요 (읽음)

- **자리:** `test/logs/virtual-user-3.md:4-5, 11`, `test/vote.ts:26, 95-120`, `README.md:296`(한계 8), `docs/CRITERIA-EVIDENCE.md` C-U3 줄.
- **무엇:** 가상 사용자 3은 `test/vote.ts`를 받아 "기존 call-guard 사용부를 걷어 내" 평범한 SDK 꼴로 되돌린 뒤 다시 끼웠어요(로그 11줄). 그 파일에는 `createCallGuard`·`FileJournalStore`·`guard.callTx`·`reconcile`과 끊는 장치(`CUT`)가 이미 다 들어 있어요. 답이 든 파일을 본 뒤 한 일이라 "README만 보고 끼울 수 있음"의 근거로는 약해요. 로그는 이 사실을 숨기지 않았지만, README 한계 8과 증거 표는 "README와 꾸러미만 보고"라고 적어요.
- **고치는 법(둘 중 하나):** (가) 새 맥락의 가상 사용자에게 call-guard가 **없는** 투표 DApp(C-U2에서 쓴 `adopt`의 기준 커밋 같은 것)을 주고 다시 해요. (나) 다시 못 하면 C-U3를 "열림"으로 돌리고 README 한계 8에 "끼워진 예시 파일을 본 뒤였다"를 적은 다음, 기준을 낮출지는 사용자에게 물어요(규칙 2).

## 권장 (중요한 순)

1. **확정(finality) 전제를 INVARIANTS.md와 README 한계에 올려요.** `DESIGN.md:80`만 "인덱서가 확정 전 블록을 보여 주고 되돌려지면 `stored`가 될 수 있다"고 적고, 검토 기준인 INVARIANTS.md(I1·I8)와 README 한계에는 없어요. Midnight 인덱서는 확정된 블록만 넣는다고 알고 있지만 이번에 확인하지는 않았어요(**추론**). 전제로 적고, 확인한 근거(인덱서 문서나 코드 위치)를 붙이면 돼요.
2. **판 이름을 하나로.** `package.json`·README 제목·꾸러미 파일 이름은 `0.1.0-rc1`인데, INVARIANTS.md와 `src/journal/file.ts:48`은 "0.1.0-rc1의 구멍"을 F에서 고쳤다고 적어요. 고치기 전 꾸러미와 고친 꾸러미가 같은 이름이에요. 채택 때 `0.1.0`(또는 `rc2`)으로 올려요.
3. **`hold`는 주인이 살아 있어도 `holdStaleMs`(30분) 뒤 깨져요**(`src/journal/file.ts:230`이 주인 확인보다 먼저; 실행으로 확인). INVARIANTS.md I18·I2 ③, DESIGN.md, README는 "다른 호스트"의 한도로만 적어요. 문서를 고치고, `waitMs ≥ holdStaleMs`를 거부하거나 `hold` 시각을 주기적으로 새로 적는 쪽을 권해요. 지금 기본값(기다림 120초)에서는 증명이 30분 넘게 멈출 때만 닿고, 그때도 제출 전이면 `put`의 id 검사가 막아요(**추론**).
4. **빌드·증명에 시간 제한이 없어요.** `createUnprovenCallTx`나 증명이 멈추면 같은 프로세스에서 그 키는 `HELD`에 남아 재시작 전까지 `PendingCallError`예요(**추론**). 안전 문제는 아니지만 README 한계에 한 줄 필요해요.
5. **해시를 열쇠 순서와 무관하게.** `stateHash({a:1,b:2}) ≠ stateHash({b:2,a:1})`(실행). 열쇠 순서를 바꿔 돌려주는 저장소에서는 복구가 전부 `conflict`가 돼요(안전한 쪽이지만 착지한 상태가 사람 손을 기다림). 필수 1을 고칠 때 정렬을 같이 넣으면 돼요.
6. **CRITERIA-EVIDENCE.md 머리말**이 아직 "F: 아직 커밋 전", "본 커밋 작업트리(f878a55+)"예요. 3절 규칙대로 F 해시를 적어요. `INVARIANTS.md` 대응표 I16 줄("IndexedDB 쪽은 코드 읽기")과 `:330`도 C-B3 로그가 생긴 지금은 옛 문장이에요.
7. **일지 파일을 읽을 때 `entry.key`가 파일 이름과 같은지 확인**(`src/journal/file.ts:142-148`). 지금은 다른 키의 암호문을 옮겨 놓아도 그대로 읽어요. 폴더에 쓸 수 있는 공격자 전제라 낮은 순위예요(**추론**).
8. **`twoproc.ts`의 기본 로그 경로**를 임시 폴더로(지금은 다시 돌리면 커밋된 `test/logs/twoproc.txt`를 덮어써요).
9. **C-V1·C-V2의 근거는 0.1.0 이전 판**이고 회차 기록(jsonl)은 저장소 밖이에요. README가 그대로 밝히고 있어 과장은 아니에요. 0.1.0 판의 공개망 근거는 C-V3(`test/logs/v010/`)뿐이라는 점만 발표 때 섞지 않으면 돼요. C-O1은 제출이 12/22를 넘기면 다시 확인해야 해요.

## 불변 조건별 확인

"대응표가 말한 검사가 실제로 있고 도는가"를 봤어요. 시험 이름은 이번 `npm test` 출력에서 확인했어요.

| ID | 코드가 지키나 | 검사가 있나 | 메모 |
|---|---|---|---|
| I1 | 예 (`decide.ts:64-78`, `indexer.ts` R1→R2) | prop·reg·unit·runtime·model, 변이 M1·M2·X9 잡힘(실행) | 확정 전제는 문서에 빠짐(권장 1). 부하 분산기 틈은 README에 있음 |
| I2 | 예 (`decide.ts:71-73`, `checkDecision`) | prop·runtime·model·2proc(실행) | **해시가 구별 못 하는 값에서는 뜻이 없어요(필수 1)** |
| I3·I4 | 예 (`guard.ts:251-252`, `checkSubmittable`) | runtime·unit·model | 전원 차단은 README 한계 7 |
| I5 | 예 (`guard.ts:175, 352`) | runtime·reg·unit·model | **같은 해시에 기대서 필수 1을 못 봐요** |
| I6·I9 | 예 (`file.ts` `link()`·작업 잠금, IndexedDB 한 트랜잭션) | unit·2proc·repro(실행), 변이 X10–X12 잡힘 | 3자 경합 등은 README에 있음 |
| I7·I8 | 예 (`decide.ts:57`, `look()`) | prop·runtime·model, 변이 M4·M5 잡힘 | I8의 상태 수준 문장도 필수 1의 영향 |
| I10–I13 | 예 | unit·runtime·reg·model | — |
| I14 | 예 (R2의 제네시스, 캐시 없음) | prop·reg·unit·model, 실제 두 망 로그 | — |
| I15·I17 | 예 | prop | — |
| I16 | 예 (AES-256-GCM, 파일 이름은 해시) | unit + C-B3 실제 Chromium 로그 | 대응표 문장이 옛것(권장 6) |
| I18 | 예 (`HELD` + `hold` + Web Locks) | reg·unit·model·2proc(실행), 변이 X13 잡힘 | 살아 있는 주인의 30분 한도가 문서에 빠짐(권장 3) |
| I19–I25 | 예 | 대응표대로 있음 | I20·I22의 틈은 README에 있음 |

시간 원천: 버리는 판정은 체인 시간만 써요(`decide.ts:62-63`). 기기 시계는 제출 전 주인 판정(`owner.ts:13`), 잠금 한도(`file.ts:229-231`), 곁 검사에만 쓰여요. 평문: 오류·사건·`pending()`·`doctor`는 `EntryInfo`만 내보내고, 임시 파일도 암호문이에요.

## 기준 증거 표본 확인 (11개)

| ID | 통과 조건과 증거가 맞나 | 근거 |
|---|---|---|
| C-A1 | 맞음 | 직접 실행 111/0. 모델 30000개는 로그(`npm-test-F.txt:131`)로만 확인 |
| C-A2 | 조건 문구로는 맞음 | `grep -c "지켜지지 않음"` 0, 대응표 I1–I25 있음, 남은 틈이 README 299행 이후에 있음. 다만 목록 자체에 필수 1의 조건이 빠져 있음 |
| C-A3 | 맞음 | 직접 실행 12/12 + 13/13 |
| C-A5 | 맞음 | 직접 실행 3경우 50/50, 로그 `twoproc-F.txt:21-26`. 자기 점검 로그(`twoproc-selfcheck.txt`)로 감지기가 실제로 잡는 것도 확인 |
| C-B2 | 맞음 | `browser-devnet-F.txt:10-21`: 크래시 뒤 `stored`와 공개 집계, 증명 전 끊김 `dropped`, 끊김 없음 정상(3/3, 전체 11/11) |
| C-U2 | 맞음 | `adopt-diff-F.txt:21-23` numstat 15/3, 1/0 = README 189·345행 |
| C-U3 | **안 맞음** | 필수 2 |
| C-H1 | 맞음(표본 14줄) | 21.5초, 12/12·13/13, 111/0, 12/12, 6/6, 7/7, 제네시스 두 값, 15/3, 115.4초, 찬3 반1, 3군 표 칸들: 어긋남 0 |
| C-H3 | 맞음 | grep 0건, "탭이 닫혀도" 0건, #807 소개 문구 README 14행 |
| C-V2 | 맞음 | `3arm-RESULT.md:11-12, 19`: 직접 일지 A·B 12/12 분실 |
| C-V3 | 맞음 | `v010/RESULT.md`와 jsonl 두 파일: 끊김 13(11 + 노드에 안 간 2), `stored` 11·`dropped` 2, 15/15 일치. 돌린 판 `cd83ca5`의 `src/`는 F와 같음 |

README 과장 여부: 숫자·한계는 로그와 맞고, 옛 판으로 돌린 시험은 옛 판이라고 적혀 있어요. 맞지 않는 곳은 한계 8(필수 2)과, 값의 종류 제한이 빠진 것(필수 1)이에요.

## 지금 상태

27개 중 25개 통과. 열림: C-A6(이 검토, 보류), C-U3(필수 2). 필수 1을 고친 커밋에서 A1·A3·A5·R1·B1·B3·U1을 다시 돌려야 해요.
