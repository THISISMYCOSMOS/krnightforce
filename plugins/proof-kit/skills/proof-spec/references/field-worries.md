# Field worries: what each decision does to the people on the day

Read this before every reply in steps 1 to 3 of `/proof-kit:spec`. The four questions decide where values sit. They do not, by themselves, bring out what the planner takes for granted and never says: who is standing there, what else records the same moment, what went wrong last year, what they expect to survive a lost phone. A planner does not volunteer these; they come out when a decision is shown as a scene they recognise. That is this file's job. It adds no questions.

## How to use it

1. **In the first reply, state the setting you assumed.** Three lines at most, each a plain statement about the user's real situation that the request did not say and that changes the design: who is physically present, what other record of the same moment exists, who is both operator and user, how money moves. End the block with "Tell me if any line is wrong" once. Save each to `story.assumptions` (`what`, `chose`, `why`). A wrong assumption the user corrects is worth more than a right one they nod at, so pick the ones most likely to be wrong.
2. **With every decision, one scene.** When you ask a question, or record an answer, add one line from the table below that fits *that* decision: a named role from their plan, at a moment in their service, meeting the consequence. Not a mechanism ("the nullifier links"), not a general caution ("consider recovery"). One line, no question mark. If the user's next message reacts to it, treat the reaction as their decision (it may be a hidden wish, or a conflict: rule 10 of the skill).
3. **Stack it.** Append the line to `story.limits` (`text`, `after` naming the step). Never the same scene twice. When the user settles it, move it out of `limits` into what it became (a place, a `conflicts[].chosen`, a lifecycle answer).
4. **Prefer the scene that is most likely to hurt.** Order of preference: something that breaks a thing the user said they want; an exception they will need on a bad day; a way to cheat; an operating cost on site. A reply never carries more than two scenes.

## Scenes by decision

| The decision | Look for this in their situation | Say it as a scene (examples) |
| --- | --- | --- |
| A value is hidden from a role (question 1) | **The bad day.** The role that cannot see the value is the one who must act when something breaks: damage, an accident, a refund, a complaint, a no-show. | "If the tool comes back broken, the lender cannot tell who borrowed it." |
| | **Another record of the same moment.** A camera, a bank transfer, a delivery slip, a group chat, a guard at the door, a paper list. The chain hides it; that record does not. | "The camera by the lockers and the bank transfer still show it." |
| | **The person it is about.** Does the subject see what others said about them (a rating, a report, a score)? Hidden from everyone often has to include them. | "The seller cannot see who gave which score either." |
| | **People with two hats.** A volunteer who is also a member, an operator whose own home is in the list, a family sharing one phone or holding two accounts. | "If the volunteer's own home is on the list, the volunteer recognizes it on their screen." |
| | **Small numbers.** With few people, a time, a place or a count points at one person even when the value is hidden. | "If only two people came at that hour, the time alone narrows it down to one of them." |
| A value is proved as a condition only | **Who vouched, and can they be wrong or lie.** The proof repeats what the issuer said. | "A wrong entry from the district office passes through the proof." |
| | **The edge of the condition.** The day someone crosses the line (turns 19, moves out, the season ends). | "The day before their birthday, they do not pass." |
| A value is public on chain | **It cannot be taken back.** A leaver, a mistake, a court order: the entry stays. | "After the household moves out, its record stays on the ledger." |
| A sentence that is not one circuit: total, compare, ranking (question 2) | **Who sees the individual numbers**, and who has to know the winner to pay them. | "Whoever ranks sees each driver's count, and paying the prize means knowing who won." |
| | **A reason to inflate.** Whoever is paid per count can raise the count. | "If the subsidy is paid per ride, there is a reason to log fake rides." |
| Leaving (question 3) | **What they still hold or owe**: a balance, a debt, a borrowed item, a listed item, a pending reward. And what they want gone. | "If someone moves away with a borrowed tool, the ledger gives no way to get it back." |
| Lost or changed phone (question 3) | **What they assume survives**: history, balance, standing, a ban. Most planners assume "install again and it is there". | "Installing the app on a new phone does not bring back the record they built up." |
| Reissue (question 3) | **Dodging.** Someone suspended, in debt or already rewarded leaves and joins again; one household joins twice. | "A suspended household that leaves and joins again is no longer suspended." |
| Who gains (question 4) | **Who pays, and who holds the money.** A fee, a prize, a subsidy: the payer has to learn something. | "To discount the fee, the management office has to know the unit number." |
| | **What happened before.** The rule usually exists because of one past incident; the design must cover that incident. | "In the dispute you had before, who could show what to whom in this design?" (say it as a statement: "…if a dispute like that one happens again, the mediator has nothing to look at in this design.") |
| Any step on site | **The queue and the signal.** Seconds per person at a door, phone and checker both online, a screenshot not passing, a wallet or app the visitor does not have, who pays the fee per action. | "Each person takes a few seconds at the door, and without a signal nobody gets in." |

## What this is not

- Not a second question. The scene is a statement. The one question of the reply stays the one from the skill's list.
- Not general product advice. Every scene is tied to a value's place, a sentence that is not one circuit, a lifecycle answer or the benefit line.
- Not a result. Nothing here is tested by a run; say `untested` if asked.
