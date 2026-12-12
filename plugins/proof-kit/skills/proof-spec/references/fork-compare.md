# Fork comparison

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

When the user picks one, update `circuit-design.md` and `privacy-spec.json` together (`circuit-design.md`, rule 6).
