# privacy-spec.json

The leakage description of one contract: what it may reveal. The attack engine reads it to know which inputs are hidden and their value ranges. Without it, the engine guesses from names and types, and counts every direct `disclose()` as a declared disclosure.

```json
{
  "version": 1,
  "contract": "src/claims.compact",
  "hidden": [
    { "input": "witness:holder_age", "range": "0..120", "why": "personal data", "shareWith": "pharmacy" }
  ],
  "mayReveal": [
    { "circuit": "check", "input": "arg:id", "kind": "value", "why": "public lookup key" },
    { "circuit": "check", "input": "witness:holder_age", "kind": "fact", "fact": "holder_age >= 18", "why": "only adults are allowed" }
  ],
  "acceptedLeakage": [
    "that check was called, and when"
  ],
  "unlinkable": [
    { "actions": ["vote", "vote"], "why": "same member in two polls" }
  ],
  "vouchedBy": [
    { "input": "witness:holder_age", "by": "issuer", "how": "issuer-only issueCredential" }
  ]
}
```

- `contract` (optional): the contract this spec judges, as a path from the spec's own folder (`src/claims.compact` above sits under the spec's folder; from a `plan/` folder write `../src/claims.compact`). It is never also read from the project root. When nothing exists at that path yet, the hooks find the contract by its file name.
- `story` (optional, not read by the engine): the plan from skill step 1, for a role-by-step view of the results. `actors`: the roles. `labels`: a short name per input in the user's language. `steps[]`: `actor`, `does` (the step in the user's words, a noun phrase, conditions after a comma), `circuit`, `keeps` (what the step leaves on the ledger, with the field name in parentheses), in the order they happen. Every circuit in `circuit-design.md` appears in one step. A step a person takes outside the contract (applying, accepting, reviewing, mediating) is written too, with `actor` and `does` and no `circuit`; the map marks it `off chain`. `steps[].type` (optional): the sentence type from the plan check (`plan-check.md`), one of `own-fact`, `membership`, `once`, `total`, `compare`, `time`, `real-world`, `cancel`. `steps[].needs` (optional): for a sentence of type `total`, `compare`, `real-world` or `cancel`, the option the user chose, in their words (for example "commit, then reveal; a bidder who does not reveal is out"); until it is written the map marks the sentence `undecided`. `lifecycle` (optional): the lifecycle answers (`plan-check.md`) in the user's words, keys `ends`, `leaves`, `loses`, `reissue`, `changes`, `rush`; for `leaves`, `loses` and `reissue` the answer says what happens to the hidden value; an answer the user did not give is written with "(assumed)" or as `"not handled"`. `benefit` (optional): who gains from the hiding (`plan-check.md`, "Who gains from the hiding"), `adopter` (the role that must adopt the service), `gains` (role to one line, `"nothing"` when that side gains nothing) and `accepted` (the user's reason when they keep a one-sided hiding on purpose). `conflicts[]` (optional): two promises that cannot both hold, `between` (the two, in the user's words) and `chosen` (what the user picked; until it is written the map marks the conflict `undecided`). A conflict raised by a change request also carries `leaks` (what would become known, to whom), `values` (the inputs it touches) and `options[]` (`name`, `cost`); the map then shows it as a box with the options side by side, tags those cards and puts `n conflict(s) to resolve` in the headline until `chosen` is written. `steps[].uses` (optional): the inputs that move in that step; `steps[].seen` (optional): who sees what at that step, one line; the flow line at the top of the map highlights those cards when the step is pressed. `knows` (optional): the who-knows table, `rows[]` of `who`, `sees[]`, `not[]` in the user's words, and `confirmed` (`true` once the user agreed to the table). `limits[]` (optional): what this design costs on site, one plain sentence each (`text`, optional `after` naming the step), appended one per reply. `assumptions[]` (optional): decisions made by recommendation that are not places (`what`, `chose`, `why`); with the `assumed` places and lifecycle answers they are listed under `Set by recommendation`. `assumedReviewed` (optional): `true` once the user has gone through that list before the skeleton.
  ```json
  "story": {
    "actors": ["issuer", "member"],
    "labels": { "witness:birth_year": "birth year", "witness:pass_secret": "pass secret" },
    "steps": [
      { "actor": "issuer", "does": "issue member pass", "circuit": "issue", "keeps": "pass commitment (passes)" },
      { "actor": "member", "does": "season entry, proves birth before 2006, once per season", "circuit": "redeem", "keeps": "season use tag (used)", "type": "once" }
    ],
    "lifecycle": { "ends": "season ends, operator's public value", "leaves": "not handled", "loses": "no reissue (assumed)", "changes": "operator key fixed", "rush": "entries bunch up at opening time" }
  }
  ```
- `assumed` (optional, on a `hidden` or `mayReveal` entry; not read by the engine): `true` when you set this place by your recommendation and the user has not confirmed it. Write the reason in `why`, in the user's language. The map tags the value `by recommendation` and shows the reason and how to change it. Remove the flag when the user confirms or changes the place.
- `version`: the spec format, `1` for now. Always write it first. A spec without it is read as version 1 and the attack output asks for it (`note-spec-version`); a spec with a higher version than the engine reads stops the run (exit 2) until the plugin is updated.
- `input`: `witness:<name>` or `arg:<name>`; struct fields as `witness:<name>.<field>`.
- `range`: `lo..hi` for numbers, or `Boolean`. Used by the recovery attack.
- `mayReveal.kind`: `value` (the value itself), `fact` (only the condition in `fact`), or `path` (which ledger cell or branch the input selects, A5).
- `mayReveal.fact`: one comparison of the input with a whole number, which the engine checks: `holder_age >= 18`, `tier == 2`, `1 <= tier <= 3` (`<`, `<=`, `>`, `>=`, `==`, `!=`; the name is the input without `witness:`/`arg:`, or its last field). A partial leak passes only when values on the same side of the comparison look the same on chain. A fact written as a sentence ("19 or over") cannot be checked: it allows nothing, so a partial leak of that input still fails, and the entry is listed as unchecked. Put the explanation in `why`.
- `acceptedLeakage`: unavoidable leakage the user accepts, in words (that an action happened, its time, group size). Not checked by the engine; it is part of the description the user agrees to.
- `unlinkable`: pairs of actions that must not be linkable (not tested by the engine; a fixed tag on such an action is reported as a linking clue).
- `vouchedBy`: who vouches for each input (guide chapter 3). Not checked by the engine.
- `hidden[].shareWith`: the one party that may see the value ("verifier only"). On the public ledger the value stays hidden and every failure rule applies unchanged; that party gets the opening (value + nonce) off chain and checks it against an on-chain commitment. The engine checks, from its findings, that some circuit puts a nonce-masked or hashed value of the input on chain (`verifierChecks`: `ok` or `missing`). `missing` means the verifier has nothing to check the opening against. It is not a privacy failure and does not change the exit code; it is counted in `summary.verifierMissing`.
- A finding on a hidden input fails unless `mayReveal` covers it for that circuit.
- Pass it with `node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" attack <dir> --spec <file>`, or put it next to the contract source.
- `range` is inclusive.
- **Range and the engine budget.** The recovery attack tries up to 12000 candidates per input by default. A range wider than that (a full date as `yyyymmdd`, an amount in won) is not searched completely. Choose the unit the app needs (birth year, not birth date; amount bands, not exact amounts) and write that unit's range; if the value must stay wide, say in `acceptedLeakage` or to the user that recovery was not fully tried.
- **Which witnesses to list.** Every witness, including nonces, secrets and Merkle paths, goes under `hidden`; only values with a meaningful small domain get a `range`. A witness revealed as a `fact` or `path` is listed under `hidden` and under `mayReveal`.
- **Unlinkability that is not a pair of actions** (a voter and their choice) cannot be written in `unlinkable`. Write it as: the choice under `hidden` (or `mayReveal` kind `path` if the design reveals it on purpose), and the remaining link (call times in a small group) in `acceptedLeakage`.
