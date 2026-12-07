# 인계 (2026-12-06)

다음 세션이나 다른 작업자가 이어받을 때 먼저 읽을 파일입니다. 기획의 기준은 [plan.md](plan.md), 완료의 기준은 [completion-criteria.md](completion-criteria.md)(6판, 2026-12-07 사용자 승인)입니다. 이 파일은 "지금 어디까지 왔고 다음에 무엇을 하는지"만 적습니다. 11/24판은 git 기록에 있습니다.

## 한 줄 요약

> 12/07 갱신: 완료 기준 6판, 반드시 18개 중 **8개 통과**(S0, U4, U5, J5·R2, J2·J4, D4, J6, D3). J1·J3은 S0(12/07)에서 불통과였고 새 블라인드 세트 S1로 12/11에 다시 잽니다. 일정은 완료 기준 5절이 기준이고, 아래 본문은 12/06 기록입니다.

완료 기준 4판의 반드시 15개 중 **6개 통과**(S0, U4, U5, J5·R2, J2·J4, D4)였습니다(12/06).

## 작업 규칙 (사용자와 합의한 것)

- **기준 밖 작업 금지 (2026-12-04 사용자 지적 뒤 새로 둠).**
  - 작업을 시작할 때 완료 기준의 ID를 하나 이상 밝힙니다. 예: "D4 작업입니다."
  - ID가 없는 작업은 사용자의 명시적 승인을 먼저 받고, `plan.md` 13절에 날짜와 함께 적은 뒤에 합니다.
  - 기준을 바꾸려면 5판을 새로 씁니다. 작업 도중 합격선을 바꾸지 않습니다.
  - 현황 보고는 "반드시 15개 중 k개 통과"로 합니다.
- **말투**: 사용자에게는 한국어로, 완결된 문장으로 답합니다. 화살표와 사용자가 쓰지 않은 영어 용어를 쓰지 않습니다. 에이전트 사이 지시와 검토는 영어로 씁니다.
- **판정**: 실행 결과로만 합니다. LLM은 판정하지 않습니다.
- **버그 수정 검증**: 고치기 전에 실패하고 고친 뒤 통과하는 시험을 보여야 "고쳤다"고 합니다.
- **병렬 작업 (사용자 요청 "동시에 해")**: 서로 독립인 일은 하위 에이전트에게 동시에 맡깁니다. 구현은 각자 작업 트리(`isolation: worktree`)에서 하고, 받은 결과는 주 세션이 직접 다시 돌려 본 뒤 합칩니다. 하위 에이전트의 보고는 증거가 아닙니다.
  - 주의: 작업 트리가 빈 초기 커밋에서 만들어진 적이 있습니다. 지시서에 "먼저 `git reset --hard <기준 커밋>`"을 적어 두세요. `node_modules`와 `test/fixtures/managed`는 gitignore라서 작업 트리에 따로 연결해야 합니다.
- **권한 요청 줄이기 (사용자 요청)**: PowerShell, taskkill, `/tmp`를 쓰지 않습니다. 레포와 세션 scratchpad 경로만 씁니다.
- **git**
  - main에 직접 올리지 않습니다. 지금 작업 브랜치는 `feat/setup-merkle-time`이고 `feat/engine-core`(b4b28f6) 위에 있습니다.
  - 커밋·푸시는 사용자가 요청할 때만 합니다. "ㅇㅋ", "ㄱㄱ"는 직전 제안 하나만 승인하고 커밋·푸시·삭제를 뜻하지 않습니다.
  - 이 환경의 git 사용자명이 Claude라 DCO 서명(`-s`)은 넣지 않습니다. PR 때 사용자가 서명합니다.
- **외부 게시**: 이슈나 댓글을 올리기 전에 초안을 보여 주고 승인을 받습니다.
- **비공개 자료**: 남의 레포 측정 원자료(레포 이름 포함)와 사용자의 개발 기록 원문은 레포에 넣지 않고 `private/`(gitignore)에만 둡니다.
- **Midnight 도구 사용**: `midnight` MCP와 Midnight Expert 플러그인은 사용자가 그 세션에서 "미드나잇"이라고 쓴 뒤에만 씁니다. 하위 에이전트 지시서에는 그 허락을 인용합니다.
- **Fable**: 방향이 애매할 때 조언만 받습니다. 하위 에이전트 결과 검증은 주 세션이 직접 합니다.

## 지금 상태 (`feat/setup-merkle-time`, 2026-12-06)

- 엔진 시험 83개 통과, 1개 건너뜀(약 90초). `tsc`와 biome 통과. 시나리오 벤치 정답표 모두 충족.
- **엔진**
  - 공격: A1 노출, A2 역산, A5 경로, T2 분할 witness, T4 남의 Merkle 경로. A3 연결은 없습니다.
  - 사전 준비 탐색: 생성자 인자 재탐색, witness 필드 맞추기, 푼 준비 재사용, 연결 인자, 뒤로 안 가는 블록 시각, Merkle 경로(603c7c0). 기준선 8개에서 시험 못 한 회로가 17개에서 1개로 줄었습니다. 남은 1개는 두 번째 입찰자가 필요한 `claimDeposit`입니다.
  - 판정(J5·R2, 31be5d8): 누출 설명이 허용해도 해시·커밋에서 되찾은 값은 실패입니다. 그대로 공개된 허용 값은 표시만 합니다.
  - 요약 줄(J2·J4, 7c5c8d1): 실패 수 옆에 시험 못 한 입력 수, 통째로 시험 못 한 회로 수, 엔진이 확인 못 하는 누출 설명 항목 수(`unlinkable`, `acceptedLeakage`, `vouchedBy`)를 적습니다.
  - 해시 기록(U5, 63cb133): 컴파일된 런타임 import 줄을 못 알아보면, 해시에 기대는 입력을 "hash logging unavailable"로 시험 못 함 처리합니다.
  - 종료 코드(U4, 935feaa): 0 깨끗함, 1 실패, 2 사용법·불러오기 오류, 3 실패는 없지만 시험 못 한 입력이나 회로가 있음.
- **플러그인**
  - Stop 훅(U4): git에서 바뀌었거나 새로 생긴 `.compact`를 컴파일·공격해서 실패, 시험 못 함, 컴파일 실패면 멈추지 못하게 막습니다. 같은 내용은 한 번만 검사합니다. 컴파일 뒤 요약 훅(`post-compile-summary.sh`)은 아직 `TODO`입니다.
  - `/proof:spec`: 설계표(`circuit-design.md`) 저장 단계가 있고(c037a35), 도구 목록에 Edit, Glob, Grep, Bash를 더했습니다(G2 전제).
- **블라인드 세트 S0**: Sonnet이 새 맥락에서 4쌍, 구멍 10개를 썼습니다. 엔진 작성자는 아직 내용을 열지 않았습니다. 해시는 [s0-blind-hashes.txt](s0-blind-hashes.txt)에 있습니다.

## 작업 기록이 있는 곳

- `private/session-2026-12-04/`(gitignore, 이 PC에만 있음. 푸시되지 않음)
  - `completion-criteria.md`: 완료 기준 원본. 레포 사본은 `docs/completion-criteria.md`.
  - `project-flow.md`: 흐름도 현황(15단계 중 구현됨 2, 일부 11, 안 됨 2).
  - `baseline/exp1`, `baseline/exp2`: 실험 (1)·(2) 결과와 엔진 출력(`engine/v11–v13.txt`), `exp2/RESULT.md`.
  - `baseline/s0-blind/`: **블라인드 세트. 측정일(12/11) 전까지 열지 마세요.** `HOLES.md`, `.compact`, `privacy-spec.json` 모두 해당합니다. 열면 S0와 J1, J3이 무효가 됩니다.
  - `review/`: 완료 기준 3판, Fable 검토 기록.
  - `scripts/`: 이번 세션의 보조 스크립트. `check_design.py`(설계표 검사, G1에 쓸 수 있음), `run8.sh`(기준선 8개 병렬 실행), `wsl-fixtures.sh`(WSL에서 고정물 컴파일).
- 이 PC가 아닌 곳에서 이어받으면 `private/`가 없습니다. 사용자에게 옮겨 달라고 하세요.

## 다음 할 일 (완료 기준 4판 5절 순서)

| 날짜 | ID | 할 일 | 끝난 기준 |
|---|---|---|---|
| 12/07–09 | D4 | 엔진이 낸 실패를 vitest 시험 파일(`proof-attack.test.ts`)로 내보냅니다. 예: `proofkit export <compiled-dir> --out <file>`. 시험은 플러그인 없이 `@midnight-ntwrk/compact-runtime`과 컴파일 결과만으로 같은 입력을 다시 넣어 같은 실패를 재현합니다 | **통과 (12/07, cd6b3ce).** 기준선 실패 2/2가 플러그인 없는 프로젝트의 `npm test`에서 재현(`private/…/baseline/d4/RESULT.md`). 사용자 결정으로 "고친 판에서는 그 시험이 실패" 조건은 쓰지 않음 |
| 12/10 | 고정 | 엔진 커밋을 고정하고, 지원 범위(A1, A2, A5, T2, T4)와 구멍 범주별 대응표를 측정 전에 적습니다 | 커밋 해시와 대응표가 문서에 있음 |
| 12/10 | G1, G2, G3 | 실험 (3): 우리 도구(`/proof:spec`)로 기준선 4개 주제를 처음부터 만듭니다. 절차는 `docs/baseline-runbook.md`와 같게 하고, 점검표 채점은 Codex 블라인드로 합니다 | G1: 4개 설계표 모두 witness 줄의 `bound by` 빈 칸 0. G2: 4/4 컴파일, 보증 계열 Y(#7, #9, #10) 1개 이하, 숨김 새 Y 0, 엔진 실패 0. G3: `hidden` 줄에 실패 없음, `merkle-member` 줄에 `UNBOUND` 없음 |
| 12/11 | J1, J2·J4, J3, J3b, J6, D3 | 블라인드 측정 1회. 먼저 해시를 대조합니다(`cd private/session-2026-12-04/baseline && sha256sum -c S0-HASHES.txt`, 17개 OK여야 함). 구멍 판과 고친 판 8개를 돌리고 3회 반복합니다. 그 뒤에 `HOLES.md`를 열고 실패를 하나씩 사람이 판정합니다 | 결과를 "찾음 k / 표현 가능 n, 표현 불가 m, 시험 못 함 u"로 적고 "재현율 추정이 아님"을 밝힘. J6은 3/3 동일, D3은 계약당 10초 이하 |
| 12/12 | H1–H5 | README에 한계, "통과는 안전 아님", "재현율 미측정"을 적고 문서 숫자를 맞춥니다. 기여 요건과 PR 조건 변경 기록도 적습니다 | 5/5 |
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
- **조건식 미해석**: 누출 설명의 `fact`는 조건식을 해석하지 않습니다.
- **기준 번호 부정확**: A2 실패에는 기준 4·5가 기계적으로 붙습니다.
- **두 witness를 섞는 관계**: `hash(a, b)` 같은 관계는 찾지 않습니다.

## 11/24판에서 답을 기다리던 결정 (상태 확인 필요)

아래는 11/24판에 있던 질문입니다. 그 뒤 답을 받았는지 이 세션 기록으로는 확인하지 못했습니다. 이어받는 쪽에서 사용자에게 확인하세요.
1. FAQ 후속 4개(`faq-beyond-llm.md`): 뼈대 자동 연결 일정, 컴파일러 실험 CI 시점, A6 연구 여부, 장부 타입 측정의 외부 이슈 게시.
2. T1~T3 제외와 1주차 관문 문구의 충돌(plan.md 14절).
3. 차 동호회 질문 3개의 "(제안 — 확인 필요)" 표시.
4. midnight-expert Credential Verification 패턴 버그 이슈 게시(외부 게시라 승인 필요).
