# WVW-08 | Writer composition, sealing, publication relations and internal publication bodies, drafts, at-hand, archive

**State: DONE at source scope (2026-12-06).** Commissioned with WVW-07/09 as one batch (owner, 2026-12-06, packets `4cd7d4820`). Focused independent confirmation of T04, T05, T05a and the seal-correction round: ACCEPT, no Critical or High findings. G01 passed. Native publication proof is NOT RUN and is carried by WVW-09; it is not waived. Receipt in [PROOF](PROOF.md#construction-receipt-2026-12-06). [Group](../../../../open/wave-v-writer/README.md). Branch `change/wvw-08-writer-publication`. Depends on WVW-03, WVW-06, WVW-07 and WVW-10 (Collections `collection_content` through the managed commit path).

**Outcome.** The work lands in `@offscreen/story-play`. Everything is inactive and fixture-only. Neither publication body is exported (PD-2).

## Relations (migration owned by this Change)

| Relation | Contract |
| --- | --- |
| `story_publication` | **Columns:** id; story_id; `sequence`; `admission_id`; `attempt_id` (NULL exactly when `provenance = authored`); `kind` (`foundation \| passage`); `provenance` (`generated \| authored`); `passage_ordinal` (NULL exactly for `foundation`); `prior_publication_id`; `collection_edition`; the passage document and version; `offered_intentions jsonb`; `effective_configuration_revision`; `prepared_release_{key,version,digest}` (all-or-none, non-null exactly when `authored`); created_at. **Unique keys:** `UNIQUE(story_id, sequence)`, `UNIQUE(admission_id)`, `UNIQUE(story_id, passage_ordinal)`, and `UNIQUE(story_id, sequence, kind)`, which is the referenced uniqueness for the admission base FK. **Composite FKs:** `(admission_id, story_id, sequence, kind, provenance)` → `story_play_admission(id, story_id, publication_sequence, publication_kind, publication_provenance)`, so a publication sits in its admission's slot with the kind and provenance its purpose requires; `(attempt_id, admission_id)` → `story_play_attempt(id, admission_id)`. **CHECKs:** a foundation has NULL passage columns, intentions and ordinal; a passage has all of them; `(provenance = 'generated') = (attempt_id IS NOT NULL)`. `prior_publication_id` equals the publication at `sequence − 1` (asserted in tests; removal is raised as a simplification proposal, not adopted) |
| `story_publication_document` | PK `(publication_id, document_id)`; `version_id`; `role` (`passage \| supporting`). It gives exact publication identity and immutable-passage protection. It has no `disclosure` column ([§6](../../../../../designs/committee/first-playable/CONVERGENCE.md#6-developer-poc-scope-spoiler-deferral)) |
| `story_publication_at_hand` | PK `(publication_id, ordinal)`; `scope`; `document_id`; `version_id`. At most 20 immutable rows per publication. The latest publication's rows are the current set, and there is no mutable at-hand table |
| `story_retained_draft` | id; story_id; `path`; `content_digest` (FK to `story_play_content`); `created_at_sequence`; `released_at_sequence` NULL. A draft belongs to publication *p* when created ≤ *p* < released |
| Altered: `story_play_admission` (WVW-07) | Gains the FK `(story_id, base_sequence, base_kind)` → `story_publication(story_id, sequence, kind)`. Under MATCH SIMPLE it does not apply at base 0, where `base_kind` is NULL |

## Operations

1. **`src/writer/`: `composeWriterMission(db, {attemptId, executorRef})`, purpose-specific ([§3.1](../../../../../designs/committee/first-playable/CONVERGENCE.md#31-terminal-proposal-and-publication)).**
   - **Mounts:**
     - `/story`: the candidate area over the working set's captured `base_edition`;
     - `/scratch`;
     - `/reference/<alias>`: a WVW-01 edition provider over the captured alias and edition. `authorize(tx)` is the read fence plus the alias being in the attempt's configuration;
     - `/skills`: WVW-03 `skillSourceFor` over the captured profile revision;
     - `/drafts`: a read-only provider over the active drafts (`released_at_sequence IS NULL`), behind the read fence.
   - **Instructions:**
     - trusted host instructions;
     - the profile body, labelled as creative data;
     - the mission context:
       - initialization: the premise, effective settings and references;
       - opening: the committed foundation edition and the premise;
       - continuation: the last passage and the exact chosen intention;
     - `workspace.getInstructions()`;
     - `formatSkillsCatalog`;
     - the base publication's at-hand list (path, version and title; no bodies).
   - **Manifest:**
     - the WVW-05 Mastra bindings, with the built-in grep disabled;
     - the Story Play `grep` local tool;
     - `move_file`, `list_changes`, `discard_change`, `search_documents` and `document_history`;
     - `submit_proposal`;
     - `terminal: {tool: 'submit_proposal'}` (OD-3), under `WRITER_POLICY` (R1-11).
   - **`submit_proposal` strict schema, by purpose:**

     ```text
     initialization:          {changes, privateRetain, releaseDrafts}
     opening / continuation:  {passage: {kind:'direct', text} | {kind:'selected-file', path},
                               changes, offeredIntentions: [{label, intent}] (1..4),
                               privateRetain: [path], releaseDrafts: [draftId]}
     changes: [{path} | {removed: basePath}]   (R1-1)
     ```

   `runWriterTurn(ports, mission)` calls `runTurn` with the caller's `generateStep` port. The only callers in this group are test fixtures.
2. **`submit_proposal` = `sealProposal`: a `bindLocalTool` write, in one transaction** (a `direct` passage text is encoded before it):
   1. the shared story content scope lock, then the fence;
   2. `working_set FOR UPDATE`;
   3. the receipt lookup;
   4. `captureSelected` and the passage;
   5. validation by purpose:
      - intentions: 1–4 for a passage, none for initialization;
      - no duplicate `document_id`;
      - the passage is in the candidate area;
      - active-draft capacity: 32 drafts and 8 MiB;
      - no selected change or passage touches an earlier publication's passage document;
   6. store the captured rows, the observations and `sealed_digest` = sha256 of the canonical JSON of `{story_id, attempt_id, purpose, base_edition, selection rows, passage, offeredIntentions, privateRetain, releaseDrafts}`;
   7. set the attempt to `sealed`;
   8. write the effect row and the receipt.

   Each failure is a recoverable refusal with `known-no-effect`. A lost acknowledgement is resolved by `resolveWorkingEffect`.
   - **Published-passage protection.** The working provider and `move` refuse changes to an earlier passage with `published-passage` (recoverable). This lives here because it needs `story_publication_document`.
3. **`src/publication/commit.ts`: `commitPublication(tx, input)`.** One private body that follows the [§3.2 order](../../../../../designs/committee/first-playable/CONVERGENCE.md#32-commitpublication-order):
   1. story root `FOR NO KEY UPDATE` (the Stories export `lockStoryRoot`, added by WVW-07 T02), `requireCurrentParticipant`, then the shared story content scope lock (drafts and class upgrades write story content). Collections takes no content scope lock (it has no erasure). This serializes publications per story, so the replay check, the stale-base check and the ordinal allocation all run with no concurrent publisher, and FK inserts referencing the story are not blocked;
   1b. under the shared scope lock, verify `erased_at IS NULL` for every sealed digest and the passage digest; any erased digest refuses `content-erased` with nothing written (an erasure that committed after `prepareManagedEdition` cannot reach `collection_content`, which has no erasure);
   2. replay by `admission_id`, which returns the existing publication before any stale-base check. A concurrent second publisher for the same admission waits at step 1 and then replays;
   3. `effective_configuration_revision`;
   4. `commitManagedEdition`, which inserts the selected bodies into `collection_content` as collection-scoped chains through the WVW-10 path;
   5. for generated work only: attempt `FOR UPDATE`, which must be `sealed`, with the exact executor and a matching digest;
   6. `story_publication` and its documents, with `kind`, `passage_ordinal` (the previous maximum + 1, for a passage) and `provenance`;
   7. the at-hand rows;
   8. drafts: create them from `privateRetain` by digest through `putContent`, all affected content rows locked in one statement in ascending digest order (the bodies are already in `story_play_content`; an authoritative reference upgrades the class per STOR-INV-1) and set `released_at_sequence` for `releaseDrafts`;
   9. attempt `published` and working set `settled`; nothing is deleted.

   `prepareManagedEdition` runs before the transaction, from the sealed rows only. If any sealed body is erased it refuses `content-erased` and publishes nothing; the attempt stays `sealed` for the step-5 owner to resolve (fail closed). Two predicates call the body:
   - **`publishGenerated(tx, {attemptId, executorRef, prepared})`** is the generated predicate. Step 5 adds the DUR clearance read in front of it.
   - **`publishPreparedOpening(tx, {storyId, admissionId, release})`** is the authored predicate:
     - it requires a base-0 `prepared-opening` admission with no attempt;
     - `release` is a verified `{key, version, digest, passage, documents, offeredIntentions: [{label, intent}] (1..4)}` value, validated with the same strict `offeredIntentions` schema as `submit_proposal` and stored in `offered_intentions`;
     - there is no Usage operation, and no fabricated Run, seal or settlement;
     - production byte verification against the published release belongs to SCP construction; tests pass a fixture release.
3b. **Opening-start and decision admission (`src/admission/`).** WVW-08 adds the two branches of `admitInTransaction` that read `story_publication` ([§2.3](../../../../../designs/committee/first-playable/CONVERGENCE.md#23-other-commands)), under the story root lock taken through `lockStoryRoot`:
   - opening-start: the foundation is the head, the policy is `hold` or `opening_block` is set, and the slot is free; under `continue` with no block it is refused;
   - decision (continuation): `expectedPublicationId` is the playable head and the chosen option is in its `offered_intentions`.
4. **At-hand.** Converted per R1-3:
   - scratch is dropped;
   - a candidate becomes `managed` only if it is in the new edition;
   - an adoption is kept only if it was captured;
   - removed documents are dropped.

   The rows are then ordered by recency, then `document_id`, capped at 20, and written as the new publication's immutable rows.
5. **Archive reads.**
   - The reads:
     - `readArchive(db, actor, {storyId, publicationId?, afterSequence?, limit?})`;
     - `readArchiveDocument(db, actor, {storyId, publicationId, documentId, versionId, range?})`, where the version must match the edition;
     - `readDocumentHistory(db, actor, {storyId, publicationId, documentId, beforeEdition?, limit?})`, which returns the retained versions at or before the publication;
     - `readArchiveEntry(db, actor, {storyId, sequence})`, the sequence read, which also returns the path-ordered summaries of documents kept at that edition.
   - Each read runs `requireCurrentParticipant(tx, …, 'read')` first, then resolves exact identities through the T05a exact pair; history uses the existing mode-agnostic `documentHistory(db, scope, documentId, {authorize})` (`search/history.ts`), because the ordinary `listDocumentHistory` refuses managed roots.
   - The reads never touch working, scratch, drafts, receipts or adopted sources.
   - There is no spoiler parameter and no hidden shape.

**Lock order:** story root → member → managed collection root → Play attempt → working set. Step 5 adds the finance lock first.

[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
