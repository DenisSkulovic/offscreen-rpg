# LIB-E1-06 | source map

Verified remote main `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`; local checkout and in-flight worktrees unobserved. New D02 source; baseline workspace README only. New functions/paths named in cards are selected destinations, not claimed existing symbols. [Shared actual source inventory](../../../../open/library-and-workbench/SOURCE-MAP.md) · [Construction decisions](../../../../open/library-and-workbench/CONSTRUCTION.md).

| Card | Actual predecessor source / exact selected contract anchors | Destination ownership |
| --- | --- | --- |
| T01 | SCHEMA §3; SCHEMA §2; CONTRACT §3; packages/domain/library/src/persistence/schema.ts. Required corrected contract: CONTRACT §5.1; SCHEMA §2.2. | `packages/domain/library/src/internal/selection.ts`; `packages/domain/library/src/server/navigation.ts` |
| T02 | CONTRACT §§3,5; SCHEMA §3; packages/domain/library/src/internal/namespace.ts; packages/foundation/document-versioning/src/document-versioning.ts::read,compare. Required corrected contract: CONTRACT §5.1; CONSTRUCTION §§3.1,5.2. | `packages/domain/library/src/server/navigation.ts`; `packages/domain/library/src/server/access.ts` |
| T03 | CONTRACT §3 private operand; CONTRACT §4; SCHEMA §§2–3; packages/domain/library/src/internal/selection.ts. Required corrected contract: CONTRACT §5.1; CONSTRUCTION §1.1. | `packages/domain/library/src/server/navigation.ts`; `packages/domain/library/src/server/access.ts` |
| T04 | packages/domain/library/src/server/navigation.ts; packages/domain/library/src/internal/selection.ts; SCHEMA §3; PROOF LIB-A2. Required corrected contract: PROOF §3.2; CONTRACT §5.1. | `packages/domain/library/test/navigation.test.mjs` |

Predecessors: LIB-E1-03, LIB-E1-05. Preserve all legacy app imports, schema history and authority; no production consumer activated. On shared manifest/registry/migration/telemetry drift refresh exact current owner before edit; unsafe drift stops affected scope. No executor redesign.
