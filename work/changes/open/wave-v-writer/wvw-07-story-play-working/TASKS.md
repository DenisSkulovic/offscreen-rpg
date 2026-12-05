# WVW-07 | Tasks (PLANNED)

**Writes:** `packages/domain/story-play/**` (`src/{db,attempts,working}/**`, `test/**`, package files without dependency blocks), plus the migration-stream files in T06.

## T01 | Package and tables | PLANNER-READY

- **Requires:** WVW-02, WVW-04 and WVW-05 joined; custodian manifest (`@mastra/core`, `@offscreen/{agents,db,document-collections,stories,storyteller}`, `drizzle-orm`, `zod`).
- **May write:** `package.json` (exports `.` and `./db` only), `tsconfig*`, `README.md`, `src/db/tables.ts`, `src/index.ts`.
- **Read:** WSP E2 §3; CAM E1 §6 (Play rows); `stack-data.md`.
- **Algorithm:** the five tables, including:
  - the partial unique `(working_set_id, area, path) WHERE state = 'live'`;
  - the CHECK that `body` is non-null iff the state is `live`;
  - the CHECK `area = 'candidate'` when the state is `removed`.
- **Test:** table list.
- **Stop:** a column is not in WSP §3 or this CHANGE.

## T02 | Fence and attempt reads | PLANNER-READY

- **Requires:** T01.
- **May write:** `src/attempts/{fence,attempts}.ts`, `test/unit/**`.
- **Read:** WVW-04 `requireCurrentParticipant`; CAM E1 §6 lock order; FND E2 §3 (`denied` row).
- **Algorithm:** `createFence({storyId, memberId, userId, attemptId, executorRef})` returns `(tx) => Promise<void>`, as in CHANGE.
- **Test:** unit test with stubs.
- **Negative:** a sealed attempt or a different `executor_ref` → `AuthorityDenied`.
- **Stop.**

## T03 | Views and provider | PLANNER-READY

- **DEPTH:** high: CAS and receipts.
- **Requires:** T02.
- **May write:** `src/working/{views,filesystem,receipts,quotas,resolve}.ts`, `test/unit/**`.
- **Read:**
  - WSP E2 §3 key and revision rules, §3a, §4 provider;
  - Mastra `wrapWithReadTracker` behaviour (SOURCE-MAP);
  - WVW-01 `editionFilesystem` for reading base bodies.
- **Algorithm:**
  - One SQL function or query builder `effectiveDocuments(tx, setId, area)`, used by every operation.
  - A write to a path that is not live creates a fresh `document_id`; a write to a live path keeps it.
  - CAS token (R1-2): the revision of the document's working row in **any** state (`live`, `removed` or `discarded`). It is 0 only when the set has no row for the document. Test: read the base, edit, discard, then write with token 0. The write is refused.
  - A new path is refused if a live row or an unmasked base member already uses it (`FileExistsError`).
  - The receipt is keyed by `invocation.effectKey`, with `intentSha256` (WVW-05).
  - Every read method runs the read fence first, in its own transaction (CHANGE).
  - `observe` reports `known-applied` after commit and `known-no-effect` for each refusal made before a write.
  - `resolveWorkingEffect` as in CHANGE.
- **Test:** unit tests of the pure path and token logic.
- **Negative:** no Collections writes; no absolute path.
- **Stop:** Mastra calls a provider method outside the list in CHANGE.

## T04 | Read observations | PLANNER-READY

- **Requires:** T03.
- **May write:** `src/working/read-observations.ts`, `test/unit/**`.
- **Read:** FND E2 §3a and FND-E2-D4; Mastra `FileReadTracker` (`recordRead`, `getReadRecord`, `needsReRead`, `clearReadRecord`, `clear`).
- **Algorithm:**
  - The provider exposes `servedRevision(path)` for the current invocation.
  - `recordRead` stores `{scope, document_id, revision}`. `scope` is `working:<area>` or `adoption:<id>`.
  - `getReadRecord(path)` and `needsReRead(path, modifiedAt)` resolve the path to a `document_id` through the view, then compare revisions.
  - `observations()` returns the list for step results.
- **Test:** read, external write, then edit → `StaleFileError`; a separate tracker seeded from `observations()` behaves identically (two-runtime proof).
- **Negative:** no paths or bodies in observations.
- **Stop.**

## T05 | Local tools | PLANNER-READY

- **Requires:** T03.
- **May write:** `src/working/{changes,discard,move,capture,tools}.ts`, `test/unit/**`.
- **Read:** WSP E2 §4 (operations table); `local-tool.ts:20–45`.
- **Algorithm:**
  - `move_file` calls `provider.moveFile`; it is refused across areas.
  - `list_changes` reports added, modified, moved, removed and a separate scratch section.
  - `discard_change(path)` per WSP §4, including `path_occupied`.
  - `captureSelected` per R1-1: path entries and `removed` entries resolved against the change list, never the live view alone.
  - All three tools are strict-object `bindLocalTool` descriptors. `move_file` and `discard_change` read `context.effectKey` (the fourth operation parameter) for their receipts, and report `observe` facts like the provider.
  - Overlay search: base results (masked) plus `rankWorkingBodies` over the working rows, merged in the WVW-02 order before `limit`.
- **Test:** unit tests.
- **Stop.**

## T06 | Migration and native suite | PLANNER-READY

- **Requires:** T01–T05, and a merge of the target head.
- **May write:** migration stream, `src/db/index.ts`, `test/fixtures/{postgres,rows}.ts` (`rows.ts` inserts admission and attempt rows directly), `test/integration/**`.
- **Algorithm:**
  - WSP-Q1, every listed case.
  - FND-Q1 and FND-Q2/WSP-Q2.
  - FND-Q5 with two separate pools and trackers.
  - AUTHZ-Q1: an unauthorized mount cannot be built; a removed participant's late write is fenced; no absolute path appears.
  - R1-10, two connections: a read holding the share locks blocks `removeMember` until it commits; after removal, the next read is `denied` with no content; a removed participant's replay is denied.
  - R1-2: read a base document, edit, discard, then a write with token 0 is refused.
  - R1-1: a removal and a new document at the same path are both captured, with distinct ids.
  - `resolveWorkingEffect`: a committed write whose acknowledgement was lost, resolved after the attempt is sealed, returns the stored result; an unknown key on a sealed attempt is known no-effect; a foreign executor is denied.
  - Search: an 8 MiB working body is ranked without a vector overflow.
- **Stop.**
