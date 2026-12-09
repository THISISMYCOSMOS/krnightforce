# Plan check, before the inventory

Run this in step 1, before asking "Is this right?". A first-time builder writes the plan as sentences about the service; some of those sentences do not hold as one circuit, and some sentences the design will need are missing. Nothing in this part is tested by `/proof:attack`: it is a reading of the plan. Say so.

### 1. Conflicts to name

Check the plan for these and name any you find in plain words; let the user pick an option.

- **The one who vouches sees the value.** If the party the value must be hidden from is also the party that checks it (a venue that checks ID cards, an office that reads the documents), the goal cannot hold. Propose a separate issuer, or say the goal changes (`patterns.md`, "The one who vouches sees the value").
- **A hidden input and a public total.** "Each choice is secret, the total is public" leaks the choice when the total moves once per transaction (`patterns.md`, "Hidden inputs, public total").
- **The exact fact.** Pin down the fact to prove ("19 or over" by birth year or by full date; "this month" by whose calendar) and where today's date comes from (an operator-set public value or `blockTimeGte`; `midnight-terms.md`).
- **Several people's hidden values.** "The highest bid wins", "the average is public": one person's proof sees only that person's device and the public ledger, so no single circuit compares or adds values hidden from everyone (`patterns.md`, "Compare hidden values of several people"; for totals, "Hidden inputs, public total").
- **"Once" and "members".** Who counts as a member, and the unit of "once" (per event, per season, ever) (`patterns.md`, "Decide the unit of once").

### 2. A type for every plan sentence

Give each sentence of the plan one type and show the user the last two columns in their words.

| Type (`story.steps[].type`) | Example sentence | How it holds | What it needs |
| --- | --- | --- | --- |
| `own-fact` | "19 or over" | one circuit, a fact about the caller's own hidden value | someone to vouch for the value (`patterns.md`, "Someone must vouch for a credential") |
| `membership` | "members only" | one circuit plus an enrol circuit | who enrols; the group size is the anonymity set |
| `once` | "once per season" | one circuit with a scoped nullifier | the unit of "once"; a secret the user keeps (`## Kept by the user`) |
| `total` | "only the tally is public" | pick one option of "Hidden inputs, public total" | the choices become public, or one tallier is trusted |
| `compare` | "the highest bid wins" | pick one option of "Compare hidden values of several people" | two calls per person and a rule for those who do not open, or an organizer who sees every value |
| `time` | "after the deadline", "for over a year" | an operator-set public value or `blockTimeGte` | where the time comes from; the bound becomes public |
| `real-world` | "really attended" | not by a proof | a party that checks it and vouches (pitfall 9) |
| `cancel` | "a member who leaves cannot enter" | pick one option of "People who leave" | a way to void what was issued |

A sentence that fits no type is asked about, not forced into one. A sentence of type `total`, `compare`, `real-world` or `cancel` never passes silently: name what it needs before the user agrees to the plan.

### 3. Five lifecycle questions

First-time builders plan the day everything works. Ask these, each with an example from their app; an answer of "nothing" is recorded too. If the user does not know, carry on with the recommended answer marked "(assumed — please confirm)". Save the answers in `story.lifecycle`.

| Key | Question | Why it matters for the design |
| --- | --- | --- |
| `ends` | When is this over (a deadline, the end of a season), and who says what time it is? | a `time` sentence and its source |
| `leaves` | What happens when someone leaves or loses the right? | "People who leave" |
| `loses` | Must a user who loses or changes their device be able to go on? | `## Kept by the user` recovery; reissue needs a way to void the old entry |
| `changes` | What may change later: the operator's key, a rule, a threshold? | "Plan for change at deployment" |
| `rush` | Which action do many people take at the same moment? | `design-check.md`, item 13 |

### 4. How to report it

In Korean, plain nouns: `기획 점검` for this part, one line per item as `{유형} · {기획 문장} · {필요한 것}`; an item still open is `미결정`, counted as `미결정 {n}건`; lifecycle answers the user did not handle are `미처리`. All items of this part are `미시험`.
