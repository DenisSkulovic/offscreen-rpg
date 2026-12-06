# WVW-08 | Source map

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/ai/agents/src/turn/run-turn.ts` | `runTurn(ports, …)`; effect key `${turnId}:e${ordinal}` at :212; object terminal | Consumed unchanged |
| `packages/ai/agents/test/fixtures/scripted-ports.mjs` | `createScriptedPorts({generate, invoke})` | Pattern for the Story Play test fixtures |
| `packages/ai/models/package.json` | Exports only `./package.json`; no production `generateStep` | Unchanged; the production lane is step 5 |
| `packages/commerce/usage/src/operations.ts:903` | `inspectOperation` opens its own transaction | Not called (PD-2); the clearance seam is held for step 5 |
| Mastra `@mastra/core/processors` | `formatSkillsCatalog` | Used in the instructions |
| Mastra 1.82.0 `workspace/tools/types.d.ts`, `workspace-iIUnzVkl.js:11257–11282, 11488` | Per-tool `enabled: false` removes a built-in workspace tool. No other workspace tool references grep, and only `read_file` is read-tracked | `mastra_workspace_grep` disabled |
| WVW-01 | `prepareManagedEdition`, `commitManagedEdition(tx)`, `editionFilesystem` | Consumed |
| `packages/platform/document-collections/src/editions/read.ts` | (target `10aaebc81`) `authorizeRead` returns false unless the root is `ordinary` (L55); `readDocument` takes no `versionId` and resolves by `liveAt` (L102–110, L225–252); no managed exact-edition read exists | T05a adds `listDocumentsAt`/`readDocumentAt` beside the unchanged ordinary pair, on the post-WVW-10 content store |
| `packages/platform/document-collections/src/search/history.ts` (target `10aaebc81`) | `documentHistory(db, scope, documentId, {authorize, beforeEdition?, limit?, maskedDocumentIds?})` is mode-agnostic; the ordinary `listDocumentHistory` refuses managed roots | Consumed by T05 history |
| Stories (WVW-07 T02) | `lockStoryRoot`, `readCurrentParticipant` | Consumed by T04 and T04b |
| [CONVERGENCE §3.1](../../../../../designs/committee/first-playable/CONVERGENCE.md#31-terminal-proposal-and-publication) | Names the generated predicate `publishAttempt` | Same function as this packet's `publishGenerated`; the packets use `publishGenerated` |
| WVW-03 | `skillSourceFor`, `readProfileRevision` | Consumed |
| WVW-07 | Admission and attempt relations, content store, working provider, bounded `grep` tool, `captureSelected`, fence, observation tracker | Consumed; admission altered by the base FK |
| [SCP E2](../../../../../designs/open/starter-content/E2-CANDIDATE.md) "Publication" | Authored opening contract | `publishPreparedOpening` body; production byte verification belongs to SCP construction |
