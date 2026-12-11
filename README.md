# Midnight Proof Kit

Midnight 앱을 Claude와 대화로 기획하는 동안, 값마다 **내 기기에만 남는지, 조건만 증명되는지, 체인에 공개되는지**를 지도로 그려 주는 Claude Code 플러그인입니다. 기획이 바뀌면 지도가 그 자리에서 다시 그려지고, 계약 코드가 생기면 같은 지도에 실행 결과가 찍힙니다.

![Proof Kit 흐름 한눈에. 01 대화 첫 답: 사용자가 /proof:spec으로 판매자 신뢰 배지 앱을 말하면, Claude가 계획 초안을 저장하고 질문 하나(거래 건수와 평점이 진짜라는 것은 누가 보증하나요?)를 묻고, 지도에는 위치 미정 값 5개가 경계선 위 점선으로 뜸. 02 답 하나: 사용자가 "구매자한테는 기준을 넘는다만 보이면 돼"라고 답하자 지도가 다시 그려져 거래 건수와 평균 평점은 왼쪽 비공개에, 체인에는 "조건만 증명 · 거래 건수 20 이상" 같은 파란 칸만 남고 위치 미정이 1개로 줄어듦. 03 코드가 생긴 뒤: 같은 배지 앱을 엔진이 69회 실행했고, 지도 헤드라인이 "테스트한 범위에서 약속과 다른 값이 없었습니다"](docs/media/flow-overview.png)

위 그림의 왼쪽은 실제 대화에서 줄여 옮긴 말이고, 오른쪽은 그 대화에서 저장된 명세와 실행 결과를 `plugins/proof-kit/scripts/plan-map.mjs`가 그린 실제 지도입니다([세 장면으로 보기](#세-장면으로-보기)).

> 상태: 개발 중(0.0.1). 이 README는 기획 대화 보강(PR 14)과 지도 디자인 브랜치가 `main`에 병합된 뒤의 동작을 설명합니다. 두 작업은 아직 병합 전입니다. 지도가 저절로 다시 그려지는 동작은 클라우드 작업 환경에서 실제 플러그인 스크립트를 실행해 확인했고, 사용자 PC의 실제 Claude Code 대화에서는 아직 확인하지 않았습니다.

**목차:** [왜 만들었나](#왜-만들었나) · [세 장면으로 보기](#세-장면으로-보기) · [기획 대화가 묻는 것](#기획-대화가-묻는-것) · [지도 읽는 법](#지도-읽는-법) · [실행 확인](#실행-확인) · [시작하기](#시작하기) · [측정 결과](#측정-결과) · [한계와 범위 밖](#한계와-범위-밖) · [참고](#참고)

## 왜 만들었나

이 프로젝트를 만든 사람의 첫 Midnight 앱은 운전자가 보험사에 운전 점수만 보내는 앱(drivacy)이었습니다. 끝나고 돌아보니 크게 두 곳에서 막혔습니다.

- 운전 기록을 가입자 폰이 만들었는데, 그 기록이 진짜인지 아무도 보증하지 않았습니다.
- 가입자마다 계약을 따로 올려서, 숨기려던 운행 횟수와 시간대가 체인에 드러났습니다.

둘 다 코드를 쓰기 전, 기획 단계에서 정해야 하는 문제였습니다. 일반 앱 기획에는 "이 값은 누구 기기에 남나, 조건만 증명하나, 체인에 올라가나", "이 입력은 누가 보증하나" 같은 질문이 없습니다. 그리고 회로 설계는 눈에 보이지 않아서, 어디서 무엇이 새는지 기획하는 동안 알아채기 어렵습니다. 하나 더 있었습니다. 숨김의 이득이 가입자에게만 있었습니다.

Proof Kit은 이 문제들을 기획 단계에서 돕습니다. 기획 대화에서 Midnight에서만 생기는 질문을 하나씩 묻고, 답할 때마다 값의 자리를 지도에 그립니다. 코드가 생긴 뒤에는 계약을 실제로 실행해서, 지도에 적은 약속과 실행 결과가 다른 값을 같은 그림에 빨갛게 표시합니다.

## 세 장면으로 보기

아래 화면은 모두 `plan-map.mjs`가 그린 지도를 지금 확정한 디자인으로 캡처한 것입니다. 1~3은 판매자 신뢰 배지 앱을 `/proof:spec`으로 기획한 대화(2026-12-09 두 번째 비교 검증, 당시 커밋 3fa11c2)에서 저장된 명세와 실행 결과입니다. 이 대화는 "첫 답에 값마다 추천 자리를 먼저 채운다"는 규칙을 넣기 전이라, 첫 지도에 위치 미정 값이 많습니다.

**1. 기획 중.** 첫 답부터 지도가 생깁니다. 대화에 나온 단계와 값이 올라오고, 아직 자리가 정해지지 않은 값은 가운데 경계선 위에 연한 파란 점선으로 남습니다. 헤드라인은 남은 결정의 개수입니다.

![기획 중인 지도. 헤드라인 "기획 중 · 위치 미정 5개 · 미결정 사항 1건 · 수명 주기 답변 없음 1건". 단계 01 판매자의 실제 거래 건수와 평점 보증(앱 운영자), 02 신뢰 배지 받기(판매자), 03 판매자 배지 확인(구매자). 경계선 위에 거래 건수, 평균 평점, 자격 난수, 판매자 비밀, 판매자 앱 계정이 연한 파란 점선으로 위치 미정](docs/media/map-1-planning.png)

**2. 답 하나에 자리가 잡힘.** 사용자가 "구매자한테는 기준을 넘는다만 보이면 돼"라고 답하자, Claude가 명세 파일(`privacy-spec.json`)을 저장했고 지도가 다시 그려졌습니다. 거래 건수와 평균 평점은 왼쪽(비공개: 내 기기와 증명 내부)에 남고, 오른쪽(공개: 누구나 볼 수 있는 체인 기록)에는 "기준 이상"이라는 조건만 파란 칸으로 올라갑니다. 위치 미정은 5개에서 1개로 줄었습니다. 코드가 없으므로 모든 값은 아직 실행 전입니다.

![답 하나 뒤의 지도. 헤드라인 "기획 중 · 위치 미정 1개 · 수명 주기 답변 없음 1건". 단계 02 신뢰 배지 받기와 03 판매자 배지 확인에서 거래 건수와 평균 평점이 왼쪽 비공개, 오른쪽에 "조건만 증명 · 거래 건수, 20 이상", "조건만 증명 · 평균 평점 (x10), 45 이상" 파란 칸. 단계 미지정 줄에 자격 난수, 판매자 비밀, 운영자 비밀 키, 경계선 위에 판매자 앱 계정 하나만 점선](docs/media/map-2-placed.png)

**3. 실행 결과.** 계약 코드가 생기면 엔진이 계약을 실행하고, 결과가 같은 지도에 찍힙니다. 같은 배지 앱을 69회 실행했고, 테스트한 범위에서 약속과 다른 값은 없었습니다. 테스트하지 못한 1건은 따로 표시됩니다.

![같은 배지 앱의 실행 결과 지도. 헤드라인 "테스트한 범위에서 약속과 다른 값이 없었습니다.", 실행 69회 · 테스트 안 함 1건. 비공개 6개, 공개 4개 · 조건 2개. 단계 01 운영자가 전체 판매자의 거래 건수와 평점을 한 묶음으로 보증, 02 신뢰 배지 받기와 갱신에서 거래 건수와 평균 평점은 비공개, 체인에는 조건만 증명과 배지 전용 번호](docs/media/map-3-run.png)

**약속과 다를 때.** 아래는 다른 대화에서 만든 티켓 계약입니다. 일반 Claude가 쓴 계약에, 나중에 "좌석 번호는 숨김, 입구 직원만 봄"이라는 명세를 붙여 실행했습니다. 그 대화의 사용자는 좌석을 숨기라고 말한 적이 없고, Claude도 묻지 않았습니다. 좌석 번호 원래 값이 체인에 그대로 남아 빨간 칸이 되었고, 펼치면 실제 결과, 약속, 다음 행동, Claude에게 붙여 넣을 수정 요청이 나옵니다.

![실행 결과 지도. 헤드라인 "약속과 다르게 처리된 값 1개", 실행 266회. 단계 01 티켓 발급에서 좌석 번호가 빨간 테두리, 빨간 화살표가 경계선을 넘어 "좌석 번호 · 원래 값이 체인에 그대로 남음". 펼침: 실제 결과 "체인에 좌석 번호 값의 평문이 그대로 남습니다", 약속 "좌석 번호는 장부에서 숨김, 입구 직원만 봄", 다음 행동, 수정 요청 복사 칸](docs/media/map-4-mismatch.png)

이 화면을 읽기 쉽게 하려고 명세에 단계 이름과 값 이름(`story`)을 붙이고, 숨김 이유(`hidden[].why`)를 원문 "user: hide the seat number; gate staff may see it"에서 한국어로 바꿨습니다. 엔진은 `story`를 읽지 않고 `why`로 판정하지 않으므로 실행 결과는 같습니다.

## 기획 대화가 묻는 것

`/proof:spec 중고 거래 판매자 신뢰 배지 앱`처럼 한 줄로 시작합니다. 첫 답에서 Claude는 앱을 한 문장으로 다시 말하고, 대화에 나온 값마다 추천 자리를 먼저 채운 명세 초안을 저장합니다. 그래서 첫 답부터 지도가 있고, 사용자는 빈칸을 채우는 대신 추천을 보고 고치면 됩니다. 추천으로 정한 자리는 명세에 `assumed`로 남고, 회로 설계 전에 한 번 모아서 확인합니다.

그다음은 한 답에 질문 하나씩 묻습니다. 중심은 아래 네 가지 Midnight 질문이고, 사용자층, 기능, 화면, 수익 모델 같은 일반 기획 질문은 묻지 않습니다.

| 순서 | 질문 | 답이 채우는 곳 |
| --- | --- | --- |
| 1 | 이 값은 어디에 두나요? 내 기기에만, 조건만 증명, 체인에 공개 | 값이 지도의 왼쪽이나 오른쪽으로 이동 |
| 2 | 이 문장이 회로 하나로 되나요? 합계, 비교, 현실 사실, 취소 같은 문장은 회로 하나로 안 되는 경우가 많습니다 | 기획 문장의 `미결정` 표시가 풀림 |
| 3 | 탈퇴, 폰 분실, 재발급 때 숨긴 값은 어떻게 되나요? | 수명 주기 줄 |
| 4 | 이 숨김으로 누가 이득을 보나요? 서로 같이 지킬 수 없는 약속은 없나요? | 숨김의 이득 줄, 약속 충돌 |

이 넷 말고도 확인 질문이 있습니다. 누가 무엇을 알게 되는지 표가 맞는지, 첫 답에서 가정한 현장 설정이 맞는지, 추천으로 정한 결정을 바꿀지, 약속끼리 부딪히면 어느 쪽을 고를지, 회로 설계 단계에서 연결되면 안 되는 행동과 입력마다 누가 보증하는지입니다. `circuit-design.md`의 "누가 보증하나"(`bound by`) 칸이 비면 Claude는 멈추고 묻습니다.

다음 질문은 지도의 `먼저 정할 것` 목록과 `위치 미정` 값에서 고르고, 답 끝에 "남은 것: 미결정 1건, 수명 주기 2칸"처럼 남은 개수를 적습니다. 같은 항목은 한 번까지만 되묻고, 그 뒤는 추천으로 정한 뒤 다음으로 넘어갑니다.

질문을 이렇게 좁힌 이유는, 일반 기획 질문은 어느 도우미에게서도 받을 수 있지만 이 넷은 Midnight 앱에서만 생기고 첫 앱에서 실제로 무너진 곳이기 때문입니다. 4번은 drivacy에서 숨김의 이득이 가입자에게만 있었던 경험에서 나왔습니다.

대화가 끝나면 `privacy-spec.json`(값마다 자리와 이유), `circuit-design.md`(회로별 설계표, 입력마다 무엇이 묶어 주는지), 컴파일되는 `.compact` 뼈대가 남습니다.

## 지도 읽는 법

| 모양 | 뜻 |
| --- | --- |
| 가운데 파란 세로선 | 왼쪽은 비공개(내 기기와 증명 내부), 오른쪽은 공개(체인 기록) |
| 테두리만 있는 칸 | 비공개 값 |
| 파란 칸 | 체인에 남는 값, 또는 조건만 증명한 결과 |
| 연한 파란 점선 칸 | 아직 자리가 정해지지 않은 값 |
| 흐린 칸 | 실행했지만 테스트하지 못한 값 |
| 빨간 칸과 빨간 화살표 | 약속과 다르게 처리된 값(실행 결과가 있을 때만) |

- 단계는 위에서 아래로 01, 02, 03 순서입니다. 단계 이름 아래에 그 단계를 하는 사람이 적힙니다.
- 기획이 바뀌면 바뀐 값만 새 자리로 움직이고 `방금 변경됨`이 붙습니다.
- 위쪽 탭은 기획 문장, 값 배치, 실행 결과입니다. 값 칸을 누르면 그 단계 아래에 자세한 내용이 열리고, 코드 이름은 여기에만 나옵니다.
- "약속과 다른 값이 없다"는 엔진이 시험한 범위에서 재현되지 않았다는 뜻이지, 안전하다는 뜻이 아닙니다. 지도는 테스트하지 않은 범위를 늘 함께 보여 줍니다.

**저절로 다시 그려지는 때.** Claude가 `privacy-spec.json`을 저장(Write, Edit)하면 훅이 같은 폴더에 `privacy-map.html`을 다시 그립니다. AI 호출 없이 스크립트가 그리므로 같은 명세는 늘 같은 배치로 나옵니다. 브라우저에 열어 둔 지도는 2초마다 바뀌었는지 확인하고 바뀌었으면 새로 고칩니다. 계약을 고친 뒤 Claude가 작업을 끝낼 때는 Stop 훅이 계약을 실행하고 같은 지도에 결과를 채웁니다. 처음 한 번 지도 파일을 브라우저로 여는 것은 직접 해야 하고, 편집기에서 명세를 손으로 고치면 훅이 돌지 않습니다.

디자인은 Midnight 공식 문서 사이트의 테마(어두운 바탕, 가는 선, 직각, Midnight 파랑 #0000FE를 중심으로 한 파랑 계열)를 따르고, 빨강은 약속과 다른 값에만 씁니다. 글꼴은 Pretendard(한글), Outfit(계약 이름), JetBrains Mono(코드)이며 지도 HTML 안에 들어 있어 인터넷 없이도 똑같이 보입니다. 원칙은 [map-visual-design.md](docs/map-visual-design.md)에 있습니다.

## 실행 확인

계약 코드가 생긴 뒤의 일입니다. 엔진은 계약을 `compact compile --skip-zk`로 컴파일한 JS를 프로젝트의 `@midnight-ntwrk/compact-runtime`으로 Node에서 실행합니다. 비공개 입력을 하나씩 바꿔 여러 번 실행하고, 체인 장부에 남는 기록을 비교합니다. 판정은 실행 결과로만 하며 LLM은 판정하지 않으므로, 같은 입력에는 같은 결과가 나옵니다. ZK 증명은 만들지 않습니다.

- `/proof:attack`: 직접 실행합니다. 실패가 있으면 실패마다 다시 실행해 볼 수 있는 vitest 파일(`proof-attack.test.ts`)도 씁니다.
- Stop 훅: Claude가 `.compact` 파일을 바꾸고 작업을 끝내려 하면 컴파일하고 실행합니다. 약속과 다른 값, 테스트하지 못한 입력, 컴파일 오류가 있으면 한 번 멈추고 알립니다.
- `/proof:map`: 지도를 직접 다시 그립니다. 두 설계안의 실행 결과를 나란히 볼 수도 있습니다.

엔진이 확인하는 다섯 가지는 아래 [공격 목록](#공격-목록)에 있습니다. 코드만 읽어서는 확정하기 어려운 경우에 쓸모가 있습니다. 예를 들어 [split-witness](bench/scenarios/split-witness) 계약을 새 Claude 대화에 주고 프라이버시 흐름을 물었을 때(2026-12-06) 답은 "생년 숫자는 체인에 나오지 않고, 나이 조건은 의도대로 동작한다"였습니다. 엔진은 같은 회로가 생년과 패스 비밀을 두 번 읽어서, 두 번째에 다른 값을 넣어도 통과한다는 것을 실행으로 보였습니다(실패 2건, 고친 버전 0건). 같은 비교에서 차 동호회 계약은 Claude도 결함 2건을 모두 맞혔습니다.

<details>
<summary>split-witness 터미널 출력</summary>

![split-witness 취약 버전 실행 출력. redeem 회로에서 birth_year와 pass_secret이 FAIL unbound, 마지막 줄 2 failure(s), 종료 코드 1](docs/media/attack-split-holed.png)

![split-witness 수정 버전 실행 출력. 0 failure(s), 종료 코드 0](docs/media/attack-split-fixed.png)

</details>

[midnight-expert](https://github.com/midnightntwrk/midnight-expert)(Midnight Foundation의 공식 Claude Code 플러그인 모음)의 `/audit-compact`는 코드를 읽고 위험 가능성을 짚습니다. Proof Kit은 그 전 단계인 기획과, 비공개 값이 실제로 어디에 남는지를 맡습니다. 사칭과 권한은 midnight-expert 범위로 두었습니다.

## 시작하기

### 준비물

- Claude Code (Windows는 WSL에서. Windows 기본 셸에서는 훅이 동작하지 않습니다)
- Node 22 이상
- 실행 확인을 쓸 때만: Compact 컴파일러 0.36.0과 프로젝트의 `@midnight-ntwrk/compact-runtime`. 컴파일러는 [공식 설치 스크립트](https://github.com/midnightntwrk/compact/releases)로 `compact`를 설치한 뒤 `compact update 0.36.0`을 실행합니다. GitHub API 요청 한도에 걸리면 [0.36.0 릴리스 파일](https://github.com/midnightntwrk/compact/releases/tag/compactc-v0.36.0)을 내려받아 `compactc`가 있는 폴더를 `PATH`에 추가합니다. 런타임은 `npm install @midnight-ntwrk/compact-runtime@0.21.0`으로 버전을 맞춰 설치합니다. 버전 없이 설치하면 더 새 런타임(0.22.0)이 깔리는데, 이 런타임은 컴파일러 0.36.0이 만든 계약을 거부해 실행 확인이 되지 않습니다.

기획과 지도만 쓸 때는 컴파일러와 런타임이 없어도 됩니다.

### 설치

Claude Code 안에서 두 줄을 입력합니다.

```
/plugin marketplace add THISISMYCOSMOS/krnightforce
/plugin install proof@krnightforce
```

터미널에서는 `claude plugin marketplace add THISISMYCOSMOS/krnightforce`, `claude plugin install proof@krnightforce`로 같은 일을 합니다. 엔진은 플러그인 안에 한 파일로 들어 있어 따로 설치하지 않습니다.

이미 설치했다면 `/plugin marketplace update krnightforce`와 `/plugin update proof@krnightforce`로 새 판을 받고 Claude Code를 다시 시작합니다. 업데이트는 플러그인 버전 번호가 바뀐 판만 받습니다.

### 실행

```
/proof:spec 중고 거래 앱. 판매자가 거래 건수와 평점이 기준 이상이라는 것만 보여 주고, 실제 숫자는 숨기고 싶어.
```

첫 답이 오면 명세 옆에 생긴 `privacy-map.html`을 브라우저로 한 번 엽니다. 그 뒤로는 대화하는 동안 지도가 저절로 바뀝니다. 이미 계약이 있으면 `/proof:attack src/my.compact`로 실행 확인부터 시작해도 됩니다.

## 측정 결과

숫자는 모두 있는 그대로 적습니다. 진 것과 비긴 것도 함께 적습니다. 아래 대화 시험의 사용자 역할과 채점은 모두 모델이 했고, 사람이 직접 써 본 시험은 아직 없습니다.

**지도만 보고 서비스 흐름 읽기 (2026-12-10).** 새 시나리오 6건, 핵심 단계 41개. 지도만 본 읽는 사람(모델 3명)이 단계를 맞게 읽은 비율입니다. 판 이름을 모르는 채점자 한 명이 채점했고(사생활 세부가 빠져도 어긋나지 않으면 맞음으로 셈), 사전 기록이 있습니다.

| 그림 | 맞게 읽음 |
| --- | --- |
| 새 지도(확정 디자인 전 흐름판) | 39/41 (0.95) |
| 이전 지도 | 39/41 (0.95) |
| 일반 Claude에게 "흐름을 HTML 그림 한 장으로" 요청한 그림 | 41/41 (1.00) |

세 그림 모두 천장에 가까워 우열을 가르지 못했습니다. 흐름을 읽게 하는 데는 일반 Claude 그림도 충분하다는 뜻입니다.

**새는 값 찾기, 수정 뒤 바뀐 점 알아채기 (2026-12-10, 시범).** 같은 엔진 보고서를 지도와 일반 Claude 그림으로 보여 주고 읽는 사람(모델 1명)에게 물었습니다. 새는 값 찾기는 둘 다 3/3, 바뀐 점 알아채기는 둘 다 6/6으로 같았습니다. 일반 그림 쪽은 정답 목록 밖의 실제 변화까지 더 적었고, 지도 쪽 답에는 "변경됨 표시는 있는데 무엇이 바뀐 건지 불분명"이 나왔습니다. 시범 두 번 모두 만점이라 이 설계로는 차이를 잴 수 없었고, 본 측정은 하지 않았습니다. 그림을 읽는 정확도는 지도의 차이가 아닙니다.

남는 차이는 정확도 밖에 있습니다. 지도는 AI 호출 없이 스크립트가 늘 같은 배치로 다시 그리므로, 고칠 때마다 같은 자리에서 비교되고 실행 결과가 같은 화면에 찍힙니다. 일반 그림은 매번 Claude를 다시 불러 새 배치로 그려야 합니다. 이 차이도 따로 재지는 않았습니다.

**기획 대화 비교, 시나리오 10건 (2026-12-09).** `/proof:spec`(당시 커밋 aae0049)과 일반 Claude(흐름 그림도 요청)를 같은 시나리오 10건으로 비교했습니다.

| 지표 | Proof Kit | 일반 Claude |
| --- | --- | --- |
| 놓치면 안 되는 점 잡기 | 54/68 (엄격 재채점 51/68) | 55/68 (엄격 재채점 54/68) |
| 틀린 확신(함정)에 빠진 수 | 0 | 3 |
| 사용자가 말하지 않은 걱정 끌어내기(시나리오당) | 2.9 | 3.9 |
| 마지막 그림만 보고 흐름 읽기 | 54/73 (0.74) | 68/73 (0.93) |
| 답 길이 | 일반 Claude의 약 44% | |

사전에 정한 핵심 기준(잡기에서 0.20 이상 앞서기, 걱정 끌어내기에서 같거나 앞서기)은 둘 다 통과하지 못했습니다. 틀린 확신은 건수 자체가 작습니다. 시험 결함도 있었습니다. 판 이름 가리기가 완전하지 않았고, 가/나 순서가 무작위가 아니었고, 사용자 역할과 채점을 같은 모델이 했습니다.

**기획 대화 비교, 2개 주제 (2026-12-09, 커밋 3fa11c2, 독립 검토 전 초안).** 위 세 장면 1~3을 가져온 비교입니다. 티켓과 판매자 배지 두 주제에서 일반 Claude에게는 HTML 그림도 함께 요청했습니다. 두 대화 기록을 읽은 사람(모델 3명씩, 6번)은 6번 모두 일반 Claude 쪽을 더 낫다고 골랐습니다. Proof Kit은 숨은 바람을 덜 끌어냈고(티켓 2/5 대 5/5, 배지 2/6 대 5/6), 다루지 못한 바람이 더 많았고(6 대 1, 9 대 6), 나중 변경이 약속을 깨는 장면을 지도에 보여 주지 못했습니다. 답 길이는 일반 Claude의 0.35~0.55배, 질문은 답마다 1개 남짓이었습니다.

이 두 비교 뒤에 지도를 흐름 중심으로 바꾸고, 질문을 Midnight 질문 넷으로 좁히고, 다음 질문을 고르는 규칙과 "결정마다 그 결정이 만드는 장면 한 줄"을 넣었습니다.

**고친 뒤 재비교, 새 시나리오 6건 (2026-12-10, 커밋 caaed11).** 사전 기록이 있고, 이름을 가린 채 채점했습니다(주 채점 Opus, 재채점 Haiku). 대화는 양쪽 모두 Claude 답 4번에서 끊었습니다.

| 지표 | Proof Kit | 일반 Claude | 판정 |
| --- | --- | --- | --- |
| 말하지 않은 걱정 끌어내기(9개 중) | 7.0 | 7.33 | 불합격(차이 0.33, 사전 기록상 "같다") |
| 답마다 질문 수 | 1.0 | 3.58 | 합격 |
| 답 평균 글자 수 | 1,314 | 2,243 | 합격 |
| 놓치면 안 되는 지점 잡기 | 0.61 | 0.86 | 불합격 |
| 틀린 확신 | 0 | 0 | 합격 |

사전 기록 규칙으로는 "보강 실패"입니다. 걱정 끌어내기 차이는 1.0에서 0.33으로 줄었지만, 놓치면 안 되는 지점은 크게 졌습니다. 한 번에 하나만 묻는 쪽은 같은 4턴 안에 다룬 지점이 적어서, 7턴까지 갔다면 차이가 줄었을 수 있지만 재지 않았습니다. 다음 고침은 질문 수는 그대로 두고, 첫 답에서 그 지점들을 추천값으로 먼저 깔아 두는 것입니다.

**엔진 블라인드 측정 S0 (2026-12-07, 엔진 d167994).** 엔진을 모르는 다른 모델이 구멍 판과 고친 판 4쌍, 구멍 10개를 쓰고 측정 전까지 열지 않았습니다. 사전 기록 기준으로 시험할 수 있는 구멍 6개 중 5개를 찾았습니다(표현 불가 3, 시험 못 함 1). 세트 작성자의 설명 오류로 구멍 하나를 빼면 5개 중 4개입니다. 고친 판에서도 실패 13건이 나와 완료 기준(고친 판 실패 0)은 통과하지 못했습니다. 같은 입력 3회 실행은 16/16 같았고, 계약당 최대 1.6초였습니다. 재현율 추정이 아닙니다. 고친 엔진은 새 블라인드 세트 S1로 12월 11일에 다시 잽니다([prereg-s1.md](docs/prereg-s1.md)).

**아직 안 한 것.** 사람이 직접 쓰는 시험(설치 10분, 지도 이해)은 아직 없습니다. 실제 Claude Code 대화에서 훅이 지도를 다시 그리는 것도 사용자 PC에서 확인하기 전입니다.

<details>
<summary>실행 확인 자세히: 공격 목록과 판정 규칙</summary>

### 공격 목록

| 공격 | 하는 일 | 상태 |
| --- | --- | --- |
| A1 노출 | 비공개 입력 하나만 바꿔 여러 번 실행하고, 온체인 장부에 남는 기록을 비교합니다. 반환값은 호출자만 받으므로 따로 표시하고 실패 건수에는 넣지 않습니다 | 동작 |
| A2 역산 | 비공개 입력으로 만든 공개 값이 있으면 후보를 대입해 원래 값을 찾습니다. 후보가 적으면 모두, 많으면 기본 한도 12,000개까지 대입합니다. 키나 salt처럼 엔트로피가 큰 값은 대입하지 않습니다 | 동작 |
| A5 경로 | 비공개 입력에 따라 계약이 접근하는 장부 항목이나 연산 순서가 달라지는지 확인합니다 | 동작 |
| T2 분할 witness | 한 호출에서 같은 witness를 같은 인자로 여러 번 읽는 회로에, 읽을 때마다 다른 값을 넣어도 통과하는지 확인합니다(`UNBOUND`, 기준 10) | 동작 |
| T4 다른 회원의 Merkle 경로 | Merkle 경로는 회원 정보가 등록 목록에 포함되어 있음을 증명하는 데 쓰입니다. 회원 증명 회로에 다른 회원의 경로를 넣어도 통과하는지 확인하고, 회로가 경로와 호출자 본인의 비밀이 같은 회원을 가리키는지 확인하지 않으면 실패입니다(`UNBOUND`, 기준 10) | 동작. 경로 witness가 leaf를 인자로 받는 회로만 시험합니다 |
| A3 연결 | 공개 값을 보고 두 행동이 같은 사용자의 것임을 알아낼 수 있는지 확인합니다 | 계획 |
| A4 차분·집계, A6 재조합 | 집계 전후를 비교하거나 공개 항목을 조합해 특정인을 식별할 수 있는지 확인합니다 | 계획 |

사칭, 잘못된 witness를 넣는 그 밖의 경우, 호출자가 전달하는 시각 값은 midnight-expert가 실행해 검사하므로 Proof Kit의 범위에서 제외했습니다.

### 판정 규칙

- **실패.** 프라이버시 명세(`privacy-spec.json`)가 공개를 허용하지 않은 값이 온체인 장부에 드러나면 실패입니다. 해시나 커밋에서 원래 값을 찾아낸 경우는 명세가 허용했더라도 실패입니다. 평문으로 공개된 값은 명세가 허용하면 표시만 합니다.
- **명세가 없을 때.** 코드에서 `disclose()`로 직접 공개한 값은 공개 의도가 명시된 것으로 봅니다. 해시나 커밋에서 원래 값을 찾아낸 경우만 실패입니다. 컴파일러는 이런 코드를 통과시키기 때문입니다.
- **T2와 T4 실패**는 명세로 허용할 수 없습니다.
- **검증자에게만 공유.** 명세의 숨김 항목에 `shareWith`로 값을 받을 검증자를 적으면, 엔진은 그 값의 커밋이나 해시가 장부에 남는지 확인하고 실패 건수와 따로 표시합니다. 검증자가 장부 밖에서 받은 원래 값과 nonce(opening)로 커밋을 다시 계산할 수 있는지는 확인하지 않습니다.
- **미시험은 통과가 아닙니다.** 엔진은 시험하지 못한 입력과 실행하지 못한 회로를 따로 세며, 이때 종료 코드는 3입니다.
- **통과의 뜻.** 실행한 공격에서 실패 조건이 재현되지 않았다는 뜻이며, 안전하다는 뜻이 아닙니다.

결과 종류와 지도 색의 뜻은 [verdicts.md](plugins/proof-kit/skills/proof-attack/references/verdicts.md)에 있습니다.


</details>

## 한계와 범위 밖

- 엔진은 `--skip-zk`로 컴파일한 회로를 로컬 런타임에서 실행합니다. 증명 서버, 체인, 지갑 단계의 동작은 확인하지 않습니다.
- 수수료 주소, 비차폐 토큰, 네트워크 메타데이터, 지갑과 증명 서버는 다루지 않습니다.
- 증명을 외부 증명 서버에서 만들면 비공개 값이 그 서버로 전달됩니다. 이 값의 보호는 그 서버의 신뢰 실행 환경(TEE)에 달려 있으며, Proof Kit은 이를 확인하지 않습니다.
- 연결(A3), 차분·집계(A4), 재조합(A6)은 아직 없습니다. 명세의 `unlinkable`, `acceptedLeakage`, `vouchedBy` 항목은 엔진이 확인하지 못하며, 요약 줄에 그 건수를 따로 표시합니다.
- 호출자가 누구인지(신원)는 확인하지 않습니다. 사칭과 권한은 midnight-expert의 범위입니다.
- 한 번만 읽은 비공개 입력이 다른 값과 묶여 있는지는 확인하지 않습니다. 두 번 읽는 경우(T2)와 Merkle 경로(T4)만 묶임을 확인합니다.
- T4는 경로 witness가 leaf를 인자로 받는 회로만 시험합니다. leaf 인자 없이 경로를 돌려주는 witness는 엔진이 답하지 못해 그 회로를 시험 못 함으로 표시합니다.
- 명세의 `mayReveal`에 `kind: "fact"`로 적은 항목은 문장을 해석하지 않고, 그 입력의 부분 누출(PARTIAL)을 모두 허용합니다. `fact`를 넓게 적으면 실패가 가려질 수 있고, 이 `fact` 줄은 요약 줄의 "확인 못 하는 항목" 수에도 들어가지 않습니다.
- 회로의 반환값은 호출자에게만 가므로 실패로 세지 않습니다. 호출자가 데이터 주인이 아닌 설계라면 직접 확인해야 합니다.
- 대입할지 여부는 입력 이름과 타입으로 정합니다. 사전에 없는 이름(`email`, `plate` 등)의 `Bytes`·`Field`는 엔트로피가 높은 비밀로 보고 대입하지 않습니다. 이름에 `secret`, `key`, `salt`, `nonce` 같은 말도 없는 값(`plate`, `email`, `id` 등)을 소금 없이 해시한 결과는 `tag (entropy assumed from the name: not tried)`로 출력하고, 지도에서는 `증명만`이 아니라 `시험 못 함` 색으로 표시하며, 요약에 그 입력 수를 따로 적습니다. Stop 훅은 이 입력을 알림으로 보여 주지만 막지는 않습니다. 실패 건수와 종료 코드는 바뀌지 않고, 보고서의 상태는 `tested`, `tried`는 실제 시도 수가 아니라 예산으로 남으므로, 실제로 추측하기 쉬운 값이면 직접 확인해야 합니다. 이런 `Bytes`·`Field` 값은 명세에 `range`를 적어도 실제로 시험되지 않으므로, 작은 값은 `Uint`에 담아 `range`를 적어야 시험됩니다. 명세의 `hidden[].range`는 `Uint`와 `Field` 입력의 대입 범위만 바꾸며, `Bytes` 입력에는 적용되지 않습니다. `Uint`는 이름과 관계없이 추측 가능한 값으로 보고 대입합니다. 대입 예산 안에서 원래 값을 찾지 못한 저엔트로피 입력은 증명 전용이 아니라 미시험으로 표시합니다(`--budget`으로 늘릴 수 있음).
- 다른 비밀 입력(키, salt, nonce)을 바꿨을 때 같은 위치의 기록이 달라지면 `masked`로 표시합니다. 그 비밀을 누가 아는지는 확인하지 않으므로, 운영자나 발급자가 아는 비밀로 마스킹한 값은 그 주체가 대입으로 되찾을 수 있습니다.
- 역산(A2) 출력의 "recovered the hidden value 37"에서 37은 엔진이 넣은 기준값입니다. 이 결과는 장부의 값을 후보 대입만으로 다시 계산할 수 있다는 뜻입니다. 실제 서비스에서 값의 범위가 대입 한도보다 넓은지는 엔진이 확인하지 않습니다. 미시험으로 표시되는 것은 대입이 엔진의 기준값에 닿지 못한 경우뿐입니다.
- `export`가 만든 시험 파일의 머리말은 수정한 뒤 통과한다고 적지만, 수정 버전에서 통과를 확인한 것은 T4뿐이고, T2는 확인하지 않았습니다. T2 시험이 고친 뒤에도 실패하면 다시 내보내세요.
- Stop 훅은 Windows 기본 셸에서는 동작하지 않습니다.

외부 코드 검토(12/11)에서 재현된 엔진 한계입니다. 측정 사전 기록이 엔진을 고정하고 있어 엔진은 아직 고치지 않았고, Stop 훅과 지도에서 알리는 것만 바꿨습니다. 같은 한계가 측정에 쓴 엔진에도 있으므로, 측정 수치는 이 한계를 포함한 엔진의 수치입니다.

- 엔진은 회로마다 기준 실행 한 번에서 읽은 입력만 공격합니다. 기준 실행이 지나가지 않은 분기에서만 읽는 witness는 공격하지 않습니다. 명세가 숨김으로 정한 값이면 지도는 `테스트 안 함 (이번 실행에서 안 읽힘)`으로 표시하고, Stop 훅은 시험 못 한 입력처럼 막습니다. 엔진 종료 코드만 0입니다.
- 명세의 `range`는 대입 후보만 바꾸고 기준값은 바꾸지 않습니다. 이름이 저엔트로피 단어 목록(pin, age, score, vote, price 등)에 없는 `Field` 입력은 기준값이 범위 밖의 큰 수여서, `range`를 줘도 "복원 불가"로 나올 수 있습니다. 이런 입력은 직접 확인해야 합니다.
- 엔트로피가 높다고 본 숨김 값을 해시 없이 연산만 해서(`x * 2`, `x + 1`) 공개하면 엔진은 `tag`로 보고 실패로 세지 않습니다. 명세의 `shareWith` 확인도 이때 `ok`로 나옵니다. Stop 훅과 지도는 `가려졌는지 미확인 (해시 없이 기록됨)`으로 알립니다.
- 명세 없이 실행하면 해시 출력에 연산을 더해 공개한 값(`hash(x) + 1`)을 코드에서 직접 공개한 값으로 보고, 복원에 성공해도 실패로 세지 않습니다. 명세에 숨김으로 적으면 실패로 잡힙니다.
- `--circuit`에 없는 회로 이름을 주면 아무것도 시험하지 않고 종료 코드 0으로 끝납니다. 출력의 시험 수(0)를 확인해야 합니다.
- 한 폴더의 계약들은 명세 하나와 지도 하나를 함께 씁니다. 지도는 그 폴더 계약 중 가장 먼저 봐야 할 계약(실패, 시험 못 함, 미시험 입력, 실패는 없지만 확인할 알림, 이상 없음 순)의 지금 내용에 대한 결과만 보여 주고(예전에 확인한 내용으로 되돌리면 그때 결과), Stop 훅 알림에 어느 계약인지 적습니다. `<이름>.privacy-spec.json`은 지도 훅만 따로 그리고, 엔진과 Stop 훅은 `privacy-spec.json`만 읽습니다.

## 앞으로 할 일

개발하는 동안 Proof Kit이 아직 도움을 주지 못하는 순간입니다. 지금은 아래처럼만 동작합니다.

- **실제 Claude Code 대화에서 지도 갱신 확인**: 훅이 명세 저장마다 지도를 다시 그리는 동작은 클라우드 작업 환경에서 스크립트로만 확인했습니다. 사용자 PC에서 한 번 확인합니다.
- **사람이 직접 쓰는 시험**: 지금까지 대화 시험의 사용자는 모두 모델이었습니다. 저장소를 만들지 않은 사람이 설치부터 지도 읽기까지 해 보는 시험이 남았습니다.

- **계약이 컴파일되지 않는 동안**: 지금은 Stop 훅이 그 사실을 한 번 알리고, 지도는 같은 폴더 계약의 마지막 결과를 보여 줍니다. 결과가 없으면 명세만으로 다시 그려 모든 값을 `실행 전`으로 표시합니다. 다시 컴파일되면 바뀐 회로만 다시 확인하도록 바꿀 예정입니다.
- **누가 보증하는지 빈칸이 남았을 때**: `circuit-design.md`의 `bound by` 빈칸은 설계 공백으로 적고 멈춥니다. 이 빈칸을 권한 검토 도구(midnight-expert의 `compact-core:audit-compact`)에 넘겨 함께 보도록 연결할 예정입니다.
- **앱 코드의 약속**: nonce를 한 번 만들어 저장하는지, 비밀을 서버나 로그로 보내지 않는지, witness가 같은 값을 돌려주는지는 엔진이 확인하지 않습니다. 지금은 `circuit-design.md`에 미시험으로 적습니다. 사용자의 실제 witness 구현으로 회로를 실행하는 방법을 찾을 예정입니다.
- **배포 뒤**: 배포, 테스트넷, 지갑, 증명 서버, 수수료는 범위 밖입니다. 외부 증명 서버를 쓰면 witness 값이 그 서버에 전달된다는 점만 알려 줍니다.

## 참고

### 엔진 단독 실행

플러그인 없이 명령줄(CLI)에서 엔진을 실행할 수 있습니다. 플러그인에 든 엔진을 `node <플러그인 폴더>/engine/proofkit.mjs`로 직접 부르거나, 이 저장소를 내려받아 엔진을 프로젝트에 설치하면 `npx proofkit`으로 부를 수 있습니다. `--help`는 따로 없고, 명령 형식이 잘못되면 사용법을 출력합니다.

```bash
git clone https://github.com/THISISMYCOSMOS/krnightforce.git
cd krnightforce/packages/proof-kit && npm install && npm run build && cd -
cd my-midnight-app && npm install ../krnightforce/packages/proof-kit
```

```bash
npx proofkit attack managed/my --source src/my.compact          # 사람이 읽는 보고서
npx proofkit attack managed/my --spec privacy-spec.json --json  # 지도와 다른 도구용 JSON
npx proofkit export managed/my --source src/my.compact          # 실패마다 재현 시험(vitest) 파일 proof-attack.test.ts 작성
npx proofkit map managed/holed managed/fixed --spec privacy-spec.json --out map.md
npx proofkit compare a.compact b.compact --spec privacy-spec.json --title A안 --title B안   # 설계 갈림길: 두 안에서 결과가 다른 입력만 표로
npx proofkit bench                                               # 이 저장소에서: 시나리오 쌍을 정답표와 대조(COMPACTC로 컴파일)
npx proofkit bench --corpus <컴파일된 계약 폴더> --out private/corpus.json   # 외부 저장소 측정: 화면에는 합계만
```

**종료 코드.** `attack`은 실패가 없고 모든 입력을 시험했으면 0, 실패가 있으면 1, 사용법이나 불러오기 오류면 2, 실패는 없지만 미시험 입력이나 회로가 있으면 3을 반환합니다. 컴파일된 코드에서 런타임을 불러오는 구문을 찾지 못해 해시 기록을 켤 수 없으면, 해시 기록이 필요한 입력은 "hash logging unavailable"로 미시험 처리됩니다. `map`은 지도 파일을 만들면 실패 항목이 있어도 0을 반환합니다. `export`는 실패를 모두 시험 파일로 썼으면(실패가 없어도) 0, 일부를 쓰지 못했으면 1을 반환합니다.

**재현 시험 내보내기.** `export`가 만든 파일은 Compact 런타임과 컴파일된 계약만으로 실패를 다시 실행하는 일반 vitest 시험입니다. 플러그인 없이 `npm test`, CI에서 돌고, 결함이 남아 있는 동안 실패합니다.

**Stop 훅.** 플러그인의 Stop 훅(`plugins/proof-kit/scripts/hooks/stop-gate.sh`)은 Git이 변경되었거나 새로 추가된 것으로 표시한 `.compact` 파일을 컴파일하고 엔진을 실행합니다. 실패, 미시험 입력, 컴파일 오류가 있으면 Claude의 작업 종료를 한 번 막고 파일별 건수를 표시합니다. 차단은 파일 내용마다 한 번이며, Claude가 이유를 밝히고 다시 종료하면 통과합니다. 내용이 같은 파일은 한 번만 검사합니다(`.proofkit-cache/stop-gate/checked`). 검사를 끝낸 뒤에 기록하므로, 훅 시간 초과로 끊긴 파일은 다음 종료 때 다시 검사합니다. 프로젝트에 `@midnight-ntwrk/compact-runtime`이 없으면(Midnight 프로젝트가 아니면) 아무것도 하지 않습니다.

**엔진 개발.** 컴파일러 경로를 지정해 시험용 계약을 컴파일한 뒤 시험합니다. `src/`를 고쳤으면 `npm run bundle`로 플러그인에 든 엔진(`plugins/proof-kit/engine/proofkit.mjs`)도 다시 만듭니다. 묶은 파일이 `src/`와 다르면 시험이 실패합니다.

```bash
cd packages/proof-kit && npm install && COMPACTC=<compactc 경로> npm run fixtures && npm test
```

### 문서 지도

| 문서 | 내용 |
| --- | --- |
| [docs/plan.md](docs/plan.md) | 기획, 결정 기록, 진행 상황 |
| [docs/completion-criteria.md](docs/completion-criteria.md) | 완료 기준 |
| [docs/map-visual-design.md](docs/map-visual-design.md) | 지도 디자인 원칙 |
| [docs/HANDOFF.md](docs/HANDOFF.md) | 다음 작업자를 위한 인계 |
| [docs/design-guide.md](docs/design-guide.md) | Kachina 모델로 본 회로 설계와 설계 기준 12개 |
| [docs/design-guide/lessons-first-build.md](docs/design-guide/lessons-first-build.md) | 첫 Midnight 앱을 만들며 겪은 문제와 설계 기준을 정한 이유 |
| [docs/faq-beyond-llm.md](docs/faq-beyond-llm.md) | Midnight를 모르는 일반 LLM의 코드가 놓치는 부분 |
| `docs/design-guide/walkthrough-*.md` | 따라 하기: [건강 정보](docs/design-guide/walkthrough-health-credential.md), [차 동호회](docs/design-guide/walkthrough-car-club.md), [장학금](docs/design-guide/walkthrough-scholarship.md) |
| `plugins/proof-kit/` | 명령 세 개(`commands/`), 스킬 세 개와 참고 문서(`skills/`), 훅, 한 파일로 묶은 엔진(`engine/`) |
| `packages/proof-kit/` | 엔진과 CLI |
| `bench/` | 시나리오 8쌍과 정답표 형식 |
| `spike/a1-differential/` | 엔진을 만들기 전에 로컬 실행과 장부 기록 비교가 되는지 확인한 초기 실험 |

## English

Proof Kit is a Claude Code plugin for planning Midnight apps. While you plan with Claude (`/proof:spec`), it draws a map of where each value sits: only on the user's device, proved as a condition only, or public on chain. Claude asks one question per reply, centred on four Midnight-specific ones (where each value sits, whether a sentence holds as one circuit, what happens to hidden values on leave/loss/reissue, who gains from the hiding and which promises conflict), plus confirmation questions. Every time the spec is saved, a hook redraws the map with a script (no AI call, same layout for the same spec) and an open page reloads. Once contract code exists, the engine runs the compiled contract locally with varied inputs and marks values that differ from the plan in red on the same map. Verdicts come only from execution, never from an LLM; a pass means "not reproduced by this attack list", not "safe".

Measured as is, with model users and model graders, no human test yet. Reading the service flow from the map alone: new map 39/41, plain Claude drawing 41/41 (ceiling, no difference). Finding a leaking value and spotting changes after a fix: tie with a plain Claude drawing (3/3, 6/6, pilot). Ten planning scenarios: must-catch points 54/68 vs plain Claude 55/68, traps 0 vs 3, unspoken worries drawn out 2.9 vs 3.9, flow read from the final picture 0.74 vs 0.93; the pre-registered key criteria failed. A two-topic comparison on an earlier build (3fa11c2, draft before review): readers preferred plain Claude 6 of 6 times. After changing the skill (caaed11), six new scenarios: one question per reply against 3.58, unspoken worries 7.0 vs 7.33 (counted as equal), must-catch points 0.61 vs 0.86 (lost), traps 0 vs 0; by the pre-registered rule the fix failed. Engine blind set S0: 5 of 6 testable holes found (4 of 5 after removing one set-description error), 13 failures on fixed versions, so the criterion failed; S1 is measured on December 11. Live redraw was checked by running the plugin's scripts in a cloud container, not yet in a real Claude Code session on a user's PC. This README describes the planning skill (PR 14) and map design branch as merged; both are not merged yet. Engine gaps reproduced in an external code review (Dec 11) are listed in the Korean section 한계와 범위 밖; the engine is frozen for the pre-registered measurements, so only the Stop hook and the map now report them. Install inside Claude Code: `/plugin marketplace add THISISMYCOSMOS/krnightforce`, then `/plugin install proof@krnightforce`.

## License

Apache-2.0. [LICENSE](LICENSE)
