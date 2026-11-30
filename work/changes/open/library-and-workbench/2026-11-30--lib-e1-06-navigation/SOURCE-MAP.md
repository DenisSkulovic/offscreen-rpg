# LIB-E1-06 | source map

Verified remote main `32ee651bc613bbf97fcad23a767c288d614f74cc`; local checkout and in-flight worktrees unobserved. New D02 source; baseline workspace README only. New functions/paths named in cards are selected destinations, not claimed existing symbols. [Shared actual source inventory](../SOURCE-MAP.md) · [Construction decisions](../CONSTRUCTION.md).

| Card | Actual predecessor source / exact selected contract anchors | Destination ownership |
| --- | --- | --- |
| T01 | SCHEMA §3; SCHEMA §2; CONTRACT §3; packages/domain/library/src/persistence/schema.ts | `packages/domain/library/src/internal/selection.ts`; `packages/domain/library/src/server/navigation.ts` |
| T02 | CONTRACT §§3,5; SCHEMA §3; packages/domain/library/src/internal/namespace.ts; packages/foundation/document-versioning/src/document-versioning.ts::read,compare | `packages/domain/library/src/server/navigation.ts`; `packages/domain/library/src/server/access.ts` |
| T03 | CONTRACT §3 private operand; CONTRACT §4; SCHEMA §§2–3; packages/domain/library/src/internal/selection.ts | `packages/domain/library/src/server/navigation.ts`; `packages/domain/library/src/server/access.ts`; `packages/domain/library/src/server/index.ts` |
| T04 | packages/domain/library/src/server/navigation.ts; packages/domain/library/src/internal/selection.ts; SCHEMA §3; PROOF LIB-A2 | `packages/domain/library/test/navigation.test.mjs` |

Predecessors: LIB-E1-03, LIB-E1-05. Preserve all legacy app imports, schema history and authority; no production consumer activated. On shared manifest/registry/migration/telemetry drift refresh exact current owner before edit; unsafe drift stops affected scope. No executor redesign.
