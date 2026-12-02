# D08-E1-04 | source and ownership map

Inspected main `2fe07fa06fdfd49fb887622329429d2e6867107b`. Existing source anchors below are known from repository census/selected source inspection or predecessor planned postcondition. New paths are proposed, not claimed present. Exact refined symbols, caller mappings and test anchors: [API-CONSTRUCTION.md §§A5](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md). Source and interface anchors are frozen for independent readiness; no execution yet.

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

Outcome: Explicit module and existing host shutdown ownership. Canonical owner routes in [construction](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CONSTRUCTION.md). No alternate authority, live permission or new product semantics.
