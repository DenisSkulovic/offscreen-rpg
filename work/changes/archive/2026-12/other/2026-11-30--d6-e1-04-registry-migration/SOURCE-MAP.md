# D6-E1-04 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: D6-E1-03; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `tools/db-migrations/src/registry/story-execution.ts`; `tools/db-migrations/src/registry/index.ts`; `tools/db-migrations/package.json`; `pnpm-lock.yaml`; `packages/db/migrations/<new generated SQL and terminal snapshot>`; `packages/db/migrations/meta/_journal.json` |
| Applicable actual or predecessor anchors | tools/db-migrations/src/registry/index.ts; tools/db-migrations/src/registry/outbox.ts; tools/db-migrations/package.json; SCHEMA §4; CONSTRUCTION §1 registry paragraph; tools/db-migrations/drizzle.config.ts; tools/db-migrations/scripts/check-history.mjs; tools/db-migrations/scripts/check-schema.mjs; tools/db-migrations/scripts/review-change.mjs; SCHEMA §1 + §4 |
| Shared writer/compatibility | Exclusive registry/lockfile/migration journal/snapshot writer across parallel Designs; reconcile exact current ledger before generation/join. |
| Outcome | Register D06-only declarations and generate the next additive migration. |

Source and downstream proof are distinct: Actual generated SQL/snapshot/history and no-op generation mandatory before source join. Native catalog/role/roundtrip/constraints A2/A3 at 15. No live migration. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
