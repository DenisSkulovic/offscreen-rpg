# LIB-E1-10 | source map

Verified remote main `20d9adcc20c2c0755ff39b57a5ced09b4a6280b4`; local checkout and in-flight worktrees unobserved. New D02 source; baseline workspace README only. New functions/paths named in cards are selected destinations, not claimed existing symbols. [Shared actual source inventory](../../../../open/library-and-workbench/SOURCE-MAP.md) · [Construction decisions](../../../../open/library-and-workbench/CONSTRUCTION.md).

| Card | Actual predecessor source / exact selected contract anchors | Destination ownership |
| --- | --- | --- |
| T01 | PROOF §1; CONSTRUCTION §§1,5; packages/domain/library/src/persistence/schema.ts; packages/db/test/database.integration.ts. Required corrected contract: PROOF §1.1; CONSTRUCTION §1.1; SCHEMA §2.2. | `packages/domain/library/test/fixtures/schema.ts`; `packages/domain/library/test/tsconfig.json`; `packages/domain/library/package.json`; `pnpm-lock.yaml` |
| T02 | PROOF §1; CONTRACT §5 AuthorityPort; packages/domain/library/src/server/publication.ts; CONSTRUCTION §§2–3. Required corrected contract: PROOF §1.1; CONTRACT §5.1; SCHEMA §4.1. | `packages/domain/library/test/fixtures/authority.ts`; `packages/domain/library/test/fixtures/admission.ts` |
| T03 | PROOF §1; CONTRACT §§4–5; SCHEMA §4; packages/domain/library/src/server/identity-codec.ts; CONSTRUCTION §3. Required corrected contract: PROOF §§1.1,3.1; CONTRACT §5.1. | `packages/domain/library/test/fixtures/authority.ts`; `packages/domain/library/test/fixtures/mission.ts` |
| T04 | PROOF §1; CONTRACT §6; packages/domain/library/src/server/publication.ts; packages/domain/library/src/server/index.ts; CONSTRUCTION §5. Required corrected contract: CONTRACT §5.1; CONSTRUCTION §§1.1,5.2; PROOF §1.1. | `packages/domain/library/test/fixtures/authority.ts`; `packages/domain/library/test/fixtures/publication.ts`; `packages/domain/library/test/fixtures/composition.ts`; `packages/domain/library/test/fixtures/fault-controller.ts` |

Predecessors: LIB-E1-03, LIB-E1-05, LIB-E1-06, LIB-E1-07, LIB-E1-08, LIB-E1-09. Preserve all legacy app imports, schema history and authority; no production consumer activated. On shared manifest/registry/migration/telemetry drift refresh exact current owner before edit; unsafe drift stops affected scope. No executor redesign.
