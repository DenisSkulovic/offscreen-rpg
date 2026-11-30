# D6-E1-15 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: D6-E1-14; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `apps/agent-worker/test/story-execution-fixture/sql-schema-outbox.mjs`; `apps/agent-worker/test/story-execution-fixture/sql-dispatch.mjs`; `apps/agent-worker/test/story-execution-fixture/sql-custody.mjs`; `apps/agent-worker/test/story-execution-fixture/sql-publication.mjs`; `apps/agent-worker/test/story-execution-fixture/sql-suite.mjs` |
| Applicable actual or predecessor anchors | QUALIFICATION §2 A2/A3 constraint row; SCHEMA §1 constraints and §3 step1; packages/db/test/database.integration.ts (precedent); tools/db-migrations/scripts/check-schema.mjs; QUALIFICATION §2 A3; RECOVERY §2; SCHEMA §3 steps2–4; CONSTRUCTION §5 fault controller; QUALIFICATION §2 A4/A5; SCHEMA §3 steps5–6; CONTRACT §3 publication ordering; 06 actual owner hook and 14 composition/faults; CONSTRUCTION §§2.1–2.2,3.1,4.2,5.2 exact proof routes. |
| Shared writer/compatibility | Exclusive disposable database/lease; author construction only; owner executes actual SQL qualification separately. |
| Outcome | Maintained actual PostgreSQL custody, concurrency and publication acceptance suite (A2–A5). |

Source and downstream proof are distinct: Construction assembles maintained SQL suite; no live invocation by implementer. Owner-operated A2–A5: after explicit fresh disposable authorization `node apps/agent-worker/test/story-execution-qualification.mjs --suite sql --authorize-disposable --source-sha <assembled clean SHA> --run-id <fresh UUIDv4> --manifest <private absolute path>`; inspect actual catalog/rows/counters, all specified positive and negative outcomes. Separate native A6–A8 at 16. No acceptance on unrun or incomplete cleanup. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
