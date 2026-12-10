---
name: proof:proof-spec
description: Use when designing a Compact (Midnight) contract's privacy before or while writing it, including when a first-time builder asks where a value should go or what mistakes to avoid. Proposes a place per value (device only, proof only, on chain) with design tips, judges what to hide, show or share with one verifier and waits for the user's OK (gate) before circuit design; then designs, writes a compilable skeleton, compares two designs at a fork by running them (the engine's compare), and runs attack tests. Also use when an attack test failed and the user needs the broken criterion and fix. Produces a design proposal, a per-circuit design table (circuit-design.md) and privacy-spec.json.
version: 0.0.2
---

# Proof Kit: privacy design

> Paths under `docs/`, `bench/` and `packages/` in this skill and its `references/` name files in the [krnightforce repository](https://github.com/THISISMYCOSMOS/krnightforce). They are not shipped with the plugin and are not in the user's project; do not search for them. Everything the steps need is in `references/`.

A contract is two things (Kachina): what it does, and what it reveals. You help the user design both, against the twelve criteria in `references/criteria.md`, and write down what it reveals as a leakage description the user agrees to. `/proof:attack` then checks the contract against it. The human guide is [docs/design-guide.md](https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/design-guide.md) in the repository; it is not shipped with the plugin, and everything this skill needs is in `references/`.

## When NOT to use

- Running or reading attack tests: use `proof:proof-attack`.
- Full access-control audits: use `compact-core:audit-compact`.
- Compile errors about `disclose()`: fix the compile first.
- Wallets, proving servers, fees, unshielded tokens, network metadata: out of scope. Say so.

## Pitfalls (read first)

1. **The user decides what may be revealed.** Offer examples and proposals; never fill in answers for them silently.
2. **Do not stop at what the user mentioned.** Information they did not mention (identifiers, photos, wallet addresses, metadata) still exists in their situation; put it in the inventory.
3. **Never present a guidance criterion (3, 9, 10, 11) as checked.** Only attack tests decide pass or fail. The exceptions: T2 checks the part of 10 where a witness is read more than once in a call, and T4 checks that a Merkle path is the caller's own.
4. **A hash is not a commitment.** Never propose `persistentHash` to hide a value with a small range.
5. **A commitment needs a fresh nonce per value**, kept by the user.
6. **Never call a design safe.** Say which criteria the attack tests will check, and which they cannot.
7. **Read each secret witness once** per circuit and reuse the local; two calls are two independent inputs (probe p29).
8. **Recompute results in the circuit.** Committing to a value computed elsewhere fixes it but proves nothing.
9. **Say what the proof does not guarantee** (real-world truth of inputs, completeness of submission, deletion) before designing circuits. First-time builders often assume a proof covers these.
10. **Bind every witness.** An input nothing constrains is the most common real circuit bug ([evidence](https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/evidence.md)). For each witness, name what binds it in the `bound by` column of `circuit-design.md` before writing the skeleton. An empty cell is a design gap: stop and ask.
11. **Give tips before the test, and say which ones the test covers.** Proposing a place for each value (`references/design-tips.md`, Part A) and checking the design table for common mistakes (Part B) is your job, not only fixing failures afterwards. Most of those mistakes are not tested by `/proof:attack` (nullifier and salt reuse, caller identity, an input read once and bound by nothing, time from the caller); mark them untested every time, before and after the attack run.
12. **Before the first engine run, every statement about what is hidden is a plan.** Until `/proof:attack` has run on this contract, say "planned" (Korean `실행 전`) for every place you propose, never "hidden" or "safe" as a result. The plan map shows the plan as it forms: it redraws by itself every time you save `privacy-spec.json` (see "The map follows the talk"), and every value is marked `실행 전` there until the engine runs.

Lessons from a real build (Korean, repository only): [lessons-first-build.md](https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/design-guide/lessons-first-build.md).

## Talking to a first-time builder

Most users have never written a Compact contract. They can say who should see what; they cannot yet judge a commitment against a hash. So:

1. **Ask about people, not mechanisms.** The gate asks "who may see this", in the user's words. The Midnight mechanism column is shown as information, with one line on what it costs the user (`midnight-terms.md`, "In the user's words"). Do not ask the user to approve a mechanism they cannot judge.
2. **Keep internal ids out of what the user agrees to.** Attack ids (A1, T2, T4), probe numbers (p29) and criterion numbers go in part 5 of the proposal and in the files, not in the inventory or in part 2.
3. **When the user does not know, propose and mark it.** Carry on with the recommended answer and mark it "(assumed — please confirm)" in the table, then list every such mark at the end of the step. Never block on a question the user cannot answer; never drop the mark silently.
4. **Say what the user must keep.** Every secret and nonce the design gives the user is something their device must store. Say what is lost if it is lost (they cannot prove again, cannot vote, cannot enter).

## One question at a time, and the map carries the rest

A first-time builder cannot answer nine questions at once, and half of them come back as "as you recommend". That is approval, not a decision. So in steps 1 and 2:

1. **The first reply already has the map, with every value placed.** Restate the app in one sentence and write the draft `privacy-spec.json`: the `story` with every step, the values you expect under `labels`, and a place for each of those values in `hidden` or `mayReveal`, set by your recommendation with `"assumed": true` and a `why`. Only then ask. A value left under `자리 미정` is a value the user cannot react to; after the first reply that tray holds only values where your recommendation would put something the user named on chain in the clear (rule 4), and each of those is the next thing you ask. Never spend the first reply on text alone, and never wait for the user's answers before placing values: they change a place by saying so.
2. **One question per reply, and only the four Midnight questions.** The user can get general product questions (who the users are, which features, what the screens look like, how it earns money) from any assistant; do not ask them here. Fill those gaps yourself from the plan and carry on. Ask, in this order, only what applies to this plan, and skip a question the plan already answers:
   1. **Where does each value sit?** On my device only, proved as a condition only, or public on chain. Ask about the values the user named; place the rest by recommendation (rule 3).
   2. **Does this sentence hold as one circuit?** A sentence of type `total`, `compare`, `real-world` or `cancel` does not (`미결정` on the map). Give the options and what each costs.
   3. **What happens to the hidden value when someone leaves, loses the device, or is reissued?** Ask it about the secret the user must keep, with an example from their app: after leaving, does the old secret still pass; after a lost phone, can the user ever prove again; at reissue, who learns that the old and the new entry are the same person, and is the old one voided. These three are asked, never set silently: this is where a first build breaks after launch.
   4. **Who gains from this hiding?** Name the side that must adopt the service (deploys it, pays for it, or changes its process) and what each side gains from the value being hidden. If the adopting side gains nothing, say so in plain words: the hiding helps one side only, and that side cannot make the other adopt it. Then ask about any two promises that cannot both hold (reissue after a lost phone against "nobody knows who holds it"; "only the total is public" against one vote per transaction).

   Each answer goes into the spec in the same reply, so a part of the map fills in: 1 moves a value into its column (`hidden`, `mayReveal`), 2 fills `steps[].needs`, 3 fills `story.lifecycle` (`leaves`, `loses`, `reissue`), 4 fills `story.benefit` and `story.conflicts[].chosen`. Give the options and what each costs in one or two lines, and your recommendation.

   **Choosing the next question.** Before every reply, read the map's own list, not the last answer: `먼저 정할 것` (open `미결정` sentences, lifecycle blanks, open conflicts, the benefit line) and the `자리 미정` tray. The next question is the first item still open there, in the order 1 to 4 above. An answer that opens a new branch (a detail of the option the user just picked) does not jump the queue:
   - **At most one follow-up on the same item.** If the user's answer leaves a detail open, ask about it once. After that, set the detail by recommendation (`assumed`, or `story.assumptions`), say so in one line, and go back to the list.
   - **Never three replies in a row on one item.** If you notice it, close the item with your recommendation and move on; the user can reopen it from the map.
   - **Say how much is left.** End the reply with one short line such as "남은 것: 미결정 1건, 수명 주기 2칸", taken from the map, so the user sees the list shrinking.
   - **Do not go to step 3 while the list has open items** unless the user says to; then record each open item as `"not handled"` or as an assumption, so it stays visible.
3. **Decide the rest yourself, and mark it.** Anything the user cannot judge yet (where a nonce lives, a commitment against a hash, the lifecycle answers `ends`, `changes` and `rush`) you set by your recommendation: save it with `"assumed": true` and the reason in `why` (lifecycle answers: "(assumed)"). The map tags it `추천으로 정함`. Do not ask about these one by one. Say once, in one line, how many you set and that each can be changed from the map.
4. **Ask only what is the user's to decide**: what other people may see, a conflict between two things they asked for, and anything that becomes public that they did not mention. A recommendation never puts a value the user named on chain in the clear, and never drops a wish, without asking.
5. **Do not repeat the map in chat.** The inventory and the place of each value are on the map; in chat give only what changed since the last reply, the scene of rule 8 and the one question. A reply in steps 1 and 2 is those three and nothing else: aim for under twelve lines: what changed, the scene, the question. The full tables go to the files (`privacy-spec.json`, `circuit-design.md`), not the conversation.
6. **The gate is one question too.** Before circuit design ask once: "Shall I go on with the map as it stands? n places are my recommendation." If the user changes one, save it (the value moves on the map) and ask again.

7. **Show who knows what, and get it confirmed.** An open "who must not see this?" misses people the user did not think of (the seller themself, the staff at the door). So after the first places are set, write `story.knows`: one row each for the operator, the on-site staff, other users, the person themself and someone watching the chain (use the plan's own roles), with what each comes to know and what each does not. Tell the user the table is on the map and ask in one line whether any row is wrong. This takes the place of the "who may see this" question; it does not add one. When the user agrees, set `knows.confirmed` to `true`; when a place changes, update the rows and clear it.
8. **Every decision comes with the scene it causes.** The four questions do not bring out what the planner takes for granted and never says (the camera by the lockers, the volunteer whose own home is on the list, last year's dispute, "install again and it is all there"). Those come out when a decision is shown as something a named person in their service runs into. So, following `references/field-worries.md`: the first reply states the setting you assumed, three lines at most, ending once with "틀린 줄이 있으면 말해 주세요"; and every reply in steps 1 to 3 carries one scene (two at most) that fits the decision in that reply, chosen from the table there: the bad day for the role that cannot see the value, another record of the same moment, the person the value is about, people with two hats, what a leaver still holds, what a lost phone takes with it, who dodges by rejoining, who pays. A scene is one line in the user's words with no question mark; append it to `story.limits`. Never a mechanism, never a general caution, never the same scene twice. If the user reacts, that is their decision: handle it as a wish or a conflict (rule 10). This adds no question; the one question of the reply is still the one from the list.
9. **What the user said is theirs; the rest is reviewed once.** A place the user asked for in words ("hide the seat too") is never `assumed`; the map tags it `직접 정함`. Decisions you made that are not places (how many seats, a fee, whether reissue exists, a deadline) go to `story.assumptions` as `what`, `chose`, `why`. Before the skeleton (end of step 3), ask once: "n decisions are my recommendation; they are listed on the map under 추천으로 정한 것. Change any?" Then set `story.assumedReviewed` to `true`. Do not write code while it is unset.
10. **A change that collides with a promise goes on the map first.** When the user asks for a change, during planning or after code exists, check it against `hidden`, `unlinkable`, `story.knows` and the conflicts already chosen. If it breaks one, do not edit the contract and do not answer in chat only: first write the collision to `story.conflicts[]` with `between`, `leaks` (what would become known, to whom, in the user's words), `values` (the inputs it touches) and two `options` with what each costs. The map's headline then reads `정하는 중인 충돌 n건`, the cards it touches are tagged, and the two options sit side by side. Then ask which one. Write `chosen` and update `knows` when they pick. A note in another file is not enough: what is not in the spec is not on the map.

Rule 1 of the pitfalls still holds: you propose, the user decides. `assumed` is how a proposal the user has not looked at stays visible instead of passing as their decision.

## The map follows the talk

The user should see the plan take shape, not read it at the end. A hook redraws the plan map (`privacy-map.html` beside the spec) every time `privacy-spec.json` is written, and an open page reloads by itself. So save the spec as a draft as soon as there is something agreed, and save it again at each agreement:

1. **After step 1 is agreed**: write `privacy-spec.json` with `contract` (the planned file name) and `story` only, each step with `uses` (the values that move in it) and `seen` (who sees what at that moment, one line) so the flow line at the top of the map can light up the cards of a step, including each step's `type`, the `lifecycle` answers, `benefit`, any `conflicts` and, for a sentence that needed a choice, the option the user picked as `needs` (`references/privacy-spec.md`). The map shows the type after each sentence, marks a sentence or a conflict whose choice is still open `미결정`, a lifecycle answer nobody handled `미처리`, and a hiding the adopting side gains nothing from, so save even when something is open and save again when it is settled. In `story.labels`, name every value the plan mentions, including the ones from the inventory you are about to propose. The map shows the steps and lists those values under `자리 미정` (no place yet).
2. **After the step 2 gate**: add `hidden` and `mayReveal` for every item the user agreed to. If the user agrees item by item, save after each. Values move from `자리 미정` to their place.
3. **After step 3**: complete the file (`range`, `fact` sentences, `unlinkable`, `vouchedBy`, `acceptedLeakage`).

Only write what the user agreed to; a proposal still waiting for an answer stays out of the file (the value stays under `자리 미정`). The first time the map is drawn, tell the user once to open `privacy-map.html` in a browser and keep it next to the conversation. After that, do not announce every redraw; say what changed in the plan. When the contract compiles and is attacked (step 5, or the Stop hook after any change), the same page fills in with the run results.

A draft is not a result: until the engine has run, every place on the map is a plan (pitfall 12).

## Flow

Start from an idea, or from an existing contract.

**From an existing contract, ask first, then read.** Before reading the code, ask one line: "Who must not see what? (for example: other members must not see my vote)". The answer is the user's promise; the code is not. Then draft step 1 and the step 2 table from the exported circuits, witnesses and ledger fields, put the user's answer next to each value, and point out only the rows where the code does something else (a value the user wants hidden is written to the ledger, a value they did not mention leaves the device). Ask the user to confirm those rows; do not walk them through the rows that already agree. If the user does not know yet, carry on from the code and mark every row "(assumed — please confirm)".

**Step 1. Plan.** Take the user's plan or one-line idea. (How to ask is fixed by "One question at a time" above: the checks below decide which single question comes first; everything else is set by recommendation and marked.) Restate the app in one sentence and list the steps in the order they happen: every step a person takes, not only the ones that become circuits. Applying, accepting, reviewing, mediating, handing something over in person, paying outside the app are steps too; they go into `story.steps` with their `actor` and no `circuit`, and the map shows them in the flow marked `체인 밖`. A plan whose flow shows only the circuit calls hides who does what in between, and that is where values pass from hand to hand unseen. For each such step fill `seen` (what that person sees or learns while doing it). Then list the circuits: who calls each, what it changes on the ledger. If the idea is short, fill the gaps yourself as a situation (who the people are, what they hold, who checks what), as the walkthroughs do; do not ask the user general questions to fill them. Before asking, run the plan check (`references/design-tips.md`, Part D): give every sentence of the plan its type from D1 and say in one line what that type needs (a party, a second step, something revealed), then go through the lifecycle questions in D2 (ask `leaves`, `loses` and `reissue`; set the others by recommendation) and the adoption question in D5. Then check the plan for these conflicts and name any you find in plain words:
- **The one who vouches sees the value.** If the party the value must be hidden from is also the party that checks it (a venue that checks ID cards, an office that reads the documents), the goal cannot hold. Propose a separate issuer, or say the goal changes (`patterns.md`, "The one who vouches sees the value").
- **A hidden input and a public total.** "Each choice is secret, the total is public" leaks the choice when the total moves once per transaction. Name the options (`patterns.md`, "Hidden inputs, public total") and let the user pick.
- **The exact fact.** Pin down the fact to prove ("19 or over" by birth year or by full date; "this month" by whose calendar) and where today's date comes from (an operator-set public value or `blockTimeGte`; see `midnight-terms.md`).
- **Several people's hidden values.** "The highest bid wins", "the average is public": one person's proof sees only that person's device and the public ledger, so no single circuit compares or adds values that stay hidden from everyone. Name the options (`patterns.md`, "Compare hidden values of several people"; for totals, "Hidden inputs, public total") and let the user pick.
- **"Once" and "members".** Who counts as a member, and the unit of "once" (per event, per season, ever) (`patterns.md`, "Decide the unit of once").

Ask "Is this right?" Once the user agrees, keep the plan as the `story` of `privacy-spec.json` (`references/privacy-spec.md`): the roles, each step in the user's words with its circuit and its sentence type, what it leaves on the ledger, the lifecycle answers, who gains from the hiding, and the conflicts with what the user chose. The map can then show the attack results by role and step instead of by function name. Save this draft now (see "The map follows the talk").

**Step 2. Hide judgement.** The inventory goes to the map, not into a table in chat: save every item to the spec with its place (`assumed` where the user has not decided) and show in chat only the rows that need the user's decision. Before asking what to hide, build the data inventory: list the information that usually exists in this situation, not only what the user mentioned, following `references/data-inventory.md`. Give a proposal for every item, with a reason, using the defaults by kind of value in `references/design-tips.md` Part A: **hide**, **show to everyone**, **show to one verifier only** (`shareWith`), or **leave off chain**. Anything the app does not need is proposed hidden or left off chain. Flag combinations of public items that can identify a person. Map each item to the Midnight mechanism that carries it (`references/midnight-terms.md`), explaining each term precisely the first time. Say what the proof will not guarantee (pitfall 9).
- **GATE.** Ask "Is this right?" and do NOT start circuit design until the user agrees. If the user changes an item, update the table and ask again.

**Step 3. Design.**
- Ask the four questions that are still open, one at a time, each with an example from their app: which values must stay hidden; what may be revealed, values or facts, and why; which actions must not be linkable; who vouches for each value the user supplies. Answers already settled in step 2 are not asked again.
- Give the design proposal in the five parts of `references/design-output.md`: what goes where; what each circuit reveals; building block per value with its pitfall; works / does not work; how it will be checked.
- Ask the user to agree to part 2. Then write `privacy-spec.json` next to the contract in the format of `references/privacy-spec.md`, completing the draft saved in steps 1 and 2. The plan map redraws by itself: the user sees each value in its promised place, marked `실행 전`, before any code exists.
- Save the design as `circuit-design.md` next to `privacy-spec.json`, in the format of `references/circuit-design.md`: one row per circuit and input, with what binds each witness. List every empty `bound by` under `## Design gaps` and ask who vouches; do not start the skeleton while a gap is open unless the user accepts it in words.
- Fill `## App promises (not checked)` in `circuit-design.md` (`references/circuit-design.md`, rule 10): the promises the DApp code must keep (a nonce made once and stored, secrets never sent to a server or a log, a witness that returns the same value on each read). Tell the user in one line that no run of the contract checks them.
- Fill `## Kept by the user` in `circuit-design.md` (`references/design-tips.md`, Part D3): one row per secret or nonce the user's device must store, with what is lost if it is lost and how it is recovered. An empty recovery cell is a design gap: ask, as for an empty `bound by`.
- **Design check.** Run Part B of `references/design-tips.md` against `circuit-design.md` and `privacy-spec.json`. Show the items that apply, split into tested and untested, each with its fix. Fix what the user agrees to, update both files, and only then write the skeleton. An untested item the user keeps goes into `acceptedLeakage` or `## Design gaps` as accepted.
- At a design fork, use the fork comparison below.

**Step 4. Skeleton.** Write a compilable Compact skeleton from `circuit-design.md`: ledger fields, witnesses, circuits and the hiding building blocks, following the rules in `references/skeleton.md`. Compile it with `compact compile --skip-zk`. A compile error is fixed before going on.

**Step 5. Attack and map.** Run `/proof:attack` (engine: `node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" attack <dir> --spec privacy-spec.json`), then `/proof:map`. For each failure, name the criterion from its `criteria` field and the matching pattern from `references/patterns.md` (pitfall first, then the fix), fix it, and rerun until the tests pass. Report in the order of the user's wishes and in their words ("the seat stays off the chain: checked, not found"), not in the order of the attack list; keep attack ids, English engine sentences and counts the map does not show out of the reply, and give the same numbers the map gives. Say plainly which wishes were not run at all (what the app does, such as blocking a second entry, is not something the attack run exercises). Then report as in `references/design-tips.md` Part C: no failures in what the engine tests, plus the untested items from the design check that still apply and every app promise from `circuit-design.md`.

## Fork comparison

Used during steps 3 and 4. A fork is a point where two reasonable designs reveal different things or change who vouches. Examples: `blockTimeGte` on a purchase date versus comparing with a public calendar; hashing a plate number versus mixing in an operator secret.

1. Write both options as small compilable variants (`A.compact`, `B.compact`).
2. Run:
   ```
   node "${CLAUDE_PLUGIN_ROOT}/engine/proofkit.mjs" compare A.compact B.compact --spec privacy-spec.json --title "<option A>" --title "<option B>"
   ```
3. Show the user the "what differs" table and the two maps.
4. Let the user choose. Recommend one, with a reason.

Only ask about forks that change what is revealed or who vouches. Do not ask about choices that change neither. The verdicts come from the engine run, never from your reading of the code.

If `compact` is not available or the engine cannot run, say so, show both options with what each is designed to reveal, mark the comparison "not run", and recommend one. Do not present a verdict.

Worked examples of the flow (Korean, repository only; the steps above do not depend on them): [walkthrough-health-credential.md](https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/design-guide/walkthrough-health-credential.md); from a one-line request, with step 1 planning the situation: [walkthrough-car-club.md](https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/design-guide/walkthrough-car-club.md), [walkthrough-scholarship.md](https://github.com/THISISMYCOSMOS/krnightforce/blob/main/docs/design-guide/walkthrough-scholarship.md).
