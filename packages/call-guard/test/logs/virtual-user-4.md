# 가상 사용자 4 (C-U3) 로그

## 받은 자료
- /tmp/cu4/base (vote.ts, package.json, voting/voting.compact), call-guard README.md, docs/WHEN-NOT.md(열람 허용만 받음; 본 시험에서 내용은 따로 필요 없었음), 설치한 tgz 파일.
- 읽지 않음: src/, test/, demo/, DESIGN.md, INVARIANTS.md 등. (설치된 node_modules 안에 DESIGN.md 등이 같이 들어 있었지만 열지 않음.)

## 단계 (시각 = 로컬)
- 12:02:36 base를 /tmp/cu4/app에 복사, README 읽음 (출력이 길어 터미널에서 잘렸지만 설치·쓰는 법·결과 9종까지는 읽힘).
- 12:02:41~48 README "설치"대로 꾸러미를 /tmp/call-guard-build로 복사 → `npm install` → `npm pack --pack-destination /tmp` → proof-kit-call-guard-0.1.0-rc1.tgz (7초).
- 12:03:xx /tmp/cu4/app git init+base 커밋, `npm install`, compactc(/tmp/compactc-dl/compactc 0.37.0, PATH에는 없음)로 계약 컴파일, `npm install <tgz>` 성공.
- 12:03:40 vote.ts 수정: import 1, `createCallGuard(providers,{journal: FileJournalStore, indexerUri})` 1줄, 시작 때 `guard.reconcile()` 로그, `commit`을 `guard.callTx`+try/catch(PendingCallError/CallNotStoredError)로 교체, ttlSeconds 3600→600. 끊기 위한 CUT=after-submit 훅(지갑 submitTx가 노드 응답을 받은 직후 SIGKILL)도 추가(시험 도구, 가드와 무관).
- 12:03:47 deploy(b2b7dec2…) → 12:04:40 init(commit 400s/reveal 3000s) → pk → add voter (12:07).
- 12:07:18 `CUT=after-submit commit yes` → "tx handed to node 0073b57f…" 직후 프로세스 kill. call-guard-journal/에 .entry 남음.
- 12:08:09 `state` 재실행 → reconcile 결과 stored.
- 12:12 advance(commit 기간 종료 후) OK → 12:13 reveal OK → state.

## 막힌 곳
- 차단: 없음.
- 사소: (1) README 출력이 길어 도구에서 잘림(내용 문제 아님). (2) `compactc`가 PATH에 없어 /tmp/compactc-dl/compactc를 직접 씀(환경 문제, README 무관). (3) README는 "끊는 법"(노드가 받은 직후 kill)을 가짜 예시에서만 보여 주고 진짜 midnight-js에서는 지갑 submitTx를 직접 감싸야 했음(README "가짜를 진짜로 바꿀 때" 표의 midnightProvider 줄이 힌트; 도움 없이 해결). (4) 내 vote.ts 머리 주석엔 reconcile/doctor가 있으나 구현은 없어서 reconcile 호출은 내가 직접 넣음.

## 결과 줄
- `tx handed to node 0073b57f6ed88b8327ddf8c98bd02652ab288d5568e66abaa6cc9a2a0c10e26ed3 -> killing process`
- `30.36s reconcile: stored (landed in block 1057; saved)`
- `30.40s ledger state=commit yes=0 no=0 | local voterState=committed vote=true`
- `49.63s voteReveal OK SucceedEntirely 19.46 s`
- `20.91s ledger state=reveal yes=1 no=0 | local voterState=revealed vote=true`

판정: C-U3 PASS (README만으로 설치·적용·끊김→reconcile→stored→reveal에서 표 집계 yes=1).

## git diff --stat (app vs base)
```
 package.json |  1 +
 vote.ts      | 17 +++++++++++++++--
 2 files changed, 16 insertions(+), 2 deletions(-)
```
(그중 CUT 훅 시험 도구 1줄 포함, ttlSeconds 1줄 변경 포함. 가드 적용 자체는 대략 +14/−2.)
