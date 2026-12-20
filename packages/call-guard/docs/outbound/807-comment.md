# 초안: midnight-js #807 댓글 (보내지 않음)

- 상태: **초안. 보내지 않았어요.** 보내려면 사용자 승인이 먼저예요(COMPLETION-CRITERIA 1절 7, WORK-TRACKS 0절 8).
- 보낼 곳: https://github.com/midnightntwrk/midnight-js/issues/807 ("Support Durable Transactions")
- #807 확인(2026-12-20, T8): 열림. 연결된 PR·브랜치 없음("No branches or pull requests"), 댓글 없음. 라벨 `TO DO`, `component:midnight-js`, `midnight-js`, `task`. 8/14에 `priority:high`가 떼어졌고, 6/2에 `2026-q2-sow`가 떼어졌어요. 보내기 직전에 다시 확인해요(C-O1).
- 21초 구간 정정(Astra A2, 2026-12-20): 예전 문구 "the wallet handed the transaction to the node"는 잰 구간이 아니었어요. 잰 것은 지갑에 넘긴 뒤(`bal`, 지갑 `/balance` 반환) → 저장이고, 지갑 `/submit` 반환 → 저장은 약 0.4초예요(`test/rolling.ts:33-34`, `test/logs/preview-run2.txt`, README 한계 4). 노드 접수 시각은 기록하지 않았어요. Preview 시험 계약은 투표 DApp이 아니라 자체 계약이라 "in a voting DApp"도 고쳤어요.
- 보내기 전에 채울 것: `[수치: …]` 자리는 T13이 숫자 대조표(C-H1)를 만든 뒤 로그 값으로 채워요. 채우지 못한 자리가 남으면 그 문장을 지워요.
- 쓰지 않는 말: "official reference implementation", "reference implementation", "Midnight-only problem", "production-ready".
- 사용자 이름·조직 이름은 넣지 않았어요. 저장소 링크를 넣을지는 사용자가 정해요(`[링크]`).

---

## 본문 (영어, 그대로 붙여 넣을 부분)

Hi, a data point for this issue from a small library we wrote while waiting for it.

**What we saw.** With `submitCallTx` / `submitTx`, the new private state is stored only after `watchForTxData` reports the transaction as finalized. On Preview, from the moment the DApp handed the proven, balanced transaction to the wallet for submission until the private state was stored took about [수치: 21.5 s, preview-run2.txt `bal`→`saved`] (median of [수치: 5] uncut runs, testkit wallet, one contract). Almost all of it was the wallet's submit call not having returned yet; from the submit call's return to "stored" was about [수치: 0.4 s, `sub`→`saved`]. We did not record when the node received the transaction. When we cut the process inside that gap, the transaction landed but the private state on the device stayed old: [수치: 7/7 일반 SDK 탭 닫기, 5/5 네트워크 끊김, preview-RESULT.md] cuts lost the update in our test contract. No error is raised on the next start, so the app does not know anything is missing.

**What we built.** `call-guard` is one implementation of the problem this issue describes, outside the SDK. It writes a journal entry (the pending tx id plus the next private state, encrypted at rest) before proving, and on the next start it asks the indexer about each pending id and decides: store the new state, keep waiting, or drop it. It never drops an entry on a timeout or an indexer error; it drops only on an explicit empty answer read at a chain time past the transaction's TTL. It runs on Node (file journal) and in the browser (IndexedDB journal). [링크]

**Why we mention it here.** The proposal in this issue (persist pending tx identifiers, resume the finalization watch on startup) matches what we found necessary, with a few cases that turned out to need care:

1. A slow indexer or a timed-out watch is not "the transaction did not land". Treating it that way can drop a landed transaction.
2. Two tabs or two processes can resume the same entry at once; we needed a lock around "store the new state".
3. A transaction that fails in the fallible phase (`FailFallible`) landed, but the transaction status alone does not say whether this call's effect is on chain, and there is no "guaranteed-part-only" private state to store. We leave it undecided and let the app decide after checking its public contract state. We hit this once on a local devnet with a contract that has no checkpoints (two concurrent calls on the same instance).
4. Entries written on another network (Preview vs. local devnet) must not be settled against the current one; we compare genesis hashes.

If the SDK takes this on, we will point users to it and stop recommending ours. Happy to share the test cases if they are useful.

---

## 보내기 전 점검
- [ ] #807을 다시 읽음(상태, 새 댓글, 연결된 PR). 병합된 PR이나 릴리스가 "오류 없는 끊김 복구"를 넣었으면 보내지 않고 사용자 카드(C-O1, 뒤집는 조건 1)
- [ ] `[수치: …]` 전부 로그 값으로 채웠거나 그 문장을 지움
- [ ] 위 1–4가 F 커밋의 동작과 맞음(특히 2번 잠금, 4번 genesis 비교)
- [ ] 사용자 승인 기록이 있음
