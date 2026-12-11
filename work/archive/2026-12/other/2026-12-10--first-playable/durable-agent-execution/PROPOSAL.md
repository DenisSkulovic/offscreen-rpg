# DUR-D01 | Durable Writer and Funded Execution

**Current candidate:** [E2-CANDIDATE](E2-CANDIDATE.md), 2026-12-06, central Wave VI design coordinator.

- Ratified by the owner 2026-12-06 at `7aa286d42` (scope: design and canon promotion and construction planning). Not commissioned, qualified or activated. No paid call, namespace or Worker activation.
- DUR-INV-1 is concluded in candidate §9. Review B defended the candidate and the Usage, Models and Agents counterpart reviews accepted it with conditions. OD-W6-10 is deferred to the Usage lane-concurrency selection; ratification does not wait on it.
- Shared Wave VI contracts: [first-playable shared contracts](../CONVERGENCE.md).
- Governed by [work authority](../../../../../../.agents/rules/decision-rights.md) and the [design method](../../../../../../.agents/rules/design.md).

**Provenance:**

- This dossier was recorded 2026-12-04 by the [Wave IV central convergence](../../2026-12-10--agent-foundation/reviews/portfolio-convergence.md) and launched by the owner 2026-12-05.
- Prior investigation drafts are kept in Git:
  - [E1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/durable-agent-execution/E1-DRAFT.md)
  - [convergence round 1](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/durable-agent-execution/E1-CONVERGENCE.md)
  - [round 2](https://github.com/DenisSkulovic/offscreen-rpg/blob/a86e04ecc7bcbe099cf7f91fdc6540ff403a03f6/work/designs/open/durable-agent-execution/E1-EVIDENCE.md)
- Original deferral: AGT-D01 E1 §8 and CTX-D01 E1 §6 at `cc7200fd7`.

## Local paid activation

[Local paid activation candidate](LOCAL-LIVE-CANDIDATE.md) is the proposed next narrowly scoped development evolution (2026-12-08). It is not defended, ratified, commissioned or activated. The accepted E2 and Usage E1 contracts and operational holds remain binding.

## Intended capability

Production durable agent turns: promote the E1 test-only Workflow host (option 4, explicit Workflow orchestration over ordinary Activities) to source, register it on a Worker role with an owned namespace and task queue, real Usage executor-binding fence per Activity, payload codec encryption and retention, Worker Versioning or patching for running Workflows, an **explicit Usage-owned executor transfer** (old exact Run hands authority to a named successor Run under Usage serialization, carrying counters, deadline and envelope) as the only route for continue-as-new and reset, continue-as-new with carried counters, durable triggers (schedule, event, UI action) admitted by domain composition, and protected recovery (reset, terminate-and-restart).

The first consumer is the Story Play writer missions: creative initialization, opening and continuation, which form Wave V construction step 5.

## Inherited constraints

Owner = exact Run `(workflowNamespace, workflowId, runId)` read by each Activity from its own server-attested `Info` and verified by Usage against the binding recorded at open; missing metadata or mismatch refused; executor identity never accepted from Activity input or any caller; never a token in history (WIV-H01). Chain identities (`firstExecutionRunId`, `originalExecutionRunId`) never confer ownership; reset, continue-as-new and replacement Runs inherit nothing without the explicit Usage-owned transfer above. Production obligations from portfolio review 01: **M05** open idempotency for the _same_ exact Run (re-open returns the same owner) designed with Usage, never for another Run, and not in E1-B; **M06** composition integrity: the consumer's composition verification ([Agents A01](../../../../../../docs/technical/platform/agent-core.md#wave-iv-e1-selected-agent-foundation-owner-ratified-2026-12-04)) must verify the execution definition and bindings against the admitted composition (e.g. digest bound at domain admission) before any non-test namespace; **L05** any lane that regenerates after an Activity timeout uses USG's fenced `definitelyUnsent` readback, never an unfenced "not sent"; **L02** production placement in `src/workflows/` (`./workflows`) and `src/activities/` (`./activities`); `maximumAttempts: 1` for paid/mutating Activities unless owner-proven idempotent readback; replay and retry are not exactly-once; Workflow-ID uniqueness is not permanent dedupe; no secrets, permits or closures in history. Inherits unchanged: C01, H01, H02 ([inference](../../../../../../docs/technical/platform/inference.md)), LLM-IR-H01/H02/H03, USG monetary custody and recovery, AUTHZ G-AUTHZ-01–04, ENT gates, [agent-core](../../../../../../docs/technical/platform/agent-core.md) future gates. Activation and qualification gates stay in those canonical owners; this record does not restate or relax them.

The `@temporalio/vercel-ai-sdk@2.0.0` model Activity is rejected for new work: it bypasses LLM/Usage custody, has unlimited default retries and an ambient downloader.

## Owner direction decisions | 2026-12-05

**Standing: six bounded direction choices explicitly approved by the owner against `main` `06a98daa96484b54cd3912d7e62688fe8b412f32`.** Actual remote HEAD was refreshed and matched the decision revision exactly; local and parallel worktree state unobserved. These decisions supersede the corresponding pending alternatives in the historical investigation checkpoints, not the current canonical contracts or outstanding technical acceptance gates. The owner explicitly limited the approval to direction, conditional on counterpart reconciliation and required safety proof. No architecture ratification, construction or paid calls authorized.

| Decision                    | Owner's exact selected direction                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| D-1                         | Separate initialization and opening missions. Production automatically advances; development can pause.       |
| D-1b / CF-11                | Sequential reservations; check combined affordability at Begin. Release initialization funds before opening.  |
| H-DUR-04                    | Allow a fresh funded attempt after a conclusively resolved failure and new consent.                           |
| D-3                         | Separate real product-path funding from internal diagnostic budgets. Do not invent customer credits.          |
| D-4                         | Scripted model transport behind genuine application, execution, financial and publication boundaries.         |
| D-7 (DUR execution portion) | Publish the actual authored opening without invoking AI. Development hold applies to creative initialization. |

**Exact owner limitation:** "These are direction choices only, conditional on counterpart reconciliation and required safety proof. No architecture ratification, construction or paid calls authorized."
