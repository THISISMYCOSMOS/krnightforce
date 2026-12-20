# Astra 검토 분류 (call-guard 0.1.0-rc3 기준)

작성: Fable(검토자), 2026-12-20. 대상: `krkrk` main `de3d831`의 `ASTRA-REVIEW.md`(GPT-6.3 Astra, rc1 `c2d43ca` 기준).
대조한 코드: `218f608`(0.1.0-rc3). 이 문서는 조언이고, 저장소의 다른 파일은 고치지 않았어요.

## 결론

- **뒤집는 조건에 해당하는 지적은 없어요.** 주제는 그대로예요.
- Astra의 사실 지적은 대부분 맞아요. 그중 절반은 rc3에서 이미 닫혔어요.
- **새로 확인한 결함 1개**: 계정을 바꾸면 다른 계정의 후보 상태를 저장할 수 있어요(Astra의 "계정 전환" 지적에서 나옴, 아래 A11). 고쳐야 해요.
- 문서 수정 2개가 필수예요: 21초 구간의 이름(A2), FailFallible에서 `resolve('store')`가 뜻하는 것(A9).

## 뒤집는 조건 대조

| 조건 | 해당 | 근거 |
|---|---|---|
| 1. #807 병합 또는 공식 복구 출시 | 해당 없음 | Astra 본문도 #807을 열린 이슈로 다뤄요. 저장소 기록은 `docs/outbound/807-check.md`(12/20, 열림·연결 PR 없음). 이번에 직접 다시 보지는 못했어요(이 세션은 GitHub API가 막힘) |
| 2. 20~30줄 직접 일지가 재현한 칸 전부에서 같음 | 해당 없음 | Astra는 "미측정"이라 했지만 rc3에는 3군 시험이 있어요. A·B는 12/12 분실, 33줄 C는 "노드에 안 간 거래" 칸에서 2/2 막힘(`test/logs/3arm-RESULT.md:9-19`). 여유는 얇아요: C와의 차이는 한 칸이고 call-guard 군은 0.1.0 이전 판이었어요 |
| 3. 고친 뒤에도 공개망에서 올바른 상태를 덮어쓰거나 살아 있는 거래를 실패로 봄 | 해당 없음 | `test/logs/v010/RESULT.md`(cd83ca5, 끊김 13회, 0건). A11 결함은 고치기 전에 가짜 SDK로 찾은 것이라 이 조건이 아니에요. 다만 조건이 "고친 뒤"이므로 최종 커밋에서 Preview를 한 번 더 돌려야 해요(수정 6) |

수요·저장소 개수·점수(R01~R09 표, 가중치)는 뒤집는 사유가 아니라서 분류만 하고 조치는 없어요.

## 지적별 분류

분류: (a) rc3에서 이미 고침 / (b) 맞고 아직 열림 / (c) 맞지만 범위·한계 / (d) 틀림.
"확인"은 이번에 직접 돌리거나 읽은 것, "추론"은 돌리지 않은 것이에요.

| # | Astra의 지적 (절) | 분류 | 근거 |
|---|---|---|---|
| A1 | 독립 주제 채택 보류, R01~R09 표와 가중치 (머리말, 4절) | 조치 없음 | 주제는 사용자가 정했고 점수는 뒤집는 사유가 아니에요 |
| A2 | 21.5초는 `bal`→`saved`이고 `sub`→`saved`는 0.4초. 노드 접수 시각이 없어 5초·30회 기준을 통과로 적기 어려움 (2절) | **(b) 문서** | 확인. 로그를 다시 세면 30행 = 끊김 25 + 무중단 5, 중앙값 21,515ms와 407ms로 Astra 숫자와 같아요. `test/rolling.ts:33-34`는 지갑 `/balance` 반환 때 `balanced`, `/submit` **반환** 때 `submitted`를 찍어요. `DESIGN.md:15`의 "보낸 뒤 저장까지"와 `docs/outbound/807-comment.md:16`의 "the wallet handed the transaction to the node"는 잰 것과 달라요 |
| A3 | 자연 발생률·피해 횟수 미측정. "포기하면 거의 확실히 잃는다"는 과해석 (2절) | (a) | 그 문장은 CLAUDE-REVIEW의 것이고 call-guard 문서에는 없어요. `README.md:292`(한계 1 "빈도는 몰라요"), `DESIGN.md:26,35-36` |
| A4 | 짧은 직접 일지와의 비교가 없음 (2절, 5절) | (a) | `test/logs/3arm-RESULT.md`, `README.md:354-383`, C-V1·C-V2. 남은 한계(칸당 1~4회, call-guard 군은 0.1.0 이전 판, 모델이 쓴 일지)는 README:371에 이미 있어요 |
| A5 | rc1의 `preview-run2.txt`는 옮겨온 같은 로그라 rc1 실행이 아님 (2절) | (a), 일부 열림 | `test/logs/v010/RESULT.md`가 cd83ca5로 새로 돌린 13회예요. cd83ca5 뒤로 `decide.ts`·`indexer.ts`는 그대로지만 `guard.ts`는 39줄 바뀌었고(확인, `git diff cd83ca5 218f608`), rc3로는 Preview를 돌리지 않았어요 → 수정 6 |
| A6 | 체크포인트가 없다고 `FailFallible` 일지를 자동 폐기하면 안 됨 (머리말, 3절) | (a) | rc3는 Claude 제안을 채택하지 않았어요. `src/core/decide.ts:67`(`undecidable`, action none), `src/guard.ts:416`(force discard도 착지면 거부), `docs/COMPLETION-CRITERIA.md` 5절, 시험 settle.unit "partial: undecidable". 실제 관측도 있어요: 체크포인트 없는 투표 계약에서 같은 인스턴스에 `voteCommit` 둘을 동시에 넣자 한쪽이 `FailFallible`이 됐고 일지는 보존됐어요(`test/logs/demo-run.txt:12-17`). "체크포인트 없으면 부분 성공 0회"라는 CLAUDE-REVIEW 5절의 예상과 어긋나는 사실이에요 |
| A7 | 체크포인트가 드물다는 근거(파일 수)는 앱 수·발생률이 아님 (3절) | 조치 없음 | call-guard 문서는 이 수치를 쓰지 않아요(`grep 체크포인트·checkpoint` 0건). 수요 논쟁이라 뒤집는 사유도 아니에요 |
| A8 | 판정 입력이 거래 ID·상태·높이뿐이라 목표 호출이 반영됐는지 구별 못 함 (3절) | **(c)** + 선택 (b) | 확인. `src/chain/indexer.ts:66`은 `transactionResult { status }`만 물어요. 지금 동작은 둘 다 보존이라 안전 쪽이에요. Preview 인덱서 스키마에는 `transactionResult.segments { id success }`와 `contractActions { address, entryPoint }`가 있어요(이번에 introspection으로 확인). 이걸로 #1488의 두 경우가 갈리는지는 추론이에요(안 돌림) |
| A9 | 중간 비공개 상태는 없음. `resolve('store')`는 전체 실행 후보를 쓰고, 어느 값이 맞는지·덮어써도 되는지는 앱 판단 (3절) | **(c) 문서** | 맞아요. `src/guard.ts:364-371`은 `FailFallible`에서도 `nextPrivateState`를 그대로 써요. `README.md:244,269`에는 개발자가 무엇을 보고 정하는지가 없어요 |
| A10 | 브라우저 근거가 번들 검사와 가짜 IndexedDB뿐 (3절, R07) | (a) | 실제 Chromium: 닫기·새로고침·크래시·SIGKILL·두 탭 6/6(`test/logs/browser-B3-F3.txt:4-10`), 실제 devnet 11/11(`browser-devnet-F.txt:10-21`), 프로필 평문 0건(`browser-plaintext-F3.txt:29`). 남은 것은 A11과 "복구 도중 다시 끊김"(수정 5) |
| A11 | 계정 전환 시 올바른 일지만 여는지 미확인 (3절) | **(b) 결함** | 확인, 아래 "A11 재현" |
| A12 | 외부 앱 두 곳에 적은 수정으로 붙는지 미확인 (R08) | (c) | 외부 앱은 투표 DApp 1종과 가상 사용자뿐이에요(`README.md:298-299`에 이미 한계로 있음). 뒤집는 사유 아님 |
| A13 | #1488 두 사례로 읽기 전용 판정을 비교하자 (5절) | 선택 (b) | 안 했어요. 5절 2번(정보 부족이면 후보 보존)은 이미 지켜요. 1번(구별)은 A8과 같이 다뤄요 → 수정 4 |
| A14 | rc1의 `resolve`·`offline`·`foreign`·항목 ID 삭제는 유지할 가치가 있음 (3절) | (a) | rc3에 그대로 있고 `resolve`는 저장 뒤 다시 읽어 확인해요(`src/guard.ts:352-373`, I5·I11) |

(d) 틀린 지적은 없어요. 낡은 것(A3·A4·A5·A10)은 (a)로 넣었어요.

## A11 재현 (계정 전환)

일지 키는 `keyOf(contractAddress, privateStateId)`뿐이고 계정이 없어요(`src/core/hash.ts:41`). midnight-js 6의 비공개 상태 저장소는 계정별이에요(`levelPrivateStateProvider`의 `accountId`, `dist/index.d.ts:105-115`). README 예시는 `new IndexedDbJournalStore('my-dapp', password)`로 계정을 나누지 않아요(`README.md:199`).

가짜 SDK로 돌린 결과(`/tmp/astra-triage/acct.ts`, rc3 `src/`를 그대로 씀):

| 두 계정의 시작 상태 | 계정 B의 `reconcile()` | 결과 |
|---|---|---|
| 같음(`{ votes: 0 }`처럼 정해진 초기값) | `stored: landed in block 1; saved` | **B 저장소에 A의 후보가 저장되고 A의 일지는 지워짐.** A는 상태를 영영 잃고 B는 틀린 상태를 가짐 |
| 다름(계정마다 난수 비밀) | `conflict` | 덮어쓰지는 않지만 B의 다음 호출이 막히고, B가 `resolve('drop')`을 하면 A의 후보가 사라짐 |

같은 일지 저장소를 두 계정이 쓸 때만 생겨요. 실제 지갑·공개망으로는 돌리지 않았어요.

## 고칠 순서

1. **계정 범위를 일지에 넣기 (A11, 필수, `src/`)**
   - `src/core/types.ts`: `JournalEntry.scope?: string`. `GuardOptions.scope?: string`(권장 값: `walletProvider.getCoinPublicKey()`, SDK의 `accountId`와 같은 값).
   - `src/guard.ts` `callTxLocked`: 항목에 `scope`를 적고, `scope`가 있으면 키에 섞어요(`scope\0contract\0psid`). 없으면 지금 키 그대로라 옛 일지와 호환돼요.
   - `src/core/decide.ts`: `EntryFacts`와 관측에 `scope`를 넣고, 다르면 `foreign`(action none)으로 5번 줄 옆에 둬요. `checkDecision`에도 같은 조건. `resolve()`는 거부해요.
   - 시험: settle.unit에 위 표의 두 경우(저장 안 함, 일지 남김, B 저장소 그대로), prop "다른 계정 ⇒ 저장·삭제 없음", model에 계정 전환 단계, 변이 1개(범위 검사 빼기), `test/browser/run.ts`에 같은 프로필 두 계정 1경우.
   - 문서: INVARIANTS 새 조건, DECISIONS 줄, JOURNAL-FORMAT 필드 16개, README "쓰는 법"과 결과 표.
   - 다시 돌릴 기준: A1, A2, A3, A5, R1, B1, B3, U1(`src/` 변경), D2, H1, A6(바뀐 부분 재검토).
   - `src/`를 지금 못 건드리면 최소한 README 전제에 "일지 저장소 이름·폴더를 계정마다 나눠요"와 한계 14, INVARIANTS I2 남은 틈을 넣어요(이때는 A2, H1, H2만 다시).
2. **21초 구간의 이름 바로잡기 (A2, 필수, 문서)**
   - `README.md:12,295`, `DESIGN.md:15`, `docs/outbound/807-comment.md:16`: "지갑에 넘긴 뒤(잔액 맞추기 끝) 저장까지 21.5초. 지갑 제출이 돌아온 뒤 저장까지는 0.4초. 노드 접수 시각은 기록하지 않음".
   - `DESIGN.md:15` 관문 칸: "넘음"만 두지 말고, 미리 정한 "제출→저장"을 "지갑에 넘긴 뒤→저장"으로 읽었다는 것과, 2차 30회 중 끊김은 25회(일반 SDK 12회 중 12회 분실)라 "끊김 30회+" 문구는 채우지 못했다는 것을 적어요. 3군 시험의 일반 SDK 8/8을 더하면 20회 중 20회예요.
   - `test/logs/preview-RESULT.md`는 지우지 말고 "정정"을 덧붙여요("기기를 떠난 뒤", "노드가 받고"는 잰 것이 아님).
   - 다시: C-H1, C-D1, C-H3.
3. **`FailFallible`에서 정하는 법 적기 (A8·A9, 필수, 문서)**
   - `README.md:244,269`, `DESIGN.md:72,77`, INVARIANTS I11 남은 틈: "call-guard는 거래 전체 상태만 봐요. 이 호출의 효과가 체인에 있는지는 알려 주지 않아요. `'store'`는 전체 실행을 가정한 후보를 저장하므로, 계약의 공개 상태에서 이 호출의 효과를 확인한 뒤에만 써요. 모르면 그대로 두세요."
   - README 비교표의 "부분 성공" 칸에 devnet 관측 1회(`demo-run.txt:12-17`)를 적어요. 원인은 따로 증명하지 않았다고 같이 적어요.
   - 다시: C-A2, C-D2, C-H1, C-H2.
4. **읽기 전용 구간 정보 (A8·A13, 권장, `src/`)**
   - `src/chain/indexer.ts:66` 질의에 `segments { id success }`와 `contractActions { address ... on ContractCall { entryPoint } }`를 더하고 `detail`에만 실어요. `decide`의 결과와 할 일은 바꾸지 않아요(자동 저장·폐기 없음).
   - devnet에서 데모 첫 시도와 같은 조건(같은 인스턴스 동시 `voteCommit`)으로 `FailFallible`을 만들어, 목표 호출이 반영된 경우와 아닌 경우가 갈리는지 `test/logs/`에 남겨요. 안 갈리면 Astra 5절 3번대로 설명에만 써요.
   - 수정 1과 한 커밋으로 묶어요. 추가로 다시: C-R2(질의 모양이 바뀜, Preview·devnet 7/7).
5. **복구 도중 다시 끊김 (A10, 권장, 시험)**: `test/browser/run.ts`에 "새로고침 → `reconcile` 도중 새로고침"을 3번 이은 경우. 최종 `stored`, 집계 1. C-B1 개수가 바뀌어요.
6. **최종 커밋에서 Preview 10회 이상 (A5, 마지막)**: `trials-v010.ts` 장치로 돌려 C-V3의 본 커밋을 최종 커밋으로 바꿔요. 제출이 12/22를 넘기면 C-O1도 다시 봐요.

## 확인하지 못한 것

- #1488 댓글, Compact #717, SDK PR #1748의 내용(GitHub API가 막힘). Astra 인용을 2차 자료로만 봤어요.
- A11은 가짜 SDK 재현이에요. 실제 Lace 계정 전환에서 DApp이 일지를 어떻게 여는지는 앱마다 달라요.
