# AGF-01 | Models proposal lane and structured terminal step

**State:** PROPOSED. **EG-1** source half holds (LLM-D01-01 on `main` at `7a4b04b0b`). The source map was **refreshed 2026-12-05**, and the lane is resolved as a sibling entry over the landed port contract ([SOURCE-MAP](SOURCE-MAP.md#planner-resolution-2026-12-05)). Remaining: LLM-D01-01 independent acceptance (planned in Wave III, not yet recorded) and the focused F01/F02 re-check. Not Ready or commissioned. Group: [agent-foundation](../README.md).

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

**Preserved.** The existing direct E1 entry and all of its outcomes, tests and stream guard are byte-for-byte behaviorally unchanged.

**Scale and limits.**

- 3 serial tasks, 1 executor, about 6 paths under `packages/ai/models/` only.
- No dependency or lockfile change: `ai` and OpenRouter stay dev-only, and `src/index.ts` is unchanged (no public export).
- No Agents import. The lane's step request and observation types are structural and match record §3.2. Models does not import `@offscreen/agents`.

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md).

**Preserved holds:** LLM-IR-H01/H02/H03, AI C01/H01/H02, AI M01–M07/L01. Usage stays the modeled, fixture-supplied disposition port of LLM-D01-01, never a permit.

**Downstream.** AGF-05 composes the lexical entry as the `generateStep` port. AGF-06's `generateAgentStep` calls `stepOperation` with `executorFromActivityInfo(info)`.

**At EG-1 (readiness F03), refresh:**

- landed symbols, the owner/observer union and the disposition-port type;
- the predecessor's native-call injection, which this lane reuses where one exists;
- the script and tsconfig names;
- the streaming outcome: L-G01 is open on `main`, and this lane uses complete generation only;
- pins.

Then a focused readiness re-check confirms F01/F02 against the landed source.
