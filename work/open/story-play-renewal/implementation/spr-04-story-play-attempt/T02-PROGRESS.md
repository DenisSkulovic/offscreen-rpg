# SPR-04 T02 progress (guarded model call)

Branch `change/spr-04-t02`; code in `packages/domain/story-play/src/renewal/model-call/`.

## Built

- `types.ts`: `ModelCallInput` (identities, route, exact input text, deadline, `quote(wire)`), `ModelCallDeps` (db, invoker `prepareWire`/`invoke`, clock), `ModelCallResult` (`accepted` with stored JSON text and digest, `failed`, `released`, `held`), `ModelCallUnacknowledged` (throw = run again), row states `MODEL_CALL_STATES`, `Call`.
- `store.ts`: row load, `record` (fixes the deadline once and stores the exact input in `story_text` with the row, before any reservation), `setState`, `committed`.
- `transitions.ts`: `reserve` (replay uses `expect: 'existing'`), `release` (done only when Usage says `released`), `authorize` (a refusal releases in the same transaction; one authorization per call).
- `settle.ts`: `settle` (B: reports the supplier evidence to Usage, checks `attemptClearance` is `clear` in the same transaction, then stores the result and sets `accepted`) and `resolveAccepted` (recovery: reads text, then a finance transaction re-checks clearance and that the text is unerased).
- `call.ts`: `runModelCall` (deadline before reserving; stable wire; stop before send releases; one permit matching the wire digest; authorized-but-unsent is released) and `recover` (sends nothing). A `released` row is reset to `recorded` with the next reservation key, same input and same deadline.

## Not built / open

- Not wired: no caller yet (T03 composes it: route, quote function, deadline, tools, `harness.storyteller`, `runAttempt`, fault points `before_send`, `record_input_fails`, `cancel`). Harness members unchanged.
- No tests run: `model-calls.integration.ts` needs a database (NOT RUN). No unit tests of its own.
- Attempt fence (attempt state, executor, erasure mark, cancellation request) is not checked in these transactions; T03 must add it.
- The `unknown` Usage outcome path with two effect ids relies on Usage raising `effect_conflict` from two reports; unverified.
- `recover` returns `held` for `authorized`/`reserved`/`recorded` rows; resuming an unsent `reserved` row is done by `runModelCall`, not `recover`.
- Tools: T01's `createToolRuntime(...).invokeTool` is the Agents `TurnPorts.invokeTool`; T02 does not touch it.

## Design findings

- ESLint restricts `settleAttempt` to the old `writing/steps/settle.ts` (eslint.config.mjs near line 640). `settle.ts` here imports it, so file-level eslint reports one error. `pnpm check:structure` passed; the control needs a tooling issue to retarget it to `src/renewal/model-call/settle.ts` (and to the moved path at SPR-05).
- Closed by T02b: Usage releases an `authorized` attempt on Models' `notSent` proof (USG-21), so a send Models refuses after authorization is `released`, not `held`. Database proof (`attempts.integration.ts`, `model-calls.integration.ts`) NOT RUN.
- `story_model_call.state` vocabulary is now `MODEL_CALL_STATES` in code only; the table has just a length check.
- The old receipt builder chain (`createLiveExchangeReceipt`, `runtimeObservationAuthentic`) is not used: Models' evidence is qualified (MOD-36) and mapped straight to a Usage outcome. Confirm this is acceptable to H04's "authentication chain stays".

**Coordinator dispositions (for T03):**

- Done (T02b): Usage releases an authorized attempt on Models' not-sent proof, and the call releases instead of holding.
- The call maps Models' qualified evidence (MOD-36) straight to a Usage outcome without the old receipt builder: check against SPG-D01 H04 ("authentication chain stays") before T03 joins; if H04 requires the chain, restore it in Models or Usage, not in Story Play.
- Two effect ids reported as two `unknown` outcomes rely on Usage's `effect_conflict`: a database case proves it.
- `story_model_call.state` vocabulary is only in code: a check constraint in the migration (edited in place; 0022 is unapplied).
- `eslint.config.mjs` allows `settleAttempt` only in the old `writing/steps/settle.ts`: a protected control; retargeting it needs a tooling issue (owner).
