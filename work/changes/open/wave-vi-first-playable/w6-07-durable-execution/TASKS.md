# W6-07 | Task queue

- **Base:** `implementation/wave-vi-first-playable` with WVW-07, WVW-08, W6-04, W6-05, W6-06 and W6-07b joined; record the SHA at dispatch.
- **State:** PLANNED — not commissioned. **Selected task:** none.
- **Contract owners:** [DUR §6–§9](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#6-start-reconciliation-and-run-binding), [shared contracts §4](../../../../designs/committee/first-playable/CONVERGENCE.md#4-execution-evidence-and-retention) and [CHANGE](CHANGE.md).
- **Shared locks:** the migration stream (T07); `package.json` exports, the `@temporalio/*` catalog move and the lockfile belong to the custodian.
- **DAG:** T01 → T02 → T03 → T04 → T05 → T06 → T07. Serial: one package `dist/` and one atomic custody boundary; T06 (`apps/worker`) needs the T04 exports.
- **Lock order** (every transaction here): finance lock (inside `financeTransaction`) → shared story content scope lock → attempt row → step or effect row → content rows in ascending digest order. No lock is held across a network call.
- **Physical try identity:** `logical_attempt_id = try` (1, 2, …) within `(attempt_id, step_id)`; `physical_dispatch_key = story-play/<attemptId>/<stepId>/<try>`. A key is used for exactly one reservation and at most one permit.

## T01 | Step relation and attempt execution columns | PLANNER-READY

- **Depth:** PATCH.
- **May write:** `src/db/tables.ts`, `test/unit/tables.test.ts`.
- **Read:** [§4.1 `story_play_step` row](../../../../designs/committee/first-playable/CONVERGENCE.md#41-records-story-play); WVW-07 attempt and content declarations.
- **Algorithm:** `story_play_step`: PK `(attempt_id, step_id, logical_attempt_id)`; `story_id`; `ordinal bigint`; `turn_id`; `parent_effect_key` NULL; `status` CHECK in (`reserved`, `dispatched`, `answer`, `proposals`, `refused`, `failed`, `unknown`, `cancelled`); `reason text` NULL; `usage_attempt_id uuid UNIQUE` NULL only when `status = 'failed' AND reason = 'content-erased'` (T1 input refusal); `physical_dispatch_key text UNIQUE` with the same nullability; `input_manifest jsonb NOT NULL`; `result_digest` with FK `(story_id, result_digest)` → `story_play_content`, non-null exactly for `answer` and `proposals`; `usage_summary jsonb` NULL; `created_at`, `dispatched_at`, `terminal_at`. UNIQUE `(attempt_id, ordinal)`. Attempt: `held_reason text`, `failure_code text`, `erasure_pending_at timestamptz`, `deadline timestamptz`.
- **Test:** constraint and index names.
- **Stop:** WVW-07 already declares any of these.

## T02 | Generation step custody | PLANNER-READY

- **Depth:** high: money, erasure, commit ambiguity.
- **Requires:** T01.
- **May write:** `src/steps/{capture,reserve,authorize,release,settle,recover}.ts`, `test/unit/steps.test.ts`.
- **Read:** [DUR §7.1–§7.2](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#71-generation-step); WVW-07 `putContent` and `fence`; W6-04 composition signatures.
- **Algorithm** (domain functions, no Temporal import):
  - `captureInputs`: §7.1 step 0; encode outside any transaction; a short transaction with the shared scope lock inserts `optional` rows.
  - `reserveStep` (T1): §7.1 step 1. Inside `financeTransaction`: scope lock, attempt fence, Run binding check, input liveness (`erased_at IS NULL` for every digest). Erased → insert the step `failed`/`content-erased` with no Usage attempt and return. Else `reserveAttempt` for the try key (Usage re-checks authority, remaining cap, operation deadline, `maxPhysicalDispatches` and lane eligibility; a refusal writes nothing), allocate the ordinal, insert `reserved`. `ON CONFLICT DO NOTHING` then read: the same key replays.
  - `authorizeStep` (T2): `financeTransaction`, **shared scope lock**, attempt fence, then re-check input liveness. Erased → `releaseReserved` and step `reserved → failed`/`content-erased` in the same transaction, no permit. Live → `authorizeDispatch` and step `reserved → dispatched` (zero rows updated → roll back as `not_reserved`). Return the permit only from a committed result.
  - `releaseUnsentStep`: `financeTransaction`, attempt row, step `FOR UPDATE` requiring `reserved`; `releaseReserved` (Usage refuses unless `reserved`) and step → `failed`/`released_unsent`. A refusal means T2 won: return `dispatched`.
  - `storeResult` then `settleStep` (B): §7.1 steps 4–5 exactly; B accepts a non-`running` attempt with the same Run (late B); step update `WHERE status = 'dispatched'`, an equal terminal row replays.
  - `recoverStep` (read only): absent → `absent`; `reserved` → `unsent`; `dispatched` → `unknown`; terminal → the stored result, or `content-erased`.
- **Owner-named cases (each a unit test with fakes, native in PROOF):**
  1. **Input erasure between T1 and T2:** T2's shared lock serializes with erasure's exclusive lock; an input erased before T2 commits ends the try released and `content-erased`, with no permit and no send. Erased before T1: no reservation.
  2. **Fresh dispatch authority:** a new try (`try + 1`, new key) is allowed only after the previous try is `released_unsent`; it runs a new T1 and T2 under current authority, cap, deadline and dispatch bound. No new try after `dispatched`, `unknown` or `content-erased`. A permit is never stored, returned twice or re-minted.
  3. **Reserved-step recovery:** T1 committed and T2 never → `recoverStep` gives `unsent` → `releaseUnsentStep`; racing a late T2 from the same Run, exactly one of them commits under the finance lock.
  4. **Ambiguous commit outcomes:** T1 `commitUnknown` → rerun T1 with the same key once. T2 `commitUnknown` → no permit exists; return to the Workflow, which reads `recoverStep`: `unsent` follows case 3, `unknown` is treated as possibly dispatched (attempt `held`; only operator `verified_pre_send_abort` closes it at zero). B `commitUnknown` → rerun B once with identical facts; still unknown → the Activity fails and recovery reads the row.
- **Stop:** a W6-04 function returns a permit before acknowledged commit, or cannot run inside the caller's transaction.

## T03 | Attempt control: bind, tools, seal, close, publish | PLANNER-READY

- **Depth:** high.
- **Requires:** T02.
- **May write:** `src/attempts/{bind,tools,close,publish}.ts`, `test/unit/attempts.test.ts`.
- **Read:** [DUR §6 Binding, §7.3, §8](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#8-outcomes-clearance-publication-and-retry); WVW-08 `sealProposal`, `publishGenerated`; WVW-07 `resolveWorkingEffect`.
- **Algorithm:**
  - `bindAttempt(db, {attemptId, run})`: `financeTransaction`, attempt `FOR NO KEY UPDATE`; recompute `compositionDigest` from `readCaptureForAdmission` and `WRITER_POLICY`; mismatch or NULL → `manifest_mismatch`; `bindRun` (same Run idempotent, other refused); set `executor_ref`, `start_state = started`.
  - `recordNotInvoked(db, {attemptId, executorRef, effectKeys})`: under the fence, insert `not_invoked` rows, existing keys untouched.
  - `closeAttempt(db, {attemptId, executorRef, outcome})`: `financeTransaction`, attempt lock, `closeOperation` (it releases remaining `reserved` tries). A sealed outcome stays `sealed`. Otherwise `failed_known` with `failure_code` only when every physical attempt is `settled` or `released`, `inspectOperation` shows no open incident, and no effect is `reserved`, `invoked` or `unknown`; else `held` with `held_reason`.
  - `publishAttempt(db, {attemptId, executorRef})`: WVW-08 prepare outside; `financeTransaction` → `publicationClearance` (not clear → `blocked`, seal kept) → `publishGenerated`. `commitUnknown` → read the publication by `admission_id`.
- **Test:** the `failed_known` predicate table, including a settled-held incident and a locally settled cleanup with an uncertain attempt (H-DUR-05).
- **Stop:** clearance would need a caller-supplied flag (PD-2).

## T04 | Workflows and Activities | PLANNER-READY

- **Depth:** high: determinism.
- **Requires:** T03.
- **May write:** `src/workflows/{attempt,reconcile}.workflow.ts`, `src/workflows/index.ts`, `src/activities/*.ts`, `src/worker.ts`, `test/unit/workflow-imports.test.ts`.
- **Read:** specimen `packages/ai/models/test/integration/durable/agent-turn.workflow.ts:65–90` and `activities.ts:57`; [DUR §9 table](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#9-temporal-history-content-payloads-versioning-and-run-transfer-dur-inv-1-concluded).
- **Algorithm:**
  - `attemptWorkflow({attemptId})`: `bind` (returns the mission from `composeWriterMission`), then `runWriterTurn` with ports mapped to `generate-step`, `invoke-tool` and `seal`; then `recordNotInvoked` for the outcome's `notInvoked`; then `close-finance`; a sealed outcome then runs `publish`, and for an initialization with `opening_policy = continue`, `admit-opening`.
  - Per step: check cancellation; size the input against the route input budget (above → `context_over_budget`, no send); stop at `history_budget` when `continueAsNewSuggested` or the attempt byte budget is reached. `generate-step` runs T02 capture → T1 → T2 → send (W6-05 adapter, permit consumed in-process) → store → B. On Activity failure call `recover-step` and follow T02 case 3 or 4; `unknown` ends the turn and the attempt closes `held`.
  - Options: paid or mutating Activities `maximumAttempts: 1`; generation and tools `WAIT_CANCELLATION_COMPLETED`; `recover-step` bounded retry with non-retryable sanitized types; explicit `startToCloseTimeout` per Activity.
  - Each Activity derives `{namespace, workflowId, runId}` from `Context.current().info`, never from input. `admit-opening` runs `admitOpeningInTransaction` inside `financeTransaction`, then `startAttempt`.
  - `reconcileWorkflow()` calls the `reconcile` Activity once.
- **Test:** the Workflow module imports no `node:*`, SQL or provider module (import-graph test).
- **Stop:** `runTurn` needs a core change beyond `notInvoked`.

## T05 | Start, reconciler and erasure | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T04.
- **May write:** `src/execution/start.ts`, `src/reconcile/{reconcile,schedule,executions}.ts`, `src/content/erase.ts` (the attempt-lock block only), `test/unit/reconcile.test.ts`.
- **Read:** [DUR §6 Start](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#6-start-reconciliation-and-run-binding), [§7.2 Resolving `held`](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#72-failure-windows-and-the-usage-attempt-as-the-fence); [§3.3 Temporal bullet](../../../../designs/committee/first-playable/CONVERGENCE.md#33-drafts-working-files-and-fork-owner-direction-od-w6-4).
- **Algorithm:**
  - `startAttempt(client, db, attemptId)`: workflow id `story-play-attempt-<attemptId>`, run timeout 24 h, no Workflow retry, reuse policy reject-duplicate; "already started" is success after `describe` matches the type and id.
  - `reconcile(db, client)`, at most 50 rows per class: pending > 30 s → `startAttempt`; foundations with `continue`, no opening admission and no block → `admit-opening`; `held` → `failed_known` by T03's predicate; `erasure_pending_at` set: running → cancel, closed or `held` → `deleteWorkflowExecution` (NotFound is success), then clear the marker. Never terminalizes an unbound attempt.
  - `ensureReconcileSchedule(client)`: id `story-play-reconcile`, every 60 s, overlap `SKIP`; existing with a different spec → update.
  - `deleteStoryExecutions(client, db, storyId)`: closed executions now, open ones marked.
  - `eraseContent`: set `erasure_pending_at = now()` on each attempt it already locks.
- **Test:** batch selection SQL against fixtures; idempotent schedule spec comparison.
- **Stop:** none.

## T06 | Generic Worker host | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T04; W6-07b.
- **May write:** `apps/worker/src/{main.ts,config/env.schema.ts,roles/story-play.ts,health.ts}`, `apps/worker/test/*.test.mjs`, `apps/worker/package.json` scripts.
- **Read:** [architecture boundaries, apps/worker](../../../../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod); specimen `worker.ts`; W6-07b exports.
- **Algorithm:** Zod env parsed once (role, Temporal address, namespace, task queue, deployment name, build id, database, object storage, codec keys, `MODELS_TRANSPORT`, slot limits, shutdown grace). `WORKER_ROLE` switch → `roles/story-play.ts` builds the pool, storage, transport and calls `createActivities`. `Worker.create` with `workerDeploymentOptions {useWorkerVersioning: true, version, defaultVersioningBehavior: 'PINNED'}`, the W6-07b data converter and `failureConverterPath`, a prebuilt bundle in production and `workflowsPath` in development, fixed slot limits, `shutdownGraceTime` validated above the provider deadline. `/livez`, `/readyz`, `/startupz`. SIGTERM: stop polling, drain, close the pool, exit. `ensureReconcileSchedule` at startup.
- **Test:** `MODELS_TRANSPORT=scripted` with a production environment exits non-zero naming the variable; a grace time below the deadline is refused.
- **Stop:** the host needs any domain branch beyond the role switch.

## T07 | Migration and native suite | PLANNER-READY

- **Depth:** high (fault injection).
- **Requires:** T01–T06; exclusive migration stream.
- **May write:** one generated migration and journal; `packages/domain/story-play/test/integration/durable/**`; `package.json` script `test:durable`.
- **Read:** [PROOF](PROOF.md); `packages/ai/models/package.json` `test:agent-durable` and `test/integration/durable/fixture-server.ts:28–44` (pinned `TEMPORAL_CLI`, loopback-only).
- **Algorithm:** generate the migration with the WVW-01 T06 recipe; implement PROOF G02 with the isolation rule in PROOF "Environment".
- **Stop:** a case needs a network or a provider.
