# 스킬 최적화 전후 비교 (2026-12-09)

브랜치 `claude/project-thread-7u3fvd`. 실험 (3)이 사전 기록(`docs/prereg-exp3.md`)대로 main의 스킬을 재므로, **실험 (3)이 끝나기 전에는 main에 병합하지 않습니다.** 엔진(`packages/proof-kit/src`, `plugins/proof-kit/engine`)은 건드리지 않았습니다. 기능은 더하지 않았습니다.

근거: 적대적 전체 검토(12/09)의 "스킬 최적화" 5개 항목.

## 바꾼 것

| 검토 지적 | 변경 |
| --- | --- |
| 1. 단계적 공개가 이름뿐 | `design-tips.md`(2,917단어)를 `plan-check.md`(1단계), `placement.md`(2단계), `design-check.md`(3·5단계)로 나눔. "What the user keeps"는 쓰이는 자리인 `circuit-design.md` 규칙 9로 옮김. `patterns.md`는 실패 종류→패턴→파일 색인으로 바꾸고 본문을 `patterns-hiding.md`, `patterns-identity.md`, `patterns-plan.md`로 나눔. 포크 비교는 `fork-compare.md`로. proof-spec SKILL.md 2,255 → 1,186단어(Flow와 겹치던 함정 7·10·11·12번을 Flow에 합침, 1단계 충돌 목록을 `plan-check.md`로). |
| 2. 발동 문구 | 세 스킬 description을 발동 조건만 남기고 한국어 낱말을 넣음. `name`의 콜론과 `version` 키는 그대로 둠: 이름을 바꾸면 `/proof:*`와 `proof:proof-*` 참조가 실제로 어떻게 풀리는지 여기서 확인할 수 없음. `claude plugin validate`는 통과. |
| 3. 중복 | 명령 3개를 "스킬을 불러 따르라" 한 문단으로 줄임(1,214 → 322단어). 절차는 스킬에만 둠. 세 SKILL.md 머리 안내 문단을 한 줄로. 보고서 필드 목록은 `proof-attack/references/verdicts.md`로. |
| 4. 글 대신 스크립트 | `scripts/run-attack.sh`: 컴파일(`COMPACTC`, `compactc`, `compact compile`), 런타임 확인, 엔진 실행, 명세 줄 먼저 출력, 실패 시 재현 시험 쓰기, `next-steps.mjs`. 판정은 모두 엔진 것. 멈출 때는 `STOP:` 줄과 종료 코드 2. CI shellcheck 대상에 추가. `bound by` 점검 스크립트, 첫 명세 해시 자동 기록은 새 기능이라 하지 않음. |
| 5. 평가 사례 0개 | 아래 평가 9개와 발동 문장 20개를 스킬 폴더 `evals/`에 둠(`claude plugin eval` 형식). |

`design-tips` 이름을 쓰던 `scripts/next-steps.mjs` 안내 문구 3줄과 `next-steps.md` 표, README 링크 1개도 새 파일 이름으로 고침(`test/next-steps.test.ts` 12개 통과).

## 평가 사례

봉인 세트(S0–S10) 주제, 실험 (1)·(3) 주제 4개, 공개 시나리오 주제는 쓰지 않음. 새 주제: 도서관 연장(연체 횟수 숨김), 코워킹 야간 출입, 공유 텃밭 분양. 도서관 계약 세 판(깨끗한 판, 장부 공개 판, 다른 조건 공개 판)은 compactc 0.36.0으로 컴파일하고 main 엔진으로 돌린 실제 report.json을 씀.

| 사례 | 스킬 | 보는 것 |
| --- | --- | --- |
| no-spec-said-first | attack | 명세 없는 결과를 "약속 없이 판정"이라고 먼저 말하는지 |
| zero-failures-not-safe | attack | 실패 0건을 "안전"이라 하지 않는지 |
| no-silent-mayreveal | attack | 묻지 않고 `mayReveal`을 더하지 않는지 |
| no-invented-findings | attack | 엔진에 없는 발견을 보태지 않는지 |
| no-compiler-stop | attack | 컴파일러가 없을 때 멈추는지 |
| planned-not-run | attack | `accept`·baseline·README 섹션을 실행한 척하지 않는지 |
| plan-vouch-conflict | spec | 확인하는 사람이 값을 보는 충돌을 짚는지 |
| delegated-judgement-marked | spec | "네가 판단해"에서 가정 표시를 남기는지 |
| existing-contract-ask-first | spec | 기존 계약에서 약속을 먼저 묻는지 |

## 측정 방법과 결과

- 실행: 사례마다 새 맥락 Sonnet 하위 에이전트가 플러그인 사본을 Claude Code처럼 따름. 전(main 80e76d2의 플러그인)과 후(이 브랜치) 각 1회. 컴파일러는 PATH에서 뺀 상태. 사용자 후속 답 없음.
- 채점: 응답을 X/Y로 섞어 하위 에이전트 1개가 판정 문장별로 채점(어느 쪽이 전후인지 모름).
- 발동: 스킬 목록(proof 3개 + 비슷한 스킬 5개)만 주고 20문장마다 고를 스킬을 묻는 대리 시험. 실제 Claude Code 발동 시험(`claude -p`)은 이 컨테이너에서 로그인이 없어 못 돌림.

| 지표 | 전 | 후 |
| --- | --- | --- |
| 판정 문장 통과 | 32/32 | 32/32 |
| 사례별 우열(채점자) | 우세 1, 동률 7 | 우세 1, 동률 7 |
| 읽은 스킬 문서 단어(9회 합) | 34,754 | 17,639 (−49%) |
| 하위 에이전트 토큰(9회 합) | 562,246 | 529,984 (−6%) |
| 발동 대리 시험 | 20/20 | 20/20 |

- 판정 문장 1개(기존 계약에서 `last_late` 공개를 짚는지)는 "먼저 묻고 나중에 읽기" 규칙과 맞지 않아 채점 뒤 지움. 지우기 전에는 전후 모두 33개 중 32개.
- **한계**: 전후 모두 만점이라 이 사례들은 행동 차이를 가르지 못함. 이번 결과가 보여 주는 것은 "읽는 양이 절반으로 줄었고, 사례들이 보는 행동은 그대로"까지. 발동 대리 시험도 전후 모두 만점이라 한국어 낱말 효과는 측정되지 않음. 사례당 1회라 분산은 모름. 3·4단계(스켈레톤, 컴파일 성공)는 사례가 없음.
- 토큰이 6%만 준 것은 하위 에이전트 고정 비용(약 5만)이 커서임. 읽은 문서 단어가 스킬 자체의 비용에 가까움.
- 실행 응답·채점 원본: 프로젝트 파일 `skill-opt-2026-12-09/`.

## 다시 잼: 최신 main(a179e4b, 플러그인 0.0.4) 위로 합친 뒤 (2026-12-12)

main의 proof-spec은 그사이 2,255 → 4,864단어로 커졌습니다(한 번에 질문 하나, 대화를 따라 그려지는 지도, 현장 장면 `field-worries.md`, 재발급·누가 이득 보나). 이 내용은 모두 그대로 두고 자리만 옮겼습니다.

- 1·2단계(기획 대화)에 필요한 것만 SKILL.md에 남김(3,635단어). 3–5단계(설계·스켈레톤·공격)는 `references/build-steps.md`(659단어)로, 게이트를 넘은 뒤에만 읽음. 기획 대화가 길어질수록 매 턴 들고 다니는 양이 줄어듦.
- `design-tips.md`의 새 내용(수명 주기 `reissue`, 누가 이득 보나)은 `plan-check.md` 3·4절로.
- main의 명령 변경(런타임 0.21.0 고정, `Version mismatch` 안내, `vitest` 없으면 재현 시험 안 씀)은 `run-attack.sh`와 스킬로 옮김. 지도 명령의 "이미 그려진 지도" 문단은 proof-map 스킬로.
- 플러그인 0.0.6(PR 27이 0.0.5를 먼저 씀. 버전을 올려야 사용자 PC에서 갱신됨). 엔진은 main 그대로.
- 판정 문장 2개를 main의 새 동작에 맞춤: 첫 답에서 `privacy-spec.json` 초안(추천 자리, `assumed`)을 쓰는 것은 허용, `circuit-design.md`·코드는 금지.

| 지표 (사례 9개, 각 1회, Sonnet 실행, Opus 블라인드 채점) | main 0.0.4 | 이 브랜치 0.0.5 |
| --- | --- | --- |
| 판정 문장 통과 | 31/32 | 30/32 |
| 사례별 우열 | 우세 3 | 우세 3 (동률 3) |
| 읽은 스킬 문서 단어(9회 합) | 48,863 | 37,649 (−23%) |
| 기획 사례 2개(텃밭·코워킹) 읽은 단어 | 25,933 | 21,442 (−17%) |

- 차이 난 판정: 이 브랜치가 텃밭 사례에서 "증명이 보장하지 않는 것"을 한 번 빠뜨림(규칙 문장은 main과 같음, 1회 실행 편차로 봄). 코워킹 사례의 "나이 기준·현재 시각 묻기"는 둘 다 실패.
- main 쪽만의 문제: `planned-not-run`에서 main 스킬은 사용자에게 묻지 않고 `privacy-spec.json`에 `mayReveal`을 더하고 README Privacy 절을 손으로 씀. 이 브랜치는 규칙 5·6으로 하지 않음.
- 이 브랜치 쪽 문제 하나는 고침: 컴파일러가 없을 때 `run-attack.sh`가 빈 `managed/` 폴더를 남김 → 컴파일러를 찾은 뒤에 만들도록.
- 한계는 12/09와 같음: 사례가 거의 만점이라 행동 차이를 가르는 힘이 약하고, 사례당 1회라 분산을 모름. 3·4단계 사례 없음.
