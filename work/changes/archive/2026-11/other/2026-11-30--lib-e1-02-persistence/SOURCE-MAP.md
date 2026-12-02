# LIB-E1-02 | source map

Verified remote main `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`; local checkout and in-flight worktrees unobserved. New D02 source; baseline workspace README only. New functions/paths named in cards are selected destinations, not claimed existing symbols. [Shared actual source inventory](../../../../open/library-and-workbench/SOURCE-MAP.md) · [Construction decisions](../../../../open/library-and-workbench/CONSTRUCTION.md).

| Card | Actual predecessor source / exact selected contract anchors | Destination ownership |
| --- | --- | --- |
| T01 | SCHEMA §2,2.1; SCHEMA §3; CONSTRUCTION §2; tools/db-migrations/src/registry/story.ts. Required corrected contract: SCHEMA §2.2; CONSTRUCTION §2. | `packages/domain/library/src/persistence/schema.ts`; `packages/domain/library/src/persistence/index.ts` |
| T02 | SCHEMA §§2,4,5,6; CONSTRUCTION §§2–3; CONTRACT §§4–5. Required corrected contract: SCHEMA §§2.2,4.1. | `packages/domain/library/src/persistence/schema.ts`; `packages/domain/library/src/persistence/index.ts` |
| T03 | tools/db-migrations/src/registry/index.ts; tools/db-migrations/src/registry/story.ts; tools/db-migrations/test/schema-registry-identity.test.ts::assertRegistry,partitions; tools/db-migrations/package.json; CONSTRUCTION §2. Required corrected contract: SCHEMA §2.2; tools/db-migrations/src/canonical-snapshot.ts::canonicalSnapshotDigest. | `tools/db-migrations/src/registry/library.ts`; `tools/db-migrations/src/registry/index.ts`; `tools/db-migrations/package.json`; `tools/db-migrations/test/schema-registry-identity.test.ts`; `pnpm-lock.yaml` |
| T04 | tools/db-migrations/README.md; tools/db-migrations/package.json; packages/domain/library/src/persistence/schema.ts; tools/db-migrations/test/schema-registry-identity.test.ts; CONSTRUCTION §2. Required corrected contract: SCHEMA §2.2; CONSTRUCTION §1.1. | `packages/db/migrations/ (new SQL and matching new terminal snapshot; _journal.json suffix only)` |

Predecessors: LIB-E1-01. Preserve all legacy app imports, schema history and authority; no production consumer activated. On shared manifest/registry/migration/telemetry drift refresh exact current owner before edit; unsafe drift stops affected scope. No executor redesign.
