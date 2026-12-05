# WVW-08 | Writer composition, sealed proposal, internal publication step, drafts, at-hand, archive

**State: PLANNED, corrected through R3 (2026-12-05). Not commissioned; re-review pending.** [Group](../README.md). Branch `change/wvw-08-writer-publication`. Depends on WVW-03, WVW-06 and WVW-07.

**Outcome.** In `@offscreen/story-play`:

1. **`src/writer/`: `composeWriterMission(db, {attemptId, executorRef})`.** It builds:
   - **the Mastra `Workspace` mounts:**
     - `/story`: working provider, candidate area over the **working set's captured `base_edition`**, never the collection's current edition (R3);
     - `/scratch`;
     - `/reference/<alias>`: WVW-01 edition providers over the captured references' `alias` and edition. `authorize(tx)` is the read fence plus "alias in the attempt's captured configuration", with no upstream grant check (R1-9, R1-10);
     - `/skills`: WVW-03 `skillSourceFor` over the captured profile revision's skill version ids (R1-9);
     - `/drafts`: a read-only retained-draft provider; every read takes the read fence (R1-10);
   - **the instructions:**
     - trusted host instructions;
     - the profile body, labelled as creative data;
     - the direction or intent;
     - the current situation (the last passage path and edition);
     - `workspace.getInstructions()`;
     - `formatSkillsCatalog`;
     - the at-hand list (path, version and title, no bodies);
   - **the manifest and bindings** via `assembleAgent`:
     - WVW-05 bindings;
     - the local tools `move_file`, `list_changes`, `discard_change`, `search_documents` and `document_history` (WVW-02 functions bound here);
     - `submit_proposal`;
     - `terminal: {tool: 'submit_proposal'}` (OD-3, WVW-06), under `WRITER_POLICY` (R1-11).
   - **The `submit_proposal` strict input schema:**

     ```text
     {
       passage: {kind: 'direct', text} | {kind: 'selected-file', path},
       changes: [{path, disclosure?} | {removed: basePath, disclosure?}],   (R1-1)
       offeredIntentions: [{label, intent}] (1..4),
       privateRetain: [path],
       releaseDrafts: [draftId]
     }
     ```

     These are the CAM E1 §4 fields with the E2 changes; `knowledgeChanges` becomes `changes`.

   `runWriterTurn(ports, mission)` calls `runTurn` with the caller's `generateStep` port. The only callers in this group are test fixtures. Its `invokeTool` adapter keeps each `InvocationResult.custody` and disposition in the in-memory step record.
2. **`submit_proposal` = `sealProposal` (OD-3, R1-12).** A `bindLocalTool` write operation, using `context.effectKey`. One transaction:
   1. fence;
   2. `working_set FOR UPDATE`;
   3. receipt lookup by `effectKey`: same intent → the stored result; different intent → held;
   4. `captureSelected` (R1-1) and the passage;
   5. validate:
      - intentions 1–4;
      - no duplicate `document_id`;
      - the passage is in the candidate area;
      - draft capacity (32 drafts, 8 MiB);
      - **no selected change and no passage targets a document that is an earlier publication's passage** (`story_publication_document.role = 'passage'`);
   6. store the captured rows, the parent read observations and `sealed_digest` (R1-12);
   7. attempt `sealed`;
   8. the receipt.

   Every validation failure is a recoverable refusal with `known-no-effect`. Success is `known-applied`, after which the turn ends (WVW-06).
   - **Lost acknowledgement.** The seal is resolved with WVW-07 `resolveWorkingEffect`, which accepts a `sealed` attempt without reopening it.
   - **Published-passage protection in the working provider** (moved here from WVW-07, because it needs `story_publication_document`). This Change edits `src/working/filesystem.ts` and `src/working/move.ts` so that `writeFile`, `deleteFile` and `moveFile` of an earlier passage's `document_id` are refused (`published-passage`, recoverable, `known-no-effect`).
3. **`src/publication/commit.ts`: `commitPublication(tx, {attemptId, executorRef, prepared})`.** This is internal and not in `exports` (PD-2). Within one transaction:
   1. `requireCurrentParticipant` (story root);
   2. `commitManagedEdition(tx, …)` (collection root);
   3. attempt `FOR UPDATE`: `sealed`, the exact `executor_ref`, and the sealed digest equal to `prepared`;
   7. `story_publication`, then `story_publication_document` with disclosure;
   8. at-hand refresh, converted per R1-3;
   9. retained drafts copied and released;
   10. attempt `published`, working set `settled`.

   `prepareManagedEdition` runs before the transaction, from the sealed rows only; it never re-resolves paths.
4. **Disclosure** (CAM E2 §1b): a new document defaults to `spoiler`, a revision inherits its class, and the passage is `ordinary`.
5. **`readArchive(db, actor, {storyId, publicationId?, showSpoilers})`** and `readArchiveDocument`:
   - `requireCurrentParticipant(tx, …, 'read')` first (member row `FOR SHARE`, `can_read`; R1-5, R1-10), then the exact publication, then the edition;
   - a hidden spoiler returns `{path, disclosure, hidden: true}` without the body;
   - never working, scratch, proposals, receipts or adopted sources.

**Tables:** `story_publication`, `story_publication_document`, `story_at_hand` (CAM-E2-D5) and `story_retained_draft` (WSP-E2-D1).

**Lock order:** the global order (WVW-04): story root, member row, managed collection root, Play attempt, working set. This matches CAM E1 §6 without the finance lock, which step 5 adds first.



[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
