# call-guard (0.1.0)

> English summary: [README.en.md](README.en.md)

Midnight DApp의 계약 호출 한 번이 **증명 → 제출 → 블록 → 비공개 상태 저장**까지 끝까지 가도록 지키는 midnight-js 6 래퍼예요.
Proof Kit이 "계약을 제대로 짰나"를 본다면, call-guard는 "그 호출이 체인과 기기에 똑같이 남았나"를 봐요.

설계: [DESIGN.md](DESIGN.md) · 불변 조건: [docs/INVARIANTS.md](docs/INVARIANTS.md) · 쓰지 말아야 할 때: [docs/WHEN-NOT.md](docs/WHEN-NOT.md)

## 왜

midnight-js `submitTx`는 거래가 블록에 들어간 걸 확인한 **뒤에야** 새 비공개 상태를 저장해요. 그 사이에 탭이 닫히거나 프로세스가 죽거나 연결이 끊기면, 거래는 체인에 들어갔는데 기기엔 옛 상태가 남아요. 그 뒤 같은 상태로 하는 호출은 계속 실패해요. 투표 DApp이라면 표가 사라져요(SDK 문서에도 "Private state updates are NOT stored"라고 적혀 있어요).

이 틈은 짧지 않아요. Preview에서 증명·잔액 맞추기가 끝나 거래를 지갑에 넘긴 뒤 저장까지 중앙값 약 21.5초가 걸렸어요(끊김 없는 5회, testkit 지갑). 대부분은 지갑 제출 호출이 돌아오기를 기다린 시간이고, 제출이 돌아온 뒤 저장까지는 약 0.4초였어요. 노드가 거래를 받은 시각은 기록하지 않았어요. 사람이 그 사이에 탭을 닫을 수 있는 시간이에요(정의와 정정은 한계 4).

midnight-js #807(Durable Transactions)이 이 문제를 다루고 있고, call-guard는 #807이 다루는 문제의 한 구현이에요. 공식 SDK가 이 기능을 흡수하면 그걸 쓰세요.

## 설치

아직 npm에 공개하지 않았어요. 저장소에서 꾸러미 파일(tgz)을 만들어 설치해요. 저장소 폴더 안에서 빌드하면 `node_modules/`·`dist/`가 저장소에 생기니(둘 다 `.gitignore`에 있어 커밋되지는 않아요), 저장소를 깨끗하게 두려면 꾸러미 폴더를 임시 폴더에 복사해서 빌드해요.

```sh
cp -r krnightforce/packages/call-guard /tmp/call-guard-build   # 저장소 안의 이 꾸러미 폴더를 복사(그 자리에서 해도 돼요)
cd /tmp/call-guard-build
npm install                                   # 빌드 도구(tsc 등) 설치
npm pack --pack-destination /tmp              # prepack이 dist/를 빌드하고 /tmp/proof-kit-call-guard-0.1.0.tgz를 만듦
cd <내 DApp 폴더> && npm install /tmp/proof-kit-call-guard-0.1.0.tgz
```

- `--pack-destination`은 아무 폴더나 돼요. 빼면 tgz가 꾸러미 폴더에 생겨요. 파일 이름의 `proof-kit-call-guard`는 npm이 `@proof-kit/call-guard`를 파일 이름으로 바꾼 것이고, import는 `@proof-kit/call-guard`예요.
- 필요 조건: Node 22.18 이상. peer 의존성 `@midnightntwrk/midnight-js-contracts` ^6.0.0, `@midnightntwrk/ledger-v9`. npm 7 이상은 peer 의존성을 자동으로 깔아요(DApp에 이미 있으면 그걸 써요). `node_modules`에 `@midnight-ntwrk/…`(하이픈 있는 철자, 예: `compact-runtime`)도 보이는데, midnight-js가 스스로 끌어오는 꾸러미라 정상이에요.
- 시험한 midnight-js는 6.0.x뿐이에요. `^6.0.0` 범위로 6.1 이상이 깔릴 수 있지만 그 판은 시험하지 않았어요.
- 설치 확인: `CALL_GUARD_PASSWORD=... npx call-guard doctor --journal <일지 폴더>` (읽기만 함)

## SDK 없이 먼저 돌려 보기

지갑·증명 서버·인덱서 없이, 꾸러미 하나로 "제출 뒤 끊김 → 다시 실행 → `stored`"를 직접 볼 수 있어요. 아래를 DApp 폴더(꾸러미를 설치한 곳)에 `try-call-guard.mjs`로 저장하고 돌려요. 가짜 체인·providers·SDK가 call-guard가 실제로 부르는 것의 전부예요.

```js
// try-call-guard.mjs: midnight-js 없이 call-guard 하나만 돌려 봐요.
//   node try-call-guard.mjs cut   # 호출 → 노드가 거래를 받은 직후 프로세스 종료(끊김)
//   node try-call-guard.mjs       # 다시 실행 → reconcile()이 체인을 보고 새 상태를 저장(stored)
//   node try-call-guard.mjs call  # 끊김 없는 호출: callTx가 { txId, status, blockHeight } 를 돌려줌
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createCallGuard, FileJournalStore } from '@proof-kit/call-guard';

const load = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {});
const save = (f, v) => writeFileSync(f, JSON.stringify(v));
const mode = process.argv[2];

// 1) 가짜 체인(ChainReader). 노드가 받은 거래는 fake-chain.json에 있고, 인덱서처럼 답해요.
const chain = {
  async genesis() { return 'fake-genesis'; },                       // 망 이름(진짜는 0번 블록 해시)
  async observe(txIds) {                                            // 답할 수 없으면 반드시 throw
    const landed = load('fake-chain.json');
    const id = txIds.find((t) => landed[t]);
    return {
      time: new Date(),                                             // 체인 시간(진짜는 머리 블록 시각)
      network: 'fake-genesis',
      found: id ? { txId: id, status: 'SucceedEntirely', blockHeight: landed[id] } : null, // null = "없음"이라는 명시적 답
    };
  },
};

// 2) providers. call-guard가 직접 부르는 건 이 둘뿐이에요(나머지는 SDK에 그대로 넘김).
const providers = {
  privateStateProvider: {                                           // forContract(addr)가 있으면 그걸 써요
    async get(id) { return load('fake-state.json')[id] ?? null; },
    async set(id, v) { const s = load('fake-state.json'); s[id] = v; save('fake-state.json', s); },
  },
  midnightProvider: {
    async submitTx(tx) {                                            // "노드"가 받아서 바로 블록에 넣음
      const landed = load('fake-chain.json');
      landed[tx.id] = Object.keys(landed).length + 1;
      save('fake-chain.json', landed);
      if (mode === 'cut') { console.log('노드가 거래를 받음 → 여기서 프로세스를 끊어요'); process.exit(1); }
      return tx.id;
    },
  },
};

// 3) 가짜 SDK(createCallGuard의 sdk 옵션). 진짜는 midnight-js-contracts + ledger-v9를 알아서 불러와요.
const sdk = {
  async createUnprovenCallTx(_providers, o) {                       // 증명 전 거래 + 새 비공개 상태
    const cur = (await providers.privateStateProvider.get(o.privateStateId)) ?? { votes: 0 };
    return { private: { nextPrivateState: { votes: cur.votes + 1 },
      unprovenTx: { id: randomBytes(32).toString('hex'), ttl: Date.now() + 600_000 } } }; // ttl: 밀리초 시각(지금+10분)
  },
  async submitTxAsync(p, o) { return p.midnightProvider.submitTx(o.unprovenTx); }, // 증명·서명은 생략
  inspect: (tx) => ({ txIds: [tx.id], ttl: tx.ttl, zswap: [], dust: [] }),         // 거래 번호(16진수)와 TTL(ms)
};

const guard = createCallGuard(providers, {
  journal: new FileJournalStore('./journal', 'demo-password-123'), // 비밀번호 12자 이상
  chain,                                                            // 진짜로는 indexerUri: '<인덱서 GraphQL v4 주소>'
  sdk,                                                              // 진짜로는 빼요
});

console.log('reconcile:', (await guard.reconcile()).map((r) => `${r.outcome} (${r.detail})`));
if (mode) console.log('callTx:', await guard.callTx({ contractAddress: 'c1', privateStateId: 'ps1', circuitId: 'vote', args: [] }));
console.log('비공개 상태:', await providers.privateStateProvider.get('ps1'), '/ 일지:', (await guard.pending()).entries.length, '건');
```

실제 출력(꾸러미 tgz를 새 폴더에 설치해 돌림, Node 22.23. `callTx:` 줄은 한 줄로 줄였고 txId는 매번 달라요):

```text
$ node try-call-guard.mjs cut
reconcile: []
노드가 거래를 받음 → 여기서 프로세스를 끊어요
$ node try-call-guard.mjs
reconcile: [ 'stored (landed in block 1; saved)' ]
비공개 상태: { votes: 1 } / 일지: 0 건
$ node try-call-guard.mjs call
reconcile: []
callTx: { txId: '936a0d99…53b7ef', status: 'SucceedEntirely', blockHeight: 2 }
비공개 상태: { votes: 2 } / 일지: 0 건
```

- 이 예시에는 `providers.config.ttlSeconds`가 없어요. 진짜 midnight-js는 `ttlSeconds`(초)로 거래의 TTL을 정하고, call-guard는 그 거래에서 TTL을 밀리초 시각으로 읽어요. 이 예시에서는 가짜 SDK가 거래를 직접 만들면서 TTL을 밀리초 시각(`Date.now() + 600_000`, 지금부터 10분)으로 넣고 `inspect`가 그 값을 돌려줘서 `ttlSeconds`가 필요 없어요. `ttlSeconds: 600`과 `ttl: Date.now() + 600_000`은 같은 10분이에요.

첫 실행은 거래가 "체인"에 들어간 뒤 저장 전에 죽어요. 일반 SDK라면 여기서 `votes: 1`을 잃어요. 다시 실행하면 일지와 체인을 맞춰 `stored`가 돼요. 다시 하려면 `journal/`, `fake-chain.json`, `fake-state.json`을 지워요. `MemoryJournalStore`(메모리 일지)는 프로세스가 끝나면 사라지니, 재시작을 흉내 내려면 위처럼 `FileJournalStore`를 써요.

다른 결과도 이 예시를 한두 줄 고쳐서 볼 수 있어요(새로 하기 전에 위 파일 셋을 지워요).

- `dropped`: 가짜 SDK의 `submitTxAsync` 첫 줄에 `if (mode === 'precut') process.exit(1);`을 넣고 `node try-call-guard.mjs precut`(노드에 넘기기 전 끊김) → `node try-call-guard.mjs`. `reconcile: [ 'dropped (never handed to the node)' ]`, 비공개 상태 `null`, 일지 0건이에요.
- `offline`: `chain.observe` 첫 줄에 `if (process.env.DOWN) throw new Error('fetch failed');`를 넣고 `node try-call-guard.mjs cut` → `DOWN=1 node try-call-guard.mjs`. `reconcile: [ 'offline (no answer from the chain: fetch failed)' ]`이고 일지 1건이 남아요. `DOWN` 없이 다시 실행하면 `stored`예요.

가짜를 진짜로 바꿀 때:

| 가짜 | 진짜 |
|---|---|
| `chain` | 빼고 `indexerUri`(인덱서 GraphQL v4 주소)를 줘요. 직접 만든 리더를 쓸 때의 규칙은 아래 "`chain` 모양" |
| `providers.privateStateProvider` | midnight-js 비공개 상태 공급자(`get(id)`/`set(id, 값)`, 또는 `forContract(주소)`가 그걸 돌려줌) |
| `providers.midnightProvider.submitTx` | 지갑(midnight-js `midnightProvider`). call-guard는 이 호출 하나만 감싸서 보내기 **직전에** 거래 번호와 TTL을 일지에 적어요 |
| 나머지 providers | 가짜에는 없지만 진짜에선 midnight-js가 써요(`zkConfigProvider`, `proofProvider`, `walletProvider`, `publicDataProvider`, `config`). call-guard는 그대로 넘겨요 |
| `sdk` | 빼요. call-guard가 `createUnprovenCallTx`·`submitTxAsync`(midnight-js-contracts)와 `Transaction`(ledger-v9)을 불러와요 |
| `callTx`의 `contractAddress: 'c1'`, `args: []` | 진짜 계약 주소와 회로 인자, 그리고 `compiledContract`(아래 "Node" 참고) |

## 쓰는 법

전제 네 가지:
- `createCallGuard`에 `indexerUri`(인덱서 GraphQL v4 주소) 또는 `chain`을 꼭 줘요. "안 들어간 거래"는 기기 시계가 아니라 체인 시간으로만 판정해요.
- `providers.config.ttlSeconds`가 있어야 해요. midnight-js 6이 거래 TTL을 여기서 정하고, call-guard는 TTL 없는 거래를 보내지 않아요. 확정 안 된 호출이 같은 상태의 다음 호출을 막는 시간이 TTL에 묶이니 짧게(예: 600초) 잡기를 권해요.
- **비공개 상태는 평범한 값이어야 해요**(I26): `null`, 불리언, 문자열, 유한한 수, `bigint`, `Uint8Array`, 그리고 이것들을 담은 배열·평범한 객체. `Map`·`Set`·`Date`·클래스 인스턴스·`Buffer`·다른 TypedArray·`NaN`·`Infinity`·객체 안의 `undefined`가 있으면 `callTx`가 **아무것도 보내기 전에** `JournalValueError`(`e.path`가 자리를 알려 줌, 예: `nextPrivateState.votes`)를 던져요. 일지가 이런 값을 정확히 되살리지 못해(예전에는 `Map`이 조용히 `{}`가 됐어요) 착지한 새 상태를 잃거나 망가뜨릴 수 있기 때문이에요. 상태를 평범한 객체·배열로 바꿔 저장하세요: `Map` → `[[k, v], …]`나 문자열 열쇠 객체, `Set` → 배열, `Date` → `getTime()` 수, `Buffer` → `new Uint8Array(buf)`, `undefined` 칸 → 지우거나 `null`. 열쇠가 `$b`나 `$u` 하나뿐인 객체도 일지 표지와 겹쳐서 거부해요.
  - 끼우기 전에 `assertJournalable(await provider.get(id))`로 확인하세요(지금 저장된 상태가 범위 안인지 한 번에 알려 줘요). 공식 Level 비공개 상태 공급자는 `Buffer`와 객체 안의 `undefined` 칸을 정확히 되살리지만 call-guard는 둘 다 거부해요: `Buffer`는 `new Uint8Array(buf)`로, `undefined` 칸은 지우거나 `null`로 바꿔 저장하세요.
- **계정이 둘 이상이면 `scope`를 넘겨요**(I27). 일지 저장소(같은 IndexedDB 이름·비밀번호, 같은 폴더)를 여러 계정이 볼 수 있으면 `scope`가 꼭 있어야 해요. 없으면 계정 B의 `reconcile()`이 계정 A의 후보를 B의 저장소에 저장할 수 있어요(두 계정의 시작 상태가 같을 때; 가짜 SDK로 재현, `test/settle.unit.ts` "I27 repro without scope"). 한 번 넘기기 시작하면 계속 넘겨요: `scope` 있는 항목은 `scope` 없는 guard에게도 `foreign`이에요.
  - **`scope`가 다르면 비공개 상태 저장소도 달라야 해요**(양방향 전제). 한 저장소를 두 `scope`가 쓰거나(같은 계정에 `scope` 값을 `id-1` → `id-2`로 바꿈), `scope` 있는 guard와 없는 guard가 같이 쓰면(`scope`를 주다가 뺌) 일지 키가 달라 서로 막지 못해서, 한 비공개 상태에 열린 호출이 둘이 돼요. 두 후보가 같으면 둘째 정리가 `stored`("already saved")로 조용히 지나가고, 다르면 `conflict`예요(Fable F4 탐침 P1·P2). call-guard는 이것을 코드로 막지 않아요: 일지만으로는 두 `scope`가 같은 저장소를 쓰는지(잘못 씀) 다른 저장소를 쓰는지(두 계정, 바른 쓰임) 가를 수 없어요. 그러니 같은 계정의 `scope` 값을 바꾸거나 `scope`를 빼려면 **먼저 옛 설정으로 `reconcile()`해서 일지를 비우세요**(`pending()`이 빈 것을 확인). 반대 방향(`scope` 없던 항목이 남은 채 `scope`를 주기 시작함)은 막아요(한계 14).

`chain` 모양(`ChainReader`, 직접 만들 때):

```ts
interface ChainReader {
  // 이 거래 번호들에 대한 명시적인 답 하나. 답을 못 받으면(HTTP 오류, 시간 초과, 이상한 데이터) 반드시 throw.
  observe(txIds: string[]): Promise<{
    time: Date;      // 체인 시간(머리 블록 시각). 거래 조회보다 먼저 읽은 값이어야 해요(docs/INVARIANTS.md I1)
    found: { txId: string; status: 'SucceedEntirely' | 'FailFallible' | 'FailEntirely'; blockHeight?: number } | null; // null은 "없음"이라는 명시적 답일 때만
    network?: string; // 같은 답에서 읽은 0번 블록 해시. 빠지면 망이 적힌 항목은 계속 offline
  }>;
  genesis(): Promise<string>; // 0번 블록 해시. 캐시하지 않아요
}
```

`indexerUri`를 주면 call-guard가 이 규칙대로 만든 리더(`indexerChain`)를 써요.

### Node

```ts
import { createCallGuard, FileJournalStore, PendingCallError, CallNotStoredError, InvariantError } from '@proof-kit/call-guard';

const providers = { /* 기존 midnight-js providers */ config: { networkId: 'preview', ttlSeconds: 600 } }; // 로컬 devnet은 'undeployed'
const guard = createCallGuard(providers, {
  journal: new FileJournalStore('./call-guard-journal', password), // 비밀번호 12자 이상. 짧으면 여기서 Error
  indexerUri: 'https://indexer.preview.midnight.network/api/v4/graphql', // 로컬 devnet: 'http://localhost:8088/api/v4/graphql'
});

const results = await guard.reconcile(); // 앱 시작 때 한 번: 지난번에 끊긴 호출 정리
// results: [{ key, entry?, outcome, detail, ms, retryAfterMs? }, ...]. 정리할 게 없으면 [].

try {
  const found = await guard.callTx({ compiledContract, contractAddress, circuitId, privateStateId, args }); // submitCallTx 대신
  // found: { txId, status: 'SucceedEntirely', blockHeight }. 새 비공개 상태까지 저장된 뒤에만 돌아와요
} catch (e) {
  if (e instanceof PendingCallError) showBusy(e.message);                           // 보내지 않음: 같은 상태에 진행 중이거나 정리 안 된 호출 있음
  else if (e instanceof CallNotStoredError) showPending(e.outcome, e.retryAfterMs); // 노드에 넘겼지만 아직 저장 전. 일지가 지킴(dropped 제외)
  else if (e instanceof InvariantError) throw e;                                    // call-guard 버그: 아무것도 지우지 않고 멈춤. 일지는 남음
  else showNotSent(e); // 노드에 넘기지 않음(인덱서 못 닿음, 증명·지갑 오류, 일지 못 읽음 등). 비공개 상태 그대로, 다시 해도 됨
}
```

- `reconcile()`은 끊긴 호출이 착지했으면 그 자리에서 새 비공개 상태를 저장해요. 그래서 명령마다 시작할 때 부르면 `state` 같은 읽기 전용 명령에서도 저장이 일어날 수 있어요.
- 인덱서 주소: 시험에 쓴 값은 Preview `https://indexer.preview.midnight.network/api/v4/graphql`, 로컬 devnet(이 저장소의 `test/devnet/devnet.yml`, 인덱서 포트 8088) `http://localhost:8088/api/v4/graphql`이에요. DApp이 midnight-js `indexerPublicDataProvider`에 넘기는 http 주소(웹소켓 `…/ws`가 아닌 쪽)와 같은 값이에요. 다른 망의 주소는 그 망의 Midnight 안내에서 찾아요.
- `compiledContract`: call-guard가 만드는 게 아니라 DApp이 이미 `submitCallTx`에 넘기던 값을 그대로 넘겨요. 시험에서는 compactc가 만든 계약 꾸러미로 `CompiledContract.make('Voting', Contract).pipe(CompiledContract.withWitnesses(witnesses), CompiledContract.withCompiledFileAssets(zk폴더))`(`@midnightntwrk/midnight-js-protocol/v9/compact-js`)를 썼어요. 만드는 법은 midnight-js·Compact 문서 몫이에요.

투표 DApp(일반 midnight-js CLI, `submitCallTx`를 부르는 곳 하나)에 실제로 끼운 변경의 `git diff --stat`은 소스 파일 추가 15줄, 삭제 3줄이에요(import 1, guard 만들기 4, `reconcile()` 1, `submitCallTx` 줄과 그 결과를 찍던 줄 −2를 try/catch 8줄로: `PendingCallError`·`CallNotStoredError` 분기, 나머지는 `throw e`. 결과 모양이 `{ public: { status } }`에서 `{ txId, status, blockHeight }`로 바뀌어 결과 줄도 고쳐야 했어요. 권장값 `ttlSeconds` 3600→600 +1/−1). `ttlSeconds`를 그대로 두면 추가 14줄, 삭제 2줄이고, `package.json`은 의존성 1줄 추가예요. 화면 처리 코드와 일지 비밀번호를 고르고 보관하는 코드는 빼고 센 숫자예요. 줄별 diff는 꾸러미에는 없고 저장소의 [`packages/call-guard/test/logs/adopt-diff-F.txt`](https://github.com/THISISMYCOSMOS/krnightforce/blob/claude/project-thread-m2hx9r/packages/call-guard/test/logs/adopt-diff-F.txt)에 있어요. 어느 DApp에나 쓰는 짧은 꼴(손으로 센 추가 12줄, 삭제 1줄)은 [`test/pack/ADOPT.md`](https://github.com/THISISMYCOSMOS/krnightforce/blob/claude/project-thread-m2hx9r/packages/call-guard/test/pack/ADOPT.md)에 있어요.

### 브라우저

```ts
import { createCallGuard, IndexedDbJournalStore } from '@proof-kit/call-guard/browser';

const guard = createCallGuard(providers, {
  journal: new IndexedDbJournalStore('my-dapp', password),
  indexerUri: INDEXER_GRAPHQL_URL, // 위 "Node"의 인덱서 주소와 같음
  scope: providers.walletProvider.getCoinPublicKey(), // 계정마다 일지를 나눔 (I27)
});
await guard.reconcile();
// 이후는 Node와 같음
```

`scope`에는 지금 계정을 가리키는 값을 넣어요. 권장 값은 `walletProvider.getCoinPublicKey()`예요(midnight-js가 비공개 상태 저장소의 `accountId`로 쓰는 값이고, midnight-js 6에서는 동기 함수). 앱에 계정 id가 따로 있으면 그것도 돼요. 비밀 값이 아니에요: 사건과 `pending()`에도 나와요. Node에서도 같은 옵션이에요.

- 보안 컨텍스트(https 또는 localhost)가 필요해요. WebCrypto, Web Locks, `randomUUID`를 써요.
- 탭 사이 겹침은 Web Locks로 막아요. 같은 상태에 두 탭이 동시에 호출하면 하나만 통과해요.
- 꾸러미 쪽이 아니라 DApp 쪽에서 준비할 것(실제 devnet 브라우저 시험에서 확인): Midnight WASM 꾸러미를 묶는 번들러 설정(vite-plugin-wasm 같은 것), 브라우저용 비공개 상태 저장소(midnight-js에 기본 제공 없음), 브라우저에서 읽는 ZK 설정 공급자. 시험에서 쓴 대용품은 꾸러미에 없고 저장소의 `packages/call-guard/test/browser-devnet/`에 있어요.

### `callTx`가 돌려주는 것과 던지는 것

| 결과 | 뜻 | 일지 | 비공개 상태 |
|---|---|---|---|
| 값 `{ txId, status: 'SucceedEntirely', blockHeight }` | 체인에 완전히 들어갔고 새 상태를 저장함 | 지움 | 새 상태 |
| `PendingCallError` | 보내지 않음. 같은 (계약, 비공개 상태)에 다른 호출·정리가 진행 중이거나, 앞선 호출이 정리되지 않았음(`reconcile()` 필요) | 그대로 | 그대로 |
| `CallNotStoredError` | 노드에 넘긴 뒤 저장하지 못함. `outcome`은 `pending`·`offline`·`dropped`·`undecidable`·`conflict`·`foreign` 중 하나(아래 결과 9종), `retryAfterMs`는 `pending`일 때 다시 볼 때까지의 시간 | 남김(`dropped`만 지움) | 그대로 |
| `CoinConflictError` | Node에서 `coinCheck: true`일 때, 같은 지갑의 다른 진행 중 거래와 같은 코인을 써서 보내지 않음 | 지움 | 그대로 |
| `JournalUnreadableError` | 이 상태의 일지 항목을 복호화하지 못함(비밀번호 틀림, 파일 손상). 고치거나 `discard()`할 때까지 이 상태의 호출이 막혀요 | 그대로 | 그대로 |
| `JournalValueError` | 저장된 상태나 새 상태에 일지가 정확히 되살리지 못하는 값(`Map`·`Set`·`Date`·클래스 인스턴스 등)이 있어 **보내지 않음**(I26). `e.path`가 자리(예: `nextPrivateState.votes`), `e.kind`가 종류. 상태를 평범한 객체·배열로 바꾸세요(위 전제 셋째) | 지움 | 그대로 |
| `InvariantError` | 불변 조건 위반(버그). 아무것도 지우지 않고 멈춤. 다음 `reconcile()`이 체인으로 정해요 | 남김 | 그대로 |
| 그 밖의 오류 | **노드에 넘기기 전에** 실패: 인덱서 못 닿음, 증명·지갑·witness 오류, TTL 없는 거래 등. 다시 해도 이중 반영이 없어요 | 지움(또는 만들지 않음) | 그대로 |

**인덱서에 못 닿을 때.** `callTx`는 일지에 아무것도 만들기 전에 인덱서에 망(0번 블록 해시)을 먼저 물어요. 그래서 인덱서가 꺼져 있으면 증명도 하지 않고 바로 인덱서 쪽 오류를 그대로 던져요. `PendingCallError`도 `CallNotStoredError`도 아니에요. 꾸러미를 설치한 새 폴더에서 확인한 값:

| 상황 | `callTx`가 던지는 것 |
|---|---|
| 연결 거부(서버 없음) | `TypeError: fetch failed` (`e.cause.code === 'ECONNREFUSED'`) |
| 주소 이름을 못 찾음 | `TypeError: fetch failed` (`e.cause.code === 'ENOTFOUND'`) |
| 응답 없음(`lookupMs`, 기본 10초) | `TimeoutError: The operation was aborted due to timeout` (DOMException) |
| HTTP 오류 | `Error: indexer HTTP 500` 같은 것 |
| GraphQL 오류·이상한 답 | `Error: indexer error: …`, `Error: indexer returned no …` |

이 경우는 앞선 호출이 정리되지 않은 상태라도 같아요(인덱서를 먼저 묻기 때문에 `PendingCallError`보다 먼저 나요). 노드에 넘긴 **뒤에** 인덱서가 끊기면 `CallNotStoredError`(`outcome: 'offline'`)이고 일지는 남아요. 다른 API는 이렇게 돼요:

- `reconcile()`: 던지지 않아요. 제출된 항목마다 `offline`(`detail: 'no answer from the chain: fetch failed'`)을 돌려주고 일지를 남겨요. 일지가 비었으면 `[]`.
- `resolve()`: `Error('call-guard: cannot ask the chain, so nothing is changed: …')`. 아무것도 안 바뀌어요.
- `discard()`: 인덱서 오류를 그대로 던지고 아무것도 안 바뀌어요(망을 먼저 묻기 때문). 키에 항목이 없으면 묻지 않고 `null`.

### 사건과 나머지 API

- 오류와 사건(`onEvent`: `journal`, `submitted`, `settled`, `resolved`)에는 `EntryInfo`가 붙어요. 일지 항목에서 새 비공개 상태(평문)를 뺀 고정 사본이에요. `scope`(있으면)도 들어 있어요. 화면에서 지금 계정의 항목만 보이려면 `entry.scope === myScope`로 걸러요.
- 옵션 `scope?: string`(기본 없음): 이 guard의 계정. 항목에 적고 일지 키에 섞어요. 항목의 `scope`가 다르면 `foreign`(저장·삭제 안 함), `resolve()`·`discard()`는 거부. 다른 계정의 항목은 `discard(key, { force: true, reason, allowOtherScope: true })`로만 지울 수 있고(0.1.0-rc5부터; `force`만으로는 거부), 그때는 다른 망 항목·손상된 항목 규칙 그대로예요. 빈 문자열은 오류.
- `guard.reconcile()`: 일지의 항목마다 `{ key, entry?, outcome, detail, ms, retryAfterMs? }`를 담은 배열을 돌려줘요(`unreadable`이면 `entry` 없음). 결과 값은 아래 9종이에요.
- `guard.pending()`: 지금 일지에 있는 항목 `{ entries: EntryInfo[], unreadable: { key, error }[] }`(읽기만 함).
- `guard.resolve(key, 'store' | 'drop' | { set })`: `conflict`·`undecidable`을 개발자가 정해요. 체인이 착지를 보여 줄 때만 받아요. `{ set }`의 값도 값 범위(I26) 밖이면 아무것도 하기 전에 `JournalValueError`.
  - **`undecidable`(FailFallible)에서 정하는 법:** call-guard는 거래 전체의 상태로만 판정해요. 이 호출의 효과가 체인에 들어갔는지는 판정하지 않아요. `'store'`는 호출 전체가 실행됐다고 가정한 후보(일지의 새 비공개 상태)를 그대로 저장해요. 그러니 계약의 공개 상태에서 이 호출의 효과를 확인한 뒤에만 `'store'`를 쓰고, 효과가 없음을 확인했으면 `'drop'`을 써요. 어느 쪽인지 확인할 수 없으면 정하지 말고 그대로 두세요(일지와 잠금이 남아요). 실제로도 생겨요: 체크포인트 없는 투표 계약의 같은 인스턴스에 `voteCommit` 두 개를 동시에 넣자 늦게 들어간 쪽이 `FailFallible`이 됐고 call-guard는 `undecidable`로 일지를 남겼어요(로컬 devnet, `test/logs/demo-run.txt:12-17`. 원인은 따로 증명하지 않았어요).
  - 인덱서가 주면 `detail` 끝에 `[indexer: segments 0 ok, 1 failed; calls 0200ab…:vote]`처럼 구간 성공 여부와 호출한 진입점이 붙어요. 읽기 전용 참고 정보이고 call-guard의 판정은 바꾸지 않아요(`FailFallible`은 여전히 `undecidable`): 이 호출의 효과는 계약의 공개 상태에서 확인하세요. 실제 인덱서(로컬 devnet 4.4.101, Preview)는 시험한 `SUCCESS` 거래마다 `segments: null`을 줘서, **구간 목록이 실제로 채워져 나온 것은 아직 본 적이 없어요**(`PARTIAL_SUCCESS`에서 나오는지도 확인 못 함; 호출 진입점 `calls`는 둘 다에서 나옴). 이 칸들이 스키마에 없는 옛 인덱서에서는 조회 자체가 오류로 끝나 판정이 늘 `offline`이에요(안전한 쪽으로 닫힘, 저장·삭제 안 함). 직접 만든 `ChainReader`가 깨진 꼴을 주면 그 부분은 빼고 보여 줘요(판정·알림은 그대로).
- `guard.discard(key)`: `unreadable` 또는 `foreign` 항목만 지워요. 다른 계정(`scope`)의 항목은 거부해요(다른 망 것이어도). 그 계정이 없어졌을 때만 `discard(key, { force: true, reason, allowOtherScope: true })`로 지워요.
- `guard.discard(key, { force: true, reason })`: 파일 손상이나 다른 작성자 때문에 거래 번호·TTL이 빠지거나 깨져서 체인으로는 영원히 정할 수 없는 항목을 사람이 지우는 탈출구예요. `reason`(비지 않은 문자열)이 꼭 있어야 하고, 체인이 정할 수 있는 항목이나 체인이 착지를 보여 주는 항목은 거부해요. 지우면 `resolved` 사건과 같은 기록(`DiscardRecord`)을 돌려줘요. `doctor`가 이런 항목마다 `stuck:` 줄로 이 명령을 안내해요.
- **`discard`와 `force` discard는 되돌릴 수 없어요.** 항목에 들어 있던 새 비공개 상태(예: 투표 비밀, 새 잔액 비밀)가 함께 영구히 사라져요. 그 호출이 이미 체인에 들어갔다면, 기기에는 옛 상태가 남아 이 상태로 하는 다음 호출이 계속 실패할 수 있어요. 최종 사용자에게 맡길 때는 이 결과를 그대로 적은 확인창을 거쳐요.
- 기다림 상한: SDK는 블록까지 무한정 기다리지만 `callTx`는 `waitMs`(기본 120초) 뒤 `CallNotStoredError('pending')`를 던지고 일지를 지켜요.
- 곁 검사(Node, 기본 꺼짐 `coinCheck: true`): 계약 호출의 코인은 증명 뒤 잔액 맞추기에서 정해져서 증명 시간은 못 아끼고, 노드 거부와 지갑 코인 잠김만 막아요.

### doctor

```sh
CALL_GUARD_PASSWORD=... npx call-guard doctor --journal <dir> [--indexer <url>]
```

일지를 항목마다 한 줄로 보여 주고 아무것도 바꾸지 않아요. 저장·버림은 DApp의 `reconcile()`이 해요(비공개 상태 저장소는 DApp만 열 수 있음).

## 결과 9종

`reconcile()` 결과의 `outcome`과 `CallNotStoredError.outcome`이 내는 값이에요(`busy`·`unreadable`은 `reconcile()`에서만 나와요). "최종 사용자 문구"는 예시이고, "꼭 필요한 화면"은 빠지면 사용자가 상태를 잃거나 헷갈리는 것이에요. 결과의 `detail`(예: `landed in block 1; saved`, `never handed to the node`)과 오류 메시지는 개발자용 영어 문장이고 바뀔 수 있어요. 최종 사용자 화면에는 그대로 보이지 말고 `outcome` 값으로 고른 문구를 보여요(`detail`은 기록·지원용).

| 결과 | 뜻 | 일지 | DApp이 할 일 | 최종 사용자 문구(예) | 꼭 필요한 화면 |
|---|---|---|---|---|---|
| `stored` | 거래가 완전히 성공(SucceedEntirely)했고 새 비공개 상태를 저장함(또는 이미 저장돼 있음) | 지움 | 없음 | "반영됐어요." | 완료 표시 |
| `dropped` | 노드에 넘기기 전에 끊겼거나, 체인 시간이 TTL + 여유(기본 120초)를 넘었는데 거래가 없거나 완전히 실패함. 비공개 상태는 그대로 | 지움 | 필요하면 다시 호출 | "이번 요청은 반영되지 않았어요. 다시 해 주세요." | 다시 하기 버튼. 다시 해도 이중 반영 없음 |
| `pending` | 인덱서가 "없음"이라고 답했지만 아직 TTL + 여유 전 | 남김 | `retryAfterMs` 뒤 `reconcile()` | "보낸 요청을 확인하고 있어요. 몇 분 걸릴 수 있어요." | 진행 중 표시. 같은 상태를 쓰는 버튼 잠금(누르면 `PendingCallError`). 확인은 자동으로 |
| `offline` | 체인에 물을 수 없었음(답 없음) | 남김 | 연결이 돌아오면 `reconcile()` | "연결이 끊겨 확인하지 못했어요. 연결되면 다시 확인해요. 앱을 닫아도 기록은 남아요." | 오프라인 표시. 같은 상태를 쓰는 버튼 잠금 |
| `undecidable` | 일부만 성공(FailFallible) | 남김 | `resolve()`로 결정 | "요청의 일부만 반영됐어요. 확인이 필요해요." | 같은 상태 잠금 + 운영자·개발자가 `resolve()`로 정하는 경로. 최종 사용자에게 자동 선택을 맡기지 않음. call-guard는 거래 전체 상태만 보므로, `store`는 계약 공개 상태에서 이 호출의 효과를 확인한 뒤에만, 효과가 없음을 확인했으면 `drop`, 모르면 그대로 둠(위 `resolve` 설명) |
| `conflict` | 착지했지만 그 사이 저장된 비공개 상태가 바뀜(또는 저장된 상태에 값 범위 밖의 값이 있어 비교할 수 없음, I26) | 남김 | `resolve()`로 결정(덮어쓰기는 자동으로 하지 않음) | "다른 곳에서 바뀐 내용과 겹쳐요. 어느 쪽을 남길지 정해야 해요." | 고르는 화면. `store`는 그 사이 바뀐 저장 상태를, `drop`은 체인에 들어간 이번 호출의 새 상태를 영구히 버려요. 앱이 둘을 합칠 수 있으면 `{ set }` |
| `busy` | 살아 있는 다른 호출(다른 탭·프로세스)이 이 항목을 쥐고 있음 | 남김 | 나중에 다시 | "다른 창에서 진행 중이에요." | 잠시 뒤 자동으로 다시 `reconcile()` |
| `unreadable` | 일지 항목을 복호화할 수 없음(비밀번호 틀림, 파일 손상) | 남김 | 비밀번호 확인 또는 `discard()` | "복구 기록을 열 수 없어요. 비밀번호를 확인해 주세요." | 비밀번호 다시 입력. `discard()` 전에는 **영구 손실 경고** 확인창: "지우면 이 요청의 새 비공개 상태가 영구히 사라지고 되돌릴 수 없어요" |
| `foreign` | 다른 망(제네시스가 다름)에서 만든 항목, 또는 다른 계정(`scope`)의 항목. 그대로 두고 보여 줘요 | 남김 | 다른 망이면 그 망이 없어졌을 때 확인 뒤 `discard()`, 다른 계정이면 그 계정의 guard로 정리 | "다른 네트워크나 다른 계정에서 남은 기록이에요." | 망·계정을 잘못 고르지 않았는지 확인. `discard()` 전에 같은 **영구 손실 경고** |

손상된 항목을 지우는 `discard(key, { force: true, reason })`도 같은 영구 손실 경고를 거쳐요. 사람이 `reason`을 적고 고르는 손실이에요.

판정 원칙: 체인이 증명할 때만 지우고, 시작 때와 다른 저장 상태는 덮어쓰지 않고, 체인에 못 물으면 판정하지 않아요. 일지는 증명 전에 바뀔 비공개 상태를 AES-256-GCM으로 암호화해 적고, 노드에 보내기 **직전에** 거래 번호와 TTL을 적어요.

## 공식 도구와의 경계

| 공식 쪽 | 하는 일 | call-guard와의 관계 |
|---|---|---|
| midnight-js #807 (Durable Transactions) | 오류 없는 끊김 복구를 SDK에 넣자는 제안. 2026-12-20 확인: 열림, 연결된 PR 없음, 최신 릴리스(v6.0.0) 노트에도 없음 | call-guard는 #807이 다루는 문제의 한 구현. #807이 병합되면 공식 기능을 쓰세요 |
| midnight-js #1690·#1807 수정 | 오류가 **났을 때** 상태·서명 키를 돌려줌 | 겹치지 않음. call-guard는 오류조차 나지 않는 끊김(탭 닫기, 프로세스 종료, 연결 끊김) 뒤를 맡음 |
| Passport SDK | 백업, 기기 이동, 복구 흐름 | 손대지 않음. 백업·기기 이동은 Passport 몫 |
| midnight-js 가이드 | 끊긴 뒤 복구는 수작업이라고 안내 | 그 수작업을 부품으로 만든 것 |

**공식이 흡수하면 그걸 쓰세요.**

## 한계

1. **사람이 실제로 겪은 기록은 0건이에요.** 모든 근거는 일부러 끊은 시험이에요. 호출당 실제 유실 빈도는 몰라요.
2. **Lace 지갑으로는 시험하지 않았어요.** 지갑은 testkit 지갑(wallet-sdk-facade)을 따로 띄워 대신했어요.
3. **midnight-js 6.0.x에서만 시험했어요.**
4. **약 21.5초라는 틈은 testkit 지갑, 계약 1개, 끊김 없는 5회 기준이고, 잰 구간은 "지갑에 넘긴 뒤(증명·잔액 맞추기 끝) → 저장"이에요.** 지갑 제출이 돌아온 뒤 저장까지는 약 0.4초이고, 노드가 거래를 받은 시각은 기록하지 않았어요. 21.5초의 대부분은 testkit 지갑의 제출 호출이 돌아오기까지의 시간이라, Lace가 더 빨리 돌려주면 줄 수 있어요. 로컬 devnet(브라우저 시험)에서는 제출 뒤 저장까지 약 1초였어요. **정정:** `test/logs/preview-RESULT.md`의 "거래가 기기를 떠난 뒤 … 약 21.5초", "노드가 받고 최종 확정될 때까지 기다림 약 21초"는 잰 구간이 아니에요. 원본 `test/logs/preview-run2.txt`의 `bal`·`sub`·`saved`는 지갑 `/balance` 반환, 지갑 `/submit` 반환, 저장 시각이에요(`test/rolling.ts:33-34`). 끊김 없는 5회(#9·#11·#23·#24·#29)에서 `bal`→`saved` 중앙값 21,515ms(18,460~22,251), `sub`→`saved` 중앙값 407ms예요. 그 로그는 시험 장치 기록이라 고치지 않고 여기서 정정해요.
5. **다른 기기에서 바꾼 비공개 상태는 감지하지 못해요.** 한 기기의 일지와 저장소만 봐요.
6. **부하 분산기 뒤에 높이가 다른 인덱서 복제본이 여럿이면** 착지한 거래를 "없음"으로 볼 수 있는 틈이 남아요. `indexerUri`를 인덱서 하나(또는 고정 세션)로 두면 없어져요. 이런 인덱서로는 시험하지 않았어요. 인덱서의 전제(착지한 거래는 결과와 함께 찾음, 없는 번호는 명시적 빈 답, 연속 100회 높이가 줄지 않고 같은 높이의 해시가 같음, 제네시스 해시가 읽힘)는 실제 인덱서 하나씩으로 확인했어요: Preview 8/8(rc5 조회와 구간·호출 정보 검사 P5 포함, `test/logs/indexer-live-F5.txt`; 앞선 7/7 `test/logs/indexer-live.txt`는 rc4 이전 조회), 로컬 devnet 8/8(`test/logs/indexer-live-devnet-F5.txt`), 두 망의 제네시스가 다름(`test/logs/indexer-live-devnet.txt`).
7. **전원 차단·OS 충돌은 시험하지 않았어요.** 파일 일지는 fsync 순서까지만 시험으로 봤고, 디스크에 닿는지는 OS·파일 시스템 전제예요. 디렉터리 fsync를 못 하는 플랫폼에서는 전원 차단 때 이름 바꾸기가 사라질 수 있어요. 잠금 파일(`.lock`·`.hold`)은 fsync하지 않아요(충돌 뒤엔 주인 없는 잠금으로 깨져요).
8. **가상 사용자 시험은 대용 검증이에요.** README와 꾸러미(tgz)만 받은 에이전트가 끼워 본 시험이고 사람 시험이 아니에요. 가상 사용자 4(새 맥락의 Sonnet)는 README, 꾸러미, call-guard가 들어 있지 않은 일반 SDK 투표 DApp(기준 커밋 741256d)만 받고 도움 0회, 막힘 0으로 끼웠어요(그때 꾸러미는 0.1.0-rc1 이름이었어요. `git diff --stat` +16/−2; 끊는 시험 장치 1줄 포함). 제출 직후 프로세스를 끊고 → 다시 실행 → `reconcile: stored (landed in block 1057; saved)`, 공개 단계에서 그 표가 집계됐어요(yes=1, `test/logs/virtual-user-4.md`). 가상 사용자 3은 call-guard 사용부가 이미 들어 있는 `test/vote.ts`를 받아서 근거에서 뺐어요.
9. **조사한 제3자 DApp 26개 중 일지가 꼭 필요한 건 6개예요.** 나머지는 상태가 체인에 다 있거나, 비밀을 주 비밀에서 파생하면 일지 없이 풀려요(DESIGN.md).
10. **비공개 상태의 값 범위가 닫혀 있어요**(I26, "쓰는 법" 전제 셋째). 범위 밖 값이 든 상태로는 호출이 시작되지 않아요(`JournalValueError`, 아무것도 안 보냄). 저장된 상태가 대기 중에 범위 밖 값으로 바뀌면 `reconcile`은 해시로 정하지 않고 `conflict`(아무것도 안 씀, 항목 남김)로 돌려주니 `resolve()`로 정하세요. `stateHash`는 0.1.0-rc2부터 객체 열쇠 순서와 무관해요. 그래서 rc1이 남긴 일지 항목은 `conflict`로 보일 수 있으니, 올리기 전에 rc1로 `reconcile()`해서 일지를 비우세요. 그런 항목도 `resolve()`로 정할 수 있어요(0.1.0-rc3부터 `resolve(key, 'store')`가 저장 뒤 거짓 I5 오류 없이 항목을 지워요). 실제 DApp 상태에 이런 값이 얼마나 흔한지는 조사하지 않았어요.
11. **인덱서가 확정된(finalized) 블록만 보여 준다는 전제에 기대요.** `stored`(저장)와 `dropped`(버림의 근거인 체인 시간)는 인덱서가 보여 준 블록이 되돌려지지 않는다는 뜻이에요. Midnight 인덱서(`midnight-indexer` v4.4.0)는 노드의 확정 블록 구독만 원천으로 써요(코드 읽기: `chain-indexer/src/application.rs:422`, `src/domain/node.rs:36-43`; 돌린 이미지 4.4.101과 같은 판인지는 확인 못 함). 확정 전 블록을 보여 주는 인덱서나 직접 만든 `ChainReader`라면 되돌려진 블록 때문에 착지하지 않은 거래를 저장할 수 있어요(docs/INVARIANTS.md I1 "전제").
12. **빌드·증명에는 시간 제한이 없어요.** `createUnprovenCallTx`나 증명 서버가 멈추면 그 `callTx`는 끝나지 않고, 그 비공개 상태의 다음 호출은 그 프로세스를 끝낼 때까지 `PendingCallError`, `reconcile`은 `busy`예요(같은 프로세스든 같은 일지 폴더를 쓰는 다른 프로세스든: 멈춘 호출도 `hold`를 계속 새로 적어요). 블록 기다림만 `waitMs`로 묶여 있어요. 아무것도 보내지 않았으니 안전 문제는 아니고, 프로세스를 끝내면 다음 호출이 그 예약을 지우고 시작해요. 필요하면 증명 공급자 쪽에 시간 제한을 두세요.
13. **해시와 일지 쓰기는 동기이고 상태 크기에 비례해요.** 정규 해시(`stateHash`)는 1MB 상태에 한 번 약 0.25초(8MB 약 1.9초) 이벤트 루프를 멈춰요. 호출 하나가 해시 4번쯤과 일지 쓰기 3번을 하니 1MB 상태면 합쳐 1초가 넘어요. 보통의 비공개 상태(열쇠, 카운터; 투표 DApp 크기면 범위 검사와 해시를 합쳐 호출당 약 0.014ms)에서는 무시할 만해요(Fable F2 측정, `docs/FABLE-REVIEW-F2.md` "성능").
14. **`scope` 없이 쓰던 시절의 항목은 보호받지 않아요**(I27). rc3 이하나 `scope` 없이 만든 항목은 예전 키 그대로고 어느 계정의 guard든 예전처럼 정리해요. 올리기 전에 원래 계정으로 `reconcile()`해서 일지를 비우세요. `scope`를 준 guard는 같은 (계약, 비공개 상태 id)에 그런 옛 항목이 남아 있으면 새 호출을 `PendingCallError`로 막아요. 옛 항목이 읽히지 않으면(비밀번호가 다름, 파일 손상, 읽기 오류) `discard(key)` 전까지 막혀요(0.1.0-rc5부터; rc4는 읽기 실패를 "옛 항목 없음"으로 보고 호출을 내보냈어요). 반대로 `scope`를 빼거나 값을 바꾸는 쪽은 막지 못해요("쓰는 법" 전제 넷째의 양방향 전제). `scope` 값이 계정을 제대로 가르는지는 앱 몫이고, 실제 Lace 계정 전환으로는 시험하지 않았어요(가짜 SDK, 실제 Chromium + 가짜 인덱서 `test/browser/run.ts` 7번까지).
15. **인덱서 세부 정보(`detail`) 글자에 길이 상한이 없어요.** 직접 만든 `ChainReader`가 구간·호출을 수천 개 주면 `detail`이 수만 자가 되고, 16자 이하 주소·진입점의 제어 문자는 걸러지지 않아요. 판정과 저장 상태에는 닿지 않고 이벤트·오류 글자만 길어져요(Fable F5 권장 2, `docs/FABLE-REVIEW-F5.md`; `src/`를 고정하려고 0.1.0에서 고치지 않음). 모델 시험의 무작위 생성기에는 올림·읽기 실패 단계가 없고 고정 시나리오 2개로만 봐요(F5 권장 3).

불변 조건 문서(docs/INVARIANTS.md)에 적힌 남은 틈, 전부:

여러 프로세스가 같은 일지를 쓸 때
- **같은 파일 일지 폴더**를 쓰는 OS 프로세스 둘은 막아요(키별 `hold`·작업 잠금, 두 프로세스 시험 3경우 × 50회 × 씨앗 7개 모두 50/50). 아래는 막지 않거나 시험하지 않았어요.
- 프로세스마다 **다른 일지 폴더**로, 또는 `hold`가 없는 직접 만든 `JournalStore`로 같은 비공개 상태 저장소를 쓰면 프로세스 사이 겹침을 못 막아요.
- 앱이 guard 밖에서 비공개 상태 저장소에 직접 쓰면 `conflict`로 잡히지만, 읽고 쓰는 사이의 짧은 창은 남아요.
- 잠금은 **새로 적힌 뒤로** 한도가 지나면 깨요: `hold`는 `holdStaleMs`(기본 30분), 작업 잠금은 30초. `hold`를 쥔 쪽은 `holdStaleMs / 3`마다 시각을 새로 적으니(0.1.0-rc2부터; rc1은 같은 호스트의 살아 있는 주인의 `hold`도 30분 뒤 깼어요) 호출이 오래 걸려도 깨지지 않아요. 깨지는 것은 새로 적지 못하는 쪽뿐이에요: **다른 호스트(NFS 같은 네트워크 파일 시스템)** 의 죽은 주인, 그리고 한도보다 오래 **멈춘(얼어붙은) 프로세스**. 멈췄던 프로세스가 깨어나 계속하면 겹칠 수 있어요. 0.1.0-rc3부터 파일 일지는 새로 적으려다 남의 잠금을 보면 `hold`를 잃은 것으로 표시하고, `callTx`는 보내기 직전에 그 표시를 보면 보내지 않아요(`PendingCallError`, 아무것도 안 보냄). 그 확인과 보내기 사이, 그리고 깨어난 주인이 잠금을 읽고 새로 적는 사이의 아주 좁은 창은 남아요. `holdStaleMs`는 유한한 양수여야 해요(`Infinity`는 생성자가 거부).
- 충돌 직후 같은 호스트에서 **pid가 재사용**되면(다른 프로그램이 그 pid를 받음) 그 `hold`는 `holdStaleMs`까지 살아 있는 것으로 보여 그 상태가 막혀요.
- 주인이 죽은 잠금을 **셋 이상**이 같은 순간 깨려 하면 둘이 동시에 쥘 수 있어요(충돌 직후 + 3프로세스 + 마이크로초 창, 시험 안 함). 같은 경합에서 살아 있는 주인이 최대 30초·`holdStaleMs` 동안 막힐 수 있어요.
- **세 개 이상 프로세스**는 시험하지 않았어요.
- 파일 일지는 `link()`·`rename()`이 원자적인 로컬 파일 시스템을 전제해요. **`link()`를 못 하는 파일 시스템**(일부 FAT·exFAT, 일부 네트워크 파일 시스템)에서는 `create`가 던져서 호출이 시작되지 않아요(안전한 쪽이지만 쓸 수 없음).

판정과 정리
- 제출 전 실패 뒤 일지 항목 지우기 자체가 실패하면 예약이 남아, Node에서 같은 상태를 `maxBuildMs`(기본 30분) 동안 막을 수 있어요. 파일 일지 `create` 뒤 디렉터리 fsync가 `EIO`로 실패할 때도 같아요.
- 노드 거절 판정은 오류 문구(`1010`, `Invalid Transaction`)에 기대요. 기본 설정(`fastDrop: false`)에서는 거절과 전송 오류가 같은 길이라 영향이 없어요.
- 거래 번호·TTL이 빠지거나 깨진 손상된 항목은 `discard(key, { force: true, reason })`로만 나가요. 인덱서가 뒤처져 착지한 거래를 아직 못 보여 주는 동안이면, 깨진 TTL + 번호가 있는 항목을 `force`가 지울 수 있어요(깨진 TTL로는 체인 증명이 원리적으로 불가능해서, 사람이 고르는 손실로 둬요).
- 직접 만든 `ChainReader`가 16진수가 아닌 거래 번호에도 답한다면, 실제로는 정할 수 있는 항목을 손상으로 보고 `force`를 허용해요(guard는 그런 번호를 적지 않으니 외부 작성자일 때만).
- 제출 전 손상된 항목을 `force`로 지우는 순간 다른 프로세스가 같은 호출을 만들고 있었다면, 그 호출이 항목을 다시 만들어요. 잃는 것은 없지만 겹침 검사(`create`)를 거치지 않아요.
- 직접 만든 `ChainReader`가 답에 `network`를 주지 않으면 망이 적힌 항목은 영원히 `offline`이에요(안전한 쪽).
- 제출 전 실패나 죽은 주인의 예약을 넘겨받으며 지운 항목에는 `settled` 사건이 없어요(화면·측정이 그 경우를 못 봐요. 안전 문제는 아님).
- IndexedDB 일지에 평문이 남지 않는다는 건 실제 Chromium 프로필 파일 전체에서 표식 문자열을 찾아 0건으로 확인했어요(암호화를 끈 대조 실행에서는 찾힘, `test/logs/browser-plaintext-F5.txt`). Chromium 한 판(1243)에서만 봤어요. DApp이 자기 `JournalStore`를 직접 읽으면 평문 후보 상태를 볼 수 있어요(guard 밖).

안 하는 일: 백업·기기 이동(Passport SDK 몫), 서명 키, 배포(deploy) 감싸기, 검증키 검사(midnight-js 6.0.0이 증명 전에 막음), 일지 없이 이미 잃은 상태 되살리기.

## 필요 없는 경우

- **비밀이 주 비밀에서 파생되는 DApp.** 비공개 상태가 "주 비밀 + 공개 값"으로 다시 만들어지면 끊겨도 다시 계산하면 돼요. 예: 투표 비밀을 지갑 주 비밀과 회차 번호로 만드는 경우. 비밀이 난수 하나뿐인 DApp은 이 설계로 바꾸는 쪽이 call-guard보다 나아요.
- **상태가 체인에 다 있는 DApp.** 잃을 비공개 상태가 없으면 체인을 다시 읽으면 끝나요. 예: 공개 카운터, 공개 게시판. `privateStateId` 없는 호출에는 call-guard를 쓰지 않아요(`callTx`가 거부함).

자세한 예와 빠른 판단 질문: [docs/WHEN-NOT.md](docs/WHEN-NOT.md)

## 시험 결과

기록 경로는 저장소 기준이에요(`test/`는 꾸러미에 없어요). CI는 call-guard 시험을 돌리지 않아요(`.github/workflows/`에 `ci-proof-kit.yml`만 있음). 아래는 모두 손으로 돌린 결과예요.

| 시험 | 환경 | 결과 | 기록 |
|---|---|---|---|
| `npm test` | 가짜 SDK·체인, 판정·예외 경로·일지·불변 조건(속성·모델) | ok 139줄, not ok 0줄(0.1.0-rc5; 값 범위 I26·rc1 항목 `resolve`·`hold` 확인·계정 범위 I27·올림 검사 닫힌 실패 시험 포함). 모델 단독 30000개(`FC_RUNS=30000 FC_ONLY=model`, 옛 항목 + `scope` guard 고정 시나리오 2개 포함) 통과 | `test/logs/npm-test-F5.txt`(앞선 판 `test/logs/npm-test-F4b.txt`, ok 135) |
| 망가뜨리기 (`npm run test:mutants`) | 불변 조건 문서가 적은 망가뜨리기 12가지를 코드 사본에 하나씩 넣고 시험을 돌림 | 12/12를 시험이 잡음 (덤 21/21, 값 범위 검사를 뺀 X14·X15, rc3 고침을 되돌린 X16·X17, 계정 범위 검사를 뺀 X18, rc5 고침을 되돌린 X19·X20·X21 포함) | `test/logs/mutants-F5.txt` |
| 두 OS 프로세스, 같은 파일 일지 | 실제 프로세스 2개, 같은 일지 폴더·저장소, 가짜 체인. (1) 동시 `callTx` (2) 동시 `reconcile` (3) 한쪽 `callTx` 중 다른 쪽 `reconcile` | 3경우 × 씨앗 7개 모두 50/50: 착지한 상태 덮어쓰기 0, 남의 새 일지 지움 0, 착지한 거래 버림 0 | `test/logs/twoproc-fixed.txt`, `test/logs/twoproc-fixed2.txt`, `test/logs/twoproc-F.txt`, `test/logs/twoproc-F2.txt`(0.1.0-rc2), `test/logs/twoproc-F3.txt`(0.1.0-rc3), `test/logs/twoproc-F4.txt`(0.1.0-rc4), `test/logs/twoproc-F5.txt`(0.1.0-rc5) |
| 실제 Chromium 종료 4종 + 두 탭 (`npm run test:browser`) | Chromium 1243, 가짜 체인 | 8/8: 정상 닫기·새로고침·렌더러 크래시·브라우저 강제 종료 모두 `stored`, 두 탭 동시 호출은 하나만 통과, 다른 탭 호출 중 `reconcile`은 `busy`, 한 프로필의 두 계정(`scope`)은 서로 `foreign`(7), 제출 뒤 새로고침과 `reconcile` 도중 새로고침 3번도 `stored`(8) | `test/logs/browser-B3-F5.txt` |
| 브라우저 일지 평문 (`npm run test:browser-plaintext`) | Chromium 1243, 표식 문자열을 담은 비공개 상태로 제출 단계까지 | IndexedDB·프로필 파일 전체에서 표식 0건(살아 있을 때, 강제 종료 뒤, 다시 연 뒤). 암호화를 끈 대조 실행은 찾힘 | `test/logs/browser-plaintext-F5.txt` |
| 실제 인덱서 전제 (읽기만) | Preview 인덱서와 로컬 devnet 인덱서, `indexerChain` | Preview 8/8, 로컬 devnet 8/8(둘 다 rc4·rc5 조회, 구간·호출 정보 P5 포함): 착지한 거래 찾음, 없는 번호는 명시적 `[]`, 연속 100회 높이·해시 어긋남 0, 제네시스 해시 읽힘, 둘 다 `SUCCESS` 거래에 `segments: null`. 두 망의 제네시스가 다름 | `test/logs/indexer-live-F5.txt`(Preview, rc5), `test/logs/indexer-live-devnet-F5.txt`(rc5), `test/logs/indexer-live-devnet.txt`. 앞선 기록 `test/logs/indexer-live.txt`(Preview 7/7, rc4 이전 조회), `test/logs/indexer-live-devnet-F4.txt` |
| 브라우저 + 실제 로컬 devnet | 페이지 안에서 midnight-js·ledger WASM·IndexedDB 일지, 남이 만든 투표 DApp | 11/11: 제출 직후 탭 크래시·브라우저 강제 종료 → 다시 열면 `stored`, 증명 전 끊김 → `dropped`, 끊김 없음 정상. 일반 SDK 대조는 표 분실. 최종 집계 찬3 반1 | `test/logs/browser-devnet-F.txt`(F, 61ff2ce). 앞선 기록 `test/logs/browser-devnet-B4.txt` |
| Node + 실제 로컬 devnet | 남이 만든 투표 DApp | 5/5: 일반 SDK 끊김은 표 분실, call-guard 제출 뒤 끊김·인덱서 연결 끊김은 `stored`, 보내기 전 끊김은 `dropped`, 끊김 없음 정상. 찬3 반1, 남은 일지 0 | `test/logs/devnet-F5.txt`(0.1.0-rc5). 앞선 기록 `test/logs/devnet-F4.txt`(rc4), `test/logs/devnet-F3.txt`(rc3), `test/logs/devnet-F2.txt`(rc2), `test/logs/devnet-F.txt`, `test/logs/devnet-0.1.0.txt` |
| Preview 공개망 끊김 | 자체 계약, testkit 지갑, 무작위 시점 끊김 | 일반 SDK 끊김 12/12 분실, call-guard 13/13 복구, 잘못 저장 0 (0.1.0 이전 판, 변경 기록 참고). 0.1.0-rc1(cd83ca5) 재시험: 15회 중 끊김 13회, stored 11·dropped 2(노드에 안 간 거래, TTL 120초 뒤 약 4~5분), 잘못 저장 0·착지한 거래 버림 0·덮어쓰기 0, 체인 사용 횟수와 기기 상태 15/15 일치. 인덱서 없이 먼저 복구 시도 13회는 모두 offline(일지·상태 그대로). rc4(97965a6) 재시험: 끊김 12회, stored 10·dropped 2, 잘못 저장·착지한 거래 버림·덮어쓰기·FailFallible 0, 15/15 일치(rc5는 decide·인덱서 조회가 rc4와 같음) | `test/logs/preview-RESULT.md`, `test/logs/v010/RESULT.md`, `test/logs/v010/RESULT-rc4.md` |
| 기존 DApp에 끼우는 변경 | `npm pack` 꾸러미를 투표 DApp(일반 SDK)에 설치, 실제 `git diff --stat`, 로컬 devnet 호출 | 소스 추가 15줄, 삭제 3줄(`package.json` +1). 끼운 뒤 호출 3회 모두 `SucceedEntirely`, 저장됨 | `test/logs/adopt-diff-F.txt`; 0.1.0-rc5 꾸러미로 다시 `test/logs/adopt-F5.txt`(앞선 `adopt-F4.txt`, `adopt-F3.txt`) |

### 직접 짠 일지와의 비교 (Preview, 2026-12-20)

call-guard를 보지 않은 개발자 역할 둘(Sonnet, 서로 독립)이 짠 직접 일지 A·B, call-guard의 핵심 요령 하나(보내기 직전에 거래 바이트에서 번호를 계산해 적기)만 아는 33줄 일지 C(Opus), call-guard를 같은 망·같은 계약에서 끊어 봤어요. **call-guard 쪽은 0.1.0-rc1이 아니라 그 이전 판에 조회 시간 제한만 더한 판으로 돌렸어요**(어느 판인지는 변경 기록). 0.1.0-rc1의 판정 수정은 TTL 경계에서만 차이가 나고, 이번 회차에는 TTL 경계에 걸린 회차가 없었어요. 끊긴 회차만 세요.

| 예외 칸 | 직접 일지 A | 직접 일지 B | 직접 일지 C (요령 앎) | call-guard (0.1.0 이전 판) |
|---|---|---|---|---|
| 증명 중 끊김 | 1/1 정상 | 1/1 정상 | 1/1 정상 | 1/1 정상 |
| 지갑에 넘긴 뒤, 제출이 돌아오기 전 끊김 | **3/3 분실** | **3/3 분실** | 2/2 복구 | 3/3 복구 |
| 무작위 시점(5~35초) 끊김 | **3/3 분실** | **3/3 분실** | 2/2 복구 | 4/4 복구 |
| 제출이 돌아온 뒤 인덱서 끊김, 2~20초 뒤 포기 | 2/2 복구 | 2/2 복구 | 2/2 복구 | 2/2 복구 |
| 인덱서가 안 닿을 때 복구 시도 | 일지 지킴 | 일지 지킴 | 일지 지킴 | 일지 지킴(`offline`) |
| 넘기다 끊겨 거래가 노드에 안 감(TTL 120초) | 1/1 정상(일지 없음) | 안 돌림(A와 같은 경로) | **2/2 7분 넘게 막힘**, 다음 호출 거부(버리는 규칙 없음) | 2/2 체인 시간이 TTL + 여유를 넘은 뒤 버림(약 3~4분), 정상 |
| 두 프로세스 동시 호출 | 무효 | 유효 1: 상태는 맞음, 한쪽 증명 낭비 후 지갑이 거절 | 안 돌림 | 2/2: 둘째 호출을 증명 전에 거절 |

- 일반 SDK는 넘긴 뒤·무작위·인덱서 끊김 칸에서 8/8 분실이었어요.
- A·B를 합치면 지갑에 넘긴 뒤 끊긴 12번 중 12번 분실, call-guard는 같은 칸 7번 중 7번 복구예요. 둘 다 거래 번호를 제출이 **돌아온 뒤에** 적었는데, 지갑 제출은 확정까지 기다렸다 돌아와서(19.5~26.5초, n=4) 그 사이에 끊기면 일지에 번호가 없었어요.
- C는 끊김 칸을 모두 되살렸지만, 거래가 노드에 끝내 안 간 칸에서 일지가 영원히 남아 다음 호출을 계속 막았어요. call-guard는 체인 시간이 TTL + 여유를 넘을 때만 버려서 몇 분 뒤 풀려요. 요령을 아는 개발자라면 40줄 안팎으로 따라올 수 있는 차이예요.
- 한계: 칸당 1~4회라 큰 차이(12/12 대 7/7)만 믿을 만해요. 부분 성공(FailFallible)과 동시 호출 칸은 Preview에서 제대로 재현하지 못했어요(동시 호출 4회는 Node LevelDB 잠금 때문에 무효). 직접 일지는 모델이 개발자 역할로 쓴 것이고, 실제 브라우저·Lace가 아니라 프로세스 강제 종료와 provider 차단으로 끊었어요.
- 완료 기준(V절)의 예외 칸으로 다시 적으면 아래와 같아요. 칸은 "틀린 판정 수 / 끊긴 시도 수"이고, 틀린 판정은 상태 분실·잘못 저장·풀리지 않는 막힘이에요. 위 표와 같은 회차예요.

| 예외 칸 | 직접 일지 A·B | 직접 일지 C (요령 앎) | call-guard (0.1.0 이전 판) | 근거 칸 (위 표) |
|---|---|---|---|---|
| 지갑에 넘긴 뒤 끊김(넘긴 뒤 + 무작위) | **12 / 12** | 0 / 4 | 0 / 7 | 둘째·셋째 줄 |
| 대기 거래를 성급히 실패로 봄 | 0 / 4 | 0 / 2 | 0 / 2 | 인덱서 끊김 뒤 포기 |
| 두 탭(두 프로세스) | A 무효, B 0 / 1(한쪽 증명 낭비) | 안 돌림 | 0 / 2 | 두 프로세스 동시 호출 |
| TTL을 모름(거래가 노드에 안 감) | A 0 / 1(일지 없음), B 안 돌림 | **2 / 2**(7분 넘게 막힘) | 0 / 2 | 넘기다 끊김 |
| 저장 직후 죽음 | 재현 못 함 | 재현 못 함 | 재현 못 함 | 이 칸을 노린 끊김을 Preview에서 돌리지 않음(단위·모델 시험만) |
| 부분 성공(FailFallible) | 재현 못 함 | 재현 못 함 | 재현 못 함 | Preview에서 일부만 들어가는 거래를 만들지 못함. 이 비교 밖에서는 로컬 devnet에서 1회 관측(체크포인트 없는 투표 계약, 같은 인스턴스에 동시 `voteCommit`; call-guard는 `undecidable`로 일지 보존, `test/logs/demo-run.txt:12-17`, 원인은 따로 증명 안 함) |
| 인덱서 멈춤 | 틀림 없음(일지 지킴), 회차 수 기록 없음 | 같음 | 같음(`offline`) | 인덱서가 안 닿을 때 복구 시도 |

- 기록: `test/logs/3arm-RESULT.md`(3군 비교 결과 문서의 사본. 회차 기록 `preview-3arm-run1~4.jsonl`과 직접 일지 코드는 저장소 밖).

다시 돌리는 법:
- 로컬 devnet: `docker compose -f test/devnet/devnet.yml up -d`. 프록시 뒤라면 `-f test/devnet/devnet.override.yml`도 붙이고 CA 묶음을 `test/devnet/certs/`에 복사해요(안 하면 증명 서버가 srs.midnight.network에서 UnknownIssuer로 멈춤). 투표 DApp은 `COMPACTC=... test/fetch-voting.sh`로 받아 컴파일해요(라이선스가 없어 저장소에 넣지 않음).
- Node devnet: 장치 폴더마다 `node test/vote.ts ...`
- 브라우저 devnet: `COMMIT_S=480 node test/browser-devnet/run.ts`
- 두 프로세스: `npm run test:twoproc`
- 망가뜨리기: `npm run test:mutants` (`--ref HEAD`로 커밋된 판을 돌릴 수 있음)
- 브라우저(가짜 체인): `npm run test:browser`, `npm run test:browser-plaintext` (Playwright가 전역에 없으면 `PLAYWRIGHT_PATH=<playwright/index.js>`)
- Preview: `test/wallet-daemon.ts` + `test/trials.ts`

## 변경 기록

- **0.1.0 (2026-12-20):** 이름만 고정. 코드는 0.1.0-rc5와 같아요(`src/` 차이 0줄). 문서: 한계 15(인덱서 `detail` 상한 없음, F5 권장 2·3), Preview rc4 기록의 시험 장치 출처(`docs/CRITERIA-EVIDENCE.md` C-V3).
- **0.1.0-rc5 (2026-12-20, Fable rc4 검토 `docs/FABLE-REVIEW-F4.md` 반영):** 올림 검사가 닫힌 실패로: `scope` guard가 옛(`scope` 없는) 항목을 읽지 못하면(읽을 수 없는 항목, 읽기 오류) 새 호출을 막아요(rc4는 "없음"으로 보고 내보냈음, 필수 1, 한계 14). `discard(key, { force: true, reason })`는 다른 계정의 항목을 지우지 않고 `allowOtherScope: true`가 더 있어야 해요(권장 3). 직접 만든 `ChainReader`가 깨진 구간·호출 정보를 줘도 저장된 호출을 `offline`으로 잘못 알리지 않아요(권장 2). 문서: `scope`의 양방향 전제(전제 넷째), 실제 인덱서의 `segments: null`과 옛 인덱서에서의 `offline`, I5 형식, DEMO의 원인 문구. 모델에 옛 항목 + `scope` guard 고정 시나리오 2개.
- **0.1.0-rc4 (2026-12-20, Astra 검토 분류 `docs/CODEX-ASTRA-TRIAGE.md` 반영):** 일지에 계정 범위 `scope`를 더함(I27, A11): 옵션 `scope`를 주면 항목에 적고 일지 키에 섞으며, 다른 계정의 항목은 `foreign`(저장·삭제 안 함), `resolve()`·`discard()`는 거부. 예전에는 같은 일지 저장소를 두 계정이 쓰면 계정 B의 `reconcile()`이 계정 A의 후보를 B의 저장소에 저장할 수 있었어요(가짜 SDK 재현). `scope` 없는 항목은 예전 키 그대로예요(한계 14). 인덱서가 주면 구간 성공 여부와 호출 진입점을 `detail`에 읽기 전용으로 붙임(판정은 그대로). 문서: Preview 21.5초 구간의 이름을 "지갑에 넘긴 뒤 → 저장"으로 바로잡음(지갑 제출 반환 → 저장 0.4초, 노드 접수 시각 미기록; 한계 4의 정정, A2), `FailFallible`에서 `resolve('store')`를 쓰는 조건을 적음(A8·A9).
- **0.1.0-rc3 (2026-12-20, Fable F2 검토 권장 반영):** rc1 일지 항목에 `resolve(key, 'store')`를 하면 저장한 뒤 거짓 `I5` 오류를 내던 것을 고침(방금 쓴 값의 해시와 비교). `FileJournalStore`의 `holdStaleMs`가 유한한 양수가 아니면 생성자가 던지고, 새로 적는 간격을 `setInterval` 최대값으로 묶음(`Infinity`가 1ms 간격으로 넘치던 것). 새로 적다가 `hold`를 빼앗긴 것을 보면 표시하고 `callTx`가 보내기 직전에 확인해 보내지 않음(`PendingCallError`). README에 끼우기 전 확인 한 줄, 해시 비용 한계(13). 일지 형식·판정 경로는 그대로예요.
- **0.1.0-rc2 (2026-12-20, Fable F 검토 반영):** 비공개 상태 값 범위 검사(I26: `Map`·`Set`·`Date`·클래스 인스턴스 등이 든 상태는 보내기 전에 `JournalValueError`; 예전에는 조용히 `{}`가 되어 착지한 상태를 잃거나 망가뜨렸어요), 범위 밖 저장 상태는 `conflict`, `stateHash`가 열쇠 순서와 무관, 살아 있는 주인의 `hold`를 주기적으로 새로 적음(30분 뒤 깨지지 않음), 파일 일지가 파일 이름과 다른 키의 항목을 읽을 수 없음으로 봄, `JournalValueError`·`assertJournalable` 내보냄. 일지 형식은 그대로예요(해시만 바뀜, 한계 10).
- **0.1.0-rc1 (2026-12-20):** 브라우저 진입점(IndexedDB 일지, Web Locks), 결과에 `foreign` 추가, 인덱서 두 단계 읽기, 오류·사건에서 평문 제거(`EntryInfo`), 파일 일지 fsync, 노드 거절·FailEntirely는 기본으로 체인 시간까지 기다림, 파일 일지의 프로세스 간 잠금(`hold`), 손상된 항목의 사람용 탈출구 `discard(key, { force: true, reason })`, npm 꾸러미 빌드와 `doctor` bin. 블록 기다림은 SDK에 맡기지 않고 call-guard가 직접 체인에 물어요(`waitMs`).
- **0.0.2 (2026-12-19):** Node 전용 최소 구현. Preview 끊김 시험(12/12 분실 대 13/13 복구)은 이 계열에서 돌렸어요. 직접 일지와의 3군 비교(2026-12-20)도 이 판에 조회 시간 제한만 더한 판으로 돌렸어요. 12/19에 본 "기다림이 끝나지 않음"은 SDK 버그가 아니라 0.0.2가 midnight-js 6의 기다림 시간 제한 옵션을 `timeout`이라는 잘못된 이름으로 넘긴 탓이었어요(올바른 이름은 `maxWaitMs`, SDK의 시간 제한은 제대로 동작해요).
