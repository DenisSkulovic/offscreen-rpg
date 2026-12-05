# DUR-D01 | Durable Writer and Funded Execution

**State:** recorded 2026-12-04 by the [Wave IV central convergence](../../committee/foundation-wave-iv/portfolio-convergence.md). **Explicitly launched by owner 2026-12-05; active independent design investigation.** [E1 candidate](E1-DRAFT.md) is not frozen, defended, ratified, commissioned, qualified or activated. No queue change, successor Change, construction, paid call, namespace or Worker activation. [Work authority](../../../../.agents/rules/work-authority.md) and [design method](../../../../.agents/rules/target-driven-renewal.md) govern.

**Original Design and provenance:** [AGT-D01 E1](../../open/agent-execution/E1-DRAFT.md) §8 'Disposable vs durable' (blob `21cdcaab27aa6f96cc14363bc84e701076ed77e5` at `cc7200fd7`); [CTX-D01 E1](../../open/agent-context/E1-DRAFT.md) §6 lifecycle/retention (blob `d79a10d5b1f6dd3f8c3979e533065e7efb12c44a` at `cc7200fd7`); convergence record at the commit that publishes it.

## Intended capability

Production durable agent turns: promote the E1 test-only Workflow host (option 4, explicit Workflow orchestration over ordinary Activities) to source, register it on a Worker role with an owned namespace and task queue, real Usage executor-binding fence per Activity, payload codec encryption and retention, Worker Versioning or patching for running Workflows, an **explicit Usage-owned executor transfer** (old exact Run hands authority to a named successor Run under Usage serialization, carrying counters, deadline and envelope) as the only route for continue-as-new and reset, continue-as-new with carried counters, durable triggers (schedule, event, UI action) admitted by domain composition, and protected recovery (reset, terminate-and-restart).

## E1 boundary

Advanced into E1: Workflow-safe host-neutral turn core (ratified 2026-12-04) and the provider-free test-only durable specimen (gates D1–D8; owner-accepted 2026-12-04 after refocus 01, corrected in [record §12](../../committee/foundation-wave-iv/portfolio-convergence.md#12-owner-ratification-and-centralized-correction-2026-12-04)). Deferred: everything that would run a durable workload or touch real money, namespaces or Workers.

## Reason for deferral

At original deferral no real durable consumer existed; H02 requires deterministic bundle, identity, replay, duplicate/uncertain effect, privacy and C01 proof against a real workload. The plugin (`@temporalio/vercel-ai-sdk@2.0.0`) model Activity is rejected for new work because it bypasses LLM/Usage custody, has unlimited default retries and an ambient downloader.

## Inherited constraints

Owner = exact Run `(workflowNamespace, workflowId, runId)` read by each Activity from its own server-attested `Info` and verified by Usage against the binding recorded at open; missing metadata or mismatch refused; executor identity never accepted from Activity input or any caller; never a token in history (WIV-H01). Chain identities (`firstExecutionRunId`, `originalExecutionRunId`) never confer ownership; reset, continue-as-new and replacement Runs inherit nothing without the explicit Usage-owned transfer above. Production obligations from portfolio review 01: **M05** open idempotency for the *same* exact Run (re-open returns the same owner) designed with Usage, never for another Run, and not in E1-B; **M06** manifest integrity: `resolveBindings` must verify the manifest against the admitted composition (e.g. digest bound at domain admission) before any non-test namespace; **L05** any lane that regenerates after an Activity timeout uses USG's fenced `definitelyUnsent` readback, never an unfenced "not sent"; **L02** production placement in `src/workflows/` (`./workflows`) and `src/activities/` (`./activities`); `maximumAttempts: 1` for paid/mutating Activities unless owner-proven idempotent readback; replay and retry are not exactly-once; Workflow-ID uniqueness is not permanent dedupe; no secrets, permits or closures in history. Inherits unchanged: C01, H01, H02 ([inference](../../../../docs/technical/platform/inference.md)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent-core](../../../../docs/technical/platform/agent-core.md) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

## Dependencies

E1-B specimen PASS; LLM-D01 and USG constructed; Temporal server path (DEV-D01-07 or deployment owner); first durable domain consumer.

## Reactivation trigger

Wave V: [FND-D01](../../open/foundation-integration/README.md) coordinates the first real workload investigation with DOM/CAM/STO. The trigger below is evaluated against that actual consumer; this pointer is not wholesale reactivation, authorization or H02/C01 release. Retain the obligations above and canonical owners.

A selected product capability needs restart survival, long waits or external callbacks, and its domain Design names the durable task. Reconsider the native plugin only if a release exposes per-call trusted context and owner-supplied Activities.

## Wave VI reactivation preparation (2026-12-05) | DUR-D01 Durable Writer and Funded Execution

**Historical preparation, now launched:** prepared by central coordination for [Wave VI](../../committee/first-playable/README.md); owner launched DUR-D01 on 2026-12-05. Every inherited constraint and held gate above stays binding. Central custodian reconciles shared catalog and prior links; the old backlog path is only a compatibility pointer, not a second design.

**Concrete first consumer:** the Story Play writer missions of the first-story journey ([JOURNEY](../../committee/first-playable/JOURNEY.md) steps 7–14): creative initialization, opening and continuation, ratified as Wave V construction **step 5** (E2 candidate §5) and held there.

**Proposed merged scope (durable execution + funded dispatch, one design):** launch/decision admission with finance-first T0 and quote/consent folded into the single user action; the `initialized` checkpoint and dev hold (decisions D-1, D-1b); production per-step Activities (FND-E2-D3) on an owned task queue and namespace in `apps/worker` as a generic host; exact Run fencing and executor binding with Usage; Models production `generateStep` (no export exists today) with T1/T2 and one-use dispatch; Usage seam C (CAM E2 §2a) and CAM-Q6; retry eligibility and held/unknown outcomes; read observations across Activities (FND-E2-Q5); payload custody and codec; Worker versioning; recovery without regeneration of sealed results; the durable progress evidence shared with LWP (CF-4: inventory existing evidence first). Review findings to resolve, not presume: the initialization → opening lifecycle identity (CF-1, with CAM and FSX) and dev Start funding, consent and duplicate Starts (CF-11). Separate ledgers for customer allowance and internal diagnostic budget (D-3); a provider-free non-production environment behind the genuine boundaries if the owner selects D-4.

**Coordinate:** FND (Agents, Models, Worker), Usage, Entitlements, CAM (Stories, Story Play), LWP, DWB (step/usage identity), DEL (research child same-Run). **Not authorized by this preparation:** Worker activation, namespaces, paid calls, deployment.

## Current investigation checkpoint

[E1 candidate](E1-DRAFT.md) records source findings, funding and lifecycle alternatives, native host and recovery custody, counterpart offers and unrun discriminating proofs. Initial inspected main `e17001ae3cb10fd05d32662a259ec2ea894d6016`; R3 refresh `9e1ed9ea298590512e0f5cf400574f0c906a8d2a`; final refresh `035b26829ace05ce8819be1b2df8db02d91cfcdf` reconciles the owner commission of WVW-01/03/05, OD-5 and manifest-custody corrections. The affected WVW-04/07/08/09 contracts remain planned and unchanged in relevant semantics. No DUR decisions adopted. CF-1/CF-2/CF-11 and H-DUR-01–03 require central/owner convergence before affected freeze.

[Convergence round 1](E1-CONVERGENCE.md), inspected `main` `c4df607bce0f54f13ca7589ec31260eb21b3f681`: FSX lifecycle semantics align; exact sequence encoding, CF-11 funding guarantee, H-DUR-04 retry financial identity, D-3/D-4 and authored zero-inference publication remain decisions/offers. SCP and PLIB candidate seams reconciled. The earlier attempt-identity proposal is not an approved exception to Usage. No new authority or ratification.

[Convergence round 2: durable evidence](E1-EVIDENCE.md), inspected `main` `1c6833eb2de349f773b62d5dc9f24359f951abd5`: FSX author alignment on genesis/sequence, sequential funding and dev hold; LWP/DWB evidence and retention offers reconciled; H-DUR-05 identifies unsafe mapping of local turn failure to financial/effect clearance; SCP authored opening refined to no artificial execution attempt. CF-4/5, central/owner choices and native gates remain open. No construction or ratification.
