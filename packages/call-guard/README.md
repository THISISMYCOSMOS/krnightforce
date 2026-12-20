# call-guard (최소 구현, 0.0.2)

설계와 예외 처리 표: [DESIGN.md](DESIGN.md). 공개망 틈 실측과 실제 사례 관문은 아직 통과 전이에요.

Midnight DApp에서 계약 호출 한 번이 **증명 → 제출 → 블록 → 비공개 상태 저장**까지 끝까지 가도록 지키는 midnight-js 6 래퍼예요.
Proof Kit이 "제대로 짰나"를 본다면, 이건 "제대로 실행됐나"를 봐요.

## 왜
midnight-js `submitTx`는 블록에 들어간 걸 확인한 **뒤에야** 새 비공개 상태를 저장해요. 그 사이에 탭이 닫히거나 연결이 끊기면 거래는 체인에 들어갔는데 기기엔 옛 상태가 남고, 다음 호출부터 계속 실패해요(SDK 문서도 "Private state updates are NOT stored"라고 적어 둠). midnight-js #807(Durable Transactions)이 이 문제를 다루지만 4월부터 구현이 없어요. call-guard는 그 참조 구현을 목표로 해요. 공식이 흡수하면 그걸 쓰면 돼요.

## 쓰는 법
```ts
import { createCallGuard, FileJournalStore, CallNotStoredError } from '@proof-kit/call-guard';
const guard = createCallGuard(providers, {
  journal: new FileJournalStore('./call-guard-journal', password),
  indexerUri: 'https://indexer.example/api/v4/graphql', // 필수: 체인 시간으로만 "안 들어감"을 판정
});
await guard.reconcile();                 // 앱 시작 때 한 번: 끊긴 호출 정리
try { await guard.callTx({ compiledContract, contractAddress, circuitId, privateStateId, args }); } // submitCallTx 대신
catch (e) { if (e instanceof CallNotStoredError) showPending(e.outcome, e.retryAfterMs); else throw e; }
```

## 하는 일
- **일지(본체):** 증명 전에 바뀔 비공개 상태를 암호화(AES-256-GCM)해 적고, 노드에 보내기 **직전에** 거래 번호와 TTL을 적어요. 보낸 뒤 번호를 적는 틈이 없어요.
- **정리(reconcile):** 결과는 8가지(stored, dropped, pending, offline, undecidable, conflict, busy, unreadable). 안 보이는 거래는 **체인 시간**이 TTL + 2분을 넘어야 버려요(옛 시제품의 15초 결함 수정). 인덱서에 못 물으면 판정하지 않아요. 일부만 들어간 거래와 덮어쓰기 충돌은 `resolve()`로 개발자가 정해요.
- **기다림 상한:** SDK는 블록까지 무한정 기다리지만 `callTx`는 `waitMs`(기본 120초) 뒤 `CallNotStoredError('pending')`를 던지고 일지를 지켜요.
- **겹침 막기:** 일지 파일이 (계약, 비공개 상태)마다 하나라서 동시 호출은 하나만 통과해요(#1690의 동시 호출 덮어쓰기). 죽은 프로세스의 자리는 다음 호출이 넘겨받아요.
- **곁 검사(기본 꺼짐, `coinCheck: true`):** 같은 지갑의 다른 거래와 같은 코인(차폐·DUST)을 쓰면 보내지 않아요. 계약 호출에선 코인이 증명 뒤 잔액 맞추기에서 정해져서 계약 증명 시간은 못 아끼고, 노드 거부(239/196)와 지갑 코인 잠김만 막아요.
- **doctor:** `CALL_GUARD_PASSWORD=... node bin/call-guard.ts doctor --journal <dir> --indexer <url>` 읽기만 해요. 저장·버림은 DApp의 `reconcile()`이 해요(비공개 상태 저장소는 DApp만 열 수 있음).

## 안 하는 일
백업·기기 이동(공식 Passport SDK 몫), 서명 키, 배포(deploy) 감싸기(다음 판), 검증키 검사(midnight-js 6.0.0이 증명 전에 이미 막음).

## 시험
- `npm test`: 판정 13가지, callTx 예외 경로 12가지(가짜 SDK·체인), 일지 암호화·동시 생성·못 읽는 파일. 37개.
- 로컬 devnet: `docker compose -f test/devnet/devnet.yml up -d` (프록시 뒤라면 `-f test/devnet/devnet.override.yml`도 붙이고 CA 묶음을 `test/devnet/certs/`에 복사. 안 하면 증명 서버가 srs.midnight.network에서 UnknownIssuer로 멈춤), `COMPACTC=... test/fetch-voting.sh`(남이 만든 투표 DApp을 받아 컴파일, 라이선스가 없어 저장소에 안 넣음), 장치 폴더마다 `node test/vote.ts ...`. 기록은 `test/logs/*.txt`.
- Preview 실제 망(`test/wallet-daemon.ts` + `test/trials.ts`): 호출 도중 무작위 시점에 끊으면 일반 SDK 12/12 분실, call-guard 13/13 복구. 거래가 떠난 뒤 저장까지 중앙값 21.5초. `test/logs/preview-RESULT.md`.
- 0.1.0-rc1 devnet 재시험(12/20): 일반 SDK 끊김은 표 분실, call-guard 제출 뒤 끊김·네트워크 끊김 복구, 보내기 전 끊김은 dropped, 끊김 없음 정상, 최종 찬3 반1. 제출→저장 약 1초. `test/logs/devnet-0.1.0.txt`.
- 실제 Chromium(`npm run test:browser`): 정상 닫기·새로고침·렌더러 크래시·브라우저 강제 종료 모두 복구, 두 탭 겹침 막음. `test/logs/browser-B3.txt`.
