# Next steps

What each result means for the app, and the one thing to do next. `scripts/next-steps.mjs` sorts a report into these rows; the Stop hook and `/proof:attack` use it, so the user always gets a meaning and a next action, never only an engine word.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/next-steps.mjs" report.json            # text, failures first
node "${CLAUDE_PLUGIN_ROOT}/scripts/next-steps.mjs" report.json --json     # items with their row id
```

Exit 4 means some item matched no row: report it with the engine reason as it is, and say the guide has no row for it.

Rules when you tell the user:

- Say the meaning in the words of the user's app (the circuit is an action, the input is the thing the user typed or holds), in the user's language. Keep the circuit and input names in code font next to it.
- Give the next action as written. Pattern names in quotes are sections of `proof:proof-spec` `references/patterns.md`.
- Never change a verdict here: the row only explains what the engine already decided.
- For an untestable item the text output adds `Reason:` with the engine's own reason; pass it on.
- When the output starts with `no-spec`, say first that the run was judged without the user's promise.
- For every allowed disclosure (`public-spec`) the output shows `Spec says:` and `Engine saw:`. Read both to the user and ask whether what the engine saw is no more than the spec says: the engine does not read the fact sentence.
- Korean text for each row (`ko`) is in the script; the plan map uses it.

| Row | Means | Next |
| --- | --- | --- |
| `fail-exposed` | Anyone reading the chain sees {input} of {circuit} as it is. | If it may be public, record it in privacy-spec.json `mayReveal` with the reason (/proof:spec). If not, apply "Hide a value: salted commitment", or "Reveal only a fact" when only a property is needed. |
| `fail-recoverable` | {input} of {circuit} is behind a hash or commitment, but anyone can find it by trying candidates against what is on chain. | Apply "Hide a value: salted commitment": a fresh nonce per value, kept by the user. Being listed in `mayReveal` does not cover this. |
| `fail-recoverable-direct` | {circuit} puts a value made one-to-one from {input} on chain (not a hash), so anyone can work back to {input}. | If {input} may be public, record it in privacy-spec.json `mayReveal` (`kind: "value"`) with the reason. If not, apply "Hide a value: salted commitment", or "Reveal only a fact" when only a property is needed. |
| `fail-partial` | The chain shows a property of {input} in {circuit}: different values give different public results, though some look the same. | If that property is meant to be public, record it as `kind: "fact"` in `mayReveal`. If not, apply "Reveal only a fact" and disclose only the yes/no the design needs. |
| `fail-partial-hash` | A hash or commitment of {input} in {circuit} goes on chain, and values that share a property give the same record, so the property can be read from it. | Listing the fact in `mayReveal` does not clear this: a value recovered through a hash fails even when allowed. Apply "Hide a value: salted commitment" (a fresh nonce per value), or "Reveal only a fact" to disclose the yes/no directly instead of through the hash. |
| `fail-path` | Which ledger cell {circuit} touches, or which steps it runs, depends on {input}, so a watcher learns it. | Apply "Do not choose ledger cells by a hidden value". |
| `fail-split-read` | {circuit} reads {input} more than once, so a user can pass the check with one value and use a different one. | Apply "Read a secret witness once": read it into a local value once, then check and use that value. |
| `fail-foreign-path` | {circuit} accepts the Merkle path of another member's leaf, so a caller can act as a member without being one. | Apply "Membership in a group": compute the leaf in the circuit from the caller's own secret and check the path against that leaf. |
| `public-declared` | {circuit} puts {input} (or a fact about it) on chain on purpose (the code discloses it), and no privacy-spec.json says whether that is intended. | Write privacy-spec.json with /proof:spec so the engine can tell an intended disclosure from a leak. |
| `public-spec` | {circuit} puts {input} (or a fact about it) on chain, and privacy-spec.json `mayReveal` allows it. The engine does not read the spec's fact sentence, so what the spec says and what the engine saw are shown side by side. | Check that the engine saw no more than the spec says. If it shows more (the whole value, or another property), narrow the spec or fix the contract. |
| `no-spec` | This run used no privacy-spec.json (none was given and none sits next to the contract), so it was judged without your promise: every value the code discloses directly passes as declared. | Pass the spec with `--spec <path>` (or put privacy-spec.json next to the contract) and run again. |
| `untestable-circuit` | {circuit} could not be run from the engine's setup, so nothing in it was tested. This is not a pass. | Read the error in the reason. Usually the circuit needs an earlier call or a second user. Check its inputs by hand with the design check (proof:proof-spec, design-tips Part B) and say so in the report. |
| `untestable-type` | The engine cannot build values of the type of {input} in {circuit}, so it was not varied. This is not a pass. | Check this input by hand with the design check (proof:proof-spec, design-tips Part B) and list it as untested. |
| `untestable-rejected` | {circuit} rejects every other value of {input}, so the engine could not vary it. A check may bind it, but that was not shown. This is not a pass. | Find the check that rejects other values and confirm it ties the input to something the contract or an issuer vouches for (bound by, in circuit-design.md). |
| `untestable-run-cap` | The run limit for {circuit} was reached before every attack run on {input} happened. This is not a pass. | Run /proof:attack again with a larger `--budget` (the run limit is the budget plus 2000). |
| `untestable-budget` | {input} of {circuit} looks guessable, but it was not found within the candidates tried. It may still be found with more tries. This is not a pass. | Give the value's real range in privacy-spec.json (`range`), or run again with a larger `--budget`. |
| `untestable-hash-log` | The engine could not recognize the compiled contract's runtime import, so it could not tell hashes from plain values for {input} in {circuit}. This is not a pass. | Compile with Compact compiler 0.36.0 and the matching @midnight-ntwrk/compact-runtime, then run again. |
| `untestable-unread` | privacy-spec.json hides {input}, but no circuit read it in this run, so it was not attacked. The engine attacks what one base run of each circuit reads; a value read only in a branch that run does not take is not tested. This is not a pass. | Find where the code reads {input}. If only some branch reads it, check that branch by hand with the design check (proof:proof-spec, design-tips Part B) and list it as untested. If the code no longer uses it, update privacy-spec.json. |
| `note-assumed-entropy` | {input} of {circuit} goes on chain as a hash or tag, and the engine assumed from its name and type that it cannot be guessed. Recovery was not tried. | If the value is not truly random (a date, an id number, a small count), give its range in privacy-spec.json (`range`) and run again. |
| `note-tag-direct` | {input} of {circuit} goes on chain as a value that changes one-to-one with it, but not as the output of a hash or commitment the engine saw. The engine took {input} to be high-entropy and did not try to recover it, so whether it is hidden was not shown: a value made with plain arithmetic (x * 2, x + 1) can be worked back by anyone who reads the contract. | If {input} must stay hidden, put it through a hash or commitment ("Hide a value: salted commitment"). If the step uses a one-way function the engine does not count as a hash (a public key made from a secret key), check it by hand and list it as untested. |
| `note-tag` | {input} of {circuit} goes on chain as a tag that is the same every time for the same value, so two actions with the same value can be linked. | If these actions must not be linkable, apply "One action per member, unlinkable: scoped nullifier". Otherwise nothing. |
| `link-clue` | privacy-spec.json says {circuit} must not be linkable, but {input} goes on chain there as a fixed tag: calls that use the same {input} leave the same tag, so they can be linked. No attack checks linking yet (A3 is planned); this only reads the tags already found. | Apply "One action per member, unlinkable: scoped nullifier": mix a scope (round, season) into the tag. If the link is acceptable after all, move it from `unlinkable` to `acceptedLeakage`. |
| `note-no-hidden` | {circuit} took no hidden input in this run: it uses only public arguments and ledger state, so there was nothing to hide and nothing to attack. | Nothing, if the design says this step uses no secret. If it should use one (an owner key, a member secret), check that the circuit reads the witness. |
| `note-setup-follow` | {input} of {circuit} could only be varied together with the setup calls before it, so a leak through a value those calls wrote cannot be seen. | Check by hand whether the earlier call writes {input} (or something made from it) to the ledger. |
| `note-setup-wrote` | The value that differed in {circuit} equals a value an earlier setup call wrote, so this may be that write read back, or a real leak of {input}. | Check by hand which ledger cell holds it. The verdict stands until then. |
| `note-t2-only` | {circuit} rejects every other whole value of {input}, so only the split-read test ran on it, and it showed the reads are not tied together (the failure above). Exposure and recovery were not tested on this input. | Fix the split-read failure first, then run /proof:attack again so the whole-value tests can run. |
| `verifier-missing` | {input} is shared with {party} in the spec, but no circuit puts a masked or hashed value of it on chain, so {party} has nothing to check what it receives against. | Apply "Keep what a verifier will re-check" or "Show the verifier only". |
| `unchecked-spec` | The spec entry {input} is not checked by any attack in this engine (linking, accepted leakage and vouching are planned). | Review it by hand with the design check (proof:proof-spec, design-tips Part B) and list it as untested. |
| `stop-compile` | {input} changed and does not compile, so it was not tested. | Fix the compile error, then let the check run again (or run /proof:attack). |
| `stop-engine` | {input} changed and the engine could not run on it, so it was not tested. | Read the engine error. If it says @midnight-ntwrk/compact-runtime is missing, run `npm install @midnight-ntwrk/compact-runtime` in the project. |

Rows starting with `stop-` are for the Stop hook, where `{input}` is the contract file.
