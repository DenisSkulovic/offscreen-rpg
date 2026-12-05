# WVW-08 | Writer composition, sealed proposal, internal publication step, drafts, at-hand, archive

**State: PLANNED. Not commissioned and not reviewed.** [Group](../README.md). Branch `change/wvw-08-writer-publication`. Depends on WVW-07 and WVW-03.

**Outcome.** In `@offscreen/story-play`:

1. **`src/writer/`: `composeWriterMission(db, {attemptId, executorRef})`.** It builds:
   - **the Mastra `Workspace` mounts:**
     - `/story`: working provider, candidate area over the managed collection's current edition;
     - `/scratch`;
     - `/reference/<alias>`: WVW-01 edition providers from the captured configuration references;
     - `/skills`: WVW-03 `skillSourceFor` over the captured profile skill refs;
     - `/drafts`: a read-only retained-draft provider;
   - **the instructions:**
     - trusted host instructions;
     - the profile body, labelled as creative data;
     - the direction or intent;
     - the current situation (the last passage path and edition);
     - `workspace.getInstructions()`;
     - `formatSkillsCatalog`;
     - the at-hand list (path, version and title, no bodies);
   - **the manifest and bindings** via `assembleAgent`, using WVW-05 bindings plus the local tools `move_file`, `list_changes`, `discard_change`, `search_documents` and `document_history` (WVW-02 functions bound here);
   - **the terminal object schema `WriterProposal`:**

     ```text
     {
       passage: {kind: 'direct', text} | {kind: 'selected-file', path},
       changes: [{path, disclosure?} | {removed: basePath, disclosure?}],  (R1-1)
       offeredIntentions: [{label, intent}] (1..4),
       privateRetain: [path],
       releaseDrafts: [draftId]
     }
     ```

     These are the CAM E1 §4 fields with the E2 changes. `knowledgeChanges` becomes `changes`.

   `runWriterTurn(ports, mission)` calls `runTurn` with the caller's `generateStep` port. The only callers in this group are test fixtures.
2. **`sealProposal(db, fence, attemptId, turnResult)`:**
   - validate the proposal;
   - `captureSelected` (scratch refused);
   - draft capacity (32 drafts, 8 MiB; over capacity is `recoverable`);
   - store `sealed_proposal` with the captured `{document_id, base_version_id, body_sha256}` and the parent read observations;
   - set the attempt to `sealed`.

   Sealing fences all later working writes.
3. **`src/publication/commit.ts`: `commitPublication(tx, {attemptId, executorRef, prepared})`.** This is internal and not in `exports` (PD-2). Within one transaction:
   1. `requireCurrentParticipant` (story root);
   2. `commitManagedEdition(tx, …)` (collection root);
   3. attempt `FOR UPDATE`: `sealed`, the exact `executor_ref`, and the sealed digest equal to `prepared`;
   4. `story_publication`, then `story_publication_document` with disclosure;
   5. at-hand refresh;
   6. retained drafts copied and released;
   7. attempt `published`, working set `settled`.

   A replay for an already-published attempt with the same digest returns the existing publication. `prepareManagedEdition` runs before the transaction, from the sealed rows.
4. **Disclosure** (CAM E2 §1b): a new document defaults to `spoiler`, a revision inherits its class, and the passage is `ordinary`.
5. **`readArchive(db, actor, {storyId, publicationId?, showSpoilers})`** and `readArchiveDocument`:
   - read capability, then the exact publication, then the edition;
   - a hidden spoiler returns `{path, disclosure, hidden: true}` without the body;
   - never working, scratch, proposals, receipts or adopted sources.

**Tables:** `story_publication`, `story_publication_document`, `story_at_hand` (CAM-E2-D5) and `story_retained_draft` (WSP-E2-D1).

**Lock order:** story root, then managed collection root, then Play rows, then the working set. This matches CAM E1 §6 without the finance lock, which step 5 adds first.


## R1 corrections

These bind over any conflicting text above; the contracts are in the [group README](../README.md#review-corrections-r1-independent-audit-of-6bec7e47f-2026-12-05).

- **R1-3:** at-hand conversion. Scratch is dropped. A candidate becomes `managed` only if it is in the new edition. An adoption is kept only if it belongs to the captured configuration.
- **OD-3 (approved in R2):**
  - `sealProposal` runs inside the `submit_proposal` local tool: a single fenced transaction with a receipt, using the R1-12 seal;
  - it reports `known-applied` on seal and `known-no-effect` on every refusal;
  - the turn definition uses `terminal: {tool: 'submit_proposal'}` from WVW-06;
  - the proposal schema becomes the tool's strict input.
  - Contract: group README OD-3.
- **R1-5:** the archive requires `can_read`, not `can_play`.
- **R1-9:** mounts use the captured `alias`. Skills are those of the captured profile revision.
- **R1-10:** `/reference` and `/drafts` reads take the member and attempt share locks first (group README R1-10). `/reference` also requires the captured alias; there is no upstream grant check. Archive reads take the member share lock with `can_read`.
- **R1-11:** `WRITER_POLICY` and the real-manifest admission proof.
- **R1-12:** `sealed_digest`, published-passage immutability, and the negative cases (earlier passage, duplicate selection, cross-story prepared result, stale base, lost acknowledgement).

[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
