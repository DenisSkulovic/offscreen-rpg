# AGF-01 | Models proposal lane and structured terminal step

**State:** PROPOSED. **EG-1** source half holds (LLM-D01-01 on `main` at `7a4b04b0b`). The source map was **refreshed 2026-12-05**, and the lane is resolved as a sibling entry over the landed port contract ([SOURCE-MAP](SOURCE-MAP.md#planner-resolution-2026-12-05)). **EG-1 holds:** complete generation was independently accepted with conditions, with no High findings, at `main` `68235c758` ([LLM-D01 README](../../../../designs/open/llm-execution/README.md), 2026-12-05). Remaining: the focused F01/F02 re-check. Not Ready or commissioned. Group: [agent-foundation](../README.md).

**Authority:**

- [Ratified record](../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md) §1 (structured terminal), §3.2 (`StepRequest`/`StepObservation`), §3.4 (Models row).
- [AGT E1](../../../../designs/open/agent-execution/E1-DRAFT.md) §5 and §5a (the lane, one fresh owner across many logical steps).
- LLM-D01 E1 §4 (identities, LLM-IR-H01).

**One outcome.** The private Models owner policy gains one additive lane. A trusted composition opens the owner once and then runs many logical steps through the same owner context. Each step is one native `generateText` invocation with:

- a schema-only `ToolSet` (no `execute`, no callbacks);
- `isStepCount(1)` and `maxRetries: 0`;
- one logical attempt per step, with no repair or regeneration.

Each step returns exactly one `StepObservation`:

- `answer`, with valid terminal text or a structured object;
- `proposals`, with at least one validated static local call, unique call IDs exactly matching the native assistant `responseMessages`, and no result, approval or provider execution;
- `refused | failed | unknown | cancelled`, with a stable code.

**Structured terminal step.** `finalOnly: true` passes no tools. With `terminal: 'object'`, it uses LLM-D01's existing structured mode (`Output.object`, native parser, invalid output = failure). Any proposal in a final-only step is refused.

**Native call injection (readiness F01).** `execute-generation.ts` stays free of runtime `ai` imports, as in the frozen predecessor. The lane receives an injected structural `invokeNative` port:

- input `{instructions, messages, tools, toolChoice, output?, abortSignal}`;
- output `{finishReason, toolCalls, content, responseMessages, object?}`.

Classification and validation stay in the lane. The `generateText({…, stopWhen: isStepCount(1), maxRetries: 0})` composition lives only in callers: the T02 harness, AGF-05 `fixtures.ts` and AGF-06 `activities.ts`.

**Two entries over one owner policy (readiness F02, record §2.3 and the §2.4 owner row).** As refreshed, both entries share one step path. Caps, ordinals, deadline and sticky stops are held in the port record (`bindStep`), never in memory, because the landed `executeGeneration` keeps call-local counters and cannot be reused across steps.

1. **In-process.** The lexical owner-bound step function, obtainable only from the fresh-open branch (AGF-05).
2. **Durable.** `stepOperation(operationId, executor, request)`. Each call is authorized by the disposition port against the exact-Run executor binding recorded at open: an absent, mismatched or other-Run executor is refused before any send. It reuses the same caps, ordinals, deadline and sticky stops as the lexical entry. A fresh open never needs repeating, and an `existing` open still returns observation only.

   `executor` is the value the caller derived from its own trusted runtime metadata. The lane never reads it from request data.

**Preserved.** The existing direct E1 entry keeps every outcome, test and the stream guard, except the two defects corrected by T00 below.

**Predecessor correction decision (owner commission 2026-12-05, planner resolution).** `executeGeneration` has no production caller and no package export (`src/index.ts` is unchanged), so it is not eligible for activation today. It still carries the two defects in conditions (1) and (2). The smallest correction is a bounded **T00** in this Change: same package, same file, shared quantity validator, regression tests updated explicitly. A separate LLM corrective Change would add a packet and a readiness cycle for about 30 lines.
- **Quantity.** Add one module-private `observedQuantity(q)`. Only a finite, nonnegative safe integer in the declared unit is counted. Anything else (NaN, Infinity, negative, fractional, unsafe, absent) sets a sticky stop with an `unresolved` financial reason and is never counted as zero. The attempt still reaches `settleAttempt` first (see condition 6). The lane reuses this validator.
- **Retry after authorization.** After `authorizeDispatch` returned `authorized`, a `transient` result whose settlement is `not-sent` is never resent (a `settled-compatible` transient keeps the landed bounded backoff in the direct entry only; the lane never resends). `not-sent` after authorization is an unreleased exposure (USG E1 T4, E1 rows 116/118): terminal `unresolved-effect`, code `authorization-unreleased`, financial `{kind:'unresolved', reason:'possibly-dispatched'}`, no new reserve or send. The rule sits immediately after the `result.kind !== 'transient'` guard and before the preview check. The invalid-quantity stop reports terminal `unresolved-effect`, code `quantity-invalid`, financial `unresolved`, even when settlement was `settled-compatible`. `runAttempt`'s fabricated `quantity: 0` for thrown or cleanup-timeout results is marked unresolved, not counted as known zero.
- **Recorded for C01, not changed here:** other `AttemptResult` kinds (`failed`, `interrupted`) with a `not-sent` settlement after authorization. A `transient` whose settlement is `settled-compatible` keeps the landed bounded backoff and fresh authorization. Preview, regeneration of invalid output and all other branches are untouched.
- Regression footprint: the fixture default settles `transient` as `not-sent` (`execute-generation.test.mjs:120`, `generation-policy.test.ts:190-194`). Dependent cases (unit about 212-224, 268-317, 711; integration about `:1088`, outcome assertion) change **explicitly**, each listed in the T00 receipt, together with the shared helpers. No other expectation changes.

**Scale and limits.**

- 3 serial tasks, 1 executor, about 6 paths under `packages/ai/models/` only.
- No dependency or lockfile change: `ai` and OpenRouter stay dev-only, and `src/index.ts` is unchanged (no public export).
- No Agents import. The lane's step request and observation types are structural and match record §3.2. Models does not import `@offscreen/agents`.

**LLM-D01-01 acceptance conditions owned here** (2026-12-05). Each is met in this lane, not by editing the predecessor:

1. **One attempt.** The landed loop can retry a `transient` attempt on `not-sent` after `authorizeDispatch` returned `authorized` (`execute-generation.ts:581-590,647-669`). The lane makes exactly one send per logical step and never resends.
2. **Finite quantities.** `Math.max(0, NaN)` can disable the quantity cap (`:558`). The lane accepts only a finite, nonnegative, safe-integer `quantity`. Anything else, including absent, classifies as `unknown` and is sticky; it is never counted as zero.
3. **No inferred zero.** `invokeNative` owns and proves the mapping of terminal validation, usage, cost and errors. Missing usage or an error yields an absent quantity, never 0.
4. **Evidence gaps closed here:** complete-mode native `messages`/`instructions`, the `unknown` and `error` finishes, and abort and deadline over the real adapter (T02). Readback after a lost settlement ACK and usage/cost custody remain C01, held.
5. **Low, accepted as landed:** an abort before open returns `observation-only` (no owner context, no `step`, no send), not a terminal `cancelled`. The lane and its docs state exactly that.
6. **Attributable expense reaches settlement.** If model output validation or quantity validation fails after a send, the lane still calls `settleAttempt` with whatever was observed (known, absent or unresolved) before classifying the failure. Validation never short-circuits settlement.
7. **Three-state observations.** The lane's `invokeNative` and its own `settleAttempt` input carry `quantity` and `cost` as `{state:'known', value}`, `{state:'absent'}` or `{state:'unresolved'}`. Absent is never zero. Lane ports are additive and `GenerationPorts` is unchanged.
8. **Modeled lost settlement ACK.** `ack-unknown` from the fixture disposition port gives `unknown`, a sticky stop and zero further sends, in unit and native cases. Actual readback and funded usage/cost custody are **C01 obligations**. Provider-free fixtures do not establish that guarantee and no document claims it.

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md).

**Preserved holds:** LLM-IR-H01/H02/H03, AI C01/H01/H02, AI M01–M07/L01. Usage stays the modeled, fixture-supplied disposition port of LLM-D01-01, never a permit.

**Downstream.** AGF-05 composes the lexical entry as the `generateStep` port. AGF-06's `generateAgentStep` calls `stepOperation` with `executorFromActivityInfo(info)`.

**At EG-1 (readiness F03), refresh:**

- landed symbols, the owner/observer union and the disposition-port type;
- the predecessor's native-call injection, which this lane reuses where one exists;
- the script and tsconfig names;
- the streaming outcome: the revised profile M 512 KiB / B 2 MiB is ratified; native L-G01 qualification is NOT RUN and streaming is not accepted. This lane uses complete generation only, so neither gates it;
- pins.

Then a focused readiness re-check confirms F01/F02 against the landed source.
