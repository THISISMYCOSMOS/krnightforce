# S2–S10 블라인드 세트와 측정 사전 기록 (2026-12-09)

S1(`prereg-s1.md`, 4쌍, 구멍 11개)만으로는 규모가 작다는 사용자 판단에 따라, 같은 조건의 세트 9개(S2–S10)를 더 만들어 측정 전에 봉인한 기록입니다. S1과 `prereg-s1.md`는 고치지 않습니다. 이 문서를 쓴 세션은 세트를 열지 않았고, 세트를 연 뒤에는 이 파일을 고치지 않습니다. 고쳐야 하면 새 파일로 씁니다.

## 1. 작성과 격리 기록
- 세트마다 새 맥락의 Claude Sonnet 하위 에이전트 하나가 썼습니다(9개 병렬). 받은 것은 지시문 하나뿐입니다: [blind-s2-s10-brief.md](blind-s2-s10-brief.md). 지시문에는 엔진, 공격 목록, 지원 범위, S0·S1 내용이 없습니다.
- 지시문은 쌍마다 `SCENARIO.md`를 요구합니다: 이름 있는 역할, 누가 누구에게 무엇을 증명하는지, 단계별 흐름과 회로, 숨길 값·공개 값 표와 이유, 실제 숫자. `HOLES.md`는 구멍마다 공격자 역할, 단계별 악용, 시나리오 속 사람이 입는 피해를 적습니다.
- 작성 환경: 기록 세션과 같은 클라우드 컨테이너입니다. 별도 클라우드 환경(원격 격리)으로 띄우는 것은 권한에서 거부되어 쓰지 못했습니다. 대신 작성 동안 다음을 했습니다.
  - 저장소 사본 두 개 중 하나는 지우고, 하나(`/home/claude/krnightforce`)는 빈 폴더를 덮어씌워(bind mount) 안이 보이지 않게 했습니다.
  - 프로젝트 공유 폴더(`/mnt/project-files`)도 빈 폴더로 덮어씌웠습니다.
  - 작성 모델 9개 모두 시작할 때 `ls -A /home/claude /mnt/project-files`를 찍어 보고했습니다. 9개 모두 `/mnt/project-files`는 비어 있었고, `/home/claude`에는 이름만 보이는 빈 `krnightforce`, 빈 `blind`, 설정 폴더(`.cache`, `.claude`, `.config`, `.gitconfig`, `.ssh`)만 있었습니다.
  - 이 세션의 대화 기록 폴더(`/root/.claude`)는 가릴 수 없어서 지시문으로 금지했습니다. 9개 모두 지시문 파일, 자기 작업 폴더, 컴파일러 말고는 읽지 않았고 웹 문서도 쓰지 않았다고 보고했습니다. 이 부분은 자기 보고이며 기계적으로 막은 것은 아닙니다.
- 봉인: 작성 모델이 직접 파일별 해시, 묶음(tar), 암호화를 하고 평문을 지운 뒤 해시만 돌려주었습니다. 기록 세션은 평문을 보지 않았습니다. 기록 세션은 끝난 뒤 작업 폴더와 `/tmp`에 남은 계약 파일이 없는지 찾아 확인했고, 하나(`/tmp/x.compact`, 컴파일 시험 파일로 추정)를 열지 않고 지웠습니다.
- 앞서 두 번 만든 세트는 열지 않고 지웠습니다. 1차는 저장소가 같은 디스크에 보이는 상태로 써서 격리 요구에 못 미쳤고, 2차는 구체 시나리오 기준이 지시문에 없었습니다.
- 기록 세션은 완료 기준과 `prereg-s1.md`를 읽어 엔진 수정의 주제를 압니다. 그래서 세트 본문은 쓰지 않았고, 지시문의 분야 목록과 금지 주제(S0·S1·시나리오 주제)만 정했습니다.
- 세트별 암호는 사용자만 가집니다. 저장소와 프로젝트 메모리에는 적지 않습니다.

## 2. 세트
| 세트 | 분야 | 쌍 | 작성자가 적은 구멍 |
|---|---|---|---|
| S2 | 의료·건강 | therapy-waitlist, home-lab-kit, step-challenge, physio-cap | 12 |
| S3 | 개인 금융 | credit-gate-microloan, rotating-savings-circle, remittance-pickup-limit, tax-donation-deduction | 12 |
| S4 | 일·고용 | wage-advance, contractor-timesheet, reference-credential, gig-delivery-bonus | 12 |
| S5 | 게임·대회 | fleet-duel, forecast-league, puzzle-hunt, send-ladder | 11 |
| S6 | 조직 운영 | treasury-cosign, union-dues, condo-proxy, grant-milestones | 11 |
| S7 | 상거래·물류 | gift-voucher, cold-chain-cert, coffee-origin, purchase-credit | 10 |
| S8 | 교육·자격 | theory-licence, lecture-attendance, diploma-honours, prereq-enrolment | 9 |
| S9 | 주거·보험 | parcel-registry, closing-escrow, utility-billing, home-insurance-tier | 9 |
| S10 | 신원·공공 | dating-intro, benefit-claim, border-entry, petition-signing | 11 |
| 합계 | | 36쌍, 계약 72개 | 97 |

- 72개 모두 compactc 0.36.0 `--skip-zk`로 컴파일됐다고 작성자가 보고했습니다. 세트마다 파일 21개(README, 쌍마다 구멍 판·고친 판·`privacy-spec.json`·`SCENARIO.md`·`HOLES.md`)입니다.
- 해시: [s2-s10-blind-hashes.txt](s2-s10-blind-hashes.txt). 암호화 묶음은 `bench/blind-s2/` … `bench/blind-s10/`에 있습니다.
- 구멍 수는 작성자가 적은 수입니다. 측정 뒤 사람 판정으로 뺀 것이 있으면 `prereg-s1.md` 4절처럼 두 수를 함께 적습니다.

## 3. 측정할 엔진
S1과 **같은 엔진 내용**으로 잽니다(`prereg-s1.md` 1절).

| 대상 | git 객체 해시 |
|---|---|
| `packages/proof-kit/src` 트리 | `cbe043f288e549fdb7f94311a6f56429d9f27507` |
| `plugins/proof-kit/engine/proofkit.mjs` blob | `0a49e287653268de306cf07848bdac23ab4f0474` |

- 세트를 열기 직전, 측정할 체크아웃에서 `git rev-parse HEAD:packages/proof-kit/src`와 `git rev-parse HEAD:plugins/proof-kit/engine/proofkit.mjs`를 찍어 위 값과 같은지 확인하고 결과에 붙입니다. 다르면 열지 않고 새 사전 기록을 씁니다.
- S1과 S2–S10을 같은 엔진으로 재므로 결과를 세트별로 적고 합계도 적습니다.

## 4. 측정 순서와 판정
- 세트 하나는 한 번만 엽니다. 세트마다 암호가 따로라서, 측정 세션은 그 세트의 암호만 받습니다.
- 열기 전 `.enc` 해시를, 푼 뒤 파일 21개 해시를 대조합니다.
- 순서는 S1과 같습니다. 8개 판을 돌리고 결과 파일의 sha256을 적어 봉인한 뒤에 `HOLES.md`를 엽니다.
- 범주 대응표, "표현 가능을 우선" 규칙, 대응표 밖·시험 못 함 처리, 판정 표기(J1, J2·J4, J3, J3b, J6, D3)는 `prereg-s1.md` 3·4절을 그대로 씁니다.
- 결과 문장은 세트별 "찾음 k / 표현 가능 n, 표현 불가 m, 시험 못 함 u"와 S1–S10 합계로 적고, "재현율 추정이 아님"을 밝힙니다.

## 5. 구멍 판 실패의 초벌 분류
J3b(구멍 판 실패를 사람이 하나씩 판정)의 부담을 줄이려고, `HOLES.md`를 연 뒤 실패마다 초벌 분류를 붙입니다. 분류는 아래 문자열 규칙을 스크립트로 적용하며, LLM은 분류하지 않습니다.

- 실패 하나는 (회로 c, 입력 x, 실패 종류)입니다. 같은 쌍의 `HOLES.md` 구멍 항목만 봅니다.
- **일치**: 어떤 구멍 항목의 회로 칸이 c이고, 그 항목 글에 x의 이름(witness 이름 또는 인자 이름, `witness:`/`arg:` 뺀 것)이 나옵니다.
- **불일치**: 어떤 구멍 항목의 회로 칸에도 c가 없습니다.
- **애매**: 나머지(회로는 같은데 입력 이름이 안 나옴, 회로 칸이 여러 회로를 적음 등).
- 사용자는 애매를 하나씩 판정합니다. 일치·불일치는 목록으로 훑어 보고 어느 것이든 뒤집을 수 있으며, 뒤집은 수를 함께 적습니다.
- J1의 "찾음"은 구멍마다, 최종 판정이 일치인 실패가 하나 이상 있으면 찾은 것으로 셉니다.
- 분류 스크립트는 측정 전에 커밋하고, 그 커밋 해시를 결과에 적습니다.
