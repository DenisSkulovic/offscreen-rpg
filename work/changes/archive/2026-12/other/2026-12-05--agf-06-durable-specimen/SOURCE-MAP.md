# AGF-06 | Source map

Observed at `main` `083c20c13` with installed declarations read-only; re-pinned 2026-12-05 to `implementation/agent-foundation` `b90113c8a` (AGF-00..AGF-05, R01 joined).

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `@temporalio/activity@1.24.0` `lib/index.d.ts` 135–190 | `Info.workflowExecution?: {workflowId, runId}`, `namespace` (required; `workflowNamespace?` is deprecated), `activityId`, `attempt`. There is no `firstExecutionRunId`. | Basis of `executorFromActivityInfo`: reads `namespace` and `workflowExecution`, refuses missing or empty values (refocus N2) |
| `@temporalio/workflow@1.24.0` `lib/interfaces.d.ts` 85–131 | `historySize`, `continueAsNewSuggested`, `firstExecutionRunId` (preserved across reset and continue-as-new) | The host reads `historySize` and `continueAsNewSuggested` only, to end the turn at the limit. `continueAsNew` is never called. |
| `@temporalio/worker@1.24.0` | `Worker.runReplayHistory`, `bundleWorkflowCode`, `stickyQueueScheduleToStartTimeout`, `identity`, `shutdownGraceTime` (default 0, then in-flight Activities are cancelled; `lib/worker-options.d.ts` 131–140); sandbox `TextEncoder` (`lib/workflow/vm-shared.js` 90) | D1, D3, D4 |
| `@temporalio/testing@1.24.0` `lib/ephemeral-server.d.ts` 83–104 | `EphemeralServerExecutable` is `cached-download` (default) or `existing-path` | `existing-path` only |
| `@temporalio/common@1.24.0` | `WorkflowIdReusePolicy`, `WorkflowIdConflictPolicy`, `maximumAttempts` default `Infinity` | Explicit policies |
| Network namespace | Probe 2026-12-04: in `unshare --user --map-root-user --net`, `lo` is DOWN with no address; after `ip link set lo up` it has `127.0.0.1/8` | The runner brings `lo` up first |
| `infra/host/windows-wsl/README.md` | Pinned host CLI route (v1.10.1, archive digest `4c1500e2…20b1`) | Consumed |
| `pnpm-lock.yaml` | All five `@temporalio/*@1.24.0` locked as Models dev dependencies at `a9805fd50` | None |
| `packages/ai/models/package.json` *(AGF-05)* | Has the Agents and Temporal dev dependencies (`a9805fd50`) | Add the scripts `typecheck:agent-durable` and `test:agent-durable` (below) |
| new `tsconfig.agent-durable-test.json` | — | `noEmit`, `rootDir: "."`, `allowImportingTsExtensions: true`, `erasableSyntaxOnly: true`. Includes `test/integration/agent-turn-durable.test.ts` and `test/integration/durable/**/*.ts`. Relative `.ts` specifiers (F06). Workflow files are bundled by `bundleWorkflowCode`, not by tsc. |
| new `test/integration/durable/fixture-server.ts` | — | `node:http` on `127.0.0.1`. Holds Usage (exact-Run bindings), the OpenRouter-compatible scripted model, the tool store and commit log, counters, and barriers B1/B2. |
| new `test/integration/durable/worker.ts` | — | Child entry. Reads its identity from argv and the fixture/server addresses from IPC. Has no fixture state. Sets `shutdownGraceTime` longer than any barrier hold (refocus C1). On `shutdown` it begins graceful shutdown and reports `draining` over IPC (C2). It is otherwise SIGKILL-able. |
| new `test/integration/durable/activities.ts` | — | The five Activities (`openAgentTask`, `generateAgentStep`, `executeAgentTool`, `readbackAgentTool`, `closeAgentOperation`) and `executorFromActivityInfo` |
| new `test/integration/durable/agent-turn.workflow.ts` | — | Workflow host over `runTurn`; nothing else from Agents |
| new `test/integration/durable/{reordered,node-import}.workflow.ts` | — | D4 and D1 negatives |
| new `test/integration/agent-turn-durable.test.ts` | — | Test parent |

**Script** (the executor encodes it exactly in `package.json`):

```sh
timeout --kill-after=10s 300s unshare --user --map-root-user --net -- \
  sh -c 'ip link set lo up && exec env -i TEMPORAL_CLI="$1" "$2" --test test/integration/agent-turn-durable.test.ts' \
  sh "${TEMPORAL_CLI:?}" "$(command -v node)"
```

The isolation guard admits only `TEMPORAL_CLI` and the test runner's own variables, plus exactly one `lo` interface.

## Readiness corrections M1–M7 (2026-12-05, binding on the commission)

- **M2 lane port contract.** Items 9–11 of the AGF-01 source map are tested here, not assumed: the Activity `invokeNative` uses `generateText` with `maxRetries: 0`, `stopWhen: isStepCount(1)` and no executed tools, and the fixture server counts exactly one POST per logical step (assert in D2, D3, D5); the fixture port accepts `settleAttempt` after `closeTask` or refuses close while an attempt is in flight; fixture-server `bindStep` and `authorizeDispatch` are one serialized atomic transition, with one concurrent double-bind test whose second caller is `denied`.
- **M3 continuation marker.** `{openrouter:{reasoning_details:[]}}` is byte-identical in `responseMessages` in the Activity result and in the next step's request after the history round trip; a nonempty reasoning detail yields `unsupported-continuation-state` through the Activity with no tool effect and the sticky stop recorded.
- **M4 no import of AGF-05 fixtures.** `agent-turn/fixtures.ts` is copied by hand, never imported: its `requireOffline()` rejects any env other than `NODE_TEST_*` (so `TEMPORAL_CLI` would throw) and it replaces `globalThis.fetch`. Skill bytes are read by path.
- **M5 D2 equivalence** compares after JSON normalization (in-process `StepObservation` may carry `undefined` keys that Activity serialization drops), including the message group.
- **M6 lane route and build order.** Import the lane by the relative `dist` path from `activities.ts` (`../../../dist/execution/execute-generation.js`, as AGF-05). Build order: Agents, then Models, then typecheck and tests.
- **M7 tsc scope.** tsc type-checks `test/integration/durable/**/*.ts` including the workflow files; D1 bundles them separately; `node-import.workflow.ts` must typecheck under `@types/node`.
- **Verified by reading, not run:** `stepOperation` signature and result union match `StepObservation`; `runTurn` emits `${stepId}:a1` and `operationRef` as `taskId:runId:turnId`; the turn closure has type-only `ai` imports and uses `TextEncoder` (sandbox availability not verified). **Not verified:** Temporal CLI digest on this machine at commission time, `ip` inside the namespace, `bundleWorkflowCode` through the workspace symlink, EG-3 status after R01.
