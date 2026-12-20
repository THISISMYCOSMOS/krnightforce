# call-guard 0.1.0 완료 기준 증거 (T13 1부, 2026-12-20)

기준 문서: [COMPLETION-CRITERIA.md](COMPLETION-CRITERIA.md) 1판(27개). 형식은 그 문서 3절이에요. 이 파일은 T13(조정자)만 고쳐요.

## 머리말

- **F:** 아직 커밋 전이에요. 이 표의 "본 커밋" `작업트리(f878a55+)`은 f878a55 위의 작업 트리이고, `src/`·`test/`(로그 제외)는 f878a55와 같아요(`git diff --quiet f878a55 -- src` 통과). 바뀐 것은 README.md, DESIGN.md, docs/DEMO.md(숫자 자리), package.json(scripts 3줄, `files`), 새 로그 `test/logs/*-F.txt`, 이 파일, COMPLETION-CRITERIA.md 4절뿐이에요. 이 변경을 담은 커밋이 F가 되고, 커밋 해시가 정해지면 `작업트리(f878a55+)`를 그 해시로 바꿔요. 코드가 같으니 "F에서 다시" 실행은 그대로 유효해요.
- **기계:** Linux(클라우드 컨테이너), Node v22.23.5, npm 10.9.9, Playwright 1.63.0 / Chromium chromium-1243(Chrome for Testing 158.0.8127.88). devnet 쪽 기록의 도커 이미지: midnight-node 2.1.101 `sha256:0c1ad548…7b8a`, indexer-standalone 4.4.101 `sha256:119f35db…499d`, proof-server 9.0.2 `sha256:787ef99d…dc64`, compactc 0.37.0(`test/logs/devnet-0.1.0.txt` 머리말). 이번 1부는 devnet·도커를 쓰지 않았어요.
- **결과: 27개 중 17개 통과. 열린 것 10개:** C-A6, C-R1, C-R2, C-B2, C-U1, C-U2, C-U3, C-D3, C-H1, C-V3. 미통과 0개.
- devnet을 다시 돌리는 일(C-R1, C-B2, C-R2의 devnet 제네시스, C-U1의 투표 DApp 설치, C-D3 녹화)은 T13 2부예요. 1부는 로컬 devnet을 다른 갈래(virtual-user-3)가 쓰는 중이라 건드리지 않았어요.

## 기준별 증거

| ID | 상태 | 본 커밋 | 돌린 명령 | 증거 (파일:줄, 또는 출력 인용 한두 줄) | 누가 |
|---|---|---|---|---|---|
| C-A1 | 통과 | 작업트리(f878a55+) | `npm test`; `FC_RUNS=30000 FC_ONLY=model node test/invariants.prop.ts` | `test/logs/npm-test-F.txt:3` "ok 줄 111, not ok 줄 0, 종료 코드 0"(cd83ca5와 같은 111개, 줄지 않음). `:131` "ok model: 30000 random scenarios … invariants held after every step … (29.5 s)", exit=0 | T13(Opus) 12/20 |
| C-A2 | 통과 | 작업트리(f878a55+) | `grep -c "지켜지지 않음" docs/INVARIANTS.md` | 0. 대응표 `docs/INVARIANTS.md:275`("조건별 검사 대응표", I1–I25마다 검사 종류·시험 이름 또는 기계로 안 봄). 남은 틈은 README "한계"(README.md:286)와 "남은 틈, 전부" 목록(README.md:298 이후). 덧붙임: INVARIANTS.md:329의 "인덱서 두 전제는 실제 인덱서로 시험하지 않음"은 `test/logs/indexer-live.txt`(Preview 7/7)보다 옛 문장이라 INVARIANTS 주인(T10)에게 고침을 넘겨요 | T13 12/20 |
| C-A3 | 통과 | f878a55(= 작업트리(f878a55+)의 src/·test/) | `node test/mutants.ts --ref HEAD` | `test/logs/mutants-F.txt:84` "RESULT named (INVARIANTS.md, 12): 12/12 caught", `:85` "extra probes: 13/13 caught", 기준선(망가뜨리지 않은 사본) 모두 통과 | T13 12/20 |
| C-A4 | 통과 | 작업트리(f878a55+) | `npm test` | 필수 1(두 요청 읽기) cb57545 → "indexer: time from R1, lookups+network from R2, head/hash checked, …"(npm-test-F.txt:112). 필수 2(오류·사건 평문) c55ff8f → "I25 66 events + 19 errors + reconcile/pending: no candidate-state bytes, …"(:92). 필수 3(망을 같은 요청에서, 캐시 안 함) cb57545 → 같은 :112 "genesis not cached", "other-net: foreign …"(:24). 필수 4(1010·FailEntirely 기본 대기) cb57545 → "1010 from a retrying wallet after the tx landed (default): stored, nothing lost"(:78), "FailEntirely before TTL: pending by default, dropped with fastDrop"(:28). 필수 5(resolve 다시 읽기, fsync) c55ff8f → "I5 resolve: a store that did not keep the written state -> InvariantError, …"(:39), "I3 file journal: … fsync …"(:52). 모두 `npm test` 안 | T13 12/20 |
| C-A5 | 통과 | 작업트리(f878a55+) | `node test/twoproc/twoproc.ts` | `test/logs/twoproc-F.txt:21-26` 씨앗 250881: 3경우 모두 "50/50 rounds clean", "RESULT: PASS (landed-state overwrite 0, live peer entry removed 0, landed tx dropped 0)". 앞선 씨앗 487072·487065도 50/50(twoproc-fixed*.txt, b3f329d) | T13 12/20 |
| C-A6 | 열림 | — | — | Fable 최종 검토(T14) 전. F 커밋 뒤 Fable이 이 문서와 INVARIANTS.md로 검토해야 닫혀요 | 대기: Fable |
| C-R1 | 열림 | 388111d(참고) | `node test/vote.ts …`(장치 폴더마다) | 388111d에서 5/5, 찬3 반1, 남은 일지 0(`test/logs/devnet-0.1.0.txt:34-42, :216, :221-232`). 읽기 순서를 바꾼 cb57545 뒤로는 안 돌림. F에서 다시 돌리기는 T13 2부(devnet) | 대기: T13 2부 |
| C-R2 | 열림 | 1b2061e 무렵(두 요청 읽기) | `node test/indexer-live.ts` | Preview: `test/logs/indexer-live.txt:20` "7/7 PASS"(P1 찾음, P2 명시적 `[]`, P3 100회 어긋남 0, P4 제네시스 읽힘). 남은 것: 로컬 devnet 인덱서 쪽과 "두 망의 제네시스가 다름"(`:10` "P4 'two networks differ' needs a second network (devnet): not checked here"). T13 2부 | 대기: T13 2부 |
| C-B1 | 통과 | 작업트리(f878a55+) | `PLAYWRIGHT_PATH=/opt/node-tools/node_modules/playwright/index.js node test/browser/run.ts` | `test/logs/browser-B3-F.txt:10` "ok browser: 6 trials passed (Chromium chromium-1243)": 닫기·새로고침·렌더러 크래시·SIGKILL 모두 `stored`, 두 탭 "[busy] [stored:SucceedEntirely]", 다른 탭 호출 중 reconcile "busy" | T13 12/20 |
| C-B2 | 열림 | cb57545 + 작업트리(참고) | `COMMIT_S=480 node test/browser-devnet/run.ts` | `test/logs/browser-devnet-B4.txt:37` "Results (11/11 PASS, exit 0)": 크래시·SIGKILL 뒤 `stored`, 증명 전 끊김 `dropped`, 끊김 없음 정상, 공개 단계 집계 yes=3 no=1(`:51`). 지금 판으로 다시 돌리기는 T13 2부 | 대기: T13 2부 |
| C-B3 | 통과 | 작업트리(f878a55+) | `PLAYWRIGHT_PATH=… node test/browser/plaintext.ts` | `test/logs/browser-plaintext-F.txt:29` "ok browser plaintext: guarded 0 hits in IndexedDB dump, storages and profile files; control found markers". UTF-8·UTF-16LE·UTF-16BE 등 17가지 찾기, 대조군(암호화 끔) 파일 9건 찾힘 | T13 12/20 |
| C-U1 | 열림 | 작업트리(f878a55+) | `npm pack`; 저장소 밖 `/tmp/t13-pack/app`에 tgz 설치; README 예시 실행; `@proof-kit/call-guard/browser`를 esbuild로 묶어 Chromium에서 호출 | `test/logs/pack-F.txt`: 꾸러미 51개 파일(test/·src/·docs/outbound 없음). Node 진입점: 가짜 체인 예시 cut → `stored (landed in block 1; saved)`. 브라우저 진입점: 번들 41 KB, `node:` import 0, `callTx` → `SucceedEntirely`, 일지 0. 저장소 경로 import 0. 남은 것: 조건의 "투표 DApp"(실제 SDK·devnet)에 설치한 호출. T13 2부 | T13 12/20, 대기: 2부 |
| C-U2 | 열림 | — | — | README의 "추가 12줄, 삭제 1줄"은 `test/pack/ADOPT.md:35`의 손으로 센 최소 diff예요. 조건은 투표 DApp에 끼운 **실제** 변경의 `git diff --stat`인데, 그 diff 파일이 아직 없어요. 누가: 투표 DApp(`test/fetch-voting.sh`로 받는 저장소)에 call-guard를 끼운 가지를 만들고 `git diff --stat`을 `test/logs/adopt-diff.txt`로 남김(devnet 없이 가능). README 숫자가 다르면 README를 그 값에 맞춤 | 대기: T13 2부 또는 T2 |
| C-U3 | 열림 | 32e9fdc(참고) | 가상 사용자(Sonnet, 새 맥락) | virtual-user-2(`test/logs/virtual-user-2.md`): 막힘 0회, README만으로 no-SDK 예시 cut → `stored`, dropped·offline 응용까지. 그러나 투표 DApp(실제 SDK)에는 끼우지 않아 조건 전체는 아님(로그 "결과" 절). virtual-user-3이 진행 중. README의 `{{C-U3 결과}}` 자리가 그 결과를 기다림 | 대기: virtual-user-3 |
| C-U4 | 통과 | 작업트리(f878a55+) | `node test/doctor.unit.ts` | `test/logs/doctor-F.txt`: 대기·다른 망·보낸 적 없음·못 읽음·빈 폴더·손상 항목마다 한 줄, `:10` "ok read-only: 14 paths in 4 journal folders unchanged (sha256, size, mode, mtime) after 13 doctor runs" | T13 12/20 |
| C-D1 | 통과 | 작업트리(f878a55+) | `grep -n "0\.0\.2\|37개\|미측정\|다음 판" README.md DESIGN.md`(변경 기록 절 밖) | 0건(README는 387행, DESIGN은 130행 "## 변경 기록" 아래에만 있음). README 절: 왜 / 설치 / 쓰는 법(Node·브라우저) / 결과 9종 / 한계 / 필요 없는 경우 / 시험 결과 | T13 12/20 |
| C-D2 | 통과 | 작업트리(f878a55+) | 필드 대조, 시험 이름 대조 | JOURNAL-FORMAT.md 표 15필드 = `src/core/types.ts` `JournalEntry` 15필드(circuitId … updatedAt, 1:1). DECISIONS.md 판정표 13줄 + G1–G10 줄마다 시험 이름이 있고, 인용한 이름이 모두 npm-test-F.txt의 `ok` 줄에 있음(자동 대조). WHEN-NOT.md에 두 경우와 예. 덧붙임: 두 문서의 "본 커밋 56c49a9" 표시는 옛 값(내용은 F와 맞음) | T13 12/20 |
| C-D3 | 열림 | — | `node demo/run.ts --dry` | 대본 `docs/DEMO.md`와 스크립트 `demo/run.ts` 있음. 숫자 장면 자리 표시를 채움(건조 실행 "number scene: 5 rows, 0 with placeholders"). 녹화 없음(devnet 필요). T9/T13 2부 | 대기: 2부 |
| C-H1 | 열림 | 작업트리(f878a55+) | 아래 대조표 | 대조표 65줄, 어긋남 0. 열린 이유: README의 `{{C-U3 결과}}`(한계 8번)와 `{{C-V3 결과}}`(시험 결과 표 Preview 줄) 두 자리가 아직 비어 있음. 채우면 그 숫자 줄을 표에 더하고 닫아요 | T13 12/20 |
| C-H2 | 통과 | 작업트리(f878a55+) | README 한계 절 | README.md:288-296에 9가지: 사람 기록 0건(1) / Lace 미시험(2) / 6.0.x만(3) / 약 21초 조건(4) / 다른 기기(5) / 부하 분산기 인덱서(6) / 전원·OS 충돌(7) / 가상 사용자 대용(8) / 26개 중 6개(9) | T13 12/20 |
| C-H3 | 통과 | 작업트리(f878a55+) | `grep -n "Midnight만의\|공식 참고 구현\|참조 구현\|production" README.md DESIGN.md docs/DEMO.md` | 0건. #807은 "#807이 다루는 문제의 한 구현"(README.md:14). "탭이 닫혀도"는 쓰지 않음 | T13 12/20 |
| C-O1 | 통과 | — | 웹 페이지 읽기(T8) | `docs/outbound/807-check.md`: 2026-12-20 확인, #807 열림·연결된 PR 없음, v6.0.0(12-03) 노트에 없음, main 0651bb3에도 없음 → 뒤집는 조건 1 해당 없음. 이 확인은 제출이 2026-12-22까지일 때만 "48시간 안"이에요. 늦어지면 다시 봐야 해요 | T8 12/20 |
| C-O2 | 통과 | 작업트리(f878a55+) | README 경계 절 | README.md:275-284: 4줄 표(#807 / #1690·#1807 / Passport SDK / midnight-js 가이드)와 "**공식이 흡수하면 그걸 쓰세요.**" | T13 12/20 |
| C-O3 | 통과 | 작업트리(f878a55+) | `ls docs/outbound`; `grep '"private"' package.json`; `npm pack --dry-run` | 초안 3개: `npm-publish-checklist.md`, `807-comment.md`, `watch-timeout-report.md`(재현 `test/repro-watch-timeout.ts`) + 확인 기록 `807-check.md`. `"private": true`. 보낸 것 0건. 이제 `files`가 `docs/*.md`라 초안은 꾸러미에 안 들어감(pack-F.txt) | T13 12/20 |
| C-V1 | 통과 | 0.0.2 + 조회 시간 제한(비교 시험 스레드) | 3군 Preview 시험(`test/trials3.ts`, 저장소 밖) | `test/logs/3arm-RESULT.md:9-16`. V절 6칸(틀린 판정/시도): 성급한 실패 판정 A·B 0/4, cg 0/2 · 두 프로세스 A 무효, B 0/1, cg 0/2 · TTL 모름 A 0/1, C 2/2, cg 0/2 · 저장 직후 죽음 재현 못 함 · FailFallible 재현 못 함 · 인덱서 멈춤 모두 일지 지킴(회차 수 기록 없음). 덧붙여 넘긴 뒤 끊김 A·B 12/12 대 cg 0/7. call-guard는 재현한 칸 모두 0. 같은 표가 README "직접 짠 일지와의 비교" 절에 있음. 회차 기록 jsonl은 저장소 밖 | 비교 시험 스레드 → T13 12/20 |
| C-V2 | 통과 | 같음 | 같음 | **뒤집는 조건 2: 해당 없음.** 근거: 직접 일지 A·B가 "지갑에 넘긴 뒤 끊김" 칸에서 12/12 분실(3arm-RESULT.md:19), call-guard 7/7 복구. 요령을 아는 C도 "거래가 노드에 안 감" 칸에서 2/2 풀리지 않는 막힘(:15). 직접 일지가 틀린 칸이 1개 이상 있음 | 비교 시험 스레드 → T13 12/20 |
| C-V3 | 열림 | — | — | cb57545 이후 판으로 Preview 끊김 10회 이상이 필요. 12/19 기록(13/13 복구, 잘못 저장 0)은 0.0.2 계열이라 참고만. 다른 스레드의 Preview 결과 대기. README `{{C-V3 결과}}` | 대기: 비교 시험 스레드 |

## C-H1 숫자 대조표

README.md·DESIGN.md·docs/DEMO.md에 나오는 측정값·개수·기본값을 근거와 맞췄어요. 기본값은 코드 줄, 측정값은 `test/logs/` 줄이에요. 저장소 밖 근거는 그렇다고 적었어요. 버전 번호, 이슈 번호, 날짜, 예시 코드 안의 값, 오류 메시지 예(`indexer HTTP 500`)는 셈에서 뺐어요.

| 문서:줄 | 숫자 | 근거 | 대조 |
|---|---|---|---|
| README.md:12 | 약 21초(끊김 없는 5회) | test/logs/preview-RESULT.md:10 "21.5초(18.5~22.3초, 끊김 없는 5회)" | 맞음 |
| README.md:291 | 약 21초, 5회 / 로컬 devnet 약 1초 | preview-RESULT.md:10; test/logs/browser-devnet-B4.txt:53 "submit -> stored ~1 s" | 맞음 |
| README.md:29 | Node 22.18 | package.json engines ">=22.18" | 맞음 |
| README.md:103 | Node 22.23 | test/logs/pack-F.txt (node v22.23.5, 예시 출력 그대로) | 맞음 |
| README.md:118 | 600_000 ms = 600초 = 10분 | README 예시 코드 자체(계산) | 맞음 |
| README.md:188 | 추가 12줄·삭제 1줄, 따로 다루면 13줄 | test/pack/ADOPT.md:35 "Total 12 … 1"; 13 = 12 + 분기 1줄(README 예시 기준 계산) | 맞음 |
| README.md:225 | lookupMs 10초 | src/guard.ts:121 | 맞음 |
| README.md:244 | waitMs 120초 | src/guard.ts:120 | 맞음 |
| README.md:262 | 여유 120초 | src/guard.ts:119 | 맞음 |
| README.md:213 | 9종 | src/core/decide.ts Outcome(7) + guard.ts busy·unreadable = 9, docs/DECISIONS.md | 맞음 |
| README.md:296 | 26개 중 6개 | 프로젝트 파일 state-loss-evidence-2026-12-19/ALTERNATIVES.md:45, DERIVE.md:21 (저장소 밖) | 맞음 |
| README.md:301 | 3경우 × 50회 × 씨앗 3개 | test/logs/twoproc-fixed.txt:19-23, twoproc-fixed2.txt:19-23, twoproc-F.txt:21-25 | 맞음 |
| README.md:304 | holdStaleMs 30분, 작업 잠금 30초 | src/journal/file.ts:82, :53 | 맞음 |
| README.md:311 | maxBuildMs 30분 | src/lock/owner.ts:19 | 맞음 |
| README.md:335 | ok 111, not ok 0, 모델 30000 | test/logs/npm-test-F.txt:3, :131 | 맞음 |
| README.md:336 | 12/12 (덤 13/13) | test/logs/mutants-F.txt:84-85 | 맞음 |
| README.md:337 | 3경우 × 씨앗 3개 50/50, 덮어쓰기·지움·버림 0 | twoproc-F.txt:21-26 (+ fixed, fixed2) | 맞음 |
| README.md:338 | 6/6, Chromium 1243 | test/logs/browser-B3-F.txt:10 | 맞음 |
| README.md:339 | 0건, 대조군 찾힘 | test/logs/browser-plaintext-F.txt:20-29 | 맞음 |
| README.md:340 | 7/7, 100회 어긋남 0 | test/logs/indexer-live.txt:20, :17 | 맞음 |
| README.md:341 | 11/11, 찬3 반1 | test/logs/browser-devnet-B4.txt:37, :51 | 맞음 |
| README.md:342 | 5/5, 찬3 반1, 남은 일지 0 | test/logs/devnet-0.1.0.txt:34-42, :216, :221-232 | 맞음 |
| README.md:343 | 12/12 대 13/13, 잘못 저장 0 | test/logs/preview-RESULT.md:4, :32 "잘못 저장 0회" | 맞음 |
| README.md:344 | 12 / 1 | test/pack/ADOPT.md:35 | 맞음 |
| README.md:348 | 33줄 | test/logs/3arm-RESULT.md:25 | 맞음 |
| README.md:353 | 3/3·3/3·2/2·3/3 | 3arm-RESULT.md:11 | 맞음 |
| README.md:354 | 3/3·3/3·2/2·4/4 | 3arm-RESULT.md:12 | 맞음 |
| README.md:355 | 2/2 ×4, 2~20초 | 3arm-RESULT.md:13 | 맞음 |
| README.md:357 | 1/1, 2/2 7분, 2/2 3~4분 | 3arm-RESULT.md:15 | 맞음 |
| README.md:358 | 무효, 유효 1, 2/2 | 3arm-RESULT.md:16 | 맞음 |
| README.md:360 | 8/8 | 3arm-RESULT.md:11-13 일반 SDK 칸 3+3+2 | 맞음 |
| README.md:361 | 12/12, 7/7, 19.5~26.5초 n=4 | 3arm-RESULT.md:19, :22 | 맞음 |
| README.md:362 | 40줄 | 3arm-RESULT.md:5 | 맞음 |
| README.md:363 | 1~4회, 동시 호출 4회 무효 | 3arm-RESULT.md:37, :28 | 맞음 |
| README.md:368 | 12/12, 0/4, 0/7 (V절 칸) | 3arm-RESULT.md:11-12, :19 | 맞음 |
| README.md:371 | 0/1, 2/2, 0/2 | 3arm-RESULT.md:15 | 맞음 |
| README.md:390 | 12/12 대 13/13 | preview-RESULT.md:4 | 맞음 |
| DESIGN.md:15 | 21.5초(18.5~22.3), 12회 중 12회, 약 1초 | preview-RESULT.md:10, :9; browser-devnet-B4.txt:53 | 맞음 |
| DESIGN.md:22 | 26 / 12~13 / 6 | 프로젝트 파일 DERIVE.md:19-21, ALTERNATIVES.md:45 (저장소 밖) | 맞음 |
| DESIGN.md:26 | 약 21초 | preview-RESULT.md:30 | 맞음 |
| DESIGN.md:32 | 15회 | 프로젝트 파일 state-loss-evidence-2026-12-19/collect-aleo.md (저장소 밖, 0.0.2 DESIGN부터 그대로) | 맞음 |
| DESIGN.md:37 | 600초 | 권장값(측정 아님) | 맞음 |
| DESIGN.md:57 | 120초 | src/guard.ts:119 | 맞음 |
| DESIGN.md:58 | 10초 | src/guard.ts:121 | 맞음 |
| DESIGN.md:88 | 7/7, 100회 | indexer-live.txt:20, :17 | 맞음 |
| DESIGN.md:93 | 1초, 120초 | src/guard.ts:122, :120 | 맞음 |
| DESIGN.md:99 | 30분 | src/lock/owner.ts:19 | 맞음 |
| DESIGN.md:101 | 6/6 | browser-B3-F.txt:10 | 맞음 |
| DESIGN.md:110 | 판정표 13줄, ok 111, 0, 30000 | docs/DECISIONS.md 2절 표 13줄; npm-test-F.txt:3, :131 | 맞음 |
| DESIGN.md:111 | 12/12 | mutants-F.txt:84 | 맞음 |
| DESIGN.md:112 | 7/7 | indexer-live.txt:20 | 맞음 |
| DESIGN.md:113 | 3경우 × 50회 | twoproc-F.txt:21-25 | 맞음 |
| DESIGN.md:116 | 5/5, 11/11 | devnet-0.1.0.txt:34-42; browser-devnet-B4.txt:37 | 맞음 |
| DESIGN.md:160 | 3경우 × 50회, 씨앗 487072·487065 | twoproc-fixed.txt:3,:19-23; twoproc-fixed2.txt:3,:19-23 | 맞음 |
| DESIGN.md:184 | 37개(0.0.2) | 옛 판 기록(0.0.2 README의 시험 개수). 지금 판 숫자 아님 | 맞음 |
| docs/DEMO.md:23 | INTRO 8·기다림 10·HOLD 10·숫자 15 s, 23–25 s | demo/run.ts:31; browser-devnet-B4.txt:53 "23.1–24.9 s" | 맞음 |
| docs/DEMO.md:28 | 20초 남짓 | browser-devnet-B4.txt:53 | 맞음 |
| docs/DEMO.md:34 | 약 25 s | browser-devnet-B4.txt:53 | 맞음 |
| docs/DEMO.md:48 | 11/11, 찬3 반1 | browser-devnet-B4.txt:37, :51 | 맞음 |
| docs/DEMO.md:49 | 0.01–0.02초 | browser-devnet-B4.txt:53 | 맞음 |
| docs/DEMO.md:50 | 23.1–24.9초, 약 1초 | browser-devnet-B4.txt:53 | 맞음 |
| docs/DEMO.md:51 | ok 111, not ok 0 | npm-test-F.txt:3 | 맞음 |
| docs/DEMO.md:52 | 12/12, 13/13 | preview-RESULT.md:4 | 맞음 |
| docs/DEMO.md:63 | 11/11 | browser-devnet-B4.txt:37 | 맞음 |
| docs/DEMO.md:93 | 약 2분 반, 75초, 24초 | browser-devnet-B4.txt:94-114 (75.0s initialize, 투표자마다 24 s) | 맞음 |


어긋남 0줄. 저장소 밖 근거 3줄(26개 중 6개 ×2, Aleo 15회): 프로젝트 파일에 있고 저장소 로그는 아니에요. 측정이 아닌 권장값 1줄(600초).

## 이번 1부에서 고친 것 (참고)

- README: 빌드는 임시 폴더에 복사해서 하라는 안내, 예시의 `ttl`(밀리초)과 `ttlSeconds`(초) 설명, `dropped`·`offline`을 보는 예시 고침(실제로 돌려 확인, pack-F.txt), `detail`은 개발자용 영어라 최종 사용자에게 그대로 보이지 말 것, Preview·로컬 devnet 인덱서 주소, `compiledContract`의 출처, V절 6칸 표, 옛 문장 정정(인덱서 전제 "실제 인덱서로 시험 안 함" → Preview 7/7, IndexedDB 평문 "코드 읽기로만" → 실제 Chromium 0건, 3군 결과 "저장소 밖" → `test/logs/3arm-RESULT.md`), 시험 결과 표를 F 로그로 바꿈. `{{C-U3 결과}}`·`{{C-V3 결과}}`는 남김.
- DESIGN: 본문을 지금 판으로 다시 쓰고 옛 판 내용은 "변경 기록" 절로 옮김. 관문 표(공개망 틈 넘음), 브라우저 탭 잠금 완료, `offline`에 시간 초과 포함, 판정표에 `foreign` 줄, `chainTime` → `chain`, 기다림은 `watchForTxData` 대신 `pollMs` 읽기, `O_EXCL` → `link()`, `ttlSeconds` 기본값("확인 필요" → 필수 값, 기본값 없음), 시험 표를 F 숫자로.
- DEMO: 숫자 장면 5줄 채움, 사전 준비 시간을 B4 기록 근거로.
- package.json: `test:browser-plaintext`, `test:twoproc`, `test:mutants`. `files`의 `docs` → `docs/*.md`(outbound 초안 제외). `npm test`의 두 repro는 이미 들어 있어 그대로.
