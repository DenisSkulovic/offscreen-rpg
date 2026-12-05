# AGF-06 | Serial tasks (PROPOSED, dependency-gated)

**Do not dispatch** until the owner gates in [CHANGE](CHANGE.md) hold (EG-2, EG-3, owner E1-B acceptance) and a construction commission exists; AGF-01..AGF-05 and AGF-05-R01 are joined. Writes only under `packages/ai/models/`. Read [SOURCE-MAP](SOURCE-MAP.md) and record §2.4, §5 E1-B and §12.1. No download, no server other than the `existing-path` ephemeral server, no provider call.

| Task | Writes only | Proof |
| --- | --- | --- |
| T01 fixture server | `test/integration/durable/fixture-server.ts`, `tsconfig.agent-durable-test.json`, `package.json` (scripts) | `pnpm --filter @offscreen/models typecheck:agent-durable` (added with the script) |
| T02 Workflow host, Activities and Worker entry | `test/integration/durable/{agent-turn,reordered,node-import}.workflow.ts`, `activities.ts`, `worker.ts` (moved from T01 because it imports `activities.ts`, readiness F14) | Same typecheck, plus a D1 bundle smoke inside T03 |
| T03 parent and D1–D8 | `test/integration/agent-turn-durable.test.ts` | `TEMPORAL_CLI=<path> pnpm --filter @offscreen/models test:agent-durable` |
| T04 docs and gate | `README.md`, `CONTRACT.md` | Parent: all Models and Agents suites, module graph, scope diff, history artifacts summarized (not committed raw) |

## T03: gates

Each gate is asserted exactly as record §5 specifies.

- **D1 bundle.** `bundleWorkflowCode` succeeds for `agent-turn.workflow.ts` without any plugin. It fails for `node-import.workflow.ts`.
- **D2 equivalence.** The AGF-04 fixed scripted scenario, re-declared in Models fixtures from the AGF-04 test text (F12; the skill bytes are read by path as in AGF-05), yields an identical outcome object and message group in-process and as a Workflow.
- **D3 recovery.**
  - Sequence: B1 holds the tool reply → the parent observes the step-1 commit → A is told to shut down → A reports `draining` → B1 is released → the tool Activity completes on A (grace time covers it) → A exits → B is forked.
  - Counters: step-1 generation 1, tool commit 1.
  - History: one `ActivityTaskScheduled` per completed operation; step-1 started/completed events carry identity A; every later `WorkflowTaskStarted` carries identity B; same Run ID.
- **D4 replay.**
  - The D2, D3 and D5 histories replay cleanly.
  - `reordered.workflow.ts` fails the D3 history with a determinism violation.
- **D5 uncertain mutation.**
  - The write Activity declares `heartbeatTimeout` and heartbeats while waiting. Barrier holds stay inside every Activity timeout (refocus N1).
  - Sequence: B2 holds the write reply → the commit log shows 1 → A gets `SIGKILL`.
  - History: `ActivityTaskTimedOut`, heartbeat type, attempt 1; no second `ActivityTaskStarted` for the write.
  - B forks and replays. `readbackAgentTool` is scheduled and returns a known applied effect. The commit count is still 1.
  - Variant: an indeterminate readback → `unknown-effect` hold.
- **D6 cancellation.**
  - Cancel during the tool Activity → cancellation is observed, then a non-cancellable readback and close.
  - No later `generateAgentStep`. Outcome `cancelled` with the known effect retained.
- **D7 owner fence.**
  - (a) A second start → conflict, and the open count stays 1.
  - (b) A foreign Workflow presenting the `operationRef` → refused, with zero reservations.
  - (c) The first Run is terminated, then the same Workflow ID is started as a new Run (test-only `ALLOW_DUPLICATE`) with the original `operationRef` as input (refocus N3). Its open → `existing`. Its step and tool Activities with the old `operationRef` → refused.
  - (d) Unit test: `executorFromActivityInfo` refuses a missing `workflowExecution` or an empty `namespace`.
  - (e) A mismatched identity planted in the input is ignored and refused.
- **D8 census.**
  - Exported histories contain no sentinel credential, permit, closure source or private actor field.
  - Total bytes are within the record §2.4 budget.
  - `historySize` is checked against the admitted limit.

**Prohibited substitutes:** see record §5 specimen constraints, item 6.
