# Virtual user (English) run 2 — README.en.md only

Read: README.en.md, docs/WHEN-NOT.md (linked). Help used: 0. Work dir /tmp/vuen (package copied to /tmp/call-guard-build, Node v22.23.5).

## Done
- Install steps (L22-28) worked as written: npm install, npm pack → /tmp/proof-kit-call-guard-0.1.0.tgz, `npm install` the tgz in /tmp/vuen. `npx call-guard doctor --journal ./journal` → "no journal folder ... (nothing was created)".
- Example (L38-102) saved verbatim as try-call-guard.mjs. `cut` → exit 1; rerun → `reconcile: [ 'stored (landed in block 1; saved)' ]`, `{ votes: 1 }`, journal 0; `call` → SucceedEntirely, block 2, votes 2. Matches L106-117 exactly.
- Other outcome: `dropped`. Variant: in submitTx add `if (mode==='drop') process.exit(1)` before the tx lands. First rerun gave `pending` (TTL 10 min not passed; journal kept 1 entry), not `dropped`. Making the fake chain's `time` 1 h ahead (`new Date(Date.now()+3.6e6)`) gave `dropped (... past its TTL ... (+120 s): it can no longer land)`, journal 0, state null. Worked, but only after I reasoned it out (see S1).

## Answers (README.en.md only)
- Outcomes for the end user: stored = done; dropped = not applied, retry safe (cannot double-apply); pending = still checking, may take minutes, lock same-state buttons; offline = no connection, will recheck, record kept; undecidable = partly applied, operator calls resolve(), not automatic; conflict = overlaps with a change made elsewhere, user chooses, never auto-overwritten; busy = in progress in another window, retry later; unreadable = recovery record can't be opened (password/damage), discard() needs permanent-loss warning; foreign = record from another network/account, same warning (L153-163).
- DApp must show: text chosen by `outcome`, not `detail` (L151); lock buttons on pending; permanent-loss warning before discard(); catch PendingCallError / CallNotStoredError (showPending with retryAfterMs) / InvariantError / other = not sent (L136-144).
- When not to use: private state can be re-derived from a master secret + public values; or all state is on chain / no private state change (L184-185; callTx refuses without privateStateId).
- ttlSeconds: `providers.config.ttlSeconds`, "short, e.g. 600" (L123, L128); inferred it is the tx time-to-live, and that dropped/pending depend on TTL + 120 s margin (L156-157). Never stated directly what it does.
- indexerUri: GraphQL v4 URL the guard asks whether the tx landed (L95 comment, L131, L123 "or your own chain"). Inferred; purpose never stated in one sentence.

## Stuck / guess / unclear
Blocking: none for the main path.
- S1 (minor→near-blocking for "another outcome", L119): README.en shows only stored. Says Korean README has `dropped`/`offline` variants, but I may not/can't read that. To reproduce dropped I had to guess (cut before submit is not enough: gives `pending` because TTL is 10 min, L87). Suggest a ready 3-line `dropped` variant in English, plus a note that `pending` appears first.
- S2 (minor, L6/L187): WHEN-NOT.md is Korean-only; an English reader gets only the 2-bullet summary (L184-185). Link should say "(Korean)".
- S3 (minor, L4, L119, L180): several pointers to Korean-only content (full limits, variations, fake→real table).
- S4 (minor, L23): `cp -r krnightforce/packages/call-guard` assumes the cwd is the parent of the repo; I used an absolute path.
- S5 (minor, L26, L27): `npm install` in /tmp/call-guard-build printed an audit warning; harmless but unmentioned. `<your DApp folder>` has no package.json requirement stated; npm created one.
- S6 (minor, L32): `doctor` prints a "no journal folder" message when nothing exists; fine, but CALL_GUARD_PASSWORD role unexplained.
- S7 (minor, L16 vs L156): "TTL + margin (default 120 s)" — where to configure margin is not said in the English README.
- S8 (minor, L123, L128): ttlSeconds "short" — no explanation why short, and no lower bound (too short vs the ≈21.5 s window, L12?). Unclear.
- S9 (minor, L36, L38-39 comments): example's "kill the process right after the node accepted the tx" vs. text at L119 "dies after the transaction reached the 'chain'" fine.
- S10 (minor, L151): `reconcile()` result field names (`outcome`, `detail`) and `retryAfterMs` appear without a type listing.
- S11 (minor, L162/L159): `resolve()` and `discard()` signatures never shown in English README.
- S12 (minor, L178): "6 of 26 need a journal" — unclear what "need" means without WHEN-NOT.

## English that reads wrong / awkward
- L3 "finish the whole path ... even if the app is cut off" okay; "cut" as a noun/verb for "interrupt" (L38-40, L119) is unusual; "interruption" would be clearer.
- L12 "hand-off to the wallet to save" ok but "node acceptance time not recorded" dangling.
- L14 "one implementation of the problem #807 describes" → "an implementation of what #807 describes".
- L40/L76 "node" = blockchain node vs Node.js ambiguous (L31 "Node 22.18").
- L87 "ttl: time in ms (now + 10 min)" fine.
- L123 "Preconditions" list is run-on.
- L156 "Retrying cannot double-apply" fine; L159 "this needs review" vague.
- L165 "make no decision when the chain cannot be asked" — odd; "when the chain cannot be reached".
- L169 "No real user incident recorded (0)" redundant.
- L178 "Virtual-user tests are a proxy" — "stand-in".
