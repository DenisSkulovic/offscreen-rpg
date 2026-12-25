# Agent skill management | deferred design proposal

**State:** recorded 2026-12-04 by the [Wave IV central convergence](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/reviews/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../.agents/rules/decision-rights.md) and the [design method](../../../.agents/rules/design.md).

**Original Design and provenance:** [SKL-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-skills/E1-DRAFT.md) §5 storage table, §9 (blob `49bdffe261ad218c4a86f185c4c2e6660e6ed015` at `cc7200fd7`); [CAP-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-capabilities/E1-DRAFT.md) §3 contributions (blob `4ecfe2c45b338507aba395b004b1722e14e6b928` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Skill lifecycle beyond repository-owned bundles: immutable stored bundles (object storage, digest-addressed), admin publication (draft, validate, approve, publish, attach, revoke), user-supplied skills with quarantine and untrusted labelling, binary assets, and scripts only behind a separately selected isolated executor.

## E1 boundary

Advanced into E1: `prepareSkillBundle(name, files)` parses from bytes; directory reading is a separate source adapter; runtime lookup by `SkillRef {name, digest}` through an injected artifact source. Deferred: every non-repository source and any script support.

## Reason for deferral

No runtime administration or user skills are required by the synthetic milestone; publication, ACL and retention need their own design.

## Inherited constraints

Digest-exact identity; activation is never permission; no host script execution; user content never promoted to trusted instructions. Inherits unchanged: C01, H01, H02 ([Models](../../../packages/ai/models/REQUIREMENTS.md#required-behavior)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent security boundaries](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

Object storage (archived OBJ design) for stored bundles; `agent-code-mode` or isolated executor for scripts; `agent-configuration` for attachment.

## Reactivation trigger

A product needs skills updated without deploy, authored by admins or users, or carrying executable steps.
