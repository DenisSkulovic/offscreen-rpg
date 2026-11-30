# LIB-E1-01 | source map

Verified remote main `32ee651bc613bbf97fcad23a767c288d614f74cc`; local checkout and in-flight worktrees unobserved. New D02 source; baseline workspace README only. New functions/paths named in cards are selected destinations, not claimed existing symbols. [Shared actual source inventory](../SOURCE-MAP.md) · [Construction decisions](../CONSTRUCTION.md).

| Card | Actual predecessor source / exact selected contract anchors | Destination ownership |
| --- | --- | --- |
| T01 | packages/foundation/document-versioning/package.json; packages/foundation/document-versioning/tsconfig.json; pnpm-workspace.yaml; CONTRACT §1; CONSTRUCTION §1 | `packages/domain/library/package.json`; `packages/domain/library/tsconfig.json`; `packages/domain/library/src/contracts/index.ts`; `packages/domain/library/src/server/index.ts`; `packages/domain/library/src/persistence/index.ts`; `pnpm-lock.yaml` |
| T02 | CONTRACT §§2–3; SCHEMA §§3–4,6; packages/foundation/document-versioning/src/model.ts::RevisionRef,Content; CONSTRUCTION §1 | `packages/domain/library/src/contracts/identity.ts`; `packages/domain/library/src/contracts/knowledge.ts`; `packages/domain/library/src/contracts/index.ts` |
| T03 | CONTRACT §§4–5; SCHEMA §4; SCHEMA §6; CONSTRUCTION §1 | `packages/domain/library/src/contracts/workbench.ts`; `packages/domain/library/src/contracts/index.ts`; `packages/domain/library/src/server/identity-codec.ts`; `packages/domain/library/src/server/index.ts` |
| T04 | packages/domain/library/src/contracts/index.ts; packages/domain/library/src/server/identity-codec.ts; SCHEMA §4; PROOF LIB-A1 | `packages/domain/library/test/contracts.test.mjs`; `packages/domain/library/test/commitments.test.mjs`; `packages/domain/library/test/export-closure.test.mjs`; `packages/domain/library/src/server/compatibility-types.ts` |

Predecessors: none. Preserve all legacy app imports, schema history and authority; no production consumer activated. On shared manifest/registry/migration/telemetry drift refresh exact current owner before edit; unsafe drift stops affected scope. No executor redesign.
