# ST-E1-06 | source map

Verified remote main `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. [Shared actual source inventory](../SOURCE-MAP.md) · [Exact construction contract](../CONSTRUCTION.md). Existing source anchors are actual; new names below are selected destinations. No caller/legacy source edits, DB/migration, runtime resource or package dependency changes. M01 exact full-checkout source census remains planner-held before freeze.

| Card | Required source/contract anchors | Exact write owner |
| --- | --- | --- |
| T01 | [../CONSTRUCTION.md](../CONSTRUCTION.md) §6; `packages/storyteller/package.json`; `packages/storyteller/tsconfig.json`; `packages/storyteller/src/narrative-v1/prepare.ts`; `packages/storyteller/src/narrative-v1/interpret.ts` | `packages/storyteller/src/narrative-v1/index.ts`, `packages/storyteller/package.json` |
| T02 | [../CONSTRUCTION.md](../CONSTRUCTION.md) §6; [../PROOF.md](../PROOF.md) §4; `packages/storyteller/package.json`; `packages/storyteller/src/narrative-v1/index.ts`; `packages/storyteller/test/storyteller.test.ts` | `packages/storyteller/test/narrative-v1-export.test.ts` |

Predecessors: 01–05: all exact new modules and test sources joined; no public export yet; previous source-only receipts intact. No source dependency on unbuilt D02, D03, D04 or D06. Preserve all earlier public exports.
