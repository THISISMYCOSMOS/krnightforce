# Circuit design: 건강 정보 자격 증명

설계 과정은 `docs/design-guide/walkthrough-health-credential.md`, 형식은 `plugins/proof-kit/skills/proof-spec/references/circuit-design.md`에 있습니다. 이 표는 설계 의도이며, 통과와 실패는 엔진 보고서로만 판정합니다.

## Circuits
| circuit | caller | changes on ledger |
| --- | --- | --- |
| `constructor` | 배포자 | 발급자 비밀의 해시를 `issuer_commit`에 저장 |
| `issue` | 병원(발급자) | `credentials`에 id와 나이·질병 코드 커밋을 넣음 |
| `verifyAdult` | 환자 | `verified_adult`에 id를 넣음 |

## Inputs
| circuit | input | kind | visibility | on chain as | pattern | bound by |
| --- | --- | --- | --- | --- | --- | --- |
| `constructor` | `issuer` | arg | public | `issuer_commit (key-hash)` | secret-key | free: 배포자가 발급자를 정함 (배포 때 한 번) |
| `issue` | `id` | arg | public | `credentials (key)` | none | free: 병원이 정하는 공개 조회 키 |
| `issue` | `issuer_secret` | witness | hidden | — | secret-key | stored key: `issuer_commit` |
| `issue` | `patient_age` | witness | hidden | `credentials (commitment)` | commit | issuer: `issuer_secret`으로 호출자가 병원임을 확인 |
| `issue` | `patient_condition` | witness | hidden | `credentials (commitment)` | commit | issuer: `issuer_secret`으로 호출자가 병원임을 확인 |
| `issue` | `claim_nonce` | witness | hidden | `credentials (commitment)` | commit | free: 자격 증명마다 새로 뽑는 무작위 값, 환자가 보관 (기준 5) |
| `verifyAdult` | `id` | arg | public | `verified_adult (value)` | none | ledger: `credentials`에 있는 id여야 함 |
| `verifyAdult` | `patient_age` | witness | fact | `verified_adult` (18세 이상이라는 사실) | commit | ledger: `credentials[id]` 커밋과 같아야 함 |
| `verifyAdult` | `patient_condition` | witness | hidden | — | commit | ledger: `credentials[id]` 커밋과 같아야 함 |
| `verifyAdult` | `claim_nonce` | witness | hidden | — | commit | ledger: `credentials[id]` 커밋과 같아야 함 |

## Ledger fields
| field | type | written by | holds | reader learns |
| --- | --- | --- | --- | --- |
| `issuer_commit` | `Bytes<32>` | `constructor` | key-hash | 발급자 비밀의 해시. 비밀 자체는 알 수 없음 |
| `credentials` | `Map<Bytes<32>, Bytes<32>>` | `issue` | commitment | 어떤 id가 언제 발급됐는지, 발급 건수 |
| `verified_adult` | `Set<Bytes<32>>` | `verifyAdult` | set-of-ids | 어떤 id가 18세 이상으로 확인됐는지 |

## Design gaps
- none
