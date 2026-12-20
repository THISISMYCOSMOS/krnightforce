# 일지 형식 (call-guard 0.1.0, 0.1.0-rc2에서 값 범위·해시 정렬 명시, 0.1.0-rc4에서 `scope` 필드)

이 문서는 call-guard가 호출마다 남기는 일지 항목의 구조와 저장 방식을 적어요. 기준은 코드예요: 항목 필드는 `src/core/types.ts`의 `JournalEntry`, 암호화 봉투는 `src/core/seal.ts`, 저장소는 `src/journal/file.ts`(Node)·`src/journal/indexeddb.ts`(브라우저)·`src/journal/memory.ts`(시험용)예요. 코드와 이 문서가 다르면 코드가 맞고, 이 문서를 고쳐야 해요.

본 커밋: 0.1.0(코드는 0.1.0-rc5와 같음. 대조는 0.1.0-rc5에서 함: `35958af` 위의 커밋; 일지 형식은 rc4와 같아 16필드 그대로. 앞선 대조 `97965a6`, rc4에서 `scope`까지 16필드).

## 1. 한눈에

- (계약 주소, 비공개 상태 id) 쌍마다 항목이 **하나**예요(`scope`를 주면 계정마다 하나). 이미 있으면 새 호출은 자리를 못 잡아요.
- 항목은 JSON으로 바꾼 뒤(`src/core/codec.ts`) AES-256-GCM으로 암호화해서 저장해요. 디스크와 IndexedDB에 평문 비공개 상태가 남지 않아요.
- 호출이 끝나면(저장됨, 버림, 사람이 정함) 항목은 지워져요. 남아 있는 항목은 "아직 정리되지 않은 호출"이에요.

## 2. 항목 필드 (`JournalEntry`)

필드 16개예요(rc4에서 `scope`를 더함). "언제 채워짐"은 `src/guard.ts`의 `callTxLocked`가 그 필드를 처음 쓰는 단계예요.

| 필드 | 타입 | 언제 채워짐 | 설명 |
|---|---|---|---|
| `key` | `string` | reserved | `sha256(contractAddress + "\u0000" + privateStateId)`의 16진수(`keyOf`, `src/core/hash.ts`). `scope`가 있으면 `sha256(scope + "\u0000" + contractAddress + "\u0000" + privateStateId)`. 파일 이름이자 IndexedDB 키라서, 한 쌍(계정마다)에 열린 호출은 하나뿐이에요. |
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
| `scope` | `string?` | reserved | 이 호출을 한 계정(`GuardOptions.scope`, 권장 `walletProvider.getCoinPublicKey()`). guard에 `scope`가 있을 때만 적어요. 지금 guard의 `scope`와 다르면 `foreign`으로 두고 저장·삭제하지 않아요(I27). 없으면 rc3 항목과 같아요(키도 같음). 비밀이 아니라 밖으로 나가는 사본에도 있어요. |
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
| `reserved` | 자리만 잡음. 아직 아무것도 만들지 않음 | `key`, `id`, `contractAddress`, `privateStateId`, `circuitId`, `phase`, `owner`, `network`, (`scope`), `createdAt`, `updatedAt` | 주인이 없으면 지움(`dropped`) |
| `built` | 증명 전 거래를 만들었고 새 상태를 적음. 아무것도 보내지 않음 | `prevHash`, `nextHash`, `nextPrivateState` | 주인이 없으면 지움(`dropped`) |
| `submitting` | 거래 번호와 TTL을 적고 노드에 넘기는 중. 도착했을 수도 있음 | `txIds`, `ttl` | 체인만 정함 |
| `submitted` | 노드가 받음 | (노드 번호를 `txIds`에 더할 수 있음) | 체인만 정함 |

다시 쓸 때마다 `checkTransition`(`src/core/invariants.ts`)이 확인해요: `key`·`id`는 그대로, 단계는 뒤로 가지 않음, 한 번 적은 `txIds`는 빠지지 않음, 한 번 적은 `ttl`·`prevHash`·`nextHash`는 바뀌지 않음(I12, I13). 노드에 넘기기 직전에는 `checkSubmittable`이 저장소에서 다시 읽은 항목이 이 호출이고, 단계가 `submitting`이고, 번호와 TTL이 다 적혀 있는지 봐요(I3, I4, I21).

## 4. 밖으로 나가는 사본 (`EntryInfo`)

사건(`onEvent`), 오류(`PendingCallError.entry`, `CallNotStoredError.entry`), `reconcile()` 결과, `pending()` 결과에 담기는 항목은 `entryInfo()`가 만든 **얼린 사본**이에요(I25).

- 빠지는 필드: `nextPrivateState`.
- 남는 필드: `key`, `id`, `contractAddress`, `privateStateId`, `circuitId`, `phase`, `prevHash`, `nextHash`, `ttl`, `network`, `scope`(있으면), `createdAt`, `updatedAt`, 그리고 얼린 복사본인 `owner`와 `txIds`.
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
- **값 범위(I26, 0.1.0-rc2):** `nextPrivateState`(그리고 해시하는 바탕 상태)는 이 코덱이 정확히 되살리는 값만 돼요: `null`, 불리언, 문자열, 유한한 수(`-0` 제외), `bigint`, `Uint8Array`(정확히 그 원형), 빈 칸·덧붙은 속성 없는 배열, 원형이 `Object.prototype`/`null`인 평범한 객체(열거 가능한 문자열 열쇠의 데이터 속성만)로 이것들을 담은 것. 열쇠가 `$b`나 `$u` **하나뿐인** 객체는 표지와 겹쳐서 빼요. 맨 위의 `undefined`/`null`은 "상태 없음"이에요. 그 밖(`Map`, `Set`, `Date`, 클래스 인스턴스, `Buffer`, 다른 TypedArray, `NaN`, `Infinity`, 객체·배열 안의 `undefined`, 순환)은 guard가 일지에 적기 전에 `JournalValueError`로 막아요(`src/core/codec.ts` `assertJournalable`). 그래서 이 범위에서는 `decode(encode(x))`가 `x`와 같아요. 형식 자체(표지 두 개)는 그대로예요.
- `prevHash`·`nextHash` = `stateHash(x)` = SHA-256(16진수 소문자 64자) of `canonical(x)`: `encode`와 같은 표지를 쓰되 **객체 열쇠를 정렬**한 문자열이에요(0.1.0-rc2부터; rc1은 열쇠 순서 그대로의 `encode(x)`였어요). 저장소가 열쇠 순서를 바꿔 돌려줘도 같은 해시예요. 상태 없음(`null`/`undefined`)은 `"null"`의 해시예요.
- 0.0.2의 봉투 버전 2(scrypt)는 읽지 않아요. 쓰는 사람이 없어서 옮기는 코드도 없어요.

## 6. 저장소별 배치

### Node: `FileJournalStore(dir, password, opts?)`

| 경로 | 내용 |
|---|---|
| `<dir>/salt` | 소금(32바이트, 16진수 문자열). 처음 열 때 한 번만 만들어요: 임시 파일에 쓰고 fsync → `link()` → 폴더 fsync. 다른 프로세스가 반쯤 쓴(빈) 소금을 읽는 순간이 없어요. |
| `<dir>/<key>.entry` | 항목 하나의 봉투. 보이는 순간 언제나 내용이 다 들어 있어요(아래 `create()`). |
| `<dir>/<key>.entry.<uuid>.tmp` | `create()`·`put()` 도중에만 있는 임시 파일. |
| `<dir>/<key>.lock` | `put()`·`remove()`가 몇 밀리초 잡는 키별 작업 잠금. 내용은 `{pid, host, run, at, n}` JSON이고, 역시 임시 파일 + `link()`로 만들어요. |
| `<dir>/<key>.hold` | guard가 `callTx`·`reconcile`·`resolve`·`discard` 한 번 동안 잡는 키별 프로세스 간 잠금(I18). 내용 형식은 `.lock`과 같아요. |

- `create()`: 봉투를 임시 파일에 쓰고 fsync → `link(tmp, <key>.entry)` → 임시 파일 지움 → 폴더 fsync. `link()`는 이름이 있으면 `EEXIST`로 실패하니 자리 잡기가 원자적이고, **빈 파일이 보이는 순간이 없어요**(0.1.0-rc1은 `wx` 열기 뒤 쓰기라 그 사이 다른 프로세스가 빈 파일을 봤어요: T3 버그 1). 이름이 있으면 `false`. 단 그 파일이 **비어 있고 1분(`EMPTY_DEBRIS_MS`)보다 오래됐으면** 옛 판의 `create()` 충돌 잔해로 보고 작업 잠금 아래에서 다시 확인한 뒤 지우고 한 번 더 시도해요. 1분보다 새 빈 파일은 옛 판 프로세스가 아직 쓰는 중일 수 있어서 건드리지 않아요.
- `put()`: 작업 잠금 아래에서 저장된 항목을 읽어 `id`가 다르면 `JournalOwnershipError`. 이름이 있으면 임시 파일 fsync → 이름 바꾸기, **이름이 없으면**(그 사이 정리됨) `link()`로만 다시 만들어요: 그 사이 다른 호출이 `create()`로 자리를 잡았으면 `EEXIST` → `JournalOwnershipError`. 그다음 폴더 fsync(I3). 폴더 fsync를 못 하는 플랫폼(EISDIR, EPERM, EINVAL, ENOTSUP, EBADF)은 건너뛰고, 다른 오류는 그대로 올려요.
- `get()`: 파일이 없으면 `null`. **빈 파일도 `null`**이에요(옛 판 `create()` 잔해). 풀 수 없으면 `JournalUnreadableError`. 잠그지 않아요.
- `list()`: `.entry` 파일 전부. 못 읽는 항목은 던지지 않고 `unreadable`에 담아요. 항목은 `createdAt` 순. `listInfo()`는 같은 목록을 `EntryInfo`(평문 `nextPrivateState` 없는 동결 사본)로 돌려줘요.
- `remove(key, id?)`: `id`를 주면 먼저 잠금 없이 한 번 보고(남의 것이면 바로 끝), **작업 잠금 아래에서 다시 읽어** 저장된 항목이 그 호출일 때만 지워요. 잠금을 쥔 동안에는 다른 `put`·`remove`가 끼어들 수 없고 `create()`는 이름이 있는 동안 실패하니, 확인과 지우기 사이에 새 항목이 생겨 지워지는 일이 없어요(T3 버그 2). 지운 뒤 폴더 fsync.
- `hold(key)`: guard가 쓰는 프로세스 간 잠금. 기다리지 않고, 살아 있는 다른 주인이 쥐고 있으면 `null`(guard는 `busy`/`PendingCallError`로 알려요).
- 잠금이 버려졌다고 보는 경우: 같은 호스트에서 그 pid가 죽었거나, pid가 이 프로세스와 같은데 `run`이 다름(재시작), 마지막 부팅 전에 잡힘(`os.uptime()`), 내용이 깨짐, 또는 한도보다 오래됨(작업 잠금 30초, `hold`는 `holdStaleMs` 기본 30분: 다른 호스트는 살았는지 못 봐서 한도까지 기다려요). 버릴 때는 잠금 파일을 고유한 이름으로 `rename` 하고(원자적), 옮긴 내용이 버리기로 판단한 그 내용인지 확인해요. 그 사이 다른 쪽이 새 잠금을 잡았으면 `link()`로 되돌려 놓아요.
- `FileJournalStore.open(dir, password, { readOnly: true })`: 폴더나 `salt`가 없으면 던지고, 폴더·소금·잠금을 만들지 않아요. `get`·`list`·`listInfo`만 되고 `create`·`put`·`remove`·`hold`는 던져요(`doctor`가 써요).
- 남는 전제: 파일 시스템이 `link()`·`rename()`을 원자적으로 해야 해요(로컬 파일 시스템은 그래요. NFS 등 네트워크 파일 시스템은 전제 밖). `link()`를 못 하는 파일 시스템(일부 FAT·exFAT)에서는 `create()`가 던져요.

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
| `scope` | 있음 | 예 |
| `createdAt` | 있음 | 예 |
| `updatedAt` | 있음 | 예 |

16개 대 16개, 빠진 것과 더한 것 없음.

## 8. 이 형식을 보는 시험

`npm test` 출력의 `ok` 줄 이름이에요.

- `test/journal.unit.ts`: "second open call on the same private state refused", "no plaintext on disk", "reopen restores bigint/bytes", "wrong password refused", "list reports unreadable instead of throwing", "empty leftover of a crash inside create() reads as none", "I3 file journal: salt and create write a tmp file, fsync it, link it (never visible half-written), then fsync the dir; put fsyncs tmp before rename and dir after; …"
- `test/journal-xproc.unit.ts`(실제 OS 프로세스): "2 processes x 400 create/put/remove on one key: … 0 lost, … 0 empty files seen, nothing left over", "empty journal file: younger than a minute kept …; older is debris, cleared by create()", "put/remove id-conditional; put re-creates a removed entry only if the name is still free", "locks: live holder blocks (hold null, remove waits); dead pid / reused pid of this run / before boot / garbage / old other-host lock broken", "guard takes the journal's cross-process hold: …", "read-only open: …"
- `test/twoproc/repro-empty-create.ts`, `test/twoproc/repro-stale-remove.ts`(T3 재현, 이제 `ok:`로 끝나고 종료 코드 0)
- `test/idb.unit.ts`: "exclusive create", "reopen restores bigint/bytes", "wrong password: unreadable, listed not thrown", "put/remove conditional on entry id", "slot free again after remove"
- `test/hash.unit.ts`: "sha256 matches node:crypto (padding edges, utf-8)", "codec has no Buffer and round-trips bytes/bigint; stateHash stable"
- `test/calltx.unit.ts`: "I21 0x-prefixed id: journaled without 0x, looked up, stored", "I21 non-hex id from the node: not journaled, settled by the inspected ids", "I25 … no candidate-state bytes, entries frozen copies; mutating them changes no journal write"
- `test/invariants.prop.ts`: "I12/I13 runtime: second submit refused before it leaves; journal stays submitted with the first tx id"
- `test/settle.unit.ts`: "remove/put by entry id: a late reconcile leaves the newer call alone"
