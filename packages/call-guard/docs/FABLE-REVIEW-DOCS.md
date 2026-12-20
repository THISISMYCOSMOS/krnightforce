# call-guard 0.1.0 제출 문서 검토 (NEXT-STEPS 4번, 1회차)

- 검토자: Fable(독립 검토). 2026-12-20.
- 본 커밋: `bca0c0e`(가지 `claude/project-thread-m2hx9r`). `git diff 695617b bca0c0e -- src`는 0줄이에요(실행). 코드는 `docs/FABLE-REVIEW-F5.md`가 채택한 rc5 그대로라 코드는 다시 보지 않았어요.
- 본 범위: `docs/SUBMISSION.md`, `README.en.md`, `README.md`(머리·한계·시험 결과), `docs/DEMO.md`, 영상 `demo-0.1.0.mp4`, `docs/outbound/` 3개(`807-comment.md`, `npm-publish-checklist.md`, `807-check.md`), `docs/CRITERIA-EVIDENCE.md` C-H1 표.
- 표기: **실행** = 직접 돌리거나 로그 줄을 열어 셈. **읽음** = 문서·로그를 읽음. **봄** = 영상 프레임을 직접 봄.
- 이 파일만 새로 썼고 다른 파일은 고치지 않았어요. 커밋도 하지 않았어요.

## 결론: 보류 (필수 3개, 모두 글자만 고치면 됨)

숫자는 로그와 맞아요(아래 대조 22줄, 어긋남 0). C-H3 표현도 0건이에요. R01 논증도 맞아요. 걸리는 것은 셋이에요.

1. 요약문이 rc1 시험을 "0.1.0 판"이라고 불러요. 최종 0.1.0(= rc5)을 Preview에서 돌린 것처럼 읽혀요.
2. 영문 README의 한계에 "3군 비교의 call-guard는 0.1.0 이전 판", "33줄 일지와 갈린 칸은 하나", "CI가 call-guard를 안 돌림"이 없어요. 영어만 읽는 심사자는 이 셋을 못 봐요.
3. #807 댓글 초안이 "증명 전에 거래 번호를 적는다"고 적었어요. 사실과 다르고, 3군 시험이 찾은 핵심(번호는 제출 직전에 적는다)과 어긋나요.

셋 다 반영하면 2회차는 고친 줄만 대조하고 채택으로 닫아요. 권장은 반영하지 않아도 채택을 막지 않아요. 남기면 "알려진 한계"로 둬요.

## 필수

### 필수 1. 시험한 판 이름을 실제대로 (`docs/SUBMISSION.md`, `README.md`)

`cd83ca5`의 `package.json`은 `0.1.0-rc1`이에요(실행: `git show cd83ca5:packages/call-guard/package.json`). 지금은 `0.1.0`이 고정된 최종 판 이름이라 "0.1.0 판(cd83ca5)"은 최종 판을 Preview에서 돌렸다는 뜻이 돼요. 최종 코드(rc5)는 Preview에서 다시 돌리지 않았어요(F5 C-V3: `decide.ts`·`indexer.ts` 차이 0줄이라 rc4 결과로 덮는다고 판단).

| 위치 | 지금 | 고칠 글 |
|---|---|---|
| `docs/SUBMISSION.md:23` | `0.1.0 판(cd83ca5) Preview:` | `0.1.0-rc1(cd83ca5) Preview:` |
| `docs/SUBMISSION.md:73` | `0.1.0 build (cd83ca5) on Preview:` | `0.1.0-rc1 build (cd83ca5) on Preview:` |
| `docs/SUBMISSION.md:37` | `0.1.0 판 끊김 13회·rc4 끊김 12회 모두 0` | `rc1 끊김 13회·rc4 끊김 12회 모두 0. 최종 0.1.0(= rc5)은 Preview에서 다시 돌리지 않았어요(판정·인덱서 조회 코드가 rc4와 같음, docs/FABLE-REVIEW-F5.md C-V3)` |
| `docs/SUBMISSION.md:87` | `0 in 13 cuts (0.1.0 build) and 12 cuts (rc4)` | `0 in 13 cuts (rc1) and 12 cuts (rc4). The final 0.1.0 code (= rc5) was not re-run on Preview; its decision and indexer-query code is identical to rc4 (docs/FABLE-REVIEW-F5.md, C-V3)` |
| `docs/SUBMISSION.md:116` | `0.1.0 재시험 13/13 일치(stored 11, dropped 2)` | `0.1.0-rc1 재시험: 끊긴 13회 모두 맞게 정리(stored 11, dropped 2), 15/15 일치` |
| `docs/SUBMISSION.md:42` (한계 3 끝에 붙임) | — | `Preview 끊김 시험은 rc1과 rc4로 했고, 최종 0.1.0(= rc5)은 Preview에서 다시 돌리지 않았어요.` |
| `docs/SUBMISSION.md:92` (limit 3 끝에 붙임) | — | `The Preview interruption runs used rc1 and rc4; the final 0.1.0 code (= rc5) was not re-run on Preview.` |
| `docs/SUBMISSION.md:28` | `브라우저(Chromium) + devnet: … 11/11` | 끝에 `(0.1.0-rc1, 61ff2ce)` |
| `docs/SUBMISSION.md:78` | `Browser (Chromium) + devnet, … 11/11` | 끝에 `(0.1.0-rc1, 61ff2ce)` |
| `docs/SUBMISSION.md:30` | `두 프로세스 3경우×50회×씨앗 7개 모두 50/50` / 근거 `twoproc-F5.txt` | `두 프로세스 3경우×50회 모두 50/50(0.1.0 코드에서 씨앗 1개, 앞선 판까지 합쳐 씨앗 7개)` / 근거 `twoproc-F5.txt`와 앞선 `twoproc-*.txt` |
| `docs/SUBMISSION.md:80` | `two processes 3 cases × 50 rounds × 7 seeds, all 50/50` | `two processes 3 cases × 50 rounds, all 50/50 (1 seed on the 0.1.0 code, 7 seeds counting earlier builds)` / source `twoproc-F5.txt` and earlier `twoproc-*.txt` |
| `README.md:363` | `0.1.0 판(cd83ca5) 재시험:` | `0.1.0-rc1(cd83ca5) 재시험:` |

근거: `test/logs/browser-devnet-F.txt:1-2`("call-guard 0.1.0-rc1 … HEAD 61ff2ce"), `twoproc-F5.txt`에는 씨앗이 144789 하나예요(실행: `grep -c "summary (seed"`). `test/logs/v010/RESULT.md` 제목의 "0.1.0 (cd83ca5)"은 시험 기록이라 그대로 두고, 인용하는 쪽에서 바로잡아요.

### 필수 2. 영문 README 한계에 빠진 셋 (`README.en.md`, `README.md`, `docs/SUBMISSION.md`)

`README.en.md:201` 아래에 두 항목을 넣어요.

```
11. **The comparison with hand-written journals is thin.** A 33-line journal that knows the key trick (record the transaction id right before submitting) matched call-guard in every reproduced cell but one, a transaction that never reached the node, with 1–4 runs per cell. The journals were written by models in a developer role, and the call-guard arm was a pre-0.1.0 build (0.0.2 plus an indexer timeout), not 0.1.0.
12. **CI does not run call-guard's tests** (the repository's only workflow is `ci-proof-kit.yml`). Every result here was run by hand; logs are in `test/logs/`. The Preview interruption runs used rc1 and rc4; the final 0.1.0 code (= rc5) was not re-run on Preview.
```

같이 고칠 곳:
- `docs/SUBMISSION.md:95`: `README.en.md has a 10-item summary` → `README.en.md has a 12-item summary`.
- `README.md:351` 같은 줄 끝에 붙임(줄 번호가 안 밀려요): `CI는 call-guard 시험을 돌리지 않아요(`.github/workflows/`에 `ci-proof-kit.yml`만 있음). 아래는 모두 손으로 돌린 결과예요.`
- `docs/CRITERIA-EVIDENCE.md` C-H1 표: README.en의 `:203` 이후 줄 번호가 2씩 밀리니 옮기고, 새 11·12 항목 줄을 더해요(근거 `3arm-RESULT.md:15, :25, :33, :37, :39`, `.github/workflows/` 목록).

근거: 한국어 README와 README.en 어디에도 CI 이야기가 없어요(실행: `grep -n "CI\b\|workflows" README.md README.en.md` 0건). README.en `:227` 줄은 C가 나머지 칸에서 call-guard와 같았다는 것과 call-guard 쪽 판을 적지 않아요.

### 필수 3. #807 댓글 본문의 사실 두 곳 (`docs/outbound/807-comment.md`)

`:19`의 둘째·셋째 문장을 아래로 바꿔요.

- 지금: `It writes a journal entry (the pending tx id plus the next private state, encrypted at rest) before proving, and on the next start it asks the indexer about each pending id and decides: store the new state, keep waiting, or drop it. It never drops an entry on a timeout or an indexer error; it drops only on an explicit empty answer read at a chain time past the transaction's TTL.`
- 고칠 글: `It writes the next private state to a journal (encrypted at rest) before proving, and adds the transaction id and TTL right before handing the transaction over for submission. On the next start it asks the indexer about each pending id and decides: store the new state, keep waiting, or drop it. An entry whose transaction was handed over is never dropped on a timeout or an indexer error; it is dropped only when chain time is past the transaction's TTL plus a margin and the indexer shows no successful transaction for it. An entry that never got as far as hand-over is dropped directly.`

이유: 거래 번호는 증명 전에는 없어요. call-guard는 제출 직전에 적어요(`README.en.md:17`, `docs/SUBMISSION.md:66`). 3군 시험에서 A·B가 진 이유가 바로 이 시점이라(`3arm-RESULT.md:22`), SDK 담당자에게 가는 글에서 틀리면 안 돼요. 버리는 조건도 "TTL"이 아니라 "TTL + 여유"이고(`README.en.md:174`), 제출 전에 끊긴 항목은 체인에 묻지 않고 버려요(`try-variants-en-0.1.0.txt:7`).

`:36` 아래 점검 줄 하나 추가: `- [ ] 본문의 [링크]를 실제 주소로 바꾸거나 지움(자리 표시가 남은 채 보내지 않음)`.

## 권장 (채택을 막지 않음)

1. **요약문 영어의 내부 용어.** `docs/SUBMISSION.md:63`의 `under the 12/20 R01 reading that is not a disqualifier`는 심사자가 모르는 말이에요. `; that does not weaken the argument, because the test is whether the value disappears on chains without the mechanism`으로 바꾸면 돼요. 제목 `(R01)`도 영어 쪽은 빼도 돼요.
2. **영상 자막 한 줄.** 오른쪽 자막 "the tab dies at the same moment"와 달리 화면에서는 왼쪽이 34.0초, 오른쪽이 51.3초에 죽어요(`demo-run-0.1.0.txt:36, :39`, 프레임 36·48초에서 봄). 같은 "단계"에서 끊은 것이지 같은 시각이 아니에요. 다시 녹화할 일이 생기면 `demo/run.ts:179`를 `Right: call-guard. Same vote, the tab dies at the same step (right after submit).`로 바꿔요. 이것 때문에 다시 녹화하지는 않아요.
3. **영상에 한계가 안 보여요.** 숫자 장면 8줄은 표·로그와 같지만(봄), "0.1.0 이전 판", "최종 집계 찬3 반1", "제출 → 저장 약 1초"는 한국어로만 나오고, Lace 미시험·일부러 끊은 시험이라는 말이 화면에 없어요. 화면 패널 이름도 한국어예요. 다시 녹화하지 말고, 영상을 내는 자리(`docs/SUBMISSION.md:52, :102`와 제출 메시지)에 한 줄 붙여요: `Recorded on a local devnet with a test wallet daemon (not Lace); deliberate cuts; captions only, no audio; page labels are in Korean.`
4. **TTL+60초와 기본값 120초.** `docs/SUBMISSION.md:26, :76`, `docs/DEMO.md:55`의 "TTL+60초"는 3군에 쓴 0.0.2의 여유예요. README.en은 기본 120초라고 적어 서로 다르게 보여요. 괄호로 `(3군 시험 판의 여유 60초; 0.1.0 기본값은 120초)` / `(60 s margin in the build used for this test; 0.1.0 defaults to 120 s)`를 붙여요.
5. **npm 꾸러미에 내부 문서가 들어가요.** `files`의 `docs/*.md` 때문에 `FABLE-REVIEW-*.md`, `WORK-TRACKS.md`, `CODEX-ASTRA-TRIAGE.md`, `CRITERIA-EVIDENCE.md`가 꾸러미에 실려요(`pack-0.1.0.txt`, 59개). 이 검토 파일을 커밋하면 60개가 돼서 점검표 `:5`, `:30`의 "59개"와 `pack-0.1.0.txt`가 어긋나요. 점검표 1절에 `- [ ] files를 사용자 문서(INVARIANTS, JOURNAL-FORMAT, WHEN-NOT)로 좁힐지 결정`을 넣고, 커밋 뒤 `npm pack --dry-run`을 다시 적어요.
6. **DEMO 대본의 낡은 글.** `docs/DEMO.md:36`의 "값은 T13이 채운 뒤 내레이션도 그 값으로 읽어요"는 이미 채웠으니 지워요. 3절 시각은 예상이고 실제는 끊음 0:34·0:51, 다시 열기 1:03, 장면 3 시작 1:13, 숫자 1:40이에요(`demo-run-0.1.0.txt:36-63`). 표 아래에 실제 시각 한 줄을 적으면 영상과 맞아요.
7. **영어 문장 다듬기.** `README.en.md:5` "the Korean [README.md](README.md) (Korean)"와 `:203` "The Korean README (Korean)"는 "(Korean)"이 겹쳐요. 하나씩 지워요.
8. **링크.** `docs/SUBMISSION.md:51, :101`은 작업 가지 주소예요. 5번(PR 병합) 뒤 main 주소로 바꿔요. 영상은 "프로젝트 파일"이라 밖에서 못 열어요. 7번에서 공개 주소를 넣어요.
9. **`3arm-RESULT.md:5`의 "참고 구현".** 시험 기록 사본이라 고치지 않아도 되지만, 제출 문서로 옮겨 적을 때는 지금처럼 그 말을 빼요(SUBMISSION `:43`은 이미 뺐어요).

## 본 것과 결과

### 숫자와 로그 (C-H1 표에서 22줄, 어긋남 0)

| 문서 위치 | 숫자 | 확인 |
|---|---|---|
| README.en:13, SUBMISSION:21·71, 807-comment:17 | 21.5초(18.5~22.3), 0.4초, 5회 | 실행: `preview-run2.txt` #9·#11·#23·#24·#29의 `saved−bal` = 22251, 21593, 19465, 18460, 21515 → 중앙값 21515ms. `saved−sub` = 399, 412, 396, 457, 407 → 407ms |
| 807-comment:17 | 7/7, 5/5 | 실행: 같은 로그 `LOST` 7줄 + 네트워크 5줄 |
| SUBMISSION:22·72, README.en:226, DEMO:53 | 12/12, 13/13, 잘못 저장 0 | 읽음: `preview-RESULT.md:4, :25-32` |
| SUBMISSION:23·73 | 끊김 13, stored 11·dropped 2, 15/15 | 읽음: `v010/RESULT.md:4, :15-16` (판 이름은 필수 1) |
| SUBMISSION:24·74, DEMO:56, README.en:226 | 끊김 12, stored 10·dropped 2, 15/15 | 읽음: `v010/RESULT-rc4.md:4, :15-16` |
| SUBMISSION:25·75, DEMO:54, README.en:227 | 12/12 대 7/7 | 읽음: `3arm-RESULT.md:19` |
| SUBMISSION:26·76, DEMO:55 | 33줄, 2/2, 7분 넘게, TTL+60초, 3~4분 | 읽음: `3arm-RESULT.md:15, :25` |
| SUBMISSION:27·77, README.en:225 | 5/5, 잃음 0·잘못 저장 0 | 읽음: `devnet-F5.txt:24-35` |
| SUBMISSION:28·78, README.en:224 | 11/11, 찬3 반1 | 읽음: `browser-devnet-F.txt:10-21` |
| DEMO:49-51 | 11/11, 0.01–0.02초, 23.1–24.9초, 약 1초 | 읽음: `browser-devnet-B4.txt:37, :51, :53` |
| SUBMISSION:29·79, README.en:165 | +15/−3, `package.json` +1 | 읽음: `adopt-diff-F.txt:22-23` |
| SUBMISSION:30·80, README.en:218, DEMO:52 | ok 139, not ok 0 | 읽음: `npm-test-0.1.0.txt:2` |
| README.en:218 | 모델 30000 | 읽음: `npm-test-F5.txt:153` |
| SUBMISSION:30·80, README.en:219 | 12/12, 덤 21/21 | 읽음: `mutants-F5.txt:105-106` |
| SUBMISSION:30·80, README.en:220 | 3경우 50/50, 씨앗 7개 | 실행: F5 로그는 씨앗 1개, 7개는 여러 판 합계(필수 1) |
| README.en:221 | 8/8 | 읽음: `browser-B3-F5.txt:11` |
| README.en:222 | 평문 0건, 대조군 찾힘 | 읽음: `browser-plaintext-F5.txt:27-29` |
| README.en:223 | Preview 8/8, devnet 8/8, 100회 | 읽음: `indexer-live-F5.txt:21-24`, `indexer-live-devnet-F5.txt:26` |
| README.en:112-117, :126-128 | block 1·votes 1, `dropped`·`pending`·`offline` 글자 | 읽음: `try-variants-en-0.1.0.txt:3-31` |
| DEMO:4 | 122.4초, 영상 123.5초, 8줄 | 실행: `ffprobe` 123.466667초. 읽음: `demo-run-0.1.0.txt:3, :65` |
| DEMO:97 | 32.6초 → 179.2초 | 읽음: `demo-run-0.1.0.txt:6, :30` |
| npm-publish-checklist:5 | 파일 59개, 194.9 kB·573.2 kB, `private: true`, Apache-2.0 | 읽음: `pack-0.1.0.txt`, `package.json:3-7` |

### 과장 표현 (C-H3)

`reference implementation`, `production`, `Midnight-only`, `unique to Midnight`, `Midnight만의`, `참조 구현`, "제출 뒤 21.5초" 꼴을 README.en·README·SUBMISSION·DEMO·outbound·`demo/*.ts`에서 찾았어요(실행). 걸린 곳은 `807-comment.md:8`의 "쓰지 않는 말" 목록뿐이에요. 21.5초는 모든 문서가 "지갑에 넘긴 뒤 → 저장"으로 적고 0.4초와 "노드 접수 시각 미기록"을 같이 적어요. 영상 자막의 "right after submit"은 끊는 시점 설명이라 해당하지 않아요.

### 한계가 보이는지

| 한계 | SUBMISSION (한·영) | README.md | README.en |
|---|---|---|---|
| 사람이 겪은 기록 0건 | 한계 1 | 한계 1 | 1 |
| 빈도 모름 | 한계 2 | 한계 1 | 1 |
| Lace 미시험 | 한계 3 | 한계 2 | 2 |
| 33줄 일지와 한 칸 차이 | 한계 4 | 비교 절 | **없음 → 필수 2** |
| 3군은 0.1.0 이전 판 | 한계 4 | 비교 절(굵게) | **없음 → 필수 2** |
| CI가 안 돌림 | 한계 5 | **없음 → 필수 2** | **없음 → 필수 2** |
| 최종 판은 Preview 미재실행 | **없음 → 필수 1** | 시험 표 괄호 | **없음 → 필수 2** |

### R01 논증

맞아요. 메커니즘을 이름으로 댔어요: Compact witness의 비공개 상태가 기기에만 있음, midnight-js가 `watchForTxData` 뒤에 `privateStateProvider.set`을 부름. Ethereum·Solana(상태가 전부 체인에 있음), Cardano(datum이 공개이고 만든 쪽이 제출 전에 앎)에서 가치가 사라진다는 설명도 맞아요. Miden은 숨기지 않고 적었고 "Midnight에만 있는 문제"라고 하지 않아요. 공식 문구 인용도 확인했어요: "Private state updates are NOT stored"는 설치된 `midnight-js-contracts` 6.0.0의 `dist/index.d.ts:1207`에 있고, "recovering the local state is a manual job"은 midnight-js main `0651bb3`의 `docs/guides/submitting-transactions-and-handling-failure.md:69`에 있어요(읽음).

### 영상 (프레임 8장을 봄: 3, 36, 48, 58, 68, 75, 96, 105초)

- h264 1920×1080, 123.5초, 소리 없음. 자막은 영어(흰색) + 한국어(노란색)이고 영어 문장에 틀린 곳은 없어요.
- 장면 1: 왼쪽 다시 연 뒤 `initial vote=null`, "Already committed this round". 장면 2: 오른쪽 `stored — landed in block 3131`, 내 표 `committed vote=true`, 일지 비어 있음. 장면 3: `dropped — never handed to the node`. 로그(`demo-run-0.1.0.txt:46, :50, :63`)와 같아요.
- 숫자 장면: 8줄이 잘리지 않고 다 보이고 값이 `docs/DEMO.md:49-56`과 같아요. 마우스 화살표가 6째 줄 글자에 살짝 겹쳐요.
- 걸리는 점은 권장 2·3이에요.

### 밖으로 나갈 초안

- `807-comment.md`: 사용자·조직 이름 없음, 과장 없음, "0.1.0, npm 미공개"라고 적음, 공식이 맡으면 그쪽을 쓰라고 적음. 숫자는 위 표에서 확인. **필수 3을 고치기 전에는 보내면 안 돼요.** 고친 뒤에는 승인만 있으면 보낼 수 있어요.
- `npm-publish-checklist.md`: 승인 없이 하는 단계가 없고 `private: true`를 지우는 일을 마지막 커밋으로 떼어 놨어요. 안전해요. 권장 5만 있어요.
- `807-check.md`: 12/20 15:30Z 재확인까지 읽기만 했다고 적었고, "Read more"로 접힌 릴리스 노트는 못 봤다고 스스로 적었어요. 보내기 직전에 다시 보는 줄이 점검표에 있어요. 고칠 것 없어요.

## 하지 않은 것

- 시험은 다시 돌리지 않았어요. 로그 줄을 열어 숫자만 맞췄어요.
- 영상은 프레임 8장만 봤어요. 전 구간을 이어서 보지는 않았어요.
- #807 페이지와 npm은 다시 조회하지 않았어요(읽기 기록 `807-check.md`를 믿음).
- `README.md`의 "쓰는 법"·"결과 9종"·불변 조건 남은 틈 목록, `DESIGN.md`, `INVARIANTS.md`는 이번 범위가 아니에요(F~F5에서 봄).

---

# 2회차 (마지막 회차)

- 검토자: Fable(독립 검토). 2026-12-20.
- 본 커밋: `e77680c`. 본 범위는 `git diff bca0c0e e77680c`뿐이에요(10개 파일). `src/`는 이 구간에서 바뀌지 않았어요.
- 이 절만 덧붙였고 다른 파일은 고치지 않았어요. 커밋도 하지 않았어요.

## 결론: 채택 (필수 0개)

1회차 필수 3개가 모두 맞게 반영됐어요. 고친 글에서 새 오류나 과장은 찾지 못했어요. 아래 권장 4개는 채택을 막지 않아요.

## 필수 3개 확인

| 필수 | 결과 | 확인한 것 |
|---|---|---|
| 1. 판 이름 | 반영됨 | 실행: `git show cd83ca5:…/package.json`과 `61ff2ce`는 `0.1.0-rc1`, `97965a6`은 `0.1.0-rc4`. `SUBMISSION.md:23, :28, :30, :37, :42, :73, :78, :80, :87, :92, :116`, `README.md:363`이 1회차 표의 글과 같아요. "0.1.0 판", "0.1.0 build", "0.1.0 재시험"은 제출 문서에 0건이에요(실행: grep). `browser-devnet-F.txt:1-2`가 "0.1.0-rc1 … HEAD 61ff2ce"예요 |
| 2. 영문 README 한계 | 반영됨 | `README.en.md:202-203`에 11·12가 들어갔어요. 근거 대조: `3arm-RESULT.md:15`(C 2/2 막힘), `:25`(33줄), `:33`(0.0.2 + 조회 시간 제한), `:37`(칸당 1~4회), `:39`(모델이 개발자 역할). `.github/workflows/`에는 `ci-proof-kit.yml` 하나예요(실행: `ls`). `README.md:351`에 CI 문장, `SUBMISSION.md:95`는 "12-item"이에요 |
| 3. #807 댓글 | 반영됨 | `807-comment.md:19`를 `src/guard.ts`·`src/core/decide.ts`와 맞췄어요. 다음 상태는 증명 전에 적어요(`guard.ts:295`, 그 뒤 `:328`의 `submitTxAsync`가 증명·제출). 거래 번호와 TTL은 지갑에 넘기기 직전에 적어요(`guard.ts:316`, 넘기는 호출은 `:319`). 조회 실패는 `offline`으로 두고 지우지 않아요(`decide.ts`의 `!o.chain.ok`). 넘긴 항목을 버리는 길은 체인 시간이 TTL + 여유를 넘고, 번호가 없거나 `FailEntirely`일 때뿐이에요(기본 설정). `FailFallible`은 버리지 않아요. 넘기기 전 단계(`reserved`·`built`) 항목은 체인에 묻지 않고 버려요. 점검 줄 `[링크]`도 `:37`에 있어요 |

`SUBMISSION.md:37, :87`의 "판정·인덱서 조회 코드가 rc4와 같음"도 확인했어요: `git diff 97965a6 695617b --stat -- src`는 `guard.ts` 하나예요(실행).

## 꾸러미 `files` 변경

실행: `npm pack --dry-run --ignore-scripts --json`(작업 트리를 건드리지 않으려고 prepack 빌드는 건너뛰고 이미 있는 `dist/`를 썼어요).

- 파일 49개, 127,675 B, 풀면 387,530 B. `test/logs/pack-0.1.0.txt`(49개, 127.7 kB, 387.5 kB)와 같아요.
- `dist/` 밖 파일은 9개예요: `DESIGN.md`, `LICENSE`, `README.md`, `README.en.md`, `package.json`, `docs/DECISIONS.md`, `docs/INVARIANTS.md`, `docs/JOURNAL-FORMAT.md`, `docs/WHEN-NOT.md`.
- `FABLE-REVIEW*`, `docs/outbound`, `test/`, `src/`, `SUBMISSION`, `CRITERIA-EVIDENCE`, `WORK-TRACKS`, `CODEX-ASTRA-TRIAGE`는 0개예요. 이 검토 파일도 실리지 않아요.
- `main`, `types`, `bin`, `exports` 4개 경로가 모두 꾸러미 안에 있어요. 쓰는 사람에게 깨지는 것은 없어요.
- 실린 문서의 상대 링크 중 꾸러미 안에서 안 열리는 것은 `DESIGN.md:107` → `docs/CRITERIA-EVIDENCE.md` 하나예요. 점검표가 이미 적어 뒀어요. README 변경 기록과 DESIGN이 `docs/FABLE-REVIEW-F4.md` 같은 이름을 글자로만 부르는 곳이 있지만 링크가 아니에요.

## C-H1 표 (바뀐 줄 골라 봄, 어긋남 0)

- `README.en.md` 줄 번호 옮김: `:202`, `:203`, `:205`, `:222`, `:228`이 표의 내용과 같은 줄이에요.
- `docs/DEMO.md:44` 줄의 근거 `src/guard.ts:134`는 `opts.ttlMarginMs ?? 120_000`이에요.
- `docs/DEMO.md:24` 줄의 시각: `demo-run-0.1.0.txt:36`(34.0초), `:39`(51.3초), `:43`(63.2초), `:51`(73.5초), `:64`(100.3초).
- `SUBMISSION.md:30, :80` 줄의 씨앗: `twoproc-F5.txt`는 144789 하나예요. 7개는 `twoproc-fixed`, `-fixed2`, `-F`, `-F2`, `-F3`, `-F4`, `-F5`의 서로 다른 씨앗 7개이고 모두 3경우 50/50이에요(실행).
- C-U1 줄 "59 − 내부 문서 10개 = 49": 뺀 10개 이름이 `pack-0.1.0.txt` 머리 줄과 같아요.

## 남은 메모 세 개에 대한 판단

1. **`SUBMISSION.md:13` "12/20 R01 해석상 탈락 사유가 아니에요".** 받아들일 수 있어요. 사실을 틀리게 전하지 않고, 한국어 쪽은 바로 윗줄 제목에 "(R01)"이 있어요. 다만 읽는 사람이 확인할 수 없는 내부 판단을 근거로 대는 글이라 영어 쪽처럼 바꾸면 더 좋아요(권장 2).
2. **`README.en.md:222` "× 7 seeds".** 받아들일 수 있어요. 씨앗 7개 모두 50/50은 사실이고 근거 칸이 "`twoproc-F5.txt` and earlier"라 여러 판의 합계임이 보여요. 그래도 `SUBMISSION.md:80`과 글이 달라서 한 줄 맞추기를 권해요(권장 1).
3. **`SUBMISSION.md:63` "not as a problem unique to Midnight".** 받아들일 수 있어요. 과장을 부정하는 문장이고 Miden 이야기와 맞아요. C-H3이 막는 것은 그 말을 주장으로 쓰는 것이에요. 정정: 1회차에서 "`unique to Midnight`이 걸린 곳은 `807-comment.md:8`뿐"이라고 적었는데, 이 줄도 걸려요(부정문이라 해당 없음).

## 권장 (채택을 막지 않음)

1. `README.en.md:222` 결과 칸을 `3 cases × 50 rounds, all 50/50 on each of 7 seeds (1 seed on the final code, 6 on earlier builds): landed-state overwrite 0, landed tx dropped 0`으로. 줄 수가 안 바뀌어요.
2. `SUBMISSION.md:13`의 "같은 구조를 가진 Miden 같은 체인에서 유지되는 것은 12/20 R01 해석상 탈락 사유가 아니에요."를 `같은 구조를 가진 Miden 같은 체인에서는 틈이 그대로 있어요. 그래도 논증은 약해지지 않아요. 기준은 이 메커니즘이 없는 체인에서 가치가 사라지느냐예요.`로.
3. `807-comment.md:19`를 보내기 전에 두 곳을 더 정확히(1회차에 제가 준 글의 틈이에요). `it is dropped only when` → `by default it is dropped only when`(선택 사항 `fastDrop`은 `FailEntirely`를 TTL 전에 버려요, `decide.ts`). 마지막 문장 → `An entry that has no transaction id yet (the call stopped before the hand-over step) is dropped without asking the chain, once the process that wrote it is gone.`(번호를 적은 뒤 넘기기 전에 죽은 `submitting` 항목은 체인에 묻고, 주인이 살아 있으면 `busy`로 둬요.) 지금 글도 더 조심하는 쪽으로만 어긋나서 보내는 것을 막지는 않아요.
4. `docs/DEMO.md:33`의 내레이션은 "같은 단계"로 고쳤지만 녹화된 영상 자막은 "같은 순간"(`demo/run.ts:179`) 그대로예요. `DEMO.md:4`와 `SUBMISSION.md:52, :102`의 영어 메모가 이 차이를 밝혀서 그대로 둬도 돼요. 1회차 권장 8(가지 주소 링크, 영상 공개 주소)은 PR 병합 뒤에 할 일로 남아 있어요.

## 하지 않은 것

- 시험과 prepack 빌드는 돌리지 않았어요. `dist/`는 이미 있던 것을 썼어요.
- 영상은 다시 보지 않았어요. #807 페이지와 npm도 다시 조회하지 않았어요.
- `git diff bca0c0e e77680c` 밖의 글은 다시 읽지 않았어요.
