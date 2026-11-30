# ST-E1-05 | source map

Verified remote main `d0e58167c0acb9873dafc3512ce0b358ee7e74e7`. [Shared actual source inventory](../../../../open/storyteller-mission/SOURCE-MAP.md) · [Exact construction contract](../../../../open/storyteller-mission/CONSTRUCTION.md). Existing source anchors are actual; new names below are selected destinations. No caller/legacy source edits, DB/migration, runtime resource or package dependency changes. M01 source census reconciled in [shared source map](../../../../open/storyteller-mission/SOURCE-MAP.md#m01--pre-freeze-census-reconciled); actual compiled compatibility remains ST-A9 NOT RUN.

| Card | Required source/contract anchors | Exact write owner |
| --- | --- | --- |
| T01 | [../CONSTRUCTION.md](../../../../open/storyteller-mission/CONSTRUCTION.md) §§1.2.2 I5–I6,5 selection paragraph; [packages/storyteller/NARRATIVE-V1.md](../../../../../../packages/storyteller/NARRATIVE-V1.md) §4; `packages/domain/library/CONTRACT.md` §2; `packages/domain/library/SCHEMA.md` §§3–4; `packages/storyteller/src/narrative-v1/observations.ts`. | `packages/storyteller/src/narrative-v1/selection.ts` |
| T02 | [../CONSTRUCTION.md](../../../../open/storyteller-mission/CONSTRUCTION.md) §§1.2.2 I0–I6,5 interpret paragraph; `packages/storyteller/src/narrative-v1/prepare.ts`; `packages/storyteller/src/narrative-v1/terminal.ts`; `packages/storyteller/src/narrative-v1/observations.ts`; `packages/storyteller/src/narrative-v1/selection.ts`. | `packages/storyteller/src/narrative-v1/interpret.ts` |
| T03 | [../CONSTRUCTION.md](../../../../open/storyteller-mission/CONSTRUCTION.md) §§1.2.2 I0–I6,5; [../PROOF.md](../../../../open/storyteller-mission/PROOF.md) §3 (05 T03), A5–A8; `packages/storyteller/src/narrative-v1/interpret.ts`; `packages/storyteller/test/narrative-v1-fixtures.ts`; `packages/storyteller/src/narrative-v1/prepare.ts`. | `packages/storyteller/test/narrative-v1-interpret.test.ts` |

Predecessors: 03/04: prepared context, terminal binding and evidence resolution functions plus fixtures joined. No source dependency on unbuilt D02, D03, D04 or D06. Preserve all earlier public exports.
