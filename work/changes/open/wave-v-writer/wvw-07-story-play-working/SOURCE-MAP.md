# WVW-07 | Source map

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/domain/story-play/` | Absent | New package |
| `packages/domain/stories/src/index.ts` (target `26a3e2d2f`) | Exports `createStoryInTransaction` (result `{kind: 'created', replayed}`), `readCaptureForAdmission`, `requireCurrentParticipant(tx, {storyId, userId, capability: 'read' \| 'play'})` and `AuthorityDenied` | Consumed |
| `packages/domain/stories/src/db/tables.ts` | `story_configuration` PK `(story_id, revision integer)` | Admission FK target |
| Mastra 1.82.0 `WorkspaceFilesystem` | `writeFile(path, content, {expectedMtime, overwrite, recursive})`, `moveFile`, `deleteFile`, `stat→modifiedAt`, optional `grep`, optional `resolveAbsolutePath` | Implemented, without `resolveAbsolutePath` |
| Mastra `wrapWithReadTracker` (`workspace-*.js`, around line 11340) | Records `stat().modifiedAt` after the read; `edit_file` reads, replaces, then calls `writeFile` with `expectedMtime` | The tracker uses the served revision (T04) |
| Mastra grep tool (`workspace-iIUnzVkl.js` `createGrepTool`, about L10010–10310) | Any provider `grep` error falls back to a host walk (60 s, 1,000 matches); `FilesystemGrepResult[]` has no channel for an incomplete scan | README "Grep safety" |
| `packages/platform/document-collections/src/adapters/mastra-filesystem/grep.ts`, `search/lines.ts`, `search/dialect.ts` | `grepEdition` returns `{results, incomplete}`; `extractLines` runs a synchronous `RegExp.exec`; the dialect refuses only the classic exponential shapes | Consumed through the bounded executor |
| WVW-05 | `workspaceToolBindings`, `settleInvocation`, `bindLocalTool` | Consumed |
| WVW-10 (planned) `@offscreen/text-versioning` | `encodeFull`, `encodeDelta`, `deltaAllowed`, `acceptDelta`, `decodeChain`, `digestOf`, `CHAIN_POLICY`, `CodecBusyError`, `CorruptContentError`; 4 permits above 1 MiB, `busy` beyond 64 waiters | Consumed for all `story_play_content` rows |
| [STOR-INV-1 §7.1](../../../../designs/open/library/STORAGE-INVESTIGATION.md#71-shape-and-rules) | Ratified physical rules: content scope lock, write, read, erasure, I-1, privileges | Implemented for the story scope |
