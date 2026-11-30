# D08-E1-03 | source and ownership map (draft)

Inspected main `f80dfad7a51e9e980a70285a67562436346c843e`. Existing source anchors below are known from repository census/selected source inspection or predecessor planned postcondition. New paths are proposed, not claimed present. Exact refined symbols, caller mappings and test anchors: [API-CONSTRUCTION.md §§A4](../API-CONSTRUCTION.md). Final task-paper audit remains planner-owned before readiness.

| Anchor | Role |
| --- | --- |
| `apps/api/src/application/fixtures/contract.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/application/http/receive.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/application/http/request-lane.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/application/http/response.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/application/http/route-policy.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/application/identity/player.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/foundation/http/transport.ts` | Existing owner or contrast fixture; refresh exact affected symbol and call sites before dispatch. |
| `apps/api/test/web-v1-composition.test.mjs` | Existing owner or contrast fixture; refresh exact affected symbol and call sites before dispatch. |

Outcome: Exact per-request receiver/permit/settlement chain. Canonical owner routes in [construction](../CONSTRUCTION.md). No alternate authority, live permission or new product semantics.
