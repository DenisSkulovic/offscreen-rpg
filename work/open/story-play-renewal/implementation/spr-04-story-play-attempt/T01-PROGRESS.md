# SPR-04 T01 | progress

Built: `805fc14a5` (spec tool names and inputs follow Agents': `list_files`, `read_file`, `grep`, `write_file {path, content}`, `edit_file {path, old_string, new_string}`, `move_file {source, destination}`, `delete {path}`; a write or edit is preceded by `read_file` where the spec overwrote), `1b58bb662` (`src/renewal/workspace/tool-calls.ts`: `recordedToolCall`, `recordNotInvoked`; no callers yet).

Built also: `src/renewal/workspace/filesystem.ts` (`workspaceFilesystem(options)` per call: revisions, SP-196, SP-73, call row + revisions in one transaction, `known-applied`; `workspaceRefusalOf` for `refusalOf`). Not run against a database.

Built also: `src/renewal/workspace/tool-runtime.ts` (`createToolRuntime({db, storyId, attemptId, bindings, signal}).invokeTool(call)`: redelivery answers the recorded result or a synthesized success; lost acknowledgement re-reads the row, else `unknown` row; reads record `applied`, refused writes `not_invoked`; the result is stored as a text), and `src/renewal/workspace/bindings.ts` (`workspaceBindings({db, storyId, stepId, attemptId, skillSource?})`: Agents' file tools over a per-call Workspace plus `skill`/`skill_read`; in-memory read tracker per call of the function, so a restart makes the model re-read before writing). Items 1, 2 and the skills binding of 5 are built; none run against a database.

Built (step 1): `workspace/library-tools.ts`, `library-search.ts`, `library-scope.ts`: `library_list/search/read/history` over `libraryToolBindings({db, own, references})` (repeatable-read snapshot per call, edition = the scope given, reference by collection id or alias); wired into `workspaceBindings({libraries})`. Document Collections gained DC-102 and `listDocumentsByPathAt` (`editions/list-by-path.ts`, exported, DC-95 list and exports test updated; integration test written, NOT RUN). The caller of `workspaceBindings` must pass `libraries` (own Library at the step base's `libraryEdition ?? 0`, references from the step capture). Items 3 below is done.

Built (steps 2, 3): `workspace/passage-tool.ts` (`passage_read {number}` returns number, title, text of a published passage of the story; wired into `workspaceBindings`). `workspace/step-tools.ts` (`stepToolBindings({db, storyId, stepId, attemptId})`: reads the step's capture, the base passage's `libraryEdition ?? 0` for the own Library (an opening step with base 0 reads edition 0: check that edition exists for a new story), the capture's references, and `skillSourceFor(db, capture.profile.skillVersionIds)`). The step run (T02) calls it, then `createToolRuntime({..., bindings})`.

Not built:

4. Spec harness wiring for `workspace.integration.ts` and SP-54 to SP-57 of `step.integration.ts`: needs the step run and the model call (T02) to exist; nothing in `src/renewal/` calls `stepToolBindings` or `createToolRuntime` yet.

Concerns for the next developer: `WorkspaceRefusal` 'workspace-closed' maps to `failed`; `story_tool_call` inserted by a write's transaction uses the Agents intent digest; the runtime then only adds the result.

Owed: the database suites.

**Gate:** `pnpm check:structure` PASSES at the split commit: `workspace/` is `files.ts` (shared types, refusals, live-file query), `file-reads.ts`, `file-commit.ts`, `filesystem.ts` (assembly), `tool-results.ts` (recorded answers, row writes), `tool-runtime.ts`. Legacy unit 437 PASS after `pnpm build`; spec tsconfig shows only the missing inspection module.
