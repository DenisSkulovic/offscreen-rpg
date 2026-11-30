# D6-E1-02 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: none; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `packages/outbox/package.json`; `packages/outbox/src/managed-relay.ts` |
| Applicable actual or predecessor anchors | packages/outbox/src/relay.ts::createOutbox; packages/outbox/src/schema.ts::outbox; packages/outbox/src/enqueue.ts::Notice; packages/db/src/database.ts::transaction; CONSTRUCTION §1 managed-outbox paragraph |
| Shared writer/compatibility | Outbox manifest/subpath; no shared DDL. |
| Outcome | Add a managed exact-topic claim/ACK/defer path without changing legacy delivery. |

Source and downstream proof are distinct: Build/typecheck only at source join; A2 real SQL competing claimants, rollback, stale ACK/defer, legacy behavior assigned 15. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
