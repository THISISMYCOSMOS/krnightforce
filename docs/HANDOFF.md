# 인계 (2026-12-09)

다음 세션이나 다른 작업자가 이어받을 때 먼저 읽을 파일입니다. 기획의 기준은 [plan.md](plan.md), 완료의 기준은 [completion-criteria.md](completion-criteria.md)(6판, 2026-12-07 사용자 승인)입니다. 이 파일은 "지금 어디까지 왔고 다음에 무엇을 하는지"만 적습니다. 12/06판과 11/24판은 git 기록에 있습니다.

## 한 줄 요약

> 완료 기준 6판, 반드시 18개 중 **7개 통과**(S0, U4, U5, J5·R2, D4, J6, D3). J1·J2·J4·J3은 S0(12/07, d167994)에서 불통과였고, 엔진 수정(PR 8)으로 새 블라인드 세트 S1을 12/11에 잽니다. 12/13 마감까지 18개 전부 통과는 어렵습니다(J1·J3은 S1 한 번의 결과로 정해지고, X1·X3은 처음 보는 사람 시험이 필요함).

## 작업 규칙 (사용자와 합의한 것)

- **기준 밖 작업 금지 (2026-12-04 사용자 지적 뒤 새로 둠).**
  - 작업을 시작할 때 완료 기준의 ID를 하나 이상 밝힙니다. 예: "D4 작업입니다."
  - ID가 없는 작업은 사용자의 명시적 승인을 먼저 받고, `plan.md` 13절에 날짜와 함께 적은 뒤에 합니다.
  - 기준을 바꾸려면 7판을 새로 씁니다. 작업 도중 합격선을 바꾸지 않습니다.
  - 현황 보고는 "반드시 18개 중 k개 통과"로 합니다.
- **말투**: 사용자에게는 한국어로, 완결된 문장으로 답합니다. 화살표와 사용자가 쓰지 않은 영어 용어를 쓰지 않습니다. 에이전트 사이 지시와 검토는 영어로 씁니다.
- **판정**: 실행 결과로만 합니다. LLM은 판정하지 않습니다.
- **버그 수정 검증**: 고치기 전에 실패하고 고친 뒤 통과하는 시험을 보여야 "고쳤다"고 합니다.
- **병렬 작업 (사용자 요청 "동시에 해")**: 서로 독립인 일은 하위 에이전트에게 동시에 맡깁니다. 구현은 각자 작업 트리(`isolation: worktree`)에서 하고, 받은 결과는 주 세션이 직접 다시 돌려 본 뒤 합칩니다. 하위 에이전트의 보고는 증거가 아닙니다.
  - 주의: 작업 트리가 빈 초기 커밋에서 만들어진 적이 있습니다. 지시서에 "먼저 `git reset --hard <기준 커밋>`"을 적어 두세요. `node_modules`와 `test/fixtures/managed`는 gitignore라서 작업 트리에 따로 연결해야 합니다.
- **권한 요청 줄이기 (사용자 요청)**: PowerShell, taskkill, `/tmp`를 쓰지 않습니다. 레포와 세션 scratchpad 경로만 씁니다.
- **git**
  - main에 직접 올리지 않습니다. 작업마다 브랜치를 만들고 PR로 합칩니다. 병합은 사용자가 승인한 PR만 합니다.
  - 커밋·푸시는 사용자가 요청할 때만 합니다. "ㅇㅋ", "ㄱㄱ"는 직전 제안 하나만 승인하고 커밋·푸시·삭제를 뜻하지 않습니다.
  - 이 환경의 git 사용자명이 Claude라 DCO 서명(`-s`)은 넣지 않습니다. PR 때 사용자가 서명합니다.
- **외부 게시**: 이슈나 댓글을 올리기 전에 초안을 보여 주고 승인을 받습니다.
- **비공개 자료**: 남의 레포 측정 원자료(레포 이름 포함)와 사용자의 개발 기록 원문은 레포에 넣지 않고 `private/`(gitignore)에만 둡니다.
- **Midnight 도구 사용**: `midnight` MCP와 Midnight Expert 플러그인은 사용자가 그 세션에서 "미드나잇"이라고 쓴 뒤에만 씁니다. 하위 에이전트 지시서에는 그 허락을 인용합니다.
- **Fable**: 방향이 애매할 때 조언만 받습니다. 하위 에이전트 결과 검증은 주 세션이 직접 합니다.

## 지금 상태 (main 520151a, 2026-12-09)

- **엔진**: main은 d167994 엔진입니다(`packages/proof-kit/src` 트리 `7fbda68`). 실험 (3)(12/10)이 끝날 때까지 바꾸지 않습니다.
  - 공격: A1 노출, A2 역산, A5 경로, T2 분할 witness, T4 남의 Merkle 경로. A3 연결은 없습니다.
  - 종료 코드(U4): 0 깨끗함, 1 실패, 2 사용법·불러오기 오류, 3 실패는 없지만 시험 못 한 입력이나 회로가 있음.
- **엔진 수정 PR 8** (`claude/engine-j1-j3`, 머리 3f036cb, 초안): S0에서 드러난 문제를 고쳤습니다. 비교식 `fact` 해석, 읽지 못하는 `fact`는 아무것도 허용하지 않고 확인 못 하는 항목으로 셈, leaf 인자 없는 Merkle 경로 시험, 앞 회로가 이미 공개한 id 재사용은 실패로 세지 않음. CI 통과. **실험 (3) 뒤, 사용자 승인으로 병합**합니다. 병합 전까지 main 플러그인은 d167994 그대로입니다.
- **플러그인**: 설치는 Claude Code 안에서 `/plugin marketplace add THISISMYCOSMOS/krnightforce`, `/plugin install proof@krnightforce`. 결과마다 뜻과 다음 행동(X2, `scripts/next-steps.mjs`), 기획 지도(X3, `scripts/plan-map.mjs`)가 병합돼 있습니다. 마감 전에는 스킬과 명령 문구를 바꾸지 않습니다(12/10 실험 (3)의 조건이 흔들림).
- **블라인드 세트**
  - S0: 12/07 측정 끝(찾음 5 / 표현 가능 7, rps-duel H2를 뺀 사용자 판정 뒤 4 / 6). 이제 블라인드가 아니고 결과를 고치지 않습니다. 해시는 [s0-blind-hashes.txt](s0-blind-hashes.txt).
  - S1: 12/08 다른 모델(Sonnet, 새 맥락)이 4쌍, 구멍 11개를 썼습니다. 해시와 암호화 묶음이 main에 있습니다(PR 10, [s1-blind-hashes.txt](s1-blind-hashes.txt), `bench/blind-s1/`). 암호는 사용자만 가집니다. **12/11 측정 전까지 열지 않습니다.**
- **사전 기록**: 실험 (3) 셈 규칙은 [prereg-exp3.md](prereg-exp3.md), S1 측정 엔진·대응표·표기는 [prereg-s1.md](prereg-s1.md).

## 작업 기록이 있는 곳

- `private/session-2026-12-04/`(gitignore, 사용자 PC에만 있음. 푸시되지 않음)
  - `baseline/exp1`, `baseline/exp2`: 실험 (1)·(2) 결과와 엔진 출력.
  - `baseline/` 아래 S0 세트와 측정 기록(사전 기록 `PREREG.md`, 실행 결과 `runs/`, `RESULT.md`). 측정이 끝나 열어도 됩니다.
  - `review/`, `scripts/`: 이전 판 완료 기준, Fable 검토 기록, 보조 스크립트(`check_design.py`는 G1에 쓸 수 있음).
- 이 PC가 아닌 곳에서 이어받으면 `private/`가 없습니다. 사용자에게 옮겨 달라고 하세요.

## 다음 할 일 (완료 기준 6판 5절 순서)

| 날짜 | ID | 할 일 | 끝난 기준 |
|---|---|---|---|
| 12/09 | X1, X3, J3b | 사용자 리허설(통과 근거 아님), 처음 보는 사람 시험, S0 구멍 판 실패 18개 사용자 판정. 실험 (3) 전에 사용자 PC 플러그인이 d167994 엔진인지 확인(`prereg-exp3.md` 1절) | 시험 기록, 판정 목록 |
| 12/10 | G1, G2, G3 | 실험 (3): `/proof:spec`으로 기준선 4개 주제를 처음부터 만듦. 절차는 `baseline-runbook.md`, 셈은 `prereg-exp3.md`. 끝난 뒤 사용자 승인으로 PR 8 병합, 병합 커밋을 `prereg-s1.md`에 추가 | G1: 빈 칸 0. G2: 4/4 컴파일, 보증 계열 Y 1개 이하, 숨김 새 Y 0, 엔진 실패 0(주제 2·4 따로, mayReveal 추가분 함께 적음). G3: 어긋남 0 |
| 12/11 | J1, J2·J4, J3, J3b, J6, D3 | S1 측정 1회와 3회 반복. 먼저 엔진 해시와 S1 해시를 대조(`prereg-s1.md` 1·2절), 실행 결과를 봉인한 뒤 `HOLES.md`를 열고 대응표로 분류, 구멍 판 실패는 사람이 판정 | "찾음 k / 표현 가능 n, 표현 불가 m, 시험 못 함 u", "재현율 추정이 아님" |
| 12/12 | H1–H5, X1, X3 | README와 문서 숫자 맞추기. X1·X3이 실패였으면 고친 뒤 다른 사람으로 다시 시험 | 5/5 |
| 12/13 | | 여유 하루 | |

## 환경 준비

- **Compact 컴파일러 0.36.0**
  - Windows PC에서는 WSL Ubuntu의 `compact`를 씁니다:
    ```bash
    wsl.exe -d Ubuntu -- bash -lc "compact compile --skip-zk \"\$(wslpath '<src.compact>')\" \"\$(wslpath '<out>')\""
    ```
  - `compact update`가 GitHub API 한도로 실패하면 릴리스 파일을 직접 받습니다: https://github.com/midnightntwrk/compact/releases/download/compactc-v0.36.0/compactc_v0.36.0_x86_64-unknown-linux-musl.zip
- **엔진 시험**:
  ```bash
  cd packages/proof-kit && npm install && COMPACTC=<compactc 경로> npm run fixtures && npx tsc --noEmit && npx vitest run
  npm run build && node dist/cli.js bench --scenarios ../../bench/scenarios --compiled test/fixtures/managed/scenarios --no-compile
  ```
- **lint**: `npx biome`는 엉뚱한 패키지(0.3.3)로 풀려 아무것도 검사하지 않습니다. 레포 루트에서 `packages/proof-kit/node_modules/.bin/biome check <파일>`을 씁니다(1.9.4). 이 PC는 `core.autocrlf=true`라 작업 트리 파일이 CRLF입니다. CRLF 오류만 나면 `tr -d '\r'`로 LF 사본을 `packages/lfcheck_tmp/`에 만들어 검사하고 지웁니다.
- **shellcheck**: 이 PC에 없습니다. 훅 스크립트는 CI(`ci-proof-kit.yml`의 plugin 작업)에서만 검사됩니다.
- **Stop 훅 시험**: Windows에서는 Git의 `usr/bin/bash.exe`로 돌립니다. `bin/bash.exe`는 `/usr/bin`을 PATH 앞에 넣어서 시험이 쓰는 가짜 `uname`을 가립니다. 훅 자체는 Windows 기본 셸에서는 아무것도 하지 않습니다(WSL 필요).
- **작업 트리 정리**: `.claude/worktrees/` 아래 하위 에이전트 작업 트리 3개와 `worktree-agent-*` 브랜치 3개가 남아 있습니다. 모두 `feat/setup-merkle-time`에 합쳤으므로 지워도 됩니다(`git worktree remove`, `git branch -d`).

## 주의할 점과 알려진 한계

- **J2 "확인 못 하는 항목"의 정의**: `acceptedLeakage`와 `vouchedBy`도 "엔진이 확인 못 함"으로 셉니다. 둘은 확인을 요청하는 항목이 아니라 설명이라서, 블라인드 측정 결과의 "표현 불가 m"과는 다릅니다. 측정 보고서에서 둘을 섞지 마세요.
- **U5의 부작용**: import 줄을 못 알아보면 사전 준비의 진행 단계 계수도 꺼집니다. 기준 밖이라 그대로 두었습니다.
- **Stop 훅 시험의 범위**: 가짜 컴파일러가 미리 만든 빌드를 복사합니다. 실제 컴파일러를 부르는 경로는 시험하지 않았습니다.
- **남은 시험 못 한 입력 10개**: 바꾸면 계약이 거부하는 입력(저장된 키, 약속 금액)과 두 신원이 필요한 회로입니다. 완료 기준 4절 "나중에"에 있습니다.
- **조건식 미해석**: d167994는 누출 설명의 `fact`를 해석하지 않고, 회로·입력이 맞으면 PARTIAL을 통째로 허용합니다. PR 8은 `이름 연산자 숫자` 형태만 해석하고, 문장은 아무것도 허용하지 않습니다.
- **기준 번호 부정확**: A2 실패에는 기준 4·5가 기계적으로 붙습니다.
- **두 witness를 섞는 관계**: `hash(a, b)` 같은 관계는 찾지 않습니다.

## 11/24판에서 답을 기다리던 결정 (상태 확인 필요)

아래는 11/24판에 있던 질문입니다. 그 뒤 답을 받았는지 이 세션 기록으로는 확인하지 못했습니다. 이어받는 쪽에서 사용자에게 확인하세요.
1. FAQ 후속 4개(`faq-beyond-llm.md`): 뼈대 자동 연결 일정, 컴파일러 실험 CI 시점, A6 연구 여부, 장부 타입 측정의 외부 이슈 게시.
2. T1~T3 제외와 1주차 관문 문구의 충돌(plan.md 14절).
3. 차 동호회 질문 3개의 "(제안 — 확인 필요)" 표시.
4. midnight-expert Credential Verification 패턴 버그 이슈 게시(외부 게시라 승인 필요).
