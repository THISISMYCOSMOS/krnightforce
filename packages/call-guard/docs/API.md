# API 명세 v0 (call-guard 0.0.x)

대상: midnight-js 6.0.x를 쓰는 DApp. 코드 기준 `src/`. 바뀌면 이 문서부터 고쳐요.

## createCallGuard(providers, options) → CallGuard
| 인자 | 타입 | 필수 | 설명 |
|---|---|---|---|
| providers | midnight-js `ContractProviders` | 예 | `submitCallTx`에 넘기던 것 그대로. `privateStateProvider` 필요 |
| options.journal | `JournalStore` | 예 | 일지 저장소. Node는 `FileJournalStore`, 시험은 `MemoryJournalStore`, 브라우저는 `IndexedDbJournalStore`(S6, 예정) |
| options.ttlMarginMs | number | 아니요 | TTL이 지나고 이만큼 더 기다린 뒤에야 "안 보임 = 안 들어감"으로 판단. 기본 120000 |
| options.lookupTimeoutMs | number | 아니요 | 정리할 때 거래 번호 하나를 인덱서에서 기다리는 시간. 기본 10000 |
| options.coinCheck | boolean \| `InflightRegistry` | 아니요 | 같은 코인 충돌 검사. 기본 켬(Node 파일 등록부). 브라우저에선 끔 |
| options.onEvent | `(e: GuardEvent) => void` | 아니요 | 화면·로그용 알림 |
| options.now | `() => Date` | 아니요 | 시험용 시계 |

## CallGuard
### callTx(options) → Promise\<FinalizedTxData\>
`submitCallTx(providers, options)`를 그대로 바꿔 끼우는 자리. `options`도 같아요(`compiledContract, contractAddress, circuitId, privateStateId, args`). `privateStateId`는 필수.

순서: 열린 호출 검사 → 지금 상태 해시 → `createUnprovenCallTx` → **일지 쓰기(built)** → 증명·잔액 맞추기(SDK) → 보내기 직전 거래 번호·TTL 기록(submitting) → 노드에 보냄(submitted) → 블록 기다림 → 성공이면 새 상태 저장 → 일지 지움.

| 던지는 오류 | 언제 | 일지 |
|---|---|---|
| `PendingCallError` | 같은 계약·같은 상태에 정리 안 된 호출이 있음 | 그대로 둠. 먼저 `reconcile()` |
| `CoinConflictError` | 같은 지갑의 다른 거래와 같은 코인을 씀(검사 켰을 때) | 지움(안 보냈으니까) |
| SDK 오류(보내기 전) | 회로 assert, 증명·잔액 실패 | 지움 |
| SDK 오류(보낸 뒤) | 기다리다 끊김·시간 초과 | **남김** → 다음 `reconcile()`이 정리 |

### reconcile() → Promise\<Settlement[]\>
앱을 열 때, 첫 호출 전에 한 번 불러요. 일지의 모든 항목을 아래 표대로 정리해요.

| 일지 상태 | 체인 | 결과 `outcome` | 하는 일 |
|---|---|---|---|
| built(번호 없음) | 상관없음 | `dropped` | 일지만 지움. 노드에 간 적 없음 |
| submitting/submitted | 성공으로 들어감, 기기 상태가 시작 때와 같음 | `stored` | 새 상태 저장 후 일지 지움 |
| 〃 | 성공으로 들어감, 기기 상태가 그사이 바뀜 | `conflict` | **덮어쓰지 않음**. 일지 남김. 사람이 판단 |
| 〃 | 실패로 들어감 | `dropped` | 일지만 지움. 상태 그대로 |
| 〃 | 안 보임, TTL+여유 지남 | `dropped` | 일지만 지움. 더는 들어갈 수 없음 |
| 〃 | 안 보임, TTL 전 | `pending` | 아무것도 안 함. 아직 들어갈 수 있음 |

`Settlement = { entry: JournalEntry, outcome, detail: string, ms: number }`

### pending() → Promise\<JournalEntry[]\>
읽기만 해요. 화면에 "정리 안 된 호출 n개"를 띄울 때.

## GuardEvent
| kind | 언제 | 내용 |
|---|---|---|
| `journal` | 일지를 쓴 직후(증명 전) | entry |
| `submitted` | 노드가 받은 직후 | entry(txIds 포함) |
| `settled` | callTx가 끝나거나 reconcile이 한 항목을 정리했을 때 | entry, outcome, detail, ms |

## JournalEntry (형식 v1, 공개)
| 필드 | 타입 | 설명 |
|---|---|---|
| id | string(UUID) | |
| contractAddress | string | |
| privateStateId | string | |
| circuitId | string | |
| phase | `built` \| `submitting` \| `submitted` | |
| prevHash | string | 시작 때 저장돼 있던 비공개 상태의 sha256 |
| nextPrivateState | 계약별 값 | 들어가면 저장할 상태. 일지 밖으로는 암호화된 채로만 |
| txIds | string[] | 완성된 거래의 모든 식별자. 보내기 **전에** 적음 |
| ttl | ISO 시각 | 거래의 가장 이른 intent TTL |
| createdAt, updatedAt | ISO 시각 | |

저장 형식: 항목 하나에 파일(또는 레코드) 하나, `{ v: 1, iv, tag, data }`, AES-256-GCM, 키는 비밀번호+salt(scrypt, 브라우저는 PBKDF2). bigint와 바이트는 `{$b}`, `{$u}`로 적어요.

## JournalStore (직접 만들 때)
```ts
interface JournalStore {
  put(e: JournalEntry): Promise<void>;   // 원자적으로(반쪽 기록 없이)
  get(id: string): Promise<JournalEntry | null>;
  list(): Promise<JournalEntry[]>;       // createdAt 오름차순
  remove(id: string): Promise<void>;
}
```

## CLI
`CALL_GUARD_PASSWORD=... call-guard doctor --journal <dir> [--indexer <graphql url>]`
읽기만 해요. 각 항목의 단계와 거래가 체인에 있는지 보여 줘요. 저장·버림은 DApp의 `reconcile()`만 해요.

## 예정 API (S6~S8)
- `IndexedDbJournalStore(dbName, password)`: 브라우저 일지.
- `guard.deployTx(options)`: `deployContract` 자리. 서명 키와 첫 비공개 상태를 같은 규칙으로 일지에 적음.
- 탭 사이 잠금: `navigator.locks`로 S3을 여러 탭에 적용.
