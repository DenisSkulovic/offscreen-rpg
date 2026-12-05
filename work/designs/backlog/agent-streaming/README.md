# Agent streaming | Wave IV deferred design

**State:** recorded 2026-12-04 by the [Wave IV central convergence](../../committee/foundation-wave-iv/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../../.agents/rules/work-authority.md) and the [design method](../../../../.agents/rules/target-driven-renewal.md).

**Original Design and provenance:** [AGT-D01 E1](../../open/agent-execution/E1-DRAFT.md) §1 non-goals, §10 future change tests (blob `21cdcaab27aa6f96cc14363bc84e701076ed77e5` at `cc7200fd7`); [CTX-D01 E1](../../open/agent-context/E1-DRAFT.md) §1 and G-CTX-06 (blob `d79a10d5b1f6dd3f8c3979e533065e7efb12c44a` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Progressive delivery of an agent turn: streamed model text during terminal steps, a bounded turn-event projection (step started, tool admitted, outcome) for UI, and durable-host delivery through a Temporal side channel or API stream. Streamed tool proposals may be displayed but never executed on partial chunks.

## E1 boundary

Deferred entirely. LLM-D01 already owns standalone single-step streaming (complete and stream peer modes, single-consumer native projection); this successor covers agent-level composition only.

## Reason for deferral

E1 proves complete-step admission semantics first; streaming adds cleanup, preview custody and UI contracts without changing safety of effects.

## Inherited constraints

Preview is never acceptance; no effect from partial arguments; LLM-PF-H01 single-consumer projection and preview custody; one terminal outcome. Inherits unchanged: C01, H01, H02 ([inference](../../../../docs/technical/platform/inference.md)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent-core](../../../../docs/technical/platform/agent-core.md) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

LLM-D01 streaming lane landed; UI-D01 consumer; for durable delivery, `durable-agent-execution`.

## Reactivation trigger

Wave V: [FND-D01](../../open/foundation-integration/README.md) coordinates whether the first product consumer needs progressive delivery or complete-only plus durable status suffices. Agent streaming remains deferred until the concrete trigger below is demonstrated and a bounded successor scope is selected; no streaming acceptance inferred from Wave IV.

A product screen must show agent progress within a turn, or measured latency makes complete-only delivery unacceptable.
