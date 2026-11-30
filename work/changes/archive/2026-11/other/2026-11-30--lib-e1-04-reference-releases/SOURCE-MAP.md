# LIB-E1-04 | source map

Verified implementation baseline `5da8aa5effbf6300b89d554a13b5303d9b5aa82b`. Source accepted at `c679df9921dc0b18afb95676d2f5fc0cc4eccb90`. [Shared actual source inventory](../../../../open/library-and-workbench/SOURCE-MAP.md) · [Construction decisions](../../../../open/library-and-workbench/CONSTRUCTION.md).

| Card | Actual predecessor source / exact selected contract anchors | Destination ownership |
| --- | --- | --- |
| T01 | CONTRACT §§2,5; SCHEMA §§2,4,5.2 reference; CONSTRUCTION §§2–3; packages/domain/library/src/internal/capacity.ts. Required corrected contract: SCHEMA §§2.2,4.1; CONTRACT §5.1. | `packages/domain/library/src/server/reference-releases.ts` |
| T02 | SCHEMA §5.1–5.2 reference; packages/domain/library/src/internal/effects.ts; packages/domain/library/src/internal/namespace.ts; SCHEMA §4; CONSTRUCTION §3. Required corrected contract: CONTRACT §5.1; SCHEMA §4.1; CONSTRUCTION §3.1. | `packages/domain/library/src/server/reference-releases.ts` |
| T03 | CONTRACT §5; SCHEMA §§2,5.2 reference; CONSTRUCTION §2; packages/domain/library/src/persistence/schema.ts. Required corrected contract: CONTRACT §5.1; CONSTRUCTION §1.1. | `packages/domain/library/src/server/reference-releases.ts` |
| T04 | packages/domain/library/src/server/reference-releases.ts; SCHEMA §5.2 reference; PROOF LIB-A3/A6; CONSTRUCTION §3. Required corrected contract: PROOF §§3.1–3.2; CONTRACT §5.1; SCHEMA §4.1. | `packages/domain/library/test/reference-contract.test.mjs` |

Predecessors: LIB-E1-03. Preserve all legacy app imports, schema history and authority; no production consumer activated. On shared manifest/registry/migration/telemetry drift refresh exact current owner before edit; unsafe drift stops affected scope. No executor redesign.
