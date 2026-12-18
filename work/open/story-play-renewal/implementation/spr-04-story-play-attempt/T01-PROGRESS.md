# SPR-04 T01 | progress

Built: `805fc14a5` (spec tool names and inputs follow Agents': `list_files`, `read_file`, `grep`, `write_file {path, content}`, `edit_file {path, old_string, new_string}`, `move_file {source, destination}`, `delete {path}`; a write or edit is preceded by `read_file` where the spec overwrote), `1b58bb662` (`src/renewal/workspace/tool-calls.ts`: `recordedToolCall`, `recordNotInvoked`; no callers yet).

Built also: `src/renewal/workspace/filesystem.ts` (`workspaceFilesystem(options)` per call: revisions, SP-196, SP-73, call row + revisions in one transaction, `known-applied`; `workspaceRefusalOf` for `refusalOf`). Not run against a database.

Not built (item 1 is done):

1. A Mastra `WorkspaceFilesystem` over `story_workspace_revision`: revisions per `(step, path)`; SP-196 (512 files, 8 MiB a file); a write refused once the step has published (SP-73); texts through `prepareText`/`putText`. The per-write transaction fits in its `writeFile`, `deleteFile`, `moveFile`, which report `known-applied` through `observe`.
2. The tool runtime, one per attempt: effect key from the Agents turn id (equal to the attempt id; Agents' keys are `<turnId>:e<n>`); a redelivery returns the recorded result (SP-57); a write inserts `story_tool_call` and the revision in one transaction; a commit whose result was not stored answers a synthesized success on redelivery; a lost acknowledgement is `unknown` until recovery reads the row. Every call, reads included, has a `story_tool_call` row (inspection lists reads as `applied`).
3. Library tools (`library_list`, `library_search`, `library_read`, `library_history`) as of the step's edition, including reference Libraries from the capture's `references`. Document Collections has `editionFilesystem` and `grepEdition`; `searchDocumentsAt` needs REPEATABLE READ; `listDocumentsAt` has no lookup by path (add one in Document Collections if needed).
4. `passage_read`.
5. `skill` and `skill_read` through `skillToolBindings` over a skills workspace.
6. The `workspace.integration.ts` and `step.integration.ts` SP-54 to SP-57 cases driven through the tools.

Agents' `workspaceToolBindings` (`resolveWorkspace`, `observe`) needs no change.

Owed: legacy unit 437 (not run), eslint on the spec files, the database suites above.
