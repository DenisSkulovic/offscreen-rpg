# Agent conversations | deferred design proposal

**State:** recorded 2026-12-04 by the [Wave IV central convergence](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/reviews/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../.agents/rules/decision-rights.md) and the [design method](../../../.agents/rules/design.md).

**Original Design and provenance:** [CTX-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-context/E1-DRAFT.md) §6 'Future durable threads' (blob `d79a10d5b1f6dd3f8c3979e533065e7efb12c44a` at `cc7200fd7`); [AGT-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-execution/E1-DRAFT.md) §4 identity (thread) (blob `21cdcaab27aa6f96cc14363bc84e701076ed77e5` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Durable multi-turn threads: owner-scoped thread and ordered turn records in PostgreSQL/Drizzle, single-writer or expected-version append, unique turn request identity, retention and erasure, reauthorization of retained content on each use, references from durable Workflows instead of history-held messages.

**Also recorded here (WIV-L04, 2026-12-04):** multimodal agent context and tool results (native file/image parts in `ModelMessage` and tool `content` outputs) beyond E1's text/json fixture limit, including authorized projection, byte/token accounting, retention and disclosure of binary parts. Reactivation: a consumer needs image or document input/output in an agent turn. Models owns provider media support; Usage owns any media spend.

## E1 boundary

Advanced into E1: completed turns are plain JSON-serializable native messages; caller-owned in-process retention. Deferred: any persistence, thread service or concurrency policy.

## Reason for deferral

No product consumer requires persistent threads yet; storage, retention and concurrent submission policy are product decisions.

## Inherited constraints

History never re-grants scope; whole complete turns only; no last-writer-wins merge; Temporal history is not a conversation store; Redis may accelerate, never own. Inherits unchanged: C01, H01, H02 ([Models](../../../packages/ai/models/REQUIREMENTS.md#required-behavior)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent security boundaries](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

A consumer Design (e.g. Workbench) and `durable-agent-execution` if threads span durable turns.

## Reactivation trigger

A product flow needs a conversation to survive process restart or be resumed across sessions.
