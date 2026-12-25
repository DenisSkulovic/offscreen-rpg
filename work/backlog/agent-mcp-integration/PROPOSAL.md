# Agent MCP integration | deferred design proposal

**State:** recorded 2026-12-04 by the [Wave IV central convergence](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/reviews/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../.agents/rules/decision-rights.md) and the [design method](../../../.agents/rules/design.md).

**Original Design and provenance:** [TOOL-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-tools/E1-DRAFT.md) §3 MCP client, §6 remote effects (blob `37d0a836c3e6086a49ee471bf56fdb62515bc451` at `cc7200fd7`); [CAP-D01 E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a401970ae320c579c47612acaa92fa6a56f00c8a/work/archive/2026-12/other/2026-12-10--agent-foundation/agent-capabilities/E1-DRAFT.md) §7 future change analysis (blob `4ecfe2c45b338507aba395b004b1722e14e6b928` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Remote tools over MCP: named transport adapters with trusted static server identity and protocol version, approved egress and credentials, bounded listing/schemas/results, collision rejection, cancellation and connection cleanup, owner-specific durable idempotency or denial of mutation.

## E1 boundary

Deferred entirely. `@ai-sdk/mcp@2.0.66` stays pinned and unused. `TemporalMCPClient` (plugin 2.0.0) is not acceptable as-is: dynamic remote tools as authority map, SDK tool options in Activity input, `retryable` on unknown tool.

## Reason for deferral

No independently deployed MCP provider is needed; remote listing is untrusted and MCP gives no authorization or idempotency.

## Inherited constraints

Remote `isError` or timeout is not proof of no effect; no arbitrary URLs, shell or credential forwarding; remote tools enter through the same TOOL admission and outcome classes. Inherits unchanged: C01, H01, H02 ([Models](../../../packages/ai/models/REQUIREMENTS.md#required-behavior)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent security boundaries](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

Egress/security owners; Usage for paid remote tools; `advanced-tool-execution` for remote effect reconciliation.

## Reactivation trigger

A real external MCP service provides a capability the product needs and cannot be a local domain operation.
