# 초안: midnight-js `watchForTxData` 시간 제한 신고 (보내지 않음)

- 상태: **초안. 보내지 않았어요.** 보내려면 사용자 승인이 먼저예요.
- 보낼 곳(보낸다면): https://github.com/midnightntwrk/midnight-js/issues/new

## 먼저 읽을 것: 재현 결과, 이건 SDK 버그가 아니었어요

12/19 Preview에서 "안 들어간 거래를 `watchForTxData(id, { timeout })`로 물으면 시간 제한이 안 먹고 멈춘다"를 봤어요(`test/logs/preview-RESULT.md` 36줄). 2026-12-20 재현 결과는 이래요.

- midnight-js 6.0.0(5.0.0-rc.6부터, PR #1454)의 시간 제한 옵션 이름은 **`maxWaitMs`**예요. `timeout`이라는 옵션은 없어요.
- `{ timeout }`은 모르는 키라서 **말없이 무시**되고, 옵션 없이 부른 것과 똑같이 끝없이 기다려요. 문서도 "Without a bound, a transaction that never appears … the promise never settles"라고 적어요.
- `{ maxWaitMs: 1500 }`은 1.5초에 `WatchTimeoutError`로 끝나요. SDK의 시간 제한은 제대로 동작해요.
- TypeScript는 이 실수를 잡아요(`TS2353: 'timeout' does not exist in type 'WatchOptions'`). 0.0.2에서는 providers가 느슨한 타입이라 걸리지 않았어요(`git log -S"timeout: lookup" -- src`로 보면 `watchForTxData(id, { timeout: lookup })`).

그래서 **버그 신고로는 보내지 않는 걸 권해요.** 원인은 call-guard 0.0.2의 잘못된 옵션 이름이었고, 0.1.0(8633d48)의 `src/`·`bin/`에는 `watchForTxData` 호출이 없어요(`grep -rn watchFor src bin` 0건, 2026-12-20 다시 확인). README·DESIGN·데모에서 이 일을 "SDK 버그"라고 부르지 않아야 해요(T2·T13에 전달할 것).

보낸다면 버그가 아닌 **작은 개선 제안**으로만 보내요. 아래가 그 본문이에요.

---

## 본문 (영어, 기능 제안으로 보낼 경우)

**Title:** `watchFor*` options: reject unknown keys such as `timeout` instead of waiting indefinitely

**Summary.** `PublicDataProvider.watchForTxData(txId, options)` bounds the wait only through `options.maxWaitMs`. An options object with a different key, for example `{ timeout: 120000 }`, passes the runtime check in `validMaxWaitMs` (which reads only `maxWaitMs`) and the call waits indefinitely. For a transaction that never lands, the promise never settles. TypeScript catches this at a typed call site, but JavaScript callers and callers with loosely typed providers do not get any signal. We hit this ourselves on Preview with code written before the option was named `maxWaitMs`.

**Versions.** `@midnightntwrk/midnight-js-indexer-public-data-provider` 6.0.0, `@midnightntwrk/midnight-js-types` 6.0.0, Node v22.23.5.

**Reproduction.** A mock GraphQL server on 127.0.0.1 answers every `TX_ID_QUERY` with `{"data":{"transactions":[]}}` (the transaction is not on chain). The script calls the real `indexerPublicDataProvider(...).watchForTxData` three ways and gives each 6 s.

```ts
// full script: test/repro-watch-timeout.ts (run: node test/repro-watch-timeout.ts)
const pdp = indexerPublicDataProvider({ queryURL, subscriptionURL, webSocket: WebSocket, pollInterval: 200 });
await pdp.watchForTxData(txId, { timeout: 1500 } as any);   // A
await pdp.watchForTxData(txId, { maxWaitMs: 1500 });        // B
await pdp.watchForTxData(txId);                             // C
```

**Output** (2026-12-20T09:35Z):

```
midnight-js-indexer-public-data-provider 6.0.0, midnight-js-types 6.0.0, node v22.23.5
mock indexer 127.0.0.1:34869 answers every TX_ID_QUERY with transactions: [] ; bound=1500 ms observe=6000 ms poll=200 ms
A { timeout: 1500 }        -> hang      6010 ms  polls=30  still pending after 6000 ms
B { maxWaitMs: 1500 }      -> rejected  1503 ms  polls=8  WatchTimeoutError: watchForTxData found nothing for 0000000000000000000000000000000000000000000000000000000000000000deadbeef within 1500 ms. It may still appear: if it depends on a transaction you submitted, check the chain before submitting again.
C (no options)             -> hang      6001 ms  polls=30  still pending after 6000 ms
RESULT: reproduced. { timeout } is silently ignored (A hangs like C); { maxWaitMs } rejects at the bound (B).
exit=0
```

**Expected (suggestion).** Since `WatchOptions` has one key, `validMaxWaitMs` could throw `InvalidArgumentError` for any other own key (or at least for `timeout`), the same way it already rejects an out-of-range `maxWaitMs`. That turns a silent indefinite wait into an immediate, named error.

**Not a bug in the bound itself.** `maxWaitMs` works as documented (case B).

---

## 보내기 전 점검
- [ ] 사용자가 "기능 제안으로 보낸다"를 승인함(보내지 않아도 C-O3에는 영향 없음: 초안이 있으면 됨)
- [ ] midnight-js 최신판에서 `node test/repro-watch-timeout.ts`를 다시 돌려 출력이 같은지 확인. 이미 모르는 키를 거부하면 보내지 않음
- [ ] 같은 제안이 이미 이슈로 있는지 검색
