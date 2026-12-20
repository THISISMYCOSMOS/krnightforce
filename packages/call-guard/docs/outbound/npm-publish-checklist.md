# 초안: npm 공개 점검표 (공개하지 않음)

- 상태: **초안. 공개하지 않았어요.** `package.json`의 `"private": true`는 그대로예요. 이 점검표의 어떤 단계도 사용자 승인 기록 없이 하지 않아요(COMPLETION-CRITERIA 1절 7, C-O3).
- 이 문서는 `package.json`을 고치지 않아요. 고칠 줄은 아래에 "고칠 것"으로만 적고, 승인 뒤 `package.json` 주인(B6, 그 뒤 T13)이 고쳐요. 예외: `license` 필드와 `LICENSE` 파일은 공개와 무관한 정리라 Fable 문서 검토 전에 먼저 넣었어요(2026-12-20, 아래 1절).
- 2026-12-20 갱신(0.1.0, bca0c0e 위 문서 검토 1회차 반영, `docs/FABLE-REVIEW-DOCS.md` 권장 5): `files`를 사용자 문서로 좁힘(`dist`, `README.md`, `README.en.md`, `DESIGN.md`, `docs/INVARIANTS.md`, `docs/DECISIONS.md`, `docs/JOURNAL-FORMAT.md`, `docs/WHEN-NOT.md`; `LICENSE`·`package.json`은 npm이 자동 포함). 검토·작업 문서(`FABLE-REVIEW*.md`, `CODEX-ASTRA-TRIAGE.md`, `CRITERIA-EVIDENCE.md`, `COMPLETION-CRITERIA.md`, `WORK-TRACKS.md`)와 제출·데모 문서(`SUBMISSION.md`, `DEMO.md`), `docs/outbound/`는 안 실음. `npm pack --dry-run`(`test/logs/pack-0.1.0.txt` 덮어씀): 파일 49개, 꾸러미 127.7 kB·풀면 387.5 kB, `test/`·`src/`·`docs/outbound`·`FABLE-REVIEW*` 0개. `DESIGN.md:107`의 `docs/CRITERIA-EVIDENCE.md` 링크는 꾸러미 안에서는 열리지 않아요(저장소에서는 열림).
- 그 전 갱신(0.1.0, 커밋 819b3a6 위 검토 전 정리): `"license": "Apache-2.0"` 추가, 꾸러미 폴더에 `LICENSE`(저장소 최상위 Apache-2.0 사본) 넣음. `npm pack --dry-run`(`test/logs/pack-0.1.0.txt` 덮어씀): 파일 59개(+`LICENSE`·`README.en.md`·`docs/SUBMISSION.md`), 꾸러미 194.9 kB·풀면 573.2 kB, `test/`·`src/`·`docs/outbound` 0개. `"private": true`는 그대로.
- 그 전에 본 값(0.1.0, 커밋 8633d48): 이름 `@proof-kit/call-guard`, 버전 `0.1.0`, `"private": true`(그대로), `license`·`repository` 필드 없음, 꾸러미 폴더에 LICENSE 파일 없음(저장소 최상위에 Apache-2.0 `LICENSE`만 있음). `npm pack --dry-run`(그때의 `test/logs/pack-0.1.0.txt`, 지금은 덮어씀: 커밋 819b3a6 판): 파일 56개, `proof-kit-call-guard-0.1.0.tgz`, 꾸러미 177.0 kB·풀면 522.4 kB, `test/`·`src/`·`docs/outbound` 0개. 그래서 LICENSE도 꾸러미에 안 들어가 있어요(아래 1절에서 처리). 이 판은 아직 공개 승인이 없어요.

## 0. 공개 전에 반드시 끝나 있어야 하는 것 (하나라도 아니면 멈춤)

- [ ] 사용자 승인 기록이 있음: 누가, 언제, 어떤 버전·이름·태그로 공개를 승인했는지 한 줄. 기록 위치: `docs/CRITERIA-EVIDENCE.md`의 C-O3 줄
- [ ] 완료 기준 27개가 최종 커밋 F에서 통과이고 Fable 최종 검토가 "채택"(C-A6). 아니면 `0.1.0`이 아니라 `next` 태그의 rc로만 공개할지 사용자에게 묻기
- [ ] C-O1을 공개 48시간 안에 다시 확인: midnight-js #807이 여전히 열려 있고 공식 릴리스에 "오류 없는 끊김 복구"가 없음. 있으면 공개하지 않고 사용자 카드
- [ ] 비교 시험 뒤집는 조건 2·3이 "해당 없음"(C-V2, C-V3)

## 1. package.json (승인 뒤 주인이 고칠 것)

- [ ] `"private": true`를 지우는 커밋은 **공개 직전 마지막 커밋 하나**로 따로 만들고, 메시지에 승인 기록 위치를 적음
- [ ] `version`: 지금 `0.1.0`. 승인된 버전이 이것이면 그대로, 아니면 `0.1.0-rc.N`으로. semver의 사전 배포 표기는 `-rc.N`이 정렬이 맞음(`-rcN`은 글자 순으로 비교돼서 `-rc10`이 `-rc2`보다 앞으로 정렬됨)
- [ ] `name`: npm에서 `@proof-kit` 범위를 쓸 권한이 있는지 사용자가 직접 확인(이 점검은 자동 조회로 하지 않음: 조회 요청에 프로젝트 이름이 실림)
- [x] `license`: `"Apache-2.0"` 추가, 꾸러미 폴더에 `LICENSE` 복사(2026-12-20 완료). npm이 `LICENSE`를 자동 포함해서 `files`에 따로 적지 않아요: `npm pack --dry-run`에 `LICENSE` 11.4kB가 들어감(`test/logs/pack-0.1.0.txt`)
- [ ] `repository`, `homepage`, `bugs`: 공개 저장소 주소가 정해지면 추가. 정해지지 않았으면 비워 두고 README에 연락 방법이 있는지 확인
- [ ] `peerDependencies`: `@midnightntwrk/ledger-v9: "*"`를 시험한 범위로 좁힐지 결정(README 한계: "midnight-js 6.0.x에서만 시험", C-H2). `@midnightntwrk/midnight-js-contracts: "^6.0.0"`도 같은 기준
- [ ] `engines.node: ">=22.18"`이 README 설치 절과 같음
- [x] `files`를 사용자 문서(README 둘, DESIGN, INVARIANTS, DECISIONS, JOURNAL-FORMAT, WHEN-NOT)로 좁힐지 결정: 좁힘(2026-12-20, 위 갱신 줄). 내부 검토 문서·`docs/outbound/`는 꾸러미에 0개(pack-0.1.0.txt)
- [ ] `scripts.prepack`이 빌드를 돌림(지금 `node test/pack/build.mjs`). 공개 꾸러미에 `test/`가 안 들어가는지 확인

## 2. 꾸러미 내용 확인 (밖으로 안 나가는 명령)

- [ ] F에서 `npm test` 종료 코드 0(C-A1)
- [ ] `npm pack --dry-run`의 파일 목록을 `test/logs/pack-0.1.0.txt`의 목록(49개)과 비교(C-U1). 예상 밖 파일(로그, `.env`, 지갑 씨앗, `vote-addr.txt`, 일지 폴더) 0개
- [ ] 꾸러미 안에서 `grep -rn "seed\|mnemonic\|PRIVATE KEY"` 0건
- [ ] 꾸러미 안 import가 저장소 경로를 가리키지 않음(C-U1의 "저장소 안 경로 import 0")
- [ ] `.d.ts`가 두 진입점(`.`, `./browser`) 모두 있음
- [ ] README의 숫자가 숫자 대조표와 같음(C-H1), 과장 표현 grep 0건(C-H3)
- [ ] 저장소 밖 깨끗한 폴더에서 `npm install ./proof-kit-call-guard-<ver>.tgz` 뒤 Node·브라우저 진입점이 각각 `stored`(C-U1 로그 재사용 가능, 같은 F일 때만)

## 3. 공개 (사용자 승인 뒤, 사용자가 직접 또는 사용자 지시로)

- [ ] `npm whoami`로 공개할 계정이 맞는지 확인
- [ ] 계정에 2단계 인증이 켜져 있음
- [ ] 먼저 `npm publish --dry-run --access public --tag next`로 확인
- [ ] 실제 공개 명령과 태그는 승인 기록에 적힌 대로(rc는 `--tag next`, `latest`는 0.1.0 승인 때만)
- [ ] 공개 직후 `npm view @proof-kit/call-guard@<ver>`로 버전·파일 수 확인, 결과를 `docs/CRITERIA-EVIDENCE.md`에 한 줄

## 4. 되돌리기

- [ ] 잘못 공개했으면 72시간 안에 `npm unpublish <name>@<ver>` 가능(npm 정책). 그 뒤에는 `npm deprecate`만 가능. 같은 버전 번호는 다시 쓸 수 없음
- [ ] 되돌린 경우 `"private": true`를 다시 넣는 커밋
