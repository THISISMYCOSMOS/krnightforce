# 전체 흐름과 사용자 흐름

## 1. 문제 한 장면
midnight-js는 거래가 블록에 들어간 걸 확인한 **뒤에야** 새 비공개 상태를 기기에 저장해요. 그 사이에 탭이 닫히면 이렇게 돼요.

```
체인: 커밋 들어감            기기: 아직 "커밋 안 함"
→ 다시 커밋: "Already committed"   → 공개: "not committed"   → 표가 영원히 안 세어짐
```

## 2. 한 번의 호출이 지나가는 길 (시스템 흐름)

```mermaid
flowchart TD
  A[callTx 호출] --> B{같은 상태에 열린 호출?}
  B -- 있음 --> X[PendingCallError: 먼저 reconcile]
  B -- 없음 --> C[지금 상태 해시 기록<br/>회로 로컬 실행으로 새 상태 계산]
  C --> D[일지 쓰기: built<br/>새 상태는 암호화]
  D --> E[증명 + 잔액 맞추기<br/>SDK]
  E --> F[보내기 직전: 거래 번호·TTL 기록<br/>submitting]
  F --> G[노드에 보냄: submitted]
  G --> H[블록 기다림]
  H -- 성공 --> I[새 상태 저장] --> J[일지 지움]
  H -- 실패로 들어감 --> J
  D -. 여기서 끊김 .-> R
  F -. 여기서 끊김 .-> R
  G -. 여기서 끊김 .-> R
  H -. 여기서 끊김 .-> R
  R[다음에 앱을 열 때 reconcile]
```

### 일지 단계
```mermaid
stateDiagram-v2
  [*] --> built: 일지 쓰기(증명 전)
  built --> submitting: 번호·TTL 기록(보내기 직전)
  submitting --> submitted: 노드가 받음
  built --> [*]: 보내기 전 실패·끊김 → 버림
  submitted --> [*]: 성공 착지 → 저장 후 지움
  submitted --> [*]: 실패 착지 / TTL 지나도 없음 → 버림
  submitted --> submitted: TTL 전 안 보임 → 기다림
  submitted --> conflict: 착지했는데 기기 상태가 그사이 바뀜
```

### reconcile 판단 (앱을 열 때)
1. 일지가 비어 있으면 끝.
2. 항목마다: 번호가 없으면(보내기 전 끊김) → 버림.
3. 번호가 있으면 인덱서에 물어봄.
   - 성공으로 들어감 → 기기 상태가 시작 때와 같으면 저장, 다르면 덮어쓰지 않고 알림.
   - 실패로 들어감 → 버림.
   - 안 보임 → TTL+여유가 지났으면 버림, 아니면 기다림.

## 3. 사용자 흐름

### A. DApp 개발자: 처음 붙이기 (5분)
1. 패키지 설치.
2. 앱 시작 코드에 두 줄: `const guard = createCallGuard(providers, { journal })`, `await guard.reconcile()`.
3. 비공개 상태를 바꾸는 호출의 `submitCallTx(providers, opts)`를 `guard.callTx(opts)`로 바꿈.
4. 화면 처리 세 가지: `PendingCallError`면 "지난 요청을 마무리하는 중", `conflict`면 "확인이 필요해요", `pending`이면 "블록을 기다리는 중".
5. 로컬 devnet에서 끊김 시험(탭 닫기 → 다시 열기)으로 확인.

### B. DApp 최종 사용자: 끊겼을 때
1. 투표 버튼을 누름. 거래가 나감.
2. 지하철에서 연결이 끊기거나 탭을 닫음.
3. 나중에 다시 열면 앱이 알아서 정리: "지난번 투표가 반영됐어요."
4. 공개 단계에서 평소처럼 공개. 표가 세어짐.
사용자는 call-guard가 있는지 몰라도 돼요. 없으면 3에서 "이미 투표함 / 투표 안 함"이 동시에 뜨고 표를 잃어요.

### C. 개발자: 사용자 문의 받았을 때
1. "투표했는데 반영이 안 돼요."
2. 사용자 기기에서 `call-guard doctor --journal <dir> --indexer <url>` 실행 → "커밋 거래 블록 301에 성공으로 들어감, 기기엔 저장 안 됨".
3. 앱을 다시 열게 하면 `reconcile()`이 정리. 이미 래퍼가 없던 앱이면 이 진단이 원인 설명이 돼요.

## 4. Proof Kit과의 관계
| | Proof Kit | call-guard |
|---|---|---|
| 질문 | 계약을 내 약속대로 짰나 | 그 계약을 부른 결과가 기기와 체인에 똑같이 남았나 |
| 언제 | 배포 전 | 실행할 때, 그리고 다음에 앱을 열 때 |
| 대상 | Compact 코드 | midnight-js 호출 |
