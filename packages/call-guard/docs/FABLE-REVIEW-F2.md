# call-guard 재검토 F2 (T14, C-A6)

- 검토자: Fable(독립 검토). 2026-12-20.
- 본 커밋: `e843dad`(0.1.0-rc2, 가지 `claude/project-thread-m2hx9r`, 작업 트리 깨끗함). 앞선 검토는 `docs/FABLE-REVIEW-F.md`(`f227fd1`, 보류, 필수 2개).
- 기준: `docs/INVARIANTS.md`(I1–I26, 대응표), `docs/COMPLETION-CRITERIA.md`(27개). 점수 없음.
- 표기: **실행** = 이번에 직접 돌림. **읽음** = 코드·로그를 읽음. **추론** = 돌리지 않고 미루어 판단.
- 검토용 스크립트와 출력은 저장소 밖 `/tmp/f2r/`에만 있어요. 저장소에서는 이 파일만 새로 썼어요.

## 결론: 채택 (필수 0개)

앞선 필수 2개가 둘 다 닫혔어요. 새 코드(값 범위 검사, 정규 해시, `settle`의 범위 밖 처리, `hold` 새로 적기, 파일 이름·키 대조)에서 I1–I26을 깨는 곳은 찾지 못했어요. 찾은 문제는 모두 안전한 쪽(아무것도 안 보냄, `conflict`, 잘못된 경보)이거나 드문 설정이라 권장으로 뒀어요. 그중 권장 1(rc1 일지 항목에 `resolve('store')`를 하면 거짓 I5 오류)은 한 줄 수정이라 발표 전에 고치기를 권해요.

## 직접 돌린 것

| 무엇 | 명령 | 결과 |
|---|---|---|
| C-A1 | `npm test` (e843dad) | 종료 코드 0, `ok` 122줄, `not ok` 0줄, 14.7초. `npm-test-F2.txt:3`과 같은 개수. 모델은 3000개(30000개는 로그로만 확인) |
| C-A3 | `node test/mutants.ts --ref HEAD` | 기준선 통과, 12/12, 덤 15/15. X14·X15를 `journalable.unit.ts`가 잡음, M5는 대체 패치 자리로 적용됨 |
| C-A5 | `LOG=/tmp/... node test/twoproc/twoproc.ts` | 씨앗 42933, 3경우 모두 50/50, "landed-state overwrite 0, live peer entry removed 0, landed tx dropped 0". 기본 로그가 임시 폴더로 가서 `git status`가 깨끗하게 남음(앞선 권장 8 닫힘) |
| 필수 1 재현 시도 | `/tmp/f2r/probe1.ts` | 아래 "필수 1" |
| 공식 공급자 왕복 | Level 비공개 상태 공급자 6.0.0에 11가지 상태를 넣고 꺼내 `assertJournalable`에 넣음 | 아래 "실제 SDK 상태" |
| `hold` 새로 적기 | `/tmp/f2r/probe2.ts` | 아래 "`hold`" |
| 해시 비용 | `/tmp/f2r/probe1.ts`, `probe3.ts` | 아래 "성능" |
| F2 로그와 커밋의 코드가 같은가 | e843dad를 임시 폴더에서 빌드해 12:14의 rc2 꾸러미(`sha256 7fd9ee8d…cf56`)의 `dist/`와 `diff -r` | 주석 2줄(`file.js:12-13`)만 다름. 동작 코드는 같음 |

## 앞선 필수 2개

### 필수 1 (Map·Set·Date를 조용히 잃음): 닫힘 (실행)

- 호출이 `Map` 안만 바꾸는 경우(앞선 재현 1): 저장 상태에 `Map`이 있으면 빌드 전에 `JournalValueError`(`stored private state.votes`), 노드 호출 0, 일지 0.
- 후보 상태에 `Set`·`Date`·클래스 인스턴스·`NaN`·`Infinity`·`-0`·`Buffer`·`undefined` 칸·`Uint16Array`·함수를 하나씩 넣음: 10가지 모두 경로가 든 `JournalValueError`, 노드 호출 합계 0, 일지 0. 바로 뒤 평범한 객체 호출은 `SucceedEntirely`로 저장됨(자리가 풀림).
- 제출 뒤 끊기고 그 사이 저장 상태가 `Map`으로 바뀐 경우(앞선 재현 2의 변형): `reconcile`이 `conflict`("holds a Map at stored private state.votes … not overwritten, entry kept"), 저장소의 객체가 그대로, 항목 남음.
- 열쇠 순서: 저장 상태가 바탕과 같은 값인데 열쇠 순서만 다르면 `stored`(앞선 권장 5 닫힘). `1`·`1n`·`"1"`, `{a:null}`·`{}`, 짝 없는 대리 문자 둘은 해시가 서로 달라요.
- 코드 읽기: `stateHash`를 부르는 곳은 `guard.ts:178`(범위 검사 뒤), `:188`·`:370`(방금 쓴 범위 안 값을 다시 읽음), `:250`(검사 뒤), `:367`뿐이에요. 검사 없이 해시에 기대는 길은 없어요. 변이 X14·X15가 이 검사를 빼면 시험이 실패해요(실행).
- INVARIANTS.md I26(`:277-290`)과 대응표(`:325`), README 전제(`:143`)·한계 10, JOURNAL-FORMAT(`:87-88`)이 코드와 맞아요.

### 필수 2 (C-U3 증거): 닫힘 (읽음, 일부 실행)

- 통과 조건(COMPLETION-CRITERIA.md:58)과 `test/logs/virtual-user-4.md`를 맞춰 봤어요. 받은 것이 README·꾸러미·기준 투표 DApp이고, 도움 0회, 차단 0, "제출 직후 kill → 다시 실행 → `reconcile: stored (landed in block 1057; saved)`", 공개 단계 `yes=1`이 로그에 있어요.
- 남아 있는 `/tmp/cu4`를 직접 확인했어요(실행): `base/vote.ts`에 `guard`·`journal` 글자가 0건이고 call-guard 코드가 없어요. `app`의 `git diff --stat`은 로그와 같은 +16/−2이고, 바뀐 내용(가져오기 1줄, `createCallGuard` 1줄, `reconcile` 1줄, `commit` 감싸기, 끊는 장치 1줄, `ttlSeconds`)도 로그의 설명과 같아요. 설치된 꾸러미는 `0.1.0-rc1` 이름이고 `assertJournalable`이 없는 F2 이전 판이에요. 증거 표(CRITERIA-EVIDENCE.md:31)와 README 한계 8이 이것을 그대로 적고 있어요.
- 확인할 수 없는 것: "새 맥락의 Sonnet", "도움 0회", "`src/`를 읽지 않음"은 로그의 자기 기록이에요.
- 남은 약점 두 가지는 권장 5에 적었어요(기준 파일 머리 주석의 힌트, rc2 README로는 다시 하지 않음). 통과 조건을 뒤집을 정도는 아니에요.

## 새 코드 검토

### rc1 일지에서 올리기 (실행)

rc1 방식 해시(열쇠 순서 그대로)를 가진 `submitted` 항목을 투표 DApp 꼴 상태(`secretKey`, `voterState`, `vote`: 정렬 순서가 아님)로 만들어 rc2로 돌렸어요.

- `reconcile` → `conflict`(저장 상태가 바탕이든 후보든). 아무것도 안 쓰고 항목이 남아요. 옛 해시와 새 해시가 우연히 같아지려면 정규 문자열이 같아야 하니, 잘못 `stored`·"already saved"로 가는 길은 없어요(추론). INVARIANTS.md:289, README 한계 10, DESIGN.md:137이 이 `conflict`를 적어 두었어요.
- **문서에 없는 것:** 그 항목에 `resolve(key, 'store')`를 하면 후보 상태를 **실제로 저장한 뒤** `InvariantError: I5 violated: resolve: private state not saved, journal entry kept … please report this`를 던져요. 저장은 됐는데 안 됐다고 말하고, 항목이 남아 다음 `reconcile`도 `conflict`예요. `resolve(key, 'drop')`을 한 번 더 해야 항목이 없어져요. 잃는 것은 없지만 문서가 안내한 길("`resolve()`로 정함")이 거짓 경보를 내요. → 권장 1.

### `hold` 새로 적기 (실행)

- `holdStaleMs` 300ms로 1초 쥐고 있으면 파일 내용이 바뀌고 다른 저장소 객체는 `null`을 받아요. 놓으면 폴더에 `salt`만 남고(임시 파일 잔해 없음) 내용이 더 바뀌지 않아요. 타이머는 `unref`라 `hold`를 안 놓은 프로세스도 스스로 끝나요.
- 끝나지 않는 호출은 프로세스가 사는 동안 `hold`를 계속 쥐어요. README 한계 12가 이것을 적고 있고, 살아 있는 주인의 잠금을 깨는 것보다 안전한 쪽이에요.
- `hold`를 빼앗긴 뒤(파일이 남의 것으로 바뀜): 새로 적기와 놓기가 남의 파일을 건드리지 않아요. 다만 빼앗긴 쪽은 그 사실을 모르고 계속해요(rc1과 같음, README:310 "겹칠 수 있어요"에 있음). → 권장 3.
- **`holdStaleMs`가 `Infinity`, `NaN`, 또는 약 74.5일(3 × 2³¹ms) 이상이면** `setInterval` 간격이 1ms가 돼서 `hold` 파일을 호출 내내 초당 수백 번 다시 써요(300ms 동안 5ms 표본으로 58–59번 바뀜, Node가 `TimeoutOverflowWarning`을 냄). "깨지 않음"을 뜻하려고 `Infinity`를 주는 사람이 걸려요. → 권장 2.

### 실제 SDK 상태 (실행)

공식 Level 공급자(6.0.0, superjson)에 넣고 꺼낸 값:

| 상태 | 공급자가 돌려준 것 | rc2 |
|---|---|---|
| `Uint8Array`, `bigint`, 중첩 배열·객체, `null` | 그대로 | 받음 |
| `Buffer` | `Buffer` 그대로(공급자가 따로 등록한 종류) | 거부 `a Buffer` |
| `Map`, `Set`, `Date` | 그대로 | 거부 |
| `{ a: 1, v: undefined }` | `v: undefined` 그대로 | 거부 `undefined (drop the key or use null)` |
| `NaN`, `-0` | 그대로 | 거부 |

공급자는 열쇠 순서를 바꾸지 않았어요. 거부는 모두 보내기 전이고 README:143·한계 10에 있어요. 닫힌 실패로는 맞지만, `Buffer` 바이트와 `undefined` 칸은 공급자가 정확히 되살리는 값이라 쓰는 사람에게는 새 제한이에요. 실제 DApp에서 얼마나 흔한지는 조사하지 않았어요(추론). → 권장 4.

### 그 밖

- **파일 이름·키 대조**(`file.ts:153`): 정상 항목은 항상 `key`가 파일 이름이라 거부될 일이 없어요(읽음). 어긋난 파일은 `unreadable`로 나오고 `discard(key)`로 지울 수 있어요.
- **`settle`**(`guard.ts:173-185`): 범위 밖이면 `storedHash`가 어떤 해시와도 다른 표지라 `decide`가 `conflict`만 고를 수 있어요. `checkDecision`도 그대로 통과해요(시험 통과).
- **다른 realm의 값**: `vm` 컨텍스트에서 만든 객체·배열·`Uint8Array`는 거부돼요(실행). 메시지가 "is a Uint8Array … Allowed: … Uint8Array"라 헷갈려요. `structuredClone` 결과는 받아요. 예전에는 이런 `Uint8Array`가 조용히 `{"0":1,…}`로 적혔을 테니(추론) 지금이 나아요.
- **깊이**: 2만 단 중첩은 `RangeError`(보내기 전, 자리 풀림). 문제 삼지 않아요.

### 성능 (실행)

| 상태 | `assertJournalable` | `stateHash` rc2 | `stateHash` rc1 방식 |
|---|---|---|---|
| 투표 DApp 크기 | 둘 합쳐 호출당 약 0.014ms | | |
| 바이트 1MB | 0ms | 221–266ms | 239–265ms |
| 바이트 8MB | 0ms | 약 1.9초 | — |
| 열쇠 10만 개 객체 | 100–150ms | 315–392ms | 211–223ms |

정규화가 더한 비용은 바이트 위주 상태에서 0, 열쇠가 아주 많은 객체에서 약 1.5배예요. 호출 하나가 해시 4번쯤과 일지 쓰기 3번(매번 항목 전체를 다시 적음)을 하므로 1MB 상태면 이벤트 루프가 합쳐 1초 넘게 멈춰요. 이것은 rc1부터 있던 성질이고 보통의 비공개 상태(열쇠, 카운터)에서는 무시할 만해요.

## 필수

없음.

## 권장 (중요한 순)

1. **rc1 항목의 `resolve('store')`가 거짓 I5 오류를 내요** (실행). `src/guard.ts:367`. 고치는 법: `const want = stateHash(value);`로 바꿔요(`'store'`와 `{ set }` 공통). 일지에서 되읽은 후보는 I26 범위 안이라 rc2 항목에서는 `e.nextHash`와 같은 값이고(prop "I26 stateHash injective"의 마지막 단언), rc1 항목에서는 방금 쓴 값이 실제로 저장됐는지를 그대로 확인해요. 시험 하나(옛 해시를 가진 항목 → `conflict` → `resolve('store')`가 저장하고 항목을 지움)를 더하고, 안 고칠 거면 INVARIANTS.md:289와 README 한계 10에 "rc1 항목은 `resolve('store')` 뒤 오류가 나도 저장은 된 것이고 `resolve('drop')`으로 항목을 지운다"를 적어요.
2. **`holdStaleMs` 값 확인** (실행). `src/journal/file.ts:85, 199`. 생성자에서 유한한 양수가 아니면 던지고, 간격을 `Math.min(2 ** 31 - 1, Math.max(10, Math.floor(holdStaleMs / 3)))`로 묶어요.
3. **빼앗긴 `hold`를 알리기** (실행 + 추론). `src/journal/file.ts:199-213`. `refresh`가 `null`을 돌려주면 표시를 남기고, guard가 제출 직전(`guard.ts:268-269` 근처)에 그 표시를 보면 보내지 않게 해요. 그리고 `:211`의 주석("Between the read and the rename nobody breaks it")은 한도보다 오래 멈췄다 깨어난 주인에게는 참이 아니에요: 읽기와 `rename` 사이에 다른 프로세스가 깨고 새로 잡으면 그 잠금을 덮어써요(추론, 창이 아주 좁고 README:310의 "겹칠 수 있어요" 안). 주석만이라도 고쳐요.
4. **`Buffer`와 `undefined` 칸** (실행). 이번 판은 지금대로 두고, README "쓰는 법"에 "끼우기 전에 `assertJournalable(await provider.get(id))`로 한 번 확인"을 한 줄 더하면 첫 호출에서 놀라지 않아요. 다음 판에서 코덱에 표지를 더할 때는 일지 형식 판 번호를 같이 넣어요(이번 해시 변경처럼 옛 항목을 가려낼 수 있게). 다른 realm의 `Uint8Array` 거부 메시지도 그때 고쳐요.
5. **C-U3의 남은 약점** (읽음·실행). ① `/tmp/cu4/base/vote.ts:4-5` 머리 주석에 `CUT=after-submit`, `reconcile | doctor`, `--plain`이 남아 있어요(API는 없지만 힌트). ② rc2(값 범위 전제가 든 README, rc2 꾸러미)로는 다시 하지 않았어요. C-U3은 규칙 3의 "다시" 목록에 없으니 통과는 유지돼요. 시간이 되면 주석을 지운 기준 파일과 rc2로 한 번 더 해요.
6. **문서의 옛 표시** (읽음). `docs/COMPLETION-CRITERIA.md:125`의 다시 돌린 목록에 R1이 빠져 있고 `:137`은 C-R1을 `61ff2ce`·`devnet-F.txt`로 적어요. 실제로는 `devnet-F2.txt`(5/5, 찬3 반1)가 있고 CRITERIA-EVIDENCE.md는 그렇게 적고 있어요. `DESIGN.md:110-111`과 `docs/DEMO.md:52`는 F의 숫자(111, `npm-test-F.txt`)를 그대로 두었어요. 인용한 로그와는 맞지만 발표 화면에 나오는 숫자라면 122로 맞추는 편이 덜 헷갈려요.
7. **성능 한 줄** (실행). README 한계에 "해시와 일지 쓰기는 동기이고 상태 크기에 비례(1MB에 해시 한 번 약 0.25초)"를 적어요.

## 기준 표본 확인 (7개)

| ID | 통과 조건과 증거가 맞나 | 근거 |
|---|---|---|
| C-A1 | 맞음 | 직접 실행 122/0, 종료 코드 0. 모델 30000개는 `npm-test-F2.txt:138`로만 확인 |
| C-A3 | 맞음 | 직접 실행 12/12 + 15/15 = `mutants-F2.txt:90-91` |
| C-A5 | 맞음 | 직접 실행 3경우 50/50 = `twoproc-F2.txt:20-24`와 같은 꼴 |
| C-R1 | 맞음 (읽음) | `devnet-F2.txt:22-34` 5/5, `:200` "yes=3 no=1", 남은 일지 0. 머리말의 `src/guard.ts` md5 `d8c29a48…`가 e843dad의 파일과 같음(실행). devnet은 다시 돌리지 않았어요 |
| C-U1 | 맞음 (읽음 + 실행) | rc2 꾸러미의 sha256이 증거 표의 `7fd9ee8d…cf56`과 같고, 그 `dist/`가 e843dad 빌드와 주석 2줄만 다름 |
| C-U3 | 맞음 | 위 "필수 2" |
| C-H1 | 맞음 (표본 9줄) | README:341 122·30000, :342 12/12·15/15, :343 씨앗 4개 50/50, :298 +16/−2·block 1057·yes=1, :24-25 rc2 꾸러미 이름, DESIGN:110·DEMO:52는 F 로그 기준 111로 대조표(`CRITERIA-EVIDENCE.md:104, 117`)에 밝혀져 있음. 어긋남 0 |

## 지금 상태

C-A6을 채택으로 닫으면 27개 중 27개 통과예요. 권장 1·2를 고치면 `src/`가 바뀌니 규칙 3대로 A1·A3·A5·R1·B1·B3·U1을 그 커밋에서 다시 돌려야 해요. 두 수정 모두 판정 경로(`decide`, `settle`) 밖이에요.
