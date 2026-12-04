# AGF-06 | Source map

Observed at `main` `083c20c13`, with installed declarations read-only.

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
| new `test/integration/durable/activities.ts` | — | The six Activities and `executorFromActivityInfo` |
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
