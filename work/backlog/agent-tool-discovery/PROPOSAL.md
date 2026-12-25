# Agent tool discovery | deferred design proposal

**State:** recorded 2026-12-04 by the [Wave IV central convergence](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/reviews/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../.agents/rules/decision-rights.md) and the [design method](../../../.agents/rules/design.md).

**Original Design and provenance:** [CAP-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-capabilities/E1-DRAFT.md) §4 discovery and size economics (blob `4ecfe2c45b338507aba395b004b1722e14e6b928` at `cc7200fd7`); [AGT-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-execution/E1-DRAFT.md) §9b CAP discovery (blob `21cdcaab27aa6f96cc14363bc84e701076ed77e5` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Discovery beyond the E1 closed-enum group selector: metadata or lexical search over admitted descriptors, maintained search processors, provider-native tool search where qualified, quality benchmarks on overlapping verbs.

**Native starting point (WIV-M03, 2026-12-04):** begin from the pinned `ai@7.0.183` mechanism before any bespoke design: provider-neutral `toolSearch` (deferred-tool search; matches exposed on the next step) over tools marked `deferLoading` (`@ai-sdk/provider-utils`). It is bound only by an SDK-owned multi-step generation (its `execute` throws otherwise), so adoption must either run discovery under an SDK-owned loop qualified against the TOOL/LLM invariants, or reproduce the same semantics through the existing exposure-selection staging rule. Not commissioned.

## E1 boundary

Advanced into E1: `select_tool_group` as one implementation of a generic exposure-selection control operation with next-step staging. Deferred: other selection implementations.

- Group selection (`select_tool_group_v1`) was retired by owner decision S-1 (2026-12-05) until a consumer needs it; a definition now exposes its authorized tool set directly ([tool exposure](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/agent-core.md#wave-iv-e1-selected-agent-foundation-owner-ratified-2026-12-04)).

## Reason for deferral

Scripted fixtures cannot measure semantic selection quality; no real large catalog exists.

## Inherited constraints

Exposure ⊆ admission ⊆ authority; never expose all on failure; same-step use of newly exposed tools rejected; discovery consumes shared attempts. Inherits unchanged: C01, H01, H02 ([Models](../../../packages/ai/models/REQUIREMENTS.md#required-behavior)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent security boundaries](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

A real catalog; CAP manifest.

## Reactivation trigger

A consumer exceeds the visible-descriptor budget or shows wrong-tool selection that group preselection cannot fix.
