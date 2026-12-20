# call-guard 불변 조건 (0.1.0-rc2: rc1 + 12/20 검토 반영 + 2차 필수 2·5 + T10 I21 탈출구 + T10 2차 프로세스 간 파일 일지 + F2 값 범위 I26 + rc4 계정 범위 I27, 2026-12-20)

> 판 이름: 이 문서에서 "0.1.0-rc1"은 **처음 꾸린 rc1**(T10 이전 코드)을 말해요. F(`f227fd1`)의 꾸러미도 같은 `0.1.0-rc1` 이름이었고, 그 사이에 여기 적은 구멍들을 고쳤어요. 이름이 겹치지 않게 F2부터 `0.1.0-rc2`예요(Fable F 권장 2).

이 문서는 call-guard가 **언제나** 지켜야 하는 조건을 적어 둔 목록이에요. 코드 검토는 이 목록을 기준으로 해요. 바꾸는 코드가 어느 조건에 닿는지 적고, 그 조건을 지키는 근거(시험, 실행 중 검사, 또는 왜 기계로 못 보는지)를 같이 내요.

## 표기

- `e`: 일지 항목(`JournalEntry`). `e.phase ∈ {reserved < built < submitting < submitted}`.
- `pre(e)`: `e.phase ∈ {reserved, built}` (제출 전).
- `o`: 관측(`Observation`). 제출 전이면 `o = {pre, ownerAlive}`, 제출 뒤면 `o = {chain, storedHash}`. 둘 다 `o.scope`(guard의 계정, `GuardOptions.scope`, 없으면 ⊥)를 같이 가져요(I27).
  - `o.chain.ok = false`: 답 없음(멈춤·시간 초과·오류). `o.chain.ok = true`: 명시적인 답 `{time, found, network}`. `found = null`은 "이 번호들은 없다"는 명시적 빈 답이에요. `time`은 조회 전 요청(R1), `found`·`network`는 조회 요청(R2)에서 와요(I1, I14).
- `d = decide(e, o, m, fastDrop)`: 판정. `d.action ∈ {none, delete, save}`, `m`은 TTL 여유(기본 120초), `fastDrop`은 `GuardOptions.fastDrop`(기본 `false`).
- `S(k)`: 비공개 상태 저장소에 지금 있는 값, `h(x) = stateHash(x)`.
- `J(k)`: 일지 저장소에 키 `k`로 **지속 저장된** 항목(없으면 ⊥).
- `landedSE(t)`: 체인이 거래 `t`를 `SucceedEntirely`로 기록함.
- 사건 순서는 `A ≺ B`("A가 끝난 뒤 B가 시작")로 적어요.

검사 방법 칸의 이름:
- **2proc** `test/twoproc/twoproc.ts`(실제 OS 프로세스 둘, 같은 파일 일지 폴더·저장소·가짜 체인; 동시 `callTx`, 동시 `reconcile`, `callTx` 중 `reconcile` 각 50회)와 그 재현 `test/twoproc/repro-*.ts`, `test/journal-xproc.unit.ts`
- **prop** `test/invariants.prop.ts` A부(decide 성질, 각 3000회)
- **model** 같은 파일 C부(고정 시나리오 4개 + 무작위 시나리오 3000회, 매 단계 뒤 검사. 실제 `indexerChain`을 가짜 GraphQL 위에서 써요. 끊김은 "그 자리에서 영원히 멈추고 프로세스 죽음" 또는 "그 자리에서 예외")
- **reg** 같은 파일 B부(이번에 찾은 구멍의 회귀 시험)
- **runtime** `src/core/invariants.ts`의 검사. 어기면 `InvariantError`를 던지고, 그 뒤 아무것도 바꾸지 않아요.
- **unit** 기존 `test/*.unit.ts`

## 목록

| ID | 한 줄 |
|---|---|
| I1 | 체인의 증명 없이는 일지를 버리지 않아요 **(12/20 읽기 순서·즉시 삭제 고침)** |
| I2 | 시작 때와 다른 저장 상태를 덮어쓰지 않아요 |
| I3 | 바이트가 노드로 가기 전에 일지가 지속 저장돼 있어요 **(12/20 파일 fsync)** |
| I4 | 거래 번호와 TTL은 제출 전에 일지에 적혀 있어요 |
| I5 | 일지 삭제 전에 저장이 끝나 있어요 **(12/20 `resolve`까지)** |
| I6 | (계약, 비공개 상태 id)마다 열린 항목은 많아야 하나예요 **(T10 2차: 프로세스 사이 빈 파일 창 닫음)** |
| I7 | 체인이 답하지 않으면 상태도 일지도 바뀌지 않아요 |
| I8 | 자동 저장은 `SucceedEntirely`에서만 해요 |
| I9 | 일지 덮어쓰기·삭제는 같은 항목 id일 때만 해요 **(T10 2차: 파일 저장소도 프로세스 사이 원자적)** |
| I10 | TTL 없는 거래는 보내지 않아요 |
| I11 | `resolve`는 체인이 착지를 보여 줄 때만 받아요 |
| I12 | 단계는 앞으로만 가요 |
| I13 | 한 번 적은 거래 번호·TTL·해시는 바뀌지 않아요 |
| I14 | 다른 망에서 제출된 항목은 자동으로 지우지 않아요 **(12/20 제네시스 캐시 고침)** |
| I15 | `decide`는 전역·결정적·순수 함수예요 |
| I16 | 일지에는 평문 비공개 상태가 남지 않아요 |
| I17 | `retryAfterMs`는 `pending`일 때만 있고 0 이상이에요 **(T10 2차: 깨진 TTL도 지킴)** |
| I18 | 한 비공개 상태를 동시에 정리하는 쪽은 하나뿐이에요 **(새로, 구멍 고침; T10 2차: 파일 일지면 프로세스 사이도)** |
| I19 | 메모리 속 항목은 일지에 저장된 것보다 앞서지 않아요 **(새로, 구멍 고침)** |
| I20 | 끝난 `callTx`는 살아 있는 예약을 남기지 않아요 **(새로, 일부 구멍 남음)** |
| I21 | 모든 항목에는 빠져나갈 길이 있어요 **(새로, 16진수 길은 막음, 손상된 항목은 12/20 `discard(key, { force: true, reason })`)** |
| I22 | 사건(`onEvent`)은 이미 저장된 사실만 알려요 **(새로)** |
| I23 | 한 항목의 실패가 다른 항목의 정리를 막지 않아요 **(새로, 12/20 고침)** |
| I24 | 체인이 답하고 TTL+여유가 지나면 사람 몫만 남아요 **(새로)** |
| I25 | 평문 비공개 상태는 오류·사건으로 guard 밖에 나가지 않고, 호출자가 쥔 객체는 일지 상태와 이어져 있지 않아요 **(새로, 2차 필수 2)** |
| I26 | 일지에 적거나 해시로 비교하는 비공개 상태는 코덱이 정확히 되살리는 값뿐이에요(범위 밖이면 보내지 않음) **(새로, Fable F 필수 1)** |
| I27 | 다른 계정(`scope`)의 항목은 이 계정 저장소에 저장하지도, 지우지도 않아요 **(새로, rc4, Fable 분류 A11)** |

---

### I1. 체인의 증명 없이는 버리지 않아요

- **형식:** `d = decide(e, o, m, fastDrop)`이고 `d.action = delete ⇒`
  - `pre(e) ∧ ¬o.ownerAlive` (노드에 넘기기 전에 주인이 죽음), 또는
  - `o.chain.ok ∧ found.status = SucceedEntirely ∧ o.storedHash = e.nextHash` (이미 저장됨), 또는
  - `o.chain.ok ∧ found = null ∧ o.chain.answer.time > e.ttl + m` (명시적 빈 답, 체인 시간 기준), 또는
  - `o.chain.ok ∧ found.status = FailEntirely ∧ (o.chain.answer.time > e.ttl + m ∨ fastDrop)`.
  - `callTx` 안에서 노드가 무효로 거절(`isNodeRejection`)하면: 기본은 **지우지 않고** 전송 오류와 똑같이 체인으로 정해요(TTL+여유 전 `pending`, 그 뒤 명시적 빈 답이면 `dropped`). `fastDrop: true`일 때만 바로 지워요.
  - 시간 단조성: 같은 항목에서 (빈 답 또는 `FailEntirely`)가 시각 `t`에 `dropped`면 `t' > t`에서도 `dropped`, `pending`이면 `t' < t`에서도 `pending`.
  - 읽기 순서(인덱서): 답의 `time`은 거래 조회 **전에** 끝난 요청 R1의 머리 블록 시간 `T1`(높이 `H1`)이고, `found = null`은 R1이 끝난 **뒤에** 시작한 요청 R2에서만 나와요. R2는 같은 요청 안에서 머리 높이 `H2 ≥ H1`과 `H1` 블록 해시가 R1과 같음을 보여야 하고, 아니면 답 없음(던짐)이에요.
- **왜:** 깨지면 체인에 들어간(또는 들어갈) 거래의 새 상태를 잃어요. 되돌릴 수 없는 금액·잔액 유실이에요.
- **읽기 순서 논증:** 거래는 시간이 TTL 이하인 블록에만 들어가요. `T1 > TTL + m`이면 그 거래를 담은 블록(있다면)의 높이는 `H1`보다 작아요. 인덱서는 블록을 순서대로, 블록과 그 거래를 함께 넣고(전제), 한 인덱서의 높이는 줄지 않아요(전제). R2는 R1이 끝난 뒤 시작하니 R2의 모든 칸(조회 포함)은 높이 `≥ H1`에서 풀려요. 그래서 그 블록이 있으면 조회가 봐요. R2 **안의** 칸 순서는 상관없어요. 0.1.0-rc1의 "한 요청" 논증은 틀렸어요: 인덱서가 따라잡는 중이면 같은 요청 안에서 조회가 옛 높이에서, 블록 칸이 새 높이에서 풀려 "빈 답 + TTL+여유 넘은 시간"이 나와 착지한 거래를 버릴 수 있었어요(Fable 검토 필수 1).
- **노드 거절·FailEntirely를 기본으로 바로 지우지 않는 이유(검토 필수 4):** ① `FailEntirely`는 원장에 재사용 방지 기록을 남기지 않아서(원장 `semantics.rs`), 같은 바이트가 TTL 전에 다시 들어갈 수 있어요. ② 지갑이 안에서 다시 보내면 첫 번째가 이미 들어갔는데 두 번째가 `1010`을 받을 수 있어요. 그래서 둘 다 TTL+여유까지 기다려요. 같은 바이트가 다시 들어가면 인덱서 목록에 `SUCCESS`가 생기고, 읽기는 `SUCCESS`를 먼저 골라요(`FAILURE`보다 우선) → 저장돼요. 기다린 뒤 지울 때 `FailEntirely` 기록(블록 높이)은 `detail`에 남겨요. `fastDrop: true`는 옛 즉시 삭제로 돌아가요. **지갑이 절대 다시 보내지 않고, 재사용 전제를 받아들일 때만** 쓰세요.
- **지키는 곳:** `src/core/decide.ts:58-78`(FailEntirely `:66-69`, 빈 답 `:75`), 읽기 순서 `src/chain/indexer.ts` `observe`(머리말에 논증), 노드 거절 `src/guard.ts:272, 286-287`(`isNodeRejection` `src/guard.ts:101`).
- **검사:** prop `I1 delete only with chain proof…`(fastDrop 켬·끔), `I1 time-monotone…`(빈 답과 FailEntirely), `I1 FailEntirely: dropped before TTL + margin only with fastDrop`; reg `indexer: time from R1, lookups+network from R2…`(R2의 머리가 뒤로 감·`H1` 해시 없음·다름 → 던짐, `SUCCESS` 우선, 16진수 아닌 번호 건너뜀); unit `calltx.unit.ts` 6–6d(노드 거절 기본 `pending`→TTL+여유 뒤 `dropped`, `fastDrop` 즉시; 지갑 재시도 1010인데 착지 → 기본 `stored`, `fastDrop`이면 잃음(전제); FailEntirely 기본 `pending`, 같은 바이트가 다시 들어가면 `stored`, TTL+여유 뒤 `dropped`), `settle.unit.ts`; runtime `checkDecision`(`src/core/invariants.ts:79`, `src/guard.ts:184`)이 지우기 직전에 다시 봐요. 12/20부터 `fastDrop`을 받아서, 기본에서 TTL+여유 전 FailEntirely 삭제를 막아요(prop `runtime checkDecision rejects 6 unsafe decisions`: 그 경우 던짐, `fastDrop`이면 받음, TTL+여유 뒤면 둘 다 받음); model은 **실제 `indexerChain`을 가짜 GraphQL 위에서** 돌리고 매 단계 뒤 "SucceedEntirely로 착지한 거래는 저장 이력에 있거나, 일지에 있거나, 사람이 정했다"를 봐요. 가짜 인덱서는 착지를 최대 60초 늦게 보여 주고(여유 120초가 실제로 필요해짐), **따라잡는 중**(`catchup`: 머리보다 뒤처져 있다가 요청마다 앞으로 감, 같은 요청 안에서 조회는 옛 스냅숏, 블록 칸은 새 머리), FailEntirely 뒤 같은 바이트가 SucceedEntirely로 다시 들어감(`failThenLand`), 지갑 재시도(`retry1010`)를 만들어요. `fastDrop`은 시나리오 4개 중 1개에서 켜고, 그때는 전제대로 `failThenLand`·`retry1010`을 빼요. 따라잡는 중 고정 시나리오 3개를 매번 먼저 돌려요.
- **변이 확인(2026-12-20):** ① 시간을 R2(조회와 같은 요청)에서 읽게 바꾸면 고정 시나리오 1번에서 바로 I1 위반(무작위만으로는 20000개 중 5365번째에서 찾음). ② `indexer.ts`와 `look()`을 0.1.0-rc1로 통째로 되돌리면 고정 시나리오 3번(한 번에 따라잡음)에서 I1 위반, 무작위로는 `failThenLand`(목록 첫 항목 `FAILURE`를 고름)에서 12번째에 위반. ③ FailEntirely를 기본에서도 바로 지우면, ④ 노드 거절을 기본에서도 바로 지우면, 각각 무작위에서 I1 위반.
- **예외(사람의 결정, I21):** `discard(key, { force: true, reason })`는 체인 증명 없이 지울 수 있어요. 단 `stuckReason(e)`가 이름을 붙이는 **손상된 항목**(guard가 쓰지 않는 꼴, I21)만이고, 16진수 번호가 하나라도 있으면 체인에 먼저 물어서 답이 없으면 거부, `SucceedEntirely`·`FailFallible`이 보이면 거부(`resolve()`로)해요. 체인이 정할 수 있는 항목에는 쓸 수 없어요(unit `settle.unit.ts` "I21 force refused", prop `I21 force discard…`, model `force` 단계의 "I21/I1 force discard removed an entry reconcile/resolve could settle").
- **남은 틈(문서로만):** 인덱서가 **부하 분산기 뒤에서 높이가 다른 복제본** 여럿이면, R2가 마침 그 요청 도중에 `H1`을 지나며 따라잡는 복제본에 닿을 수 있어요. 머리·`H1` 해시 칸은 `H1`을 지난 뒤, 조회 칸은 그 전에 풀리면 빈 답이 나와요. `H2 ≥ H1`과 해시 확인은 "R2 도중에 `H1`을 지난 복제본"으로 좁힐 뿐 막지는 못해요(GraphQL은 형제 칸 순서를 주지 않음). `indexerUri`를 인덱서 하나(또는 고정 세션)로 두면 없어져요. model은 한 인덱서만 흉내 내요.
- **전제(확정, Fable F 권장 1):** 인덱서는 **확정된(finalized) 블록만** 넣어요. 그래서 인덱서가 보여 준 `SucceedEntirely`(→ `stored`)와 "TTL+여유 넘은 머리 시간"(→ `dropped`의 근거)은 되돌려지지 않아요. 근거(코드 읽기, 2026-12-20): midnight-indexer 태그 `v4.4.0`(`adb2315`)의 `chain-indexer/src/domain/node.rs:36-43`("A stream of finalized [Block]s"), `chain-indexer/src/application.rs:422`(`node.finalized_blocks(highest_block)`가 유일한 블록 원천), `chain-indexer/src/infra/subxt_node.rs:129-136`(`subscribe_finalized_blocks`). 우리가 돌린 이미지는 `indexer-standalone:4.4.101`이라 태그와 정확히 같은 판은 확인하지 못했어요(같은 4.4 줄). 직접 만든 `ChainReader`나 다른 인덱서가 확정 전 블록을 보여 주고 그 블록이 되돌려지면, 착지하지 않은 거래를 `stored`로 저장하거나(I8) 머리 시간이 되돌려져 `dropped`가 틀릴 수 있어요. `DESIGN.md` "판정"의 같은 문단 참고.
- **기계로 못 보는 것:** 거절 판정은 오류 문구(`1010`, `Invalid Transaction`)에 기대요. 문구가 바뀌면 거절이 전송 오류로 떨어져요. 이제 기본에서는 둘이 같은 길(체인으로 정함)이라 차이가 없고, `fastDrop`일 때만 즉시 삭제를 놓쳐요(안전한 쪽). 인덱서의 두 전제(블록과 거래를 함께 넣음, 높이 단조)는 실제 인덱서에서 시험하지 않았어요.

### I2. 시작 때와 다른 저장 상태를 덮어쓰지 않아요

- **형식:** `d.action = save ⇒ o.storedHash = e.prevHash ∧ o.storedHash ≠ e.nextHash`. 그리고 `outcome = conflict ⇔ (체인 답 있음, 같은 망, found = SucceedEntirely) ∧ o.storedHash ∉ {e.prevHash, e.nextHash}`.
- **왜:** 그 사이 앱이나 다른 기기가 쓴 상태를 지우면, 그 변경을 잃어요.
- **지키는 곳:** `src/core/decide.ts:61-63`. 저장 상태는 체인이 SucceedEntirely일 때 판정 직전에 읽어요(`src/guard.ts:172`).
- **검사:** prop `I2/I8 save only on SucceedEntirely and only over prevHash`; runtime `checkDecision`; model은 앱이 직접 상태를 쓰는 단계(`external`)를 섞고, 저장소 `set`마다 "덮어쓰는 값 = 이 후보가 만들어진 바탕"을 봐요.
- **예외(사람의 결정):** `resolve('store' | {set})`는 개발자가 고른 덮어쓰기라 이 조건 밖이에요. I11이 대신 지켜요.
- **남은 틈(좁힘, T10 2차):** "읽고 판정하고 쓰기"는 비공개 상태 저장소 차원에서 원자적이지 않아요. 같은 프로세스 안은 I18의 `HELD`가, **같은 파일 일지 폴더를 쓰는 다른 프로세스**는 이제 I18의 프로세스 간 `hold`(`<key>.hold`)가 막아요: 한 키의 `settle`은 한 번에 한 프로세스만 해요. 실제 2프로세스 시험 `test/twoproc/twoproc.ts`(덮어쓰기 감지기 포함) 3경우 × 50회를 씨앗 둘로 돌려 둘 다 50/50(`test/logs/twoproc-fixed.txt`, `twoproc-fixed2.txt`). 남는 것: ① 프로세스마다 **다른** 일지 폴더(또는 `hold`가 없는 직접 만든 `JournalStore`)로 같은 비공개 상태 저장소를 쓰면 못 막아요. ② 앱이 guard 밖에서 저장소에 직접 쓰는 경우(`conflict`로 잡히지만 읽기-쓰기 사이 창은 남음). ③ `hold`는 F2부터 쥔 쪽이 `holdStaleMs / 3`마다 시각을 새로 적어요. 그래서 살아 있는 주인의 `hold`는 호출이 아무리 길어도(증명·기다림) 깨지지 않아요. `holdStaleMs`(기본 30분) 동안 새로 적히지 않은 `hold`만 나이로 깨요: 다른 호스트(NFS 등)의 죽은 주인, 재사용된 pid, 그리고 **30분 넘게 멈춘(얼어붙은) 프로세스**. 마지막 경우에 멈춘 주인이 깨어나 계속하면 겹칠 수 있어요(F까지는 같은 호스트의 살아 있는 주인도 30분 뒤 깨졌어요, Fable F 권장 3).

### I3. 바이트가 노드로 가기 전에 일지가 지속 저장돼 있어요

- **형식:** 노드 `submitTx(f)` 호출 시점에 `J(k).id = e.id ∧ J(k).phase = submitting`. 즉 `put(submitting) 완료 ≺ submitTx 시작`.
- **왜:** 일지 없이 나간 거래가 착지하고 그 순간 끊기면, 새 상태를 되살릴 근거가 없어요.
- **지키는 곳:** `src/guard.ts:268-269`(`update`가 `put`을 기다린 뒤에야 다음 줄).
- **지속의 뜻(12/20 2차 필수 5):** 프로세스 죽음·탭 닫기뿐 아니라 **OS 충돌·전원 차단**까지. `FileJournalStore`는 내용을 보이게 하기 전에 fsync하고, 이름이 바뀐 뒤 디렉터리를 fsync해요: `create`는 임시 파일 쓰기 → 임시 파일 fsync → `link(tmp, <key>.entry)` → 디렉터리 fsync(T10 2차, `src/journal/file.ts` `create`·`linkNew`; 0.1.0-rc1의 `O_EXCL` 열기 → 쓰기는 그 사이 빈 파일이 다른 프로세스에 보였어요), `put`은 임시 파일 쓰기 → 임시 파일 fsync → rename(이름이 사라졌으면 `link`) → 디렉터리 fsync, `remove`도 디렉터리 fsync, 소금 파일도 임시 파일 → fsync → `link`. 디렉터리 fsync를 지원하지 않는 곳(Windows: 디렉터리 열기·fsync에서 `EISDIR`/`EPERM`, 일부 파일 시스템 `EINVAL`/`ENOTSUP`/`EBADF`)은 건너뛰어요(`syncDir`, `:27-32`); 그 밖의 오류(`EIO` 등)는 던져요. IndexedDB는 `durability: 'strict'`예요.
- **검사:** runtime `checkSubmittable`(`src/core/invariants.ts:64`, `src/guard.ts:269`)이 제출 직전에 일지를 **다시 읽어** 확인해요; model의 가짜 노드가 바이트를 받는 순간 일지를 봐요(`submitting` 쓰기를 빼면 model이 바로 잡아요); unit `journal.unit.ts` "I3 file journal"(`node:fs`를 감싸 순서를 기록: 소금·create = 임시 fsync, link, 디렉터리 fsync; put = 임시 fsync, rename, 디렉터리 fsync; 디렉터리 fsync `EISDIR`·`EPERM`은 넘어가고 쓰기 성공, `EIO`는 던짐).
- **기계로 못 보는 것:** 실제 전원 차단은 시험하지 않았어요(호출 순서만 봐요). rename의 원자성과 fsync가 정말 디스크에 닿는다는 건 OS·파일 시스템 전제예요. 디렉터리 fsync를 건너뛰는 플랫폼에서는 전원 차단 때 rename이 사라질 수 있어요(내용은 fsync됨). `create` 뒤 디렉터리 fsync가 `EIO`로 실패하면 파일은 이미 있는데 `callTx`가 던져, 살아 있는 주인의 `reserved`가 남아요(I20 남은 틈과 같은 꼴, `maxBuildMs` 뒤 풀림). `link()`를 못 하는 파일 시스템(일부 FAT·exFAT, 일부 네트워크 파일 시스템)에서는 `create`가 던져요(안전한 쪽: 호출이 시작되지 않음). 잠금 파일(`.lock`·`.hold`)은 fsync하지 않아요: 충돌 뒤엔 주인이 없으니 버려진 잠금으로 깨져요(I18).

### I4. 거래 번호와 TTL은 제출 전에 적혀 있어요

- **형식:** `phase(e) ∈ {submitting, submitted} ⇒ e.txIds ≠ ∅ ∧ e.ttl`이 유효한 ISO 시각. 노드에 넘기는 거래 `f`에 대해 `ids(f) ⊆ J(k).txIds ∧ J(k).ttl = ttl(f)`.
- **왜:** 번호가 없으면 체인에 물을 수 없고, TTL이 없으면 "이제 못 들어간다"를 증명할 수 없어요(I1의 마지막 근거).
- **지키는 곳:** `src/guard.ts:257-268`.
- **검사:** runtime `checkSubmittable`; model(노드가 받는 순간 + 일지 `put`마다).

### I5. 일지 삭제 전에 저장이 끝나 있어요

- **형식:** `d.action = save`일 때 `S.set(next) 완료 ∧ h(S(k)) = e.nextHash ≺ J.remove(k, e.id)`. **`resolve`도 같아요(12/20 2차 필수 5):** `resolve(k, 'store')`면 `S.set(e.nextPrivateState) ∧ h(S(k)) = h(e.nextPrivateState) ≺ J.remove`(rc3부터 쓴 값의 해시 `stateHash(value)`와 비교, rc2 이후 항목에서는 `e.nextHash`와 같음; rc1 항목은 다른 식의 `nextHash`를 가져서 거짓 I5가 났어요, Fable F2 권장 1·F4 권장 4), `resolve(k, {set: x})`면 `S.set(x) ∧ h(S(k)) = h(x) ≺ J.remove`. `'drop'`은 쓰지 않으니 바로 지워요.
- **왜:** 지우고 저장하다 끊기면 일지도 새 상태도 없어요. 저장소가 조용히 저장을 안 해도 마찬가지예요.
- **지키는 곳:** `src/guard.ts:186-190`(settle), `:372-378`(resolve, 0.1.0-rc3부터 방금 쓴 값의 해시와 비교). `set`이 던지면 지우지 않아요. `callTx` 안에서 `set`이 던지면 `CallNotStoredError('offline')`로 알리고 일지는 남겨요(`settleOrKeep`, `:310-316`).
- **검사:** runtime `invariant(... 'I5')`(`src/guard.ts:189`, `:377`): 저장 뒤 다시 읽어 해시를 봐요; reg `I5 runtime`(아무것도 안 하는 `set` → `InvariantError`, 일지 남음); unit `settle.unit.ts` "I5 resolve"(아무것도 안 하는 `set`과 다른 값을 쓰는 `set` → `InvariantError('I5')`, 일지 남음; 제대로 저장하면 지움); unit `calltx.unit.ts` 13번(`callTx` 정리 중 `set` 실패 → `offline`, 일지 남음, `settled` 사건, 다음 `reconcile`이 저장); model(저장 전·후·삭제 전·후 끊김, `set` 실패, 조용한 `set`).

### I6. 키마다 열린 항목은 많아야 하나예요

- **형식:** `|{e ∈ J : e.key = k}| ≤ 1`, `e.key = keyOf(e.contractAddress, e.privateStateId, e.scope)`(`scope`가 없으면 rc3과 같은 키, I27). 새 호출은 `create`(이미 있으면 실패)로만 자리를 잡아요. `scope`를 준 guard는 같은 쌍에 `scope` 없는 옛 항목이 남아 있으면 자리를 잡지 않아요(`PendingCallError`, I27 올림). 그 옛 자리를 읽지 못하면(읽을 수 없는 항목 `JournalUnreadableError`, 읽기 오류) 역시 자리를 잡지 않아요: 자기 자리 읽기와 같이 던져서 `discard(옛 키)`나 읽기가 될 때까지 막혀요(rc5, Fable F4 필수 1; rc4는 읽기 실패를 "없음"으로 삼켜 호출을 내보냈어요). **전제(양방향):** `scope`가 다르면 비공개 상태 저장소도 달라야 해요. 같은 저장소를 두 `scope`가, 또는 `scope` 있는 guard와 없는 guard가 쓰면 키가 달라 이 식은 키마다 지켜지지만 한 비공개 상태에 열린 호출이 둘이 될 수 있어요(I27 남은 틈 ②).
- **왜:** 같은 상태에 두 호출이 열리면 둘 다 같은 바탕에서 후보를 만들어, 하나가 다른 하나를 덮어요.
- **지키는 곳:** `src/guard.ts` `callTxLocked` 1단계, 저장소 `create`(파일: 완성된 임시 파일을 `link()`, `EEXIST`면 실패 — `src/journal/file.ts` `create`; IndexedDB `add` `src/journal/indexeddb.ts`; 메모리 `src/journal/memory.ts`).
- **찾은 구멍(T3 버그 1, T10 2차 고침):** 0.1.0-rc1의 파일 `create`는 `O_EXCL` 열기 뒤 쓰기라, 그 사이 **빈 파일**이 다른 프로세스에 보였어요. `callTx`는 `create` 실패 뒤 읽은 값이 없으면(빈 파일은 `null`) "충돌 잔해"로 보고 **id 없이** 지운 뒤 자리를 가져갔어요. 먼저 연 프로세스의 `create()`도 `true`를 돌려줘(쓰기는 지워진 inode로 감) 둘 다 자리를 가졌다고 믿었어요(2프로세스 시험 case 1, 50회 중 1회). 고친 것: ① `create`는 완성된 임시 파일을 `link()`해서 보이는 파일은 언제나 내용이 다 있어요. ② guard는 이제 내용 없는 파일을 **절대 id 없이 지우지 않아요**: 다시 몇 번 시도하고 안 되면 `PendingCallError`. ③ 옛 판이 남긴 빈 파일은 저장소가 "비었고 1분(`EMPTY_DEBRIS_MS`)보다 오래됨"일 때만 작업 잠금 아래에서 다시 확인하고 지워요.
- **검사:** unit `calltx.unit.ts` 2번(동시 두 호출); unit `journal-xproc.unit.ts` "2 processes x 400 create/put/remove on one key"(실제 프로세스 둘 + 표본을 뜨는 셋째: 빈 파일 0, 잃은 항목 0), "empty journal file: younger than a minute kept … older is debris"; `test/twoproc/repro-empty-create.ts`(고치기 전 종료 1, 지금 0); 2프로세스 시험 case 1 50/50 × 2; model(키 검사 + 동시 호출·정리 단계). 변이 X10(guard가 빈 파일을 id 없이 지움)·X12(`create`를 `O_EXCL`+쓰기로 되돌림)를 잡아요(`test/logs/mutants-worktree.txt`).

### I7. 체인이 답하지 않으면 상태도 일지도 바뀌지 않아요

- **형식:** `¬pre(e) ∧ ¬o.chain.ok ⇒ d.action = none`. 인덱서가 내내 닿지 않는 동안 `reconcile`·`resolve`·`callTx`는 `S`와 제출된 항목을 바꾸지 않아요(제출 전 항목은 체인과 무관하게 I1 첫 근거로 지울 수 있어요).
- **왜:** 멈춘 조회를 "없음"으로 세면 착지한 거래를 버려요(0.0.2 결함).
- **지키는 곳:** `src/core/decide.ts:51`, `look`은 어떤 실패도 `ok: false`로 바꿔요(`src/guard.ts:157-163`), 인덱서 읽기는 명시적 답이 아니면 던져요(`src/chain/indexer.ts`).
- **검사:** prop `I7 no chain answer => no action`; runtime `checkDecision`; model(인덱서가 내려간 단계 전후 비교).

### I8. 자동 저장은 `SucceedEntirely`에서만 해요

- **형식:** `d.action = save ⇒ o.chain.ok ∧ found.status = SucceedEntirely`. 상태 수준: 저장된 상태의 이력(후보 → 바탕 → …)에 있는 모든 후보는 착지한 거래의 것이에요. 사람 몫(`resolve`)과 앱이 직접 쓴 값만 예외예요.
- **왜:** 안 들어간(또는 일부만 들어간) 거래의 후보를 저장하면 기기가 체인보다 앞서요.
- **지키는 곳:** `src/core/decide.ts:57-63`.
- **검사:** prop; runtime `checkDecision`; model(저장소 `set`마다 체인 상태 확인, 매 단계 저장 이력과 합계 검사).

### I9. 덮어쓰기·삭제는 같은 항목 id일 때만 해요

- **형식:** `put(e')`는 `J(k) = ⊥ ∨ J(k).id = e'.id`일 때만 쓰고 아니면 `JournalOwnershipError`. `remove(k, id)`는 `J(k).id = id`일 때만 지워요. guard가 id 없이 `remove(k)`를 부르는 건 읽을 수 없을 때(`discard`, `hold`를 쥔 채)뿐이에요(T10 2차: 빈 파일을 id 없이 지우던 `callTx` 경로는 없앴어요, I6). `discard(…, { force: true })`도 읽은 항목의 id로 지워요.
- **왜:** 늦게 뜬 `reconcile`이 다른 호출의 새 일지를 지우면 I3가 깨져요.
- **지키는 곳:** 저장소 `put`/`remove`(`src/journal/memory.ts`, `src/journal/file.ts`, `src/journal/indexeddb.ts`), guard의 `journal.remove(…, e.id)` 호출부(`settle`, `callTxLocked`, `resolveLocked`, `discardLocked`).
- **찾은 구멍(T3 버그 2, T10 2차 고침):** 0.1.0-rc1의 파일 `remove(k, id)`는 `get()`으로 id를 보고 나서 `rmSync` 했어요. 그 사이 다른 프로세스가 그 항목을 지우고 같은 키로 **새 항목**을 만들면, 늦은 `rmSync`가 새 항목을 지웠어요(2프로세스 시험 case 3, 50회 중 1회: 정리하는 쪽이 옛 id로 지우는 동안 호출하는 쪽이 이미 정리하고 다음 호출을 예약함). `put`의 확인-rename도 같은 꼴이었어요. 고친 것: `put`·`remove`는 키별 **작업 잠금**(`<key>.lock`, 완성된 임시 파일을 `link()`, 내용은 pid·호스트·실행 난수) 아래에서 다시 읽어 id를 보고 rename/unlink 해요. 잠금을 쥔 동안 다른 `put`·`remove`는 끼어들 수 없고, `create`(잠그지 않음)는 이름이 있는 동안 실패하니 확인과 실행 사이에 새 항목이 생길 수 없어요. `put`은 이름이 사라졌으면 `link()`로만 다시 만들어서, 그 사이 `create`가 이긴 이름을 덮지 않아요(`EEXIST` → `JournalOwnershipError`). 주인이 죽은 잠금(같은 호스트의 죽은 pid, 같은 pid의 다른 실행, 부팅 전, 깨진 내용, 30초 넘음)은 `rename`-확인으로 깨요.
- **검사:** unit `settle.unit.ts`(늦은 reconcile); unit `journal-xproc.unit.ts` "2 processes x 400 …"(서로 남의 id로 `remove`를 섞음: 잃은 항목 0), "put/remove id-conditional; put re-creates a removed entry only if the name is still free", "locks: live holder blocks … remove waits"; `test/twoproc/repro-stale-remove.ts`(고치기 전 종료 1, 지금 0); 2프로세스 시험 case 3 50/50 × 2; model(guard가 남의 항목에 `put` 시도, 항목이 있는데 id 없이 `remove` 하면 위반). 변이 X11(잠금 안 재확인 없앰)을 repro가 잡아요.
- **남은 틈:** ① 잠금 깨기 경합: 주인이 죽은 잠금을 **셋 이상**이 같은 순간 깨려 하면, 되돌려 놓는 사이에 셋째가 잠금을 잡아 둘이 동시에 쥘 수 있어요(충돌 직후 + 3프로세스 + 마이크로초 창; 시험 안 함). 같은 경합에서 살아 있는 주인의 잠금이 되돌려지지 못하면 그 주인 프로세스가 `unlock`을 못 해 최대 30초(작업)·`holdStaleMs`(hold) 동안 막힐 수 있어요. ② 다른 호스트의 잠금은 살았는지 못 봐서 한도(30초)를 넘겨야 깨요. 몇 밀리초 걸리는 작업이라 실제로 겹치려면 30초 넘게 멈춘 프로세스가 필요해요. ③ 전제: `link()`·`rename()`이 원자적인 로컬 파일 시스템. IndexedDB는 한 트랜잭션이라 정확해요.

### I10. TTL 없는 거래는 보내지 않아요

- **형식:** `inspect(f).ttl = undefined ⇒ submitTx(f)`가 불리지 않음.
- **지키는 곳:** `src/guard.ts:258`. 이 줄이 없어도 `new Date(undefined).toISOString()`이 던져서 보내지 않아요(두 겹).
- **검사:** unit `calltx.unit.ts` 9번; model(10% 확률로 TTL 없는 거래, 노드가 받는 순간 검사).

### I11. `resolve`는 체인이 착지를 보여 줄 때만 받아요

- **형식:** `resolve(k, a)`가 성공 ⇒ 그 순간 `o.chain.ok ∧ 같은 망 ∧ found.status ∈ {SucceedEntirely, FailFallible}`. 거부되면 `S`와 `J`는 그대로예요.
- **왜:** 개발자가 안 들어간 거래를 "저장"하면 I8이 사람 손으로 깨져요.
- **지키는 곳:** `src/guard.ts:356-373`.
- **검사:** unit `settle.unit.ts`; model(무작위 `resolve`, 성공했는데 체인이 착지를 안 보였으면 위반, 거부됐는데 상태가 바뀌어도 위반).
- **남은 틈(`FailFallible`):** I11은 거래가 착지했다는 것만 보장해요. call-guard는 거래 전체 상태만 보고, 이 호출의 효과가 체인에 있는지는 보지 않아요. `resolve('store')`는 전체 실행을 가정한 후보(`nextPrivateState`)를 저장하므로, `FailFallible`에서는 개발자가 계약의 공개 상태에서 이 호출의 효과를 확인한 뒤에만 써야 해요. 효과가 없음을 확인했으면 `'drop'`, 확인할 수 없으면 그대로 둬요(README `resolve` 설명). 실제로 생기는 경우: 체크포인트 없는 투표 계약에서 같은 인스턴스에 동시 `voteCommit` 두 개 중 하나가 `FailFallible`(로컬 devnet, `test/logs/demo-run.txt:12-17`, 원인은 따로 증명 안 함).

### I12. 단계는 앞으로만 가요

- **형식:** 같은 id의 연속된 두 기록 `e → e'`에 대해 `rank(e'.phase) ≥ rank(e.phase)`, `e'.key = e.key`, `e'.id = e.id`.
- **왜:** `submitted`가 `submitting`이나 `built`로 돌아가면, 제출 전으로 보고 주인 판정으로 지울 수 있어요(I1 위반).
- **지키는 곳/검사:** runtime `checkTransition`(`src/core/invariants.ts:24`, `src/guard.ts:145`)이 모든 일지 쓰기 전에 봐요; reg `I12/I13 runtime`(SDK가 두 번째 거래를 보내려 하면 나가기 전에 막고 일지는 `submitted` + 첫 번호로 남음); model(일지 `put`마다).

### I13. 한 번 적은 사실은 바뀌지 않아요

- **형식:** `e.txIds ⊆ e'.txIds`(늘기만 함), `e.ttl ≠ ⊥ ⇒ e'.ttl = e.ttl`, `e.prevHash ≠ ⊥ ⇒ (e'.prevHash, e'.nextHash) = (e.prevHash, e.nextHash)`.
- **왜:** 이미 나간 거래의 번호를 잊으면 그 거래가 착지해도 못 찾고, TTL이 지나면 버려요.
- **지키는 곳/검사:** I12와 같아요.

### I14. 다른 망에서 제출된 항목은 자동으로 지우지 않아요

- **형식:** `¬pre(e) ∧ e.network ∧ o.chain.network ∧ e.network ≠ o.chain.network ⇒ d.action = none`(답이 있고 번호·TTL이 있으면 `outcome = foreign`). 그런 항목은 `discard(k)`로만 나가요. `discard`는 같은 망 항목을 거부해요(같은 망의 **손상된** 항목만 `{ force: true, reason }`으로, I21). 그리고 `o.chain.network`는 **그 답과 같은 요청**에서 읽은 제네시스 해시예요(`ChainAnswer.network`). `e.network`가 있는데 답에 망이 없으면 답 없음(`offline`)으로 봐요.
- **왜:** 망이 바뀌면 그 망 체인에 물을 수 없으니 "없음"이 증명이 아니에요. 제네시스를 따로 읽거나 캐시하면 답과 다른 망의 값일 수 있어요.
- **찾은 구멍(검토 필수 3):** 0.1.0-rc1의 실제 리더는 제네시스를 프로세스 동안 영원히 캐시했어요. 오래 사는 프로세스에서 망이 바뀌면(devnet 재시작) 옛 제네시스 = `e.network`라 `foreign`이 아니라 새 망의 빈 답 + TTL 넘은 시간으로 **버렸어요**. prop은 `decide`만 봐서 못 잡았고, model의 가짜 체인은 캐시하지 않아서 못 잡았어요.
- **고친 것:** `observe`의 R2에 `g: block(offset: { height: 0 }) { hash }`를 넣고 `look()`이 `answer.network`를 써요(`src/guard.ts:157-163`). `genesis()`는 캐시하지 않고 `callTx` 시작과 `discard`에만 써요. R1과 R2 사이에 망이 바뀌면 `H1` 해시 확인이 실패해서 답 없음이에요(R1의 시간이 다른 망의 것일 수 있어서).
- **지키는 곳:** `src/core/decide.ts:58-60`, `src/chain/indexer.ts` `observe`, `src/guard.ts:157-163`(look), `:362, 400`(resolve, discard).
- **검사:** prop `I14`; runtime `checkDecision`; reg `indexer: …genesis not cached`; unit `settle.unit.ts` "answer without network: offline, kept"; model(실제 `indexerChain`, 살아 있는 프로세스에서 망 초기화 `reset`, 제출된 다른 망 항목이 `discard` 없이 사라지면 위반, `discard`가 같은 망 항목을 지우면 위반) + 고정 시나리오 4번(착지했지만 지표 지연으로 아직 안 보이는 항목, 망 초기화, TTL 뒤 `reconcile`).
- **변이 확인:** `genesis()`를 영원히 캐시하고 `look()`을 `chain.genesis()`로 되돌리면 고정 시나리오 4번에서 I14·I1 위반, 고정 시나리오 없이도 무작위 154번째에서 위반(망이 내려가 있는데 캐시로 `callTx`가 나가는 I7 위반으로도 나타남).
- **전제:** `e.network`가 적혀 있어야 해요. `callTx`는 언제나 적어요(`genesis()`, 캐시 없음). 제출 전 항목은 망과 무관하게 I1 첫 근거로 지울 수 있어요. 직접 만든 `ChainReader`는 `observe`가 `network`를 돌려줘야 해요(안 주면 망이 적힌 항목은 영원히 `offline`: 안전한 쪽).

### I15. `decide`는 전역·결정적·순수 함수예요

- **형식:** 종류가 맞는 모든 `(e, o, m)`에 대해 `decide`는 판정표 안의 `(outcome, action)` 쌍을 돌려줘요(`stored→{save,delete}`, `dropped→delete`, 나머지→`none`). 같은 입력엔 같은 출력, 입력을 바꾸지 않아요. 종류가 틀린 관측(제출 전 항목에 체인 관측 등)은 추측하지 않고 던져요.
- **전제(호출자):** 체인이 SucceedEntirely를 보이면 `o.storedHash`를 반드시 채워요(`src/guard.ts:172`). 비워 두고 `e.prevHash`도 없으면 `decide`는 저장을 골라요. guard에서는 일어나지 않지만, `decide`만 따로 쓰는 쪽은 지켜야 해요. runtime `checkDecision`은 이 경우도 막아요.
- **검사:** prop `I15 …total, deterministic and pure`, `I15 …wrong kind is refused`; prop `runtime checkDecision accepts every decide() result`(위 전제 안에서 판정과 실행 중 검사가 서로 맞음).

### I16. 일지에는 평문 비공개 상태가 남지 않아요

- **형식:** 파일·IndexedDB 저장소에 쓰는 바이트 = `seal(AES-256-GCM, PBKDF2 키, encode(e))`. 파일 이름은 `keyOf` 해시, IndexedDB의 `#id` 칸은 무작위 UUID뿐이에요.
- **지키는 곳:** `src/journal/file.ts:23`, `src/journal/indexeddb.ts:46, 54`, `src/core/seal.ts`.
- **검사:** unit `journal.unit.ts:17`(파일에 평문 없음). IndexedDB는 실제 Chromium에서 `test/browser/plaintext.ts`(C-B3)가 봐요: 일지를 쓴 뒤 IndexedDB 덤프·저장소·프로필 파일을 여러 인코딩으로 뒤져 표지 0건, 암호화를 끈 대조군은 찾힘. `MemoryJournalStore`는 시험용이라 평문이에요.
- **참고:** 0.1.0-rc1까지는 `onEvent`·오류로 넘기는 항목에 평문 `nextPrivateState`가 들어 있었어요(앱이 로그로 남기면 평문이 디스크에 감). 12/20부터 I25가 막아요.

### I17. `retryAfterMs`는 `pending`일 때만 있고 0 이상이에요

- **형식:** `d.retryAfterMs ≠ ⊥ ⇔ d.outcome = pending`, 그때 `0 ≤ d.retryAfterMs = e.ttl + m − time`.
- **경계(문서로 남김):** 체인 시간이 정확히 `e.ttl + m`이면 아직 `pending`이고 `retryAfterMs = 0`이에요(버리는 건 `>`일 때). 안전한 쪽이라 그대로 둬요.
- **깨진 TTL(T10 2차 고침):** 전에는 `e.ttl`이 깨진 문자열이면 마감이 `NaN`이라 `pending`, `retryAfterMs = NaN`이었어요(이 조건 위반, 범위 밖으로 문서화만 함). 이제 `decide`가 `validTtl(e.ttl)`(`Date.parse`가 읽음)이 아니면 TTL 없음과 똑같이 `undecidable`(할 일 없음, `retryAfterMs` 없음)로 정해요(`src/core/decide.ts`, 판정표 3번 줄). 체인이 착지를 보여도 자동 저장하지 않아요(TTL 없음과 같음): 착지했으면 `resolve()`, 아니면 I21의 `discard(key, { force: true, reason })`. guard는 유효한 TTL만 적어서(I4 runtime) 파일 손상·다른 작성자일 때만 생겨요.
- **검사:** prop `I17`; prop `I17 unparseable TTL -> undecidable, no retryAfterMs (empty answer, FailEntirely, SucceedEntirely alike)`; unit `settle.unit.ts` "I21 damaged entries: … (undecidable incl. unparseable TTL, no NaN retryAfterMs …)"; model(`reconcile` 결과와 `CallNotStoredError`마다, 이제 **깨진 TTL 항목도 빼지 않고**).

### I18. 한 비공개 상태를 동시에 정리하는 쪽은 하나뿐이에요 (새로)

- **형식:** 같은 키 `k`에서 `settle`(reconcile·callTx 대기 뒤·resolve·discard 포함) 두 개의 [읽기 … 실행] 구간은 겹치지 않아요. 브라우저는 Web Locks, Node는 프로세스 안 잠금(`HELD`) + 프로세스 사이 일지의 `hold`(파일 일지: `<key>.hold`, T10 2차).
- **찾은 구멍:** Node `withLock`이 아무것도 잠그지 않았어요. 같은 프로세스에서 `reconcile` 두 번이 겹치면(시작 시 + 망 복구 시), 늦은 쪽이 옛 저장 상태를 읽은 채로 기다리는 동안 빠른 쪽이 저장·삭제하고, 새 호출이 착지해서 저장한 뒤, 늦은 쪽이 옛 후보를 그 위에 저장했어요. **착지한 SucceedEntirely 상태를 잃었어요**(합계 2여야 하는데 1). reg `I18`이 고치기 전 코드에서 실패해요.
- **고친 것:** `src/lock/owner.ts:9, 23-27` 프로세스 전체가 같이 쓰는 키 집합으로, 잡혀 있으면 `BUSY`. 그래서 Node에서도 대기 중인 `callTx`와 겹친 `reconcile`은 그 키를 `busy`로 돌려줘요(브라우저와 같은 동작). 12/20부터 집합은 `globalThis[Symbol.for('call-guard.held')]`에 있어서, 한 프로세스에 패키지 사본이 둘이어도(중복 `node_modules`, 묶음 + 원본) 같은 집합을 써요.
- **검사:** reg `I18`; unit `settle.unit.ts` "HELD shared across two copies"(`owner.ts`를 다른 URL로 두 번 불러온 두 사본: 한쪽이 잡은 키를 다른 쪽이 `BUSY`로 봄); model(같은 프로세스 동시 `reconcile` 둘, `callTx`+`reconcile` 동시).
- **프로세스 사이(T10 2차):** `JournalStore`에 선택 메서드 `hold(key)`를 두고, guard는 `Liveness.withLock` 안에서 그것도 잡아요(`src/guard.ts` `withLock`). `FileJournalStore.hold`는 `<key>.hold` 잠금 파일(완성된 임시 파일을 `link()`, 내용은 pid·호스트·실행 난수·시각)이고 기다리지 않아요: 살아 있는 다른 주인이 쥐고 있으면 `BUSY` → `reconcile`은 `busy`, `callTx`는 `PendingCallError`. 주인이 죽었으면(같은 호스트의 죽은 pid, 같은 pid의 다른 실행, 부팅 전, 깨진 내용) 바로 깨요. 나이 한도 `holdStaleMs`(기본 30분)는 **새로 적힌 뒤로** 센 시간이에요: 쥔 쪽이 `holdStaleMs / 3`마다 같은 내용에 시각만 바꿔 원자적으로(rename) 다시 적으니, 살아 있는 주인은 호스트와 상관없이 한도에 닿지 않아요(F2, Fable F 권장 3: F까지는 처음 잡은 시각부터 세서 같은 호스트의 살아 있는 주인도 30분 뒤 깨졌어요. 문서는 "다른 호스트"만 적었어요). unit `journal.unit.ts` "hold: a live holder keeps it past holdStaleMs (refreshed) …". 브라우저는 Web Locks가 이미 탭 사이라 `hold`가 없어요.
- **검사(프로세스 사이):** unit `journal-xproc.unit.ts` "guard takes the journal's cross-process hold: other process holding the key -> reconcile busy, callTx refused; released -> settles", "locks: …"; 2프로세스 시험 3경우 × 50회 × 씨앗 2개 모두 50/50(case 2·3의 `rec:busy`가 이 잠금). 변이 X13(guard가 `hold`를 안 잡음)을 unit이 잡아요.
- **남은 틈:** ① 프로세스마다 다른 일지 폴더, 또는 `hold`가 없는 직접 만든 `JournalStore`면 프로세스 사이는 못 막아요(I2 ①). ② 다른 호스트·잠금 깨기 경합은 I9 남은 틈과 같아요. ③ 충돌 직후 같은 호스트에서 pid가 재사용되면(다른 프로그램이 그 pid를 받음) 그 `hold`는 `holdStaleMs`까지 살아 있는 것으로 보여요(부팅 전 잠금은 `os.uptime()`으로 바로 깸). ④ 빌드·증명이 멈춘 채 **살아 있는** 프로세스는 `hold`를 계속 새로 적으니, 그 키는 그 프로세스가 끝날 때까지 다른 프로세스에서도 `busy`예요(F까지는 30분 뒤 넘겨받았어요; 안전 문제는 아님, README 한계 12). ⑤ `holdStaleMs`보다 오래 멈춘(얼어붙은) 프로세스의 `hold`는 깨지고, 그 프로세스가 깨어나 계속하면 겹칠 수 있어요(새로 적기는 내용이 아직 자기 것일 때만 하지만, 확인과 rename 사이는 원자적이지 않아요). 0.1.0-rc3부터: 새로 적다가 남의 내용을 보면 `hold`를 잃은 것으로 표시하고 새로 적기를 멈추며, `callTx`는 보내기 직전(`submitting` 적기 전)에 그 표시와 파일을 보고 잃었으면 보내지 않아요(`PendingCallError`, 항목은 보내기 전이라 지움; unit `journal.unit.ts` "callTx under a hold taken over …", 변이 X17). 그 확인과 실제 보내기 사이의 창은 남아요. `holdStaleMs`는 유한한 양수만 받고 새로 적는 간격은 `2**31-1`ms로 묶어요(Fable F2 권장 2).

### I19. 메모리 속 항목은 일지보다 앞서지 않아요 (새로)

- **형식:** guard가 들고 있는 `entry`에 대해, 모든 `await` 지점에서 `entry = J(k)` 또는 `entry`가 `J(k)`보다 뒤처짐(앞서지 않음). `CallNotStoredError(entry, outcome)`가 항목을 남긴다고 말하면 `J(k).id = entry.id ∧ J(k).phase = entry.phase`.
- **찾은 구멍:** `update()`가 `journal.put` **전에** 메모리 항목을 바꿨어요. `submitting` 쓰기가 실패하면(디스크 가득·IndexedDB 오류, 아무것도 안 보냄) 메모리는 `submitting`, 일지는 `built`. 그래서 ① 보내지도 않은 거래를 "`pending`, 아직 들어갈 수 있음"이라고 알렸고 ② 살아 있는 이 프로세스가 주인인 `built` 항목이 남아 Node에서 그 상태를 **30분(`maxBuildMs`) 막았어요.** reg `I19`가 고치기 전 코드에서 실패해요.
- **고친 것:** `src/guard.ts:143-148` 새 항목을 만들어 저장한 뒤에야 메모리에 반영해요.
- **검사:** reg `I19`; model(`CallNotStoredError`마다 일지와 대조).

### I20. 끝난 `callTx`는 살아 있는 예약을 남기지 않아요 (새로)

- **형식:** `callTx`가 (어떤 결과든) 끝나면 `¬∃e ∈ J: pre(e) ∧ alive(e.owner) ∧ e.owner = 이 프로세스`.
- **왜:** 남으면 끝난 호출이 같은 상태의 다음 호출을 `maxBuildMs`(30분) 동안 막아요(Node; 브라우저는 잠금이 풀려 곧 넘겨받음).
- **지키는 곳:** `src/guard.ts:287`.
- **검사:** model(매 `callTx` 뒤).
- **남은 틈(고치지 않음):** 제출 전 실패 뒤 `journal.remove` 자체가 실패하면 `.catch(() => {})`로 삼키고 예약이 남아요. model이 처음 찾았고, 지금은 이 경우만 model에서 알려진 틈으로 빼 두었어요. 고치려면 "이 프로세스에서 끝난 호출 id"를 liveness가 알아야 해서 작은 수정이 아니에요.

### I21. 모든 항목에는 빠져나갈 길이 있어요 (새로, 16진수 길은 막음, 손상된 항목은 12/20 `discard(key, { force: true, reason })`)

- **형식:** 모든 `e ∈ J`에 대해, 체인이 답하는 한 `reconcile`·`resolve`·`discard` 중 하나가 언젠가 `e`를 지울 수 있어요. 나눠 보면:
  - 읽을 수 없음 → `discard(k)`. 다른 망 → `discard(k)`(I14).
  - `stuckReason(e) = null`(guard가 쓰는 꼴) → 체인이 TTL+여유 넘어 답하면 `decide`가 지우거나(`delete`/`save`), 체인이 착지(`SucceedEntirely`·`FailFallible`)를 보여서 `undecidable`/`conflict`로 `resolve`에 남겨요. 제출 전 항목은 주인이 죽거나 `maxBuildMs`가 지나면 지워요.
  - `stuckReason(e) ≠ null`(**손상된 항목**: 제출된 항목인데 번호 없음·16진수 번호 없음·TTL 없음·깨진 TTL, 또는 제출 전 항목인데 `owner` 없음·`updatedAt` 깨짐) → `discard(k, { force: true, reason })`. 단 16진수 번호가 있고 체인이 착지를 보이면 거부하고 `resolve`로 가요(번호만 있으면 `resolve`는 TTL 없이도 돼요).
  - 그 전제로 guard가 적는 번호는 모두 16진수예요: `phase(e) ∈ {submitting, submitted} ⇒ e.txIds ≠ ∅ ∧ ∀t ∈ e.txIds: t ∈ [0-9a-fA-F]+`. 그래서 guard가 쓴 항목은 `stuckReason = null`이에요(I4·I21 runtime).
- **막은 길 1 (16진수, 12/20):** 인덱서는 16진수 번호만 묻고, 16진수가 하나도 없으면 답 없음(던짐)이에요. 그래서 `inspect()`가 16진수 아닌 번호를 주면 그 항목은 영원히 `offline`이었어요. 이제 제출 래퍼가 `submitting`을 적기 **전에** 번호를 걸러요(`src/guard.ts:259-263`): 앞의 `0x`를 떼서 16진수면 뗀 값을 적고(`normTxId`, `src/core/invariants.ts:37`), 아니거나 번호가 없으면 **보내지 않고** 던져요(항목은 `built`라 지워짐). 노드가 돌려준 번호가 16진수가 아니면 그 번호만 적지 않아요(`:257-259`). `checkSubmittable`이 제출 직전에 한 번 더 봐요(I21 runtime, `src/core/invariants.ts:68`).
- **막은 길 2 (손상된 항목, 12/20 T10):** 0.1.0-rc1까지는 같은 망의 손상된 항목이 `decide`에선 `undecidable`/영원한 `pending`/`offline`, `resolve`는 착지가 안 보여 거부, `discard`는 같은 망이라 거부 → 빠져나갈 길이 없었어요(그 상태의 다음 호출이 영원히 막힘). 이제 `discard(key, { force: true, reason })`(`src/guard.ts:384-419`):
  - **조용히 돌지 않아요:** guard가 스스로 부르지 않아요. `force: true`와 비지 않은 `reason`이 둘 다 있어야 하고(없으면 거부, 아무것도 안 바뀜), `force` 없이 부르면 거부하면서 이 탈출구와 이유(`stuckReason`)를 알려요. 지우면 `resolved` 사건(`action: 'force-discard'`, `entry`: 동결 사본 `EntryInfo`, `detail`: 손상 이유 + `reason`)을 내고 같은 기록(`DiscardRecord`)을 돌려줘요. 기록은 사건과 반환값에 남아요. 일지 자체에는 남기지 않아요(키마다 한 항목이라 남기면 다음 호출을 막아요).
  - **정할 수 있는 항목엔 안 써요:** `stuckReason(e) = null`이면 거부(`use reconcile() or resolve()`). 16진수 번호가 있으면 체인에 먼저 물어요: 답이 없으면 거부, 답의 망이 다르면 거부, `SucceedEntirely`·`FailFallible`이면 거부(`use resolve()`). 빈 답이나 `FailEntirely`일 때만 지워요. 망은 `discard`처럼 `genesis()`로 먼저 봐요(인덱서가 내려가 있으면 거부, I7).
  - **비공개 상태는 건드리지 않아요.** 후보 상태(`nextPrivateState`)는 항목과 함께 사라져요. 필요하면 지우기 전에 앱이 자기 `JournalStore`에서 직접 읽어요(guard 밖, I25 범위 밖).
  - 판정 함수 `stuckReason`(`src/core/invariants.ts`)는 `decide`를 바꾸지 않아요. (T10 2차: 깨진 TTL은 이제 `decide`에서도 `undecidable`, I17.)
  - `doctor`(`bin/call-guard.ts`)는 `stuckReason`이 이름을 붙이는 항목마다 `stuck:` 줄에 이유와 `guard.discard('<key>', { force: true, reason: '<why>' })` 안내를 보여 줘요(unit `doctor.unit.ts` "doctor on stuck entries").
- **검사:**
  - unit `settle.unit.ts` "I21 damaged entries"(손상된 꼴 10가지가 `reconcile`만으로는 `undecidable`/`offline`/`busy`로 남음, 깨진 TTL은 T10 2차부터 `undecidable`), "I21 force discard needs { force: true } and a reason"(거부·사건 없음·일지 그대로), "I21 force refused"(정할 수 있는 항목, 살아 있는 주인, 체인이 착지를 보임, 체인 못 물음 → 거부, 항목 남음), "I21 landed tx with a broken TTL leaves through resolve()", "I21 force discard removes all 8 stuck shapes"(사건 = 반환값, 동결 사본, 후보 상태 표지 없음, 비공개 상태 그대로, 이미 없으면 `null`·사건 없음).
  - prop A `I21 every entry stuckReason() does not name has a way out once the chain answers`(손상된 꼴을 섞은 무작위 항목 3000개: `stuckReason = null`이면 TTL+여유 뒤 답에 `decide`가 지우거나 착지로 `resolve`에 남김; 번호·TTL이 없거나 깨진 항목은 빈 답으로 절대 안 지움).
  - prop B `I21 force discard over 500 random journals`(건강한·손상된 항목을 섞은 일지에서 `reconcile` 전후로 `force`를 시도: 지우면 언제나 `stuckReason ≠ null`이고 체인이 착지를 안 보이고 비공개 상태 그대로, 사건에 `reason`과 동결 사본; 거부하면 일지·상태 그대로; 끝에 `resolve('drop')`까지 하면 일지가 **언제나 빔**).
  - model: `damage` 단계(번호 없앰·16진수 아닌 번호·TTL 없앰·깨진 TTL)와 `force` 단계를 섞고, `force`가 `stuckReason = null`인 같은 망 항목을 지우면 위반. 마무리(I24 뒤)에서 남은 항목마다 `discard`(다른 망)·`force`(손상, "use resolve"면 `resolve('drop')`)·`resolve('drop')`(착지)를 해서 **하나라도 실패하거나 남으면 I21 위반**.
  - 변이 확인(2026-12-20): ① `force`면 `stuckReason` 검사를 건너뛰게 → unit "force refused", prop B, model 모두 잡음. ② 착지 거부 줄을 없앰 → unit, prop B가 잡음. ③ `stuckReason`이 깨진 TTL을 못 보게 → unit, prop A가 잡음.
- **남은 틈(한계로 둠):**
  - 인덱서가 뒤처져서 착지한 거래를 아직 못 보여 주면(지표 지연, 따라잡는 중), 깨진 TTL + 16진수 번호 항목을 `force`가 지울 수 있어요. TTL이 깨져서 "TTL+여유까지 기다림"을 쓸 수 없기 때문이에요. 사람이 `reason`을 적고 고르는 손실이고, model은 이 경우를 사람 몫으로 셉니다. 이유: 깨진 TTL로는 체인 증명이 원리적으로 불가능해요.
  - 직접 만든 `ChainReader`가 16진수 아닌 번호에도 답한다면 그 항목은 실제로는 정할 수 있는데 `stuckReason`은 손상으로 봐요(번호를 묻지 않고 `force` 허용). guard는 그런 번호를 쓰지 않으니 외부 작성자일 때만이에요.
  - 제출 전 손상된 항목을 `force`로 지우는 순간 다른 프로세스가 같은 호출을 만들고 있었다면, 그 호출은 다음 `put`에서 항목을 다시 만들어요(`put`은 `J(k) = ⊥`이면 씀). 잃는 것은 없지만 I6의 `create` 경로를 거치지 않아요. guard는 `owner` 없는 항목을 쓰지 않아요.

### I22. 사건은 이미 저장된 사실만 알려요 (새로)

- **형식:** `emit(journal, e) ⇒ J(k).phase ≥ built`, `emit(submitted, e) ⇒ J(k).phase = submitted`, `emit(settled, stored|dropped)`는 저장·삭제가 끝난 뒤에만.
- **지키는 곳:** `src/guard.ts:251, 277`와 `settle` 뒤의 `emit`. `resolved` 사건(`resolve`·`discard`·`force`)은 `journal.remove`가 끝난 뒤에만 나가요(`:372-373`, `:391-417`).
- **검사:** model(`journal`·`submitted` 사건마다 일지 확인); unit `settle.unit.ts` "I21 force discard removes all 8 stuck shapes"(`resolved` 사건 = 지운 뒤의 반환값), "refusals change nothing and emit nothing".
- **빈 곳:** 제출 전 실패·노드 거절로 지운 항목, 죽은 주인의 예약을 넘겨받으며 지운 항목에는 `settled` 사건이 없어요(`src/guard.ts:230-233, 287`). 안전 문제는 아니고 화면·측정(`windowMs`)이 그 경우를 못 봐요. (`callTx` 정리 중 저장소가 던진 경우는 12/20부터 `settled`/`offline` 사건이 나가요.)

### I23. 한 항목의 실패가 다른 항목의 정리를 막지 않아요 (새로, 12/20 고침)

- **형식:** `reconcile()`에서 항목 `a`의 `settle`이 던져도 `b ≠ a`는 정리돼요. `a`는 일지에 남고 결과는 `offline`이에요. `InvariantError`였다면 모든 항목을 본 뒤 다시 던져요.
- **지키는 곳:** `reconcile`의 항목별 `try`(`src/guard.ts`).
- **검사:** unit `test/settle.unit.ts` "I23 one failing entry".

### I24. 체인이 답하고 TTL+여유가 지나면 사람 몫만 남아요 (새로)

- **형식:** 인덱서가 답하고, 모든 주인이 죽었고, 체인 시간이 모든 `e.ttl + m`을 넘은 뒤 `reconcile`을 하면, 남는 항목의 결과는 `{foreign, undecidable, conflict}`뿐이에요. 손상된 항목(`stuckReason ≠ null`, guard가 쓰지 않는 꼴)은 이 조건 밖이고 I21이 맡아요.
- **검사:** model 각 시나리오 끝의 마무리 단계(손상된 항목 제외), 이어서 I21 마무리(남은 항목 모두 사람 몫으로 지워짐).

### I25. 평문 비공개 상태는 오류·사건으로 나가지 않고, 호출자가 쥔 객체는 일지와 이어져 있지 않아요 (새로, 2차 필수 2)

- **형식:** guard가 밖으로 주는 모든 항목 `x`(`PendingCallError.entry`, `CallNotStoredError.entry`, `GuardEvent`의 `entry`, `reconcile()` 결과의 `entry`, `pending()`의 `entries`)에 대해 `x = entryInfo(e)`: `'nextPrivateState' ∉ x`, `Object.isFrozen(x) ∧ Object.isFrozen(x.txIds) ∧ Object.isFrozen(x.owner)`, 그리고 `x`는 guard가 들고 있는 `entry`나 저장소 값과 같은 객체가 아니에요. 남는 칸: `key, id, contractAddress, privateStateId, circuitId, phase, prevHash, nextHash, txIds, ttl, network, createdAt, updatedAt, owner`. 따라서 호출자가 `x`를 무엇으로 바꾸려 해도 다음 일지 쓰기 `J(k)`는 그대로예요.
- **왜:** 앱은 오류와 사건을 흔히 로그·오류 보고 서비스로 보내요. 거기 평문 후보 상태(비밀 키 등)가 들어 있으면 I16(일지는 암호화)이 무의미해져요. 그리고 0.1.0-rc1의 사건은 guard가 다음 `update()`에서 펼쳐 쓰는 **바로 그 객체**를 줬어요: `onEvent`에서 `entry.phase`나 `nextHash`를 고치면 다음 일지 쓰기에 그대로 들어갔어요(I12·I13을 밖에서 깰 수 있었음).
- **지키는 곳:** `entryInfo`(`src/core/types.ts:35-43`), 오류 생성자(`src/guard.ts:30-45`), 사건(`:251, 277, 290, 298, 338-339`, discard `:391`), `pending()`(`:422`). 형은 `EntryInfo`(읽기 전용, `nextPrivateState` 없음).
- **검사:** unit `calltx.unit.ts` 14번: 후보 상태에 표지(`CANDIDATE-SECRET`, 바이트 `deadbeef`)를 넣고, 파일 전체 시나리오(1–13번)의 모든 사건·오류 + `reconcile` 결과 + `pending()`을 `JSON.stringify`(bigint·바이트도 펼침)해서 표지와 `nextPrivateState`가 없는지 봐요. `journal` 사건 처리기가 `phase`·`nextHash`·`circuitId`·`txIds`·`owner`를 바꾸려 해도 실패하고, 그 뒤 일지 쓰기(`built → submitting → submitted`)가 원래 값인지 봐요. `CallNotStoredError.entry`를 고치려 해도 일지 항목이 그대로인지 봐요. model: 모든 사건·`callTx` 오류·`reconcile` 결과마다 "동결 사본이고 `nextPrivateState`와 후보 상태 칸(`from`)이 없음"을 봐요.
- **변이 확인(2026-12-20):** `journal` 사건에 실제 `entry`를 주게 되돌리면 model 첫 시나리오에서 I25 위반, unit 14번도 실패.
- **범위 밖:** `JournalStore`는 호출자가 직접 만든 객체라 그걸 읽으면(`FileJournalStore.list()`) 평문이 나와요. `doctor`는 T10 2차부터 `FileJournalStore.open(dir, pw, { readOnly: true }).listInfo()`(`EntryInfo`, 평문 없음)만 써요. guard를 거치지 않는 길이라 이 조건 밖이에요. `InvariantError`·그 밖의 오류 메시지에는 항목이 들어가지 않아요. `owner`(pid, 호스트, 실행 난수)는 남겨요: 비공개 상태가 아니고 `busy` 진단에 써요.

### I26. 일지에 적거나 해시로 비교하는 비공개 상태는 코덱이 정확히 되살리는 값뿐이에요 (새로, Fable F 필수 1)

- **형식:** 값 범위 `V` = `null`, 불리언, 문자열, 유한한 수(`-0` 제외), `bigint`, `Uint8Array`(정확히 그 원형; `Buffer`·하위 클래스 아님), 빈 칸·덧붙은 속성 없는 배열, 원형이 `Object.prototype`이나 `null`인 객체(자기 속성이 모두 열거 가능한 문자열 열쇠의 데이터 속성)로 이것들을 담은 것. 단 열쇠가 코덱 표지 `$b`나 `$u` **하나뿐인** 객체, 순환, 맨 위가 아닌 자리의 `undefined`는 빼요(맨 위의 `undefined`·`null`은 "아직 상태 없음"이고 둘은 같은 값으로 봐요). 그러면:
  - `x ∈ V ⇒ decode(encode(x))`가 `x`와 같은 값(깊은 비교; `null` 원형은 `Object.prototype`으로 돌아옴).
  - `x, y ∈ V ⇒ (h(x) = h(y) ⇔ x = y)`. `h`는 열쇠를 정렬한 정규 문자열의 SHA-256이라 **열쇠 순서와 무관**해요(Fable F 권장 5).
  - `callTx`는 `S(k)`(바탕)와 `nextPrivateState`(후보)가 둘 다 `V`일 때만 `built`를 적어요. 아니면 `JournalValueError`(경로 `path`, 종류 `kind`)를 던지고, 그때 항목은 `reserved`라 지워지고 노드에는 아무것도 가지 않아요.
  - `settle`은 체인이 `SucceedEntirely`를 보일 때 읽은 `S(k)`가 `V` 밖이면 해시로 정하지 않아요: `o.storedHash`를 어떤 해시와도 같지 않은 표지(`out-of-range:<path>`)로 두어 `decide`가 `conflict`(할 일 없음, 항목 남음)를 골라요. 바탕·후보는 `V`라서 범위 밖 값은 둘 다와 다르니 I2의 `conflict` 정의와 맞아요. `detail`에 경로를 적어요.
  - `resolve(k, { set: x })`는 `x ∉ V`면 아무것도 읽거나 쓰기 전에 `JournalValueError`.
- **왜:** `encode`는 `bigint`·`Uint8Array`만 따로 적고 나머지는 `JSON.stringify`에 맡겨서, `Map`·`Set`·`Date`·클래스 인스턴스는 내용과 상관없이 `{}`, `NaN`·`Infinity`는 `null`이 됐어요. 그래서 ① 호출이 `Map` 안만 바꾸면 `prevHash = nextHash`라 착지 뒤 "already saved"로 **저장 없이** 일지를 지웠고(끊김 없이도 새 상태를 잃음), ② 끊긴 뒤 `reconcile`은 일지에서 되읽은 `{}`를 저장해 상태를 **망가뜨렸어요**. I5의 다시 읽기 검사도 같은 해시라 못 봤어요. midnight-js의 Level 공급자는 superjson으로 이런 값을 그대로 저장하니 SDK에서는 정상인 상태예요. 코덱을 넓히는 대신(일지 형식이 바뀜) 닫힌 실패로 막았어요.
- **지키는 곳:** `src/core/codec.ts` `assertJournalable`·`JournalValueError`·`canonical`, `src/core/hash.ts` `stateHash`(정규 문자열), `src/guard.ts:247, 250`(`callTx`: 바탕은 빌드 전, 후보는 `built` 전), `:174-180, 186`(`settle`), `:356`(`resolve`).
- **검사:** unit `test/journalable.unit.ts`: 범위(허용 22꼴, 거부 26꼴과 경로), 열쇠 순서 무관 해시·왕복, `callTx`의 후보에 `Map`·`Set`·`Date`·클래스·`NaN` → `JournalValueError`(경로), 노드 호출 0, 일지 0, 사건 0, 다음 평범한 호출은 저장됨; 바탕에 `Map` → 빌드 전에 거부; 대기 중 앱이 `Map`을 써 넣은 뒤 `reconcile` → `conflict`(경로가 `detail`에), 저장소 그대로, 항목 남음; `resolve({ set: Map })` 거부, `resolve('store')`는 저장; 열쇠 순서가 바뀐 저장 상태도 `stored`. prop `I26 allowed range …`(왕복), `I26 stateHash injective …`(무작위 두 값: 해시가 같음 ⇔ 값이 같음, 작은 잎 도메인으로 `1`·`1n`·`"1"`, `[]`·`{}`, 바이트·배열, 표지 비슷한 열쇠가 실제로 만남), `I26 a value outside the range anywhere inside is refused with its path`. unit `hash.unit.ts`(정규 문자열 고정). 변이 X14(`callTx`의 검사 두 줄 뺌)·X15(`settle`이 범위 밖 저장 상태도 해시로 판정)를 `journalable.unit.ts`가 잡아요(`test/logs/mutants-F2.txt`).
- **옮기는 법(사용자):** 상태에 `Map`·`Set`·`Date`·클래스 인스턴스·`Buffer`가 있으면 평범한 객체·배열로 바꿔 저장하세요(예: `Map` → `[[k, v], …]` 또는 문자열 열쇠 객체, `Set` → 배열, `Date` → 밀리초 수, `Buffer` → `new Uint8Array(buf)`). README "전제와 한계" 참고.
- **해시가 바뀜(판 올림 주의):** `stateHash`가 열쇠를 정렬하므로 rc1이 남긴 일지 항목의 `prevHash`·`nextHash`는 열쇠가 이미 정렬된 상태가 아니면 새 해시와 달라요. 그런 항목은 `conflict`(안전한 쪽, `resolve()`로 정함)가 돼요. `resolve(key, 'store')`는 rc2까지 일지의 `nextHash`(rc1 해시)와 비교해서 저장한 뒤 거짓 I5 오류를 냈어요. 0.1.0-rc3부터 방금 쓴 값의 `stateHash`와 비교해요(Fable F2 권장 1; unit `journalable.unit.ts` "rc1 entry …", 변이 X16). 올리기 전에 rc1로 `reconcile()`해서 일지를 비우는 게 깔끔해요.
- **기계로 못 보는 것:** 실제 DApp 상태에 이런 값이 얼마나 흔한지는 조사하지 않았어요(Fable 검토도 추론). 범위는 닫힌 쪽이라, 예전에 조용히 통과하던 상태(예: 바이트를 `Buffer`로 든 상태)가 이제 `JournalValueError`로 멈춰요.

### I27. 다른 계정의 항목은 이 계정 저장소에 저장하지도, 지우지도 않아요 (새로, rc4, Fable 분류 A11)

- **형식:** `otherScope(e, s) := e.scope ≠ ⊥ ∧ e.scope ≠ s`(`s = o.scope`, guard의 `GuardOptions.scope`). 그러면 제출 전·뒤 모두 `otherScope(e, o.scope) ⇒ d = {outcome: foreign, action: none}`. 관측 종류 검사(I15) 다음, 다른 어떤 판정보다 먼저예요. `resolve(k, …)`는 `otherScope(J(k), s)`면 아무것도 읽거나 쓰기 전에 거부해요. `discard(k)`도 거부해요(다른 망 항목이어도). `discard(k, { force: true, reason, allowOtherScope: true })`만 그 뒤의 규칙(다른 망 항목은 지움; 이 망이면 I21: 손상된 항목만, 착지했으면 거부, 체인 못 물으면 거부)으로 계속 가요. rc4는 `force`만으로 계속 가서, 다른 계정의 멀쩡한 항목도 다른 망 것이면 지웠어요(Fable F4 권장 3, rc5에서 좁힘). `scope`가 있으면 `e.scope = s`로 적고 키에 섞어요: `keyOf(c, p, s) = sha256(s \0 c \0 p)`.
- **왜:** 일지 키가 (계약, 비공개 상태 id)뿐이라, 두 계정이 한 일지 저장소(같은 IndexedDB 이름·비밀번호, 같은 폴더)를 쓰면 계정 B의 `reconcile`이 계정 A의 항목을 B의 저장소(midnight-js의 비공개 상태 저장소는 계정별, `levelPrivateStateProvider({ accountId })`)와 비교했어요. 두 계정의 시작 상태가 같으면(`{ votes: 0 }` 같은 정해진 초기값) `prevHash`가 맞아 **A의 후보를 B 저장소에 저장하고 A의 항목을 지웠어요**(A는 상태를 잃고 B는 틀린 상태). 시작 상태가 다르면 `conflict`였지만 B가 `resolve('drop')`하면 A의 후보가 사라졌어요. 재현: Fable `/tmp/astra-triage/acct.ts`(rc3 `src/` 그대로), unit `settle.unit.ts` "I27 repro without scope …"(같은 상태 → `stored`·B 저장소에 A 후보·A 항목 지워짐, 다른 상태 → `conflict`).
- **고친 것:** `GuardOptions.scope`(권장: `walletProvider.getCoinPublicKey()`, SDK의 `accountId`와 같은 값, 또는 앱의 계정 id). 비밀이 아니라 `EntryInfo`에도 실려요. 다른 계정 항목은 체인에 묻지도, 이 계정 저장소를 읽지도 않아요.
- **지키는 곳:** `src/core/decide.ts:49-52, 64, 70`(`otherScope`, `foreign`), `src/core/invariants.ts:81`(`checkDecision`, 저장·삭제 전), `src/guard.ts:193-206`(settle 관측), `:236, 251`(키·항목), `:253-258`(올림: 옛 항목이 있으면 자리 안 잡음), `:394`(resolve), `:440`(discard), `src/core/hash.ts:46`(`keyOf`).
- **검사:** unit `settle.unit.ts` "I27 …" 5줄(두 경우: B의 `reconcile` → `foreign`, B 저장소 그대로, A 항목 남음, B의 `resolve`·`discard`·`force` 거부, B의 같은 쌍 호출은 B에 저장, A의 `reconcile` → A에 저장; `scope` 없는 guard도 `scope` 있는 항목은 `foreign`; 올림: 옛 항목이 새 호출을 막고 `scope` guard가 예전처럼 정리; rc5: 읽을 수 없는 옛 항목·옛 자리 `get()`의 `EIO` → 새 호출 거부, 전송 0; 다른 계정 + 다른 망 항목의 `force`는 `allowOtherScope` 없이 거부); prop `I27 another account => foreign, no action`(그리고 `scope` 없는 항목은 guard의 `scope`와 상관없이 예전과 같은 판정), `runtime checkDecision accepts …`, `runtime checkDecision rejects 8 …`(다른 계정 저장·삭제 → `InvariantError('I27')`); model(시나리오 3개 중 2개에서 `scope`를 주고 `account` 단계로 계정 A↔B 전환, 계정마다 저장소, 시작 상태 같음; 다른 계정 후보를 저장하면 위반, `xresolve`로 다른 계정 항목 `resolve`·`discard`가 받아지거나 무엇이든 바뀌면 위반, 마무리는 계정마다 따로) + 고정 시나리오 1개(A11 재현) + 올림 고정 시나리오 2개(rc5, F4 권장 8: `scope` 없는 guard의 호출이 착지 뒤 저장 전에 죽고 `upgrade` 단계로 `scope` guard가 시작; 옛 항목이 있는 쌍의 `scope` 호출이 나가면 위반, 옛 자리 읽기 `EIO` 중에도; `fastDrop`·아직 착지 안 한 옛 항목 변형); 변이 X18(decide의 범위 검사 두 줄과 settle의 조회 생략을 뺌)을 `settle.unit.ts`·`invariants.prop.ts`가 잡아요; X19(올림 검사의 `.catch(() => null)` 되살림)·X21(`allowOtherScope` 확인 뺌)도 덤 변이; 실제 Chromium `test/browser/run.ts` 7번(한 프로필에 두 계정).
- **호환(옛 항목):** `scope` 없는 항목(rc3 이하, 또는 `scope` 없이 만든 guard)은 예전 키 그대로고 판정도 예전과 같아요(`scope`를 준 guard도 정리해요). 그래서 **`scope` 없이 쓰던 시절의 항목에는 이 보호가 없어요.** 올리기 전에 원래 계정으로 `reconcile()`해서 일지를 비우는 게 깔끔해요. 반대로 `scope` 있는 항목은 `scope` 없는 guard에게도 `foreign`이라, 한 번 `scope`를 주기 시작하면 계속 줘야 해요.
- **남은 틈:** ① `scope`를 안 주면 rc3과 같아요(A11 그대로): 한 일지 저장소를 여러 계정이 볼 수 있으면 꼭 줘야 해요(README 전제). ② `scope` 값이 계정을 제대로 가르는지는 앱 몫이에요(같은 값을 두 계정에 주면 보호 없음). 반대 방향도 전제예요: **`scope`가 다르면 비공개 상태 저장소도 달라야 해요.** 한 저장소를 두 `scope`(같은 계정의 `scope` 값을 바꿈, Fable F4 탐침 P2)나 `scope` 있는 guard와 없는 guard(`scope`를 주다가 뺌, P1)가 쓰면 서로 막지 못해 한 상태에 열린 호출이 둘이 되고, 두 후보가 같으면 둘째 정리가 `stored`로 조용히 지나가요(다르면 `conflict`). 코드로 막지 않기로 했어요(rc5 결정): 일지는 두 `scope`가 같은 저장소를 쓰는지(잘못 씀) 다른 저장소를 쓰는지(두 계정, 바른 쓰임) 가를 수 없어서, 막으면 두 계정 쓰임(이 불변 조건의 목적)을 깨요. `scope`를 뺄 때만 막는 검사(`scope` 없는 호출마다 일지 전체를 훑음)는 기본 경로 모든 호출에 `list()`와 그 실패 경로를 더하는 데 비해 잘못 쓴 경우 하나만 막아서 넣지 않았어요. 대신 README 전제 넷째·한계 14에 "`scope`를 바꾸거나 빼기 전에 옛 설정으로 `reconcile()`해서 일지를 비움"을 적었어요. ③ 키는 `\0`으로 이어 붙여요: `scope`나 계약 주소, 비공개 상태 id에 `\0`이 들어 있으면 이론상 다른 쌍과 키가 겹칠 수 있어요(I6의 `create`가 막으니 덮어쓰지는 않고 `PendingCallError`). ④ 실제 Lace 계정 전환에서 DApp이 일지·저장소를 어떻게 여는지는 시험하지 않았어요(가짜 SDK·실제 Chromium 가짜 인덱서까지).

---

## 조건별 검사 대응표 (C-A2, 2026-12-20 T10, F2에 I26, rc4에 I27 더함)

어긴 채 둔 조건은 없어요. 남은 틈은 각 절의 "남은 틈"·"기계로 못 보는 것"에 이유와 함께 있어요. 시험 이름은 `npm test` 출력의 `ok …` 줄 앞부분이에요.

| ID | 검사 종류 | 시험 이름 (또는 실행 중 검사) | 남은 틈 / 기계로 안 봄 |
|---|---|---|---|
| I1 | prop, reg, unit, runtime, model | prop `I1 delete only with chain proof…`, `I1 time-monotone…`, `I1 FailEntirely…`; reg `indexer: time from R1…`; unit `calltx.unit.ts` 6–6d, `settle.unit.ts`; runtime `checkDecision`; model | 부하 분산기 뒤 복제본, 인덱서 전제, 거절 문구 |
| I2 | prop, runtime, model, 2proc | prop `I2/I8 save only on SucceedEntirely…`; runtime `checkDecision`; model `external`; `twoproc.ts` 덮어쓰기 감지기(50/50 × 3 × 2) | 다른 일지 폴더·`hold` 없는 저장소, 다른 호스트 30분 한도 |
| I3 | runtime, unit, model | runtime `checkSubmittable`; unit `journal.unit.ts` "I3 file journal"(소금·create = 임시 fsync → link → 디렉터리 fsync); model 가짜 노드 | 실제 전원 차단, 디렉터리 fsync 못 하는 곳, `link()` 못 하는 파일 시스템(던짐) |
| I4 | runtime, model | runtime `checkSubmittable`; model 일지 `put`·노드 | — |
| I5 | runtime, reg, unit, model | runtime `invariant('I5')`; reg `I5 runtime`; unit `settle.unit.ts` "I5 resolve", `calltx.unit.ts` 13 | — |
| I6 | unit, model, 2proc | unit `calltx.unit.ts` 2, `journal-xproc.unit.ts` "2 processes x 400 …", "empty journal file …"; `repro-empty-create.ts`; `twoproc.ts` case 1; model 키 검사 | `link()`·`rename()` 원자성 전제 |
| I7 | prop, runtime, model | prop `I7 no chain answer => no action`; runtime `checkDecision`; model 인덱서 내림 전후(discard·force 포함) | — |
| I8 | prop, runtime, model | prop `I2/I8…`; runtime `checkDecision`; model 저장 이력 | — |
| I9 | unit, model, 2proc | unit `settle.unit.ts` "remove/put by entry id", `journal-xproc.unit.ts` "put/remove id-conditional …", "locks: …"; `repro-stale-remove.ts`; `twoproc.ts` case 3; model `put`/`remove` | 잠금 깨기 3자 경합, 다른 호스트 30초 한도 |
| I10 | unit, model | unit `calltx.unit.ts` 9; model TTL 없는 거래 | — |
| I11 | unit, model | unit `settle.unit.ts` "resolve refused…"; model 무작위 `resolve` | — |
| I12 | runtime, reg, model | runtime `checkTransition`; reg `I12/I13 runtime`; model | — |
| I13 | runtime, reg, model | I12와 같음 | — |
| I14 | prop, runtime, reg, unit, model | prop `I14 another network…`; reg `indexer: …genesis not cached`; unit "answer without network", "discard: other-network entry yes…"; model `reset` + 고정 시나리오 4 | 직접 만든 `ChainReader`가 망을 안 주면 영원히 `offline`(안전한 쪽) |
| I15 | prop | prop `I15 decide is total…`, `I15 an observation of the wrong kind…`, `runtime checkDecision accepts every decide() result` | — |
| I16 | unit, browser | unit `journal.unit.ts` 평문 없음; 실제 Chromium `test/browser/plaintext.ts`(C-B3: IndexedDB 덤프·저장소·프로필 파일에 표지 0건, 대조군은 찾힘) | — |
| I17 | prop, unit, model | prop `I17 retryAfterMs…`, `I17 boundary`, `I17 unparseable TTL -> undecidable…`; unit `settle.unit.ts` "I21 damaged entries"; model(깨진 TTL 포함) | — |
| I18 | reg, unit, model, 2proc | reg `I18 concurrent settle…`; unit "HELD shared across two copies", `journal-xproc.unit.ts` "guard takes the journal's cross-process hold …"; model `reconcile2`·`race`; `twoproc.ts` 3경우 | 다른 일지 폴더·`hold` 없는 저장소, pid 재사용(30분 한도), 다른 호스트 |
| I19 | reg, model | reg `I19 journal write fails before submit…`; model `CallNotStoredError` 대조 | — |
| I20 | model | model 매 `callTx` 뒤 | 제출 전 실패 뒤 `journal.remove` 실패 시 예약 남음(`maxBuildMs` 뒤 풀림) |
| I21 | runtime, unit, prop, model | runtime `checkSubmittable`(16진수); unit `calltx.unit.ts` 12, `settle.unit.ts` "I21 …" 5줄; prop `I21 every entry stuckReason()…`, `I21 force discard over … random journals`; model `damage`·`force` + I21 마무리 | 인덱서가 뒤처진 동안 깨진 TTL 항목의 `force`(사람이 고르는 손실), 비16진수에 답하는 직접 만든 리더 |
| I22 | model, unit | model 사건마다 일지 확인; unit "I21 force discard removes all 8 stuck shapes" | 제출 전 실패·넘겨받기로 지운 항목엔 `settled` 사건 없음(안전 문제 아님) |
| I23 | unit | unit `settle.unit.ts` "I23 one failing entry" | — |
| I24 | model | model 마무리 단계 | 손상된 항목은 범위 밖 → I21 |
| I25 | unit, model | unit `calltx.unit.ts` 14; model 모든 사건·오류·결과 | `JournalStore`를 직접 읽는 길(guard 밖) |
| I26 | unit, prop, 변이 | unit `journalable.unit.ts` 6줄(범위, 해시·왕복, `callTx` 후보·바탕 거부, `settle` `conflict`·`resolve`, 열쇠 순서), `hash.unit.ts`; prop `I26 allowed range …`, `I26 stateHash injective …`, `I26 a value outside the range …`; 변이 X14·X15 | 실제 DApp에서의 빈도는 조사 안 함; 닫힌 범위라 예전에 통과하던 `Buffer` 등이 이제 멈춤 |
| I27 | unit, prop, runtime, model, 변이, browser | unit `settle.unit.ts` "I27 …" 5줄; prop `I27 another account => foreign, no action`, `runtime checkDecision rejects 8 …`; runtime `checkDecision`; model `account`·`xresolve` + 고정 시나리오(A11); 변이 X18; 실제 Chromium `test/browser/run.ts` 7번 | `scope`를 안 주면 보호 없음(rc3과 같음); `scope` 없는 옛 항목; `scope` 값이 계정을 가르는지는 앱 몫; `scope`가 다르면 저장소도 달라야 함(바꾸거나 빼기 전에 일지 비움); 실제 지갑 계정 전환은 안 돌림 |

## 실행 중 검사 (`src/core/invariants.ts`)

| 검사 | 부르는 곳 | 조건 |
|---|---|---|
| `checkTransition` | `update()` 안, 일지 쓰기 전 (`src/guard.ts:145`) | I12, I13 |
| `checkSubmittable` | 노드에 넘기기 직전, 일지를 다시 읽고 (`src/guard.ts:269`) | I3, I4, I21(번호가 16진수) |
| `checkDecision` | `decide` 직후, 저장·삭제 전, `fastDrop`을 받음 (`src/guard.ts:209`) | I1, I2, I7, I8, I14, I27 |
| `assertJournalable` | `callTx`의 바탕(빌드 전)·후보(`built` 전), `settle`의 저장 상태(`conflict`로), `resolve({ set })` (`src/core/codec.ts`) | I26 (던지는 것은 `JournalValueError`, `InvariantError` 아님: 제출 전이라 항목을 지움) |
| `invariant(…'I5')` | 저장 뒤 다시 읽어 해시 비교, 삭제 전 (settle `src/guard.ts:188`, resolve `:370`) | I5 |

어기면 `InvariantError`(`id` 칸에 조건 ID)를 던져요. `callTx`의 예외 처리는 `InvariantError`를 받으면 일지를 지우지 않고 그대로 다시 던져요(`src/guard.ts:286`). 남은 항목은 다음 `reconcile`이 체인을 보고 정해요. 비용은 호출마다 일지 읽기 1번(제출 직전)과 저장 상태 읽기 1번(저장 뒤, `resolve`도)이에요.

## 무작위 시나리오가 만드는 것 (model)

비공개 상태 둘(`a`, `b`), 가짜 SDK·노드·저장소, 실제 `indexerChain` + 가짜 GraphQL 인덱서(1초 블록, 높이·해시·제네시스). 시나리오마다 `fastDrop`을 4개 중 1개 켜요. 단계는: 호출(착지·안 들어감·FailEntirely·FailFallible·FailEntirely 뒤 같은 바이트 착지, 바로·늦게·TTL 순간에 착지, 지표 지연 0~60초, 노드 거절·전송 오류 전후·지갑 재시도 1010, TTL 없음, 번호 둘), 체인 시간 진행, TTL 근처로 이동, 인덱서 내림/올림, 인덱서 따라잡기(`catchup`), `reconcile`, 동시 `reconcile` 둘, `callTx`+`reconcile` 동시, `resolve`(store·drop·set), 깨끗한 재시작, 망 초기화, `discard`, 앱이 직접 상태 쓰기, 일지 손상(`damage`: 번호 없앰·16진수 아닌 번호·TTL 없앰·깨진 TTL), `discard(…, { force: true })`, 계정 전환(`account`: 시나리오 3개 중 2개는 `scope`를 주고, 계정 A·B가 저장소를 따로 가진 채 같은 일지를 씀, I27), 다른 계정 항목에 `resolve`·`discard`(`xresolve`). 어느 연산이든 17군데 중 한 곳에서 "영원히 멈추고 프로세스 죽음" 또는 9군데 중 한 곳에서 예외로 끊어요. 매 단계 뒤 위 조건을 보고, 끝에 I24 마무리와 I21 마무리(남은 항목마다 사람 몫의 길로 지워지는지)를 해요. 기본 3000개, 약 3초. `FC_RUNS`, `FC_SEED`로 늘리거나 재현하고, `FC_ONLY=model`이면 model만 돌아요.

model이 실제로 잡는지 코드를 일부러 망가뜨려 확인했어요(그때만 `checkDecision`을 끄고): TTL 전에 버리기, 여유 0, 덮어쓰기, 답 없을 때 버리기, FailFallible·FailEntirely 저장, 다른 망 버리기, 저장 전 삭제, `submitting` 쓰기 빼기, 전송 오류 뒤 버리기, `update` 순서 되돌리기, 착지 안 한 `resolve`, 같은 망 `discard`. 모두 잡았어요. `resolve`의 "체인 못 물음" 검사와 TTL 검사 줄은 지워도 다른 줄이 막아서 겉으로 달라지지 않아요(두 겹).

## 아직 기계로 보지 않는 것

- 다른 **프로세스** 둘의 동시 정리: T10 2차부터 같은 파일 일지 폴더면 2proc가 봐요(3경우 × 50회 × 씨앗 2개, 50/50). 남는 것은 다른 일지 폴더·`hold` 없는 직접 만든 저장소, 다른 호스트(NFS)의 잠금 한도, 잠금 깨기 3자 경합(I2·I9·I18 남은 틈). 3개 이상 프로세스는 시험하지 않았어요.
- 파일 일지의 실제 전원 차단(I3): fsync 순서는 unit이 보지만, 디스크에 닿는지는 OS 전제. 디렉터리 fsync를 못 하는 플랫폼에선 rename이 사라질 수 있음.
- 노드 거절 문구 판정(I1). 기본(`fastDrop: false`)에서는 거절과 전송 오류가 같은 길이라 영향 없음.
- 인덱서가 부하 분산기 뒤 높이가 다른 복제본일 때의 읽기 순서(I1 남은 틈). 이런 인덱서로는 시험하지 않았어요. 인덱서의 두 전제(블록과 거래를 함께 넣음, 높이 단조)는 실제 인덱서 하나씩으로 시험했어요: Preview 8/8(rc5 조회, 구간·호출 정보 검사 P5 포함, `test/logs/indexer-live-F5.txt`; 앞선 7/7 `test/logs/indexer-live.txt`), 로컬 devnet 8/8(`test/logs/indexer-live-devnet-F5.txt`; 두 망의 제네시스가 다름은 `test/logs/indexer-live-devnet.txt`).
- (I16의 IndexedDB 쪽은 이제 실제 Chromium 시험 `test/browser/plaintext.ts`가 봐요: C-B3, `test/logs/browser-plaintext-F5.txt`.)
- I1의 확정 전제(인덱서는 확정된 블록만 넣음): 인덱서 코드 읽기로만 확인(I1 "전제").
- I21: 인덱서가 뒤처진 동안 깨진 TTL 항목을 `force`로 지우는 경우(사람이 고르는 손실, 원리적으로 증명 불가).
