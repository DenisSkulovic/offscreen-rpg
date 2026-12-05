# AGF-06 | E1-B provider-free durable specimen

**State:** READY for construction commission (focused readiness re-check 2026-12-05 at `b90113c8a`: READY WITH CORRECTIONS, M1–M7 applied; no Critical/High). AGF-01..AGF-05 and AGF-05-R01 are joined. Not commissioned. These gates still hold and are not satisfied by readiness:

- refocus 01 is DEFENDED WITH CONDITIONS and its conditions are recorded;
- the owner's final E1-B acceptance;
- EG-2 (binary);
- EG-3 (`a9805fd50`).

**Remaining before Ready and dispatch:**

1. AGF-05 joined, and AGF-01's `stepOperation` landed (readiness F02).
2. A focused readiness re-check of the F02 wiring.
3. A commission that also authorizes native execution of the `existing-path` ephemeral server on loopback inside the namespace, after the environment verification in PROOF A6-G00.

Group: [agent-foundation](../README.md).

**Authority:** [record](../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md) §2.3, §2.4 (exact-Run owner, no continue-as-new, cancellation rule), §3.1, §3.3, §5 E1-B (D1–D8 and specimen constraints) and §12.1.

**One outcome.** The same `runTurn` runs inside a test-only Temporal Workflow host (`test/integration/durable/agent-turn.workflow.ts`, importing only `@offscreen/agents/turn` and `@temporalio/workflow`). Its ports are ordinary Activities:

| Activity | Calls | Retry and cancellation |
| --- | --- | --- |
| `openAgentTask` | Usage fixture | `maximumAttempts: 1` |
| `generateAgentStep` | AGF-01 `stepOperation(operationId, executorFromActivityInfo(info), request, policy, ports, signal)`, with ports bound to the fixture server's port record | `maximumAttempts: 1`, heartbeat, `WAIT_CANCELLATION_COMPLETED` |
| `invokeAgentTool` | `./composition` invoke | `maximumAttempts: 1`, heartbeat |
| `readbackAgentTool` | — | Non-cancellable |
| `observeGeneration` | — | Non-cancellable |
| `closeAgentTask` | — | Non-cancellable |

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
