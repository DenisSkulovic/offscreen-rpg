# Durable agent execution | Wave IV deferred design

**State:** recorded 2026-12-04 by the [Wave IV central convergence](../../committee/foundation-wave-iv/portfolio-convergence.md). **Unlaunched backlog candidate: not selected, designed, ready or commissioned.** No queue change, owner decision or successor Change exists. Reactivation requires an explicit owner launch through [work authority](../../../../.agents/rules/work-authority.md) and the [design method](../../../../.agents/rules/target-driven-renewal.md).

**Original Design and provenance:** [AGT-D01 E1](../../open/agent-execution/E1-DRAFT.md) §8 'Disposable vs durable' (blob `21cdcaab27aa6f96cc14363bc84e701076ed77e5` at `cc7200fd7`); [CTX-D01 E1](../../open/agent-context/E1-DRAFT.md) §6 lifecycle/retention (blob `d79a10d5b1f6dd3f8c3979e533065e7efb12c44a` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Production durable agent turns: promote the E1 test-only Workflow host (option 4, explicit Workflow orchestration over ordinary Activities) to source, register it on a Worker role with an owned namespace and task queue, real Usage executor-binding fence per Activity, payload codec encryption and retention, Worker Versioning or patching for running Workflows, an **explicit Usage-owned executor transfer** (old exact Run hands authority to a named successor Run under Usage serialization, carrying counters, deadline and envelope) as the only route for continue-as-new and reset, continue-as-new with carried counters, durable triggers (schedule, event, UI action) admitted by domain composition, and protected recovery (reset, terminate-and-restart).

## E1 boundary

Advanced into E1: Workflow-safe host-neutral turn core (ratified 2026-12-04) and the provider-free test-only durable specimen (gates D1–D8; owner-accepted 2026-12-04 after refocus 01, corrected in [record §12](../../committee/foundation-wave-iv/portfolio-convergence.md#12-owner-ratification-and-centralized-correction-2026-12-04)). Deferred: everything that would run a durable workload or touch real money, namespaces or Workers.

## Reason for deferral

No real durable consumer exists; H02 requires deterministic bundle, identity, replay, duplicate/uncertain effect, privacy and C01 proof against a real workload. The plugin (`@temporalio/vercel-ai-sdk@2.0.0`) model Activity is rejected for new work because it bypasses LLM/Usage custody, has unlimited default retries and an ambient downloader.

## Inherited constraints

Owner = exact Run `(workflowNamespace, workflowId, runId)` read by each Activity from its own server-attested `Info` and verified by Usage against the binding recorded at open; missing metadata or mismatch refused; executor identity never accepted from Activity input or any caller; never a token in history (WIV-H01). Chain identities (`firstExecutionRunId`, `originalExecutionRunId`) never confer ownership; reset, continue-as-new and replacement Runs inherit nothing without the explicit Usage-owned transfer above. Production obligations from portfolio review 01: **M05** open idempotency for the *same* exact Run (re-open returns the same owner) designed with Usage, never for another Run, and not in E1-B; **M06** manifest integrity: `resolveBindings` must verify the manifest against the admitted composition (e.g. digest bound at domain admission) before any non-test namespace; **L05** any lane that regenerates after an Activity timeout uses USG's fenced `definitelyUnsent` readback, never an unfenced "not sent"; **L02** production placement in `src/workflows/` (`./workflows`) and `src/activities/` (`./activities`); `maximumAttempts: 1` for paid/mutating Activities unless owner-proven idempotent readback; replay and retry are not exactly-once; Workflow-ID uniqueness is not permanent dedupe; no secrets, permits or closures in history. Inherits unchanged: C01, H01, H02 ([inference](../../../../docs/technical/platform/inference.md)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent-core](../../../../docs/technical/platform/agent-core.md) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

E1-B specimen PASS; LLM-D01 and USG constructed; Temporal server path (DEV-D01-07 or deployment owner); first durable domain consumer.

## Reactivation trigger

Wave V: [FND-D01](../../open/foundation-integration/README.md) coordinates the first real workload investigation with DOM/CAM/STO. The trigger below is evaluated against that actual consumer; this pointer is not wholesale reactivation, authorization or H02/C01 release. Retain the obligations above and canonical owners.

A selected product capability needs restart survival, long waits or external callbacks, and its domain Design names the durable task. Reconsider the native plugin only if a release exposes per-call trusted context and owner-supplied Activities.
