# ST-E1-04 | source map

Verified remote main `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. [Shared actual source inventory](../../../../open/storyteller-mission/SOURCE-MAP.md) · [Exact construction contract](../../../../open/storyteller-mission/CONSTRUCTION.md). Existing source anchors are actual; new names below are selected destinations. No caller/legacy source edits, DB/migration, runtime resource or package dependency changes. M01 source census reconciled in [shared source map](../../../../open/storyteller-mission/SOURCE-MAP.md#m01--pre-freeze-census-reconciled); actual compiled compatibility remains ST-A9 NOT RUN.

| Card | Required source/contract anchors | Exact write owner |
| --- | --- | --- |
| T01 | [../CONSTRUCTION.md](../../../../open/storyteller-mission/CONSTRUCTION.md) §§1.2.1–1.2.2 I1–I2,4 terminal paragraph; [packages/storyteller/NARRATIVE-MISSIONS.md](../../../../../../packages/storyteller/NARRATIVE-MISSIONS.md) §5; `packages/storyteller/src/narrative-v1/contracts.ts`; `packages/storyteller/src/narrative-v1/capture.ts`. | `packages/storyteller/src/narrative-v1/terminal.ts` |
| T02 | [../CONSTRUCTION.md](../../../../open/storyteller-mission/CONSTRUCTION.md) §§1.2.2 I3–I5,4 observations paragraph; `packages/storyteller/src/narrative-v1/projections.ts`; `packages/storyteller/src/narrative-v1/prepare.ts`; [packages/storyteller/NARRATIVE-V1.md](../../../../../../packages/storyteller/NARRATIVE-V1.md) §4; `packages/storyteller/src/narrative-v1/terminal.ts`. | `packages/storyteller/src/narrative-v1/observations.ts` |
| T03 | [../CONSTRUCTION.md](../../../../open/storyteller-mission/CONSTRUCTION.md) §§1.2.2 I1–I5,4; [../PROOF.md](../../../../open/storyteller-mission/PROOF.md) §3 (04 T03), A5/A6/A8; `packages/storyteller/src/narrative-v1/terminal.ts`; `packages/storyteller/src/narrative-v1/observations.ts`; `packages/storyteller/test/narrative-v1-fixtures.ts`. | `packages/storyteller/test/narrative-v1-terminal.test.ts` |

Predecessors: 01/03: exact schemas, original preparation/registry helper and shared test fixture joined. No source dependency on unbuilt D02, D03, D04 or D06. Preserve all earlier public exports.
