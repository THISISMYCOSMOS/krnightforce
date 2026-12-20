# call-guard 0.1.0 완료 기준 증거 (T13 1부·2부, 2026-12-20)

기준 문서: [COMPLETION-CRITERIA.md](COMPLETION-CRITERIA.md) 1판(27개). 형식은 그 문서 3절이에요. 이 파일은 T13(조정자)만 고쳐요.

## 머리말

- **F:** `f227fd1`(1부의 `작업트리(f878a55+)`와 2부의 61ff2ce 변경을 담은 커밋; `src/`는 f878a55와 같음). 아래 표에서 `작업트리(f878a55+)`로 적힌 줄은 F와 같은 코드예요(옛 표시를 그대로 둠).
- **F2(Fable F 검토 반영, 커밋 `a292298`):** `a292298`은 F(`f227fd1`) 위의 커밋이에요(F2 로그는 이 커밋 직전의 같은 작업 트리에서 돌렸어요; `a292298`은 깨끗해요). 바뀐 것: `src/core/codec.ts`(`assertJournalable`·`JournalValueError`·`canonical`), `src/core/hash.ts`(열쇠 정렬 해시), `src/guard.ts`(I26 검사 4곳), `src/journal/file.ts`(`hold` 새로 적기, 파일 이름·키 대조), `src/index.ts`·`src/browser.ts`(내보내기), `package.json`(0.1.0-rc2, `npm test`에 `journalable.unit.ts`), 시험(`test/journalable.unit.ts` 새로, `hash.unit.ts`, `journal.unit.ts`, `invariants.prop.ts` I26 3개, `mutants.ts` X14·X15·M5 대체 패치, `twoproc.ts` 기본 로그 경로), 문서(INVARIANTS I26·확정 전제·`hold`, README 전제·한계 10–12·변경 기록, JOURNAL-FORMAT 값 범위, DESIGN 변경 기록), 새 로그 `test/logs/*-F2.txt`. `src/`가 바뀌어 "F에서 다시" 기준 A1·A3·A5·R1·B1·B3·U1을 이 작업 트리에서 다시 돌렸어요(본 커밋 `a292298`). C-A6(Fable 재검토)은 열린 채예요. C-U3는 가상 사용자 4(`test/logs/virtual-user-4.md`)로 바꿨어요(F 검토 필수 2: 가상 사용자 3은 call-guard가 이미 든 `test/vote.ts`를 받아서 근거에서 뺐어요).
- **F3(Fable F2 권장 반영, 0.1.0-rc3):** b010951 위의 커밋이에요(F3 로그는 이 커밋 직전의 같은 작업 트리에서 돌렸어요). 바뀐 것: `src/guard.ts`(`resolve('store')`가 방금 쓴 값의 `stateHash`와 비교, `withLock`이 `held()`를 넘기고 `callTx`가 `submitting` 직전에 확인), `src/journal/file.ts`(`holdStaleMs` 유한 양수 검사, 새로 적는 간격 `2**31-1`로 묶음, 빼앗긴 `hold` 표시 `lost()`, `refresh` 주석), `src/core/types.ts`(`HoldRelease`), `package.json`(0.1.0-rc3), 시험(`journalable.unit.ts` rc1 항목 1개, `journal.unit.ts` 3개, `mutants.ts` X16·X17), 문서(README 전제 한 줄·한계 10·13·남은 틈·변경 기록·시험 표, DESIGN 변경 기록·Q표, INVARIANTS I5·I18·I26, DEMO 숫자, COMPLETION-CRITERIA 4절, 이 파일), 새 로그 `test/logs/*-F3.txt`. `src/`가 바뀌어 A1·A3·A5·R1·B1·B3·U1을 F3 작업 트리에서 다시 돌렸어요. 판정 경로(`decide`, `settle`)와 일지 형식은 그대로예요.
- **F4(Codex Astra 검토 반영, 0.1.0-rc4, 커밋 `97965a6`, 부모 `6e008cf`):** 분류 문서는 [CODEX-ASTRA-TRIAGE.md](CODEX-ASTRA-TRIAGE.md)예요. 바뀐 것: 계정 범위 `scope`(I27: 일지 키·항목에 계정을 섞고 다른 계정 항목은 `foreign`, `src/guard.ts`·`core/decide.ts`·`core/hash.ts`·`core/invariants.ts`·`core/types.ts`), 인덱서 조회에 구간(`transactionResult.segments`)과 호출(`contractActions`) 정보를 더해 `detail` 끝에만 붙임(`chain/indexer.ts`, 판정은 그대로), `package.json` 0.1.0-rc4, 시험(`settle.unit.ts` I27 6개·구간 정보 1개, `invariants.prop.ts` I27, `mutants.ts` X18, `browser/run.ts` 경우 7(한 프로필 두 계정)·8(제출 뒤 새로고침, 이어서 `reconcile` 도중 새로고침 3번), `indexer-live.ts` P5), 문서(README 한계 4의 **21초 구간 이름 정정**(`bal`→`saved` 21.5초 / `sub`→`saved` 0.4초, 노드 접수 시각 미기록)·한계 14·`scope` 설명·`FailFallible`에서 `resolve('store')`를 쓰는 조건, DESIGN 관문 정정, INVARIANTS I27, DECISIONS 0번 줄·G4a, JOURNAL-FORMAT 16필드, `docs/outbound/807-comment.md`). `src/`가 바뀌어 A1·A3·A5·R1·B1·B3·U1을 F4 작업 트리에서 다시 돌렸고(`*-F4.txt`; R2의 devnet 쪽도), 로그 머리말은 "작업트리 6e008cf+, 커밋 전"이에요. 커밋된 `src/guard.ts`의 md5(`a9d7cc0f…3f`)가 `devnet-F4.txt` 머리말의 값과 같아서 그 로그들은 `97965a6`의 코드로 돈 거예요. **증거 정렬(이 판):** `97965a6`에서 `npm test`를 한 번 더 돌려 `test/logs/npm-test-F4b.txt`에 저장했고(ok 135줄, not ok 0줄, 모델 단독 30000개 포함; `npm-test-F4.txt`는 머리말 집계가 "133"인데 실제 ok 줄은 135로 같음 — 머리말 숫자를 잘못 센 것이라 로그는 고치지 않고 여기서 정정해요). C-A6(Fable의 rc4 재검토)은 열려 있고, C-V3는 rc4로 Preview를 다시 돌리는 일을 비교 시험 스레드에 요청했어요(아직 결과 없음).
- **기계:** Linux(클라우드 컨테이너), Node v22.23.5, npm 10.9.9, Playwright 1.63.0 / Chromium chromium-1243(Chrome for Testing 158.0.8127.88). devnet 쪽 기록의 도커 이미지: midnight-node 2.1.101 `sha256:0c1ad548…7b8a`, indexer-standalone 4.4.101 `sha256:119f35db…499d`, proof-server 9.0.2 `sha256:787ef99d…dc64`, compactc 0.37.0(`test/logs/devnet-0.1.0.txt` 머리말). 이번 1부는 devnet·도커를 쓰지 않았어요.
- **결과: 27개 중 26개 통과. 열린 것 1개: C-A6**(Fable이 rc4를 다시 검토하는 중). 본 커밋 `97965a6`(0.1.0-rc4, 부모 `6e008cf`)(앞선 판 `218f608`, 0.1.0-rc3; 그 앞 `e843dad`, 0.1.0-rc2).
- **T13 2부(devnet):** HEAD 61ff2ce(깨끗함, `src/`는 f878a55와 같음)에서 C-R1, C-R2(devnet 쪽), C-B2, C-U1, C-U2, C-U3, C-D3를 닫았어요. 2부가 바꾼 것: 새 로그 `test/logs/devnet-F.txt`, `browser-devnet-F.txt`, `indexer-live-devnet.txt`, `adopt-diff-F.txt`, `demo-run.txt`; `demo/run.ts`(왼쪽 기기를 다른 계약 인스턴스로, 문구 2곳); README.md, DESIGN.md, docs/DEMO.md, docs/INVARIANTS.md:329, docs/DECISIONS.md·JOURNAL-FORMAT.md의 본 커밋 표시, 이 파일, COMPLETION-CRITERIA.md 4절. `src/`·다른 시험 장치는 그대로예요. 이 변경을 담은 커밋이 F가 돼요.
- 1부는 로컬 devnet을 다른 갈래(virtual-user-3)가 쓰는 중이라 건드리지 않았고, devnet 일은 2부가 했어요. 2부의 devnet은 1부 머리말의 이미지 해시와 같은 컨테이너예요(devnet-F.txt 머리말). 2부는 Preview에 거래를 보내지 않았고 묻지도 않았어요.

## 기준별 증거

| ID | 상태 | 본 커밋 | 돌린 명령 | 증거 (파일:줄, 또는 출력 인용 한두 줄) | 누가 |
|---|---|---|---|---|---|
| C-A1 | 통과 | 97965a6 | `npm test`; `FC_RUNS=30000 FC_ONLY=model node test/invariants.prop.ts` | `test/logs/npm-test-F4b.txt:2` "ok 줄 135, not ok 줄 0"(`:5-146`의 `ok` 줄을 직접 세면 135, `:147` exit=0; 같은 시험 목록의 앞선 기록 `npm-test-F4.txt`도 `ok` 줄 135이고 머리말 집계 133은 잘못 센 값). F3의 126에서 +9: I27 시험 6(`:52-57`), 구간·호출 정보 시험 2(`:58`, `:135`), `prop I27`(`:116`), `checkDecision` 거부 6→8로 이름만 바뀜(`:122`). 모델 단독 `:150` "ok model: 30000 random scenarios … account switches over one journal (scope, I27) …", exit=0(`:152`). `npm test` 안 모델은 3000개(`:136`) | F4b 증거 정렬(Opus) 12/20 |
| C-A2 | 통과 | 97965a6 | `grep -c "지켜지지 않음" docs/INVARIANTS.md` | 0. 대응표 `docs/INVARIANTS.md:306`("조건별 검사 대응표", I1–I27마다 검사 종류·시험 이름 또는 기계로 안 봄, 표 줄 312–338; I27은 `:338`, 정의 `:294`). 남은 틈은 README "한계"(README.md:297)와 "남은 틈, 전부" 목록(README.md:314 이후). 덧붙임: 인덱서 두 전제 문장은 지금 INVARIANTS.md:363(Preview 7/7 `indexer-live.txt`, 로컬 devnet 8/8 `indexer-live-devnet-F4.txt`, 부하 분산기 복제본은 여전히 시험 안 함) | F4b 증거 정렬 12/20 |
| C-A3 | 통과 | 97965a6 | `node test/mutants.ts`(작업트리 복사) | `test/logs/mutants-F4.txt:98` "RESULT named (INVARIANTS.md, 12): 12/12 caught", `:99` "extra probes: 18/18 caught"(새 X18 `[I27]` 계정 범위 검사 빼기 → `settle.unit.ts`·`invariants.prop.ts`가 잡음 `:93`; 앞선 X16 `:89`, X17 `:91`), 기준선 모두 통과(`:8`). F3는 12/12 + 17/17(`mutants-F3.txt:95-96`) | F4 서브에이전트 12/20 |
| C-A4 | 통과 | 작업트리(f878a55+) | `npm test` | 필수 1(두 요청 읽기) cb57545 → "indexer: time from R1, lookups+network from R2, head/hash checked, …"(npm-test-F.txt:112). 필수 2(오류·사건 평문) c55ff8f → "I25 66 events + 19 errors + reconcile/pending: no candidate-state bytes, …"(:92). 필수 3(망을 같은 요청에서, 캐시 안 함) cb57545 → 같은 :112 "genesis not cached", "other-net: foreign …"(:24). 필수 4(1010·FailEntirely 기본 대기) cb57545 → "1010 from a retrying wallet after the tx landed (default): stored, nothing lost"(:78), "FailEntirely before TTL: pending by default, dropped with fastDrop"(:28). 필수 5(resolve 다시 읽기, fsync) c55ff8f → "I5 resolve: a store that did not keep the written state -> InvariantError, …"(:39), "I3 file journal: … fsync …"(:52). 모두 `npm test` 안 | T13 12/20 |
| C-A5 | 통과 | 97965a6 | `LOG=… node test/twoproc/twoproc.ts` | `test/logs/twoproc-F4.txt:20-24` 씨앗 640313: 3경우 모두 "50/50 rounds clean", "RESULT: PASS (landed-state overwrite 0, live peer entry removed 0, landed tx dropped 0)"(`:24`). 앞선 씨앗 984668(twoproc-F3.txt)·972223(F2)·250881(F)·487072·487065도 50/50, 씨앗 모두 6개 | F4 서브에이전트 12/20 |
| C-A6 | **열림** | 97965a6(검토 대상) | Fable 독립 재검토(rc4) | 앞선 통과는 e843dad(0.1.0-rc2): docs/FABLE-REVIEW-F2.md "채택 (필수 0개)", 앞선 검토 FABLE-REVIEW-F.md의 필수 2개는 닫힘. 그 뒤 rc3(218f608)·rc4(97965a6)에서 `src/`가 바뀌었고, Astra 검토 분류(`CODEX-ASTRA-TRIAGE.md`)가 찾은 결함 1개(A11 계정 전환)를 rc4에서 고쳤어요. **닫으려면:** Fable이 97965a6을 불변 조건 기준으로 다시 검토해 "채택·필수 0개"를 문서로 남겨요(진행 중) | Fable 12/20(재검토 대기) |
| C-R1 | 통과 | 97965a6 | `(cd <장치> && [CUT=…] node test/vote.ts …)` 장치 6개, devnet-F3.txt와 같은 순서·장치(`/tmp/f4/run-node.sh`, 기기 폴더만 바꿈), 씨앗 …01 | `test/logs/devnet-F4.txt:24-33` 결과 표: 5경우 5/5 PASS(일반 SDK 끊김 → 표 분실, 제출 뒤 끊김 → "stored — landed in block 2156; saved", 인덱서 끊김 → block 2175, 보내기 전 끊김 → "dropped — never handed to the node" 뒤 다시 투표 stored(block 2223), 끊김 없음 정상(2237)). `:35` call-guard 쪽 잃음 0·잘못 저장 0, `foreign`·`pending`·`offline`·`busy`·`conflict` 0. 최종 "ledger state=reveal yes=3 no=1"(`:42`, `:204`), 끝난 뒤 doctor "nothing journaled" ×4(`:211`, `:214`, `:217`, `:220`). `:37-39` stored 뒤에 인덱서의 호출 정보가 붙음(`[indexer: calls c884fbeb84be…:voteCommit]`, devnet 인덱서는 `segments: null`을 줘서 구간 목록은 안 나옴). 머리말에 이미지 해시(F3와 같은 컨테이너)와 `src/guard.ts` md5 `a9d7cc0f…3f`(= 커밋된 파일). 앞선 기록 devnet-F3.txt(218f608) | F4 서브에이전트 12/20 |
| C-R2 | 통과 | 97965a6(devnet, rc4 조회) + 61ff2ce 이전 Preview | `node test/indexer-live.ts http://localhost:8088/api/v4/graphql` (Preview 쪽은 앞선 기록) | 로컬 devnet(rc4 조회, 구간·호출 정보 포함): `test/logs/indexer-live-devnet-F4.txt:26` "8/8 PASS"(P1 찾음 `:13-14`, P2 명시적 `[]` `:11-12`, 새 P5 구간·호출 필드를 인덱서가 받고 `observe()`가 실음 `:15`, P4 제네시스 읽힘 `:16`, P3 100회 어긋남 0 `:23-24`). 이 판에서는 "두 망이 다름"을 못 봄(`:17` 두 번째 망이 필요해 안 함). 앞선 기록: Preview `test/logs/indexer-live.txt:20` "7/7 PASS"(**rc4 조회로는 Preview에서 다시 돌리지 않음**), devnet 7/7 `indexer-live-devnet.txt:27`, 두 망 제네시스 `9bfc84eb…cd9c`(F4 `:16`과 같음) ≠ `3c096de2…3796`(`indexer-live-devnet.txt:30-33` "differ: PASS"). 읽기만 함(거래 보냄 0) | F4 서브에이전트 12/20 |
| C-B1 | 통과 | 97965a6 | `PLAYWRIGHT_PATH=/opt/node-tools/node_modules/playwright/index.js node test/browser/run.ts` | `test/logs/browser-B3-F4.txt:13` "ok browser: 8 trials passed (Chromium chromium-1243)"(F3는 6/6): 경우 1–6 그대로(닫기·새로고침·렌더러 크래시·SIGKILL 모두 `stored`, 두 탭 "[stored:SucceedEntirely] [busy]", 다른 탭 호출 중 reconcile "busy"), **새 7** 한 프로필 두 계정(`:11`): A의 탭을 제출 뒤 닫고 B에서 reconcile → `foreign`, B 표 0, 일지 `[submitted@A]` 그대로, A에서 reconcile → `stored`(A 1, B 0), **새 8**(`:12`) 제출 뒤 새로고침, `reconcile` 도중 새로고침 3번 → 끝에 `stored`, 표 1 | F4 서브에이전트 12/20 |
| C-B2 | 통과 | 61ff2ce | `COMMIT_S=480 node test/browser-devnet/run.ts` | `test/logs/browser-devnet-F.txt:10` "Results (11/11 PASS, exit 0)": 렌더러 크래시·SIGKILL 뒤 다시 열면 `[voteCommit:submitted]`, 새 호출 busy, reconcile `stored`(block 564, 570), 증명 전 끊김 `dropped` 뒤 다시 투표 stored, 끊김 없음 정상, 공개 단계 집계 "yes=3 no=1"(대조군 표 분실). 조건의 (1)(2)(3) 3/3 | T13 2부 12/20 |
| C-B3 | 통과 | 97965a6 | `PLAYWRIGHT_PATH=… node test/browser/plaintext.ts` | `test/logs/browser-plaintext-F4.txt:29` "ok browser plaintext: guarded 0 hits in IndexedDB dump, storages and profile files; control found markers". 대조군(암호화 끔)은 페이지 덤프 3건·프로필 파일 9건 찾힘(`:27-28`) | F4 서브에이전트 12/20 |
| C-U1 | 통과 | 97965a6의 작업 트리 꾸러미(`npm pack`, 0.1.0-rc4, 54개 파일 = rc3의 53개 + `docs/CODEX-ASTRA-TRIAGE.md`, sha256 76ada08b…c4e9; 그 뒤 바뀐 것은 문서의 F4 숫자뿐) | 저장소 밖 `/tmp/f4/adopt/app`(adopt-diff-F.txt와 같은 기준 커밋 741256d의 투표 DApp, 일반 SDK)에 `npm install <tgz>`, 같은 vote.ts 변경(15/3, `scope`는 안 넘김); `SEED=…02 node vote.ts deploy / init 600 3000 / pk / add / commit yes / state` | `test/logs/adopt-F4.txt:17-22` `git diff --numstat` "15 3 vote.ts", "1 0 package.json"; `:90`, `:97`, `:101` Node 진입점으로 끼운 호출 3회(initialize block 2081, addVoter 2095, voteCommit 2103) 모두 `SucceedEntirely`, `:105` local "committed vote=true", `:107`·`:113` 일지 폴더에 salt만(0건). `:115` 설치된 `dist/`에 저장소 경로 0. **브라우저 쪽은 F2·F3·F4에서 다시 돌리지 않았어요**(같은 시각 Node 5경우 시험이 씨앗 …01 지갑을 써서; `adopt-F4.txt:117-118`): rc1 꾸러미로 돈 `adopt-diff-F.txt:122` 이후 11/11이 마지막 기록이에요 | F4 서브에이전트 12/20 |
| C-U2 | 통과 | 61ff2ce 꾸러미 | 저장소 밖 투표 DApp(일반 SDK)에 `git init` 기준 커밋 → 꾸러미 설치·끼움 → `git diff --stat` | `test/logs/adopt-diff-F.txt`: "package.json \| 1 +", "vote.ts \| 18 +++++++++++++++---", "2 files changed, 16 insertions(+), 3 deletions(-)"; numstat vote.ts 15/3(대기·충돌 처리 `PendingCallError`·`CallNotStoredError` 포함, 권장 ttl 줄 +1/−1 포함). README.md:192·:360를 이 값으로 고침(앞의 "추가 12줄, 삭제 1줄"은 ADOPT.md의 손으로 센 짧은 꼴이라 따로 적음) | T13 2부 12/20 |
| C-U3 | 통과 | 0.1.0-rc1 이름의 꾸러미(F2 이전 판: 가상 사용자가 README대로 빌드한 `proof-kit-call-guard-0.1.0-rc1.tgz`, `virtual-user-4.md` 12:02:41–48). a292298(rc2)에서 다시 하지 않았어요 | 가상 사용자(Sonnet, 새 맥락), README·꾸러미(tgz)·call-guard 없는 일반 SDK 투표 DApp(기준 커밋 741256d)만, 도움 0회 | `test/logs/virtual-user-4.md`: 차단(blocking) 없음, 도움 0회. `CUT=after-submit commit yes` → "tx handed to node 0073b57f… -> killing process" → 다시 실행 "reconcile: stored (landed in block 1057; saved)", 공개 단계 "ledger state=reveal yes=1 no=0"(표 집계). `git diff --stat` "2 files changed, 16 insertions(+), 2 deletions(-)"(끊는 시험 장치 1줄·`ttlSeconds` 1줄 포함). README 한계 8(README.md:306)을 이 결과로 바꿈. **가상 사용자 3은 근거에서 뺐어요**: `test/vote.ts`(call-guard 사용부가 이미 든 파일)를 받아서 "README만 보고"가 아니었어요(`docs/FABLE-REVIEW-F.md:44-45`, F 검토 필수 2). 대용 검증이고 사람 시험이 아님 | 가상 사용자 4(결과), 정리 12/20 |
| C-U4 | 통과 | 작업트리(f878a55+) | `node test/doctor.unit.ts` | `test/logs/doctor-F.txt`: 대기·다른 망·보낸 적 없음·못 읽음·빈 폴더·손상 항목마다 한 줄, `:10` "ok read-only: 14 paths in 4 journal folders unchanged (sha256, size, mode, mtime) after 13 doctor runs" | T13 12/20 |
| C-D1 | 통과 | 작업트리(f878a55+) | `grep -n "0\.0\.2\|37개\|미측정\|다음 판" README.md DESIGN.md`(변경 기록 절 밖) | 0건(README는 403행, DESIGN은 131행 "## 변경 기록" 아래에만 있음; README 409행·DESIGN 207행이 전부 그 아래). README 절: 왜 / 설치 / 쓰는 법(Node·브라우저) / 결과 9종 / 한계 / 필요 없는 경우 / 시험 결과 | T13 12/20 |
| C-D2 | 통과 | 97965a6 | 필드 대조, 시험 이름 대조 | JOURNAL-FORMAT.md 표 **16필드**(circuitId … `scope` … updatedAt) = `src/core/types.ts` `JournalEntry` 16필드(1:1; rc4에서 `scope` 추가, `JOURNAL-FORMAT.md` 7절 대조표에 `scope` 줄을 더하고 "16개 대 16개"로 고침. 고치기 전 7절은 15개로 남아 있었어요). DECISIONS.md 판정표 14줄(0번 줄 새로, 0–13) + G1–G10 + G4a 줄마다 시험 이름이 있고, 인용한 이름 80개를 `npm-test-F4b.txt`의 `ok` 줄에 자동 대조해 77개가 그대로 맞고 나머지 3개(`…`로 줄인 이름 2, 오류 메시지 1)는 손으로 확인(`settle.unit` "I27 upgrade …", "within margin after TTL: still pending", "I18 concurrent settle in one process: serialized"가 `ok` 줄에 있음). WHEN-NOT.md에 두 경우와 예. 덧붙임: JOURNAL-FORMAT.md·DECISIONS.md의 "본 커밋" 표시를 `97965a6`으로 고침 | F4b 증거 정렬 12/20 |
| C-D3 | 통과 | 61ff2ce + `demo/run.ts` 고침(`src/` 그대로) | `RECORD=demo/out/demo.mp4 xvfb-run -a -s "-screen 0 1920x1080x24" node demo/run.ts` | `test/logs/demo-run.txt`: 시도 2 "REC END 115.4 s (<= 130 s)", PASS SCENE 1·2·3, "OK — all scenes checked", exit 0. 녹화 1920x1080 h264 116.5초, 저장소 밖 `/mnt/project-files/call-guard-round2-2026-12-20/demo.mp4`(sha256 ad9596e9…da18, 커밋 안 함). 숫자 장면은 DEMO.md 4절 그대로(자리 표시 0). 정정: 시도 1은 SCENE 2 FAIL(좌우가 한 계약 인스턴스에서 동시에 voteCommit → 나중 착지한 call-guard 쪽 FailFallible, reconcile은 설계대로 `undecidable`). call-guard 버그가 아니라 데모 장치 문제로 보고 왼쪽을 다른 인스턴스로 옮김(demo-run.txt 위쪽, DEMO.md 2절) | T13 2부 12/20 |
| C-H1 | 통과 | 97965a6 | 아래 대조표 | 대조표 76줄(rc4에서 다시 셈: README 줄 번호 +1~+9, `guard.ts`·`decide.ts` 줄 번호, 21.5초·0.4초·25/5·20/20, 135·18/18·8/8·씨앗 6개·rc4·devnet-F4·adopt-F4 반영, 새 줄 I27·구간 정보·ok 135 구성·DESIGN 관문) + C-V3 줄(README 시험 결과 표 Preview 행 ↔ test/logs/v010/RESULT.md: 끊김 13, stored 11, dropped 2, 잘못 저장·버림·덮어쓰기 0, 15/15 일치; cd83ca5 근거, rc4 재시험 대기), 어긋남 0, README 자리 표시 0건. 고친 문서: README(한계 6·씨앗·한계 아래 근거·시험 결과 표 9줄), DESIGN(인덱서 7/7, 브라우저 6/6, Q1–Q7, 판정표 14줄), DEMO(숫자 표 126 → 135), INVARIANTS.md:363(devnet 8/8), JOURNAL-FORMAT·DECISIONS(본 커밋, 16필드 대조표) | F4b 증거 정렬 12/20 |
| C-H2 | 통과 | 작업트리(f878a55+) | README 한계 절 | README.md:299-307에 9가지: 사람 기록 0건(1) / Lace 미시험(2) / 6.0.x만(3) / 약 21.5초 조건과 잰 구간 정정(4) / 다른 기기(5) / 부하 분산기 인덱서(6) / 전원·OS 충돌(7) / 가상 사용자 대용(8) / 26개 중 6개(9) | T13 12/20 |
| C-H3 | 통과 | 작업트리(f878a55+) | `grep -n "Midnight만의\|공식 참고 구현\|참조 구현\|production" README.md DESIGN.md docs/DEMO.md` | 0건. #807은 "#807이 다루는 문제의 한 구현"(README.md:14). "탭이 닫혀도"는 쓰지 않음 | T13 12/20 |
| C-O1 | 통과 | — | 웹 페이지 읽기(T8) | `docs/outbound/807-check.md`: 2026-12-20 확인, #807 열림·연결된 PR 없음, v6.0.0(12-03) 노트에 없음, main 0651bb3에도 없음 → 뒤집는 조건 1 해당 없음. 이 확인은 제출이 2026-12-22까지일 때만 "48시간 안"이에요. 늦어지면 다시 봐야 해요 | T8 12/20 |
| C-O2 | 통과 | 작업트리(f878a55+) | README 경계 절 | README.md:288-295: 4줄 표(#807 / #1690·#1807 / Passport SDK / midnight-js 가이드)와 "**공식이 흡수하면 그걸 쓰세요.**" | T13 12/20 |
| C-O3 | 통과 | 작업트리(f878a55+) | `ls docs/outbound`; `grep '"private"' package.json`; `npm pack --dry-run` | 초안 3개: `npm-publish-checklist.md`, `807-comment.md`, `watch-timeout-report.md`(재현 `test/repro-watch-timeout.ts`) + 확인 기록 `807-check.md`. `"private": true`. 보낸 것 0건. 이제 `files`가 `docs/*.md`라 초안은 꾸러미에 안 들어감(pack-F.txt) | T13 12/20 |
| C-V1 | 통과 | 0.0.2 + 조회 시간 제한(비교 시험 스레드) | 3군 Preview 시험(`test/trials3.ts`, 저장소 밖) | `test/logs/3arm-RESULT.md:9-16`. V절 6칸(틀린 판정/시도): 성급한 실패 판정 A·B 0/4, cg 0/2 · 두 프로세스 A 무효, B 0/1, cg 0/2 · TTL 모름 A 0/1, C 2/2, cg 0/2 · 저장 직후 죽음 재현 못 함 · FailFallible 재현 못 함 · 인덱서 멈춤 모두 일지 지킴(회차 수 기록 없음). 덧붙여 넘긴 뒤 끊김 A·B 12/12 대 cg 0/7. call-guard는 재현한 칸 모두 0. 같은 표가 README "직접 짠 일지와의 비교" 절에 있음. 회차 기록 jsonl은 저장소 밖 | 비교 시험 스레드 → T13 12/20 |
| C-V2 | 통과 | 같음 | 같음 | **뒤집는 조건 2: 해당 없음.** 근거: 직접 일지 A·B가 "지갑에 넘긴 뒤 끊김" 칸에서 12/12 분실(3arm-RESULT.md:19), call-guard 7/7 복구. 요령을 아는 C도 "거래가 노드에 안 감" 칸에서 2/2 풀리지 않는 막힘(:15). 직접 일지가 틀린 칸이 1개 이상 있음 | 비교 시험 스레드 → T13 12/20 |
| C-V3 | 통과 | cd83ca5(비교 시험 스레드 가지 claude/project-thread-h0lvgz f6af788 장치). **rc4(97965a6) 재시험 대기** | trials-v010.ts / rolling-v010.ts (Preview) | test/logs/v010/RESULT.md: 15회 중 끊김 13회, 올바른 상태 덮어쓰기 0, 살아 있는 거래를 실패로 판정 0(착지한 거래 버림 0), 잃음 0(잘못 저장 0), 체인 사용 횟수·기기 seq 15/15 일치. 결과 stored 11, dropped 2(노드에 안 간 거래). 뒤집는 조건 3 해당 없음(cd83ca5 기준). 한계: TTL 경계에서 늦게 착지하는 거래는 못 만듦. **최신 Preview 증거는 cd83ca5**예요. cd83ca5 뒤로 `guard.ts`(rc3·rc4), `decide.ts`·`indexer.ts`(rc4: 구간 정보, 계정 범위)가 바뀌었고(`CODEX-ASTRA-TRIAGE.md` A5·수정 6), 마지막 커밋에서 Preview를 한 번 더 돌려야 한다는 분류에 따라 rc4 재시험을 비교 시험 스레드에 요청했어요. 결과가 오면 이 줄에 더해요. 지금은 cd83ca5 근거로 통과를 유지해요 | 비교 시험 스레드 12/20 |

## C-H1 숫자 대조표

README.md·DESIGN.md·docs/DEMO.md에 나오는 측정값·개수·기본값을 근거와 맞췄어요. 기본값은 코드 줄, 측정값은 `test/logs/` 줄이에요. 저장소 밖 근거는 그렇다고 적었어요. 버전 번호, 이슈 번호, 날짜, 예시 코드 안의 값, 오류 메시지 예(`indexer HTTP 500`)는 셈에서 뺐어요.

| 문서:줄 | 숫자 | 근거 | 대조 |
|---|---|---|---|
| README.md:12 | 약 21.5초(지갑에 넘긴 뒤→저장, 끊김 없는 5회), 약 0.4초(지갑 제출이 돌아온 뒤→저장) | test/logs/preview-run2.txt:10, :12, :24, :25, :30(끊김 없는 5회 #9·#11·#23·#24·#29): `bal`→`saved` 22,251·21,593·19,465·18,460·21,515ms, 중앙값 21,515. `sub`→`saved` 399·412·396·457·407ms, 중앙값 407. test/logs/preview-RESULT.md:10 "21.5초(18.5~22.3초, 끊김 없는 5회)"(이 문서의 구간 이름은 틀려서 README.md:302에서 정정) | 고침(옛 표: "약 21초", 구간 이름 "제출→저장"; rc4에서 21.5초·0.4초와 구간 이름으로) |
| README.md:302 | 약 21.5초(18.5~22.3), 약 0.4초, 로컬 devnet 약 1초, 끊김 없는 5회, 노드 접수 시각 미기록 | 위 preview-run2.txt 줄들; test/logs/browser-devnet-B4.txt:53 "submit -> stored ~1 s" | 고침(옛 :295 "약 21초"; 정정 문장은 rc4 새로 씀) |
| README.md:29 | Node 22.18 | package.json:21 engines ">=22.18" | 맞음 |
| README.md:103 | Node 22.23 | test/logs/pack-F.txt:1 (node v22.23.5, 예시 출력 그대로) | 맞음 |
| README.md:118 | 600_000 ms = 600초 = 10분 | README 예시 코드 자체(계산; 예시 코드는 README.md:86) | 맞음 |
| README.md:192 | 소스 추가 15줄·삭제 3줄, ttl 그대로면 14·2, package.json 1줄 | test/logs/adopt-diff-F.txt:21-23 `git diff --numstat` "15 3 vote.ts", "1 0 package.json", :31 "+14 / -2"; 손으로 센 짧은 꼴 12·1은 test/pack/ADOPT.md:35. F4 재실행: adopt-F4.txt:18 "16 insertions(+), 3 deletions(-)"(= 15/3 + package.json 1), :21-22 numstat 1/0·15/3 | 맞음(옛 :191) |
| README.md:233 | lookupMs 10초 | src/guard.ts:132 | 고침(줄 번호: 옛 src/guard.ts:123 → :132; rc4가 guard.ts에 줄을 더함) |
| README.md:255 | waitMs 120초 | src/guard.ts:131 | 고침(줄 번호: 옛 :122) |
| README.md:273 | 여유 120초 | src/guard.ts:130 | 고침(줄 번호: 옛 :121) |
| README.md:220, :247, :266 | 9종 | src/core/decide.ts:13-22 `Outcome`이 9개(stored·dropped·pending·offline·undecidable·conflict·busy·unreadable·foreign), docs/DECISIONS.md | 고침(줄 번호: 옛 decide.ts:12-22, README :216, :242, :259) |
| README.md:307 | 26개 중 6개 | 프로젝트 파일 state-loss-evidence-2026-12-19/ALTERNATIVES.md:45, DERIVE.md:19-21 (저장소 밖) | 맞음(옛 :300) |
| README.md:317, :353 | 3경우 × 50회 × 씨앗 6개 | test/logs/twoproc-fixed.txt:3,:19-23(487072), twoproc-fixed2.txt:3,:19-23(487065), twoproc-F.txt:21-25(250881), twoproc-F2.txt:20-24(972223), twoproc-F3.txt:3,:20-24(984668), twoproc-F4.txt:20-24(640313) | 고침(옛 표: 씨앗 5개, F3까지) |
| README.md:320 | holdStaleMs 30분, 작업 잠금 30초, `holdStaleMs / 3`마다 새로 적음 | src/journal/file.ts:85, :55, :208 | 맞음(옛 :312) |
| README.md:327 | maxBuildMs 30분 | src/lock/owner.ts:19 | 맞음(옛 :319) |
| README.md:351 | ok 135, not ok 0, 모델 30000 | test/logs/npm-test-F4b.txt:2 "ok 줄 135, not ok 줄 0", :150 "ok model: 30000 random scenarios", :152 exit=0 | 고침(옛 표: ok 126, npm-test-F3.txt:3,:146) |
| README.md:351 (135) | ok 135 = F3의 126 + I27 시험 6 + 구간·호출 정보 시험 2 + `prop I27` 1 | npm-test-F4b.txt:52-57, :58, :135, :116 (`npm-test-F4.txt`는 같은 목록, 머리말 집계 "133"은 잘못 센 값, ok 줄 135) | 새 줄(rc4) |
| README.md:352 | 12/12 (덤 18/18, X14·X15·X16·X17·X18 포함) | test/logs/mutants-F4.txt:98-99, X14 :85, X15 :87, X16 :89, X17 :91, X18 :93 | 고침(옛 표: 덤 17/17, mutants-F3.txt:95-96) |
| README.md:353 | 3경우 × 씨앗 6개 50/50, 덮어쓰기·지움·버림 0 | twoproc-F.txt:21-26, twoproc-F2.txt:20-24, twoproc-F3.txt:20-24, twoproc-F4.txt:20-24 (+ fixed, fixed2 :19-23) | 고침(옛 표: 씨앗 5개) |
| README.md:354 | 8/8, Chromium 1243 (7번 한 프로필 두 계정, 8번 reconcile 도중 새로고침 3번) | test/logs/browser-B3-F4.txt:13, :11, :12 | 고침(옛 표: 6/6, browser-B3-F3.txt:10) |
| README.md:355 | 0건, 대조군 찾힘 | test/logs/browser-plaintext-F4.txt:27-28, :29 (대조군 덤프 3건·프로필 9건) | 고침(근거를 F4 로그로; F3도 0건) |
| README.md:356 | Preview 7/7, 로컬 devnet 8/8, 100회 어긋남 0, 두 망 제네시스 다름 | test/logs/indexer-live.txt:20, :17; test/logs/indexer-live-devnet-F4.txt:26 "8/8 PASS", :23-24; test/logs/indexer-live-devnet.txt:27, :30-33 | 고침(옛 표: "망마다 7/7") |
| README.md:357 | 11/11, 찬3 반1 | test/logs/browser-devnet-F.txt:10-21 (B4: browser-devnet-B4.txt:37, :51) | 맞음(옛 :349) |
| README.md:358 | 5/5, 찬3 반1, 남은 일지 0 | test/logs/devnet-F4.txt:24-33 5/5(:35), :42·:204 "yes=3 no=1", :211·:214·:217·:220 "nothing journaled" ×4 (앞선 기록 devnet-F3.txt:22-34, devnet-F2.txt:22-34, devnet-F.txt:33) | 고침(근거를 F4 로그로) |
| README.md:359 | 12/12 대 13/13, 잘못 저장 0; 0.1.0 판 15회 중 끊김 13회, stored 11·dropped 2, 15/15 | test/logs/preview-RESULT.md:4, :32 "잘못 저장 0회"; test/logs/v010/RESULT.md:4, :9-16. 12/12·13/13은 preview-run2.txt의 30행에서 센 값과도 같음(일반 SDK 끊긴 12회 모두 LOST, call-guard 끊긴 13회 모두 landed+saved) | 맞음 |
| README.md:360 | 15 / 3, +1, 3회 SucceedEntirely | test/logs/adopt-diff-F.txt:21-23, :100, :106, :109 (F4: adopt-F4.txt:21-22 numstat 1/0·15/3, :90, :97, :101 3회 SucceedEntirely) | 맞음(옛 :352) |
| README.md:364 | 33줄 | test/logs/3arm-RESULT.md:25 | 맞음(옛 :356) |
| README.md:369 | 3/3·3/3·2/2·3/3 | 3arm-RESULT.md:11 | 맞음(옛 :361) |
| README.md:370 | 3/3·3/3·2/2·4/4 | 3arm-RESULT.md:12 | 맞음(옛 :362) |
| README.md:371 | 2/2 ×4, 2~20초 | 3arm-RESULT.md:13 | 맞음(옛 :363) |
| README.md:373 | 1/1, 2/2 7분, 2/2 3~4분 | 3arm-RESULT.md:15 | 맞음(옛 :365) |
| README.md:374 | 무효, 유효 1, 2/2 | 3arm-RESULT.md:16 | 맞음(옛 :366) |
| README.md:376 | 8/8 | 3arm-RESULT.md:11-13 일반 SDK 칸 3+3+2 | 맞음(옛 :368) |
| README.md:377 | 12/12, 7/7, 19.5~26.5초 n=4 | 3arm-RESULT.md:19, :22 | 맞음(옛 :369) |
| README.md:378 | 40줄 | 3arm-RESULT.md:5 | 맞음(옛 :370) |
| README.md:379 | 1~4회, 12/12 대 7/7, 동시 호출 4회 무효 | 3arm-RESULT.md:37, :28 | 맞음(옛 :371) |
| README.md:384 | 12/12, 0/4, 0/7 (V절 칸) | 3arm-RESULT.md:11-12, :19 | 맞음(옛 :376) |
| README.md:387 | 0/1, 2/2, 0/2 | 3arm-RESULT.md:15 | 맞음(옛 :379) |
| README.md:409 | 12/12 분실 대 13/13 복구 (0.0.2 변경 기록) | preview-RESULT.md:4 | 맞음(옛 :400) |
| README.md:306 | 도움 0회, 막힘 0, +16/−2, block 1057, yes=1 (가상 사용자 4) | test/logs/virtual-user-4.md "차단: 없음", "결과 줄"(:1057, yes=1), "git diff --stat" 16 insertions·2 deletions, "판정: C-U3 PASS". "도움 0회"라는 줄은 로그에 따로 없어요(차단 없음·README만으로 PASS가 근거) | 맞음(옛 :299; 가상 사용자 3은 근거에서 뺌, FABLE-REVIEW-F.md:44) |
| README.md:1, :24-25, :405 | 0.1.0-rc4 | package.json "version"; DESIGN.md:1, :135; adopt-F4.txt:7 (proof-kit-call-guard-0.1.0-rc4.tgz) | 고침(옛 표: rc3) |
| README.md:223, :277, :308, :407 | I26 값 범위(`JournalValueError`), `conflict`, `stateHash` 열쇠 순서 무관 | docs/INVARIANTS.md:56, :279-292, :337; DESIGN.md:150-151; npm-test-F4b.txt:10, :12-14 (I26 unit), :125-127 (I26 prop 3), mutants-F4.txt:85, :87 (X14·X15) | 맞음(줄 번호 고침) |
| README.md:311 | 1MB에 해시 한 번 약 0.25초, 8MB 약 1.9초, 해시 4번쯤·일지 쓰기 3번, 1초 넘음, 호출당 약 0.014ms | docs/FABLE-REVIEW-F2.md:86 "221–266ms", :87 "약 1.9초", :85 "약 0.014ms", :90 (해시 4번쯤·일지 쓰기 3번, 1초 넘게) | 맞음(옛 :304) |
| README.md:145, :246, :312, :405 | I27: 같은 초기 상태일 때 B의 `reconcile`이 A의 후보를 B 저장소에 저장(`scope` 없음) / `scope` 있으면 `foreign`; `scope` 시험 6줄·변이 X18·브라우저 경우 7 | npm-test-F4b.txt:52-57; mutants-F4.txt:93 (X18); browser-B3-F4.txt:11; docs/INVARIANTS.md:294, :338; docs/DECISIONS.md 판정표 0번 줄·G4a | 새 줄(rc4) |
| README.md:251, :405 | 인덱서 `detail`에 구간 "segments 0 ok, 1 failed"·호출 진입점이 붙고 판정은 그대로(`FailFallible` → `undecidable`); devnet은 `segments: null` | npm-test-F4b.txt:58, :135; indexer-live-devnet-F4.txt:15 (P5); devnet-F4.txt:37-39 | 새 줄(rc4; 예시 값 `segments 0 ok, 1 failed`는 시험 목록의 합성 입력이고 실제 인덱서가 낸 값이 아님) |
| DESIGN.md:15 | 21.5초(18.5~22.3), 0.4초, 5회, 약 1초; 2차 30회 중 끊긴 25회·끊기기 전에 끝난 5회; 일반 SDK 12회 중 12회, 3군 8/8 → 20회 중 20회 | preview-run2.txt:2-31 (30행: kill=null이고 saved 있는 5행 = 끊기기 전에 끝남, 나머지 25행이 끊김; 일반 SDK 끊긴 12행 모두 LOST); preview-RESULT.md:10, :9; 3arm-RESULT.md:11-13; browser-devnet-B4.txt:53 | 고침(옛 표: "12회 중 12회"만; 0.4초·25/5·20/20은 rc4에서 더함) |
| DESIGN.md:22 | 26 / 12~13 / 6 | 프로젝트 파일 DERIVE.md:19-21, ALTERNATIVES.md:45 (저장소 밖) | 맞음 |
| DESIGN.md:26 | 약 21.5초(지갑에 넘긴 뒤→저장) | preview-run2.txt (위 README.md:12 줄들) | 고침(옛 표: "약 21초", preview-RESULT.md:30) |
| DESIGN.md:32 | 15회 | 프로젝트 파일 state-loss-evidence-2026-12-19/collect-aleo.md:15 (저장소 밖, 0.0.2 DESIGN부터 그대로) | 맞음 |
| DESIGN.md:37 | 600초 | 권장값(측정 아님) | 맞음 |
| DESIGN.md:57 | 120초 | src/guard.ts:130 | 고침(줄 번호: 옛 :121) |
| DESIGN.md:58 | 10초 | src/guard.ts:132 | 고침(줄 번호: 옛 :123) |
| DESIGN.md:89 | 7/7, 100회, devnet 8/8·제네시스 다름 | indexer-live.txt:20, :17; indexer-live-devnet-F4.txt:26; indexer-live-devnet.txt:27, :33 | 고침(옛 표: devnet 7/7; 옛 :88) |
| DESIGN.md:94 | 1초, 120초 | src/guard.ts:133, :131 | 고침(옛 :93, guard.ts:124, :122) |
| DESIGN.md:100 | 30분 | src/lock/owner.ts:19 | 맞음(옛 :99) |
| DESIGN.md:102 | 8/8 | browser-B3-F4.txt:13 | 고침(옛 표: 6/6, browser-B3-F3.txt:10; 옛 :101) |
| DESIGN.md:111 | 판정표 14줄(0–13), ok 135, 0, 30000 | docs/DECISIONS.md 2절 표 14줄(0번 줄은 rc4에서 더함); npm-test-F4b.txt:2, :150 | 고침(옛 표: 13줄, ok 126; 옛 :110; DESIGN.md:111 본문도 "판정표 13줄" → "14줄(0–13)"로 고침) |
| DESIGN.md:112 | 12/12, 덤 18/18 | mutants-F4.txt:98-99 | 고침(옛 표: 덤 17/17) |
| DESIGN.md:113 | Preview 7/7, devnet 8/8 | indexer-live.txt:20; indexer-live-devnet-F4.txt:26 | 고침(옛 표: Preview 7/7만) |
| DESIGN.md:114 | 3경우 × 50회 | twoproc-F4.txt:20-24 | 맞음(근거를 F4 로그로) |
| DESIGN.md:117 | Node 5/5, 브라우저 11/11 | devnet-F4.txt:35; browser-devnet-F.txt:10 | 맞음(Node 근거를 F4 로그로) |
| DESIGN.md:137, :139 | I27 `scope`, 21.5초 구간 정정(A2) | 위 README.md:145·:302 줄들 | 새 줄(rc4) |
| DESIGN.md:144 | 약 74.5일, `2**31-1`, 10, `holdStaleMs/3` | docs/FABLE-REVIEW-F2.md:58 "약 74.5일(3 × 2³¹ms)"; src/journal/file.ts:208 | 맞음(옛 :137) |
| DESIGN.md:146 | 1MB 약 0.25초 | docs/FABLE-REVIEW-F2.md:86 | 맞음(옛 :139) |
| DESIGN.md:183 | 3경우 × 50회, 씨앗 487072·487065 | twoproc-fixed.txt:3,:19-23; twoproc-fixed2.txt:3,:19-23 | 맞음(옛 :176) |
| DESIGN.md:207 | 37개(0.0.2) | 옛 판 기록(0.0.2 README의 시험 개수). 지금 판 숫자 아님 | 맞음(옛 :200) |
| docs/DEMO.md:24 | INTRO 8·기다림 10·HOLD 10·숫자 15 s, 23–25 s | demo/run.ts:31; browser-devnet-B4.txt:53 "23.1–24.9 s" | 맞음 |
| docs/DEMO.md:29 | 20초 남짓 | browser-devnet-B4.txt:53 | 맞음 |
| docs/DEMO.md:35 | 약 25 s | browser-devnet-B4.txt:53 | 맞음 |
| docs/DEMO.md:49 | 11/11, 찬3 반1 | browser-devnet-B4.txt:37, :51 | 맞음 |
| docs/DEMO.md:50 | 0.01–0.02초 | browser-devnet-B4.txt:53 | 맞음 |
| docs/DEMO.md:51 | 23.1–24.9초, 약 1초 | browser-devnet-B4.txt:53 | 맞음 |
| docs/DEMO.md:52 | ok 135줄, not ok 0줄 | npm-test-F4b.txt:2 | 고침(옛 표: ok 126, npm-test-F3.txt:3. 녹화 영상의 숫자 장면은 이 표의 61ff2ce 때 값이라 영상과 표가 다름) |
| docs/DEMO.md:53 | 12/12, 13/13 | preview-RESULT.md:4 | 맞음 |
| docs/DEMO.md:64 | 11/11 | browser-devnet-B4.txt:37 | 맞음 |
| docs/DEMO.md:4 | 115.4초 | test/logs/demo-run.txt:24, :96 "REC END 115.4 s" | 맞음 |
| docs/DEMO.md:94 | 154초, 약 2분 반, 32.7초 → 186.3초 | test/logs/demo-run.txt:37 (PRE-ROLL 32.7s), :61 (REC START 186.3s) | 맞음 |

rc4 다시 셈(2026-12-20, 97965a6): rc3 표(73줄)를 76줄로 늘려 지금 README(409줄)·DESIGN(207줄)·DEMO(120줄)에 맞춰 다시 셌어요. 문서 줄 번호는 README 쪽이 rc3 때보다 +1~+9 밀렸고(바뀐 줄 1, 12, 24-25, 140, 145, 202, 208-209, 245-246, 249-252, 276, 280, 302, 312, 389, 405), `src/guard.ts`·`core/decide.ts`의 줄 번호도 밀려 옛 값을 고쳤어요(기본값 `guard.ts:121-124` → `:130-133`, `Outcome` `decide.ts:12-22` → `:13-22`). 값이 바뀐 줄: 21초 → 21.5초와 구간 이름, 126 → 135, 17/17 → 18/18, 6/6 → 8/8, devnet 7/7 → 8/8, 씨앗 5개 → 6개, rc3 → rc4, F3 로그 → F4 로그, DESIGN 판정표 13줄 → 14줄. 문서 쪽 낡은 숫자도 고쳤어요(README 한계 6의 devnet 7/7, 한계 아래 씨앗 5개, `browser-plaintext-F2.txt` 근거, 시험 결과 표 전부(126, 17/17, 6/6, 7/7, F3 로그 이름), DESIGN Q1–Q7·인덱서 7/7·브라우저 6/6, DEMO 숫자 표 126). 새 줄: ok 135 구성, I27, 구간·호출 정보, DESIGN 관문 25/5·20/20·0.4초. 숫자·줄 번호를 코드로 한 번 더 대조했어요(표의 문서 줄을 열어 숫자가 그 줄에 있는지, 로그 줄이 파일 길이 안인지). 어긋남 0줄. 자동 대조가 표시한 6줄("2/2 ×4"처럼 표에서 칸으로 나뉜 숫자, "12 / 12"처럼 띄어 쓴 숫자, 이 표 안에서 옛 값과 비교한 "126"·"14줄")은 문서 줄을 직접 읽어 맞음을 확인했어요.

rc3 다시 셈(2026-12-20, F3): b010951의 표(70줄)를 지금 README·DESIGN·DEMO에 맞춰 줄 번호를 옮기고(diff로 옛 줄 → 새 줄 대응, 옮긴 줄의 내용을 하나씩 확인), 값이 바뀐 줄(122 → 126, 15/15 → 17/17, 씨앗 4개 → 5개, rc2 → rc3, F2·F 로그 → F3 로그)과 새 줄 3개를 고쳤어요. 어긋남 0줄.

a292298 다시 셈(2026-12-20): 옛 표(68줄)의 문서 줄 번호가 README 쪽에서 어긋나 있었고(결과 9종 표·F2 문서 변경으로 +2~+5줄 밀림) 값 6곳이 F 기록이었어요. 모두 고쳐서 지금 어긋남 0줄이에요(고친 줄은 "대조" 칸에 "고침"). 아래 어긋남 0은 고친 뒤의 셈이에요.

어긋남 0줄(고친 뒤, rc4 다시 셈 기준). 저장소 밖 근거 3줄(26개 중 6개 ×2, Aleo 15회): 프로젝트 파일에 있고 저장소 로그는 아니에요. 측정이 아닌 권장값 1줄(600초).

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
