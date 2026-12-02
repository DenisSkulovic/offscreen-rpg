# D6-E1-06 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: D6-E1-05, D6-E1-07; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `apps/agent-worker/test/story-execution-fixture/authority.mjs`; `apps/agent-worker/test/story-execution-fixture/owner-effects.mjs`; `apps/agent-worker/test/story-execution-fixture/owner-publication.mjs` |
| Applicable actual or predecessor anchors | CONTRACT §3 FixtureAuthorityPort + StatusEvidence; SCHEMA §2 lock order; CONSTRUCTION §2 active and fixture authority paragraphs; apps/agent-worker/test/story-execution-fixture/schema.mjs; CONTRACT §3 port and §4 fixed fixture values; SCHEMA §1 fixture effect/stage; SCHEMA §3 step5; CONTRACT §3 publication ordering; SCHEMA §3 step6; SCHEMA §1 fixture scene/operation; CONSTRUCTION §2 fixture paragraph and §8; 07 actual shared CustodyRefusal class; CONTRACT §3 PriorRead/status matrix; CONSTRUCTION §5.2 owner synchronous rollback hook. |
| Shared writer/compatibility | Fixture adapter only. |
| Outcome | Actual row-backed authority port with exact effect, seal and owner publication receipts. |

Source and downstream proof are distinct: Source join only; actual SQL authority and mutation/replay counts at 15. No runtime composition until 14. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
