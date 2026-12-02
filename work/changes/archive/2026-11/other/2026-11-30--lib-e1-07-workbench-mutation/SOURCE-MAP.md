# LIB-E1-07 | source map

Verified remote main `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`; local checkout and in-flight worktrees unobserved. New D02 source; baseline workspace README only. New functions/paths named in cards are selected destinations, not claimed existing symbols. [Shared actual source inventory](../../../../open/library-and-workbench/SOURCE-MAP.md) · [Construction decisions](../../../../open/library-and-workbench/CONSTRUCTION.md).

| Card | Actual predecessor source / exact selected contract anchors | Destination ownership |
| --- | --- | --- |
| T01 | CONTRACT §4; CONTRACT §5 EligibleBinding; SCHEMA §5.2 mutation reserve; CONSTRUCTION §§2–3; packages/domain/library/src/server/identity-codec.ts. Required corrected contract: CONTRACT §5.1; SCHEMA §§2.2,4.1. | `packages/domain/library/src/server/workbench.ts` |
| T02 | CONTRACT §5 Consultation; CONTRACT §4; SCHEMA §§4,5.1–5.2; packages/domain/library/src/server/navigation.ts; packages/domain/library/src/internal/effects.ts. Required corrected contract: CONTRACT §5.1; CONSTRUCTION §§3.1,5.2. | `packages/domain/library/src/server/workbench.ts`; `packages/domain/library/src/internal/evidence.ts` |
| T03 | CONTRACT §§3–5; SCHEMA §§5.1–5.2,6; CONSTRUCTION §3; packages/domain/library/src/server/access.ts. Required corrected contract: CONTRACT §5.1; SCHEMA §4.1. | `packages/domain/library/src/server/workbench.ts` |
| T04 | packages/domain/library/src/server/workbench.ts; packages/domain/library/src/internal/evidence.ts; CONTRACT §4; PROOF LIB-A4. Required corrected contract: PROOF §§3.1–3.2; CONTRACT §5.1. | `packages/domain/library/test/workbench-contract.test.mjs` |

Predecessors: LIB-E1-03, LIB-E1-05, LIB-E1-06. Preserve all legacy app imports, schema history and authority; no production consumer activated. On shared manifest/registry/migration/telemetry drift refresh exact current owner before edit; unsafe drift stops affected scope. No executor redesign.
