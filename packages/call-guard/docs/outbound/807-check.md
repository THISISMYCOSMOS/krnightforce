# 뒤집는 조건 1 확인 기록 (C-O1 첫 확인)

확인: 2026-12-20, T8. 읽기만 했어요(댓글·이슈·반응 0건). C-O1은 제출 48시간 전에 T13이 다시 봐요.

| 본 것 | 링크 | 본 내용 |
|---|---|---|
| #807 상태 | https://github.com/midnightntwrk/midnight-js/issues/807 | 열림. "Support Durable Transactions", 2026-04-09 열림. 연결된 PR·브랜치 없음("No branches or pull requests"). 댓글 없음. 라벨 `TO DO`, `component:midnight-js`, `midnight-js`, `task`. `priority:high`는 2026-08-14에 떼어짐 |
| 최신 릴리스 | https://github.com/midnightntwrk/midnight-js/releases/tag/v6.0.0 | v6.0.0(2026-12-03, Latest). 노트에 durable·pending·resume·recovery·#807 없음. 가까운 줄은 "hand back the private state when a transaction fails in the fallible phase"(#1806)로, 실패 처리이지 끊김 뒤 복구가 아님 |
| 그 앞 릴리스 | https://github.com/midnightntwrk/midnight-js/releases | v5.0.0-rc.4 ~ v5.0.3: 해당 줄 없음. v5.0.0-rc.6의 "bound watchFor* waits with an opt-in maxWaitMs"(#1454)는 기다림 시간 제한이지 복구가 아님 |
| main 가지 | https://github.com/midnightntwrk/midnight-js/commit/0651bb3213f1145228c13b1fa23d572d58c2cf98 | main 끝 0651bb3(2026-12-19). 최근 커밋 200개 제목에 807·durable·resume·recover·journal 없음. CHANGELOG 맨 위가 6.0.0(미배포 절 없음) |
| SDK 코드 안 메모 | https://github.com/midnightntwrk/midnight-js/blob/0651bb3213f1145228c13b1fa23d572d58c2cf98/packages/contracts/src/governance/submit-replace-authority-tx.ts#L82 | `// TODO: a crash before this write loses the new key; recovery needs a history of pending transactions.` 공식도 아직 대기 거래 기록이 없다고 적음 |
| SDK 안내서 | `docs/guides/submitting-transactions-and-handling-failure.md`(main) | pending·refresh·restart·crash·807 언급 없음 |

**판정: 뒤집는 조건 1 해당 없음.** 병합된 PR도, 공식 릴리스의 "오류 없는 끊김 복구"도 없어요.

조회 방법 메모: 이 세션의 `gh api`는 midnight-js 저장소 접근이 꺼져 있어 403이었어요. 그래서 이슈·릴리스 웹 페이지를 읽었고, 코드·CHANGELOG·커밋 제목은 공개 저장소를 얕게 복제해서 봤어요(`/home/user/midnightntwrk/midnight-js`, depth 200).

## 다시 확인: 2026-12-20 15:30Z (3d, 읽기만)

- #807(웹 페이지): 여전히 **열림**. 연결된 PR·브랜치 없음("No branches or pull requests"), 댓글 없음, 담당자·마일스톤 없음. 마지막 기록된 사건은 2026-08-14 `priority:high` 제거. 앞 확인과 같아요.
- 릴리스 페이지: 최신 v6.0.0(12/03), 그 앞 v5.0.3(11/24)·v5.0.2(11/19). durable·pending·resume·recovery·#807 언급 없음(가장 가까운 줄은 #1806 "fallible phase 실패 때 비공개 상태 돌려줌", 복구 아님). 단, 웹 요약이 일부 노트의 "Read more" 접힌 부분은 못 봤어요.
- `git ls-remote`: main `0651bb3`(앞 확인과 같음), 태그 `v6.0.0` 외에 v7 태그 없음.
- **판정: 뒤집는 조건 1 해당 없음(변화 없음).** 보내기 직전에는 다시 봐요.
