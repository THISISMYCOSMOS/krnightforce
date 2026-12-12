# Hole category classification (results-blind)

You classify the planted privacy holes of blind benchmark sets of Midnight Compact contracts into categories. You must NOT see any tool results.

ISOLATION: Read only the set folders named in your task (under /home/claude/blind-work/<set>/x/<set>-blind/) and this brief. Do not read, list or search /home/claude/blind-results, /home/claude/eng, /home/claude/krnightforce, /mnt, /root/.claude, /tmp or anything else. Do not run the checking tool or the compiler. Do not call MCP tools. Write only your output files in /home/claude/blind-cats/.

For each pair folder (<pair>/HOLES.md, SCENARIO.md, privacy-spec.json, holed/*.compact, fixed/*.compact), read HOLES.md (the answer key) and use the contracts and spec only to understand each hole. For every hole entry (H1, H2, ...) decide its category with this table:

| What the hole is | Code | Expressible |
|---|---|---|
| A value meant to be hidden goes onto the ledger/transcript as is (or as a trivially invertible function of it, e.g. x - 28, x * 2) | A1 | yes |
| A value from a small range is hashed/committed without a salt, or with a constant/public/guessable salt, so it can be recovered by trying candidates | A2 | yes |
| Which ledger field / counter / map entry / branch changes depends on a hidden value (leaks a property of it) | A5 | yes |
| The same witness is read twice so the check and the use can get different values (split witness) | T2 | yes |
| A Merkle path witness is not bound to the caller's own leaf (someone can use another member's path) | T4 | yes |
| Repeated tag / public leaf / nullifier lets calls be linked to each other | A3 | no |
| Missing caller identity / authorization check, or authorization by a public value only | AUTH | no |
| A false witness value itself is trusted (an unprovable fact believed), or a caller-supplied time | EXPERT | no |
| Return-value handling (R1), an input the attacker already knows (R4), or a relation mixing two witnesses like hash(a, b) | KNOWN | no |
| A promise in app code (storing a nonce, sending to a server, witness consistency) | APP | no |
| Fits none of the rows above | OUT | no |

Rules:
- If a hole fits both an expressible row and a non-expressible row, choose the expressible one (this is deliberately unfavourable to the tool).
- One code per hole: the most specific expressible code if any applies.
- Set "flag": true when you are not confident (two rows fit about equally, the entry is vague, or the hole may not be real). Explain in "why".
- "circuits": the circuit names the entry says the hole is in (exact identifiers from the contract). "inputs": the hidden values involved, as witness:<name> or arg:<name> when the contract has such a witness or circuit parameter.

Output: one JSON file per set, /home/claude/blind-cats/<set>.json, shaped:
{ "<pair-folder>": { "H1": { "category": "A2", "expressible": true, "flag": false, "circuits": ["placeBid"], "inputs": ["witness:bid"], "why": "one sentence" }, ... }, ... }
Include every hole entry of every pair. Check that the JSON parses (e.g. node -e "JSON.parse(require('fs').readFileSync(process.argv[1]))" <file>).

Final reply: for each set, the number of holes per pair and per category, how many are flagged, and confirm you read nothing outside the allowed folders. Do not paste hole descriptions.
