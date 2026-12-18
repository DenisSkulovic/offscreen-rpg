# SPR-04 T03c | progress

Branch `change/spr-04-t03c` (from T03a). Code in `packages/domain/story-play/src/renewal/worker/`; new export `./worker`.

## Built

- `workflows.ts`: `storyAttemptWorkflow({ attemptId })`. One paid activity (`attemptRun`, one try, heartbeat timeout, `WAIT_CANCELLATION_COMPLETED`); if the run ends `left`, `attemptPublish` is retried by the Workflow with backoff (1 s to 30 s) until 10 minutes, then left to recovery. Any other failure returns and leaves the rest to recovery (the database decides); a cancellation is rethrown after the activity settles. The type and id are new (`storyAttemptWorkflow`, `story-attempt-<id>`) so they coexist with the legacy `attemptWorkflow`.
- `activities.ts`: `createAttemptActivities({ config, depsFor })`: `attemptRun` reads the attempt's mode, calls `runAttempt(depsFor(mode), id, executionRef, once, signal)` with the activity's cancellation signal, heartbeating every 5 s; `attemptPublish` calls `publishStep`. The execution reference is `<workflowId>/<runId>`, the same on every retry within the run.
- `start.ts`: `startAttemptWith(client, taskQueue)` is a `StoryPlayConfig.startAttempt`: one Workflow per attempt, duplicates harmless. The task queue is a parameter (WRK-46: the Worker configuration owns the name).
- `index.ts`: `./worker` exports `attemptWorkflowsPath` (the file the Worker bundles; it imports Temporal and types only), `createAttemptActivities`, `startAttemptWith`, `storyAttemptWorkflowId`.

## Not built

- `apps/worker` composition: the Worker has no source for the renewed `StoryPlayConfig` (release, policy, modes), the Storyteller's `orientation`, or the `quote`. Wiring needs those decisions; it also needs the role to register both Workflow files while the legacy path exists (cutover). The API's seam is `StoryPlayConfig.startAttempt`; the API does not construct the renewed Story Play yet, so it is unchanged.
- `runAttempt` has no `signal` parameter yet (the other developer's change): `activities.ts` passes it as a fifth argument, so `tsc` reports TS2554 on that call until it lands; it also trips `max-params` (4) in `run.ts`, which that change must resolve (an options object).
- Recovery of attempts whose Workflow was lost (T04).

## T04 must prove

- A cancelled Workflow aborts the activity's signal and the attempt ends `failed/cancelled` with the operation closed.
- A crash mid-turn then a rerun in the same Workflow run (same `executionRef`) continues without a second send; a different run does not take the attempt (it is `held` or recovered).
- A `pending` publication is retried by the Workflow and published once Usage releases; past the run timeout it is left and recovery publishes it.
- A Workflow start is idempotent (`REJECT_DUPLICATE`), and a lost start is found by recovery.
- The workflow bundle builds in the Worker (sandbox: no non-Temporal imports).

**Coordinator dispositions:**

- `apps/worker` composition moves to SPR-05, which switches the API, Worker and web to the renewed package: the inputs it lacks (the renewed `StoryPlayConfig`, `quote`, the route) are Story Play composition, built there once.
- `orientation` (the Storyteller's instructions and first message) belongs to Storyteller, which owns profiles and their instructions: a Storyteller statement and function (for SP-50, SP-52), built before SPR-04 closes; Story Play only passes the step's context.
- `runAttempt` takes one options object `{attemptId, executionRef, retry, signal}` (T03a lane); align `activities.ts` at the merge.
