# Orientation (SP-53) progress

Built in Storyteller (STL-6) and Story Play (`src/renewal/step-context.ts`). The Storyteller owns how a step's instructions and first message are composed; Story Play only gathers the step's facts.

## Composing `deps.orientation`

`deps.orientation(context: AttemptContext)` is wired by the attempt's composition (not edited here):

1. Read the attempt's story capture: `readCaptureForAdmission(tx, context.storyId)` gives `direction`, `effectiveSettings`, `references` and the pinned `profile`.
2. Read the pinned profile revision body: `readProfileRevision(db, capture.profile pin)` from `@offscreen/storyteller` gives `body` and `creativeDefaults`.
3. Pick the step's policy: `config.policy[context.kind][context.mode]`.
4. For a continuation, read the latest passage text and the chosen option; for an opening pass `null`.
5. Documents at hand: path, title, version id only (no bodies).
6. `composeOrientation({ body, creativeDefaults }, stepContext({ capture, policy, continuation, atHand }))` returns `{ instructions, userInput }`, exactly the shape `deps.orientation` returns.

## Decisions

- `mode` is not in the words: no requirement makes the Storyteller's text depend on live or scripted; the policy's limits (steps, tool calls, tokens) are in the first message. Cap and deadline are Usage's and the attempt's, not the Storyteller's.
- The host sentence names the terminal tool `submit` (E1-INTERFACE tool table), not the old `submit_proposal`.
- The Agents workspace instructions (`getInstructions`, skills catalog) are appended by the attempt's composition to `instructions` as before; they are Agents', not the Storyteller's.
- NOT RUN: database suites and any model call.
