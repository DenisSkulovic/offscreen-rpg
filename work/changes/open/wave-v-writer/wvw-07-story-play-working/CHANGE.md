# WVW-07 | Story Play admission, working custody and content

**State: PLANNED, amended 2026-12-06 to the [Wave VI shared contracts](../../../../designs/committee/first-playable/CONVERGENCE.md). Not commissioned; independent re-review pending.** [Group](../README.md). Branch `change/wvw-07-story-play-working`. Depends on WVW-02 (edition provider, masking, `extractLines`), WVW-04 (`requireCurrentParticipant`, `createStoryInTransaction`, `readCaptureForAdmission`) and WVW-05 (bindings, `settleInvocation`, `classifyMastraResult`).

**Outcome.** A new package `packages/domain/story-play` (`@offscreen/story-play`), with `src/{db,admission,attempts,working,content,effects}/`. Everything is inactive and fixture-only. No route, Activity, Worker registration, or exported admission or publish operation exists. Tests reach the internal bodies by relative import (PD-2).

## Relations (migration owned by this Change)

| Relation | Contract |
| --- | --- |
| `story_play_admission` | id; story_id; `purpose` (text with CHECK, like every enum-valued column here and in WVW-08, so generated and referencing columns have identical types) (`initialization \| opening \| continuation \| prepared-opening`); `base_sequence`; `publication_sequence` `GENERATED ALWAYS AS (base_sequence + 1) STORED`; `publication_kind` `GENERATED ALWAYS AS (CASE purpose WHEN 'initialization' THEN 'foundation' ELSE 'passage' END) STORED`; `publication_provenance` `GENERATED ALWAYS AS (CASE purpose WHEN 'prepared-opening' THEN 'authored' ELSE 'generated' END) STORED` (PostgreSQL 18 defaults generated columns to VIRTUAL, which cannot be a unique or FK target, so `STORED` is required); `base_kind` (`foundation \| passage`, NULL exactly at base 0); `opening_policy` (`continue \| hold`, non-null exactly for initialization); `opening_block` (`funding_unavailable \| consent_expired`, initialization only); `chosen_option_ordinal` (non-null exactly for continuation); member_id; `configuration_revision` (FK to `story_configuration(story_id, revision)`); `intent text`; created_at. `UNIQUE(story_id, base_sequence)`. `UNIQUE(id, story_id, publication_sequence, publication_kind, publication_provenance)` is referenced by WVW-08, so the database ties a publication's slot, kind and provenance to its admission's purpose. CHECKs: base 0 exactly for initialization and prepared-opening; `base_kind = foundation` exactly for opening and `passage` exactly for continuation ([shared contracts §1.1](../../../../designs/committee/first-playable/CONVERGENCE.md#11-admission)). WVW-08 installs the composite FK from `(story_id, base_sequence, base_kind)` to the base publication |
| `story_play_attempt` | id; admission_id; ordinal; `status` (`running \| sealed \| published \| failed_known \| held`); `executor_ref`; `sealed_digest`; `sealed_proposal jsonb` (rows, paths and digests only: a direct passage text is stored in `story_play_content` and referenced by digest); `recovery_ref`; `next_event_ordinal`; started_at; terminal_at. `UNIQUE(admission_id, ordinal)`. `UNIQUE(id, admission_id)` is referenced by WVW-08. A partial unique index allows one attempt in `running` or `sealed` per admission. A `prepared-opening` admission never has an attempt: the admitting function refuses one, and WVW-09 proves it. DUR adds the execution and finance columns at step 5 |
| `story_play_command` | PK `(actor_user_id, command_key)`; `kind` (`launch \| decision \| opening-start \| retry`); `intent text` (complete escaped canonical JSON; exact equality is authoritative). Free-text fields (premise, direction, chosen intention text) appear in the intent as content digests, with their bodies in `story_play_content`, so erasure reaches them and replay equality is unchanged; `intent_digest`; story_id, admission_id, attempt_id; created_at ([§2.1](../../../../designs/committee/first-playable/CONVERGENCE.md#21-command-receipts)) |
| `story_play_content` | PK `(story_id, digest)`; `media_type`; `byte_length`; `body` (NULL once erased); `erased_at`; `class` (`authoritative \| optional`; any authoritative reference sets `authoritative`, and it is never downgraded). CHECK `(body IS NULL) = (erased_at IS NOT NULL)`. This is the story's single body store for working revisions, retained drafts and evidence ([§4.1](../../../../designs/committee/first-playable/CONVERGENCE.md#41-records-story-play)) |
| `working_set`, `working_file`, `working_receipt` | As in [WSP E2](../../../../designs/open/workspace/E2-CONSOLIDATED.md) §3, with a `working_set.attempt_id` FK, except that `working_file` holds no body: it points at its current revision (`current_revision_seq`) |
| `story_play_working_revision` | PK `(working_file_id, revision_seq)`; `state` (`live \| removed \| discarded`); `content_digest` (FK to `story_play_content(story_id, digest)`, non-null exactly when `live`). Append-only, written in the same transaction as each working mutation. Nothing is deleted after settlement ([§3.2–3.3](../../../../designs/committee/first-playable/CONVERGENCE.md#32-commitpublication-order)) |
| `story_play_tool_effect` | PK `(attempt_id, effect_key)`; `ordinal`; `tool_name`; `tool_version`; `input_digest`; `effective_input_digest`; `status`; `receipt_ref`; `served_observations jsonb` (`{scope, document_id, revision, range}`); `result_digest`; timestamps ([§4.1](../../../../designs/committee/first-playable/CONVERGENCE.md#41-records-story-play)) |

`ordinal` and `revision_seq` are allocated under the attempt row lock (or the set lock), held until the writing transaction commits, so allocation order equals visibility order.

## Operations (internal unless stated)

- **Admission (provider-free body).** `admitInTransaction(tx, command)` runs the provider-free T0 order of [§2.2](../../../../designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0):
  1. the command-key lock `pg_advisory_xact_lock(STORY_COMMAND_LOCK_CLASS, hashtext(actor || key))`;
  2. receipt lookup: equal intent → replay; different → `operation-conflict`;
  2b. for an existing story, the story root `FOR NO KEY UPDATE` (the publication order: root, then member, then attempt), so the head, slot and base-kind checks cannot race a publication;
  3. the purpose-specific step:
     - launch: `createStoryInTransaction` (a `replayed` result re-reads the receipt, §2.2);
     - opening: the foundation is the head, the policy is `hold` or `opening_block` is set, and the slot is free;
     - continuation: `expectedPublicationId` is the playable head and the option is offered;
     - retry: the predecessor is `failed_known`;
  4. the admission or attempt, with `configuration_revision` from `readCaptureForAdmission`;
  5. the receipt.

  There is no quote verification (an API-layer concern) and no Usage step. Step 5 inserts the finance steps around this body. Not exported.
- **Fence (writes).** `fence(tx)` runs `requireCurrentParticipant(…, 'play')` (member row `FOR SHARE`), then locks the attempt `FOR NO KEY UPDATE`, requiring `running` and the exact `executor_ref`. Otherwise it throws `AuthorityDenied`. `FOR NO KEY UPDATE` does not conflict with the `FOR KEY SHARE` that FK inserts referencing the attempt take.
- **Read fence (R1-10, one rule for every read).** Locks are held only for short statements, and never during matching:
  - **Read transaction:** member row `FOR SHARE` (`can_play`), then attempt `FOR SHARE` (`running`, exact `executor_ref`), then the data. Each statement runs under `SET LOCAL statement_timeout` equal to the remaining operation deadline. A multi-page operation (grep, search) uses one such transaction per page, and its worker matching runs between them with no transaction open. Page 1 captures the set's highest `revision_seq` as a watermark; later pages resolve each working file to its latest revision at or below it (revisions are append-only), so the overlay is one consistent snapshot. The base is already fixed by `base_edition`.
  - **Effect transaction:** after the read data commits and before any result returns to the model, a short transaction takes member `FOR SHARE`, then attempt `FOR NO KEY UPDATE` (allocating the ordinal), then writes the effect row. A fence failure here returns `denied` and no result.
  - Order is always member then attempt. Reads never lock the story root, a collection root or a grant row, so no cycle with publication (root before attempt) exists.
- **Effect record.**
  - Every working, search, reference and draft operation invoked through a Story Play binding writes its `story_play_tool_effect` row in the same transaction as its receipt (writes) or its read.
  - Reads record `served_observations`.
  - A refusal decided before any effect records its status with no receipt.
  - Batch-level `not_invoked` rows for a refused mixed batch belong to the step-5 durable step path.
- **Effect resolution (R3).** `resolveWorkingEffect(db, {attemptId, executorRef, userId, effectKey, intentSha256})` is non-mutating:
  1. member row `FOR SHARE` (`can_play`);
  2. attempt row `FOR SHARE`, exact `executor_ref`, any status;
  3. receipt by `effectKey`:
     - same intent → the stored result;
     - different intent → held;
     - absent and the attempt not `running` → known no-effect;
     - absent while `running` → not found.

  WVW-08 reuses it for the seal receipt.
- **Views.** `effective_documents(W)` per WSP §3a. The candidate view masks base documents by `document_id`; scratch has no base.
- **Provider.** `workingFilesystem({db, setId, area, fence, invocation: {effectKey, intentSha256, observe}})` implements Mastra's `WorkspaceFilesystem`: read, readdir, stat (`modifiedAt = new Date(revision)`), exists, writeFile, deleteFile (tombstone), moveFile and grep. There is no `resolveAbsolutePath`.
  - Write order:
    1. `tx`;
    2. fence;
    3. set lock and `revision_seq + 1`;
    4. receipt lookup (same intent → stored result; different → held);
    5. CAS on `expectedMtime` (R1-2);
    6. content row `ON CONFLICT (story_id, digest) DO UPDATE SET class = 'authoritative' WHERE excluded.class = 'authoritative' AND story_play_content.class = 'optional'`; body and `erased_at` are never touched, so an erased digest stays erased. A write whose digest is already erased is refused `content-erased` (known-no-effect), so the model never reads back its own write as erased;
    7. revision row;
    8. `working_file.current_revision_seq`;
    9. effect row;
    10. receipt.
  - After commit it reports `observe({kind: 'known-applied'})`. Each refusal before a write reports `known-no-effect`.
- **Selection.** `listChanges`, `discard(…)` with `path_occupied`, and `captureSelected(tx, setId, selection)` over the change list (R1-1; scratch refused).
- **Search and grep over the overlay:**
  - the base edition (masked via WVW-02) plus the bodies of the working revisions;
  - ranking with `rankWorkingBodies` per chunk, merged in WVW-02 order before `limit` (R1-7);
  - bounded execution and the tool surface: [group README, grep safety](../README.md#grep-safety-retwspfnd). The executor is generic Collections code with no Story Play knowledge. WVW-07 T05 carries it because WVW-02 is joined and closed; the Collections owner (the construction coordinator) reviews that part at join.
- **Local tools.** `move_file`, `list_changes` and `discard_change`, bound with `bindLocalTool` (strict objects). The write tools take `context.effectKey`.
- **Read observations (PD-9).** `observationReadTracker` records the served revision, never the post-read `stat`.
- **Content and erasure:**
  - `putContent(tx, storyId, body, mediaType, class)` returns the digest, with the class upgrade above. A re-insert of an erased digest keeps the tombstone.
  - A read that reaches an erased body returns the recoverable class `content-erased` with the digest and no bytes.
  - `eraseContent(tx, storyId, reference)` resolves a draft, working revision or effect to its digest, nulls the body and sets `erased_at`. Referencing rows read as erased.
  - Not exported: its invoking authority, the player-data-lifecycle owner, is not built yet, and the Temporal part belongs to step 5 ([§3.3](../../../../designs/committee/first-playable/CONVERGENCE.md#33-drafts-working-files-and-fork-owner-direction-od-w6-4)).

**Quotas** (PD-6):

| Quota | Limit |
| --- | --- |
| Open sets per story | 8 |
| Entries per set | 512 |
| Per file | 8 MiB |
| Candidate-area live bytes | 8 MiB |

**Not here:**
- WVW-08: publication relations, sealing, retained drafts, at-hand, archive and published-passage protection.
- Step 5 and later: durable steps, Usage, Temporal and routes.

**Manifest and migration (R1-13).** The worker creates `package.json` (name, exports `.` and `./db` only, scripts) together with the first source on the Change branch. The custodian adds the dependency block and the lockfile on that branch before the first build. T06 adds `@offscreen/story-play: workspace:*` to `tools/db-migrations/package.json`, plus the registry re-export.

[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
