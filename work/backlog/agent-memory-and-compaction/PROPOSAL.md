# Agent memory and compaction | deferred design proposal

**State:** recorded 2026-12-04 by the [Wave IV central convergence](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/reviews/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../.agents/rules/decision-rights.md) and the [design method](../../../.agents/rules/design.md).

**Original Design and provenance:** [CTX-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-context/E1-DRAFT.md) §6 lifecycle/retention alternatives table (blob `d79a10d5b1f6dd3f8c3979e533065e7efb12c44a` at `cc7200fd7`); [AGT-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-execution/E1-DRAFT.md) §10 future change tests (blob `21cdcaab27aa6f96cc14363bc84e701076ed77e5` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Context compression and long-term recall: admitted summarization steps under the same task envelope, versioned summary provenance and invalidation, provider-native compaction where qualified, observational or semantic memory and recall indexes.

## E1 boundary

Deferred entirely; E1 keeps a whole-turn sliding suffix with an explicit omission notice and refuses rather than truncates.

## Reason for deferral

Summaries are lossy, injection-prone, cost an extra admitted call and complicate revocation; no observed overflow or recall benchmark yet.

## Inherited constraints

Summaries never become trusted authority; reauthorize source material; no fresh allowance for compaction; no shared vector service without benchmark evidence. Inherits unchanged: C01, H01, H02 ([Models](../../../packages/ai/models/REQUIREMENTS.md#required-behavior)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent security boundaries](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

`agent-conversations`; LLM/Usage admission of an extra step.

## Reactivation trigger

Measured history overflow or recall failure in a real consumer that bounded history plus owner search cannot fix. Before reactivating, first consider simpler remedies: task decomposition, selective retrieval and fresh-context execution. Repeated exhaustion in ordinary work is evidence about those, not an automatic case for compaction ([record §13.2](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/reviews/portfolio-convergence.md#132-context-engineering-and-product-clarifications), 2026-12-05).
