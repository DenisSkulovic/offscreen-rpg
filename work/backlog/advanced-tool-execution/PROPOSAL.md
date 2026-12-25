# Advanced tool execution | deferred design proposal

**State:** recorded 2026-12-04 by the [Wave IV central convergence](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/reviews/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../.agents/rules/decision-rights.md) and the [design method](../../../.agents/rules/design.md).

**Original Design and provenance:** [TOOL-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-tools/E1-DRAFT.md) §6 algorithm, §7 remote effects (blob `37d0a836c3e6086a49ee471bf56fdb62515bc451` at `cc7200fd7`); [AGT-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-execution/E1-DRAFT.md) §6 step 6, §6a (blob `21cdcaab27aa6f96cc14363bc84e701076ed77e5` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Parallel independent tool calls within a step (owner-declared `shared` concurrency, bounded fan-out, all started calls awaited, ordered result group); long-running or asynchronous tools (job start plus completion observation, durable waits); preliminary/streamed tool results; provider-executed tools; remote effects with owner-specific durable reconciliation.

**Also recorded here (WIV-L04, 2026-12-04):** combined tool-bearing structured generation (tools and `Output.object` in one request) and the "answer tool" terminal pattern, as alternatives to E1's reserved tool-free final structured step. Reactivation: a consumer measures the extra final request as material, or a provider route requires it. Must keep whole-batch admission before effects and LLM structured validation.

## E1 boundary

Advanced into E1: five outcome classes (`ok`, `recoverable`, `denied`, `failed`, `unknown`), outcomes keyed by proposal ordinal, per-call result allocation reserved before start, binding-side concurrency metadata. Deferred: any concurrency above one active effect per task and the other listed capabilities.

## Reason for deferral

Serial execution with whole-batch reservation is sufficient for the synthetic fixtures and keeps first proof simple; parallelism needs measured need and resource bounds.

## Inherited constraints

Whole-batch structural preflight before any start; stop scheduling on denied/failed/unknown/cancel/deadline; never refund attempted calls; recoverable only on owner-proven no effect; uncertain effects never retried. Inherits unchanged: C01, H01, H02 ([Models](../../../packages/ai/models/REQUIREMENTS.md#required-behavior)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent security boundaries](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

E1 joint proof; in durable host, parallel Activities need `durable-agent-execution`.

## Reactivation trigger

A real consumer shows latency or step-count cost from independent reads, or needs a tool whose work outlives one Activity.
