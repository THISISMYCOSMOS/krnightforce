# 일지 형식 (call-guard 0.1.0)

이 문서는 call-guard가 호출마다 남기는 일지 항목의 구조와 저장 방식을 적어요. 기준은 코드예요: 항목 필드는 `src/core/types.ts`의 `JournalEntry`, 암호화 봉투는 `src/core/seal.ts`, 저장소는 `src/journal/file.ts`(Node)·`src/journal/indexeddb.ts`(브라우저)·`src/journal/memory.ts`(시험용)예요. 코드와 이 문서가 다르면 코드가 맞고, 이 문서를 고쳐야 해요.

본 커밋: `56c49a9`.

## 1. 한눈에

- (계약 주소, 비공개 상태 id) 쌍마다 항목이 **하나**예요. 이미 있으면 새 호출은 자리를 못 잡아요.
- 항목은 JSON으로 바꾼 뒤(`src/core/codec.ts`) AES-256-GCM으로 암호화해서 저장해요. 디스크와 IndexedDB에 평문 비공개 상태가 남지 않아요.
- 호출이 끝나면(저장됨, 버림, 사람이 정함) 항목은 지워져요. 남아 있는 항목은 "아직 정리되지 않은 호출"이에요.

## 2. 항목 필드 (`JournalEntry`)

필드 15개예요. "언제 채워짐"은 `src/guard.ts`의 `callTxLocked`가 그 필드를 처음 쓰는 단계예요.

| 필드 | 타입 | 언제 채워짐 | 설명 |
|---|---|---|---|
| `key` | `string` | reserved | `sha256(contractAddress + "\u0000" + privateStateId)`의 16진수(`keyOf`, `src/core/hash.ts`). 파일 이름이자 IndexedDB 키라서, 한 쌍에 열린 호출은 하나뿐이에요. |
| `id` | `string` | reserved | 이 호출 하나의 난수 UUID(`crypto.randomUUID()`). 덮어쓰기·지우기는 저장된 항목의 `id`가 같을 때만 해요. |
| `contractAddress` | `string` | reserved | 호출한 계약 주소. 정리할 때 이 주소의 비공개 상태 저장소를 열어요. |
| `privateStateId` | `string` | reserved | 비공개 상태 id. 이게 없는 호출은 `callTx`가 받지 않아요. |
| `circuitId` | `string` | reserved | 호출한 회로 이름. 오류 문구와 로그에만 써요. |
| `phase` | `Phase` | reserved부터 단계마다 | `reserved`·`built`·`submitting`·`submitted` 중 하나. 뒤로 가지 않아요(3절). |
| `owner` | `Owner` | reserved | 이 호출을 돌리는 쪽. `{ pid, host, run }`. 제출 전 단계에서 "주인이 살아 있나"를 볼 때만 써요. |
| `prevHash` | `string?` | built | 호출을 시작할 때 저장돼 있던 비공개 상태의 해시(`stateHash`). 저장 상태가 이것과 다르면 덮어쓰지 않아요(`conflict`). |
| `nextHash` | `string?` | built | `nextPrivateState`의 해시. 저장 상태가 이미 이것이면 "이미 저장됨"으로 보고 끝내요. |
| `nextPrivateState` | `unknown?` | built | 거래가 들어가면 저장소에 넣을 새 비공개 상태 자체. 증명 **전에** 적어요. 밖으로 내보내는 사본에서는 빠져요(4절). |
| `txIds` | `string[]?` | submitting | 완성된 거래의 식별자 전부. 노드에 넘기기 **직전에** 적어요. 16진수만 적고 앞의 `0x`는 떼요(I21). submitted 단계에서 노드가 돌려준 번호가 16진수이고 처음 보는 것이면 맨 앞에 더해요. |
| `ttl` | `string?` | submitting | 거래 TTL(ISO 시각). 거래 안 intent들의 TTL 중 가장 이른 값이에요. **체인 시간**이 이 값 + 여유(`ttlMarginMs`, 기본 120초)를 넘어야 "못 찾음"을 "안 들어감"으로 봐요. TTL 없는 거래는 보내지 않아요. |
| `network` | `string?` | reserved | 호출한 망의 제네시스 해시(`chain.genesis()`). 지금 망과 다르면 `foreign`으로 두고 지우지 않아요. |
| `createdAt` | `string` | reserved | 항목을 만든 시각(ISO, 기기 시계). 목록 정렬에만 써요. |
| `updatedAt` | `string` | 쓸 때마다 | 마지막으로 다시 쓴 시각(ISO, 기기 시계). Node에서 제출 전 항목이 `maxBuildMs`(기본 30분)보다 오래되면 주인이 버린 것으로 봐요. |

`Owner`의 필드:

| 필드 | 타입 | 설명 |
|---|---|---|
| `pid` | `number` | Node는 프로세스 번호. 브라우저는 늘 `0`. |
| `host` | `string` | Node는 `os.hostname()`. 브라우저는 늘 `'browser-tab'`. |
| `run` | `string` | 실행마다 새로 뽑는 UUID. 번호가 같아도 이 값이 다르면 죽었다 다시 뜬 프로세스로 봐요(컨테이너의 1번 프로세스 같은 경우). |

시간 필드 중 판정에 쓰는 것은 `ttl`뿐이고, 비교 대상은 인덱서에서 읽은 체인 시간이에요. `createdAt`·`updatedAt`은 기기 시계라서 제출 뒤 판정에는 쓰지 않아요.

## 3. 단계와 단계마다 있는 필드

```
reserved ──▶ built ──▶ submitting ──▶ submitted ──▶ (판정) ──▶ 항목 지움
```

| 단계 | 뜻 | 이 단계에서 새로 채워지는 필드 | 정리 방법 |
|---|---|---|---|
| `reserved` | 자리만 잡음. 아직 아무것도 만들지 않음 | `key`, `id`, `contractAddress`, `privateStateId`, `circuitId`, `phase`, `owner`, `network`, `createdAt`, `updatedAt` | 주인이 없으면 지움(`dropped`) |
| `built` | 증명 전 거래를 만들었고 새 상태를 적음. 아무것도 보내지 않음 | `prevHash`, `nextHash`, `nextPrivateState` | 주인이 없으면 지움(`dropped`) |
| `submitting` | 거래 번호와 TTL을 적고 노드에 넘기는 중. 도착했을 수도 있음 | `txIds`, `ttl` | 체인만 정함 |
| `submitted` | 노드가 받음 | (노드 번호를 `txIds`에 더할 수 있음) | 체인만 정함 |

다시 쓸 때마다 `checkTransition`(`src/core/invariants.ts`)이 확인해요: `key`·`id`는 그대로, 단계는 뒤로 가지 않음, 한 번 적은 `txIds`는 빠지지 않음, 한 번 적은 `ttl`·`prevHash`·`nextHash`는 바뀌지 않음(I12, I13). 노드에 넘기기 직전에는 `checkSubmittable`이 저장소에서 다시 읽은 항목이 이 호출이고, 단계가 `submitting`이고, 번호와 TTL이 다 적혀 있는지 봐요(I3, I4, I21).

## 4. 밖으로 나가는 사본 (`EntryInfo`)

사건(`onEvent`), 오류(`PendingCallError.entry`, `CallNotStoredError.entry`), `reconcile()` 결과, `pending()` 결과에 담기는 항목은 `entryInfo()`가 만든 **얼린 사본**이에요(I25).

- 빠지는 필드: `nextPrivateState`.
- 남는 필드: `key`, `id`, `contractAddress`, `privateStateId`, `circuitId`, `phase`, `prevHash`, `nextHash`, `ttl`, `network`, `createdAt`, `updatedAt`, 그리고 얼린 복사본인 `owner`와 `txIds`.
- 사본을 바꿔도 일지에는 아무 영향이 없어요.

## 5. 암호화 봉투 (버전 3)

저장소에 들어가는 값은 항목 JSON 자체가 아니라 아래 봉투 문자열이에요(`seal()`).

```json
{ "v": 3, "kdf": "pbkdf2-sha256", "it": 600000, "iv": "<12바이트 16진수>", "data": "<암호문 || GCM 태그, base64>" }
```

| 필드 | 설명 |
|---|---|
| `v` | 봉투 버전. 지금은 `3`. 읽을 때 `3`이 아니면 "unsupported journal envelope"로 실패하고, 그 항목은 `unreadable`이 돼요. |
| `kdf` | 키 유도 방식 이름. 늘 `"pbkdf2-sha256"`. 읽을 때 확인하지 않아요. |
| `it` | PBKDF2 반복 횟수. 쓸 때 `PBKDF2_ITERATIONS`(600,000)를 적어요. 읽을 때는 이 값을 쓰지 않고 저장소가 만들 때 유도한 키를 써요. |
| `iv` | AES-GCM 초기화 벡터. 쓸 때마다 새 난수 12바이트. |
| `data` | AES-256-GCM 암호문과 태그를 이어 붙여 base64로 적은 것. |

- 키: 비밀번호(12자 이상)와 32바이트 소금으로 PBKDF2-SHA256, 600,000회. 저장소마다 한 번 유도해서 써요. WebCrypto(`globalThis.crypto.subtle`)만 써서 Node 22 이상과 보안 맥락(https, localhost)의 브라우저에서 같은 코드가 돌아요.
- 소금은 봉투에 없고 저장소에 따로 하나 있어요(6절). 소금이나 비밀번호가 바뀌면 모든 항목이 `unreadable`이에요.
- 암호화 전 평문은 `encode()`의 JSON이에요. `bigint`는 `{ "$b": "<10진수>" }`, `Uint8Array`는 `{ "$u": "<16진수>" }`로 적어요. `Buffer`를 쓰지 않아서 Node와 브라우저에서 같은 상태가 같은 해시를 가져요.
- 0.0.2의 봉투 버전 2(scrypt)는 읽지 않아요. 쓰는 사람이 없어서 옮기는 코드도 없어요.

## 6. 저장소별 배치

### Node: `FileJournalStore(dir, password)`

| 경로 | 내용 |
|---|---|
| `<dir>/salt` | 소금(32바이트, 16진수 문자열). 처음 열 때 `wx`로 한 번만 만들어요. |
| `<dir>/<key>.entry` | 항목 하나의 봉투. |
| `<dir>/<key>.entry.<pid>.tmp` | `put()` 도중에만 있는 임시 파일. 이름 바꾸기로 `.entry`를 대신해요. |

- `create()`: `wx`(O_EXCL)로 열어서 이미 있으면 `false`. 데이터를 fsync한 뒤 닫고, 폴더도 fsync해요.
- `put()`: 저장된 항목의 `id`가 다르면 `JournalOwnershipError`. 임시 파일에 쓰고 fsync → 이름 바꾸기 → 폴더 fsync(I3). 폴더 fsync를 못 하는 플랫폼(EISDIR, EPERM, EINVAL, ENOTSUP, EBADF)은 건너뛰고, 다른 오류는 그대로 올려요.
- `get()`: 파일이 없으면 `null`. **빈 파일도 `null`**이에요(`create()`의 열기와 쓰기 사이에서 죽은 경우라 아무것도 만들지 않은 상태). 풀 수 없으면 `JournalUnreadableError`.
- `list()`: `.entry` 파일 전부. 못 읽는 항목은 던지지 않고 `unreadable`에 담아요. 항목은 `createdAt` 순.
- `remove(key, id?)`: `id`를 주면 저장된 항목이 그 호출일 때만 지워요. 지운 뒤 폴더 fsync.
- 프로세스 사이의 `put`·`remove` 조건 확인은 읽고-확인하고-쓰는 순서라서 "최선"이에요. 한 프로세스 안에서는 정확해요(`src/journal/file.ts` 머리말).

### 브라우저: `IndexedDbJournalStore(dbName, password)`

| 객체 저장소 | 키 | 값 |
|---|---|---|
| `meta` | `'salt'` | 소금(16진수 문자열). `add()`로 한 번만 만들어서, 탭 둘이 동시에 열어도 하나만 남아요. |
| `entries` | `<key>` | 항목의 봉투. |
| `entries` | `<key>#id` | 그 항목의 `id`(평문). 같은 트랜잭션 안에서 주인을 확인하려고 봉투 옆에 둬요. 난수 UUID라 비공개 정보가 아니에요. |

- 모든 쓰기는 `durability: 'strict'`인 readwrite 트랜잭션 하나이고, 트랜잭션이 끝난 뒤에 호출이 다음으로 가요.
- `create()`는 같은 트랜잭션 안에서 키를 확인하고 `add()`해요. `put()`·`remove()`도 같은 트랜잭션 안에서 `<key>#id`를 확인해서, 탭 사이에서도 정확해요.

### 시험용: `MemoryJournalStore`

같은 규칙(배타적 만들기, `id` 조건부 덮어쓰기·지우기)을 지키는 메모리 저장소예요. 암호화하지 않고 `encode()` 문자열을 그대로 둬요. 시험에만 써요.

## 7. 필드 대조표 (`src/core/types.ts` ↔ 이 문서)

| `JournalEntry` 필드 (types.ts 순서) | 이 문서 2절 | `entryInfo()` 사본에 있음 |
|---|---|---|
| `key` | 있음 | 예 |
| `id` | 있음 | 예 |
| `contractAddress` | 있음 | 예 |
| `privateStateId` | 있음 | 예 |
| `circuitId` | 있음 | 예 |
| `phase` | 있음 | 예 |
| `owner` (`pid`, `host`, `run`) | 있음 | 예(얼린 복사본) |
| `prevHash` | 있음 | 예 |
| `nextHash` | 있음 | 예 |
| `nextPrivateState` | 있음 | **아니요**(I25) |
| `txIds` | 있음 | 예(얼린 복사본) |
| `ttl` | 있음 | 예 |
| `network` | 있음 | 예 |
| `createdAt` | 있음 | 예 |
| `updatedAt` | 있음 | 예 |

15개 대 15개, 빠진 것과 더한 것 없음.

## 8. 이 형식을 보는 시험

`npm test` 출력의 `ok` 줄 이름이에요.

- `test/journal.unit.ts`: "second open call on the same private state refused", "no plaintext on disk", "reopen restores bigint/bytes", "wrong password refused", "list reports unreadable instead of throwing", "empty leftover of a crash inside create() reads as none", "I3 file journal: create fsyncs file then dir; put fsyncs tmp before rename and dir after; …"
- `test/idb.unit.ts`: "exclusive create", "reopen restores bigint/bytes", "wrong password: unreadable, listed not thrown", "put/remove conditional on entry id", "slot free again after remove"
- `test/hash.unit.ts`: "sha256 matches node:crypto (padding edges, utf-8)", "codec has no Buffer and round-trips bytes/bigint; stateHash stable"
- `test/calltx.unit.ts`: "I21 0x-prefixed id: journaled without 0x, looked up, stored", "I21 non-hex id from the node: not journaled, settled by the inspected ids", "I25 … no candidate-state bytes, entries frozen copies; mutating them changes no journal write"
- `test/invariants.prop.ts`: "I12/I13 runtime: second submit refused before it leaves; journal stays submitted with the first tx id"
- `test/settle.unit.ts`: "remove/put by entry id: a late reconcile leaves the newer call alone"
