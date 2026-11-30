# ST-E1-03 | source map

Verified remote main `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. [Shared actual source inventory](../SOURCE-MAP.md) · [Exact construction contract](../CONSTRUCTION.md). Existing source anchors are actual; new names below are selected destinations. No caller/legacy source edits, DB/migration, runtime resource or package dependency changes. M01 source census reconciled in [shared source map](../SOURCE-MAP.md#m01--pre-freeze-census-reconciled); actual compiled compatibility remains ST-A9 NOT RUN.

| Card | Required source/contract anchors | Exact write owner |
| --- | --- | --- |
| T01 | [../CONSTRUCTION.md](../CONSTRUCTION.md) §§1.2.1 projection row,3 projection paragraph; [packages/storyteller/NARRATIVE-V1.md](../../../../../packages/storyteller/NARRATIVE-V1.md) §3; `packages/storyteller/src/narrative-v1/contracts.ts`; `packages/storyteller/src/narrative-v1/commitments.ts`. | `packages/storyteller/src/narrative-v1/projections.ts` |
| T02 | [../CONSTRUCTION.md](../CONSTRUCTION.md) §§1.2.2 P0–P4,3; [packages/storyteller/NARRATIVE-V1.md](../../../../../packages/storyteller/NARRATIVE-V1.md) §§2–3; `packages/storyteller/src/narrative-v1/content.ts`; `packages/storyteller/src/narrative-v1/projections.ts`; `packages/storyteller/src/narrative-v1/capture.ts`. | `packages/storyteller/src/narrative-v1/prepare.ts` |
| T03 | [../CONSTRUCTION.md](../CONSTRUCTION.md) §§1.1,1.2.2 P0–P4,3; [../PROOF.md](../PROOF.md) §3 (03 T03), A1–A4/A8; `packages/storyteller/src/narrative-v1/prepare.ts`; [frozen specimen](https://github.com/DenisSkulovic/offscreen-rpg/blob/37eb5d7a5dc8170a297913686c510122262cee92/work/designs/open/storyteller-mission/component-specimen.mjs) lines 40–106,156–179,203–216,228–230. | `packages/storyteller/test/narrative-v1-fixtures.ts`, `packages/storyteller/test/narrative-v1-prepare.test.ts` |

Predecessors: 01/02: local schemas, bounded snapshot/codec and exact release/instructionRows joined. No source dependency on unbuilt D02, D03, D04 or D06. Preserve all earlier public exports.
