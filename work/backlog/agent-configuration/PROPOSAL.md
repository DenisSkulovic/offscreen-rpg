# Agent configuration | deferred design proposal

**State:** recorded 2026-12-04 by the [Wave IV central convergence](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/reviews/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../.agents/rules/decision-rights.md) and the [design method](../../../.agents/rules/design.md).

**Original Design and provenance:** [CAP-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-capabilities/E1-DRAFT.md) §3 'future stored configuration', §7 (blob `4ecfe2c45b338507aba395b004b1722e14e6b928` at `cc7200fd7`); [AGT-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-execution/E1-DRAFT.md) §4 (blob `21cdcaab27aa6f96cc14363bc84e701076ed77e5` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Configured agents without code changes: validated data-only definitions (attachment refs and versions, limits within owner caps, terminal kind, model policy reference) stored, published and revoked by an admin flow and resolved by the same `assembleAgent`; per-agent model policy choice through Models.

## E1 boundary

Advanced into E1: CAP manifest/bindings split, so a definition is already serializable data resolved against code-owned contributions. Deferred: storage, admin flow, model policy selection.

## Reason for deferral

No admin or product configuration need yet; publication, tenancy and audit need design.

## Inherited constraints

Configuration is never executable; cannot widen code-owned allowlists or limits; versions pinned per run and never silently substituted on resume. Inherits unchanged: C01, H01, H02 ([Models](../../../packages/ai/models/REQUIREMENTS.md#required-behavior)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent security boundaries](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

`agent-skill-management` for stored bundles; Models route policy.

## Reactivation trigger

A product or operator needs to create or tune agents without a deploy.
