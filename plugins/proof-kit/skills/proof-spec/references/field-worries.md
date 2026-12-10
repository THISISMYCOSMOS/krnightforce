# Field worries: what each decision does to the people on the day

Read this before every reply in steps 1 to 3 of `/proof:spec`. The four questions decide where values sit. They do not, by themselves, bring out what the planner takes for granted and never says: who is standing there, what else records the same moment, what went wrong last year, what they expect to survive a lost phone. A planner does not volunteer these; they come out when a decision is shown as a scene they recognise. That is this file's job. It adds no questions.

## How to use it

1. **In the first reply, state the setting you assumed.** Three lines at most, each a plain statement about the user's real situation that the request did not say and that changes the design: who is physically present, what other record of the same moment exists, who is both operator and user, how money moves. End the block with "틀린 줄이 있으면 말해 주세요" once. Save each to `story.assumptions` (`what`, `chose`, `why`). A wrong assumption the user corrects is worth more than a right one they nod at, so pick the ones most likely to be wrong.
2. **With every decision, one scene.** When you ask a question, or record an answer, add one line from the table below that fits *that* decision: a named role from their plan, at a moment in their service, meeting the consequence. Not a mechanism ("the nullifier links"), not a general caution ("consider recovery"). One line, no question mark. If the user's next message reacts to it, treat the reaction as their decision (it may be a hidden wish, or a conflict: rule 10 of the skill).
3. **Stack it.** Append the line to `story.limits` (`text`, `after` naming the step). Never the same scene twice. When the user settles it, move it out of `limits` into what it became (a place, a `conflicts[].chosen`, a lifecycle answer).
4. **Prefer the scene that is most likely to hurt.** Order of preference: something that breaks a thing the user said they want; an exception they will need on a bad day; a way to cheat; an operating cost on site. A reply never carries more than two scenes.

## Scenes by decision

| The decision | Look for this in their situation | Say it as a scene (examples) |
| --- | --- | --- |
| A value is hidden from a role (question 1) | **The bad day.** The role that cannot see the value is the one who must act when something breaks: damage, an accident, a refund, a complaint, a no-show. | "공구가 망가져서 돌아와도 빌려준 집은 누가 가져갔는지 알 수 없어요." |
| | **Another record of the same moment.** A camera, a bank transfer, a delivery slip, a group chat, a guard at the door, a paper list. The chain hides it; that record does not. | "보관함 앞 CCTV나 계좌이체 내역에는 그대로 남아요." |
| | **The person it is about.** Does the subject see what others said about them (a rating, a report, a score)? Hidden from everyone often has to include them. | "판매자 본인도 누가 몇 점을 줬는지 못 보게 됩니다." |
| | **People with two hats.** A volunteer who is also a member, an operator whose own home is in the list, a family sharing one phone or holding two accounts. | "봉사자 본인 집이 목록에 있으면 봉사자는 자기 화면에서 그 집을 알아봅니다." |
| | **Small numbers.** With few people, a time, a place or a count points at one person even when the value is hidden. | "그 시간에 온 사람이 두 명뿐이면 시각만으로 누군지 좁혀져요." |
| A value is proved as a condition only | **Who vouched, and can they be wrong or lie.** The proof repeats what the issuer said. | "구청이 잘못 올린 자격은 증명이 걸러 주지 못해요." |
| | **The edge of the condition.** The day someone crosses the line (turns 19, moves out, the season ends). | "생일 전날에는 통과하지 못해요." |
| A value is public on chain | **It cannot be taken back.** A leaver, a mistake, a court order: the entry stays. | "이사 간 뒤에도 그 집 기록은 장부에 남습니다." |
| A sentence that is not one circuit: total, compare, ranking (question 2) | **Who sees the individual numbers**, and who has to know the winner to pay them. | "순위를 매기는 쪽은 운전자별 횟수를 보게 되고, 상품을 주려면 당첨자가 누군지 알아야 해요." |
| | **A reason to inflate.** Whoever is paid per count can raise the count. | "횟수만큼 지원금이 나오면 가짜 탑승을 올릴 이유가 생깁니다." |
| Leaving (question 3) | **What they still hold or owe**: a balance, a debt, a borrowed item, a listed item, a pending reward. And what they want gone. | "공구를 빌려 간 채 이사 가면 돌려받을 길이 장부에는 없어요." |
| Lost or changed phone (question 3) | **What they assume survives**: history, balance, standing, a ban. Most planners assume "install again and it is there". | "새 폰에 앱을 다시 깔아도 쌓은 실적은 따라오지 않아요." |
| Reissue (question 3) | **Dodging.** Someone suspended, in debt or already rewarded leaves and joins again; one household joins twice. | "정지된 집이 탈퇴하고 다시 가입하면 정지가 풀린 것과 같아집니다." |
| Who gains (question 4) | **Who pays, and who holds the money.** A fee, a prize, a subsidy: the payer has to learn something. | "관리비를 깎아 주려면 관리사무소는 그 집 호수를 알아야 해요." |
| | **What happened before.** The rule usually exists because of one past incident; the design must cover that incident. | "예전에 다툼이 났던 그 상황이라면 이 설계에서는 누가 누구에게 무엇을 보여 줄 수 있나요." (say it as a statement: "…그때처럼 다툼이 나면 이 설계에서는 중재자가 볼 수 있는 것이 없습니다.") |
| Any step on site | **The queue and the signal.** Seconds per person at a door, phone and checker both online, a screenshot not passing, a wallet or app the visitor does not have, who pays the fee per action. | "입구에서 한 사람에 몇 초씩 걸리고, 통신이 안 되면 들어갈 수 없어요." |

## What this is not

- Not a second question. The scene is a statement. The one question of the reply stays the one from the skill's list.
- Not general product advice. Every scene is tied to a value's place, a sentence that is not one circuit, a lifecycle answer or the benefit line.
- Not a result. Nothing here is tested by a run; say `미시험` if asked.
