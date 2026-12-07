# W6-07 | Task queue

- **Base:** latest main with joined WVW-07/08, W6-04/05/07b. W6-06 joins before financial integration and migration; exact committed admission/policy outputs release dependent source portions earlier. Record SHA and consumed interfaces at dispatch.
- **State:** commissioned under the Wave VI group; releases are in the [group register](../README.md#construction-state-and-dispatch-2026-12-07). T01 and the capture, result, unreserved-row and recovery helpers of T02 are done; no migration yet. **Selected task:** `releaseUnsentStep` and wire stability; the financial binding waits for committed W6-06 contracts.
- **Contract owners:** [DUR §6–§9](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#6-start-reconciliation-and-run-binding), [shared contracts §4](../../../../designs/committee/first-playable/CONVERGENCE.md#4-execution-evidence-and-retention) and [CHANGE](CHANGE.md).
- **Shared locks:** the migration stream (T07); `package.json` exports, the `@temporalio/*` catalog move and the lockfile belong to the custodian.
- **DAG (source):** T01 → T02 → T03 → T04 (affected retrieval binding held on RH-04/H02) → (T05 ∥ T06) → T07. Release independent portions of T02/T03 as specified below; T06 startup additionally needs T05's `ensureReconcileSchedule`. T07 test authorship may overlap earlier source; migration and execution follow complete source and joined W6-06. Separate Change worktrees isolate build outputs; within this Change serialize actual shared files and mutable build/test output only.
- **Lock order** (every transaction here): finance lock (inside `financeTransaction`) → shared story content scope lock → attempt row → step or effect row → content rows in ascending digest order. No lock is held across a network call.
- **Physical try identity:** `logical_attempt_id = try` (1, 2, …) within `(attempt_id, step_id)`; `physical_dispatch_key = story-play/<attemptId>/<stepId>/<try>`. A key is used for exactly one reservation and at most one permit.

## T01 | Step relation and attempt execution columns | DONE

- **Depth:** PATCH.
- **May write:** `src/db/tables.ts`, `test/unit/tables.test.ts`.
- **Read:** [§4.1 `story_play_step` row](../../../../designs/committee/first-playable/CONVERGENCE.md#41-records-story-play); WVW-07 attempt and content declarations.
- **Algorithm:** `story_play_step`: PK `(attempt_id, step_id, logical_attempt_id)`; `story_id`; `ordinal bigint`; `turn_id`; `parent_effect_key` NULL; `status` CHECK in (`reserved`, `dispatched`, `answer`, `proposals`, `refused`, `failed`, `unknown`, `cancelled`); `reason text` NULL; `usage_attempt_id uuid UNIQUE` NULL only when `status = 'failed' AND reason IN ('content-erased', 'wire-unstable')` (refused before T1 reserves); `physical_dispatch_key text UNIQUE` with the same nullability; `input_manifest jsonb NOT NULL`; `result_digest` with FK `(story_id, result_digest)` → `story_play_content`, non-null exactly for `answer` and `proposals`; `usage_summary jsonb` NULL; `created_at`, `dispatched_at`, `terminal_at`. UNIQUE `(attempt_id, ordinal)`. Attempt: `held_reason text`, `failure_code text`, `erasure_pending_at timestamptz`, `deadline timestamptz`.
- **Test:** constraint and index names.
- **Stop:** WVW-07 already declares any of these.

## T02 | Generation step custody | PLANNER-READY

- **Release:** after T01, author independent capture, recover and settled-custody helpers and focused tests against joined interfaces. `binding`, `reserve` and `authorize` consume W6-06 T02b and the exact admission/attempt contract; no provisional finance adapter. Final T1/T2 proof retains the real authority/lock order.
- **Depth:** high: money, erasure, commit ambiguity.
- **Requires:** T01.
- **May write:** `src/steps/{binding,capture,reserve,authorize,release,settle,recover}.ts`, `test/unit/{steps,binding}.test.ts`.
- **Read:** [DUR §7.1–§7.2](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#71-generation-step); WVW-07 `putContent` and `fence`; W6-04 composition signatures; Usage `schemas.ts:114–166` (`Quote`, `AttemptBinding`), `:173–230` (`Observation`, evidence), `settlement.ts:357–376` (`EvidenceAuthentication`, `TrustedEvidenceSource`), `operations.ts:113–117` (`TrustedClose`); W6-05 `prepareWire`.
- **Algorithm** (domain functions, no Temporal import):
  - **`binding.ts`** (pure builders; every field from a named source):
    - `buildStepQuote({wire, maxOutputTokens, policy, executionInvocationId, expiresAt})` → `Quote`: `version 1`; `currency 'USD'`; `priceDigest`, `routeId`, `routeVersion` from W6-06 `writerAdmissionPolicy`; `issuer` and `billingNamespace` from the route configuration; `boundMicrousd` = the canonical conservative maximum `ceil(inputUnits(wire.size) × inputPrice + maxOutputTokens × outputPrice)` in microdollars, capped by nothing and refused if it exceeds the remaining operation cap (Usage re-checks); `nativeUnitMaxima` = `[{state:'known', unit:'input_tokens', maximum}, {state:'known', unit:'output_tokens', maximum: maxOutputTokens}]`; `wireDigest = wire.sha256`; `executionBinding = {executionInvocationId (the attempt's, from the W6-06 admission), method 'POST', endpoint (route), headerDigest (canonical fixed headers), bytesDigest = wire.sha256}`.
    - `buildAttemptBinding({operation, attemptId, stepId, try, quote, deadline})` → `AttemptBinding`: `taskNamespace 'story-play'`; `taskId = attemptId`; `operationId` = the attempt's `usage_operation_id`; `logicalAttemptId = String(try)`; `physicalDispatchKey`; `execution = quote.executionBinding`; route and price fields from the quote; `quoteDigest` = canonical digest of the quote; `deadline` = the step deadline, never after the attempt deadline.
    - `buildObservation({kind, binding, evidence, source: 'runtime', observedAt})` → `Observation`, always with `requiresHold: false, holdLaneRevision: null` (Usage refuses a caller-requested hold as `invalid_input`, `settlement.ts:906–910`, and records the hold itself from `kind` and evidence); a unit case proves an `uncertain` observation parses and yields a Usage-recorded hold; evidence carries correlation and measurements only, no payload.
    - `scriptedEvidenceSource()` → `TrustedEvidenceSource` that authenticates only an observation whose correlation equals the stored binding of that attempt (read under the attempt lock). The live source is W6-05's adapter evidence, HELD with the paid-call gates.
    - `buildTrustedClose(operation)` → `TrustedClose` from the operation's stored invocation id and execution-binding digest (used by T03).
  - **Wire stability (before T1):** call W6-05 `prepareWire(request)` twice; the bytes must be identical, else insert the step `failed`/`wire-unstable` with no reservation and end the step. Bind `sha256` and `size` into `wireDigest`, `bytesDigest` and the step `input_manifest`. A mismatch at send time is the consume refusal (permit spent, attempt held, the C01 stop).
  - `captureInputs`: §7.1 step 0; encode outside any transaction; a short transaction with the shared scope lock inserts `optional` rows.
  - `reserveStep` (T1): §7.1 step 1. Inside `financeTransaction`: scope lock, attempt fence, Run binding check, input liveness (`erased_at IS NULL` for every digest). Erased → insert the step `failed`/`content-erased` with no Usage attempt and return. Else `reserveAttempt` for the try key, the first physical reservation of the envelope (Usage re-checks authority, the platform and account snapshot, `story_policy_cutover`, remaining cap, operation deadline, `maxPhysicalDispatches` and lane eligibility; a refusal writes nothing), allocate the ordinal, insert `reserved`. `ON CONFLICT DO NOTHING` then read: the same key replays.
  - `authorizeStep` (T2): `financeTransaction`, then the **shared scope lock**, then the attempt fence (canonical order finance → scope → attempt), then re-check input liveness. Erased → `releaseReserved` and step `reserved → failed`/`content-erased` in the same transaction, no permit. Live → `authorizeDispatch(tx, fin, storyPlayTrustedContext(deps, fin), binding, run)`. **Any refusal** (authority, policy drift, lane, deadline, window, `not_reserved`) → in the same transaction `releaseReserved` and step `reserved → failed` with `reason` = the Usage refusal code; no permit. `dispatchCommitted` → step `reserved → dispatched` (zero rows updated → roll back as `not_reserved`). After `financeTransaction` returns committed, `claimPermit`; return the permit only from that claim.
  - `releaseUnsentStep`: `financeTransaction`, attempt row, step `FOR UPDATE` requiring `reserved`; `releaseReserved` (Usage refuses unless `reserved`) and step → `failed`/`released_unsent`. A refusal means T2 won: return `dispatched`.
  - `storeResult` then `settleStep` (B, in `settle.ts`, the only module importing `observeAttempt`): §7.1 steps 4–5 exactly, with `buildObservation` and `scriptedEvidenceSource`; the early effect-id write is also here; B accepts a non-`running` attempt with the same Run (late B); step update `WHERE status = 'dispatched'`, an equal terminal row replays.
  - `recoverStep` (read only): absent → `absent`; `reserved` → `unsent`; `dispatched` → `unknown`; terminal → the stored result, or `content-erased`.
- **Owner-named cases (each a unit test with fakes, native in PROOF):**
  1. **Input erasure between T1 and T2:** T2's shared lock serializes with erasure's exclusive lock; an input erased before T2 commits ends the try released and `content-erased`, with no permit and no send. Erased before T1: no reservation.
  2. **Fresh dispatch authority:** a new try (`try + 1`, new key) is allowed only after the previous try is `released_unsent`; it runs a new T1 and T2 under current authority, cap, deadline and dispatch bound, each re-checked by `storyPlayTrustedContext` under the held locks. Authority revoked between T1 and T2 → T2 refuses, the try is released and failed with the refusal code, no permit. No new try after `dispatched`, `unknown` or `content-erased`. A permit is never stored, returned twice or re-minted.
  3. **Reserved-step recovery:** T1 committed and T2 never → `recoverStep` gives `unsent` → `releaseUnsentStep`; racing a late T2 from the same Run, exactly one of them commits under the finance lock.
  4. **Ambiguous commit outcomes:** T1 `commitUnknown` → rerun T1 with the same key once. T2 `commitUnknown` → no permit exists; return to the Workflow, which reads `recoverStep`: `unsent` follows case 3, `unknown` is treated as possibly dispatched (attempt `held`; only operator `verified_pre_send_abort` closes it at zero). B `commitUnknown` → rerun B once with identical facts; still unknown → the Activity fails and recovery reads the row.
- **Stop:** a W6-04 function returns a permit before acknowledged commit, or cannot run inside the caller's transaction.

- **Done so far:** `src/steps/{capture,reserve,settle,recover}.ts` hold input capture and liveness, the unreserved step row, result storage and read-only recovery; `recoverStep` returns the newest try and checks `executor_ref` only (the Usage Run check of DUR §6 is not in it).
- **Also done:** `releaseUnsentStep` (`src/steps/release.ts`) and the twice-prepared wire check (`prepareStableWire`). Any Usage denial returns `dispatched`, which keeps the money held but hides the cause.
- **For T03:** Usage `closeOperation` releases remaining reserved tries without touching `story_play_step`, leaving the row `reserved`. `closeAttempt` must fail those rows in the same transaction.
- **Planner decision before transaction B:** DUR §7.1 steps 4–5 record the digest of an erased result, while `story_play_step_result_check` and the T01 card allow `result_digest` only for `answer` and `proposals`. Settle it before the migration is generated.

- **Financial part done (unit scope, Usage faked; real Usage cores have run only its input parsers):** `src/steps/{binding,reserve,authorize,settle}.ts`. T1 and T2 take the actor and payer anchor right after the finance lock; a new try is allowed only after `released_unsent`; an unknown cost records `uncertain` with no hold (DUR §7.2; the card's "recorded hold" wording differs).
- **Choices to confirm:** one input unit per wire byte (reserves roughly 3–4× real input cost, so tight caps can refuse `cap_exceeded`); `headerDigest` covers `content-type: application/json` only and nothing checks it against sent headers; `usageDigest` copies Usage's unexported canonical digest (a Usage export would be better); the attempt deadline is the operation's `expiresAt`.
- **Planner decision before T04:** the Models step result carries only total tokens. Without separate input and output measurements Usage books each charge with a sticky `missing_metering` hold.
- **From the W6-06 review:** the reconciler also filters `status = 'running'` and a non-null `usage_operation_id`; remove the unfunded `admitInTransaction` once its fixtures move to funded admissions.

- **Native (early, 2026-12-07):** `test/integration/step-custody.integration.ts` passed 13/13 against the real Usage cores on PostgreSQL 18 with a throwaway migration; no `src/steps` defect. It runs on the T07 migration. Not covered: `commitUnknown` reruns, `no_permit`, conflicting evidence, concurrent erasure.
- **Planner decision before T03/T04, lane contention:** while any attempt on the lane is committed or uncertain, reserve and authorize are refused `unresolved_effect` for every player. A step refused at T2 is `failed` and, because only `released_unsent` permits another try, gets none; one unknown cost blocks the lane until resolved. Say what the writer loop does then.
- **For T07:** the real migration must state `story_play_step`'s runtime grants (no DELETE). `authorizeStep` returns `not_reserved` and leaves the row `reserved` if Usage refuses its release (source reading, untested).

## T03 | Attempt control: bind, tools, seal, close, publish | PLANNER-READY

- **Release:** independent `tools`, close/clearance and pure outcome predicates may be authored against settled joined interfaces and the exact T01/T02 outputs they consume; `bind` and publication integration wait for the applicable admission/step custody contracts. Do not independently change Wave V retrieval.
- **Depth:** high.
- **Requires:** T02.
- **May write:** `src/attempts/{bind,tools,close,publish}.ts`, `test/unit/attempts.test.ts`.
- **Read:** [DUR §6 Binding, §7.3, §8](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#8-outcomes-clearance-publication-and-retry); WVW-08 `sealProposal`, `publishGenerated`; WVW-07 `resolveWorkingEffect`.
- **Algorithm:**
  - `bindAttempt(db, {attemptId, run})`: `financeTransaction`, attempt `FOR NO KEY UPDATE`; recompute `compositionDigest` from `readCaptureForAdmission` and `WRITER_POLICY`; mismatch or NULL → `manifest_mismatch`; `bindRun` (same Run idempotent, other refused); set `executor_ref`, `start_state = started`.
  - `recordNotInvoked(db, {attemptId, executorRef, effectKeys})`: under the fence, insert `not_invoked` rows, existing keys untouched.
  - `closeAttempt(db, {attemptId, executorRef, outcome})`: `financeTransaction`, attempt lock, `closeOperation` with `buildTrustedClose` (it releases remaining `reserved` tries). A sealed outcome stays `sealed`. Otherwise `failed_known` with `failure_code` only when every physical attempt is `settled` or `released`, `inspectOperation` shows no open incident, and no effect is `reserved`, `invoked` or `unknown`; else `held` with `held_reason`.
  - `publishAttempt(db, {attemptId, executorRef})`: WVW-08 prepare outside; `financeTransaction` → `publicationClearance` (not clear → `blocked`, seal kept) → `publishGenerated`. `commitUnknown` → read the publication by `admission_id`.
- **Test:** the `failed_known` predicate table, including a settled-held incident and a locally settled cleanup with an uncertain attempt (H-DUR-05).
- **Stop:** clearance would need a caller-supplied flag (PD-2).

- **Done (unit scope):** `src/attempts/{bind,close,publish}.ts`; `executorRefOf(run)` is the one executor reference. Close fails only step rows whose Usage attempt reads `released`. SQL, the real `bindRun`/`closeOperation` and the end-to-end publish are unproven until T07.
- **Held, `recordNotInvoked`, planner decision:** `story_play_tool_effect` requires tool name, version and two input digests, but the Agents outcome gives only effect keys, and nothing writes `reserved` rows. Say where those facts come from (or change the schema before the migration), and whether it applies to a `sealed` attempt.
- **For T04 and T05:** a bind refusal (including `manifest_mismatch`) leaves the attempt `running` with its operation open, and `closeAttempt` needs an executor, so nothing ends it. Bind reads the current configuration revision, not the admission's, so a configuration change in between refuses the attempt. `failure_code` is not kept on `held` rows. Nothing writes `deadline`.
- **Trap:** `financeTransaction` reports any thrown error with a string `code` as `transaction_failed`.

## T04 | Workflows and Activities | PLANNER-READY

- **Release boundary:** settled workflow contracts and import-closure tests may be authored early; actual `composeWriterMission` retrieval binding and exact served-effect capture are held until RH-04 and the H02 producer contract are resolved. No independent Wave V retrieval repair.
- **Depth:** high: determinism.
- **Requires:** T03.
- **May write:** `src/workflows/{attempt,reconcile}.workflow.ts`, `src/workflows/index.ts`, `src/activities/*.ts`, `src/worker.ts`, `test/unit/workflow-imports.test.ts`.
- **Read:** specimen `packages/ai/models/test/integration/durable/agent-turn.workflow.ts:65–90` and `activities.ts:57`; [DUR §9 table](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#9-temporal-history-content-payloads-versioning-and-run-transfer-dur-inv-1-concluded).
- **Algorithm:**
  - `attemptWorkflow({attemptId})`: `bind` (returns the mission from `composeWriterMission`), then `runWriterTurn` with ports mapped to `generate-step`, `invoke-tool` and `seal`; then `recordNotInvoked` for the outcome's `notInvoked`; then `close-finance`; a sealed outcome then runs `publish`, and for an initialization with `opening_policy = continue`, `admit-opening`.
  - Per step: check cancellation; size the input against the route input budget (above → `context_over_budget`, no send); stop at `history_budget` when `continueAsNewSuggested` or the attempt byte budget is reached. `generate-step` runs T02 capture → T1 → T2 → send (W6-05 adapter, permit consumed in-process) → store → B. On Activity failure call `recover-step` (read-only) and follow T02 case 3 or 4: `unsent` → the separate `release-step` Activity (`releaseUnsentStep`); `unknown` ends the turn and the attempt closes `held`.
  - Options: paid or mutating Activities `maximumAttempts: 1`; generation and tools `WAIT_CANCELLATION_COMPLETED`; `recover-step` bounded retry with non-retryable sanitized types; explicit `startToCloseTimeout` per Activity.
  - Each Activity derives `{namespace, workflowId, runId}` from `Context.current().info`, never from input. `admit-opening` runs `admitOpeningInTransaction` inside `financeTransaction`, then `startAttempt`.
  - `reconcileWorkflow()` calls the `reconcile` Activity once.
  - `createActivities(deps)` takes `hints?: {storyChanged(storyId)}` (no-op default) and calls it after publish, seal, close and opening admission commit.
- **Test:** the Workflow module imports no `node:*`, SQL or provider module (import-graph test).
- **Stop:** `runTurn` needs a core change beyond `notInvoked`.

- **Done (settled portion):** `src/activities/types.ts`, `reconcileWorkflow` (`startToCloseTimeout` 5 minutes, one attempt; confirm the value), `test/unit/workflow-imports.test.ts`. Turn-port payloads carry content as DUR §9 describes; control Activities take ids only. `@temporalio/workflow` is pinned at 1.24.0 with no catalog entry. Bundler and replay NOT RUN.
- **Built (unit scope; offline workflow bundle succeeds):** `attemptWorkflow`, the Activities, `attempts/tools.ts`, `writer/run.ts` (`WRITER_EXECUTION` budgets), `worker.ts`. Coordinator choices, for review: pure writer-turn module; `turnId` is the attempt id and the deadline the operation expiry; one further try only after `released_unsent`; not-invoked facts come from the actual tool calls; lane refusal and missing metering end the turn; an unbound attempt may be closed while `executor_ref` is null; control Activities retry up to 5 times as DUR §9 says, generation and tools once.
- **It fails closed; no real attempt can publish yet.** (1) No production code creates a `working_set`, so bind returns `working_set_missing`: say who opens it and at which base edition. (2) No production `loadContext` or `readBase`. (3) Total-token-only metering leaves a sticky hold, so a sealed result stays unpublished. (4) **Before any live send:** the quote caps output at 65,536 tokens but the step invoker sends no maximum-output parameter (Models). (5) The T07 migration.
- **Open:** a lost write-tool acknowledgement ends the turn without readback (DUR §7.3); read-before-write state is per Worker process. Held: retrieval binding and served-effect capture (RH-04/H02).

- **Working set and writer context built (unit scope):** `bindAttempt` opens one working set per attempt over the story's highest edition (WSP-E2-D1; opening it at bind is this Change's choice, for review), and recomputes the composition from the admitted configuration revision. `writer/context.ts` supplies the writer inputs (CONVERGENCE §3.1). **Deferred to T07:** bind, compose and publish on a database for all three purposes, including that a managed collection always has an edition.

## T05 | Start, reconciler and erasure | PLANNER-READY

- **Depth:** PATCH.
- **Requires:** T04.
- **May write:** `src/execution/start.ts`, `src/reconcile/{reconcile,schedule,executions}.ts`, `src/content/erase.ts` (the attempt-lock block only), `test/unit/reconcile.test.ts`.
- **Read:** [DUR §6 Start](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#6-start-reconciliation-and-run-binding), [§7.2 Resolving `held`](../../../../designs/open/durable-agent-execution/E2-CANDIDATE.md#72-failure-windows-and-the-usage-attempt-as-the-fence); [§3.3 Temporal bullet](../../../../designs/committee/first-playable/CONVERGENCE.md#33-drafts-working-files-and-fork-owner-direction-od-w6-4).
- **Algorithm:**
  - `startAttempt(client, db, attemptId)`: workflow id `story-play-attempt-<attemptId>`, run timeout 24 h, no Workflow retry, reuse policy reject-duplicate; "already started" is success after `describe` matches the type and id.
  - `startAdmitted(receipt, {startAttempt, log})`: for an `admitted` or `replayed` receipt whose attempt is `pending`, call `startAttempt` once; any error is logged and swallowed (the reconciler starts pending attempts after 30 s); other receipts do nothing. Exported from `./admission`; W6-08 controllers make exactly this one call.
  - `reconcile(db, client)`, at most 50 rows per class: pending > 30 s → `startAttempt`; foundations with `continue`, no opening admission and no block → `admit-opening`; `held` → `failed_known` by T03's predicate; bound `sealed` or `running` whose Run has ended → close, then publish a seal (DUR §6); `erasure_pending_at` set: running → cancel, closed or `held` → `deleteWorkflowExecution` (NotFound is success), then clear the marker. Never terminalizes an unbound attempt.
  - `ensureReconcileSchedule(client)`: id `story-play-reconcile`, every 60 s, overlap `SKIP`; existing with a different spec → update.
  - `deleteStoryExecutions(client, db, storyId)`: closed executions now, open ones marked.
  - `eraseContent`: set `erasure_pending_at = now()` on each attempt it already locks.
- **Test:** batch selection SQL against fixtures; idempotent schedule spec comparison.
- **Stop:** none.

- **Done (unit scope, fake database and client):** `startAdmitted(receipt, {client, db, taskQueue, log})` and `ensureReconcileSchedule(client, taskQueue)` from `@offscreen/story-play/admission`; `execution/start.ts`, `reconcile/**`. Deferred to T07: all new SQL, the changed erasure locking, real Temporal start, cancel, delete and schedule behaviour.
- **For review:** erasure now marks every funded attempt of the story, not only those holding the affected digests, because history can carry the bytes (DUR §9, shared contracts §3.3); a partial erasure therefore cancels a running mission. Reconcile batches are random so unresolvable rows cannot starve newer ones. Cleared holds record `held_resolved`.
- **Open:** no pass ends an unbound attempt whose bind was refused and whose abandon failed, so its Usage operation stays open. `admitInTransaction` still has test callers.
- **For T04:** `attemptWorkflow` must run `close-finance` even when cancelled.

## T06 | Generic Worker host | PLANNER-READY

- **Release:** env/config and host lifecycle source may overlap T05 after their actual interfaces are available. `createActivities`/workflow wiring consumes T04; final startup consumes T05 `ensureReconcileSchedule`. Scripted mode must receive the explicit test-owned sender (H01); no permissive production default.
- **Depth:** PATCH.
- **Requires:** committed T04 activity/workflow interfaces and W6-07b for host composition; T05 schedule export for final startup wiring.
- **May write:** `apps/worker/src/{main.ts,config/env.schema.ts,roles/story-play.ts,health.ts}`, `apps/worker/test/*.test.mjs`, `apps/worker/package.json` scripts.
- **Read:** [architecture boundaries, apps/worker](../../../../../.agents/rules/architecture-boundaries.md#appsworker--the-generic-faceless-configurable-worker-pod); specimen `worker.ts`; W6-07b exports.
- **Algorithm:** Zod env parsed once (role, Temporal address, namespace, task queue, deployment name, build id, database, object storage, codec keys, `MODELS_TRANSPORT`, slot limits, shutdown grace). `WORKER_ROLE` switch → `roles/story-play.ts` builds the pool, storage, transport and calls `createActivities`. `Worker.create` with `workerDeploymentOptions {useWorkerVersioning: true, version, defaultVersioningBehavior: 'PINNED'}`, the W6-07b data converter and `failureConverterPath`, a prebuilt bundle in production and `workflowsPath` in development, fixed slot limits, `shutdownGraceTime` validated above the provider deadline. `/livez`, `/readyz`, `/startupz`. SIGTERM: stop polling, drain, close the pool, exit. `ensureReconcileSchedule` at startup.
- **Test:** `MODELS_TRANSPORT=scripted` with a production environment exits non-zero naming the variable; a grace time below the deadline is refused.
- **Stop:** the host needs any domain branch beyond the role switch.

- **Registry before generation:** `tools/db-migrations/src/registry/story-play.ts` lists tables explicitly and does not list `storyPlayStep`; without it the generated migration silently omits `story_play_step`. Add it (and extend the registry identity test) in T07.

- **Built (unit scope):** the `story-play` Worker role in `apps/worker` with explicit `MODELS_TRANSPORT` (`scripted` only under `development-poc`). No funding provider, so this process refuses admissions. The Worker publishes story hints when `REDIS_URL` is set (live Redis NOT RUN). Open: production Workflow bundle (needs the temporal-payloads `failureConverterPath`), Temporal TLS. For review: zero-data-retention single-provider routing, host exchange bounds and the unverified `x-generation-id` effect header. Real Temporal, S3, database and drain NOT RUN.

## T07 | Migration and native suite | PLANNER-READY

- **Depth:** high (fault injection).
- **Requires:** T01–T06 and joined W6-06 for migration generation and native execution; exclusive migration stream. Focused test authorship may overlap earlier source once the relevant contracts are settled.
- **May write:** one generated migration and journal; `packages/domain/story-play/test/integration/durable/**`; `package.json` script `test:durable`.
- **Read:** [PROOF](PROOF.md); `packages/ai/models/package.json` `test:agent-durable` and `test/integration/durable/fixture-server.ts:28–44` (pinned `TEMPORAL_CLI`, loopback-only).
- **Algorithm:** generate the migration with the WVW-01 T06 recipe; implement PROOF G02 with the isolation rule in PROOF "Environment", run as the disposable composition fixture role from W6-04 T07.
- **Stop:** a case needs a network or a provider.

- **Migration and native (2026-12-07):** `0012_rapid_mordo.sql` (step table, attempt columns, two partial indexes for held and erasure-pending rows, `REVOKE DELETE` on the step table for `game_runtime`). Native on PostgreSQL 18.7: step custody 13, attempt control 4, and admission, privilege and erasure regression 39, all pass; db-migrations and foundation db tests pass.
- **NOT RUN (still owed, PROOF G02):** the continuation purpose; releasing reserved rows at close; publish blocked, refused and unknown paths on a real database; `commitUnknown`, `no_permit`, conflicting evidence, concurrent erasure; a direct no-DELETE assertion.
- **Planner:** DUR §7.1 keeps an erased result's digest; the table check forbids it, unchanged by this migration.
- **Metering and output cap fixed (unit scope):** provider-reported `input_tokens` and `output_tokens` reach settlement (absent counts stay absent, so the hold remains), and the quoted output cap is sent as `max_tokens` on the checked and sent wire. This resolves blockers (3) and (4) above in source. **Before any live send:** routing does not set `require_parameters`, so a provider honouring `max_tokens` is unverified. Clearing the hold on a real database is NOT RUN.
- **Durable happy path PASS (2026-12-07):** `test/integration/durable/attempt.integration.ts` on Temporal CLI 1.10.1 and PostgreSQL 18.7, scripted and synthetically funded: launch → start → initialization workflow → publish → opening workflow → publish; two settled charges, claim-check used, both histories replay. Not in a package script (needs `DB_TEST_ADMIN_URL` and `TEMPORAL_CLI`; worker and testing packages are resolved from `apps/worker`, not declared). **NOT RUN:** the `apps/worker` role itself, S3, continuation, multi-step tool turns.
- **Durable recovery PASS (2026-12-07):** `test/integration/durable/recovery.integration.ts`, same environment, scripted: Worker death after send (`held`) and before dispatch (released, one further try); transport error and cut stream (`held`); lost start; cancel and execution deletion mid-send; publish or close failing around a seal (the reconciler publishes once, also with competing passes and after cancellation); close failing with no seal (`held`); an open Run left alone. A dead Worker is an Activity that stops heartbeating and never returns.
- **NOT RUN (recovery):** killing and restarting a separate Worker process; death before the provider effect id commits; late settlement or operator `reconcile_attempt` clearing a hold; a lost publish commit acknowledgement; erasure of PostgreSQL content during a run; cancellation before T2 or during a tool call; run timeout, termination and an absent Run on a real server (unit scope only); an unreachable server (unit scope only); replay of the recovery histories; the Temporal Schedule itself.
- **Planner:** a configured cap below one step quote is admitted and fails only at reservation (`cap_exceeded`); say whether admission should refuse it.
