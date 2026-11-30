# D6-E1-11 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: D6-E1-10, D6-E1-08, D6-E1-06; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `packages/domain/story-execution/src/server/publication.ts`; `packages/domain/story-execution/src/server/reconcile.ts`; `packages/domain/story-execution/src/server/index.ts` |
| Applicable actual or predecessor anchors | CONTRACT §3 authoritative publication ordering; SCHEMA §3 step6 first half; CONSTRUCTION §4 first half; CONSTRUCTION §3 NativeOrigin/ResultRef; SCHEMA §3 step6 mode-specific mutation; CONTRACT §3 publish/recovery; CONSTRUCTION §4 recovery permit paragraph; apps/agent-worker/test/story-execution-fixture/owner-publication.mjs; RECOVERY §3 final paragraph; SCHEMA §3 step6 reconciler tail; CONSTRUCTION §4 due observation paragraph; CONSTRUCTION §3 factory ABI; CONSTRUCTION §4.2 due action union and table; 06 actual owner-publication hook; server dispatch-types.ts. |
| Shared writer/compatibility | Publication and due row owner; no native transport. |
| Outcome | Authentic historical replay, owner atomic publication and bounded reconciliation. |

Source and downstream proof are distinct: Compile full package and pure tests at T03. Actual A5 provenance, current disclosure, rollback/lost commit, recovery and due counters at 15/16. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
