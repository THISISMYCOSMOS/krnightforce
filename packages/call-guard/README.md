# call-guard (뼈대, 0.0.1)

Midnight DApp에서 계약 호출 한 번이 **증명 → 제출 → 블록 → 비공개 상태 저장**까지 끝까지 가도록 지키는 midnight-js 6 래퍼예요.
Proof Kit이 "제대로 짰나"를 본다면, 이건 "제대로 실행됐나"를 봐요.

## 왜
midnight-js `submitTx`는 블록에 들어간 걸 확인한 **뒤에야** 새 비공개 상태를 저장해요. 그 사이에 탭이 닫히거나 연결이 끊기면 거래는 체인에 들어갔는데 기기엔 옛 상태가 남고, 다음 호출부터 계속 실패해요(SDK 문서도 "Private state updates are NOT stored"라고 적어 둠). midnight-js #807(Durable Transactions)이 이 문제를 다루지만 4월부터 구현이 없어요. call-guard는 그 참조 구현을 목표로 해요. 공식이 흡수하면 그걸 쓰면 돼요.

## 문서
- [docs/SCOPE.md](docs/SCOPE.md): 지금 만들 것, 나중, 안 할 것
- [docs/API.md](docs/API.md): API 명세 v0, 일지 형식 v1
- [docs/RULES.md](docs/RULES.md): 깨면 안 되는 규칙
- [docs/FLOW.md](docs/FLOW.md): 전체 흐름, 사용자 흐름

## 쓰는 법
```ts
import { createCallGuard, FileJournalStore } from '@proof-kit/call-guard';
const guard = createCallGuard(providers, { journal: new FileJournalStore('./call-guard-journal', password) });
await guard.reconcile();                 // 앱 시작 때 한 번: 끊긴 호출 정리
await guard.callTx({ compiledContract, contractAddress, circuitId, privateStateId, args }); // submitCallTx 대신
```

## 하는 일
- **일지(본체):** 증명 전에 바뀔 비공개 상태를 암호화(AES-256-GCM)해 적고, 노드에 보내기 **직전에** 거래 번호와 TTL을 적어요. 보낸 뒤 번호를 적는 틈이 없어요.
- **정리(reconcile):** 보내기 전에 끊김 → 버림. 블록에 성공으로 들어감 → 저장. 실패로 들어감 → 버림. 안 보이는데 TTL 지남 → 버림. TTL 전 → 기다림. 그 사이 기기 상태가 바뀌었으면 덮어쓰지 않고 알려요.
- **겹침 막기:** 같은 계약·상태에 정리 안 된 호출이 있으면 새 호출을 막아요(#1690의 동시 호출 덮어쓰기).
- **곁 검사:** 같은 지갑의 다른 거래와 같은 코인(차폐·DUST)을 쓰면 보내지 않아요. 계약 호출에선 코인이 증명 뒤 잔액 맞추기에서 정해져서 계약 증명 시간은 못 아끼고, 노드 거부(239/196)와 지갑 코인 잠김만 막아요.
- **doctor:** `CALL_GUARD_PASSWORD=... node bin/call-guard.ts doctor --journal <dir> --indexer <url>` 읽기만 해요. 저장·버림은 DApp의 `reconcile()`이 해요(비공개 상태 저장소는 DApp만 열 수 있음).

## 안 하는 일
백업·기기 이동(공식 Passport SDK 몫), 서명 키, 배포(deploy) 감싸기(다음 판), 검증키 검사(midnight-js 6.0.0이 증명 전에 이미 막음).

## 시험
- `npm test`: 정리 판단 6가지(가짜 provider), 일지 암호화·재열기·틀린 비밀번호.
- 로컬 devnet: `docker compose -f test/devnet/devnet.yml up -d`, `COMPACTC=... test/fetch-voting.sh`(남이 만든 투표 DApp을 받아 컴파일, 라이선스가 없어 저장소에 안 넣음), 장치 폴더마다 `node test/vote.ts ...`. 기록은 `test/logs/*.txt`.
- Preview 실제 망(`test/wallet-daemon.ts` + `test/trials.ts`): 호출 도중 무작위 시점에 끊으면 일반 SDK 12/12 분실, call-guard 13/13 복구. 거래가 떠난 뒤 저장까지 중앙값 21.5초. `test/logs/preview-RESULT.md`.
