# D6-E1-12 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: D6-E1-11, D6-E1-05, D6-E1-02; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `apps/agent-worker/src/workloads/narrative/transport.ts`; `apps/agent-worker/src/workloads/narrative/relay.ts`; `apps/agent-worker/src/workloads/narrative/reconcile.ts` |
| Applicable actual or predecessor anchors | packages/platform/temporal-runtime/src/client.ts::createClientConnection,namespaceRefusal; packages/domain/storyteller-developer/src/client-primitives.ts::startOptions,assertExactDescription,decodeExactStart; apps/agent-worker/src/client/execution.ts::scoped (contrast); RECOVERY §§1–2; CONSTRUCTION §3 native transport paragraph; RECOVERY §2 iteration and §3 final paragraph; SCHEMA §3 steps1–4,6; CONSTRUCTION §3 relay paragraph and §4 due observation; packages/outbox/src/managed-relay.ts (02); server factory (11); CONSTRUCTION §§3.1–3.2 exact transport/relay ABI, §4.2 recovery action; actual server exports 11. |
| Shared writer/compatibility | Narrative workload only; existing client and host unchanged. |
| Outcome | Bounded native transport and one-iteration relay/reconciler with actual settlement custody. |

Source and downstream proof are distinct: Source only until 13/14 compilation; real actual RPC count/raw bytes/start/ACK/native horizon A6/A7 assigned 16. No native run here. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
