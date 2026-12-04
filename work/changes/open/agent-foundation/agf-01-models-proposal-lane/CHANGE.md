# AGF-01 | Models proposal lane and structured terminal step

**State:** PROPOSED. Dependency-gated on **EG-1**: LLM-D01-01 must be accepted and joined, and `execute-generation.ts` must exist. Not Ready or commissioned. Group: [agent-foundation](../README.md).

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

**Preserved.** The existing direct E1 entry and all of its outcomes, tests and stream guard are byte-for-byte behaviorally unchanged.

**Scale and limits.**

- 3 serial tasks, 1 executor, about 6 paths under `packages/ai/models/` only.
- No dependency or lockfile change: `ai` and OpenRouter stay dev-only, and `src/index.ts` is unchanged (no public export).
- No Agents import. The lane's step request and observation types are structural and match record §3.2. Models does not import `@offscreen/agents`.

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md).

**Preserved holds:** LLM-IR-H01/H02/H03, AI C01/H01/H02, AI M01–M07/L01. Usage stays the modeled, fixture-supplied disposition port of LLM-D01-01, never a permit.

**Downstream.** AGF-05 composes this lane as the `generateStep` port. AGF-06 wraps it in `generateAgentStep`.
