# D6-E1-05 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: D6-E1-01, D6-E1-02; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `apps/agent-worker/package.json`; `pnpm-lock.yaml`; `apps/agent-worker/test/story-execution-fixture/schema.mjs`; `apps/agent-worker/test/story-execution-fixture/fixture-schema.sql`; `apps/agent-worker/test/story-execution-fixture/admission.mjs` |
| Applicable actual or predecessor anchors | apps/agent-worker/package.json; packages/db/src/transaction/types.ts; SCHEMA §1 fixture-only table paragraph; CONSTRUCTION §§2,5 fixture dependencies/DDL and §8; packages/outbox/src/enqueue.ts::enqueue; SCHEMA §1 fixture-only admission; CONTRACT §2 Capture; CONSTRUCTION §2 fixture paragraph and §8; CONTRACT §3 retained mark evidence; SCHEMA §1 fixture-only paired columns; CONSTRUCTION §8. |
| Shared writer/compatibility | Agent-worker manifest and lockfile, serialize. Fixture DDL test-only. |
| Outcome | Isolated fixture tables and transactional opening/choice admission. |

Source and downstream proof are distinct: Source-only admission; actual DB rollback, repeat/crossed choices and scene continuity assigned 15/16. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
