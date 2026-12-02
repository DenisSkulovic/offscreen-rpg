# D08-E1-10 | source and ownership map

Inspected main `2fe07fa06fdfd49fb887622329429d2e6867107b`. Existing source anchors below are known from repository census/selected source inspection or predecessor planned postcondition. New paths are proposed, not claimed present. Exact refined symbols, caller mappings and test anchors: [SLOT-CONSTRUCTION.md §§S4](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/SLOT-CONSTRUCTION.md). Source and interface anchors are frozen for independent readiness; no execution yet.

| Anchor | Role |
| --- | --- |
| `tools/dev-environments/src/application/d08-zero-barrier.mjs` | This/predecessor planned source or test; verify assigned postcondition. |
| `tools/dev-environments/src/application/dev-lifecycle.mjs` | This/predecessor planned source or test; verify assigned postcondition. |
| `tools/dev-environments/src/domain/d08-fixture.mjs` | Existing owner or contrast fixture; refresh exact affected symbol and call sites before dispatch. |
| `tools/dev-environments/src/domain/dev-environment-session.mjs` | This/predecessor planned source or test; verify assigned postcondition. |
| `tools/dev-environments/src/rendering/dev-slot-app-graph.mjs` | This/predecessor planned source or test; verify assigned postcondition. |
| `tools/dev-environments/test/dev-environment-session.test.mjs` | Existing owner or contrast fixture; refresh exact affected symbol and call sites before dispatch. |
| `tools/dev-environments/test/dev-v2-cli-startup.test.mjs` | Existing owner or contrast fixture; refresh exact affected symbol and call sites before dispatch. |

| `tools/dev-environments/src/application/d08-ready.mjs` | New same-launch observer, exact Pod receipts S4a. |
| `tools/dev-environments/src/application/dev-status.mjs` | Existing collectWebDevServerReadiness/parseRemoteRuntimeObservation/readinessFromRemoteObservation; add exact Pod option only. |
| `tools/dev-environments/src/cli/dev-tilt.mjs` | Existing runDevSelectedStatusCli; D08 selected phase + actual readiness. |
| `tools/dev-environments/runtime/status.mjs` | Existing exact Pod compiled entry receipt; read only. |

Outcome: Existing DER launch/park/recovery integrates positive enable and revoke. Canonical owner routes in [construction](../../../../../designs/archive/authenticated-api-web-integration/implementation-record/CONSTRUCTION.md). No alternate authority, live permission or new product semantics.
