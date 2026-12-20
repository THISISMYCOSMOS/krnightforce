# call-guard 2분 데모 대본

작성: T9 갈래, 2026-12-20. 끝 기준은 [COMPLETION-CRITERIA.md](COMPLETION-CRITERIA.md)의 **C-D3**이에요.
상태: **녹화함**(2026-12-20, 0.1.0 = 8633d48, 코드는 rc5 그대로, 영어 자막 + 한국어 병기): 녹화 구간 122.4초(영상 길이 123.5초), 장면 1–3 PASS, 종료 코드 0, 자리 표시 경고 없음(`test/logs/demo-run-0.1.0.txt`). 녹화 파일은 저장소에 넣지 않고 프로젝트 파일 `call-guard-round2-2026-12-20/demo-0.1.0.mp4`에 있어요. 소리는 없고 내레이션은 자막으로 대신했어요. 숫자 장면은 3군 비교와 rc4 Preview 줄을 포함해 8줄이고 값은 C-H1 대조표와 로그에서 가져왔어요(`docs/CRITERIA-EVIDENCE.md`). 이전 녹화(61ff2ce, 115.4초)는 대체됐어요. English note: recorded on a local devnet with a test wallet daemon (not Lace); deliberate cuts; captions only, no audio; page labels are in Korean. The caption "the tab dies at the same moment" means the same step (right after submit), not the same second (left 0:34, right 0:51). Some number-scene notes (pre-0.1.0 build, final tally yes 3 / no 1, submit → saved about 1 s) appear in Korean only.

## 1. 한 줄 요약

같은 투표 DApp, 같은 지갑, 같은 로컬 devnet에서(계약 인스턴스는 좌우가 따로, 아래 2절) **제출 직후 탭이 죽으면**, 기본 SDK(왼쪽)는 표를 잃고 call-guard(오른쪽)는 다시 열었을 때 되살려요. 증명 전에 끊기면 call-guard는 `dropped`로 정리하고 다시 투표하게 해요.

## 2. 화면 구성 (좌우 나눔)

| 왼쪽 절반 | 오른쪽 절반 |
|---|---|
| **기본 SDK** (빨간 머리띠). `submitCallTx`를 그대로 부름. 기기 `L` | **call-guard** (초록 머리띠). `guard.callTx`. 장면 1–2는 기기 `R`, 장면 3은 기기 `C` |

- 왼쪽(기기 `L`)은 같은 투표 계약의 **다른 인스턴스**에 투표해요. 한 인스턴스에서 두 `voteCommit`을 동시에 넣으면 나중에 착지한 쪽이 FailFallible로 실패할 수 있어요. 가장 그럴듯한 원인은 둘이 같은 Merkle 트리에 넣기 때문이라는 것이지만 따로 증명하지 않았어요(`test/logs/demo-run.txt`: "Most likely cause … not proven separately"). 첫 녹화 시도에서 오른쪽이 그렇게 실패했고 call-guard는 설계대로 `undecidable`이라고 답했어요(`test/logs/demo-run.txt` 시도 1). 오른쪽 `R`과 장면 3의 `C`는 첫 인스턴스를 차례로 써요.
- 창마다 따로 띄운 Chromium이고, 기기마다 프로필(IndexedDB)이 따로예요. 페이지 안에서 실제 midnight-js 6 제공자, 원장 WASM, 증명 서버(:6300), 인덱서(:8088)를 써요.
- 각 페이지의 패널은 실제 값을 읽어 보여 줘요: **내 표**(이 기기의 비공개 상태), **call-guard 일지**(`pending()`), **체인**(공개 상태), 그리고 call-guard 사건 기록. 운전 스크립트가 직접 쓰는 것은 맨 위 노란 자막 한 줄뿐이에요.
- 탭이 죽으면 Chromium의 실제 "앗, 이런!" 화면이 그대로 보여요. 꾸민 화면이 아니에요.
- 마지막 숫자 장면은 화면 전체를 쓰고, 값은 이 문서의 4절 표에서 읽어요.

## 3. 대본 (녹화 기준 시각, 목표 약 110초, 상한 130초)

시각은 `demo/run.ts`의 기본값(INTRO 8 s, 끊긴 뒤 기다림 10 s, HOLD 10 s, 숫자 22 s; 0.1.0 녹화 전에는 숫자 15 s)과 B4 로그의 증명 시간(호출 하나에 약 23–25 s)으로 잡은 예상이에요. 실제 시각은 실행 로그의 `rec …s` 칸을 따라요. 좌우 증명이 한 증명 서버에서 동시에 돌기 때문에 장면 1+2가 더 길어질 수 있어요. 아래 표의 시각은 예상이고, 0.1.0 녹화의 실제 시각은 끊음 0:34(왼쪽)·0:51(오른쪽), 다시 열기 1:03, 장면 3 시작 1:13, 숫자 1:40이에요(`test/logs/demo-run-0.1.0.txt:36-63`). 좌우는 같은 단계(제출 직후)에서 끊고, 같은 시각에 끊지는 않아요.

| 시각 | 장면 | 화면 (왼쪽 / 오른쪽) | 내레이션 | 실제로 일어나는 일 |
|---|---|---|---|---|
| 0:00–0:08 | 0. 소개 | 두 창 모두 "준비됨". 내 표 `initial`, 일지 비어 있음 | "Midnight 투표 DApp이에요. 왼쪽은 기본 SDK, 오른쪽은 call-guard를 끼운 같은 앱이에요. 둘 다 '찬성'에 투표하고, 거래가 노드에 들어간 바로 그 순간 탭을 죽여 볼게요." | 투표 계약은 녹화 전에 배포·등록해 둠(사전 준비, 녹화 안 함) |
| 0:08–0:35 | 1+2. 투표 | 왼쪽 "voteCommit 시작 (증명 중…)". 오른쪽 "일지에 적음 (voteCommit, 증명 전)" → "노드에 제출됨" | "오른쪽은 증명을 시작하기 전에 먼저 일지에 적어요. 영지식 증명에 20초 남짓 걸려요. … 이제 둘 다 노드에 제출됐어요." | 좌우가 동시에 `voteCommit(true)`. 오른쪽 일지 단계는 사건에서 바로 보여 줌 |
| 0:35 | **끊음** | 좌우 모두 "앗, 이런!" (렌더러 충돌) | "지금 탭이 죽었어요. 앱이 결과를 받기 전이에요." | 왼쪽: 지갑 `submitTx`가 돌아온 직후. 오른쪽: `submitted` 사건 직후. CDP `Page.crash` |
| 0:35–0:45 | 기다림 | 죽은 탭 그대로 | "탭이 없는 동안에도 거래는 체인에 들어가요. 체인 입장에선 투표가 끝난 거예요." | 10초 기다림 |
| 0:45–0:55 | 1. 기본 SDK의 결과 | 왼쪽 다시 열림: 내 표 `initial vote=null`. 다시 투표 → "실패: failed assert: Already committed this round" | "왼쪽을 다시 열면, 이 기기는 투표한 적이 없다고 알아요. 다시 하려 하면 체인이 '이미 커밋했다'고 거절해요. 커밋은 들어갔는데 나중에 공개할 비밀이 저장되지 않았어요. 이 표는 잃었어요." | 같은 프로필로 새 탭. B4 사례 E와 같은 흐름 |
| 0:45–0:55 | 2. call-guard의 결과 | 오른쪽 다시 열림: 일지 `voteCommit:submitted`, 내 표 `initial`. 새 투표 → "새 호출 막힘". `reconcile()` → "결과: stored — landed in block N; saved". 내 표 `committed`, 일지 비어 있음 | "오른쪽은 일지에 제출된 호출이 남아 있어요. 정리 전에는 새 호출을 막고, reconcile이 체인에서 착지를 확인한 뒤 비공개 상태를 저장해요. 표가 살아 있어요." | B4 사례 A와 같은 흐름 |
| 0:55–1:05 | 잠깐 멈춤 | 좌우 결과 그대로 | "같은 단계에서 끊겼는데 결과가 달라요." | HOLD 10 s |
| 1:05–1:35 | 3. 증명 전 끊김 | 오른쪽이 기기 C로 바뀜. "일지에 적음" 직후 "앗, 이런!" → 다시 열면 일지 `voteCommit:built` → `reconcile()` → "결과: dropped — never handed to the node" → 다시 투표 → "stored" | "이번엔 증명도 하기 전에 끊어 볼게요. 노드에 간 적이 없으니 call-guard는 dropped로 정리하고, 다시 투표하면 정상으로 들어가요." | B4 사례 C와 같은 흐름. 다시 투표에 증명 약 25 s |
| 1:35–1:57 | 4. 숫자 | 화면 전체: 4절 표 | 표를 읽어요(아래 4절) | `/numbers` 페이지가 이 문서의 표를 그대로 보여 줌 |

마무리 한 줄(숫자 장면 끝에): "call-guard는 #807이 다루는 문제의 한 구현이에요. 제출 뒤 끊긴 호출을 다시 열었을 때 체인을 보고 정리해요."

말하지 않는 것: 탭을 "닫는" 장면이라는 말(데모는 탭 **충돌**을 보여 줘요. 닫힘 표현은 C-B2가 통과일 때만 써요), C-H3 grep에 걸리는 표현, 측정하지 않은 빈도나 비율.

## 4. 숫자 장면 (T13이 채움)

값은 C-H1 대조표와 같아야 해요. `〔T13〕`이 하나라도 남아 있으면 `demo/run.ts`가 화면과 로그에 "자리 표시"라고 띄우고, 그 녹화는 최종본으로 쓰지 않아요. 표 형식(머리 줄 1개 + 줄마다 `| 항목 | 값 | 근거 |`)은 스크립트가 읽으니 유지해 주세요. 3군 C 줄의 "TTL+60초"는 3군 시험 판의 여유 60초이고 0.1.0 기본값은 120초예요(60 s margin in the build used for this test; 0.1.0 defaults to 120 s). 표는 녹화 화면과 같게 두려고 고치지 않았어요.

<!-- numbers:start -->
| 항목 | 값 | 근거 (파일:줄) |
|---|---|---|
| 실제 devnet 브라우저 시험 (탭 충돌·브라우저 강제 종료·증명 전 끊김·대조군) / Real-devnet browser tests | 11/11 통과, 최종 집계 찬3 반1 (대조군 표 1개 분실) / 11/11 pass | test/logs/browser-devnet-B4.txt:37, :51 |
| 다시 연 뒤 정리(reconcile) 판정 시간 / Reconcile time after reopen | 0.01–0.02초 / 0.01–0.02 s | test/logs/browser-devnet-B4.txt:53 |
| 증명 포함 호출 한 번 (일지 → 정리) / One call with proof | 23.1–24.9초 (제출 → 저장 약 1초) / 23.1–24.9 s | test/logs/browser-devnet-B4.txt:53 |
| 단위·속성 시험 / Unit and property tests | 139 ok, 0 not ok (139개 통과, 실패 0) | test/logs/npm-test-0.1.0.txt:2 |
| 비교 시험 (기본 SDK 대 call-guard, Preview, 0.1.0 이전 판) / Plain SDK vs call-guard | 기본 SDK 12/12 분실, call-guard 13/13 복구 / plain SDK lost 12/12, call-guard recovered 13/13 | test/logs/preview-RESULT.md:4 |
| 3군 비교: 직접 일지 A·B (넘긴 뒤 끊김) / 3-arm: hand-written journals A and B | 12/12 분실, call-guard 7/7 복구 / lost 12/12 after hand-off cuts; call-guard recovered 7/7 | test/logs/3arm-RESULT.md:19 |
| 3군 비교: 33줄 일지 C (요령 앎) / 3-arm: 33-line journal C | 거래가 노드에 안 간 칸에서만 다름: C는 막힌 채 7분 넘게 잠김, call-guard는 체인 시간 TTL+60초 뒤 풀림 / differs only when the tx never reaches the node: C stays locked, call-guard releases after chain-time TTL + margin | test/logs/3arm-RESULT.md:15, :25 |
| rc4 Preview 재시험 (끊긴 12회) / rc4 Preview re-run (12 cuts) | stored 10, dropped 2; 잘못 저장·버림·덮어쓰기 0 / 0 wrong, 0 dropped-landed, 0 overwrite | test/logs/v010/RESULT-rc4.md:4, :15 |
<!-- numbers:end -->

## 5. 끊는 시점 (고정)

| 장면 | 쪽 | 끊는 순간 | 끊는 방법 |
|---|---|---|---|
| 1 | 기본 SDK | 지갑의 `submitTx`가 거래 번호를 돌려준 직후(`plain submitted` 표지) | CDP `Page.crash` (렌더러 충돌) |
| 2 | call-guard | `submitted` 사건 직후(일지가 `submitted`로 적힌 뒤) | 같음 |
| 3 | call-guard | `journal` 사건 직후(증명·제출 전, 일지 `built`) | 같음 |

- 끊는 시점은 B4(`test/browser-devnet/run.ts`, 11/11 통과)의 사례 E·A·C와 같아요.
- `submitting` 단계(번호만 적고 아직 넘기지 못한 순간)에서는 끊지 않아요(SPEC 18). 그 순간은 결과가 갈릴 수 있어 장면으로 쓰지 않아요.
- 시간 기준이 아니라 페이지가 내는 표지(콘솔 줄)를 보고 끊어서, 증명 시간이 달라도 같은 순간에 끊겨요.

## 6. 준비와 실행

### 처음 한 번
- 로컬 devnet(B4와 같은 compose): `docker compose -f test/devnet/devnet.yml -f test/devnet/devnet.override.yml up -d` — 이미 떠 있으면 그대로 써요. 내리거나 초기화하지 않아요(WORK-TRACKS 0절 6).
- 투표 계약 산출물 `test/voting/managed/voting`(B4가 쓰는 것과 같음), Playwright Chromium(`/opt/node-tools/node_modules/playwright`, 다르면 `PLAYWRIGHT_PATH`).
- 녹화하려면 `ffmpeg`와 화면(`DISPLAY`). 컨테이너에서는 `xvfb-run`.

### 지갑 나눠 쓰기 (WORK-TRACKS 0절 6)
데모는 B4 지갑(씨앗 …01, :7777)을 쓰지 않아요. `demo/wallet-daemon.ts`를 **씨앗 0…03, 포트 7787**로 스스로 띄우고 끝나면 내려요. 다른 갈래가 …03을 쓰면 `DEMO_SEED`로 바꿔요(로컬 devnet의 시작 자금 씨앗은 testkit 기준 01–04). 지갑을 나눌 수 없으면 나 → 다 → T9 → T11 → T13 순서를 지켜요.

### 명령

```sh
# 건조 실행: 페이지 번들과 숫자 표 읽기만. devnet·브라우저·거래 없음
node demo/run.ts --dry

# 리허설 (창 없이, 장면 판정만)
HEADLESS=1 node demo/run.ts

# 녹화 (컨테이너)
RECORD=demo/out/demo.mp4 xvfb-run -a -s "-screen 0 1920x1080x24" node demo/run.ts

# 녹화 (데스크톱: 화면 녹화 도구를 켜 두고)
node demo/run.ts
```

- 사전 준비(배포·투표 열기 두 번, 투표자 3명 등록)는 0.1.0 녹화 실행에서 146.6초, 약 2분 반이었어요(`test/logs/demo-run-0.1.0.txt`, 32.6초 → `REC START` 179.2초; 이전 녹화는 154초, `test/logs/demo-run.txt`). 이 부분은 녹화하지 않아요. 로그에 `REC START`가 찍힌 순간부터 녹화 구간이에요.
- 시간 조절: `INTRO_S`, `CUT_WAIT_S`, `HOLD_S`, `NUM_S`(초, 기본 22). 화면 크기: `DEMO_W`, `DEMO_H`.
- 끝나면 PASS/FAIL 3줄(장면 1, 2, 3)과 `REC END …s`가 나오고, 로그가 `demo/out/demo-run-<시각>.txt`에 남아요. 하나라도 FAIL이면 종료 코드 1이고 "do not use this recording"이 찍혀요.

## 7. 녹화본으로 쓰는 조건

1. 실행 로그에 `PASS  SCENE 1`, `PASS  SCENE 2`, `PASS  SCENE 3`이 있고 `exit=0`.
2. `REC END`가 130초 이하.
3. 숫자 장면에 자리 표시가 없음(로그에 `WARN number scene` 없음).
4. 편집은 앞뒤 자르기와 내레이션 얹기만. 장면을 합성하거나 순서를 바꾸지 않아요. 증명 대기 구간도 자르지 않아요(자르면 화면에 "편집함"을 표시).
5. 녹화 파일과 실행 로그를 함께 남겨요. 로그는 `test/logs/demo-run.txt`로 옮겨 커밋해요(그 일은 녹화하는 갈래가 해요).

## 8. 이 데모가 보여 주지 않는 것

- 실제 Lace 지갑이 아니에요. 지갑은 Node에서 도는 devnet 지갑 데몬(Lace 대용)이고, 페이지가 루프백 HTTP로 불러요.
- 비공개 상태 저장소는 B4의 작은 IndexedDB 제공자(암호화 안 함)예요.
- 다른 기기에서 바뀐 것은 감지하지 못해요. 데모의 각 기기는 자기 프로필만 봐요.
- 끊김 빈도(실제로 얼마나 자주 잃는지)는 재지 않았어요.

## 9. 파일

| 파일 | 하는 일 |
|---|---|
| `demo/run.ts` | 운전 스크립트. 사전 준비, 좌우 창 배치, 끊기, 다시 열기, 판정, 녹화(ffmpeg), 로그 |
| `demo/page.ts` | 데모 페이지. `test/browser-devnet/page.ts`를 옮겨 온 것에 화면 패널과 `?wallet=`·`?side=`를 더함 |
| `demo/wallet-daemon.ts` | 데모 지갑. `test/browser-devnet/wallet-daemon.ts`를 옮겨 온 것에 씨앗·포트 설정을 더함 |
| `test/browser-devnet/build.ts`, `idb-private-state.ts`, `shims.ts` | B4 것을 고치지 않고 가져다 씀(번들러, 비공개 상태, Node 전역 대용) |
