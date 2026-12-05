# Agent streaming | Wave IV deferred design

**Historical compatibility record; no longer an active backlog candidate.** Explicitly launched 2026-12-05 as LWP-D01; the active dossier is [open/agent-streaming](../../open/agent-streaming/README.md). Original deferral was recorded 2026-12-04 by the [Wave IV central convergence](../../committee/foundation-wave-iv/portfolio-convergence.md). The historical rationale and links below are preserved; their statements about deferral describe the pre-launch state, not current standing. No ratification, construction or queue change.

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

## Wave VI reactivation preparation (2026-12-05) | LWP-D01 Live Writer Progress

**Historical preparation, superseded by explicit launch:** prepared by central coordination for [Wave VI](../../committee/first-playable/README.md). The product screen trigger is concrete; the owner has launched the investigation and the active record is now [LWP-D01](../../open/agent-streaming/README.md). The preparation below remains historical input, not a second design or accepted architecture.

**Proposed scope:** three separate update classes: committed state (GET only; SSE invalidation hint), durable progress (persisted step and tool events, replayable after reconnect) and provisional previews (model text deltas, ephemeral, dev tier only, never acceptance). Compare native AI SDK 7 stream parts (`streamText`/UI message streams), NestJS `@Sse` and browser `EventSource` with `Last-Event-ID`. Evaluate conventional cross-process delivery from Worker Activities to the API over existing infrastructure: PostgreSQL `LISTEN/NOTIFY` hints (the accepted pre-reset precedent, source removed in `861fd1435`), Redis pub/sub or bounded Redis Streams (existing `foundation/cache` client), Temporal queries, plain polling. Decide event identity, snapshot recovery, authorization per tier (player vs dev), per-subscriber limits and backpressure, and bounded retention. No speculative event framework. Before proposing persisted progress, inventory what Agents, Temporal, Models, Usage and working-file receipts already record (CF-4); a player progress projection and a developer investigation surface are different requirements. Recommended: one designer develops the first evolution together with [DWB-D01](../../open/story-workbench/README.md).

**Coordinate:** DUR (progress source, Activity side channel), CAM/Story Play (records), FSX (player tier), DWB (dev tier), Models (LLM-PF-H01 single-consumer projection, preview custody), AUTHZ.
