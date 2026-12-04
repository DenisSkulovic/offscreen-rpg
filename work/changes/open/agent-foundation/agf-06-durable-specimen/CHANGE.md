# AGF-06 | E1-B provider-free durable specimen

**State: HELD.** Nothing here may be marked Ready or dispatched until all of the following hold:

1. the focused independent re-defense ([refocus 01](../../../../designs/committee/foundation-wave-iv/refocus-01.md)) is DEFENDED WITH CONDITIONS; its conditions C1/C2 and findings N1–N3 are recorded in record §5 and this packet;
2. the owner accepts the corrected E1-B clauses;
3. EG-2: the host Temporal CLI 1.10.1 is installed by checksum;
4. EG-3: the Temporal dev importer is applied with installation permission;
5. AGF-05 is joined.

Group: [agent-foundation](../README.md).

**Authority:** [record](../../../../designs/committee/foundation-wave-iv/portfolio-convergence.md) §2.3, §2.4 (exact-Run owner, no continue-as-new, cancellation rule), §3.1, §3.3, §5 E1-B (D1–D8 and specimen constraints) and §12.1.

**One outcome.** The same `runTurn` runs inside a test-only Temporal Workflow host (`test/integration/durable/agent-turn.workflow.ts`, importing only `@offscreen/agents/turn` and `@temporalio/workflow`). Its ports are ordinary Activities:

| Activity | Calls | Retry and cancellation |
| --- | --- | --- |
| `openAgentTask` | Usage fixture | `maximumAttempts: 1` |
| `generateAgentStep` | AGF-01 lane | `maximumAttempts: 1`, heartbeat, `WAIT_CANCELLATION_COMPLETED` |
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

- 4 serial tasks and about 11 paths under `packages/ai/models/`, plus a lockfile importer delta.
- Dev dependencies added: `@temporalio/{worker,testing,workflow,activity,client}` `1.24.0`. `worker` is already resolved transitively, and `testing` must be newly locked.

[Source map](SOURCE-MAP.md), [tasks](TASKS.md), [proof](PROOF.md).
