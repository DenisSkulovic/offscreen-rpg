# D08-E1-04 | source and ownership map (draft)

Inspected main `c8820f03cc2f787932faf0f8cec1ee6c07b41427`. Existing source anchors below are known from repository census/selected source inspection or predecessor planned postcondition. New paths are proposed, not claimed present. Full exact symbol/caller/ABI and test-fixture paper execution remains planner-owned before readiness.

| Anchor | Role |
| --- | --- |
| `apps/api/src/app.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/application/http/request-lane.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/application/http/route-policy.ts` | Existing owner or contrast fixture; refresh exact affected symbol and call sites before dispatch. |
| `apps/api/src/application/module.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/bootstrap/api-providers.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/bootstrap/startup-custody.ts` | Existing owner or contrast fixture; refresh exact affected symbol and call sites before dispatch. |
| `apps/api/src/main.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/test/web-v1-composition.test.mjs` | Existing owner or contrast fixture; refresh exact affected symbol and call sites before dispatch. |

Outcome: Explicit module and existing host shutdown ownership. Canonical owner routes in [construction](../CONSTRUCTION.md). No alternate authority, live permission or new product semantics.
