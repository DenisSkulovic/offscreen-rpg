# LIB-E1-03 | source map

Verified remote main `32ee651bc613bbf97fcad23a767c288d614f74cc`; local checkout and in-flight worktrees unobserved. New D02 source; baseline workspace README only. New functions/paths named in cards are selected destinations, not claimed existing symbols. [Shared actual source inventory](../SOURCE-MAP.md) · [Construction decisions](../CONSTRUCTION.md).

| Card | Actual predecessor source / exact selected contract anchors | Destination ownership |
| --- | --- | --- |
| T01 | CONTRACT §5; SCHEMA §5; CONSTRUCTION §2; packages/db/src/database.ts::transaction; packages/db/src/telemetry/types.ts::resolveRegisteredOperationName | `packages/domain/library/src/server/access.ts`; `packages/domain/library/src/server/index.ts`; `packages/domain/library/src/internal/transaction.ts`; `packages/db/src/telemetry/types.ts`; `packages/db/test/database-telemetry.test.ts` |
| T02 | SCHEMA §6; SCHEMA §2; CONSTRUCTION §3; PROOF LIB-A6 | `packages/domain/library/src/internal/capacity.ts`; `packages/domain/library/test/capacity.test.mjs` |
| T03 | SCHEMA §2 namespace binding; CONTRACT §4; packages/object-storage/src/s3-object-storage.ts::S3ObjectStorage; packages/foundation/document-versioning/src/document-versioning.ts::DocumentVersioning; CONSTRUCTION §3 | `packages/domain/library/src/internal/namespace.ts`; `packages/domain/library/test/namespace.test.mjs` |
| T04 | SCHEMA §5.1; CONTRACT §§4–5; CONSTRUCTION §3; packages/foundation/document-versioning/CONTRACT.md §4.3; PROOF LIB-A3/A4 | `packages/domain/library/src/internal/effects.ts`; `packages/domain/library/test/effects.test.mjs` |

Predecessors: LIB-E1-01, LIB-E1-02. Preserve all legacy app imports, schema history and authority; no production consumer activated. On shared manifest/registry/migration/telemetry drift refresh exact current owner before edit; unsafe drift stops affected scope. No executor redesign.
