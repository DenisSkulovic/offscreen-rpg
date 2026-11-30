# ST-E1-06 | source map

Verified remote main `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. [Shared actual source inventory](../../../../../designs/archive/storyteller-mission/implementation-record/SOURCE-MAP.md) · [Exact construction contract](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md). Existing source anchors are actual; new names below are selected destinations. No caller/legacy source edits, DB/migration, runtime resource or package dependency changes. M01 source census reconciled in [shared source map](../../../../../designs/archive/storyteller-mission/implementation-record/SOURCE-MAP.md#m01--pre-freeze-census-reconciled); actual compiled compatibility remains ST-A9 NOT RUN.

| Card | Required source/contract anchors | Exact write owner |
| --- | --- | --- |
| T01 | [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §6; `packages/storyteller/package.json`; `packages/storyteller/tsconfig.json`; `packages/storyteller/src/narrative-v1/prepare.ts`; `packages/storyteller/src/narrative-v1/interpret.ts`. | `packages/storyteller/src/narrative-v1/index.ts`, `packages/storyteller/package.json` |
| T02 | [../CONSTRUCTION.md](../../../../../designs/archive/storyteller-mission/implementation-record/CONSTRUCTION.md) §6; [../PROOF.md](../../../../../designs/archive/storyteller-mission/implementation-record/PROOF.md) §§3 (06 T02),4; `packages/storyteller/package.json`; `packages/storyteller/src/narrative-v1/index.ts`; `packages/storyteller/test/storyteller.test.ts`. | `packages/storyteller/test/narrative-v1-export.test.ts` |

Predecessors: Change entry/T01: 01–05 exact modules/tests joined, no public export or index yet, receipts intact. T02: T01 complete in same worktree, exactly the selected new subpath/index now present, all old exports/deps/lock unchanged; no self-join. No source dependency on unbuilt D02, D03, D04 or D06. Preserve all earlier public exports.
