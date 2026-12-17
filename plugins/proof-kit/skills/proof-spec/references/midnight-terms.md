# Midnight terms

Use these terms in the design, each with a one-line explanation the first time. Names are as in Compact compiler 0.36.1 (checked by compiling).

## Where data lives

| Term | What it is | Design meaning |
| --- | --- | --- |
| public state (`export ledger`) | Contract state every node stores and anyone can read. Types: `Cell` (plain field), `Counter`, `Map`, `Set`, `List`, `MerkleTree`, `HistoricMerkleTree`. | Only what the leakage description allows goes here. |
| private state | Data the DApp keeps on the user's device for this contract. Never on chain. | Where hidden values live. |
| `witness` | A function the DApp implements to hand private data to a circuit. The user controls what it returns. | Hidden inputs. Anyone can lie through a witness, so someone must vouch (criterion 10). |

## What runs and what is published

| Term | What it is | Design meaning |
| --- | --- | --- |
| circuit (`export circuit`) | A contract entry point. Calling it creates a transaction with a zero-knowledge proof. | One user action. Which circuit was called is visible in the transaction. |
| `pure circuit` | A circuit without ledger access; also callable off-chain by the DApp. | Helpers such as computing a commitment before deployment. |
| witness call | Each call to a witness function inside a circuit is a separate private input, even with the same name. | Read a secret once and reuse the local (probe p29). |
| deployment | One deployed contract has one address. | The deployment unit is a linking unit: a contract per user ties all that user's actions together. |
| zero-knowledge proof | Proof that the circuit ran correctly on some private inputs, without revealing them. Built by the proof server. | Lets the chain check rules on hidden data. |
| public transcript | The list of ledger operations the call performs (which cells it reads and writes, and the values). Goes on chain with the proof. | Exactly what proof-kit compares between runs. |
| proof server | Generates the proof; receives the witness values. Local by default. | A remote proof server sees hidden values (out of scope for attack tests). |
| `disclose()` | Explicit declaration that a value derived from private input becomes public. The compiler rejects undeclared flows ("Witness Protection Program"). | Every `disclose()` must match a line of the leakage description. |

## Hiding building blocks

| Term | What it is | Design meaning |
| --- | --- | --- |
| `persistentHash` | Deterministic hash: same input, same output. | Guessable inputs (plates, ages, dates) can be recovered by hashing candidates. Not a hiding tool for them. |
| `persistentCommit(value, rand)` | Commitment: hides `value` while `rand` is random and secret; can be checked later by someone who knows both. | Store hidden values this way (criterion 4, 5). `transientCommit`/`transientHash` are not for ledger storage. |
| nullifier | A tag derived from a secret, published to mark "this one-time action happened" without saying whose. | Mix a domain tag and a scope (event id, round) so tags from different scopes do not link (criterion 8). |
| `HistoricMerkleTree` + `MerkleTreePath` + `merkleTreePathRoot` + `checkRoot` | A set of commitments on the ledger; a member proves "my commitment is in the set" with a path supplied as a witness, without revealing which one. | Anonymous membership. The anonymity set is the tree size (criterion 9). |
| opening | The value(s) and nonce behind a commitment. Whoever holds the opening can recompute the commitment and check it. | Give the opening off chain to the one party who may see the values ("verifier only"); the ledger keeps only the commitment. |
| domain tag | A fixed constant mixed into a hash (`pad(32, "app:state:v1")`). | Different tags for different kinds of hash (record vs node, rule vs state) keep one kind from passing as another. |
| selective disclosure | An issuer commits to a whole record; the holder later discloses only chosen fields, proving they come from that record. | Show some attributes, prove they are genuine, hide the rest. |

## Identity and time

| Term | What it is | Design meaning |
| --- | --- | --- |
| `ownPublicKey()` → `ZswapCoinPublicKey` | The caller's coin public key, supplied by the caller's wallet. | Not authentication (criterion 11). Storing it links all of a user's actions (probe p21). |
| `blockTimeGte` / `Gt` / `Lt` / `Lte` | Compare the block time with a bound. | The bound becomes public: checking "bought over a year ago" with the purchase date reveals the date (probe p28). Have an issuer attest a coarse fact instead. |

## Transaction level (outside the attack tests)

| Term | What it is | Design meaning |
| --- | --- | --- |
| Zswap, shielded / unshielded tokens | Midnight's token layer; shielded transfers hide amounts and parties, unshielded ones do not. | Paying or receiving tokens can reveal more than the contract does. |
| NIGHT, DUST | NIGHT is the native token; DUST is the resource used to pay transaction fees. | Fee payment can link transactions to a wallet. Out of scope for proof-kit; mention it. |

## In the user's words

For the inventory and the gate. Give the precise term once, then this line. The second column is what it means for the person using the app.

| Term | For a first-time builder | What the user must keep or accept |
| --- | --- | --- |
| witness | A function in the DApp's TypeScript that hands a private value to the circuit. It runs on the user's device, so the user can make it return anything. | Someone other than the user must vouch for any value that matters. |
| commitment | A sealed envelope on the ledger: nobody can read it, and the holder cannot later claim different contents. | The nonce. Lose it and the value can no longer be proven. |
| nonce | The random value that keeps a commitment from being guessed. One per value, never reused. | Stored on the user's device next to the value. |
| hash | A fingerprint. Same input, same fingerprint, so a small set of possible inputs can be tried one by one. | Nothing; but it does not hide ages, dates or plates. |
| nullifier | A one-time stamp: shows "this was used" without showing by whom. | The secret it is made from. |
| Merkle membership | Proves "I am one of the registered members" without saying which one. | The member secret; the more members, the better it hides. |
| `disclose()` | The line in the code where a value becomes public. Each one must match an agreed line of part 2. | — |
| public ledger | What every node stores and anyone can read, forever. | — |

Theory: the model behind all of this is Kachina (a contract = what it does + what it reveals; the second part is the leakage description, `privacy-spec.json`).
