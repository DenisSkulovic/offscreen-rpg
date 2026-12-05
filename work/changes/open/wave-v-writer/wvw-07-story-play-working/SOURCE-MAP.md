# WVW-07 | Source map

| Anchor | Verified fact | Planned delta |
| --- | --- | --- |
| `packages/domain/story-play/` | Absent | New package |
| Mastra 1.82.0 `WorkspaceFilesystem` | `writeFile(path, content, {expectedMtime, overwrite, recursive})`, `moveFile`, `deleteFile`, `stat→modifiedAt`, optional `grep`, optional `resolveAbsolutePath` | Implemented, without `resolveAbsolutePath` |
| Mastra `wrapWithReadTracker` (`workspace-*.js`, around line 11340) | Records `stat().modifiedAt` **after** the read; passes `__expectedMtime` to the tool; `edit_file` reads, replaces, then calls `writeFile` with `expectedMtime` | The tracker uses the served revision (T04) |
| Mastra `edit_file` | The output text is built after `writeFile`; `StringNotFoundError` is returned as text | Recorded as C6 (tool-level replay held) |
| WVW-01/02 | `editionFilesystem`, `searchDocuments`/`grep` with `maskedDocumentIds`, `extractLines` (planned) | Consumed |
| WVW-04 | `requireCurrentParticipant`, `AuthorityDenied` (planned) | Consumed |
| WVW-05 | `workspaceToolBindings`, `settleInvocation` (planned, R1-6); `bindLocalTool` (exists) | Consumed |
