# virtual-user-2 (C-U3 대용 검증, 2번째 새 맥락)

- 일시: 2026-12-20 10:19~10:30 UTC. 브랜치 claude/project-thread-m2hx9r, HEAD 32e9fdc. Node v22.23.5.
- 역할: call-guard를 처음 보는 Midnight DApp 개발자. 도움 0회.
- 받은 자료(읽은 것): packages/call-guard/README.md 전체, docs/WHEN-NOT.md, docs/COMPLETION-CRITERIA.md의 C-U3 줄.
  - 읽지 않음: src/, test/, DESIGN.md, INVARIANTS.md, test/logs/, 이전 가상 사용자 로그.
  - 공개해 둘 일: COMPLETION-CRITERIA.md를 grep -A로 읽다가 C-U3 밖의 C-U4~C-O 줄과 요약도 화면에 나옴(판정에는 쓰지 않음). WHEN-NOT.md L26이 `src/guard.ts` 이름을 글로 언급하지만 파일은 열지 않음.
- 작업 폴더: /tmp/t11-user2 (패키지 복사본 /tmp/t11-user2-pkg, 앱 /tmp/t11-user2/app). 저장소 파일은 이 로그 외에 건드리지 않음.

## 한 일
1. 패키지 폴더를 /tmp로 복사(저장소에 node_modules·dist가 생기지 않게) → `npm install` → `npm pack --pack-destination /tmp/t11-user2` → tgz 생성(110 kB, 54 파일). README L20-25 그대로 통과. (README 예시는 /tmp 직접이지만 나는 /tmp/t11-user2로 지정)
2. 앱 폴더에서 `npm install <tgz>` 성공(경고 없음).
3. README L37-99 코드를 `try-call-guard.mjs`로 저장해 실행:
   - `node try-call-guard.mjs cut` → `reconcile: []`, "노드가 거래를 받음 → 여기서 프로세스를 끊어요", exit 1
   - `node try-call-guard.mjs` → `reconcile: [ 'stored (landed in block 1; saved)' ]`, `비공개 상태: { votes: 1 } / 일지: 0 건`
   - `node try-call-guard.mjs call` → callTx `{ txId, status: 'SucceedEntirely', blockHeight: 2 }`, votes 2, 일지 0건
   - README L104-115 출력과 일치.
4. 응용 1 — `dropped`: 예시의 `sdk.submitTxAsync`를 `mode==='precut'`일 때 `midnightProvider.submitTx`를 부르기 전에 `process.exit(1)` 하도록 고쳐(try-precut.mjs) 실행. journal/에 .entry 생김 → 다시 실행: `reconcile: [ 'dropped (never handed to the node)' ]`, `비공개 상태: null / 일지: 0 건`. README L250 설명과 일치.
5. 응용 2 — `offline`: 예시의 `chain.observe`가 환경변수 DOWN이면 throw 하도록 고쳐(try-offline.mjs). cut → `DOWN=1` 재실행: `reconcile: [ 'offline (no answer from the chain: fetch failed)' ]`, 일지 1건 남음, 상태 null → 인덱서 복구 뒤 재실행: `stored`, votes 1. README L219·L252와 일치.
6. `indexerUri`가 죽은 주소일 때 `callTx`(실제 createCallGuard, sdk 없이): `TypeError: fetch failed`, `e.cause.code === 'ECONNREFUSED'` 확인(README L211 맞음). `CallNotStoredError`도 `PendingCallError`도 아님(L207 맞음). (처음에 포트 9를 써서 `bad port`가 났는데 내 실수. 59999로 바꿔 확인)
7. 하지 않은 것: 진짜 투표 DApp·devnet·Preview에 끼우기, `doctor` 실행, 브라우저 진입점, `resolve`/`discard`. C-U3 통과 조건은 "투표 DApp에 끼워서" 이므로 이번 시험은 그 조건을 **부분 충족**(no-SDK 예시까지)한 것.

## README만으로 답한 내용
### 결과 9종 (최종 사용자 의미 / 개발자가 꼭 보여야 할 화면)
- stored: 요청 반영+새 비공개 상태 저장 완료 / 완료 표시.
- dropped: 노드에 안 갔거나, 체인 시간이 TTL+여유(120초) 넘도록 거래 없음·완전 실패. 이번 요청은 반영 안 됨, 상태 그대로, 일지 지움 / "다시 하기" 버튼(이중 반영 없음).
- pending: 인덱서가 "없음"이라 했지만 TTL+여유 전. 곧 확인됨 / 진행 중 표시, 같은 상태를 쓰는 버튼 잠금(누르면 PendingCallError), retryAfterMs 뒤 자동 reconcile.
- offline: 체인에 물을 수 없음 / 오프라인 표시, 같은 상태 버튼 잠금, 연결 복귀 시 reconcile. 앱을 닫아도 일지 남음.
- undecidable: 일부만 성공(FailFallible) / 같은 상태 잠금 + 운영자·개발자가 resolve()로 정하는 경로. 사용자에게 자동 선택 맡기지 않음.
- conflict: 착지했지만 그 사이 저장 상태가 바뀜 / 고르는 화면(store=그 사이 바뀐 상태 보존·이번 호출 새 상태 영구 폐기, drop=반대, 합칠 수 있으면 {set}).
- busy: 다른 탭·프로세스가 쥐고 있음(reconcile에서만) / "다른 창에서 진행 중", 잠시 뒤 자동 재시도.
- unreadable: 일지 복호화 불가(reconcile에서만) / 비밀번호 재입력, discard 전 영구 손실 경고 확인창.
- foreign: 다른 망에서 적은 항목 / 망 잘못 고르지 않았는지 확인 + discard 전 영구 손실 경고.
- 그 밖에 callTx가 던지는 것: PendingCallError(안 보냄), CallNotStoredError(보냄·미저장), CoinConflictError, JournalUnreadableError, InvariantError(버그, 멈춤), 그 외=노드에 넘기기 전 실패(다시 해도 됨).

### 쓰지 말아야 할 때 (WHEN-NOT.md + README L283-290대)
1) 비공개 상태를 "주 비밀+공개 값"으로 다시 계산할 수 있음(파생 nonce, 읽기 전용 비밀 키). 2) 잃을 비공개 상태가 없음(공개 카운터, privateStateId 없는 호출, 증인이 상태를 그대로 돌려주는 앱). 빠른 판단: 상태를 바꾸나? → 다시 계산 가능한가? → 사용자가 고른 값·누적 값이 비공개 상태에만 있으면 필요. 필요 없는 곳에 넣으면 pending 잠김(최대 TTL+여유) 손해. 기기 이동·분실, 다른 기기 변경 감지는 대상 아님.

### ttlSeconds, indexerUri
- `providers.config.ttlSeconds`: midnight-js 6이 거래 TTL을 정하는 값. 없으면 call-guard가 거래를 안 보냄. 확정 안 된 호출이 같은 상태의 다음 호출을 막는 시간이 TTL(+120초 여유)에 묶이니 짧게(예 600초). 
- `indexerUri`: 인덱서 GraphQL v4 주소. 체인 시간·거래 착지·망(0번 블록 해시)을 읽는 곳. 기기 시계 대신 체인 시간으로 "안 들어감"을 판정. 없으면 `chain`(ChainReader)을 직접 줘야 함. 죽으면 callTx는 보내기 전 오류, 보낸 뒤면 offline.

## 막힌 곳 / 추측 / README 오류
### 막힘(blocking): 없음
README만으로 설치→예시 실행→cut→restart→stored, 응용 2종까지 도움 없이 끝냄.

### 사소(minor)
1. L18-25: 설치 절차가 저장소 폴더 안에서 `npm install`을 하게 해 node_modules·dist가 저장소에 생김. "복사해서 하라"는 안내·gitignore 언급 없음(나는 /tmp 복사로 우회). 또 L23 주석은 /tmp 고정인데 L27은 다른 폴더 가능하다고만 해서 경로 선택은 내 추측.
2. L36-100: 예시의 providers에 `config.ttlSeconds`가 없는데 L133은 "있어야 한다"고 함. 예시가 되는 이유(가짜 sdk가 ttl을 직접 줌)가 안 적힘. 헷갈리지만 실행엔 영향 없음.
3. L88: 예시 `ttl`은 ms(`Date.now()+600_000`), `ttlSeconds`는 초(L133, L156). 단위 차이 주석은 L88에만 있고 둘을 연결하는 설명 없음.
4. dropped·offline을 직접 보려면 예시를 어떻게 고쳐야 하는지 README에 없음(L250/L252 설명만). 나는 sdk.submitTxAsync 앞에서 exit, chain.observe에서 throw 로 추측해 만들었고 README 설명과 일치했음. 짧은 "다른 결과 보기" 예 1~2줄이 있으면 좋음.
5. L159, L185: 인덱서 URL이 `indexer.example` / `INDEXER_GRAPHQL_URL` 자리표시자뿐. Preview·로컬 devnet의 실제 주소는 어디서 찾는지 안내 없음. `compiledContract`(L166)를 어디서 얻는지도 README에 없음(midnight-js 몫으로 추측).
6. L283, L(시험 결과 표 Preview 행): `{{C-U3 결과}}`, `{{C-V3 결과}}` 자리표시자가 그대로 남음.
7. L207-215: 오류 표가 "e.cause.code"를 말하는데 실제 Node 22에서 `e.cause`는 일반 Error(`code` 있음)로 맞았음. 다만 포트 9처럼 막힌 포트는 `bad port`로 code 없음(내 실수지만 표에 없는 경우).
8. L245-257: `detail` 문자열이 영어(`landed in block 1; saved`, `never handed to the node`)인데 README 표는 한국어 문구뿐 — 화면에 detail을 그대로 쓰면 안 된다는 말이 없음.
9. L1-3: 이름 `@proof-kit/call-guard`와 tgz 이름이 다르다는 설명은 L27에 있어 해소됨(OK).
10. 분량: README가 길고(약 300줄) 한계·불변 조건 절이 개발자 첫 읽기에 무거움. "쓰는 법"은 L129부터라 시작점이 늦음.

### 확인되어 맞았던 것
L104-115 출력, L211 ECONNREFUSED, L219 offline detail, L250 dropped, L252 offline, L117 초기화 방법, 9종 표 행 수.

## 결과
- no-SDK 예시: 성공(cut→restart→stored, call 정상). dropped·offline 응용: 성공.
- C-U3 판정 근거: 투표 DApp(실 SDK)에는 끼우지 않았음 → 통과 조건 전체는 미충족. 이번 로그는 "README만으로 no-SDK 흐름은 막힘 없이 재현 가능"의 증거.
