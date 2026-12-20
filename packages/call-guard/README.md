# call-guard (0.1.0-rc1)

Midnight DApp의 계약 호출 한 번이 **증명 → 제출 → 블록 → 비공개 상태 저장**까지 끝까지 가도록 지키는 midnight-js 6 래퍼예요.
Proof Kit이 "계약을 제대로 짰나"를 본다면, call-guard는 "그 호출이 체인과 기기에 똑같이 남았나"를 봐요.

설계: [DESIGN.md](DESIGN.md) · 불변 조건: [docs/INVARIANTS.md](docs/INVARIANTS.md)

## 왜

midnight-js `submitTx`는 거래가 블록에 들어간 걸 확인한 **뒤에야** 새 비공개 상태를 저장해요. 그 사이에 탭이 닫히거나 프로세스가 죽거나 연결이 끊기면, 거래는 체인에 들어갔는데 기기엔 옛 상태가 남아요. 그 뒤 같은 상태로 하는 호출은 계속 실패해요. 투표 DApp이라면 표가 사라져요(SDK 문서에도 "Private state updates are NOT stored"라고 적혀 있어요).

이 틈은 짧지 않아요. Preview에서 제출을 시작한 뒤 저장까지 약 21초가 걸렸어요(끊김 없는 5회, testkit 지갑). 사람이 그 사이에 탭을 닫을 수 있는 시간이에요.

midnight-js #807(Durable Transactions)이 이 문제를 다루고 있고, call-guard는 #807이 다루는 문제의 한 구현이에요. 공식 SDK가 이 기능을 흡수하면 그걸 쓰세요.

## 설치

아직 npm에 공개하지 않았어요. 저장소에서 꾸러미를 만들어 설치해요.

```sh
cd packages/call-guard && npm install && npm pack          # dist를 빌드한 뒤 proof-kit-call-guard-0.1.0-rc1.tgz 생성
cd <내 DApp> && npm install <경로>/proof-kit-call-guard-0.1.0-rc1.tgz
```

- 필요 조건: Node 22.18 이상, peer 의존성 `@midnightntwrk/midnight-js-contracts` ^6.0.0, `@midnightntwrk/ledger-v9`
- 설치 확인: `CALL_GUARD_PASSWORD=... npx call-guard doctor --journal <일지 폴더>` (읽기만 함)
- 기존 DApp에 끼우는 변경은 추가 12줄, 삭제 1줄이에요(`submitCallTx`를 부르는 곳 하나 기준, 화면 처리 코드 제외). 줄별 내역: [test/pack/ADOPT.md](test/pack/ADOPT.md)

## 쓰는 법

전제 두 가지:
- `createCallGuard`에 `indexerUri`(인덱서 GraphQL v4 주소) 또는 `chain`을 꼭 줘요. "안 들어간 거래"는 기기 시계가 아니라 체인 시간으로만 판정해요.
- `providers.config.ttlSeconds`가 있어야 해요. midnight-js 6이 거래 TTL을 여기서 정하고, call-guard는 TTL 없는 거래를 보내지 않아요. 확정 안 된 호출이 같은 상태의 다음 호출을 막는 시간이 TTL에 묶이니 짧게(예: 600초) 잡기를 권해요.

### Node

```ts
import { createCallGuard, FileJournalStore, PendingCallError, CallNotStoredError } from '@proof-kit/call-guard';

const providers = { /* 기존 midnight-js providers */ config: { networkId, ttlSeconds: 600 } };
const guard = createCallGuard(providers, {
  journal: new FileJournalStore('./call-guard-journal', password), // 비밀번호 12자 이상
  indexerUri: 'https://indexer.example/api/v4/graphql',
});

await guard.reconcile(); // 앱 시작 때 한 번: 지난번에 끊긴 호출 정리

try {
  const found = await guard.callTx({ compiledContract, contractAddress, circuitId, privateStateId, args }); // submitCallTx 대신
} catch (e) {
  if (e instanceof PendingCallError) showBusy(e.message);                          // 같은 상태에 진행 중이거나 정리 안 된 호출 있음
  else if (e instanceof CallNotStoredError) showPending(e.outcome, e.retryAfterMs); // 보냈지만 아직 저장 전. 일지가 지킴
  else throw e;
}
```

### 브라우저

```ts
import { createCallGuard, IndexedDbJournalStore } from '@proof-kit/call-guard/browser';

const guard = createCallGuard(providers, {
  journal: new IndexedDbJournalStore('my-dapp', password),
  indexerUri: INDEXER_GRAPHQL_URL,
});
await guard.reconcile();
// 이후는 Node와 같음
```

- 보안 컨텍스트(https 또는 localhost)가 필요해요. WebCrypto, Web Locks, `randomUUID`를 써요.
- 탭 사이 겹침은 Web Locks로 막아요. 같은 상태에 두 탭이 동시에 호출하면 하나만 통과해요.
- 꾸러미 쪽이 아니라 DApp 쪽에서 준비할 것(실제 devnet 브라우저 시험에서 확인): Midnight WASM 꾸러미를 묶는 번들러 설정(vite-plugin-wasm 같은 것), 브라우저용 비공개 상태 저장소(midnight-js에 기본 제공 없음), 브라우저에서 읽는 ZK 설정 공급자. 시험에서 쓴 대용품은 `test/browser-devnet/`에 있어요.

### 오류, 사건, 나머지 API

| 이름 | 언제 |
|---|---|
| `PendingCallError` | 같은 (계약, 비공개 상태)에 다른 호출·정리가 진행 중이거나 정리 안 된 호출이 있어서 보내지 않음 |
| `CallNotStoredError` | 보냈지만 비공개 상태를 저장하지 못함. `outcome`이 이유, `retryAfterMs`가 다시 볼 시각. 일지는 남김(`dropped` 제외) |
| `CoinConflictError` | Node에서 `coinCheck: true`일 때, 같은 지갑의 다른 진행 중 거래와 같은 코인을 써서 보내지 않음 |
| `InvariantError` | 불변 조건 위반. 아무것도 지우지 않고 멈춤 |

- 오류와 사건(`onEvent`: `journal`, `submitted`, `settled`, `resolved`)에는 `EntryInfo`가 붙어요. 일지 항목에서 새 비공개 상태(평문)를 뺀 고정 사본이에요.
- `guard.pending()`: 지금 일지에 있는 항목 목록(같은 `EntryInfo` 사본, 읽기만 함).
- `guard.resolve(key, 'store' | 'drop' | { set })`: `conflict`·`undecidable`을 개발자가 정해요. 체인이 착지를 보여 줄 때만 받아요.
- `guard.discard(key)`: `unreadable` 또는 `foreign` 항목만 지워요.
- 기다림 상한: SDK는 블록까지 무한정 기다리지만 `callTx`는 `waitMs`(기본 120초) 뒤 `CallNotStoredError('pending')`를 던지고 일지를 지켜요.
- 곁 검사(Node, 기본 꺼짐 `coinCheck: true`): 계약 호출의 코인은 증명 뒤 잔액 맞추기에서 정해져서 증명 시간은 못 아끼고, 노드 거부와 지갑 코인 잠김만 막아요.

### doctor

```sh
CALL_GUARD_PASSWORD=... npx call-guard doctor --journal <dir> [--indexer <url>]
```

일지를 항목마다 한 줄로 보여 주고 아무것도 바꾸지 않아요. 저장·버림은 DApp의 `reconcile()`이 해요(비공개 상태 저장소는 DApp만 열 수 있음).

## 결과 9종

`reconcile()`과 `CallNotStoredError.outcome`이 내는 값이에요.

| 결과 | 뜻 | 일지 | DApp이 할 일 |
|---|---|---|---|
| `stored` | 거래가 완전히 성공(SucceedEntirely)했고 새 비공개 상태를 저장함(또는 이미 저장돼 있음) | 지움 | 없음 |
| `dropped` | 노드에 넘기기 전에 끊겼거나, 체인 시간이 TTL + 여유(기본 120초)를 넘었는데 거래가 없거나 완전히 실패함. 비공개 상태는 그대로 | 지움 | 필요하면 다시 호출 |
| `pending` | 인덱서가 "없음"이라고 답했지만 아직 TTL + 여유 전 | 남김 | `retryAfterMs` 뒤 `reconcile()` |
| `offline` | 체인에 물을 수 없었음(답 없음) | 남김 | 연결이 돌아오면 `reconcile()` |
| `undecidable` | 일부만 성공(FailFallible) | 남김 | `resolve()`로 결정 |
| `conflict` | 착지했지만 그 사이 저장된 비공개 상태가 바뀜 | 남김 | `resolve()`로 결정(덮어쓰기는 자동으로 하지 않음) |
| `busy` | 살아 있는 다른 호출(다른 탭·프로세스)이 이 항목을 쥐고 있음 | 남김 | 나중에 다시 |
| `unreadable` | 일지 항목을 복호화할 수 없음(비밀번호 틀림, 파일 손상) | 남김 | 비밀번호 확인 또는 `discard()` |
| `foreign` | 다른 망(제네시스가 다름)에서 적은 항목 | 남김 | 확인 뒤 `discard()` |

판정 원칙: 체인이 증명할 때만 지우고, 시작 때와 다른 저장 상태는 덮어쓰지 않고, 체인에 못 물으면 판정하지 않아요. 일지는 증명 전에 바뀔 비공개 상태를 AES-256-GCM으로 암호화해 적고, 노드에 보내기 **직전에** 거래 번호와 TTL을 적어요.

## 공식 도구와의 경계

| 공식 쪽 | 하는 일 | call-guard와의 관계 |
|---|---|---|
| midnight-js #807 (Durable Transactions) | 오류 없는 끊김 복구를 SDK에 넣자는 제안. 확인 시점 기준 구현 없음({{C-O1 확인 날짜}}) | call-guard는 #807이 다루는 문제의 한 구현. #807이 병합되면 공식 기능을 쓰세요 |
| midnight-js #1690·#1807 수정 | 오류가 **났을 때** 상태·서명 키를 돌려줌 | 겹치지 않음. call-guard는 오류조차 나지 않는 끊김(탭 닫기, 프로세스 종료, 연결 끊김) 뒤를 맡음 |
| Passport SDK | 백업, 기기 이동, 복구 흐름 | 손대지 않음. 백업·기기 이동은 Passport 몫 |
| midnight-js 가이드 | 끊긴 뒤 복구는 수작업이라고 안내 | 그 수작업을 부품으로 만든 것 |

**공식이 흡수하면 그걸 쓰세요.**

## 한계

1. **사람이 실제로 겪은 기록은 0건이에요.** 모든 근거는 일부러 끊은 시험이에요. 호출당 실제 유실 빈도는 몰라요.
2. **Lace 지갑으로는 시험하지 않았어요.** 지갑은 testkit 지갑(wallet-sdk-facade)을 따로 띄워 대신했어요.
3. **midnight-js 6.0.x에서만 시험했어요.**
4. **약 21초라는 틈은 testkit 지갑, 계약 1개, 끊김 없는 5회 기준이에요.** Lace가 더 빨리 돌려주면 줄 수 있어요. 로컬 devnet에서는 제출 뒤 저장까지 약 1초였어요.
5. **다른 기기에서 바꾼 비공개 상태는 감지하지 못해요.** 한 기기의 일지와 저장소만 봐요.
6. **부하 분산기 뒤에 높이가 다른 인덱서 복제본이 여럿이면** 착지한 거래를 "없음"으로 볼 수 있는 틈이 남아요. `indexerUri`를 인덱서 하나(또는 고정 세션)로 두면 없어져요. 이런 인덱서로는 시험하지 않았어요.
7. **전원 차단·OS 충돌은 시험하지 않았어요.** 파일 일지는 fsync 순서까지만 시험으로 봤고, 디스크에 닿는지는 OS·파일 시스템 전제예요. 디렉터리 fsync를 못 하는 플랫폼에서는 전원 차단 때 이름 바꾸기가 사라질 수 있어요.
8. **가상 사용자 시험은 대용 검증이에요.** README와 꾸러미만 받은 에이전트가 끼워 본 시험이고 사람 시험이 아니에요({{C-U3 결과}}).
9. **조사한 제3자 DApp 26개 중 일지가 꼭 필요한 건 6개예요.** 나머지는 상태가 체인에 다 있거나, 비밀을 주 비밀에서 파생하면 일지 없이 풀려요(DESIGN.md).

불변 조건 문서에 적힌 남은 틈:
- **다른 OS 프로세스 둘이 같은 파일 일지를 동시에 정리**하는 경우는 막지 않아요. 같은 프로세스 안과 브라우저 탭 사이는 막아요. 두 프로세스 시험: {{C-A5 결과}}.
- 제출 전 실패 뒤 일지 항목 지우기 자체가 실패하면 예약이 남아, Node에서 같은 상태를 `maxBuildMs`(기본 30분) 동안 막을 수 있어요.
- 파일 손상이나 다른 작성자 때문에 거래 번호·TTL이 빠진 항목은 `reconcile`·`resolve`·`discard` 어느 것으로도 지울 수 없어요. 사람용 탈출구는 {{C-A2: I21 처리 결과}}.
- 노드 거절 판정은 오류 문구(`1010`, `Invalid Transaction`)에 기대요. 기본 설정(`fastDrop: false`)에서는 거절과 전송 오류가 같은 길이라 영향이 없어요.

안 하는 일: 백업·기기 이동(Passport SDK 몫), 서명 키, 배포(deploy) 감싸기, 검증키 검사(midnight-js 6.0.0이 증명 전에 막음), 일지 없이 이미 잃은 상태 되살리기.

## 필요 없는 경우

- **비밀이 주 비밀에서 파생되는 DApp.** 비공개 상태가 "주 비밀 + 공개 값"으로 다시 만들어지면 끊겨도 다시 계산하면 돼요. 예: 투표 비밀을 지갑 주 비밀과 회차 번호로 만드는 경우. 비밀이 난수 하나뿐인 DApp은 이 설계로 바꾸는 쪽이 call-guard보다 나아요.
- **상태가 체인에 다 있는 DApp.** 잃을 비공개 상태가 없으면 체인을 다시 읽으면 끝나요. 예: 공개 카운터, 공개 게시판. `privateStateId` 없는 호출에는 call-guard를 쓰지 않아요(`callTx`가 거부함).

자세한 예: {{T1: docs/WHEN-NOT.md 링크}}

## 시험 결과

| 시험 | 환경 | 결과 | 기록 |
|---|---|---|---|
| `npm test` | 가짜 SDK·체인, 판정·예외 경로·일지·불변 조건(속성·모델) | ok {{N_TESTS}}줄, not ok 0줄 (56c49a9에서 87줄) | 명령 출력 |
| 실제 Chromium 종료 4종 + 두 탭 (`npm run test:browser`) | Chromium 1243, 가짜 체인 | 6/6: 정상 닫기·새로고침·렌더러 크래시·브라우저 강제 종료 모두 `stored`, 두 탭 동시 호출은 하나만 통과, 다른 탭 호출 중 `reconcile`은 `busy` | `test/logs/browser-B3.txt` |
| 브라우저 + 실제 로컬 devnet | 페이지 안에서 midnight-js·ledger WASM·IndexedDB 일지, 남이 만든 투표 DApp | 11/11: 제출 직후 탭 크래시·브라우저 강제 종료 → 다시 열면 `stored`, 증명 전 끊김 → `dropped`, 끊김 없음 정상. 일반 SDK 대조는 표 분실. 최종 집계 찬3 반1 | `test/logs/browser-devnet-B4.txt` |
| Node + 실제 로컬 devnet | 남이 만든 투표 DApp | 5/5: 일반 SDK 끊김은 표 분실, call-guard 제출 뒤 끊김·인덱서 연결 끊김은 `stored`, 보내기 전 끊김은 `dropped`, 끊김 없음 정상. 찬3 반1, 남은 일지 0 | `test/logs/devnet-0.1.0.txt` |
| Preview 공개망 끊김 | 자체 계약, testkit 지갑, 무작위 시점 끊김 | 일반 SDK 끊김 12/12 분실, call-guard 13/13 복구, 잘못 저장 0 (0.1.0 이전 판, 변경 기록 참고). 0.1.0 판 재시험: {{C-V3 결과}} | `test/logs/preview-RESULT.md` |
| 기존 DApp에 끼우는 변경 | 꾸러미 빌드 | 추가 12줄, 삭제 1줄 | `test/pack/ADOPT.md` |

직접 짠 짧은 일지와의 비교 (틀린 판정 수 / 시도 수):

| 예외 칸 | 직접 일지 | call-guard |
|---|---|---|
| 대기 거래를 성급히 실패로 봄 | {{V1}} | {{V1}} |
| 두 탭(두 프로세스) | {{V1}} | {{V1}} |
| TTL을 모름 | {{V1}} | {{V1}} |
| 저장 직후 죽음 | {{V1}} | {{V1}} |
| 부분 성공(FailFallible) | {{V1}} | {{V1}} |
| 인덱서 멈춤 | {{V1}} | {{V1}} |

다시 돌리는 법:
- 로컬 devnet: `docker compose -f test/devnet/devnet.yml up -d`. 프록시 뒤라면 `-f test/devnet/devnet.override.yml`도 붙이고 CA 묶음을 `test/devnet/certs/`에 복사해요(안 하면 증명 서버가 srs.midnight.network에서 UnknownIssuer로 멈춤). 투표 DApp은 `COMPACTC=... test/fetch-voting.sh`로 받아 컴파일해요(라이선스가 없어 저장소에 넣지 않음).
- Node devnet: 장치 폴더마다 `node test/vote.ts ...`
- 브라우저 devnet: `COMMIT_S=480 node test/browser-devnet/run.ts`
- Preview: `test/wallet-daemon.ts` + `test/trials.ts`

## 변경 기록

- **0.1.0-rc1 (2026-12-20):** 브라우저 진입점(IndexedDB 일지, Web Locks), 결과에 `foreign` 추가, 인덱서 두 단계 읽기, 오류·사건에서 평문 제거(`EntryInfo`), 파일 일지 fsync, 노드 거절·FailEntirely는 기본으로 체인 시간까지 기다림, npm 꾸러미 빌드와 `doctor` bin.
- **0.0.2 (2026-12-19):** Node 전용 최소 구현. Preview 끊김 시험(12/12 분실 대 13/13 복구)은 이 계열에서 돌렸어요.
