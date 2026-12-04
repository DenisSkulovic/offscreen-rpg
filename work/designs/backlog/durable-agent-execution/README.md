# Durable agent execution | Wave IV deferred design

**State:** recorded 2026-12-04 by the [Wave IV central convergence](../../committee/foundation-wave-iv/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../../.agents/rules/work-authority.md) and the [design method](../../../../.agents/rules/target-driven-renewal.md).

**Original Design and provenance:** [AGT-D01 E1](../../open/agent-execution/E1-DRAFT.md) §8 'Disposable vs durable' (blob `21cdcaab27aa6f96cc14363bc84e701076ed77e5` at `cc7200fd7`); [CTX-D01 E1](../../open/agent-context/E1-DRAFT.md) §6 lifecycle/retention (blob `d79a10d5b1f6dd3f8c3979e533065e7efb12c44a` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Production durable agent turns: promote the E1 test-only Workflow host (option 4, explicit Workflow orchestration over ordinary Activities) to source, register it on a Worker role with an owned namespace and task queue, real Usage executor-binding fence per Activity, payload codec encryption and retention, Worker Versioning or patching for running Workflows, continue-as-new with carried counters, durable triggers (schedule, event, UI action) admitted by domain composition, and protected recovery (reset, terminate-and-restart).

## E1 boundary

Advanced into E1: Workflow-safe host-neutral turn core and the provider-free test-only durable specimen (gates D1–D8). Deferred: everything that would run a durable workload or touch real money, namespaces or Workers.

## Reason for deferral

No real durable consumer exists; H02 requires deterministic bundle, identity, replay, duplicate/uncertain effect, privacy and C01 proof against a real workload. The plugin (`@temporalio/vercel-ai-sdk@2.0.0`) model Activity is rejected for new work because it bypasses LLM/Usage custody, has unlimited default retries and an ambient downloader.

## Inherited constraints

Owner = Workflow chain `(namespace, workflowId, firstExecutionRunId)` verified per Activity, never a token in history; `maximumAttempts: 1` for paid/mutating Activities unless owner-proven idempotent readback; replay and retry are not exactly-once; Workflow-ID uniqueness is not permanent dedupe; no secrets, permits or closures in history. Inherits unchanged: C01, H01, H02 ([inference](../../../../docs/technical/platform/inference.md)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent-core](../../../../docs/technical/platform/agent-core.md) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

E1-B specimen PASS; LLM-D01 and USG constructed; Temporal server path (DEV-D01-07 or deployment owner); first durable domain consumer.

## Reactivation trigger

A selected product capability needs restart survival, long waits or external callbacks, and its domain Design names the durable task. Reconsider the native plugin only if a release exposes per-call trusted context and owner-supplied Activities.
