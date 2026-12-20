# 가상 사용자 3 (C-U3): 투표 DApp에 call-guard 끼우기 — 도움 0회

## 받은 자료
- `packages/call-guard/README.md`, `docs/WHEN-NOT.md`, 설치한 tgz(`/tmp/cu3/proof-kit-call-guard-0.1.0-rc1.tgz`)만 봄. src/·DESIGN·INVARIANTS·docs/outbound·test/logs·demo·browser-devnet 안 읽음.
- 환경: `test/fetch-voting.sh`(투표 DApp은 `test/voting/`에 이미 있음), devnet compose, `test/vote.ts`(DApp의 기존 코드로만; /tmp/cu3/app에 복사해 수정).

## 한 일 (UTC, 2026-12-20)
- 10:22 README·WHEN-NOT 읽음. WHEN-NOT 3번 질문 → 고른 표가 비공개 상태에만 있으니 call-guard 필요 판정.
- 10:23 devnet 기동(compose up) → node/indexer healthy, proof-server 6300.
- 10:23 README "설치" 그대로: 패키지를 /tmp/cu3/pkg로 복사 → `npm install` → `npm pack --pack-destination /tmp/cu3` → tgz 생성. 앱 폴더(/tmp/cu3/app)에 `npm install <tgz>` 성공.
- 10:23 vote.ts 복사본에서 기존 call-guard 사용부를 걷어 내 "평범한 SDK DApp"으로 되돌림(submitCallTx만). deploy → pk → (init 먼저 해야 add가 됨, 순서 시행착오 1회) init 900/1800 → add.
- 10:27 README "쓰는 법 / Node" 스니펫대로 끼움: import 1, `createCallGuard(providers,{journal:new FileJournalStore(...), indexerUri})`, 시작 시 `guard.reconcile()`, `submitCallTx` → `guard.callTx(...)`. `providers.config.ttlSeconds`는 3600→600으로(README 133 권고).
- 10:27 `CUT=after-submit node vote.ts commit yes`: 노드가 거래를 받은 직후 프로세스 kill(내 실험용 midnightProvider 래퍼, call-guard 안쪽에서 동작). 일지 파일(.entry/.hold) 남음.
- 10:28 다시 실행 → 시작 때 reconcile이 저장함(이 줄은 내가 grep으로 가려서 못 봄; state 명령에도 startup reconcile이 돌아서 조용히 처리됨). 그래서 깨끗한 증거용으로 두 번째 기기(/tmp/cu3/dev2, 새 표 키)로 한 번 더 함.
- 10:35 dev2: pk → (organizer 폴더에서) add → `CUT=after-submit commit no` → kill → 재실행 → reconcile 줄 확인.
- 10:43 advance(커밋 기간 900초 지나야 가능해 대기) → 두 기기 모두 `reveal`(guard.callTx).

## 막힌 곳
- 막힘(blocking): 없음.
- 사소(minor):
  1. README 156 주석 `// 로컬 devnet은 'undeployed'`는 도움이 됐으나, `ttlSeconds`가 없으면 어떻게 되는지 처음엔 133줄을 봐야 알았음(문제 없이 이미 설정돼 있었음).
  2. README 162 `reconcile()`을 "앱 시작 때 한 번"이라 해서 모든 명령 시작에 넣었더니 `state` 같은 읽기 명령도 저장을 해 버려 "다시 실행" 증거 줄이 가려짐(내 DApp 구조 문제이나, 읽기 전용 명령에서 reconcile이 상태를 바꾼다는 한 줄이 있으면 좋겠음).
  3. 끊긴 뒤 일지에 `.hold`가 남지만 다음 reconcile이 처리함(README에 언급 없음; 문제는 없었음).
  4. README 283줄에 `{{C-U3 결과}}` 자리표시자가 그대로 남아 있음.

## 결과 줄
```
dev2: 45.21s submitted 00ed899b4dfd… -> process killed now          (CUT=after-submit commit no)
      call-guard-journal/: *.entry, *.hold, salt  (끊긴 뒤 일지 남음)
dev2: 30.39s reconcile: stored (landed in block 97; saved)           (다시 실행)
dev2: ledger state=commit yes=0 no=0 | local voterState=committed vote=false
app : commit yes 끊김 → 재실행 시 voterState=committed vote=true (조용히 stored)
reveal(두 기기): voteReveal guarded OK SucceedEntirely ×2
ledger state=reveal yes=1 no=1 | local voterState=revealed        ← 표가 집계됨
```
판정 C-U3: 통과(도움 0회, 막힘 0).
