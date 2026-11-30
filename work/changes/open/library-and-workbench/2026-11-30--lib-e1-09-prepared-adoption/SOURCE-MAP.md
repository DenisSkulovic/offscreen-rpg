# LIB-E1-09 | source map

Verified remote main `32ee651bc613bbf97fcad23a767c288d614f74cc`; local checkout and in-flight worktrees unobserved. New D02 source; baseline workspace README only. New functions/paths named in cards are selected destinations, not claimed existing symbols. [Shared actual source inventory](../SOURCE-MAP.md) · [Construction decisions](../CONSTRUCTION.md).

| Card | Actual predecessor source / exact selected contract anchors | Destination ownership |
| --- | --- | --- |
| T01 | CONTRACT §§5–6; SCHEMA §§4,5.2 publication; CONSTRUCTION §4; packages/domain/library/src/internal/evidence.ts | `packages/domain/library/src/server/publication.ts` |
| T02 | CONTRACT §§5–6; SCHEMA §§2,5.2 publication; packages/domain/library/src/persistence/schema.ts; CONSTRUCTION §4 | `packages/domain/library/src/server/publication.ts`; `packages/domain/library/src/server/index.ts` |
| T03 | packages/domain/library/src/server/publication.ts; SCHEMA §4; PROOF LIB-A5; CONSTRUCTION §4 | `packages/domain/library/test/adoption-contract.test.mjs` |

Predecessors: LIB-E1-05, LIB-E1-07, LIB-E1-08. Preserve all legacy app imports, schema history and authority; no production consumer activated. On shared manifest/registry/migration/telemetry drift refresh exact current owner before edit; unsafe drift stops affected scope. No executor redesign.
