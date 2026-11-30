# D08-E1-02 | source and ownership map (draft)

Inspected main `f80dfad7a51e9e980a70285a67562436346c843e`. Existing source anchors below are known from repository census/selected source inspection or predecessor planned postcondition. New paths are proposed, not claimed present. Exact refined symbols, caller mappings and test anchors: [API-CONSTRUCTION.md §§A3](../API-CONSTRUCTION.md). Final task-paper audit remains planner-owned before readiness.

| Anchor | Role |
| --- | --- |
| `apps/api/src/application/config.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/application/identity/player.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/modules/auth/auth.ts` | Existing owner or contrast fixture; refresh exact affected symbol and call sites before dispatch. |
| `apps/api/src/modules/auth/config.ts` | Existing owner or contrast fixture; refresh exact affected symbol and call sites before dispatch. |
| `apps/api/src/modules/auth/identity.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/modules/auth/native-player-proof.ts` | This/predecessor planned source or test; verify assigned postcondition. |
| `apps/api/src/modules/auth/web-owner-tag.ts` | Existing owner or contrast fixture; refresh exact affected symbol and call sites before dispatch. |
| `apps/api/test/web-v1-player-admission.test.mjs` | Existing owner or contrast fixture; refresh exact affected symbol and call sites before dispatch. |

Outcome: Shared native proof extraction and fail-closed runtime binding. Canonical owner routes in [construction](../CONSTRUCTION.md). No alternate authority, live permission or new product semantics.
