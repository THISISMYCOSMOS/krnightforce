# 판정표 (call-guard 0.1.0, rc4에서 계정 범위 0번 줄)

일지에 남은 호출 하나를 어떻게 정리할지 정하는 규칙이에요. 기준은 코드예요: 판정은 `src/core/decide.ts`의 순수 함수 `decide()`이고, 관측을 모으고 결정을 실행하는 쪽은 `src/guard.ts`(`settle`, `callTxLocked`, `reconcile`)예요. 코드와 이 문서가 다르면 코드가 맞고, 이 문서를 고쳐야 해요.

본 커밋: 0.1.0(코드는 0.1.0-rc5와 같음. 대조는 0.1.0-rc5에서 함: `35958af` 위의 커밋; rc5에서 `discard` 줄의 다른 계정 `force` 규칙과 시험 이름을 다시 대조. 앞선 대조 `97965a6`, rc4에서 0번 줄·G4a 등을 더함). 시험 이름은 `npm test` 출력의 `ok` 줄 그대로예요(줄이 길면 `…`로 줄임).

## 1. 원칙 넷

1. **체인이 증명하지 않으면 버리지 않아요.** 버리는 근거는 둘뿐이에요. (가) 노드에 넘기기 전이었고 그 호출의 주인이 없음. (나) 인덱서가 그 거래 번호들에 **명시적으로** 답했고(빈 답 또는 `FailEntirely`), 그 답과 함께 읽은 **체인 시간**이 TTL + 여유(`ttlMarginMs`, 기본 120초)를 넘음. 응답이 없거나, 시간 초과이거나, 오류인 조회는 "못 찾음"이 아니에요. TTL + 여유 전의 `FailEntirely`는 기본으로는 근거가 아니에요: 원장에 재사용 방지 기록을 남기지 않아 같은 바이트가 다시 들어갈 수 있어서예요. `fastDrop: true`(직접 켜야 함)일 때만 `FailEntirely`를 바로 버려요. 기기 시계로는 버리지 않아요.
2. **체인에 물을 수 없으면 판정하지 않아요.** 인덱서가 답을 주지 않으면 `offline`으로 두고 일지를 지켜요. 다음 `reconcile()`이 다시 물어요.
3. **그 사이 바뀐 비공개 상태를 덮어쓰지 않아요.** 거래가 들어갔어도, 저장 상태가 호출을 시작할 때(`prevHash`)와도 새 상태(`nextHash`)와도 다르면 저장하지 않고 `conflict`로 알려요.
4. **다른 계정의 항목은 정리하지 않아요(rc4, I27).** `GuardOptions.scope`를 주면 항목에 적고 일지 키에 섞어요. 항목의 `scope`가 guard의 것과 다르면 체인에 묻지도, 이 계정 저장소를 읽지도 않고 `foreign`으로 둬요. `scope` 없는 항목(rc3 이하, `scope` 없는 guard)은 예전과 같아요.

이 원칙은 `src/core/invariants.ts`의 `checkDecision`이 결정을 실행하기 **직전에** 한 번 더 따로 확인해요. 어긋나면 `InvariantError`를 던지고 아무것도 바꾸지 않아요.

## 2. 판정 순서표

`decide()`는 위에서부터 차례로 보고 **처음 맞는 줄**에서 멈춰요. "할 일"의 `save`는 `nextPrivateState`를 저장하고 일지를 지움, `delete`는 일지만 지움, `none`은 그대로 둠이에요.

용어: "늦음" = 체인 시간 > `ttl` + `ttlMarginMs` (같으면 늦지 않음). "저장 상태" = 지금 비공개 상태 저장소에 있는 값의 해시.

| # | 조건 | 결과 | 할 일 | 이 줄을 보는 시험 |
|---|---|---|---|---|
| 0 | 항목에 `scope`가 있고 guard의 `scope`와 다름(guard에 `scope`가 없을 때 포함; 제출 전·뒤 모두, 관측 종류 확인 바로 다음) | `foreign` | none | settle.unit "I27 with scope (same initial state): B's reconcile -> foreign, …", "I27 with scope (different initial state): …", "I27 a guard without scope sees a scoped entry as foreign"; prop "I27 another account => foreign, no action"; browser run.ts 7번 |
| 1 | 제출 전(`reserved`·`built`)이고 주인이 살아 있음 | `busy` | none | settle.unit "built-live: busy — another call on this private state is still being built"; prop "I1 delete only with chain proof or a dead pre-submit owner" |
| 2 | 제출 전이고 주인이 없음(Node: 프로세스가 없음, 같은 번호의 다른 실행, 또는 `updatedAt`이 `maxBuildMs` 넘게 지남. 브라우저: 그 상태의 Web Lock을 잡았음) | `dropped` | delete | settle.unit "built-dead: dropped — never handed to the node", "built-stale: dropped — never handed to the node"; calltx.unit "dead owner reservation taken over", "same pid, earlier run: taken over"; prop "I1 delete only with chain proof or a dead pre-submit owner" |
| 3 | 제출됨(`submitting`·`submitted`)인데 `txIds`가 비었거나, `ttl`이 없거나, **`ttl`이 날짜로 읽히지 않음**(`validTtl`, T10 2차) | `undecidable` | none | prop "I15 decide is total, deterministic and pure", "I7 no chain answer => no action"; invariants.prop "I17 unparseable TTL -> undecidable, no retryAfterMs (empty answer, FailEntirely, SucceedEntirely alike)"; settle.unit "I21 damaged entries: reconcile alone never settles them (undecidable incl. unparseable TTL, no NaN retryAfterMs / offline / busy)" |
| 4 | 체인 답이 없음(조회 오류, 시간 초과, 항목에 망이 적혀 있는데 답에 망이 없음) | `offline` | none | settle.unit "indexer-error: offline — no answer from the chain: …", "hung lookup long past TTL: offline, kept (never dropped)", "answer without network: offline, kept; with network: decided", "indexer unreachable: offline, kept"; calltx.unit "indexer unreachable: offline, kept"; prop "I7 no chain answer => no action" |
| 5 | 항목의 망과 답의 망이 둘 다 있고 서로 다름 | `foreign` | none | settle.unit "other-net: foreign — written on another network …"; prop "I14 another network => foreign, kept" |
| 6 | 찾음, `FailEntirely`, 그리고 늦음 또는 `fastDrop` | `dropped` | delete | settle.unit "chain time past TTL + margin: dropped (empty answer, and FailEntirely by default)", "FailEntirely before TTL: pending by default, dropped with fastDrop"; calltx.unit "FailEntirely (default): dropped after TTL + margin, found record in detail", "FailEntirely (fastDrop): dropped at once"; prop "I1 FailEntirely: dropped before TTL + margin only with fastDrop" |
| 7 | 찾음, `FailEntirely`, 늦지 않음, `fastDrop` 꺼짐 | `pending` (`retryAfterMs` = 마감까지 남은 시간) | none | settle.unit "failed: pending — landed in block 13 as FailEntirely, …", "within margin after TTL: still pending (empty answer, and FailEntirely by default)"; calltx.unit "FailEntirely (default): pending, kept; the same bytes landing later are stored"; prop "I1 FailEntirely: dropped before TTL + margin only with fastDrop" |
| 8 | 찾음, `FailFallible` | `undecidable` | none | settle.unit "partial: undecidable — landed in block 14 as FailFallible: …" |
| 9 | 찾음, `SucceedEntirely`, 저장 상태 = `nextHash` | `stored` | delete | settle.unit "landed-saved: stored — landed in block 11; already saved" |
| 10 | 찾음, `SucceedEntirely`, 저장 상태 ≠ `prevHash` | `conflict` | none | settle.unit "landed-changed: conflict — landed in block 12, but the stored private state changed …"; prop "I2/I8 save only on SucceedEntirely and only over prevHash" |
| 11 | 찾음, `SucceedEntirely`, 저장 상태 = `prevHash` | `stored` | save | settle.unit "landed: stored — landed in block 10; saved"; calltx.unit "landed: stored, journal empty, submit->store window reported", "it lands later: reconcile stores it"; prop "I2/I8 save only on SucceedEntirely and only over prevHash"; invariants.prop "I5 runtime: save that did not persist -> InvariantError, journal entry kept" |
| 12 | 못 찾음(명시적 빈 답), 늦음 | `dropped` | delete | settle.unit "missing-ttl-passed: dropped — the indexer has none of its ids …", "explicit empty answer past TTL: dropped"; calltx.unit "never lands: dropped only after chain time passes TTL + margin"; prop "I1 delete only with chain proof or a dead pre-submit owner" |
| 13 | 못 찾음(명시적 빈 답), 늦지 않음 | `pending` (`retryAfterMs` = 마감까지 남은 시간) | none | settle.unit "missing-before-ttl: pending — not on chain yet; …", "submitting-missing: pending — not on chain yet; …", "within margin after TTL: still pending (…)"; calltx.unit "unseen tx: pending (not failed), next call blocked"; invariants.prop "I17 boundary: chain time == TTL + margin -> pending, retryAfterMs 0 (documented)"; prop "I17 retryAfterMs defined iff pending, and >= 0" |

표 전체를 한꺼번에 보는 시험:

- prop "I15 decide is total, deterministic and pure": 모든 입력에 표의 결과가 나오고, 결과와 할 일의 짝이 정해진 것뿐임.
- prop "I15 an observation of the wrong kind is refused, never guessed": 제출 전 항목에 체인 관측, 제출된 항목에 주인 관측을 주면 판정하지 않고 오류.
- prop "I1 time-monotone: a later chain time never revives, an earlier one never drops": 체인 시간이 늦어지면 `pending` → `dropped` 쪽으로만 감.
- prop "runtime checkDecision accepts every decide() result", invariants.prop "runtime checkDecision rejects 8 unsafe decisions (FailEntirely before TTL+margin only with fastDrop; another account's entry, I27)": 1절의 따로 된 확인이 표와 맞음.
- invariants.prop "model: 3000 random scenarios (…), invariants held after every step": 아무 데서나 끊고, 체인이 들어감·안 들어감·실패·일부·늦음·꺼짐을 섞어도 불변 조건이 지켜짐.

같은 체인 답이 한 번호에 여럿이면(`FailEntirely` 뒤 같은 바이트가 다시 들어간 경우) 체인 읽기 쪽(`src/chain/indexer.ts`)이 `SucceedEntirely`를 먼저 골라 `decide()`에 줘요. 시험: invariants.prop "indexer: time from R1, lookups+network from R2, head/hash checked, SUCCESS first, non-hex skipped, genesis not cached".

## 3. `decide()` 밖에서 정해지는 결과

아래는 `src/guard.ts`가 `decide()`를 부르기 전이나 그 둘레에서 정해요.

| # | 언제 | 결과 | 일지 | 이 줄을 보는 시험 |
|---|---|---|---|---|
| G1 | `reconcile()`: 항목을 풀 수 없음(비밀번호 다름, 파일 깨짐, 봉투 버전 다름) | `unreadable` | 그대로. 그 상태의 호출만 막히고 다른 계약은 정상. `discard(key)`로만 지움 | settle.unit "bad-key: unreadable — …", "resolve drop / set, discard unreadable"; journal.unit "list reports unreadable instead of throwing"; idb.unit "wrong password: unreadable, listed not thrown" |
| G2 | `reconcile()`: 같은 상태의 잠금을 다른 호출이 잡고 있음(같은 프로세스의 다른 호출, 다른 탭) | `busy` | 남의 것, 손대지 않음 | settle.unit "HELD shared across two copies of the package (Symbol.for registry): second copy sees BUSY"; invariants.prop "I18 concurrent settle in one process: serialized (…), no landed state overwritten" |
| G3 | `reconcile()`: 한 항목을 정리하다 예외(저장소 오류 등) | 그 항목만 `offline`, 나머지는 계속. `InvariantError`는 다 돈 뒤 다시 던짐(I23) | 그대로 | settle.unit "I23 one failing entry: others still settled, failing one kept (offline)" |
| G4a | `callTx()`(`scope` 있음): 같은 쌍에 `scope` 없는 옛 항목이 남아 있음 | `PendingCallError`("journaled without a scope … run reconcile()") | 그대로. `reconcile()`이 예전처럼 정리한 뒤에 호출이 나감 | settle.unit "I27 upgrade: an unscoped entry blocks a scoped call on the same pair, …" |
| G4 | `callTx()`: 같은 상태에 열린 항목이 이미 있음 | `PendingCallError`를 던짐(제출 전이고 주인이 없으면 처음 한 번은 그 항목을 지우고 자리를 잡음) | 남의 것 | calltx.unit "concurrent call refused (busy); total 15, nothing overwritten", "unseen tx: pending (not failed), next call blocked", "dead owner reservation taken over"; journal.unit "second open call on the same private state refused" |
| G5 | `callTx()`: 노드에 넘기기 전에 실패(만들기·증명 실패, TTL 없음, 16진수 아닌 번호, 일지 쓰기 실패) | 원래 오류를 그대로 던짐 | 지움(이 호출의 것만) | calltx.unit "failure before submit: dropped", "no TTL: refused before submit", "I21 non-hex tx id: refused before sending, nothing sent, slot free"; invariants.prop "I19 journal write fails before submit: error reported as is, slot freed, next call goes through" |
| G6 | `callTx()`: 노드가 거절(1010 / Invalid Transaction), `fastDrop` 켜짐 | 원래 오류를 그대로 던짐 | 지움 | calltx.unit "node rejection (fastDrop): dropped at once, slot free", "same with fastDrop: entry deleted although the tx landed (documented premise)" |
| G7 | `callTx()`: 넘기다 실패(연결 오류, 또는 `fastDrop` 꺼진 1010) | 체인에 한 번 물어 2절 표대로 정함. `stored`가 아니면 `CallNotStoredError` | 표대로 | calltx.unit "submit reported a socket error but tx landed: stored", "node rejection (default): pending, entry kept, slot blocked", "node rejection (default): dropped only after chain time passes TTL + margin", "1010 from a retrying wallet after the tx landed (default): stored, nothing lost" |
| G8 | `callTx()`: 넘긴 뒤 `waitMs`(기본 120초) 동안 `pollMs`마다 물어도 안 보임 | 마지막 명시적 답으로 2절 표대로 정함(보통 `pending`, 답이 없었으면 `offline`). `CallNotStoredError` | 표대로 | calltx.unit "unseen tx: pending (not failed), next call blocked", "indexer unreachable: offline, kept" |
| G9 | `callTx()`: 판정 뒤 저장·지우기가 실패 | `offline`(`CallNotStoredError`), 나중에 `reconcile()`이 정리 | 그대로 | calltx.unit "ps.set fails during settle: CallNotStoredError offline, entry kept, settled event; reconcile stores it" |
| G10 | 어디서든 `InvariantError` | 그대로 던짐 | 그 뒤로 아무것도 바꾸지 않음 | invariants.prop "I5 runtime: save that did not persist -> InvariantError, journal entry kept", "I12/I13 runtime: second submit refused before it leaves; journal stays submitted with the first tx id"; settle.unit "I5 resolve: a store that did not keep the written state -> InvariantError, entry kept; a real save removes it" |

## 4. 사람이 정하는 경우

부품은 아래를 스스로 부르지 않아요.

- `resolve(key, 'store' | 'drop' | { set })`: `conflict`·`undecidable` 항목용. 먼저 체인에 다시 묻고, 체인이 `SucceedEntirely`나 `FailFallible`을 보여 줄 때만 해요. 체인에 물을 수 없거나, 망이 다르거나, 아직 안 들어갔거나, 보낸 적이 없는 항목이면 아무것도 바꾸지 않고 오류를 던져요. `'store'`는 `nextPrivateState`를, `{ set }`은 넘긴 값을 저장한 뒤 다시 읽어 확인하고(I5) 일지를 지워요. `'drop'`은 저장소를 그대로 두고 일지만 지워요. 시험: settle.unit "resolve refused: not landed / never sent / chain unreachable", "resolve drop / set, discard unreadable", "I5 resolve: …". 다른 계정(`scope`)의 항목이면 아무것도 읽거나 쓰기 전에 거부해요(I27; settle.unit "I27 with scope …", model `xresolve`).
- `discard(key)`: `unreadable`이거나 다른 망(`foreign`)의 항목만 지워요. 읽을 수 있고 이 망의 항목이거나, 망이 적혀 있지 않은 항목이면 거부해요. 다른 계정(`scope`)의 항목은 망과 상관없이 거부해요(I27). `force`만으로도 거부하고(rc5, Fable F4 권장 3), `discard(key, { force: true, reason, allowOtherScope: true })`일 때만 다른 망 항목 규칙과 I21 규칙(손상된 항목만, 착지했으면 거부)으로 계속 가요(settle.unit "I27 force discard of another account's entry …"). 시험: settle.unit "discard: other-network entry yes, this-network entry no", "resolve drop / set, discard unreadable".

## 5. 알려 둘 것

- 3번 줄(제출됐는데 번호나 TTL이 없거나 TTL이 깨짐)은 정상 경로에서는 생기지 않아요: `callTx`는 번호와 TTL을 적고 다시 읽어 확인한 뒤에만 넘겨요(`checkSubmittable`). 깨진 파일·다른 쓰기 주체만 만들어요. 깨진 TTL은 체인이 착지를 보여도 자동으로 저장하지 않고 `undecidable`이에요(TTL 없음과 같음): 착지했으면 `resolve()`, 아니면 `discard(key, { force: true, reason })`로 나가요.
- 3번 줄이 4·5번보다 먼저라서, 번호가 없는 항목은 망이 달라도 `foreign`이 아니라 `undecidable`이에요. `discard()`는 망만 보므로 이런 항목도 다른 망이면 지울 수 있어요.
- 깨진 파일이나 다른 쓰기 주체가 만든 항목은 표만으로는 끝나지 않을 수 있어요. 그런 항목은 이렇게 돼요: 번호나 TTL이 없거나 `ttl`이 날짜로 읽히지 않으면 3번 줄의 `undecidable`(T10 2차 전에는 깨진 TTL이 마감 `NaN`으로 `pending`, `retryAfterMs = NaN`이었어요: I17 위반). 번호가 모두 16진수가 아니면 인덱서 읽기가 오류를 내서 `offline`. 이런 항목은 `stuckReason()`이 이유를 붙이고, 사람이 `discard(key, { force: true, reason })`로 꺼내요(체인이 착지를 보이면 거부하고 `resolve()`로). `doctor`는 이런 항목마다 그 줄을 보여 줘요(`docs/INVARIANTS.md`의 I21).
- 판정 뒤 `detail` 끝에 인덱서가 준 구간·호출 정보가 붙을 수 있어요: `[indexer: segments 0 ok, 1 failed; calls 0200ab…:vote]`(rc4, `transactionResult.segments`·`contractActions`). 읽기 전용이고 `decide()`는 보지 않아요: 결과와 할 일은 그대로예요(`FailFallible`은 여전히 `undecidable`). 시험: settle.unit "per-call detail: …", invariants.prop "indexer per-call detail: …".
- `pending`의 `retryAfterMs`는 `ttl` + 여유 − 체인 시간이에요. 체인 시간이 정확히 마감과 같으면 `pending`이고 `retryAfterMs`는 0이에요.
- 브라우저에서는 주인 판정을 Web Locks로 해요. 잠금을 잡은 상태에서만 주인을 묻고, 그때는 늘 "주인 없음"이에요(닫히거나 죽은 탭은 잠금을 놓음). 멈춘 탭은 잠금을 쥔 채라 그 탭이 버려지거나 돌아올 때까지 `busy`예요.
