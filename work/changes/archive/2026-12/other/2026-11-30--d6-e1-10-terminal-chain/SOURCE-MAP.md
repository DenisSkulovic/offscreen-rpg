# D6-E1-10 | source and dependency map

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Actual source observations and pinned dependencies: [shared source map](../../../../open/durable-story-execution/SOURCE-MAP.md). Ratified architecture `46ced04f1a68f4238a55e8223a0a68fdb48d0e38`. New files named below are planned, not asserted present at baseline. Dependencies: D6-E1-09; verify joined source before dispatch. No direct source dependency on real D04/D02/D05/D03.

| Role | Path / selected ownership |
|---|---|
| New/changed source | `packages/domain/story-execution/src/server/delivery.ts` |
| Applicable actual or predecessor anchors | CONTRACT §2 Terminal/Observations/Delivery; CONTRACT §4 actual returned observation refs; SCHEMA §3 step5 terminal; CONSTRUCTION §3 DeliveryRef; CONTRACT §2 Body/Seal/Result; SCHEMA §3 step5 last sentences; CONSTRUCTION §3 BodyRef/SealRef/ResultRef; CONTRACT §3 seal port; CONSTRUCTION §§2.1–2.2 terminal classification and exact phase replay; 09 invocation custody. |
| Shared writer/compatibility | Delivery writer; no publication side effect. |
| Outcome | Freeze actual observed delivery and build immutable body/seal/result chain. |

Source and downstream proof are distinct: Source-only; A4/A5 actual chain, pending/non-success and rollback tests 15. Preserve exact accepted contract and existing legacy/synthetic paths. No arbitrary search, migration reset or native mutation in source construction. Refer to TASKS for bounded edit and negative.
