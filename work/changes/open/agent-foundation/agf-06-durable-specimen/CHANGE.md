# AGF-06 | E1-B provider-free durable specimen

**State:** CONSTRUCTED, native A6-G01 PASS 2026-12-05; commissioned by the owner at `d6084deb7` (Wave IV final acceptance). Focused readiness re-check READY WITH CORRECTIONS at `b90113c8a`, M1-M7 applied; no Critical/High. AGF-01..AGF-05 and AGF-05-R01 are joined; E1-A accepted at source/offline scope.

**Dispatch prerequisites (all satisfied at commission):**

- refocus 01 DEFENDED WITH CONDITIONS, conditions recorded;
- accepted E1-B **design** (owner commission of the reviewed scope; the circular wording is resolved: final E1-B **implementation** acceptance follows construction and native proof and is not a dispatch prerequisite);
- EG-2 binary: `~/.local/opt/temporal-cli-1.10.1/temporal` sha256 `960afddde142595ea4bf6c74f0213b4634a4ef2ef8778c2e930af2cce30d7c8a`, `--version` 1.10.1 (verified 2026-12-05);
- EG-3 dependency baseline `a9805fd50`: Temporal 1.24.0 packages locked as Models devDependencies, no dependency edit in this Change;
- F02 wiring re-checked; native execution of the `existing-path` ephemeral loopback server inside the isolated namespace authorized after the A6-G00 environment verification (namespace shows only `lo`; `bundleWorkflowCode` of a workflow importing `@offscreen/agents/turn` verified feasible).

**Still held:** final E1-B implementation acceptance and integration into `main` (owner), every C01/H02 and live-activation hold. No shared Temporal server, production Worker, funded operation, provider request or deployment.

Group: [agent-foundation](../README.md).

**Authority:** [record](../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md) §2.3, §2.4 (exact-Run owner, no continue-as-new, cancellation rule), §3.1, §3.3, §5 E1-B (D1–D8 and specimen constraints) and §12.1.

**One outcome.** The same `runTurn` runs inside a test-only Temporal Workflow host (`test/integration/durable/agent-turn.workflow.ts`, importing only `@offscreen/agents/turn` and `@temporalio/workflow`). Its ports are ordinary Activities:

| Activity | Calls | Retry and cancellation |
| --- | --- | --- |
| `openAgentTask` | Usage fixture | `maximumAttempts: 1` |
| `generateAgentStep` | AGF-01 `stepOperation(operationId, executorFromActivityInfo(info), request, policy, ports, signal)`, with ports bound to the fixture server's port record | `maximumAttempts: 1`, heartbeat, `WAIT_CANCELLATION_COMPLETED` |
| `executeAgentTool` | `./composition` invoke | `maximumAttempts: 1`, heartbeat, `WAIT_CANCELLATION_COMPLETED` |
| `readbackAgentTool` | Fixture commit evidence | Invoked in a non-cancellable scope; a failed or timed-out readback is an `unknown` hold |
| `closeAgentOperation` | Usage fixture `closeTask` | Invoked in a non-cancellable scope; the owner Run only |

`observeGeneration` was planned and is not implemented: generation evidence is read from the fixture counters and the Activity result.

**Executor identity.** Each Activity derives the executor from its own `Context.current().info` via `executorFromActivityInfo(info)`, which refuses missing fields. The fixture Usage fence compares that value against the exact-Run binding it recorded at open. Activity input carries no executor identity.

**Test topology.**

- A test parent inside an `unshare` namespace with `lo` brought up, owning a loopback fixture server.
- Worker A and Worker B run as `fork` children with distinct identities. All fixture state lives in the parent.
- The parent drives barriers B1 and B2 and asserts on history.
- Captured histories are replayed for D4.

**Requirements.** All D1–D8 requirements are preserved verbatim.

**Not claimed:** hard server crash, failover, codec, Worker Versioning, continue-as-new, exactly-once effects, real Usage fence, production Worker.

**Scale:**

- 4 serial tasks and about 11 paths under `packages/ai/models/`. No dependency or lockfile edit.
- Uses the Temporal 1.24.0 dev dependencies applied at `a9805fd50`.

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md).
