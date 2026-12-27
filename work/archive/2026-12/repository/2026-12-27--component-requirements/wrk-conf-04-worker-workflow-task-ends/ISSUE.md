# WRK-CONF-04 | Bound and count Workflow tasks that cannot run

**Type:** Fix
**State:** Done
**Standing:** Closed 2026-12-11.
**Blocked:** no
**Parent:** [Component requirements](../EPIC.md), following [WRK-CONF-03](../wrk-conf-03-worker-unit-ends/ISSUE.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-11 ("If something is recommended - do it")

## Outcome

Every Workflow whose tasks cannot run is now bounded by a run timeout, and a Workflow task whose codec cannot decode it is counted. Story Play's recovery pass gains the run timeout it lacked, written into its [requirements](../../../../../../packages/domain/story-play/REQUIREMENTS.md#recovery) and built. WRK-13 of the [Worker requirements](../../../../../../apps/worker/REQUIREMENTS.md) stays not built: a Workflow task whose input the payload converter cannot decode is still not counted.

## Requirements

- **Kind of change:** corrective maintenance against WRK-13, which is unchanged; and a requirements change in Story Play, which WRK-13 depends on: a recovery pass that does not finish within its run timeout ends (policy: 10 minutes).
- **Basis.** Temporal retries a failing Workflow task until the Workflow's run timeout. The standard practice is to bound every Workflow with a run timeout and to alert on Workflow task failures. Story Play's attempts had a 24-hour run timeout; its recovery pass had none and, with the schedule's `SKIP` overlap, a pass whose task kept failing would have blocked every later pass.

## Changes

- **Story Play:** the reconcile schedule starts its Workflow with a 10-minute run timeout, and a schedule without it is updated at the next Worker start. `isCurrentSchedule` is split so its interval check stands apart.
- **Worker:** the SDK-logger count of WRK-CONF-03 also counts a failed Workflow activation (`Failed to process Workflow Activation`). The SDK logs it when the codec cannot decode the activation, before the Workflow exists, so the unit kind is `unknown` and each retry counts once.
- **Worker test seam:** the injectable SDK's keys are now camelCase (`runtime`, `nativeConnection`, `worker`), under the naming rule that reached `main` meanwhile.

## Review

The independent review returned REVISE with one High finding. The first revision set `workflowFailureErrorTypes: { '*': ['ValueError'] }` so that a Workflow whose payloads could not be converted would fail instead of retrying. The SDK decodes Workflow arguments, signal input and Activity results synchronously, and its sandbox turns the error into a failed Workflow task before any configured failure type applies. The setting did nothing it was added for, and was removed, together with the claim. The review also found:

- the interval offset check lost its fallback for an unset phase, which could have rewritten the schedule at every Worker start (restored);
- a Prettier run over whole directories had reformatted unrelated Story Play files (restored to `main`).

## Not built

- **WRK-13:** a Workflow task whose input the payload converter cannot decode is not counted. The SDK reports it only in its own Workflow task failure metric (`workflow_task_execution_failed`), which the host does not yet forward.

## Verification

- `apps/worker`: `node --test test/*.test.mjs`, all pass; `packages/domain/story-play`: `pnpm test`, all pass. The run-timeout test failed before the change.
- `pnpm check:structure` passes; no lint finding added in changed files.
- A poisoned Workflow on a real Temporal server: NOT RUN (no `TEMPORAL_CLI`).
