# ST-E1-02 | source map

Verified remote main `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. [Shared actual source inventory](../../../../../designs/archive/storyteller-mission/implementation-record/SOURCE-MAP.md) · [Exact construction contract](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md). Existing source anchors are actual; new names below are selected destinations. No caller/legacy source edits, DB/migration, runtime resource or package dependency changes. M01 source census reconciled in [shared source map](../../../../../designs/archive/storyteller-mission/implementation-record/SOURCE-MAP.md#m01--pre-freeze-census-reconciled); actual compiled compatibility remains ST-A9 NOT RUN.

| Card | Required source/contract anchors | Exact write owner |
| --- | --- | --- |
| T01 | [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.1–1.2.2 L1,2; [packages/storyteller/NARRATIVE-CONTENT.md](../../../../../../packages/storyteller/NARRATIVE-CONTENT.md) §§2–4; [packages/storyteller/NARRATIVE-MISSIONS.md](../../../../../../packages/storyteller/NARRATIVE-MISSIONS.md) §1; `packages/storyteller/src/narrative-v1/capture.ts`; [packages/storyteller/NARRATIVE-V1.md](../../../../../../packages/storyteller/NARRATIVE-V1.md) §3. | `packages/storyteller/src/narrative-v1/content.ts` |
| T02 | [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §§1.2.2 L1,2; [../PROOF.md](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md) §3 (02 T02); `packages/storyteller/src/narrative-v1/content.ts`; `packages/storyteller/test/storyteller.test.ts`. | `packages/storyteller/test/narrative-v1-content.test.ts` |

Predecessors: 01: strict ReleasePin/Asset DTOs and scalar/codec helpers joined. No source dependency on unbuilt D02, D03, D04 or D06. Preserve all earlier public exports.
