# call-guard 0.1.0 완료 기준 증거 (T13 1부·2부, 2026-12-20)

기준 문서: [COMPLETION-CRITERIA.md](COMPLETION-CRITERIA.md) 1판(27개). 형식은 그 문서 3절이에요. 이 파일은 T13(조정자)만 고쳐요.

## 머리말

- **F:** `f227fd1`(1부의 `작업트리(f878a55+)`와 2부의 61ff2ce 변경을 담은 커밋; `src/`는 f878a55와 같음). 아래 표에서 `작업트리(f878a55+)`로 적힌 줄은 F와 같은 코드예요(옛 표시를 그대로 둠).
- **F2(Fable F 검토 반영, 커밋 `a292298`):** `a292298`은 F(`f227fd1`) 위의 커밋이에요(F2 로그는 이 커밋 직전의 같은 작업 트리에서 돌렸어요; `a292298`은 깨끗해요). 바뀐 것: `src/core/codec.ts`(`assertJournalable`·`JournalValueError`·`canonical`), `src/core/hash.ts`(열쇠 정렬 해시), `src/guard.ts`(I26 검사 4곳), `src/journal/file.ts`(`hold` 새로 적기, 파일 이름·키 대조), `src/index.ts`·`src/browser.ts`(내보내기), `package.json`(0.1.0-rc2, `npm test`에 `journalable.unit.ts`), 시험(`test/journalable.unit.ts` 새로, `hash.unit.ts`, `journal.unit.ts`, `invariants.prop.ts` I26 3개, `mutants.ts` X14·X15·M5 대체 패치, `twoproc.ts` 기본 로그 경로), 문서(INVARIANTS I26·확정 전제·`hold`, README 전제·한계 10–12·변경 기록, JOURNAL-FORMAT 값 범위, DESIGN 변경 기록), 새 로그 `test/logs/*-F2.txt`. `src/`가 바뀌어 "F에서 다시" 기준 A1·A3·A5·R1·B1·B3·U1을 이 작업 트리에서 다시 돌렸어요(본 커밋 `a292298`). C-A6(Fable 재검토)은 열린 채예요. C-U3는 가상 사용자 4(`test/logs/virtual-user-4.md`)로 바꿨어요(F 검토 필수 2: 가상 사용자 3은 call-guard가 이미 든 `test/vote.ts`를 받아서 근거에서 뺐어요).
- **F3(Fable F2 권장 반영, 0.1.0-rc3):** b010951 위의 커밋이에요(F3 로그는 이 커밋 직전의 같은 작업 트리에서 돌렸어요). 바뀐 것: `src/guard.ts`(`resolve('store')`가 방금 쓴 값의 `stateHash`와 비교, `withLock`이 `held()`를 넘기고 `callTx`가 `submitting` 직전에 확인), `src/journal/file.ts`(`holdStaleMs` 유한 양수 검사, 새로 적는 간격 `2**31-1`로 묶음, 빼앗긴 `hold` 표시 `lost()`, `refresh` 주석), `src/core/types.ts`(`HoldRelease`), `package.json`(0.1.0-rc3), 시험(`journalable.unit.ts` rc1 항목 1개, `journal.unit.ts` 3개, `mutants.ts` X16·X17), 문서(README 전제 한 줄·한계 10·13·남은 틈·변경 기록·시험 표, DESIGN 변경 기록·Q표, INVARIANTS I5·I18·I26, DEMO 숫자, COMPLETION-CRITERIA 4절, 이 파일), 새 로그 `test/logs/*-F3.txt`. `src/`가 바뀌어 A1·A3·A5·R1·B1·B3·U1을 F3 작업 트리에서 다시 돌렸어요. 판정 경로(`decide`, `settle`)와 일지 형식은 그대로예요.
- **기계:** Linux(클라우드 컨테이너), Node v22.23.5, npm 10.9.9, Playwright 1.63.0 / Chromium chromium-1243(Chrome for Testing 158.0.8127.88). devnet 쪽 기록의 도커 이미지: midnight-node 2.1.101 `sha256:0c1ad548…7b8a`, indexer-standalone 4.4.101 `sha256:119f35db…499d`, proof-server 9.0.2 `sha256:787ef99d…dc64`, compactc 0.37.0(`test/logs/devnet-0.1.0.txt` 머리말). 이번 1부는 devnet·도커를 쓰지 않았어요.
- **결과: 27개 중 27개 통과.** 미통과 0개. 본 커밋 0.1.0-rc3 커밋(부모 b010951)(앞선 판 `e843dad`, 0.1.0-rc2).
- **T13 2부(devnet):** HEAD 61ff2ce(깨끗함, `src/`는 f878a55와 같음)에서 C-R1, C-R2(devnet 쪽), C-B2, C-U1, C-U2, C-U3, C-D3를 닫았어요. 2부가 바꾼 것: 새 로그 `test/logs/devnet-F.txt`, `browser-devnet-F.txt`, `indexer-live-devnet.txt`, `adopt-diff-F.txt`, `demo-run.txt`; `demo/run.ts`(왼쪽 기기를 다른 계약 인스턴스로, 문구 2곳); README.md, DESIGN.md, docs/DEMO.md, docs/INVARIANTS.md:329, docs/DECISIONS.md·JOURNAL-FORMAT.md의 본 커밋 표시, 이 파일, COMPLETION-CRITERIA.md 4절. `src/`·다른 시험 장치는 그대로예요. 이 변경을 담은 커밋이 F가 돼요.
- 1부는 로컬 devnet을 다른 갈래(virtual-user-3)가 쓰는 중이라 건드리지 않았고, devnet 일은 2부가 했어요. 2부의 devnet은 1부 머리말의 이미지 해시와 같은 컨테이너예요(devnet-F.txt 머리말). 2부는 Preview에 거래를 보내지 않았고 묻지도 않았어요.

## 기준별 증거

| ID | 상태 | 본 커밋 | 돌린 명령 | 증거 (파일:줄, 또는 출력 인용 한두 줄) | 누가 |
|---|---|---|---|---|---|
| C-A1 | 통과 | 0.1.0-rc3 커밋(부모 b010951) | `npm test`; `FC_RUNS=30000 FC_ONLY=model node test/invariants.prop.ts` | `test/logs/npm-test-F3.txt:3` "ok 줄 126, not ok 줄 0, 종료 코드 0"(rc2의 122 + rc1 항목 `resolve` unit 1(:17) + `holdStaleMs`·빼앗긴 `hold`·`callTx` 보내지 않음 unit 3(:62-64); 줄지 않음). `:146` "ok model: 30000 random scenarios … invariants held after every step", exit=0(:148) | F3 서브에이전트(Opus) 12/20 |
| C-A2 | 통과 | 작업트리(f878a55+) | `grep -c "지켜지지 않음" docs/INVARIANTS.md` | 0. 대응표 `docs/INVARIANTS.md:294`("조건별 검사 대응표", I1–I26마다 검사 종류·시험 이름 또는 기계로 안 봄, 표 줄 300–325). 남은 틈은 README "한계"(README.md:289)와 "남은 틈, 전부" 목록(README.md:304 이후). 덧붙임: 옛 문장("인덱서 두 전제는 실제 인덱서로 시험하지 않음")은 2부에서 고쳐 지금은 INVARIANTS.md:350(Preview 7/7 `indexer-live.txt`, devnet 7/7 `indexer-live-devnet.txt`, 부하 분산기 복제본은 여전히 시험 안 함) | T13 12/20 |
| C-A3 | 통과 | 0.1.0-rc3 커밋(부모 b010951) | `node test/mutants.ts`(작업트리 복사) | `test/logs/mutants-F3.txt:95` "RESULT named (INVARIANTS.md, 12): 12/12 caught", `:96` "extra probes: 17/17 caught"(새 X16 `resolve('store')`를 `nextHash` 비교로 되돌림 → `journalable.unit.ts`가 잡음 `:89`, X17 제출 직전 `held()` 확인 뺌 → `journal.unit.ts`가 잡음 `:91`), 기준선 모두 통과(`:8`) | F3 서브에이전트 12/20 |
| C-A4 | 통과 | 작업트리(f878a55+) | `npm test` | 필수 1(두 요청 읽기) cb57545 → "indexer: time from R1, lookups+network from R2, head/hash checked, …"(npm-test-F.txt:112). 필수 2(오류·사건 평문) c55ff8f → "I25 66 events + 19 errors + reconcile/pending: no candidate-state bytes, …"(:92). 필수 3(망을 같은 요청에서, 캐시 안 함) cb57545 → 같은 :112 "genesis not cached", "other-net: foreign …"(:24). 필수 4(1010·FailEntirely 기본 대기) cb57545 → "1010 from a retrying wallet after the tx landed (default): stored, nothing lost"(:78), "FailEntirely before TTL: pending by default, dropped with fastDrop"(:28). 필수 5(resolve 다시 읽기, fsync) c55ff8f → "I5 resolve: a store that did not keep the written state -> InvariantError, …"(:39), "I3 file journal: … fsync …"(:52). 모두 `npm test` 안 | T13 12/20 |
| C-A5 | 통과 | 0.1.0-rc3 커밋(부모 b010951) | `LOG=test/logs/twoproc-F3.txt node test/twoproc/twoproc.ts` | `test/logs/twoproc-F3.txt:20-24` 씨앗 984668: 3경우 모두 "50/50 rounds clean", "RESULT: PASS (landed-state overwrite 0, live peer entry removed 0, landed tx dropped 0)". 앞선 씨앗 972223(twoproc-F2.txt)·250881·487072·487065도 50/50 | F3 서브에이전트 12/20 |
| C-A6 | 통과 | e843dad | Fable 독립 재검토(npm test ok 122, mutants 12/12+15/15, twoproc 50/50 직접 실행) | docs/FABLE-REVIEW-F2.md: "채택 (필수 0개)". 앞선 검토(docs/FABLE-REVIEW-F.md, f227fd1)의 보류·필수 2개는 닫힘. 권장 7개는 FABLE-REVIEW-F2.md에 | Fable 12/20 |
| C-R1 | 통과 | 0.1.0-rc3 커밋(부모 b010951) | `(cd <장치> && [CUT=…] node test/vote.ts …)` 장치 6개, devnet-F2.txt와 같은 순서·장치(`/tmp/f3/run-node.sh`, 기기 폴더만 바꿈), 씨앗 …01 | `test/logs/devnet-F3.txt:22-34` 결과 표: 5경우 5/5 PASS(일반 SDK 끊김 → 표 분실, 제출 뒤 끊김 → reconcile "stored — landed in block 1690; saved", 인덱서 끊김 → "stored — landed in block 1706", 보내기 전 끊김 → "dropped — never handed to the node" 뒤 다시 투표 stored(block 1754), 끊김 없음 정상(1768)). call-guard 쪽 잃음 0·잘못 저장 0, `conflict` 0. 최종 "ledger state=reveal yes=3 no=1"(:200), 끝난 뒤 doctor "nothing journaled" ×4(:207-216). 머리말에 이미지 해시(F2와 같은 컨테이너)와 `src/guard.ts` md5 `918b06ee…bc2`. 앞선 기록 devnet-F2.txt(a292298) | F3 서브에이전트 12/20 |
| C-R2 | 통과 | 61ff2ce | `node test/indexer-live.ts http://localhost:8088/api/v4/graphql` (Preview 쪽은 1부 기록) | 로컬 devnet: `test/logs/indexer-live-devnet.txt:27` "7/7 PASS"(P1 찾음, P2 명시적 `[]`, P3 100회 어긋남 0, P4 제네시스 읽힘). Preview: `test/logs/indexer-live.txt:20` "7/7 PASS". 두 망: devnet 제네시스 `9bfc84eb…cd9c` ≠ Preview `3c096de2…3796`(indexer-live-devnet.txt:30-33 "differ: PASS"). 읽기만 함(거래 보냄 0, Preview에는 이번에 묻지 않음) | T13 2부 12/20 |
| C-B1 | 통과 | 0.1.0-rc3 커밋(부모 b010951) | `PLAYWRIGHT_PATH=/opt/node-tools/node_modules/playwright/index.js node test/browser/run.ts` | `test/logs/browser-B3-F3.txt:10` "ok browser: 6 trials passed (Chromium chromium-1243)": 닫기·새로고침·렌더러 크래시·SIGKILL 모두 `stored`, 두 탭 "[busy] [stored:SucceedEntirely]", 다른 탭 호출 중 reconcile "busy" | F3 서브에이전트 12/20 |
| C-B2 | 통과 | 61ff2ce | `COMMIT_S=480 node test/browser-devnet/run.ts` | `test/logs/browser-devnet-F.txt:10` "Results (11/11 PASS, exit 0)": 렌더러 크래시·SIGKILL 뒤 다시 열면 `[voteCommit:submitted]`, 새 호출 busy, reconcile `stored`(block 564, 570), 증명 전 끊김 `dropped` 뒤 다시 투표 stored, 끊김 없음 정상, 공개 단계 집계 "yes=3 no=1"(대조군 표 분실). 조건의 (1)(2)(3) 3/3 | T13 2부 12/20 |
| C-B3 | 통과 | 0.1.0-rc3 커밋(부모 b010951) | `PLAYWRIGHT_PATH=… node test/browser/plaintext.ts` | `test/logs/browser-plaintext-F3.txt:29` "ok browser plaintext: guarded 0 hits in IndexedDB dump, storages and profile files; control found markers". 대조군(암호화 끔)은 페이지 덤프 3건·프로필 파일 9건 찾힘(`:27-28`) | F3 서브에이전트 12/20 |
| C-U1 | 통과 | 0.1.0-rc3 커밋(부모 b010951)의 작업 트리 꾸러미(`npm pack`, 0.1.0-rc3, 53개 파일, sha256 a42ece65…c2fe; 그 뒤 바뀐 것은 문서의 F3 숫자뿐) | 저장소 밖 `/tmp/f3/adopt/app`(adopt-diff-F.txt와 같은 기준 커밋 741256d의 투표 DApp, 일반 SDK)에 `npm install <tgz>`, 같은 vote.ts 변경(15/3); `SEED=…02 node vote.ts deploy / init 600 3000 / pk / add / commit yes / state` | `test/logs/adopt-F3.txt:90-111`: Node 진입점으로 끼운 호출 3회(initialize block 1681, addVoter 1693, voteCommit 1702) 모두 `SucceedEntirely`, local "committed vote=true", 일지 폴더에 salt만(0건, :107). 설치된 `dist/`에 저장소 경로 0. **브라우저 쪽은 F2·F3에서 다시 돌리지 않았어요**(같은 시각 Node 5경우 시험이 씨앗 …01 지갑을 써서): rc1 꾸러미로 돈 `adopt-diff-F.txt:122` 이후 11/11이 마지막 기록이에요 | F3 서브에이전트 12/20 |
| C-U2 | 통과 | 61ff2ce 꾸러미 | 저장소 밖 투표 DApp(일반 SDK)에 `git init` 기준 커밋 → 꾸러미 설치·끼움 → `git diff --stat` | `test/logs/adopt-diff-F.txt`: "package.json \| 1 +", "vote.ts \| 18 +++++++++++++++---", "2 files changed, 16 insertions(+), 3 deletions(-)"; numstat vote.ts 15/3(대기·충돌 처리 `PendingCallError`·`CallNotStoredError` 포함, 권장 ttl 줄 +1/−1 포함). README.md:189·:345를 이 값으로 고침(앞의 "추가 12줄, 삭제 1줄"은 ADOPT.md의 손으로 센 짧은 꼴이라 따로 적음) | T13 2부 12/20 |
| C-U3 | 통과 | 0.1.0-rc1 이름의 꾸러미(F2 이전 판: 가상 사용자가 README대로 빌드한 `proof-kit-call-guard-0.1.0-rc1.tgz`, `virtual-user-4.md` 12:02:41–48). a292298(rc2)에서 다시 하지 않았어요 | 가상 사용자(Sonnet, 새 맥락), README·꾸러미(tgz)·call-guard 없는 일반 SDK 투표 DApp(기준 커밋 741256d)만, 도움 0회 | `test/logs/virtual-user-4.md`: 차단(blocking) 없음, 도움 0회. `CUT=after-submit commit yes` → "tx handed to node 0073b57f… -> killing process" → 다시 실행 "reconcile: stored (landed in block 1057; saved)", 공개 단계 "ledger state=reveal yes=1 no=0"(표 집계). `git diff --stat` "2 files changed, 16 insertions(+), 2 deletions(-)"(끊는 시험 장치 1줄·`ttlSeconds` 1줄 포함). README 한계 8(README.md:298)을 이 결과로 바꿈. **가상 사용자 3은 근거에서 뺐어요**: `test/vote.ts`(call-guard 사용부가 이미 든 파일)를 받아서 "README만 보고"가 아니었어요(`docs/FABLE-REVIEW-F.md:44-45`, F 검토 필수 2). 대용 검증이고 사람 시험이 아님 | 가상 사용자 4(결과), 정리 12/20 |
| C-U4 | 통과 | 작업트리(f878a55+) | `node test/doctor.unit.ts` | `test/logs/doctor-F.txt`: 대기·다른 망·보낸 적 없음·못 읽음·빈 폴더·손상 항목마다 한 줄, `:10` "ok read-only: 14 paths in 4 journal folders unchanged (sha256, size, mode, mtime) after 13 doctor runs" | T13 12/20 |
| C-D1 | 통과 | 작업트리(f878a55+) | `grep -n "0\.0\.2\|37개\|미측정\|다음 판" README.md DESIGN.md`(변경 기록 절 밖) | 0건(README는 388행, DESIGN은 130행 "## 변경 기록" 아래에만 있음). README 절: 왜 / 설치 / 쓰는 법(Node·브라우저) / 결과 9종 / 한계 / 필요 없는 경우 / 시험 결과 | T13 12/20 |
| C-D2 | 통과 | 작업트리(f878a55+) | 필드 대조, 시험 이름 대조 | JOURNAL-FORMAT.md 표 15필드 = `src/core/types.ts` `JournalEntry` 15필드(circuitId … updatedAt, 1:1). DECISIONS.md 판정표 13줄 + G1–G10 줄마다 시험 이름이 있고, 인용한 이름이 모두 npm-test-F.txt의 `ok` 줄에 있음(자동 대조). WHEN-NOT.md에 두 경우와 예. 덧붙임: 두 문서의 "본 커밋 56c49a9" 표시는 2부에서 `61ff2ce`로 고침(JournalEntry 15필드가 JOURNAL-FORMAT.md 표에 모두 있음을 다시 확인) | T13 12/20 |
| C-D3 | 통과 | 61ff2ce + `demo/run.ts` 고침(`src/` 그대로) | `RECORD=demo/out/demo.mp4 xvfb-run -a -s "-screen 0 1920x1080x24" node demo/run.ts` | `test/logs/demo-run.txt`: 시도 2 "REC END 115.4 s (<= 130 s)", PASS SCENE 1·2·3, "OK — all scenes checked", exit 0. 녹화 1920x1080 h264 116.5초, 저장소 밖 `/mnt/project-files/call-guard-round2-2026-12-20/demo.mp4`(sha256 ad9596e9…da18, 커밋 안 함). 숫자 장면은 DEMO.md 4절 그대로(자리 표시 0). 정정: 시도 1은 SCENE 2 FAIL(좌우가 한 계약 인스턴스에서 동시에 voteCommit → 나중 착지한 call-guard 쪽 FailFallible, reconcile은 설계대로 `undecidable`). call-guard 버그가 아니라 데모 장치 문제로 보고 왼쪽을 다른 인스턴스로 옮김(demo-run.txt 위쪽, DEMO.md 2절) | T13 2부 12/20 |
| C-H1 | 통과 | 0.1.0-rc3 커밋(부모 b010951) | 아래 대조표 | 대조표 73줄(rc3에서 다시 셈: README 전제 한 줄·한계 13 추가로 README 줄 번호 +1~+3 밀린 것을 고침, F3 숫자 126·17/17·씨앗 5개·rc3·devnet-F3·adopt-F3로 바꿈, 새 숫자 줄 README:304·DESIGN:137·:139 추가) + C-V3 줄(README 시험 결과 표 Preview 행 ↔ test/logs/v010/RESULT.md: 끊김 13, stored 11, dropped 2, 잘못 저장·버림·덮어쓰기 0, 15/15 일치), 어긋남 0, README 자리 표시 0건 | F3 서브에이전트 12/20 |
| C-H2 | 통과 | 작업트리(f878a55+) | README 한계 절 | README.md:289-297에 9가지: 사람 기록 0건(1) / Lace 미시험(2) / 6.0.x만(3) / 약 21초 조건(4) / 다른 기기(5) / 부하 분산기 인덱서(6) / 전원·OS 충돌(7) / 가상 사용자 대용(8) / 26개 중 6개(9) | T13 12/20 |
| C-H3 | 통과 | 작업트리(f878a55+) | `grep -n "Midnight만의\|공식 참고 구현\|참조 구현\|production" README.md DESIGN.md docs/DEMO.md` | 0건. #807은 "#807이 다루는 문제의 한 구현"(README.md:14). "탭이 닫혀도"는 쓰지 않음 | T13 12/20 |
| C-O1 | 통과 | — | 웹 페이지 읽기(T8) | `docs/outbound/807-check.md`: 2026-12-20 확인, #807 열림·연결된 PR 없음, v6.0.0(12-03) 노트에 없음, main 0651bb3에도 없음 → 뒤집는 조건 1 해당 없음. 이 확인은 제출이 2026-12-22까지일 때만 "48시간 안"이에요. 늦어지면 다시 봐야 해요 | T8 12/20 |
| C-O2 | 통과 | 작업트리(f878a55+) | README 경계 절 | README.md:276-285: 4줄 표(#807 / #1690·#1807 / Passport SDK / midnight-js 가이드)와 "**공식이 흡수하면 그걸 쓰세요.**" | T13 12/20 |
| C-O3 | 통과 | 작업트리(f878a55+) | `ls docs/outbound`; `grep '"private"' package.json`; `npm pack --dry-run` | 초안 3개: `npm-publish-checklist.md`, `807-comment.md`, `watch-timeout-report.md`(재현 `test/repro-watch-timeout.ts`) + 확인 기록 `807-check.md`. `"private": true`. 보낸 것 0건. 이제 `files`가 `docs/*.md`라 초안은 꾸러미에 안 들어감(pack-F.txt) | T13 12/20 |
| C-V1 | 통과 | 0.0.2 + 조회 시간 제한(비교 시험 스레드) | 3군 Preview 시험(`test/trials3.ts`, 저장소 밖) | `test/logs/3arm-RESULT.md:9-16`. V절 6칸(틀린 판정/시도): 성급한 실패 판정 A·B 0/4, cg 0/2 · 두 프로세스 A 무효, B 0/1, cg 0/2 · TTL 모름 A 0/1, C 2/2, cg 0/2 · 저장 직후 죽음 재현 못 함 · FailFallible 재현 못 함 · 인덱서 멈춤 모두 일지 지킴(회차 수 기록 없음). 덧붙여 넘긴 뒤 끊김 A·B 12/12 대 cg 0/7. call-guard는 재현한 칸 모두 0. 같은 표가 README "직접 짠 일지와의 비교" 절에 있음. 회차 기록 jsonl은 저장소 밖 | 비교 시험 스레드 → T13 12/20 |
| C-V2 | 통과 | 같음 | 같음 | **뒤집는 조건 2: 해당 없음.** 근거: 직접 일지 A·B가 "지갑에 넘긴 뒤 끊김" 칸에서 12/12 분실(3arm-RESULT.md:19), call-guard 7/7 복구. 요령을 아는 C도 "거래가 노드에 안 감" 칸에서 2/2 풀리지 않는 막힘(:15). 직접 일지가 틀린 칸이 1개 이상 있음 | 비교 시험 스레드 → T13 12/20 |
| C-V3 | 통과 | cd83ca5(비교 시험 스레드 가지 claude/project-thread-h0lvgz f6af788 장치) | trials-v010.ts / rolling-v010.ts (Preview) | test/logs/v010/RESULT.md: 15회 중 끊김 13회, 올바른 상태 덮어쓰기 0, 살아 있는 거래를 실패로 판정 0(착지한 거래 버림 0), 잃음 0(잘못 저장 0), 체인 사용 횟수·기기 seq 15/15 일치. 결과 stored 11, dropped 2(노드에 안 간 거래). 뒤집는 조건 3 해당 없음. 한계: TTL 경계에서 늦게 착지하는 거래는 못 만듦 | 비교 시험 스레드 12/20 |

## C-H1 숫자 대조표

README.md·DESIGN.md·docs/DEMO.md에 나오는 측정값·개수·기본값을 근거와 맞췄어요. 기본값은 코드 줄, 측정값은 `test/logs/` 줄이에요. 저장소 밖 근거는 그렇다고 적었어요. 버전 번호, 이슈 번호, 날짜, 예시 코드 안의 값, 오류 메시지 예(`indexer HTTP 500`)는 셈에서 뺐어요.

| 문서:줄 | 숫자 | 근거 | 대조 |
|---|---|---|---|
| README.md:12 | 약 21초(끊김 없는 5회) | test/logs/preview-RESULT.md:10 "21.5초(18.5~22.3초, 끊김 없는 5회)" | 맞음 |
| README.md:295 | 약 21초, 5회 / 로컬 devnet 약 1초 | preview-RESULT.md:10; test/logs/browser-devnet-B4.txt:53 "submit -> stored ~1 s" | 맞음 |
| README.md:29 | Node 22.18 | package.json:21 engines ">=22.18" | 맞음 |
| README.md:103 | Node 22.23 | test/logs/pack-F.txt:1 (node v22.23.5, 예시 출력 그대로) | 맞음 |
| README.md:118 | 600_000 ms = 600초 = 10분 | README 예시 코드 자체(계산; 예시 코드는 README.md:86) | 맞음 |
| README.md:191 | 소스 추가 15줄·삭제 3줄, ttl 그대로면 14·2, package.json 1줄 | test/logs/adopt-diff-F.txt:21-23 `git diff --numstat` "15 3 vote.ts", "1 0 package.json", :31 "+14 / -2"; 손으로 센 짧은 꼴 12·1은 test/pack/ADOPT.md:35 (F2 재실행 adopt-F2.txt:19는 16/3 = 15/3 + package.json 1) | 맞음 |
| README.md:229 | lookupMs 10초 | src/guard.ts:123 | 맞음 |
| README.md:248 | waitMs 120초 | src/guard.ts:122 | 맞음 |
| README.md:266 | 여유 120초 | src/guard.ts:121 | 맞음 |
| README.md:216, :242, :259 | 9종 | src/core/decide.ts:12-22 `Outcome`이 9개(stored·dropped·pending·offline·undecidable·conflict·busy·unreadable·foreign), docs/DECISIONS.md | 고침(옛 표: "Outcome(7) + busy·unreadable"; 지금은 `Outcome` 한 곳에 9개) |
| README.md:300 | 26개 중 6개 | 프로젝트 파일 state-loss-evidence-2026-12-19/ALTERNATIVES.md:45, DERIVE.md:19-21 (저장소 밖) | 맞음 |
| README.md:309 | 3경우 × 50회 × 씨앗 5개 | test/logs/twoproc-fixed.txt:3,:19-23(487072), twoproc-fixed2.txt:3,:19-23(487065), twoproc-F.txt:21-25(250881), twoproc-F2.txt:20-24(972223), twoproc-F3.txt:3,:20-24(984668) | 고침(옛 표: 씨앗 4개) |
| README.md:312 | holdStaleMs 30분, 작업 잠금 30초, `holdStaleMs / 3`마다 새로 적음 | src/journal/file.ts:85, :55, :208 | 맞음(줄 번호 고침: :199 → :208) |
| README.md:319 | maxBuildMs 30분 | src/lock/owner.ts:19 | 맞음 |
| README.md:343 | ok 126, not ok 0, 모델 30000 | test/logs/npm-test-F3.txt:3 "ok 줄 126, not ok 줄 0", :146 "ok model: 30000 random scenarios" | 고침(옛 표: ok 122, npm-test-F2.txt:3,:138) |
| README.md:344 | 12/12 (덤 17/17, X14·X15·X16·X17 포함) | test/logs/mutants-F3.txt:95-96, X14 :85, X15 :87, X16 :89, X17 :91 | 고침(옛 표: 덤 15/15, mutants-F2.txt:90-91) |
| README.md:345 | 3경우 × 씨앗 5개 50/50, 덮어쓰기·지움·버림 0 | twoproc-F.txt:21-26, twoproc-F2.txt:20-24, twoproc-F3.txt:20-24 (+ fixed, fixed2 :19-23) | 고침(옛 표: 씨앗 4개) |
| README.md:346 | 6/6, Chromium 1243 | test/logs/browser-B3-F3.txt:10 | 고침(옛 표: browser-B3-F2.txt:10; F2도 6/6) |
| README.md:347 | 0건, 대조군 찾힘 | test/logs/browser-plaintext-F3.txt:27-28, :29 (대조군 덤프 3건·프로필 9건) | 고침(옛 표: browser-plaintext-F2.txt; F2도 0건) |
| README.md:348 | 망마다 7/7, 100회 어긋남 0, 두 망 제네시스 다름 | test/logs/indexer-live.txt:20, :17; test/logs/indexer-live-devnet.txt:27, :30-33 | 맞음 |
| README.md:349 | 11/11, 찬3 반1 | test/logs/browser-devnet-F.txt:10-21 (B4: browser-devnet-B4.txt:37, :51) | 맞음 |
| README.md:350 | 5/5, 찬3 반1, 남은 일지 0 | test/logs/devnet-F3.txt:22-34 5/5, :38, :200 "yes=3 no=1", :207-216 "nothing journaled" ×4 (앞선 기록 devnet-F2.txt:22-34, devnet-F.txt:33) | 고침(근거를 F3 로그로) |
| README.md:351 | 12/12 대 13/13, 잘못 저장 0; 0.1.0 판 15회 중 끊김 13회, stored 11·dropped 2, 15/15 | test/logs/preview-RESULT.md:4, :32 "잘못 저장 0회"; test/logs/v010/RESULT.md:4, :9-16 | 맞음 |
| README.md:352 | 15 / 3, +1, 3회 SucceedEntirely | test/logs/adopt-diff-F.txt:21-23, :100, :106, :109 (F3: adopt-F3.txt:21-22 numstat 1/0·15/3, :90, :97, :101 3회 SucceedEntirely) | 맞음 |
| README.md:356 | 33줄 | test/logs/3arm-RESULT.md:25 | 맞음 |
| README.md:361 | 3/3·3/3·2/2·3/3 | 3arm-RESULT.md:11 | 맞음 |
| README.md:362 | 3/3·3/3·2/2·4/4 | 3arm-RESULT.md:12 | 맞음 |
| README.md:363 | 2/2 ×4, 2~20초 | 3arm-RESULT.md:13 | 맞음 |
| README.md:365 | 1/1, 2/2 7분, 2/2 3~4분 | 3arm-RESULT.md:15 | 맞음 |
| README.md:366 | 무효, 유효 1, 2/2 | 3arm-RESULT.md:16 | 맞음 |
| README.md:368 | 8/8 | 3arm-RESULT.md:11-13 일반 SDK 칸 3+3+2 | 맞음 |
| README.md:369 | 12/12, 7/7, 19.5~26.5초 n=4 | 3arm-RESULT.md:19, :22 | 맞음 |
| README.md:370 | 40줄 | 3arm-RESULT.md:5 | 맞음 |
| README.md:371 | 1~4회, 12/12 대 7/7, 동시 호출 4회 무효 | 3arm-RESULT.md:37, :28 | 맞음 |
| README.md:376 | 12/12, 0/4, 0/7 (V절 칸) | 3arm-RESULT.md:11-12, :19 | 맞음 |
| README.md:379 | 0/1, 2/2, 0/2 | 3arm-RESULT.md:15 | 맞음 |
| README.md:400 | 12/12 분실 대 13/13 복구 (0.0.2 변경 기록) | preview-RESULT.md:4 | 맞음 |
| README.md:299 | 도움 0회, 막힘 0, +16/−2, block 1057, yes=1 (가상 사용자 4) | test/logs/virtual-user-4.md "차단: 없음", "결과 줄"(:1057, yes=1), "git diff --stat" 16 insertions·2 deletions, "판정: C-U3 PASS". "도움 0회"라는 줄은 로그에 따로 없어요(차단 없음·README만으로 PASS가 근거) | 맞음(주의: 가상 사용자 3은 근거에서 뺌, FABLE-REVIEW-F.md:44) |
| README.md:1, :24-25, :343, :397 | 0.1.0-rc3 | package.json "version"; DESIGN.md:1, :134; adopt-F3.txt:7 (proof-kit-call-guard-0.1.0-rc3.tgz) | 고침(옛 표: rc2) |
| README.md:219, :270, :301, :398 | I26 값 범위(`JournalValueError`), `conflict`, `stateHash` 열쇠 순서 무관 | docs/INVARIANTS.md:56, :277-292, :325; DESIGN.md:134-142; npm-test-F2.txt:11-15 (I26 unit), :114-116 (I26 prop 3), mutants-F2.txt:84, :86 (X14·X15) | 맞음 |
| README.md:343 (126) | ok 126 = rc2의 122 + rc1 항목 `resolve` unit 1 + `holdStaleMs`·빼앗긴 `hold`·`callTx` 보내지 않음 unit 3 | npm-test-F3.txt:3, :17, :62-64 | 고침(옛 줄: 122) |
| README.md:304 | 1MB에 해시 한 번 약 0.25초, 8MB 약 1.9초, 해시 4번쯤·일지 쓰기 3번, 1초 넘음, 호출당 약 0.014ms | docs/FABLE-REVIEW-F2.md:86 "221–266ms", :87 "약 1.9초", :85 "약 0.014ms", :90 (해시 4번쯤·일지 쓰기 3번, 1초 넘게) | 새 줄(rc3, 측정은 Fable F2) |
| DESIGN.md:15 | 21.5초(18.5~22.3), 12회 중 12회, 약 1초 | preview-RESULT.md:10, :9; browser-devnet-B4.txt:53 | 맞음 |
| DESIGN.md:22 | 26 / 12~13 / 6 | 프로젝트 파일 DERIVE.md:19-21, ALTERNATIVES.md:45 (저장소 밖) | 맞음 |
| DESIGN.md:26 | 약 21초 | preview-RESULT.md:30 | 맞음 |
| DESIGN.md:32 | 15회 | 프로젝트 파일 state-loss-evidence-2026-12-19/collect-aleo.md:15 (저장소 밖, 0.0.2 DESIGN부터 그대로) | 맞음 |
| DESIGN.md:37 | 600초 | 권장값(측정 아님) | 맞음 |
| DESIGN.md:57 | 120초 | src/guard.ts:121 | 맞음 |
| DESIGN.md:58 | 10초 | src/guard.ts:123 | 맞음 |
| DESIGN.md:88 | 7/7, 100회, devnet 7/7·제네시스 다름 | indexer-live.txt:20, :17; indexer-live-devnet.txt:27, :33 | 맞음 |
| DESIGN.md:93 | 1초, 120초 | src/guard.ts:124, :122 | 맞음 |
| DESIGN.md:99 | 30분 | src/lock/owner.ts:19 | 맞음 |
| DESIGN.md:101 | 6/6 | browser-B3-F3.txt:10 (F2: browser-B3-F2.txt:10) | 맞음 |
| DESIGN.md:110 | 판정표 13줄, ok 126, 0, 30000 | docs/DECISIONS.md 2절 표 13줄(:15-); npm-test-F3.txt:3, :146 | 고침(옛 표: F 기록 111) |
| DESIGN.md:111 | 12/12, 덤 17/17 | mutants-F3.txt:95-96 | 고침(옛 표: F 기록 12/12) |
| DESIGN.md:112 | 7/7 | indexer-live.txt:20 | 맞음 |
| DESIGN.md:113 | 3경우 × 50회 | twoproc-F3.txt:20-24 | 맞음(근거를 F3 로그로) |
| DESIGN.md:116 | Node 5/5, 브라우저 11/11 | devnet-F3.txt:34; browser-devnet-F.txt:10 | 맞음(Node 근거를 F3 로그로) |
| DESIGN.md:137 | 약 74.5일, `2**31-1`, 10, `holdStaleMs/3` | docs/FABLE-REVIEW-F2.md:58 "약 74.5일(3 × 2³¹ms)"; src/journal/file.ts:208 | 새 줄(rc3) |
| DESIGN.md:139 | 1MB 약 0.25초 | docs/FABLE-REVIEW-F2.md:86 | 새 줄(rc3) |
| DESIGN.md:176 | 3경우 × 50회, 씨앗 487072·487065 | twoproc-fixed.txt:3,:19-23; twoproc-fixed2.txt:3,:19-23 | 맞음 |
| DESIGN.md:200 | 37개(0.0.2) | 옛 판 기록(0.0.2 README의 시험 개수). 지금 판 숫자 아님 | 맞음 |
| docs/DEMO.md:24 | INTRO 8·기다림 10·HOLD 10·숫자 15 s, 23–25 s | demo/run.ts:31; browser-devnet-B4.txt:53 "23.1–24.9 s" | 맞음 |
| docs/DEMO.md:29 | 20초 남짓 | browser-devnet-B4.txt:53 | 맞음 |
| docs/DEMO.md:35 | 약 25 s | browser-devnet-B4.txt:53 | 맞음 |
| docs/DEMO.md:49 | 11/11, 찬3 반1 | browser-devnet-B4.txt:37, :51 | 맞음 |
| docs/DEMO.md:50 | 0.01–0.02초 | browser-devnet-B4.txt:53 | 맞음 |
| docs/DEMO.md:51 | 23.1–24.9초, 약 1초 | browser-devnet-B4.txt:53 | 맞음 |
| docs/DEMO.md:52 | ok 126, not ok 0 | npm-test-F3.txt:3 | 고침(옛 표: F 기록 111) |
| docs/DEMO.md:53 | 12/12, 13/13 | preview-RESULT.md:4 | 맞음 |
| docs/DEMO.md:64 | 11/11 | browser-devnet-B4.txt:37 | 맞음 |
| docs/DEMO.md:4 | 115.4초 | test/logs/demo-run.txt:24, :96 "REC END 115.4 s" | 맞음 |
| docs/DEMO.md:94 | 154초, 약 2분 반, 32.7초 → 186.3초 | test/logs/demo-run.txt:37 (PRE-ROLL 32.7s), :61 (REC START 186.3s) | 맞음 |

rc3 다시 셈(2026-12-20, F3): b010951의 표(70줄)를 지금 README·DESIGN·DEMO에 맞춰 줄 번호를 옮기고(diff로 옛 줄 → 새 줄 대응, 옮긴 줄의 내용을 하나씩 확인), 값이 바뀐 줄(122 → 126, 15/15 → 17/17, 씨앗 4개 → 5개, rc2 → rc3, F2·F 로그 → F3 로그)과 새 줄 3개를 고쳤어요. 어긋남 0줄.

a292298 다시 셈(2026-12-20): 옛 표(68줄)의 문서 줄 번호가 README 쪽에서 어긋나 있었고(결과 9종 표·F2 문서 변경으로 +2~+5줄 밀림) 값 6곳이 F 기록이었어요. 모두 고쳐서 지금 어긋남 0줄이에요(고친 줄은 "대조" 칸에 "고침"). 아래 어긋남 0은 고친 뒤의 셈이에요.

어긋남 0줄(고친 뒤). 저장소 밖 근거 3줄(26개 중 6개 ×2, Aleo 15회): 프로젝트 파일에 있고 저장소 로그는 아니에요. 측정이 아닌 권장값 1줄(600초).

## 이번 1부에서 고친 것 (참고)

- README: 빌드는 임시 폴더에 복사해서 하라는 안내, 예시의 `ttl`(밀리초)과 `ttlSeconds`(초) 설명, `dropped`·`offline`을 보는 예시 고침(실제로 돌려 확인, pack-F.txt), `detail`은 개발자용 영어라 최종 사용자에게 그대로 보이지 말 것, Preview·로컬 devnet 인덱서 주소, `compiledContract`의 출처, V절 6칸 표, 옛 문장 정정(인덱서 전제 "실제 인덱서로 시험 안 함" → Preview 7/7, IndexedDB 평문 "코드 읽기로만" → 실제 Chromium 0건, 3군 결과 "저장소 밖" → `test/logs/3arm-RESULT.md`), 시험 결과 표를 F 로그로 바꿈. `{{C-U3 결과}}`·`{{C-V3 결과}}`는 남김.
- DESIGN: 본문을 지금 판으로 다시 쓰고 옛 판 내용은 "변경 기록" 절로 옮김. 관문 표(공개망 틈 넘음), 브라우저 탭 잠금 완료, `offline`에 시간 초과 포함, 판정표에 `foreign` 줄, `chainTime` → `chain`, 기다림은 `watchForTxData` 대신 `pollMs` 읽기, `O_EXCL` → `link()`, `ttlSeconds` 기본값("확인 필요" → 필수 값, 기본값 없음), 시험 표를 F 숫자로.
- DEMO: 숫자 장면 5줄 채움, 사전 준비 시간을 B4 기록 근거로.
- package.json: `test:browser-plaintext`, `test:twoproc`, `test:mutants`. `files`의 `docs` → `docs/*.md`(outbound 초안 제외). `npm test`의 두 repro는 이미 들어 있어 그대로.

## 이번 2부에서 고친 것 (참고)

- README: 끼우는 변경 줄 수를 투표 DApp의 실제 `git diff`(소스 +15/−3, `package.json` +1)로 바꿈(:189, :345), `reconcile()`이 읽기 전용 명령에서도 저장할 수 있다는 한 줄(:185, virtual-user-3 사소 1·2), 한계 8번의 `{{C-U3 결과}}` 채움(:296), 한계 6번과 시험 결과 표의 인덱서 줄에 devnet 7/7·두 망 제네시스 다름(:294, :341), devnet 두 줄의 근거를 F 로그로(:342, :343). `{{C-V3 결과}}`는 남김.
- DESIGN: :88 인덱서 확인에 devnet, :116 Q7 근거를 F 로그로.
- DEMO: 상태 줄(녹화함), 왼쪽 기기의 계약 인스턴스를 따로 쓰는 이유, 사전 준비 실측 154초.
- demo/run.ts: 왼쪽(기본 SDK) 기기를 같은 계약의 다른 인스턴스로(첫 녹화 시도의 FailFallible 충돌), 사전 준비 문구 "about 2 minutes" → "about 2.5 minutes (docs/DEMO.md)", 소개 자막 "같은 투표" → "같은 투표 DApp".
- docs/INVARIANTS.md:329, docs/DECISIONS.md:5, docs/JOURNAL-FORMAT.md:5 옛 표시.
- 손대지 않은 옛 문장 하나: docs/INVARIANTS.md:330 "I16의 IndexedDB 쪽(같은 `seal`을 쓴다는 코드 읽기뿐)"은 `test/logs/browser-plaintext-F.txt`(C-B3)보다 옛 문장이에요. 지시 범위 밖이라 남겼어요.
