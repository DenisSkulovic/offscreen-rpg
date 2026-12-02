# D6-E1-07 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: D6-E1-01, D6-E1-02, D6-E1-03; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `packages/domain/story-execution/src/server/authority.ts` ; `packages/domain/story-execution/src/server/dispatch-types.ts`; `packages/domain/story-execution/src/server/policy.ts`; `packages/domain/story-execution/src/server/errors.ts`; `packages/domain/story-execution/src/server/index.ts`; `packages/domain/story-execution/src/server/lock.ts`; `packages/domain/story-execution/src/server/initialize.ts` |
| Applicable actual or predecessor anchors | CONTRACT §3 exact types; SCHEMA §2; packages/db/src/transaction/policy.ts::TransactionPolicy; packages/db/src/index.ts::DatabaseTransactionError; CONSTRUCTION §2 first paragraph; SCHEMA §3 steps2,4; CONTRACT §3–4 actual origin/identity; CONSTRUCTION §§2–3 lock/NativeOrigin paragraphs; SCHEMA §3 step2; RECOVERY §2 step1; CONTRACT §2 route/start; CONSTRUCTION §3 dispatch.initialize; packages/db/src/transaction/errors.ts::classifyDatabaseError; transaction/execute.ts::executeManagedTransaction; CONSTRUCTION §§2.1,2.2,3.1 shared exact types and replay. |
| Shared writer/compatibility | Private server core; no native transport. |
| Outcome | Shared managed authority/locking and immutable execution initialization. |

Source and downstream proof are distinct: Source only; actual constraints, version/lock/identity and inactive park proof in 15. Compile full server at 11/13. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
