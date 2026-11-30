# D6-E1-09 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: D6-E1-07, D6-E1-06, D6-E1-08; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `packages/domain/story-execution/src/server/invocations.ts` |
| Applicable actual or predecessor anchors | CONTRACT §2 Preparation/Invocation request; CONTRACT §3 reserveEffect; SCHEMA §3 step5 first four sentences; CONSTRUCTION §3 activities ABI; CONTRACT §4 fixture value/presentation; SCHEMA §3 step5 settlement/presentation; CONSTRUCTION §3 read/stage ABI; apps/agent-worker/test/story-execution-fixture/owner-effects.mjs; CONTRACT §3 PriorRead; CONSTRUCTION §2.2 ordinary replay; 06 owner-effects.mjs and 07 locks. |
| Shared writer/compatibility | Invocation/prepare writer, fixed ordinal. |
| Outcome | Prepare and retain logical read/stage invocations and presented receipts. |

Source and downstream proof are distinct: Source only; actual overlapping SQL and native retry prove one effect at 15/16. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
