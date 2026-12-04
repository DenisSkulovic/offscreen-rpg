# Agent delegation | Wave IV deferred design

**State:** recorded 2026-12-04 by the [Wave IV central convergence](../../committee/foundation-wave-iv/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../../.agents/rules/work-authority.md) and the [design method](../../../../.agents/rules/target-driven-renewal.md).

**Original Design and provenance:** [AGT-D01 E1](../../open/agent-execution/E1-DRAFT.md) §8 'Agents as tools' and handoff (blob `21cdcaab27aa6f96cc14363bc84e701076ed77e5` at `cc7200fd7`); [CTX-D01 E1](../../open/agent-context/E1-DRAFT.md) §7 what-if (c) (blob `d79a10d5b1f6dd3f8c3979e533065e7efb12c44a` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Subagents as tools (isolated child turn returning a bounded result) and handoffs (active role change within a task), with child allocation carved atomically from parent counters, deadline and Usage envelope, bounded depth and fan-out, cancellation propagation, and durable child Workflows where needed.

## E1 boundary

Deferred entirely; the host-neutral turn core is the intended child runner.

## Reason for deferral

No proven need; delegation multiplies spend and authority risk and needs the base turn proved first.

## Inherited constraints

Child never receives fresh allowance or independent authority; unused capacity returns only after positive settlement; child results are untrusted proposals; no recursion by default. Inherits unchanged: C01, H01, H02 ([inference](../../../../docs/technical/platform/inference.md)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent-core](../../../../docs/technical/platform/agent-core.md) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

E1 joint proof; `durable-agent-execution` for durable children; Usage allocation semantics.

## Reactivation trigger

A consumer task demonstrably benefits from isolated sub-context (e.g. research fan-out) beyond what tools provide.
