# D6-E1-08 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: D6-E1-07, D6-E1-02; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `packages/domain/story-execution/src/server/dispatch.ts`; `packages/domain/story-execution/src/server/gate.ts` |
| Applicable actual or predecessor anchors | SCHEMA §3 step3 negative/reserve paragraph; RECOVERY §2 steps2–3; CONSTRUCTION §3 dispatch.reserveStart; packages/outbox/src/managed-relay.ts::current (02 predecessor); SCHEMA §3 step3 positive/park paragraph; RECOVERY §2 step2; CONSTRUCTION §3 recordObservation; SCHEMA §1 bound constraint; SCHEMA §3 step4; RECOVERY §2 steps4–5; CONTRACT §4 gate; CONSTRUCTION §3 dispatch/gate ABI; 07 dispatch-types.ts SnapshotBook, initialize.ts; CONSTRUCTION §3.1 observation/negative/permit and handoff ABI. |
| Shared writer/compatibility | Execution row write owner; no RPC under locks. |
| Outcome | Durable reservation, sticky observation, exact binding and first gate. |

Source and downstream proof are distinct: Source join only; SQL H02 concurrency/ACK and counters at 15; actual native unreserved and reserved lost ACK at 16. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
