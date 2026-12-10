# W6-07 | Source map

Verified 2026-12-06 on `main` `9ec1a05f4`, Node v24.19.0, `@temporalio/*` 1.24.0. `packages/domain/story-play` does not exist yet; its anchors are WVW-07/08 and W6-06 planned postconditions, re-verified at dispatch.

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `apps/worker/src/main.ts` | Two lines: prints "Worker has no compiled workload." and sets exit code 1; `package.json` has no runtime dependency | Generic host (T06) |
| `packages/ai/models/test/integration/durable/agent-turn.workflow.ts:65–90` | `BUDGET_DEFAULT = 1_048_576`; `retry: {maximumAttempts: 1}`; generation and tool proxies with `WAIT_CANCELLATION_COMPLETED` | Promoted shape for T04 |
| `…/durable/activities.ts:57`, `:336` | Executor derived from `Context.current().info`; no input fallback | Same rule in every Activity |
| `…/durable/worker.ts` (66 lines), `fixture-server.ts:28–44` | Test worker; pinned `TEMPORAL_CLI_SHA256`; environment limited to `TEMPORAL_CLI` and `NODE_TEST_*` | Test harness pattern for T07 |
| `packages/ai/models/package.json:20` `test:agent-durable` | `unshare --user --map-root-user --net`, loopback up, `TEMPORAL_CLI` | Isolation pattern |
| `@temporalio/worker` 1.24.0 `lib/worker-options.d.ts:70, 140, 642–654` | `workerDeploymentOptions`, `shutdownGraceTime`, `useWorkerVersioning` with required `defaultVersioningBehavior` | T06 |
| `@temporalio/client` 1.24.0 | `workflowIdReusePolicy`, `workflowIdConflictPolicy`; schedules default overlap `SKIP` | T05 |
| `packages/commerce/usage/src/dispatch.ts:543` `authorizeDispatch` | Locks finance, requires `reserved` (`not_reserved` otherwise), binding check, mints the permit only after acknowledged COMMIT | Tx-scoped form from W6-04 (T02) |
| `usage/src/operations.ts:618` `reserveAttempt`, `:703` | Refuses when existing attempts (released included) reach `maxPhysicalDispatches` | Bounds fresh tries (T02 case 2) |
| `usage/src/operations.ts:735` `releaseReservedAttempt(tx, operation, lane, attempt, digest, now)` | Already takes `tx`; only `reserved` moves; ordinal never reused | Single-try release (T02) through W6-04 |
| `usage/src/operations.ts:793` `closeOperation` | Closes to new effects and releases every `reserved` attempt; owner checked by `executionInvocationId` | `closeAttempt` (T03) |
| `usage/src/settlement.ts:282` `planNonFinal`; `:723` release; `:855` observation from `dispatch_committed` or `uncertain` | The fence state machine of DUR §7.2 | Consumed, unchanged |
| `usage/src/db/tables.ts:297` | `usage_attempt_lane_possibly_sent_unique` | Single-flight lane; a held id-less attempt blocks the lane |
| `usage/src/admin.ts:647` `reconcile_attempt` | Operator settlement | Operator route for `held`; not called by code here |
| `packages/ai/agents/src/turn/run-turn.ts` (329 lines) | Generation failures map to `generation-failed`; reserved but uninvoked ordinals are not reported today | `notInvoked` from W6-05 |
| `packages/foundation/object-storage/src/object-storage.ts:25` | `putIfAbsent` and `get` only | Used by W6-07b, not here |
| WVW-07 `eraseContent` (planned) | Locks affected attempts `FOR NO KEY UPDATE` in id order inside its own transaction | T05 adds `erasure_pending_at` there |

## Planning questions (resolved at readiness)

- **G1 T2 scope lock — confirmed.** T2 takes the shared story content scope lock at its canonical position (finance → scope → attempt) and re-checks input liveness under it. No new lock class or state.
- **G2 reserved release — confirmed.** `recoverStep` stays read-only; a separate `release-step` Activity calls `releaseUnsentStep`; Usage's conditional update on `reserved` is the fence. `closeOperation` also releases remaining reserved tries.
- **G3 W6-04 subpath — confirmed.** W6-04 includes tx-scoped `authorizeDispatch`, single-attempt `releaseReserved`, `closeOperation`, `bindRun`, and re-exports `consumePermit`, `DispatchPermit` and the caller input types.
- **G4 step reason vocabulary.** `content-erased`, `wire-unstable`, `released_unsent` and the Usage refusal codes are the `reason` values inside the ratified status enum; LWP and DWB display them as recorded.
- **G5 wire digest — resolved.** `prepareWire` twice before T1, identical bytes required (T02 "Wire stability").
