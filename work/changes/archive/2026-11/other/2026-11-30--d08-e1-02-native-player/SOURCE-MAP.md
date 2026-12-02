# D08-E1-02 | source and ownership map

Inspected main `2fe07fa06fdfd49fb887622329429d2e6867107b`. Existing source anchors below are known from repository census/selected source inspection or predecessor planned postcondition. New paths are proposed, not claimed present. Exact refined symbols, caller mappings and test anchors: [API-CONSTRUCTION.md §§A3](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/API-CONSTRUCTION.md). Source and interface anchors are frozen for independent readiness; no execution yet.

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

Outcome: Shared native proof extraction and fail-closed runtime binding. Canonical owner routes in [construction](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CONSTRUCTION.md). No alternate authority, live permission or new product semantics.
