# Agent approval and continuation | deferred design proposal

**State:** recorded 2026-12-04 by the [Wave IV central convergence](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/reviews/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../.agents/rules/decision-rights.md) and the [design method](../../../.agents/rules/design.md).

**Original Design and provenance:** [AGT-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-execution/E1-DRAFT.md) §1 non-goals (blob `21cdcaab27aa6f96cc14363bc84e701076ed77e5` at `cc7200fd7`); [TOOL-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-tools/E1-DRAFT.md) §6 step 2 (approval signals rejected) (blob `37d0a836c3e6086a49ee471bf56fdb62515bc451` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Human-in-the-loop: pause before selected effects, present the admitted proposal, resume on approve or stop on reject, with the original task envelope and deadline; durable waits through Workflow Signals/Updates; native AI SDK approval parts mapped onto TOOL admission.

**Native starting point (WIV-M03, 2026-12-04):** begin from the pinned `ai@7.0.183` mechanism before any bespoke design: native `toolApproval` configuration with `ToolApprovalRequest`/`ToolApprovalResponse` message parts (and `lastAssistantMessageIsCompleteWithApprovalResponses`), mapped onto TOOL per-effect admission and CTX native messages, never as an authorization by itself. Not commissioned.

## E1 boundary

Deferred entirely; E1 rejects approval parts and has no waits.

## Reason for deferral

Requires durable waiting, an approval authority model and UI; none exists yet.

## Inherited constraints

Approval is a domain authorization fact, not a model message; fresh authority recheck at execution after approval; no envelope or deadline reset while waiting. Inherits unchanged: C01, H01, H02 ([Models](../../../packages/ai/models/REQUIREMENTS.md#required-behavior)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent security boundaries](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

`durable-agent-execution`; AUTHZ consumer rules; UI.

## Reactivation trigger

A product effect requires explicit human confirmation before an agent may apply it.
