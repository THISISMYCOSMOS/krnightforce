# call-guard 재검토 F4 (C-A6, 0.1.0-rc4)

- 검토자: Fable(독립 검토). 2026-12-20.
- 본 커밋: `a926649`(가지 `claude/project-thread-m2hx9r`, 코드는 `97965a6`과 같음, 작업 트리 깨끗함). 앞선 검토는 `docs/FABLE-REVIEW-F2.md`(`e843dad`, rc2, 채택).
- 본 범위: `git diff e843dad 97965a6 -- src test`(rc3의 F2 권장 반영 + rc4의 Astra 분류 수정), README·DESIGN·`docs/outbound`의 21초 문구와 `FailFallible` 안내.
- 기준: `docs/INVARIANTS.md`(I1–I27, 대응표), `docs/COMPLETION-CRITERIA.md`. 점수 없음.
- 표기: **실행** = 이번에 직접 돌림. **읽음** = 코드·로그를 읽음. **추론** = 돌리지 않고 미루어 판단.
- 검토용 스크립트와 출력은 저장소 밖 `/tmp/f4probe/`, `/tmp/f4fix/`, `/tmp/f4-*.txt`에만 있어요. 저장소에서는 이 파일만 새로 썼고 커밋하지 않았어요.

## 결론: 보류 (필수 1개)

rc4의 계정 범위(I27) 설계 자체는 맞아요. 다른 계정 항목은 체인에 묻지도, 이 계정 저장소를 읽거나 쓰지도 않고, 판정·`resolve`·`discard`가 모두 막혀요(실행). 인덱서 조회 변경은 로컬 devnet과 Preview 둘 다에서 받아들여지고, 깨진 구간 정보는 판정을 바꾸지 않아요(실행). `hold` 빼앗김 검사와 `resolve`의 rc1 해시 수정도 뜻대로 돌아요(실행).

걸리는 것은 하나예요. **rc3→rc4 올림 검사가 읽기 실패를 "옛 항목 없음"으로 삼켜요**(`src/guard.ts:256`). 옛 항목을 읽지 못하면 `scope`를 준 호출이 그 옆에서 그대로 나가요. INVARIANTS I6이 rc4에서 새로 적은 문장("같은 쌍에 `scope` 없는 옛 항목이 남아 있으면 자리를 잡지 않아요")과 어긋나고, 같은 상황에서 rc3은 막았으니 뒤로 간 거예요. 조건이 좁고(올림 + 그 순간의 읽기 실패) 한 줄로 닫혀요. 닫히면 채택이에요.

## 직접 돌린 것

| 무엇 | 명령 | 결과 |
|---|---|---|
| C-A1 | `npm test` (a926649) | 종료 코드 0, `ok` 135줄, `not ok` 0줄. `npm-test-F4b.txt`와 같은 개수 |
| C-A1 둘째 | `FC_RUNS=30000 FC_ONLY=model node test/invariants.prop.ts` | 종료 코드 0, 30000개 통과(32.2초), `account` 4422, `foreign` 10623 |
| C-A3 | `node test/mutants.ts --ref HEAD` | 기준선 통과, 12/12, 덤 18/18(X16 rc1 해시, X17 `hold` 빼앗김, X18 계정 범위 포함), 종료 코드 0 |
| C-B1 | `PLAYWRIGHT_PATH=… node test/browser/run.ts` | 8/8(Chromium 1243). 7번 두 계정 → B에서 `foreign`, A에서 `stored`; 8번 `reconcile` 도중 새로고침 3번 → `stored` |
| 인덱서(Preview, 읽기 전용) | `ROUNDS=5 node test/indexer-live.ts` | 8/8. 바뀐 조회를 Preview 스키마가 받음, `observe()`가 `calls`를 실음(`set_value`), `segments`는 `null`. 100회가 아니라 5회만 돌렸어요 |
| 범위·세부 정보·`hold` 탐침 | `/tmp/f4probe/p1.ts`, `p9.ts` | 아래 절마다 |
| 필수 1 고침 확인 | `/tmp/f4fix/`(사본에 한 줄 고침) | 탐침 P3·P3b가 막힘, 사본의 행동 시험 8개 파일 모두 통과 |

돌리지 않은 것: devnet 5경우(C-R1), 2프로세스 시험, Preview 끊김 시험(C-V3). 이 셋은 로그만 읽었어요.

## 초점 1: 계정 범위(I27)

### 맞게 돌아가는 것 (실행)

- 다른 계정 항목: `settle`이 체인 조회와 저장소 읽기를 건너뛰어요(`guard.ts:193-196`). 탐침에서 B의 저장소 접근 기록은 `reconcile`·`discard`·`force` 내내 0건이었어요. `resolve`는 체인에 묻기 전에 거부(`:394`), `discard`는 거부(`:440`).
- `scope` 없는 guard도 `scope` 있는 항목은 `foreign`이고 저장소를 건드리지 않아요.
- 키: `sha256(scope \0 contract \0 psid)`. 한 계정의 키가 다른 계정의 자리를 막지 않고, 같은 계정 안에서는 예전처럼 하나만 열려요. `\0`이 든 값의 이론상 겹침은 I27 남은 틈 ③에 적혀 있고 `create`가 덮어쓰기를 막아요(읽음).
- 올림: 읽을 수 있는 옛 항목은 `scope` 호출을 `PendingCallError`로 막고, `scope` guard의 `reconcile`이 예전처럼 정리해요.
- 변이 X18, prop `I27 …`, `checkDecision`의 I27 검사, 모델의 계정 전환이 이 경로를 잡아요.

### 필수 1의 근거 (실행)

`/tmp/f4probe/p1.ts` P3·P3b, `MemoryJournalStore`:

- P3: 옛 키 자리에 읽을 수 없는 항목. `scope` 없는 guard(rc3 동작)는 `JournalUnreadableError`로 막혀요. `scope: 'acct-A'` guard는 **호출이 나가고 `SucceedEntirely`로 저장**돼요.
- P3b: 옛 키에 착지했지만 저장 안 된 `submitted` 항목이 있고, 그 순간 `journal.get`이 `EIO`를 던짐. `scope` 호출이 나가 저장됐고, 뒤이은 `reconcile`은 옛 항목을 `stored`("already saved")로 지웠어요. 체인에는 호출 둘이 들어갔는데 기기 상태는 한 번만 반영됐어요(두 후보가 같은 값이라 조용히 지나감; 값이 다르면 `conflict`).

파일 일지에서 읽을 수 없는 항목이 생기는 흔한 길은 비밀번호를 잘못 준 경우예요(추론: `FileJournalStore`로는 돌리지 않았고 같은 `JournalUnreadableError` 경로예요).

### 문서에 있는 한계, 다시 확인만 함 (실행)

- `scope` 없던 시절의 항목은 어느 계정의 `scope` guard든 예전처럼 정리해요. 탐침 P7: B가 A의 옛 항목을 `conflict`로 보고 `resolve('store')`로 A의 후보를 B 저장소에 넣을 수 있어요. README 한계 14와 I27 "호환"에 적혀 있어요.

### 문서에 없는 것 (권장 1)

`scope`가 다른 두 guard가 **같은 비공개 상태 저장소**를 쓰면 한 상태에 열린 호출이 둘이 돼요. rc3에서는 없던 길이에요.

- P1(`scope`를 주다가 뺌): `scope` 있는 열린 항목 옆에서 `scope` 없는 호출이 나가 저장됐고, 그 뒤 `scope` guard의 `reconcile`은 "already saved"였어요.
- P2(같은 계정에 `scope` 값이 바뀜, `id-1` → `id-2`): 똑같이 둘째 호출이 나가고 첫 항목은 `stored`로 지워졌어요.

P1은 "한 번 넘기면 계속 넘겨요"로 문서에 있지만 결과(막히지 않고 둘이 열림)는 안 적혀 있어요. P2는 I27 남은 틈 ②가 반대 방향(두 계정에 같은 값)만 적어요. 잘못 쓴 경우라 필수로 보지 않았어요.

## 초점 2: 인덱서 조회 변경

- 실제 인덱서: 로컬 devnet 4.4.101은 `indexer-live-devnet-F4.txt` 8/8(읽음), Preview는 이번에 직접 8/8(실행, 5회). 두 곳 모두 `SUCCESS` 거래에 `segments: null`을 줬어요. **실제 인덱서에서 구간 목록이 채워져 나온 것은 아직 아무도 못 봤어요**(`PARTIAL_SUCCESS`에서 나오는지는 추론도 못 함).
- 닫힌 실패: 스키마에 그 칸이 없는 인덱서, 칸 하나만 오류가 난 답(`errors` + `data`)은 둘 다 `observe()`가 던져서 `offline`이에요(실행, `p9.ts`). 안전한 쪽이지만, 옛 스키마의 인덱서에서는 rc3까지 되던 조회가 내내 `offline`이 돼요(권장 6).
- 깨진 세부 정보: `segments`가 `null`·문자열·`[null, {id:'1'}]`, `contractActions`가 객체·`[null, {address:''}, {address:5}]`인 12가지 답에서 `status`와 고른 항목은 그대로였어요. 구간이 전부 실패인데 `SUCCESS`인 답도 `SucceedEntirely`, 구간이 전부 성공인데 `PARTIAL_SUCCESS`인 답도 `FailFallible`이에요. `decide()`는 `segments`·`calls`를 읽지 않아요(읽음).
- 직접 만든 `ChainReader`가 깨진 꼴을 주면(`segments: [null]`, `calls: [{ kind }]`, `segments: 'zzz'`): 판정과 저장은 맞게 끝나는데 그 뒤 `callInfo`가 던져요(`guard.ts:181-188`, `:217`). 결과는 **저장됐고 일지도 지워졌는데** `callTx`가 `CallNotStoredError('offline', "… the journal entry is kept, run reconcile()")`를 던지고 `reconcile`도 `offline`으로 알려요(실행, P5). 상태는 맞지만 알림이 틀려요. `indexerChain`은 걸러서 주므로 기본 경로에는 없어요(권장 2).

## 초점 3: `hold` 빼앗김 검사 (rc3)

- 탐침 P10: 빌드 도중 `.hold` 파일 내용을 남의 것으로 바꾸면 `PendingCallError`("taken over … not submitted"), 노드 호출 0, 일지 0, 남의 `.hold`는 그대로예요(실행).
- 검사(`:301`)와 실제 제출 사이(일지 쓰기 한 번)의 창은 남아요. `file.ts`의 `refresh` 주석과 README에 적혀 있어요(읽음).
- `holdStaleMs`의 `Infinity`·`NaN` 거부, `setInterval` 한도 맞춤은 읽기만 했어요.

## 초점 4: `resolve`의 rc1 해시 수정 (rc3)

- `want = stateHash(value)`(`:406`). X16이 옛 식을 잡아요(실행).
- 탐침 P8: `nextHash`가 후보와 안 맞는 항목도 `resolve('store')`가 받아요. 쓰는 값은 일지의 후보 그대로이고 사람의 결정이라 문제로 보지 않아요. 다만 INVARIANTS I5 "형식"은 아직 `h(S(k)) = e.nextHash`예요(권장 4).

## 기준 표본 확인

| 기준 | 본 것 | 결과 |
|---|---|---|
| C-A1 | 실행 | 맞음(135줄, 30000개) |
| C-A2 | `grep -c "지켜지지 않음"` = 0, 대응표 I1–I27 27줄(실행) | 맞음. 단 필수 1은 I6 문장과 코드가 어긋난 채예요 |
| C-A3 | 실행 | 맞음(12/12, 18/18) |
| C-B1 | 실행 | 맞음(8/8) |
| C-R1 | `devnet-F4.txt:24-42`(읽음) | 5/5, 찬3 반1, 남은 일지 0. 다시 돌리지 않았어요 |
| C-H1 | 21.5초·0.4초·25/5·7/7·5/5·135·8/8을 로그에서 다시 셈(실행) | 맞음 |
| C-H3 | grep 0건(실행) | 맞음 |
| C-V3 | `CRITERIA-EVIDENCE.md:46`(읽음) | 근거는 `cd83ca5`이고 "rc4 재시험 대기"라고 정직하게 적혀 있어요. rc4의 Preview 끊김 시험은 아직 없어요 |

## 21초 문구와 `FailFallible` 안내

`test/logs/preview-run2.txt`에서 다시 계산했어요(실행). 끊김 없는 5회(#9·#11·#23·#24·#29):

- `bal`→`saved`: 22,251 / 21,593 / 19,465 / 18,460 / 21,515ms, 중앙값 21,515. `sub`→`saved`: 399 / 412 / 396 / 457 / 407ms, 중앙값 407.
- 끊긴 회차 25, 일반 SDK 탭 닫기 7/7·네트워크 끊김 5/5 분실.

README `:12`·한계 4(`:302`), DESIGN `:15`·`:26`·`:30`·`:139`, `docs/outbound/807-comment.md`의 숫자와 구간 이름("지갑에 넘긴 뒤 → 저장", 노드 접수 시각 미기록)이 로그와 같아요. 이 구간 전체를 위험 구간으로 부르는 것도 근거가 있어요: #2는 `bal` 1.2초 뒤에 끊었는데 체인에는 들어가고 저장은 안 됐어요. DESIGN 관문의 "넘음(정의를 다시 읽어서)"은 다시 읽었다는 사실과 "끊김 30회+"를 못 채운 것을 같이 적어서 과장으로 보지 않아요. 옛 문구("노드에 넘긴", "기기를 떠난")는 README·DESIGN·outbound에 남아 있지 않아요(실행, grep).

`FailFallible` 안내(README `:250-251`, `:276`, DESIGN `:72`, `:78`)는 코드와 같아요: 판정은 거래 전체 상태만 보고, `'store'`는 전체 실행을 가정한 후보를 그대로 써요. `demo-run.txt:12-17`의 관측(블록 673, `undecidable`)과 "원인은 따로 증명 안 함"도 로그와 같아요.

어긋난 곳 하나: `docs/DEMO.md:16`은 같은 사건의 원인을 사실로 적어요("같은 Merkle 트리에 넣기 때문에 … 실패해요"). 로그는 "Most likely cause … not proven separately"예요(권장 5).

## 필수 (1개)

1. **`src/guard.ts:256` — 올림 검사가 읽기 실패를 삼켜요.**
   - 왜: `journal.get(옛 키).catch(() => null)`이라 옛 항목이 읽히지 않거나(`JournalUnreadableError`) 읽기가 실패하면 "옛 항목 없음"으로 보고 `scope` 호출이 나가요. I6(rc4 문장)과 어긋나고, rc3이 막던 경우를 안 막아요. 열린 옛 항목이 착지한 호출이면 한 상태에 호출 둘이 들어가요(P3·P3b).
   - 고침: `.catch(() => null)`을 빼요. 자기 자리 읽기(`:261`)와 같이 던지게 둬요.
     ```ts
     const legacy = await journal.get(keyOf(contractAddress, privateStateId)); // throws: blocked until fixed or discarded, as on the own slot
     ```
     사본에서 확인했어요: P3는 `JournalUnreadableError`, P3b는 `EIO`로 막히고 아무것도 예약·전송되지 않아요. 사본의 행동 시험은 모두 통과해요.
   - 같이: `settle.unit.ts`에 "읽을 수 없는 옛 항목 → `scope` 호출 거부, 전송 0, `discard(옛 키)` 뒤 호출 통과" 한 줄, `mutants.ts`에 그 `catch`를 되살리는 덤 변이, README 한계 14에 "옛 항목이 읽히지 않으면 `discard(key)` 전까지 막힘" 한 문장.

## 권장

1. **`scope`의 전제를 적어요**(README 전제·한계 14, INVARIANTS I27 남은 틈 ②): "`scope`가 다르면 비공개 상태 저장소도 달라야 해요. 한 저장소를 두 `scope`(또는 `scope` 있는 guard와 없는 guard)가 쓰면 한 상태에 열린 호출이 둘이 되고, 두 후보가 같으면 `stored`로 조용히 지나가요." 같은 계정의 `scope` 값을 바꾸려면 먼저 일지를 비우라는 말도요.
2. **`callInfo`를 던지지 않게**(`src/guard.ts:181-188`): 배열이 아니거나 원소 꼴이 틀리면 빈 문자열을 돌려줘요(전체를 `try { … } catch { return ''; }`로 감싸도 돼요). 직접 만든 `ChainReader`에서 저장된 호출이 `offline`으로 보고되는 것을 막아요. 시험 한 줄.
3. **다른 계정 + 다른 망 항목의 `force`**(`src/guard.ts:440-445`): `discard(key, { force: true, reason })`는 다른 계정의 멀쩡한 항목도 다른 망 것이면 지워요(실행, P4; 이 계정 저장소는 안 건드림). I27과 README `:246`은 "손상된 항목 규칙 그대로"라고만 적어요. 문서에 이 경우를 더하거나, 뜻이 아니면 다른 계정 항목은 `stuckReason`이 있을 때만 지우게 해요.
4. **INVARIANTS I5 "형식"**의 `resolve(k, 'store')` 줄을 코드에 맞춰요(`h(S(k)) = h(e.nextPrivateState)`).
5. **`docs/DEMO.md:16`**을 "가장 그럴듯한 원인(따로 증명 안 함)"으로 고쳐요.
6. **README `:251`**에 "실제 인덱서(devnet 4.4.101, Preview)는 `SUCCESS` 거래에 `segments: null`을 줘서 구간 목록이 실제로 나온 적은 없어요"와 "이 칸이 없는 옛 인덱서에서는 조회가 실패해 `offline`이 돼요"를 더해요.
7. **Preview 증거를 rc4로 맞춰요**: `indexer-live.ts`를 Preview에 100회로 다시 돌려 로그를 남기고(C-R2의 Preview 쪽은 옛 조회 기록이에요), 요청해 둔 rc4 끊김 시험(C-V3) 결과를 붙여요.
8. **모델에 섞인 경우를 더해요**: 지금 시나리오는 전부 `scope` 있음 아니면 전부 없음이에요(`invariants.prop.ts:501`). 옛 항목 하나를 깔고 `scope` guard로 시작하는 고정 시나리오 하나면 올림 경로가 모델에 들어가요.
