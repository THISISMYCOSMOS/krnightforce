# call-guard 설계 (0.1.0, 2026-12-20)

> 검토 기준은 불변 조건 목록 [docs/INVARIANTS.md](docs/INVARIANTS.md)이고, 판정 규칙의 기준 문서는 [docs/DECISIONS.md](docs/DECISIONS.md)(코드는 `src/core/decide.ts`)예요. 코드를 바꾸면 그 두 문서와 `test/invariants.prop.ts`를 같이 고쳐요. 지난 판에서 바뀐 것은 맨 아래 "변경 기록"에 있어요.

## 한 문장

**체인이 앞으로 갔으면 기기도 따라간다.** DApp 개발자가 자기 앱에 넣는 midnight-js 6 부품이에요. 계약 호출 한 번을 "증명 → 제출 → 블록 → 비공개 상태 저장"까지 지키고, 제출 **전에** 일지를 써 두었다가 끊긴 호출은 다음에 앱을 열 때 체인을 보고 저장하거나 버려요. 주인공은 DApp 개발자 한 명이고, midnight-js #807(Durable Transactions)은 사용자가 아니라 위치예요(공식이 흡수하면 그걸 쓰면 됨).

## 관문 (제품 근거)

이 설계는 제품 근거가 확정되기 **전에** 만든 최소 구현에서 출발했어요. 아래 두 관문은 미리 정한 기준이고, 하나라도 못 넘으면 "#807이 다루는 문제의 한 구현 + 시험 한 벌"로 마무리하기로 했어요.

| 관문 | 기준 (미리 정함) | 지금 |
|---|---|---|
| 공개망 틈 | Preview에서 제출→저장 창 중앙값 **5초 이상**, 또는 끊김 30회+ 중 "착지·미저장" 2회 이상 | **넘음(정의를 다시 읽어서). "끊김 30회+"는 못 채움.** 미리 정한 "제출→저장"을 "지갑에 넘긴 뒤(증명·잔액 맞추기 끝)→저장"으로 읽었어요. Preview 2026-12-19: 이 구간 중앙값 21.5초(18.5~22.3초, 끊김 없는 5회, testkit 지갑). 지갑 제출이 돌아온 뒤→저장은 0.4초이고, 노드가 거래를 받은 시각은 기록하지 않았어요. 2차 30회 중 실제로 끊긴 건 25회(나머지 5회는 끊기기 전에 끝남)라 "끊김 30회+" 문구는 채우지 못했어요. 일반 SDK는 끊긴 12회 중 12회 착지·미저장이고, 3군 시험의 일반 SDK 8/8(`test/logs/3arm-RESULT.md`)을 더하면 20회 중 20회예요. 근거: `test/logs/preview-run2.txt`, `test/logs/preview-RESULT.md`. **정정:** 그 결과 문서의 "기기를 떠난 뒤", "노드가 받고"는 잰 구간이 아니에요(`bal`·`sub`는 지갑 `/balance`·`/submit` 반환 시각, `test/rolling.ts:33-34`). 로그는 고치지 않고 여기와 README 한계 4에서 정정해요. 로컬 devnet(브라우저 시험)은 제출 뒤 저장까지 약 1초 |
| 실제 사례 | Midnight 포럼·Discord에서 사람이 겪은 글 **1건 이상** | **0건.** 포럼·Discord는 아직 못 봄(클라우드에서 막힘). README 한계 1번 |

## 대상 (누구, 얼마나 자주)

**주인공: 금액·잔액·누적 값을 비공개 상태에 두는 DApp을 만드는 개발자.**

- 왜 이렇게 좁혔나: 제3자 DApp 26개를 코드로 읽어 보니 실제로 잃을 수 있는 건 12~13개였고, 그중 6개는 비밀값을 "주 비밀 + 공개 값"으로 만들면 일지 없이 풀려요. 나머지 6개(sereno, naval-battle, Zktrader, hack-midnight, ShadowMarket, 공식 passport)는 사용자가 넣거나 쌓인 값이 기기에만 있어서 일지가 꼭 필요해요. (근거: 프로젝트 파일 state-loss-evidence-2026-12-19/DERIVE.md, ALTERNATIVES.md. 저장소 밖)
- 뺀 대상: 비밀이 난수 하나뿐인 DApp(→ "주 비밀에서 파생하세요" 안내가 이 부품보다 나음, [docs/WHEN-NOT.md](docs/WHEN-NOT.md)), 기기 분실·이동(Passport SDK 몫).
- 모수가 작다는 점을 숨기지 않아요: 조사한 26개 중 일지가 꼭 필요한 건 6개예요.

**빈도: 모른다고 적어요.** 빈도는 "한 호출이 위험 구간에서 끊길 확률 × 호출 수"예요. 위험 구간 길이는 Preview에서 지갑에 넘긴 뒤 저장까지 약 21.5초(testkit 지갑, 노드 접수 시각은 미기록)로 쟀지만, 사람이 그 구간에서 끊는 확률은 잴 방법이 없었어요.

| 장면 | 타이밍이 필요한가 | 예상 빈도 | 근거 |
|---|---|---|---|
| E1 제출 뒤 끊김(탭 닫기·새로고침·네트워크·모바일 백그라운드) | 필요(위험 구간 안) | 위험 구간 길이에 비례. 구간은 Preview 약 21.5초(지갑에 넘긴 뒤→저장), 끊는 확률은 모름 | SDK 공식 문서가 분실 인정, devnet·Preview 재현 |
| E2 대기 중 포기(SDK는 시간 제한 없이 기다림) | 덜 필요(기다리는 내내) | 데스크톱에서 E1보다 클 것으로 짐작, 잰 적 없음 | SDK 문서 "There is no timeout" |
| E3 같은 상태에 동시 호출(두 탭, 연속 클릭, 두 프로세스) | 불필요 | 매번 재현 가능 → 시연·시험 첫 장면 | #1690(코드 읽기), Aleo 동시 충돌 15회 |

정직하게 적으면:
- E3의 "매번 재현"은 재현성이지 빈도가 아니에요. E2는 짐작이에요. 관문의 "끊김 30회 중 2회"는 일부러 끊었을 때의 조건부 확률이라 실제 빈도를 말해 주지 않아요.
- **호출당 유실 확률은 작을 가능성이 높아요.** 그래서 가치는 "자주 일어남"이 아니라 **"드물지만 되돌릴 수 없는 금액·잔액 유실"**로 적어요. 빈도가 크다는 주장은 지금 근거로는 못 해요.
- **반대 위험:** 부품이 만드는 잠김(대기 중 다음 호출 막기)이 유실보다 잦으면 사용자에게는 부품이 문제를 만드는 것처럼 보여요. 최대 잠김 시간은 TTL + 여유에 묶이니, DApp은 `ttlSeconds`를 짧게(예: 600초) 잡기를 권해요. midnight-js 6.0.0의 `MidnightConfig.ttlSeconds`는 기본값이 없는 필수 값(양의 정수)이에요(`@midnightntwrk/midnight-js-types` 6.0.0 형 정의). 같은 정의에 따르면 DApp Connector 뒤의 지갑은 이 값을 따르지 못하고 자기 TTL을 써요. call-guard는 설정값이 아니라 완성된 거래의 intent TTL 중 가장 이른 값을 일지에 적어요.
- 빈도를 재는 길: 부품이 `settled` 사건마다 제출→저장 시간(`windowMs`)과 결과를 내요. 도입한 DApp의 이 숫자가 빈도 절을 숫자로 바꿔요. 외부로 보내지는 않아요.

## 호출 한 번의 단계와 일지

```
reserve ─▶ built ─▶ submitting ─▶ submitted ─▶ (착지 확인) ─▶ 저장 ─▶ 일지 삭제
 자리 잡기   증명 전   번호·TTL 적고   노드가 받음
            일지 씀    노드에 넘김
```

- 일지는 **(계약 주소, 비공개 상태 id)마다 항목 하나**이고, 키가 그 쌍의 해시예요. 파일 일지는 내용을 다 쓴 임시 파일을 fsync한 뒤 `link()`로 만들어서("이미 있으면 실패") 같은 상태에 열린 호출이 둘일 수 없고, 보이는 파일은 언제나 내용이 다 있어요(I6). IndexedDB 일지는 한 트랜잭션으로 같은 일을 해요. 프로세스가 죽어도 항목이 남으니 다음 실행이 정리해요.
- 덮어쓰기·삭제는 같은 항목 id일 때만 해요(I9). 파일 일지는 키별 작업 잠금(`<key>.lock`) 아래에서 id를 다시 확인해요.
- `callTx`도 블록 확인 뒤 `reconcile`과 **같은 판정 함수**(`decide`)로 저장해요. 그래서 정상 경로에서도 "그 사이 저장 상태가 바뀌었으면 덮어쓰지 않음"이 지켜져요.
- 일지에는 바뀔 비공개 상태가 들어가서 AES-256-GCM으로 암호화해요(SDK 저장소와 같은 수준). 오류·사건·`reconcile()` 결과·`pending()`에는 평문을 뺀 동결 사본(`EntryInfo`)만 나가요(I25).
- 거래 번호와 TTL은 노드에 넘기기 **직전에** 적고 다시 읽어 확인해요(I4). 넘긴 뒤 적는 틈이 없어요. 파일 일지는 `create`·`put`·`remove`마다 파일·디렉터리를 fsync해요(I3).

## 예외 처리 (확정)

원칙 세 개(자세한 순서표와 줄별 시험은 [docs/DECISIONS.md](docs/DECISIONS.md)):
1. **체인이 증명하지 않으면 버리지 않는다.** "안 보임"은 "안 들어감"이 아니에요. 버리는 근거는 (가) 노드에 넘기기 전이었고 그 호출의 주인이 없음, (나) 인덱서가 그 거래 번호들에 명시적으로 답했고(빈 답 또는 `FailEntirely`) 그 답과 함께 읽은 **체인 시간**이 거래 TTL + 여유(`ttlMarginMs`, 기본 120초)를 넘음, 둘뿐이에요. 노드의 무효 거절(1010)과 TTL 전의 `FailEntirely`는 기본으로는 근거가 아니에요: `FailEntirely`는 재사용 방지 기록을 남기지 않아 같은 바이트가 TTL 전에 다시 들어갈 수 있고, 지갑이 안에서 다시 보내면 이미 들어간 거래에 1010이 올 수 있어요. 둘 다 `pending`으로 두고 TTL + 여유 뒤 버려요. `fastDrop: true`는 둘을 바로 버려요(지갑이 절대 다시 보내지 않고 재사용 전제를 받아들일 때만). 기기 시계나 고정 시간으로는 버리지 않아요.
2. **물을 수 없으면 판정하지 않는다.** 인덱서가 답을 주지 않으면(연결 실패, **시간 초과**(`lookupMs`, 기본 10초), HTTP·GraphQL 오류, 이상한 데이터, 머리 높이가 뒤로 감, 망이 빠진 답) `offline`으로 두고 일지를 지켜요. 다음 `reconcile`이 다시 물어요.
3. **기기 상태를 덮어쓰지 않는다.** 호출을 시작할 때와 지금의 저장 상태가 다르면 저장하지 않고 알려요.

이 원칙은 결정을 실행하기 직전에 `src/core/invariants.ts`의 `checkDecision`이 한 번 더 따로 확인해요. 어긋나면 `InvariantError`를 던지고 아무것도 바꾸지 않아요.

### 판정표

| 결과 | 언제 | 일지 | 비공개 상태 | 다음 호출 | 최대 잠김 |
|---|---|---|---|---|---|
| `stored` 들어감 | 체인에 `SucceedEntirely`. 저장 상태가 시작 때와 같으면 저장(저장 뒤 다시 읽어 확인, I5), 이미 새 상태면(저장 직후 죽은 경우) 그대로 끝 | 삭제 | 새 상태 | 허용 | 없음 |
| `dropped` 안 들어감 | 넘기기 전에 끊기고 주인이 없음 / 만들다 실패 / 체인 시간 > TTL + 여유이고 빈 답 또는 `FailEntirely`(기록은 detail에) / `fastDrop`이면 노드 거절·`FailEntirely` 즉시 | 삭제 | 그대로 | 허용 | 없음 |
| `pending` 대기 | 체인에 안 보이거나 `FailEntirely`이고(노드가 거절한 경우 포함), 인덱서는 명시적으로 답했고, 체인 시간이 TTL + 여유 전(같으면 전) | 유지 | 그대로 | 막음(남은 시간 `retryAfterMs`) | TTL + 여유 |
| `offline` 판정 불가: 물을 수 없음 | 체인 답이 없음: 연결 실패, 시간 초과, 오류, 이상한 데이터, 망이 적힌 항목인데 답에 망이 없음 | 유지 | 그대로 | 막음 | 연결이 돌아올 때까지 |
| `foreign` 다른 망·다른 계정 | 항목의 망(제네시스 해시)과 답의 망이 둘 다 있고 서로 다름, 또는 항목의 `scope`가 guard의 `scope`와 다름(I27; 체인에 묻지도, 저장 상태와 비교하지도 않음) | 유지 | 그대로 | 막음 | 다른 망: 개발자가 망을 확인하고 `discard` 할 때까지. 다른 계정: 그 계정의 guard가 정리할 때까지(`resolve`·`discard` 거부) |
| `undecidable` 판정 불가: 사람이 정함 | 체인이 `FailFallible`(일부만 들어감. SDK도 "체인을 읽고 직접 정하라". call-guard는 거래 전체 상태만 봐서 이 호출의 효과가 들어갔는지 모름), 또는 제출된 항목인데 번호·TTL이 없거나 TTL이 날짜로 안 읽힘(손상·다른 작성자만) | 유지 | 그대로 | 막음 | 개발자가 `resolve`(착지했으면) 또는 `discard(key, { force: true, reason })` 할 때까지 |
| `conflict` 덮어쓰기 거부 | 들어갔는데 저장 상태가 시작 때와도, 새 상태와도 다름 | 유지 | 그대로 | 막음 | 개발자가 `resolve` 할 때까지 |
| `busy` 진행 중 | 제출 전 단계의 항목을 살아 있는 다른 호출이 잡고 있음, 또는 같은 상태의 잠금(프로세스 안 `HELD`, 브라우저 Web Locks, 파일 일지 `hold`)을 다른 호출이 쥐고 있음 | 남의 것 | 그대로 | 이번 호출 거부(`PendingCallError`) | 주인이 끝날 때까지. 주인을 판단 못 하면 30분(`maxBuildMs`·`holdStaleMs`) |
| `unreadable` 못 읽음 | 일지 복호화 실패(비밀번호 바뀜, 파일 깨짐) | 유지 | 그대로 | 그 상태만 막음, 다른 계약은 정상 | 개발자가 `discard` 할 때까지 |

- `resolve(key, 'store' | 'drop' | { set })`: 먼저 체인에 다시 묻고 `SucceedEntirely`·`FailFallible`이 보일 때만 받아요. 누적 값이면 store도 drop도 한쪽 변경을 잃을 수 있어서, 합친 상태를 직접 넣는 `{ set }`을 둬요. 부품은 이걸 스스로 부르지 않아요.
  - `FailFallible`에서: 판정은 거래 번호·전체 상태·높이로만 해서, 같은 `FailFallible` 아래 이 호출의 효과가 들어간 경우와 빠진 경우를 구별하지 못해요. 보장 단계까지만 적용된 중간 비공개 상태도 없어요. `'store'`는 전체 실행을 가정한 후보(`nextPrivateState`)를 그대로 저장하므로, 계약의 공개 상태에서 이 호출의 효과를 확인한 뒤에만 써요. 효과가 없음을 확인했으면 `'drop'`, 모르면 그대로 둬요(잠김은 남지만 잃지 않음). 체크포인트가 없다고 자동으로 버리지 않는 이유이기도 해요: 체크포인트 없는 투표 계약에서도 같은 인스턴스에 `voteCommit` 둘을 동시에 넣자 한쪽이 `FailFallible`이 됐어요(로컬 devnet, `test/logs/demo-run.txt:12-17`, 원인은 따로 증명 안 함).
- `discard(key)`는 `unreadable`·`foreign` 항목만(다른 계정의 항목은 거부), `discard(key, { force: true, reason })`는 체인으로 영원히 정할 수 없는 손상된 항목만 지워요(I21).
- TTL 없는 거래는 제출 전에 거부해요(나중에 버릴 근거가 없어서).
- 전제(확정): 인덱서는 확정된 블록만 넣어요. 확정 전 블록을 보여 주고 그 블록이 되돌려지면, 되돌려진 블록을 근거로 `stored`가 될 수 있어요. Midnight 인덱서 v4.4.0은 노드의 확정 블록 구독만 원천으로 써요(코드 읽기, INVARIANTS.md I1 "전제"). 되돌림을 실제로 일으켜 시험하지는 않았어요.

### 체인 시간과 망

- `indexerUri`(인덱서 GraphQL v4)를 주면 call-guard가 `indexerChain`을 써요. 직접 만든 리더를 쓰려면 `chain`(`ChainReader`: `observe(txIds)`, `genesis()`)을 줘요. 둘 중 하나는 **필수**예요. 기기 시계 대안은 원칙 1과 맞지 않아 뺐어요(기기 시계가 앞서면 나중에 들어갈 거래를 버림).
- 순서: 체인 시간을 **먼저**, 따로 읽고(요청 R1: `block { height timestamp hash }`), 그 요청이 끝난 뒤 거래를 찾아요(요청 R2: 거래 조회 + `block { height }` + R1 높이의 해시 + 제네시스 해시). R2의 높이가 R1보다 낮거나 그 높이의 해시가 다르면 답 없음(`offline`)이에요. 인덱서가 뒤처져 있으면 "인덱서가 본 마지막 블록 시간"이라 안전한 쪽으로 틀려요(늦게 버림). 논증은 `src/chain/indexer.ts` 머리말과 `docs/INVARIANTS.md` I1.
- 망(제네시스)은 거래 조회와 **같은 요청**에서 읽고 캐시하지 않아요. 따로 읽거나 캐시하면 오래 사는 프로세스에서 망이 바뀐 뒤 `foreign` 대신 버릴 수 있어요. `callTx`는 일지를 만들기 전에 망을 먼저 물어서, 인덱서가 꺼져 있으면 증명도 하지 않고 인덱서 오류를 그대로 던져요.
- 한 번호에 결과가 여럿이면(같은 바이트가 `FailEntirely` 뒤 다시 들어감) `SUCCESS`를 먼저 골라요. 16진수가 아닌 번호는 조회에서 빼요(모두 아니면 답 없음).
- 실제 인덱서 확인: Preview 인덱서에서 착지한 거래는 결과와 함께 찾고, 없는 번호는 명시적 `[]`, 연속 100회 R2 높이 ≥ R1 높이·같은 해시, 제네시스 해시 읽힘(rc5 조회로 8/8, 구간·호출 정보 검사 P5 포함, `test/logs/indexer-live-F5.txt`; 앞선 7/7 `test/logs/indexer-live.txt`는 rc4 이전 조회). 로컬 devnet 인덱서에서도 rc5 조회로 8/8이고(`test/logs/indexer-live-devnet-F5.txt`), 두 망의 제네시스 해시가 달라요(`test/logs/indexer-live-devnet.txt`).
- 남은 틈: 인덱서가 부하 분산기 뒤에서 높이가 다른 복제본 여럿이면 R2가 그 도중에 R1 높이를 지나는 복제본에 닿을 수 있어요. 인덱서 하나(또는 고정 세션)를 가리키세요.

### 기다림 (E2)

- SDK `submitTx`는 블록에 들어갈 때까지 시간 제한 없이 기다려요. `callTx`는 `submitTxAsync`로 넘긴 뒤 SDK 기다림(`watchForTxData`)을 쓰지 않고, `pollMs`(기본 1초)마다 같은 R1·R2 읽기로 체인에 물어요. `waitMs`(기본 120초) 안에 못 보면 마지막 **명시적** 답으로 판정해요(보통 `pending`, 명시적 답이 한 번도 없었으면 `offline`). 뒤의 실패가 앞의 명시적 답을 덮지 않아요.
- 그 경우 일지를 지키고 `CallNotStoredError`를 던져요. 노드에 넘기다 연결 오류가 나도 같아요: 한 번 체인에 물어서 들어갔으면 저장, 아니면 판정표대로. 화면은 "확인 중, 남은 시간 약 N분"을 띄우면 돼요. 앱은 `reconcile()`을 다시 부르거나 다음 실행에서 정리해요.

### 다른 프로세스·다른 탭이 쓰는 일지

- 주인 판정은 **제출 전 단계(reserved, built)에만** 써요. 제출 뒤에는 체인이 답하니 누가 정리해도 돼요.
- Node: 일지에 주인(프로세스 번호, 호스트, 실행마다 새로 뽑는 난수)이 적혀 있어요. 같은 번호인데 난수가 다르면 죽었다 다시 뜬 것(컨테이너의 1번 프로세스)으로 봐요. 다른 호스트이거나 판단이 안 되면 `maxBuildMs`(기본 30분) 뒤 버려진 것으로 봐요.
- 같은 파일 일지 폴더를 쓰는 OS 프로세스 사이: guard가 키별 프로세스 간 잠금 `hold(key)`(`<key>.hold`)를 잡아 `callTx`·`reconcile`·`resolve`·`discard`가 겹치지 않아요(I18). 주인이 죽은 잠금은 바로 깨요. 쥔 쪽은 `holdStaleMs / 3`마다 시각을 새로 적고, `holdStaleMs`(기본 30분) 동안 새로 적히지 않은 잠금(다른 호스트의 죽은 주인, 멈춘 프로세스)만 나이로 깨요(0.1.0-rc2). 실제 두 프로세스 시험 3경우 × 50회(`test/twoproc/twoproc.ts`).
- 브라우저 탭 사이: Web Locks + IndexedDB 일지(`call-guard/browser`). 같은 상태에 두 탭이 동시에 호출하면 하나만 통과하고, 다른 탭 호출 중의 `reconcile`은 `busy`예요. 잠금을 잡은 상태에서만 주인을 묻고, 닫히거나 죽은 탭은 잠금을 놓아요. 실제 Chromium 시험 8/8(`test/browser/run.ts`; 7번은 한 프로필의 두 계정, 8번은 `reconcile` 도중 새로고침).
- 남은 틈(다른 일지 폴더, `hold` 없는 직접 만든 저장소, NFS 잠금 한도, 잠금 깨기 3자 경합, 3개 이상 프로세스)은 README 한계 절과 INVARIANTS.md I2·I9·I18에 있어요.

## 시험으로 지키는 것

숫자는 모두 `test/logs/`의 기록에서 왔어요. 명령과 커밋은 [docs/CRITERIA-EVIDENCE.md](docs/CRITERIA-EVIDENCE.md)에 있어요.

| # | 지켜야 할 것 | 시험 | 결과 |
|---|---|---|---|
| Q1 | 어느 단계에서 끊겨도 잃음·잘못 저장 0건 | `npm test`(단위·속성·모델: 판정표 14줄(0–13), 저장 직후 죽음, 만들다 실패, 죽은 주인, 무작위 시나리오) | ok 139줄, not ok 0줄(`test/logs/npm-test-F5.txt`, 0.1.0-rc5). 모델 30000개 "invariants held after every step"(`FC_RUNS=30000`) |
| Q2 | 시험이 실제로 어긴 코드를 잡음 | `node test/mutants.ts`: INVARIANTS.md의 망가뜨리기 12가지 | 12/12 잡음, 덤 21/21(`test/logs/mutants-F5.txt`) |
| Q3 | 안 보이는 거래를 실패로 단정 안 함 | 단위: 대기 후 늦게 들어감 → 저장, 기기 시계는 TTL 지났지만 체인 시간은 전 → 대기, TTL+여유 지나야 버림, 인덱서 안 닿음·시간 초과 → offline. 실제 인덱서 전제 | 통과. Preview 인덱서 8/8(`test/logs/indexer-live-F5.txt`, rc5 조회), 로컬 devnet 인덱서 8/8(`test/logs/indexer-live-devnet-F5.txt`) |
| Q4 | 같은 상태 동시 호출은 하나만 | 단위(같은 프로세스), 두 OS 프로세스 3경우 × 50회, Chromium 두 탭 | 통과(`test/logs/twoproc-F5.txt`, `test/logs/browser-B3-F5.txt`) |
| Q5 | 일부만 들어간 거래는 사람이 정함 | 단위: `FailFallible` → `undecidable`, `resolve` drop·set | 통과 |
| Q6 | 브라우저 일지에 평문이 남지 않음 | 실제 Chromium 프로필 파일 전체에서 표식 찾기(대조군은 찾혀야 함) | 0건, 대조군 찾힘(`test/logs/browser-plaintext-F5.txt`) |
| Q7 | 남의 DApp에서 실제로 됨 | 남이 만든 투표 DApp + 로컬 devnet, Node 5경우·브라우저 11경우 | Node 5/5(0.1.0-rc5에서 다시, `test/logs/devnet-F5.txt`), 브라우저 11/11(61ff2ce, `src/` = f878a55, `test/logs/browser-devnet-F.txt`). 앞선 기록: `devnet-F4.txt`(rc4), `devnet-F3.txt`(rc3), `devnet-F2.txt`(rc2), `devnet-F.txt`, 388111d, cb57545+작업트리 |

## 하지 않는 것

백업·기기 이동(Passport), 서명 키, 봇·서버 전용 기능, 배포 감싸기, 검증키 검사(midnight-js 6.0.0이 증명 전에 막음), 일지 없이 이미 잃은 상태 되살리기(`doctor`는 읽기만 함).

## 공식과의 경계

#807은 열려 있고 연결된 PR이 없어요(2026-12-20 확인, `docs/outbound/807-check.md`). 공식이 흡수하는 게 기본 시나리오이고, 그래서 일지 형식을 단순하게 공개해요([docs/JOURNAL-FORMAT.md](docs/JOURNAL-FORMAT.md)). 흡수되면 이 부품은 시험 한 벌로 남아요.

## 곁 기능

코인 충돌 검사(`coinCheck`)는 0.0.1에서 이어받았지만 기본으로 꺼 뒀어요. 설계의 본체가 아니고 실제 충돌로 시험한 적이 없어요.

## 변경 기록

아래는 판마다 바뀐 것이에요. 위 본문이 지금 판의 설명이고, 여기 적힌 옛 동작(한 요청 읽기, `O_EXCL` 만들기 등)은 지금 판에 없어요.

### 0.1.0 (2026-12-20)

- 이름만 고정했어요. 코드는 0.1.0-rc5와 같아요(`src/` 차이 0줄). F5 권장 2(`callInfo` 상한)·3(모델 무작위 단계)은 고치지 않고 README 한계 15에 적었어요.

### 0.1.0-rc5 (2026-12-20, Fable rc4 검토 반영, `docs/FABLE-REVIEW-F4.md`)

- **올림 검사가 닫힌 실패로(F4 필수 1).** `scope` guard가 같은 쌍의 옛(`scope` 없는) 자리를 읽을 때 읽기 실패를 삼키지 않아요(`.catch(() => null)` 뺌). 읽을 수 없는 옛 항목이나 읽기 오류면 새 호출이 아무것도 예약·전송하지 않고 막혀요(`discard(옛 키)` 또는 읽기가 될 때까지). rc4는 "없음"으로 보고 내보내서, 옛 항목이 착지한 호출이면 한 상태에 호출 둘이 들어갈 수 있었어요(I6).
- **`scope`의 양방향 전제를 적음(F4 권장 1).** `scope`가 다르면 비공개 상태 저장소도 달라야 해요. 코드로 막지 않기로 했어요(일지는 같은 저장소를 쓰는 두 `scope`와 두 계정을 가를 수 없음). INVARIANTS I6·I27 남은 틈 ②, README 전제 넷째·한계 14.
- **`callInfo`가 던지지 않음(F4 권장 2).** 직접 만든 `ChainReader`가 깨진 `segments`·`calls`를 주면 그 부분을 빼요. 전에는 저장·삭제가 끝난 뒤 던져서 `offline`("entry kept")으로 잘못 알렸어요.
- **다른 계정 항목의 `force`(F4 권장 3).** `discard(key, { force: true, reason })`는 다른 계정의 항목을 지우지 않고, `allowOtherScope: true`가 더 있어야 해요. rc4는 다른 계정의 멀쩡한 항목도 다른 망 것이면 지웠어요.
- 문서: INVARIANTS I5 형식(`resolve('store')`는 `stateHash(value)`와 비교), DEMO의 `FailFallible` 원인을 "가장 그럴듯한 원인(따로 증명 안 함)"으로, README의 `segments: null`(실제 인덱서에서 구간 목록을 본 적 없음)과 옛 인덱서에서의 `offline`. 모델에 옛 항목 + `scope` guard 고정 시나리오 2개(F4 권장 8). Preview 인덱서를 rc5 조회로 100회 다시 돌림(F4 권장 7).

### 0.1.0-rc4 (2026-12-20, Astra 검토 분류 반영, `docs/CODEX-ASTRA-TRIAGE.md`)

- 계정 범위 `scope`(I27, A11): 항목에 적고 일지 키에 섞어요. 다른 계정의 항목은 `foreign`. `scope` 없는 항목은 예전 키 그대로(README 한계 14).
- 인덱서의 구간 성공 여부·호출 진입점을 `detail`에 읽기 전용으로 붙여요. 판정은 그대로예요.
- 문서 정정: 관문 "공개망 틈"의 21.5초는 "지갑에 넘긴 뒤 → 저장"이고, "끊김 30회+"는 채우지 못했어요(A2). `FailFallible`에서 `resolve('store')`를 쓰는 조건(A8·A9).

### 0.1.0-rc3 (2026-12-20, Fable F2 검토 권장 반영)

- **rc1 항목의 `resolve('store')`(F2 권장 1).** 저장 뒤 다시 읽은 값을 일지의 `nextHash`가 아니라 방금 쓴 값의 `stateHash`와 비교해요. rc1 항목의 `nextHash`는 rc1 방식(열쇠 순서 그대로) 해시라, 저장은 됐는데 거짓 `I5` 오류를 내고 항목을 남겼어요. rc2 이후 항목에서는 두 값이 같아요(일지의 후보는 I26 범위 안).
- **`holdStaleMs` 확인(F2 권장 2).** 유한한 양수가 아니면 `FileJournalStore` 생성자가 던져요. 새로 적는 간격은 `min(2**31-1, max(10, holdStaleMs/3))`. `Infinity`·`NaN`·약 74.5일 이상이면 `setInterval`이 1ms로 넘쳐 `hold` 파일을 초당 수백 번 다시 썼어요.
- **빼앗긴 `hold`(F2 권장 3).** 새로 적다가 파일이 남의 것이면 `hold`를 잃은 것으로 표시하고 새로 적기를 멈춰요(`HoldRelease.lost()`). guard의 `withLock`이 그 표시를 `callTx`에 넘기고, `callTx`는 `submitting`을 적기 직전에 보고 잃었으면 보내지 않아요(`PendingCallError`, 보내기 전이라 항목 지움). `refresh`의 주석은 "읽기와 rename 사이에 아무도 못 깬다"에서 "한도보다 오래 멈췄다 깬 주인은 그 사이 남의 잠금을 덮어쓸 수 있다(아주 좁은 창)"로 고쳤어요.
- README "쓰는 법"에 끼우기 전 `assertJournalable(await provider.get(id))` 확인과 `Buffer`·`undefined` 칸 거부(F2 권장 4), 한계 13에 해시 비용(1MB 약 0.25초, F2 권장 7). 일지 형식·판정 경로(`decide`, `settle`)는 그대로예요. 시험: `journalable.unit.ts` rc1 항목 1개, `journal.unit.ts` 3개, 변이 X16·X17.

### 0.1.0-rc2 (2026-12-20, Fable F 검토 반영)

- **비공개 상태 값 범위(I26, F 필수 1).** `encode`는 `bigint`·`Uint8Array` 밖의 객체를 `JSON.stringify`에 맡겨서 `Map`·`Set`·`Date`·클래스 인스턴스가 `{}`로, `NaN`·`Infinity`가 `null`로 바뀌었어요. 그래서 `Map` 안만 바뀐 호출은 `prevHash = nextHash`로 "already saved"가 되어 끊김 없이도 새 상태를 잃었고, 끊긴 뒤 `reconcile`은 `{}`를 저장해 상태를 망가뜨렸어요. 코덱을 넓히지 않고(일지 형식 그대로) 닫힌 실패로 막았어요: `assertJournalable`이 `callTx`의 바탕(빌드 전)·후보(`built` 전)를 보고 범위 밖이면 `JournalValueError`(보내지 않음, 예약 지움). `settle`은 범위 밖 저장 상태를 해시로 정하지 않고 `conflict`(아무것도 안 씀, 항목 남김, `resolve()`로)로 돌려줘요. `conflict`를 고른 이유: 바탕·후보는 범위 안이라 범위 밖 저장 상태는 "시작 때와 다른 상태"이고, 그건 I2의 `conflict` 정의 그대로예요. `undecidable`은 착지 모양(FailFallible·TTL 없음)에 쓰는 이름이라 섞지 않았어요. `resolve({ set })`도 범위를 봐요.
- **`stateHash`가 열쇠 순서와 무관(F 권장 5).** 정렬한 정규 문자열(`canonical`)의 SHA-256. 일지에 적는 `encode`는 그대로예요. rc1이 남긴 항목은 해시가 달라 `conflict`로 보일 수 있어요(안전한 쪽).
- **살아 있는 주인의 `hold`를 새로 적음(F 권장 3).** `holdStaleMs / 3`마다. F까지는 처음 잡은 시각부터 세서, 같은 호스트의 살아 있는 주인도 30분 뒤 깨졌어요(문서는 "다른 호스트"만 적었음). 대가: 빌드·증명이 멈춘 채 살아 있는 프로세스는 그 키를 끝날 때까지 쥐어요(README 한계 12).
- **파일 일지: 파일 이름과 다른 `key`의 항목은 읽을 수 없음(F 권장 7).** 다른 키의 암호문을 옮겨 놓으면 `JournalUnreadableError`.
- 판 이름을 `0.1.0-rc2`로(F 권장 2). 문서의 "0.1.0-rc1"은 처음 꾸린 rc1(T10 이전)을 말해요. 확정 전제를 INVARIANTS.md I1·README 한계 11에(F 권장 1), 빌드·증명 시간 제한 없음을 README 한계 12에(F 권장 4). `test/twoproc/twoproc.ts`의 기본 로그는 임시 폴더(F 권장 8).
- 공개 API: `JournalValueError`(`path`, `kind`), `assertJournalable(value, path?)`를 `index.ts`·`browser.ts`에서 내보내요. 범위 밖 상태를 쓰던 앱은 이제 `callTx`가 던져요(옮기는 법: README "쓰는 법" 전제 셋째).

### 0.1.0-rc1에서 바뀐 것 (2026-12-20, Fable 검토 필수 수정)
- **버리는 근거는 "명시적 빈 답"뿐.** 인덱서에 한 요청으로 `{ block { timestamp } transactions(offset:{identifier}) }`를 묻고, 목록이 비었다는 답과 그 답의 체인 시간이 TTL+여유를 넘을 때만 버려요. 조회가 멈추거나 시간 초과·오류면 `offline`이고 절대 버리지 않아요(0.0.2는 `watchForTxData` 시간 초과를 "못 찾음"으로 세서, 멈춘 구독 때문에 착지한 거래를 버릴 수 있었어요). 기다릴 때도 `watchForTxData` 대신 1초마다 같은 요청을 해요. 12/20 Preview 인덱서에서 실제 거래·없는 번호·잘못된 주소로 확인.
- **판정은 `src/core/decide.ts`의 순수 함수.** 입출력 없이 관측값만 받아 결과와 할 일(저장·지움·그대로)을 돌려줘요. guard.ts는 관측을 모으고 할 일을 실행만 해요.
- **다른 망 일지는 보존(`foreign`).** 일지에 제네시스 해시를 적고, 다르면 버리지 않고 표시만 해요. `discard(key)`로 직접 지워요.
- **지우기·덮어쓰기는 항목 id 조건부.** 늦게 뜬 reconcile이 다른 호출의 새 일지를 지우지 않아요.
- **`resolve`는 체인에 다시 물어** SucceedEntirely·FailFallible 기록이 있을 때만 허용. 보내지 않은 항목·아직 안 들어간 항목·체인에 못 묻는 경우는 거부.
- `callTx`는 `{ txId, status, blockHeight }`를 돌려줘요(0.0.2는 SDK 기록).
- 옛 `chainTime` 옵션은 `chain`(observe·genesis)으로 바뀜. PR 38에서 가져온 `test/rolling.ts`는 0.0.1 API라 `indexerUri`를 넣어야 이 판에서 돌아요(시험 장치는 고치지 않음).


### 12/20 2차 검토 반영 (Fable 필수 2·5, 고치면 좋은 것 일부)
- **평문이 밖으로 안 나가요(I25).** 오류(`PendingCallError.entry`, `CallNotStoredError.entry`), 사건(`journal`·`submitted`·`settled`), `reconcile()` 결과, `pending()`이 주는 항목은 `nextPrivateState`를 뺀 **동결 사본**(`EntryInfo`, `entryInfo()`)이에요. 호출자가 그 객체를 고쳐도 다음 일지 쓰기에 닿지 않아요.
- **저장 뒤 다시 읽기를 `resolve`에도(I5).** `'store'`·`{ set }` 뒤 저장소를 다시 읽어 쓴 값의 해시와 같아야 일지를 지워요. 다르면 `InvariantError('I5')`, 일지 남음.
- **파일 일지 `fsync`(I3).** `create`는 파일 fsync 뒤 디렉터리 fsync, `put`은 임시 파일 fsync → rename → 디렉터리 fsync, `remove`도 디렉터리 fsync. 디렉터리 fsync를 못 하는 곳(Windows의 `EISDIR`·`EPERM` 등)은 건너뛰어요.
- `checkDecision`이 `fastDrop`을 알아요: 기본에서 TTL+여유 전 `FailEntirely` 삭제를 실행 중 검사가 막아요(I1).
- 16진수 아닌 거래 번호는 일지에 안 적어요: `0x`를 떼서 16진수면 받아들이고, 아니면 보내지 않고 거부해요(I21). 노드가 돌려준 번호가 16진수가 아니면 그 번호만 안 적어요.
- Node의 프로세스 안 잠금(`HELD`)은 `globalThis[Symbol.for('call-guard.held')]`라 패키지 사본 둘이 같이 써요(I18).
- `callTx`가 정리하다 저장소 `set`(또는 `get`·일지 `remove`)이 던지면 날 오류 대신 `CallNotStoredError('offline')` + `settled` 사건, 일지 남음.
- `settle`은 공개 객체에서 뺐어요(저장소 안에서 쓰는 곳 없음).

### 12/20 T10 2차 (2프로세스 시험이 찾은 버그 둘, 깨진 TTL, 읽기 전용 열기)
- **파일 일지 `create`는 임시 파일 → fsync → `link()`(I6, T3 버그 1).** 0.1.0-rc1의 `O_EXCL` 열기 → 쓰기 사이에 빈 파일이 보였고, `callTx`는 빈 파일을 충돌 잔해로 보고 **id 없이** 지운 뒤 자리를 가져가 두 프로세스가 같은 자리를 가졌다고 믿었어요. 이제 보이는 파일은 언제나 내용이 다 있고, guard는 내용 없는 파일을 id 없이 지우지 않아요. 옛 판의 빈 파일은 "비었고 1분보다 오래됨"일 때만 저장소가 지워요. 소금 파일도 같은 방식.
- **파일 일지 `put`·`remove`는 키별 작업 잠금 아래에서 id를 다시 확인(I9, T3 버그 2).** `<key>.lock`(완성된 임시 파일을 `link()`, pid·호스트·실행 난수). 확인과 rename/unlink 사이에 새 항목이 끼어들 수 없어요. `put`은 이름이 사라졌으면 `link()`로만 다시 만들어요.
- **guard가 일지의 프로세스 간 잠금 `hold(key)`도 잡아요(I18, I2).** `FileJournalStore`면 같은 폴더를 쓰는 다른 프로세스의 `callTx`·`reconcile`·`resolve`·`discard`와 겹치지 않아요(겹치면 `busy`/`PendingCallError`). 주인이 죽은 잠금은 바로, 다른 호스트의 잠금은 `holdStaleMs`(기본 30분) 뒤 깨요.
- **깨진 TTL은 `undecidable`(I17).** 전에는 `pending` + `retryAfterMs = NaN`. 이제 TTL 없음과 같아요(판정표 3번 줄).
- **`FileJournalStore.open(dir, pw, { readOnly: true })`, `listInfo()`.** 읽기 전용 열기는 폴더·소금이 없으면 던지고 아무것도 쓰지 않아요. `listInfo()`는 `EntryInfo`(평문 없음). `doctor`가 이것만 쓰고, 손상된 항목에는 `discard(key, { force: true, reason })` 안내 줄을 보여 줘요.
- 2프로세스 시험(3경우 × 50회)을 실패했던 씨앗 둘(487072, 487065)로 다시 돌려 둘 다 50/50(`test/logs/twoproc-fixed.txt`, `twoproc-fixed2.txt`).

### 공개 API 변경 기록 (0.1.0-rc1 → 0.1.0, 2026-12-20)

앱 코드가 닿는 바뀐 점만 적어요. 근거 조건은 [docs/INVARIANTS.md](docs/INVARIANTS.md)의 ID예요.

| 바뀐 것 | 전 (0.1.0-rc1) | 후 (0.1.0) | 옮기는 법 | 조건 |
|---|---|---|---|---|
| **`EntryInfo` 새 형** | 오류·사건·`reconcile()` 결과의 `entry`가 `JournalEntry`(평문 `nextPrivateState` 포함, guard가 쓰는 바로 그 객체) | `EntryInfo`: `nextPrivateState` 없는 **동결 사본**(`txIds`·`owner`도 동결). `entryInfo(e)`로 만들고, `index.ts`·`browser.ts`가 형과 함수를 내보내요 | `entry.nextPrivateState`를 읽던 코드는 자기 `JournalStore`에서 직접 읽어요. `entry`를 고치던 코드는 동작하지 않아요(일지에 닿지 않음) | I25, I12·I13 |
| **`pending()` 정리됨** | 저장소 `list()`를 그대로(평문 후보 상태 포함) | `{ entries: EntryInfo[], unreadable }` | 위와 같음 | I25 |
| **`settle` 없앰** | 공개 객체에 `settle(entry)`가 있었음 | 없음. 공개 함수는 `callTx`, `reconcile`, `resolve`, `discard`, `pending` | `reconcile()`을 부르세요(같은 판정, 잠금·항목별 실패 격리 포함) | I18, I23 |
| **`discard(key, { force: true, reason })`** | `discard(key)`는 못 읽는 항목·다른 망 항목만. 같은 망의 손상된 항목(번호·TTL 없음, 깨진 TTL, 16진수 번호 없음)은 빠져나갈 길이 없었음 | 손상된 항목(`stuckReason`)만 사람이 지울 수 있어요. `reason` 필수, `resolved` 사건(`action: 'force-discard'`, `entry`, `detail`)과 같은 기록을 돌려줘요(`DiscardRecord`). 정할 수 있는 항목, 체인이 착지를 보이는 항목(→ `resolve`), 체인에 못 묻는 항목은 거부 | 새 기능. `force` 없이 부르면 거부 메시지가 이 길과 이유를 알려 줘요 | I21, I1 예외 |
| `discard()` 반환값 | `void` | `DiscardRecord \| null`(지운 것이 없으면 `null`) | 반환값을 안 쓰던 코드는 그대로 | I21 |
| `resolved` 사건 | `{ kind, key, action }` | `discard`·`force`는 `entry?: EntryInfo`, `detail?: string`도 실어요 | 칸이 늘기만 함 | I22, I25 |
| 형 내보내기 | — | `DiscardOptions`, `DiscardRecord` | — | — |
| **깨진 TTL 판정** (T10 2차) | `ttl`이 날짜로 안 읽히면 `pending`, `retryAfterMs = NaN`(체인이 `SucceedEntirely`를 보이면 저장) | `undecidable`, `retryAfterMs` 없음, 체인 답과 상관없이 자동 저장·삭제 안 함(TTL 없음과 같음) | 착지했으면 `resolve()`, 아니면 `discard(key, { force: true, reason })`. guard가 쓴 항목에는 생기지 않아요(손상·다른 작성자만) | I17, I21 |
| `FileJournalStore` 생성자 (T10 2차) | `new FileJournalStore(dir, pw)` | 셋째 인자 `{ readOnly?, holdStaleMs? }`, `FileJournalStore.open(dir, pw, opts)`, `listInfo()`, `hold(key)`. 폴더에 `<key>.lock`·`<key>.hold`·`<key>.entry.<uuid>.tmp` 파일이 잠깐 생겨요 | 그대로 동작. 읽기만 하는 도구는 `open(…, { readOnly: true })` + `listInfo()` | I6, I9, I18, I25 |
| `JournalStore.hold?` (T10 2차) | — | 선택 메서드 `hold(key): Promise<release \| null>`. 있으면 guard가 `withLock` 안에서 잡아요 | 직접 만든 저장소는 없어도 돼요(그러면 프로세스 사이 I18은 그 저장소 몫) | I18 |
| 파일 저장소의 `link()` 필요 (T10 2차) | `create`는 `open('wx')` | `create`·소금이 `link()`를 써요 | `link()`를 못 하는 파일 시스템(일부 FAT·exFAT)에서는 `create`가 던져요 | I6, I3 |

판정표(`decide`)는 3번 줄만 바뀌었어요: 깨진 TTL이 TTL 없음과 같은 `undecidable`이 됐어요(T10 2차, INVARIANTS.md I17). 나머지 줄은 그대로예요.

### 0.0.2 (2026-12-19)

Node 전용 최소 구현. 옛 시제품의 고정 15초 버림 결함을 고쳤어요. 블록 기다림은 `watchForTxData`를 `waitMs`까지만 기다렸고, 시간 초과를 "못 찾음"으로 셌어요(0.1.0-rc1에서 "명시적 빈 답"만 근거로 바꿈). 브라우저 탭 사이 잠금은 이 판 범위 밖이었고 0.1.0-rc1에서 Web Locks + IndexedDB로 넣었어요. 이 판의 `npm test`는 37개였어요.
