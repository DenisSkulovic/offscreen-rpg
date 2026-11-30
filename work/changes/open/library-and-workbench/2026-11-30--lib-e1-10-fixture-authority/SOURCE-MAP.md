# LIB-E1-10 | source map

Verified remote main `32ee651bc613bbf97fcad23a767c288d614f74cc`; local checkout and in-flight worktrees unobserved. New D02 source; baseline workspace README only. New functions/paths named in cards are selected destinations, not claimed existing symbols. [Shared actual source inventory](../SOURCE-MAP.md) · [Construction decisions](../CONSTRUCTION.md).

| Card | Actual predecessor source / exact selected contract anchors | Destination ownership |
| --- | --- | --- |
| T01 | PROOF §1; CONSTRUCTION §§1,5; packages/domain/library/src/persistence/schema.ts; packages/db/test/database.integration.ts | `packages/domain/library/test/fixtures/schema.ts`; `packages/domain/library/test/tsconfig.json`; `packages/domain/library/package.json`; `pnpm-lock.yaml` |
| T02 | PROOF §1; CONTRACT §5 AuthorityPort; packages/domain/library/src/server/publication.ts; CONSTRUCTION §§2–3 | `packages/domain/library/test/fixtures/authority.ts`; `packages/domain/library/test/fixtures/admission.ts` |
| T03 | PROOF §1; CONTRACT §§4–5; SCHEMA §4; packages/domain/library/src/server/identity-codec.ts; CONSTRUCTION §3 | `packages/domain/library/test/fixtures/authority.ts`; `packages/domain/library/test/fixtures/mission.ts` |
| T04 | PROOF §1; CONTRACT §6; packages/domain/library/src/server/publication.ts; packages/domain/library/src/server/index.ts; CONSTRUCTION §5 | `packages/domain/library/test/fixtures/authority.ts`; `packages/domain/library/test/fixtures/publication.ts`; `packages/domain/library/test/fixtures/composition.ts` |

Predecessors: LIB-E1-03, LIB-E1-05, LIB-E1-06, LIB-E1-07, LIB-E1-08, LIB-E1-09. Preserve all legacy app imports, schema history and authority; no production consumer activated. On shared manifest/registry/migration/telemetry drift refresh exact current owner before edit; unsafe drift stops affected scope. No executor redesign.
