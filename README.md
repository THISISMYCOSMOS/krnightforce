# Midnight Proof Kit

Claude가 계약의 프라이버시 구조를 설명하고, Proof Kit이 그 설명을 실행으로 확인합니다. Midnight를 처음 쓰는 개발자를 위한 Claude Code 플러그인입니다.

계약에 들어가는 값마다 사용자 기기에만 남는지, 증명에만 쓰이고 온체인 장부에는 마스킹된 값만 남는지, 평문으로 공개되는지를 Claude가 설명합니다. Proof Kit은 컴파일된 계약을 값을 바꿔 가며 실행해, 그 설명이 실제와 맞는지 확인합니다. 설명과 실행 결과가 다르면 반례 값을 함께 보여 줍니다. 문제가 없는 계약에서도 구조를 확인하는 데 씁니다.

한 줄 아이디어를 적으면 `/proof:spec`이 회로를 설계하고, `/proof:attack`이 계약을 실행해 확인하고, `/proof:map`이 그 결과로 프라이버시 지도를 만듭니다. 실패 판정은 엔진이 실행 결과로만 하며, LLM은 판정에 관여하지 않습니다. 판정 기준이 되는 프라이버시 명세(`privacy-spec.json`)는 Claude가 초안을 쓰고 사용자가 승인합니다.

### 설명과 실행이 다른 사례

시즌마다 한 번 "2006년 이전 출생"을 증명하고 쓰는 회원 패스 계약입니다([bench/scenarios/split-witness](bench/scenarios/split-witness)). 취약 버전의 `redeem` 회로는 비공개 입력(witness) `birth_year()`와 `pass_secret()`을 쓰는 곳마다 다시 읽습니다.

주석을 지운 이 계약만 새 Claude 대화에 주고 "프라이버시 플로우 만들어 줘"라고 요청했을 때의 답(2026-12-06, 원문 일부)입니다.

> 생년(birth_year) 숫자 자체는 체인에 나오지 않습니다. 공개되는 것은 "2006년 이하"라는 사실 하나입니다. 이 부분은 의도대로 동작합니다.

같은 계약을 Proof Kit으로 실행한 결과입니다.

![split-witness 취약 버전 실행 출력. redeem 회로에서 birth_year와 pass_secret이 FAIL unbound, 나중 읽기에 0을 넣어도(원래 37) 호출 성공, 마지막 줄 2 failure(s), 종료 코드 1](docs/media/attack-split-holed.png)

- `birth_year`: 첫 번째 읽기는 37, 두 번째 읽기는 0을 넣어도 호출이 성공함. 패스 확인과 나이 비교가 서로 다른 생년을 쓸 수 있다는 뜻으로, 2006년 이후 출생자의 패스로도 나이 조건 통과 가능
- `pass_secret`: 두 번째 읽기에 다른 값을 넣어도 호출 성공. 시즌 1회 사용 태그를 패스와 다른 비밀값으로 만들 수 있어, 같은 시즌에 반복 사용 가능

각 witness를 한 번 읽고 그 값을 넘기도록 고친 수정 버전은 같은 실행에서 실패 0건입니다.

![split-witness 수정 버전 실행 출력. 0 failure(s), 종료 코드 0](docs/media/attack-split-fixed.png)

실패 0건은 엔진이 시험하는 다섯 가지 공격에서 실패 조건이 재현되지 않았다는 뜻이며, 설계에 문제가 없다는 뜻이 아닙니다. 이 수정 버전에도 엔진이 시험하지 않는 항목이 남아 있습니다. 아래 세 가지는 실행 결과가 아니라 코드를 읽고 적은 것입니다([설계 점검표](plugins/proof-kit/skills/proof-spec/references/design-tips.md) Part B의 예).

- 시즌 값: `redeem`이 시즌을 호출자 인자로 받고 장부의 값과 비교하지 않으므로, 회원이 사용할 때마다 새 시즌 값을 넣을 수 있음. 공개된 시즌 값이 맞는지는 장부 밖 검증자가 확인해야 함(미시험)
- 연결: `redeem`이 발급 때 장부에 넣은 패스 커밋을 다시 공개하므로, 한 패스의 발급과 모든 사용이 서로 연결됨(미시험, A3 계획)
- 발급자: `issue`가 발급자 기기에서 `birth_year`와 `pass_secret`을 읽고, `pass_secret`이 커밋의 nonce이자 사용 태그의 비밀이므로, 발급자는 그 회원의 모든 태그를 계산할 수 있음(미시험)

Claude의 설명은 값이 어디로 가는지(구조)는 맞혔지만, 두 번 읽기 때문에 조건이 묶이지 않는 점은 놓쳤습니다. 같은 비교에서 차 동호회 계약은 Claude도 결함 2건을 모두 맞혔습니다. Proof Kit이 더하는 것은 설명이 아니라 그 설명이 맞는지에 대한 실행 확인입니다.

### 구조 지도

![지도 새 화면 시안(저장소 미반영). 차 동호회 계약의 수정 버전: 위험 항목 0건, 운영자와 회원 역할별로 회로 네 개가 이어지고, 값마다 공개(카드 ID, 클럽 월, 차종)와 증명 전용(번호판, 구매 월) 표시. 오른쪽에 기호 설명](docs/media/map-redesign-structure.png)

위 화면은 개발 중인 지도 시안이며 아직 이 저장소에 반영되지 않았습니다. 시안도 엔진 결과(`attack --json`)로 그립니다. 현재 엔진이 출력하는 지도는 [따라 하기](#따라-하기-차-동호회-회원-카드)에 실제 출력으로 넣었습니다.

> 상태: 개발 중(0.0.1). 엔진은 플러그인에 한 파일로 들어 있고, npm에는 게시하지 않았습니다. 엔진을 모르는 모델이 쓴 블라인드 세트로 12월 7일에 한 번 쟀고(아래 [근거](#근거)), 재현율은 추정하지 않았습니다. 엔진 수정 뒤 새 블라인드 세트로 12월 11일에 다시 잽니다.

**목차:** [midnight-expert와 다른 점](#midnight-expert와-다른-점) · [사용 흐름](#사용-흐름) · [시작하기](#시작하기) · [따라 하기: 차 동호회](#따라-하기-차-동호회-회원-카드) · [공격 목록](#공격-목록) · [판정 규칙](#판정-규칙) · [근거](#근거) · [한계와 범위 밖](#한계와-범위-밖) · [엔진 단독 실행](#엔진-단독-실행) · [문서 지도](#문서-지도)

## 왜 만들었나

이 프로젝트를 시작한 사람은 처음 Midnight 앱을 만들 때, 회로가 의도대로 동작하는지와 비공개 값이 노출되지 않는지를 LLM 코드 검토로만 확인했습니다. 검토는 한 회로가 증명에 쓰는 비공개 입력(witness)을 두 번 읽는다는 점을 지적했지만, 그 때문에 중복 신청 방지가 실제로 뚫리는지는 코드만 읽어서 확정하지 못했습니다. 두 번 읽을 때 같은 값을 넣은 시험은 모두 통과했고, 두 번째 읽기에 다른 값을 넣어 실행해 본 뒤에야 결함이 확인됐습니다. 빠져 있던 것은 결함 하나를 찾는 도구보다, 내 계약에서 값마다 어디에 무엇이 남는지 직접 확인하는 방법이었습니다.

컴파일이 된다는 사실도 비공개를 보장하지 않습니다. Compact 컴파일러는 `disclose()` 없이 비공개 값을 공개하는 코드를 막지만, 고정된 salt로 만든 커밋은 그대로 컴파일합니다. 엔트로피가 낮은 값의 해시도 `disclose()`로 감싸면 컴파일됩니다. 컴파일러가 요구하는 대로 `disclose()`를 붙였더니 값이 평문으로 공개되는 경우도 있습니다(아래 따라 하기의 `blockTimeGte`).

첫 개발에서 겪은 문제를 바탕으로, Midnight를 처음 쓰는 개발자를 위한 설계 기준 12개를 정했습니다([처음 만들 때 생기는 일](docs/design-guide/lessons-first-build.md)). 한 사람의 경험에서 나온 기준이라, 다른 저장소에도 맞는지 측정으로 확인해 갈 예정입니다.

## midnight-expert와 다른 점

[midnight-expert](https://github.com/midnightntwrk/midnight-expert)는 Midnight Foundation의 공식 Claude Code 플러그인 모음으로, Compact 코드 작성과 검토를 돕습니다. 그 안의 `/audit-compact`는 코드를 읽고 위험 가능성이 있는 부분을 짚습니다. Proof Kit은 사용자의 계약을 실행해 무엇이 숨겨지고 무엇이 드러나는지 보여 줍니다.

- **문제가 없는 계약에서도 씁니다.** 코드 검토는 문제가 없으면 알려 줄 것이 없습니다. Proof Kit은 문제가 없어도 값마다 장부에 무엇이 남는지 보여 주므로, "이 값은 증명에만 쓰이고 장부에는 마스킹된 값만 남는다"를 직접 확인할 수 있습니다.
- **지적 대신 실행 결과를 보여 줍니다.** 해시가 풀릴 수 있다는 지적에서 그치지 않고, 공개된 해시와 일치하는 후보를 찾아 원래 값을 확인합니다. 따라 하기의 취약 버전에서는 차량 번호 `37`을 찾았습니다.
- **코드를 작성하기 전에 공개할 정보와 숨길 정보를 정합니다.** 계약을 작성한 뒤에는 정한 대로 됐는지 실행으로 확인합니다.

권한 문제와 사칭 가능성은 midnight-expert로, 비공개 값의 노출 여부는 Proof Kit으로 확인하는 식으로 함께 쓸 수 있습니다.

<details>
<summary>자세히: 무엇이 겹치고 무엇이 다른가</summary>

- `/audit-compact`를 실행하면 검토 에이전트가 위협 유형 목록(위협 카탈로그)에 따라 코드를 읽고, 심각도가 높은 항목만 실행해 확인합니다. 카탈로그에서 권한 항목은 실행 확인이 "Yes"지만, 개인정보 항목(9번 salt 없는 커밋, 10번 salt 재사용, 16번 과다 공개, 17번 assert 메시지)은 "Sometimes"이거나 "No (review judgment)"입니다([plan.md](docs/plan.md) 1절).
- Proof Kit은 비공개 입력을 하나씩 바꿔 계약을 실행하고, 온체인 장부에 남는 기록을 비교합니다(A1 노출, A5 경로). 공개된 해시나 커밋이 있으면 후보를 대입해 원래 값을 찾습니다(A2 역산). LLM이 판정하지 않으므로 같은 입력에는 같은 결과가 나옵니다.
- midnight-expert의 보안 검토 프로필로 코드를 검토했을 때, 한 회로가 같은 witness를 두 번 읽는 문제가 지적됐지만 확정되지는 않았습니다. Proof Kit은 두 번째 읽기에 다른 값을 넣고 회로가 그대로 통과하는지 실행해 확정합니다(T2, [lessons-first-build.md](docs/design-guide/lessons-first-build.md) 6번).
- 사칭(`ownPublicKey`), 잘못된 witness를 넣는 그 밖의 경우, 호출자가 직접 전달하는 시각 값은 midnight-expert가 계약을 실행해 검사합니다. 이 항목들은 Proof Kit의 검사 범위에서 제외했습니다(plan.md 결정 기록 11/19).
- 로컬 성능 시험을 통과하면 midnight-expert에 새 플러그인으로 기여할 계획이며, 폴더 구조도 그에 맞춰 두었습니다.

</details>

## 사용 흐름

```mermaid
flowchart LR
  S["/proof:spec<br/>회로 설계"] -->|privacy-spec.json| A["/proof:attack<br/>실행 확인"]
  A -->|엔진 결과 JSON| M["/proof:map<br/>프라이버시 지도"]
  A -->|실패 항목과 기준 번호| S
```

| 단계 | 명령 | 하는 일 | 남는 파일 |
| --- | --- | --- | --- |
| 1. 설계 | `/proof:spec` | 한 줄 아이디어를 바탕으로 누가 어떤 정보를 다루는지 정리하고, 정보 항목마다 숨김, 공개, 검증자에게만 공유, 체인 밖 처리 중 하나를 제안합니다. 사용자가 제안을 확인하면 회로를 설계합니다 | `privacy-spec.json`, `circuit-design.md`, 컴파일되는 `.compact` 뼈대 |
| 2. 실행 확인 | `/proof:attack` | 계약을 `--skip-zk`로 컴파일하고 엔진을 실행합니다. 설정 파일은 필요 없고, 생성자 인자, 먼저 호출할 회로, witness 사이의 관계는 엔진이 찾아 실행을 준비합니다 | 엔진 결과 JSON |
| 3. 지도 | `/proof:map` | 실행 결과를 바탕으로 값마다 어떤 회로를 거쳐 장부에 무엇이 남는지 표시합니다. 취약 버전과 수정 버전을 나란히 비교할 수 있습니다 | `privacy-map.md` |
| 수정 | `/proof:spec` | 실패 항목마다 해당 설계 기준 번호와 수정 방법을 알려 주고, 계약을 고치면 다시 실행합니다 | |

이미 작성한 계약이 있으면 2단계부터 시작해도 됩니다. 이때 `/proof:spec`은 기존 계약의 회로를 읽고 어떤 정보를 공개하고 숨기는지 정리한 뒤 사용자에게 확인을 요청합니다.

## 시작하기

### 준비물

- Claude Code
- Node 22 이상
- Compact 컴파일러 0.36.0: [공식 설치 스크립트](https://github.com/midnightntwrk/compact/releases)로 `compact`를 설치한 뒤 `compact update 0.36.0`을 실행합니다. GitHub API 요청 한도에 걸려 실패하면 [0.36.0 릴리스 파일](https://github.com/midnightntwrk/compact/releases/tag/compactc-v0.36.0)을 직접 내려받고, `compactc`가 있는 폴더를 `PATH`에 추가합니다.

### 1. 플러그인 설치

Claude Code 안에서 두 줄을 입력합니다.

```
/plugin marketplace add THISISMYCOSMOS/krnightforce
/plugin install proof@krnightforce
```

터미널에서는 `claude plugin marketplace add THISISMYCOSMOS/krnightforce`, `claude plugin install proof@krnightforce`로 같은 일을 합니다. 플러그인을 `main`에 병합하기 전에는 저장소 이름 뒤에 브랜치를 붙여야 합니다(`THISISMYCOSMOS/krnightforce#feat/setup-merkle-time`).

![claude plugin marketplace add와 install을 실행한 출력. Successfully added marketplace: krnightforce, Successfully installed plugin: proof@krnightforce, plugin list에 proof@krnightforce 0.0.1](docs/media/install.png)

### 2. 프로젝트 준비

계약을 실행하는 엔진은 플러그인에 들어 있어서 따로 설치하지 않습니다. 엔진은 컴파일된 계약이 쓰는 런타임을 프로젝트에서 불러오므로, 프로젝트에 `@midnight-ntwrk/compact-runtime`이 있어야 합니다. Midnight 프로젝트라면 보통 이미 설치되어 있고, 없으면 설치합니다.

```bash
npm install @midnight-ntwrk/compact-runtime
```

### 3. Claude Code에서 실행

```
/proof:spec 차 동호회 앱. 차 정보만 알리고 차번호·구매일·실소유주는 숨기고 싶어.
```

설계가 끝나면 `/proof:spec`이 `/proof:attack`과 `/proof:map`을 차례로 실행합니다. 이미 계약이 있으면 `/proof:attack src/my.compact`부터 시작합니다.

## 따라 하기: 차 동호회 회원 카드

한 줄 아이디어에서 시작해 계약을 설계하고, 실행해서 구조를 확인하고, 흔한 실수가 들어가면 결과가 어떻게 달라지는지 봅니다. 계약은 `bench/scenarios/car-club/`에 있습니다. 2·3단계 터미널 캡처는 새 프로젝트에서 엔진을 실행한 실제 출력입니다. 터미널에서 같은 결과를 보려고 엔진을 프로젝트에 설치해 `npx proofkit`으로 실행했으며([엔진 단독 실행](#엔진-단독-실행)), Claude Code에서는 `/proof:attack`과 `/proof:map`이 같은 명령을 대신 실행합니다. 컴파일은 `compactc` 0.36.0을 직접 호출했으며, `compact compile`이 호출하는 것과 같은 컴파일러입니다.

**1. 기획과 정보 목록.** `/proof:spec`은 한 줄 아이디어를 바탕으로 앱 계획과 정보 목록 초안을 만들고, 사용자가 확인하기 전에는 회로 설계를 시작하지 않습니다. 아래는 실제 첫 응답입니다. 차량 번호를 그냥 해시하면 대입으로 되찾을 수 있다는 점, 사진 속 번호판처럼 계약 밖에서 새는 정보, 공개 항목의 조합으로 차가 특정되는 문제를 먼저 짚고, 운영자가 등록증을 봐도 되는지와 "실소유주를 숨긴다"의 뜻을 묻습니다.

![/proof:spec 첫 응답. 계획 요약, 표에 담긴 주요 제안 5개, 확인할 것 두 가지(운영자가 등록증을 봐도 되는지, 실소유주를 숨긴다는 말의 뜻)](docs/media/spec-step1.png)

기획 세부(회로 이름, 공개 항목)는 실행할 때마다 달라질 수 있습니다. 아래 2·3단계의 계약은 확인을 거쳐 확정한 설계이며, 그 대화 전체는 [walkthrough-car-club.md](docs/design-guide/walkthrough-car-club.md)에 있습니다. 확정한 설계에서 정보별 결정은 다음과 같습니다.

| 정보 | 결정 | Midnight에서 구현하는 방법 |
| --- | --- | --- |
| 차종 | 공개(`showCar`에서만). 연식과 색상은 차 한 대로 좁혀질 수 있어 올리지 않음 | `disclose(car_model())` |
| 차량 번호 | 숨김. 중복 등록 방지 태그에 운영자 비밀을 섞음 | 커밋, 태그는 `persistentHash([도메인, 운영자 비밀, 번호])` |
| 구매 시각 | 숨김. "1년 이상 보유"라는 사실만 공개 | 커밋, 회로 안에서 기준 월과 비교한 결과만 `disclose` |
| 실소유주 | 이름은 장부에 올리지 않음. 카드 소유권은 회원 키로 증명 | 커밋에 회원 키 `hash(회원 비밀)` 포함 |
| 지갑 주소 | 사용하지 않음 | `ownPublicKey()` 미사용(기준 11) |

**2. 설계대로 작성한 계약을 실행해 구조를 확인합니다.** 엔진은 비공개 입력을 하나씩 바꿔 가며 계약을 실행하고, 실행할 때마다 장부에 남는 기록을 비교합니다. 아래는 수정 버전(`club-fixed.compact`)의 출력입니다. 차량 번호(`plate_number`)는 장부에 기록되지만 운영자 비밀로 마스킹되어 원래 값을 찾을 수 없고(`masked`), 구매 시각도 마찬가지입니다. 카드 ID와 차종은 프라이버시 명세가 허용한 공개입니다. 입력 21개를 시험한 결과 실패 0건, 종료 코드 0입니다. 마지막 줄 "Pass means: not reproduced by this attack list. It does not mean safe."는 엔진이 매번 출력하는 문장입니다.

```bash
compact compile --skip-zk src/club-fixed.compact managed/club-fixed
npx proofkit attack managed/club-fixed --source src/club-fixed.compact --spec src/privacy-spec.json
```

![수정 버전을 실행한 출력. plate_number는 masked by witness:operator_secret, purchase_month는 masked, 마지막 줄 0 failure(s), 종료 코드 0](docs/media/attack-fixed.png)

**3. 처음 쓰는 사람이 흔히 하는 실수가 들어가면, 취약 버전에서 차량 번호와 구매 월이 드러납니다.** 취약 버전(`club.compact`)의 중복 등록 방지 태그는 차량 번호만 해시합니다. 엔진은 후보 38개를 대입해 원래 번호를 찾습니다(A2, 기준 4). 또 "1년 이상 보유"를 확인할 때 `blockTimeGte`를 쓰자 컴파일러가 `disclose()`를 요구했고, 요구대로 감싸자 구매 시각이 장부에 남아 구매 월을 복원할 수 있게 됐습니다(프라이버시 명세에 없는 공개, 기준 6). 두 실수 모두 컴파일은 됩니다. 결과는 실패 3건, 종료 코드 1이며, `/proof:spec`이 기준 번호에 맞는 수정 방법(비밀 키 결합 태그, 사실만 공개)을 알려 줍니다.

```bash
compact compile --skip-zk src/club.compact managed/club
npx proofkit attack managed/club --source src/club.compact   # 같은 폴더의 privacy-spec.json을 자동으로 읽음
```

![취약 버전을 실행한 출력. plate_number와 purchase_month가 FAIL recoverable, recovered the hidden value 37 after 38 candidates, 마지막 줄 3 failure(s), 종료 코드 1](docs/media/attack-holed.png)

**4. 프라이버시 지도로 비교합니다.** `/proof:map`은 실행 결과를 값, 회로, 장부에 남는 기록 순서로 그립니다. 결과를 두 개 주면 취약 버전과 수정 버전을 한 파일에 나란히 그립니다.

```bash
npx proofkit map managed/club managed/club-fixed --spec src/privacy-spec.json --out privacy-map.md
```

<img src="docs/media/map-mermaid.png" width="360" alt="현재 엔진이 출력하는 Mermaid 지도의 취약 버전 부분. 왼쪽 숨긴 값, 가운데 회로 4개, 오른쪽 체인에 남는 것. plate_number와 purchase_month가 위험으로 표시됨">

현재 엔진은 위와 같은 Mermaid 지도를 출력합니다. 회로와 입력이 많아지면 읽기 어려워서, 같은 엔진 결과로 그리는 새 화면을 개발하고 있습니다. 시안에서는 위험 항목을 선택하면 원인과 수정 방법을 확인할 수 있습니다. 시안은 아직 저장소에 반영되지 않았습니다.

![지도 새 화면 시안(저장소 미반영). 취약 버전 car-club: 위험 항목 2건, 번호판을 선택하면 오른쪽에 문제와 수정 방법 3가지](docs/media/map-redesign-draft.png)

## 공격 목록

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

## 판정 규칙

- **실패.** 프라이버시 명세(`privacy-spec.json`)가 공개를 허용하지 않은 값이 온체인 장부에 드러나면 실패입니다. 해시나 커밋에서 원래 값을 찾아낸 경우는 명세가 허용했더라도 실패입니다. 평문으로 공개된 값은 명세가 허용하면 표시만 합니다.
- **명세가 없을 때.** 코드에서 `disclose()`로 직접 공개한 값은 공개 의도가 명시된 것으로 봅니다. 해시나 커밋에서 원래 값을 찾아낸 경우만 실패입니다. 컴파일러는 이런 코드를 통과시키기 때문입니다.
- **T2와 T4 실패**는 명세로 허용할 수 없습니다.
- **검증자에게만 공유.** 명세의 숨김 항목에 `shareWith`로 값을 받을 검증자를 적으면, 엔진은 그 값의 커밋이나 해시가 장부에 남는지 확인하고 실패 건수와 따로 표시합니다. 검증자가 장부 밖에서 받은 원래 값과 nonce(opening)로 커밋을 다시 계산할 수 있는지는 확인하지 않습니다.
- **미시험은 통과가 아닙니다.** 엔진은 시험하지 못한 입력과 실행하지 못한 회로를 따로 세며, 이때 종료 코드는 3입니다.
- **통과의 뜻.** 실행한 공격에서 실패 조건이 재현되지 않았다는 뜻이며, 안전하다는 뜻이 아닙니다.

결과 종류와 지도 색의 뜻은 [verdicts.md](plugins/proof-kit/skills/proof-attack/references/verdicts.md)에 있습니다.

## 근거

| 주장 | 근거 | 위치 |
| --- | --- | --- |
| 직접 만든 시나리오 8쌍이 정답표와 일치 | `proofkit bench`: 8쌍 모두 정답표와 일치. 취약 버전에서 예상한 실패 15건을 모두 찾았고, 수정 버전을 잘못 실패로 판정한 경우 0건, 미시험 입력 0/105(2026-12-06, Linux, compactc 0.36.0) | `bench/scenarios/`, 각 `answer.json` |
| 컴파일러 0.36.0이 막는 코드와 통과시키는 코드 | 실험 계약 41개를 컴파일하고 실행 | [compiler-probe](docs/design-guide/compiler-probe/) |
| 같은 witness를 두 번 읽는 회로는 다른 값을 넣어도 통과 | 실험 p29(두 번 읽기)에서 같은 소유자의 신청 3건이 모두 통과, p29b(한 번 읽기)에서는 3건 모두 거부 | [lessons-first-build.md](docs/design-guide/lessons-first-build.md) 6번 |
| 계약을 로컬에서 실행하고 장부 기록을 비교할 수 있음 | 엔진을 만들기 전에 이 방식을 확인한 초기 실험 | [spike/a1-differential](spike/a1-differential/) |

8쌍은 엔진 작성자가 만든 예제라 회귀 시험 역할만 합니다. 처음 보는 계약에서 잰 결과는 아직 약합니다.

- `bench/blind/`의 4쌍은 엔진을 모르는 별도 세션이 만든 이전 측정 세트입니다(2026-11-25 측정). 엄격 대조 1/11, 심어 둔 구멍 12개 중 5개를 짚었고(실패 보고 3개, 저자의 누출 설명이 허용해 실패로 세지 않은 것 2개), 수정 버전 헛 실패는 0건입니다. 놓친 것은 A3 연결 4개, 범위 밖 보증 3개, 공격자 가정이 다른 것 1개입니다([plan.md](docs/plan.md) 12절).
- 처음 보는 저장소 20개(2026년 11월)에서는 숨김 실패 0건이었고, 회로의 68%(71/104)가 시작 상태를 찾지 못해 미시험이었습니다. 이후 시작 상태 탐색을 넓혀 직접 만든 기준선 계약 8개의 미시험 회로는 17개에서 1개로 줄었지만, 처음 보는 저장소에서는 다시 재지 않았습니다.
- **블라인드 세트 S0 (2026-12-07, 엔진 d167994).** 엔진을 모르는 다른 모델이 새 맥락에서 구멍 판·고친 판 4쌍과 구멍 10개, 누출 설명을 썼고, 측정 전까지 열지 않았습니다(해시 [s0-blind-hashes.txt](docs/s0-blind-hashes.txt)). 사전 기록 기준으로 **찾음 5 / 표현 가능 7, 표현 불가 3, 시험 못 함 1**입니다. 측정 뒤 세트 작성자의 설명 오류로 rps-duel H2를 구멍에서 빼면 찾음 4 / 표현 가능 6입니다. 재현율 추정이 아닙니다.
  - 놓친 1개: 누출 설명의 `fact`("homeZone < 100")가 경로 차이(PARTIAL)를 통째로 허용했습니다. 엔진은 `fact` 문장을 해석하지 않습니다.
  - 시험 못 한 1개: Merkle 경로 witness가 leaf를 인자로 받지 않아, 엔진이 경로를 답하지 못하고 회로를 시작하지 못했습니다.
  - 고친 판 실패 13개: 12개는 앞 회로에서 이미 공개한 id를 뒤 회로가 다시 쓴 것이고, 1개는 결과값이 기준 입력과 같아진 경우입니다. 구멍과 다른 곳이지만 완료 기준(J3, 고친 판 실패 0)은 통과하지 못했습니다.
  - 같은 입력 3회 실행 결과는 16/16 같았고, 계약당 최대 1.6초, LLM 호출은 없습니다.
- 위 세 가지를 고친 엔진은 별도 브랜치에 있고, S0는 이미 열어서 블라인드가 아니므로 그 결과는 근거로 쓰지 않습니다. 고친 엔진은 새 블라인드 세트 S1로 12월 11일에 다시 잽니다.

외부 저장소의 정답표와 결과는 이 공개 저장소에 올리지 않으며, 보고서에도 저장소 이름을 적지 않습니다.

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
- 대입할지 여부는 입력 이름과 타입으로 정합니다. 사전에 없는 이름(`email`, `plate` 등)의 `Bytes`·`Field`는 엔트로피가 높은 비밀로 보고 대입하지 않습니다. 이름에 `secret`, `key`, `salt`, `nonce` 같은 말도 없는 값(`plate`, `email`, `id` 등)을 소금 없이 해시한 결과는 `tag (entropy assumed from the name: not tried)`로 출력하고, 지도에서는 `증명만`이 아니라 `시험 못 함` 색으로 표시하며, 요약에 그 입력 수를 따로 적습니다. 실패 건수와 종료 코드는 바뀌지 않으므로, 실제로 추측하기 쉬운 값이면 직접 확인해야 합니다. 명세의 `hidden[].range`는 `Uint`와 `Field` 입력의 대입 범위만 바꾸며, `Bytes` 입력에는 적용되지 않습니다. `Uint`는 이름과 관계없이 추측 가능한 값으로 보고 대입합니다. 대입 예산 안에서 원래 값을 찾지 못한 저엔트로피 입력은 증명 전용이 아니라 미시험으로 표시합니다(`--budget`으로 늘릴 수 있음).
- 다른 비밀 입력(키, salt, nonce)을 바꿨을 때 같은 위치의 기록이 달라지면 `masked`로 표시합니다. 그 비밀을 누가 아는지는 확인하지 않으므로, 운영자나 발급자가 아는 비밀로 마스킹한 값은 그 주체가 대입으로 되찾을 수 있습니다.
- 역산(A2) 출력의 "recovered the hidden value 37"에서 37은 엔진이 넣은 기준값입니다. 이 결과는 장부의 값을 후보 대입만으로 다시 계산할 수 있다는 뜻입니다. 실제 서비스에서 값의 범위가 대입 한도보다 넓은지는 엔진이 확인하지 않습니다. 미시험으로 표시되는 것은 대입이 엔진의 기준값에 닿지 못한 경우뿐입니다.
- `export`가 만든 시험 파일의 머리말은 수정한 뒤 통과한다고 적지만, 수정 버전에서 통과를 확인한 것은 T4뿐이고, T2는 확인하지 않았습니다. T2 시험이 고친 뒤에도 실패하면 다시 내보내세요.
- Stop 훅은 Windows 기본 셸에서는 동작하지 않습니다.

## 앞으로 할 일

개발하는 동안 Proof Kit이 아직 도움을 주지 못하는 순간입니다. 지금은 아래처럼만 동작합니다.

- **계약이 컴파일되지 않는 동안**: 지금은 Stop 훅이 확인을 건너뛰고 그 사실만 알립니다. 마지막으로 확인한 결과를 남겨 두고, 다시 컴파일되면 바뀐 회로만 다시 확인하도록 바꿀 예정입니다.
- **누가 보증하는지 빈칸이 남았을 때**: `circuit-design.md`의 `bound by` 빈칸은 설계 공백으로 적고 멈춥니다. 이 빈칸을 권한 검토 도구(midnight-expert의 `compact-core:audit-compact`)에 넘겨 함께 보도록 연결할 예정입니다.
- **앱 코드의 약속**: nonce를 한 번 만들어 저장하는지, 비밀을 서버나 로그로 보내지 않는지, witness가 같은 값을 돌려주는지는 엔진이 확인하지 않습니다. 지금은 `circuit-design.md`에 미시험으로 적습니다. 사용자의 실제 witness 구현으로 회로를 실행하는 방법을 찾을 예정입니다.
- **배포 뒤**: 배포, 테스트넷, 지갑, 증명 서버, 수수료는 범위 밖입니다. 외부 증명 서버를 쓰면 witness 값이 그 서버에 전달된다는 점만 알려 줍니다.

## 엔진 단독 실행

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

## 문서 지도

| 문서 | 내용 |
| --- | --- |
| [docs/plan.md](docs/plan.md) | 기획, 결정 기록, 진행 상황 |
| [docs/completion-criteria.md](docs/completion-criteria.md) | 완료 기준 |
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

Claude explains a contract's privacy structure; Proof Kit checks that explanation by running the contract. It is a Claude Code plugin for first-time Midnight builders: for each value, whether it stays on the user's device, is used only in the proof with a masked value on the ledger, or is public. It runs the compiled contract locally with varied inputs, including when nothing is wrong, and when the run disagrees with the explanation it shows the counterexample. In the split-witness example, a fresh Claude said the birth-year check works as intended; the engine showed that the check and the pass can use different years (2 failures), and the fixed version has 0. `/proof:spec` plans the circuits from a one-line idea and writes the privacy spec (`privacy-spec.json`), `/proof:attack` runs the checks (exposure, recovery, path, split witness, foreign Merkle path), and `/proof:map` draws value → circuit → what lands on the ledger. Verdicts come only from execution, never from an LLM. It complements midnight-expert, which helps write and review Compact code, and leaves impersonation, false witnesses and caller-supplied time to it. Install inside Claude Code: `/plugin marketplace add THISISMYCOSMOS/krnightforce`, then `/plugin install proof@krnightforce`. The engine ships inside the plugin; the project needs `@midnight-ntwrk/compact-runtime`, which Midnight projects already have. A pass means "not reproduced by this attack list", not "safe". On a blind set written by another model (2026-12-07, engine d167994) it found 5 of 7 expressible holes (4 of 6 after one set-description error was removed); this is a count, not a recall estimate. A fixed engine is measured again on a new blind set on December 11.

## License

Apache-2.0. [LICENSE](LICENSE)
