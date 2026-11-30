# D6-E1-03 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: D6-E1-01; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `packages/domain/story-execution/src/persistence/columns.ts`; `packages/domain/story-execution/src/persistence/execution.ts`; `packages/domain/story-execution/src/persistence/index.ts`; `packages/domain/story-execution/src/persistence/invocation.ts`; `packages/domain/story-execution/src/persistence/delivery.ts` |
| Applicable actual or predecessor anchors | SCHEMA §1 notation + execution columns/checks; CONSTRUCTION §1 persistence paragraph; packages/outbox/src/schema.ts::outbox; SCHEMA §1 invocation/delivery column and constraint paragraphs; packages/domain/story-execution/src/persistence/execution.ts::storyExecution |
| Shared writer/compatibility | D06 persistence files; no registry write yet. |
| Outcome | Declare the three exact internal custody relations and constraints. |

Source and downstream proof are distinct: Source declarations and compiled type proof; actual Kit generation assigned 04 and real DB catalog/negative constraints 15. No native migration here. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
