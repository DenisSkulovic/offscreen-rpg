# WVW-07 | Story Play admission, working custody and content

**State: DONE at source scope (2026-12-06).** Commissioned with WVW-08/09 as one batch (owner, 2026-12-06, packets `4cd7d4820`); independently reviewed (ACCEPT), corrected and confirmed; joined on `implementation/domain-wave-v`. Receipt in [PROOF](PROOF.md#construction-receipt-2026-12-06). Group-acceptance proof rows not yet run are listed there; no paid inference, production migration, deployment or integration into main.** [Group](../../../../open/wave-v-writer/README.md). Branch `change/wvw-07-story-play-working`. Depends on WVW-02 (edition provider, masking, `extractLines`), WVW-04 (`requireCurrentParticipant`, `createStoryInTransaction`, `readCaptureForAdmission`; this Change adds the Stories exports `lockStoryRoot` and `readCurrentParticipant`, see T02) WVW-05 (bindings, `settleInvocation`, `classifyMastraResult`) and WVW-10 (`@offscreen/text-versioning` codec: `encodeFull`, `encodeDelta`, `deltaAllowed`, `acceptDelta`, `decodeChain`, `digestOf`, `CHAIN_POLICY`, `CodecBusyError`, `CorruptContentError`; Collections storage).

**Outcome.** A new package `packages/domain/story-play` (`@offscreen/story-play`), with `src/{db,admission,attempts,working,content,effects}/`. Everything is inactive and fixture-only. No route, Activity, Worker registration, or exported admission or publish operation exists. Tests reach the internal bodies by relative import (PD-2).

## Relations (migration owned by this Change)

| Relation | Contract |
| --- | --- |
| `story_play_admission` | id; story_id; `purpose` (text with CHECK, like every enum-valued column here and in WVW-08, so generated and referencing columns have identical types) (`initialization \| opening \| continuation \| prepared-opening`); `base_sequence`; `publication_sequence` `GENERATED ALWAYS AS (base_sequence + 1) STORED`; `publication_kind` `GENERATED ALWAYS AS (CASE purpose WHEN 'initialization' THEN 'foundation' ELSE 'passage' END) STORED`; `publication_provenance` `GENERATED ALWAYS AS (CASE purpose WHEN 'prepared-opening' THEN 'authored' ELSE 'generated' END) STORED` (PostgreSQL 18 defaults generated columns to VIRTUAL, which cannot be a unique or FK target, so `STORED` is required); `base_kind` (`foundation \| passage`, NULL exactly at base 0); `opening_policy` (`continue \| hold`, non-null exactly for initialization); `opening_block` (`funding_unavailable \| consent_expired`, initialization only); `chosen_option_ordinal` (non-null exactly for continuation); member_id; `configuration_revision` (FK to `story_configuration(story_id, revision)`); `intent text`; created_at. `UNIQUE(story_id, base_sequence)`. `UNIQUE(id, story_id, publication_sequence, publication_kind, publication_provenance)` is referenced by WVW-08, so the database ties a publication's slot, kind and provenance to its admission's purpose. CHECKs: base 0 exactly for initialization and prepared-opening; `base_kind = foundation` exactly for opening and `passage` exactly for continuation ([shared contracts §1.1](../../../../../designs/committee/first-playable/CONVERGENCE.md#11-admission)). WVW-08 installs the composite FK from `(story_id, base_sequence, base_kind)` to the base publication |
| `story_play_attempt` | id; admission_id; ordinal; `status` (`running \| sealed \| published \| failed_known \| held`); `executor_ref`; `sealed_digest`; `sealed_proposal jsonb` (rows, paths and digests only: a direct passage text is stored in `story_play_content` and referenced by digest); `recovery_ref`; `next_event_ordinal`; started_at; terminal_at. `UNIQUE(admission_id, ordinal)`. `UNIQUE(id, admission_id)` is referenced by WVW-08. A partial unique index allows one attempt in `running` or `sealed` per admission. A `prepared-opening` admission never has an attempt: the admitting function refuses one, and WVW-09 proves it. DUR adds the execution and finance columns at step 5 |
| `story_play_command` | PK `(actor_user_id, command_key)`; `kind` (`launch \| decision \| opening-start \| retry`); `intent text` (complete escaped canonical JSON; exact equality is authoritative). Free-text fields (premise, direction, chosen intention text) appear in the intent as content digests, with their bodies in `story_play_content`, so erasure reaches them and replay equality is unchanged; `intent_digest`; story_id, admission_id, attempt_id; created_at ([§2.1](../../../../../designs/committee/first-playable/CONVERGENCE.md#21-command-receipts)) |
| `story_play_content` | PK `(story_id, digest)`; `media_type`; `byte_length`; `encoding` (`raw \| zstd \| zstd-delta`); `base_digest` (FK `(story_id, base_digest)` → `(story_id, digest)`, NO ACTION; NULL for a full frame and a tombstone); `depth`; `chain_bytes`; `payload bytea STORAGE EXTERNAL` (NULL once erased); `erased_at`; `class` (`authoritative \| optional`; upgrade-only). Index `(story_id, base_digest)`. CHECKs: `(payload IS NULL) = (erased_at IS NOT NULL)`; `(encoding = 'zstd-delta') = (base_digest IS NOT NULL)` for live rows. Privileges: `REVOKE UPDATE, DELETE ON story_play_content FROM game_runtime`, then `GRANT UPDATE (encoding, base_digest, depth, chain_bytes, payload, erased_at, class) ON story_play_content TO game_runtime` (the 0005:117 revoke and 0003:126 column-grant precedents); a row lock (`FOR NO KEY UPDATE`, `FOR UPDATE`, `FOR SHARE`) needs that column grant. The runtime role has no `DELETE`; whole-story deletion belongs to a future privileged owner. Tombstones carry no `root_depth_check` (Collections' root-depth rule is not copied). Encoding and chain policy are [STOR-INV-1 §7.1](../../../../../designs/open/library/STORAGE-INVESTIGATION.md#71-shape-and-rules). This is the story's single body store for working revisions, retained drafts and evidence ([§4.1](../../../../../designs/committee/first-playable/CONVERGENCE.md#41-records-story-play)) |
| `working_set`, `working_file`, `working_receipt` | As in [WSP E2](../../../../../designs/open/workspace/E2-CONSOLIDATED.md) §3, with a `working_set.attempt_id` FK, except that `working_file` holds no body: it points at its current revision (`current_revision_seq`) |
| `story_play_working_revision` | PK `(working_set_id, document_id, revision_seq)`, FK to `working_file` (whose WSP E2 key is `(working_set_id, document_id)`); `story_id` for the same-story content FK, set by the write path under the fence; `state` (`live \| removed \| discarded`); `content_digest` (FK to `story_play_content(story_id, digest)`, non-null exactly when `live`). Append-only, written in the same transaction as each working mutation. Nothing is deleted after settlement ([§3.2–3.3](../../../../../designs/committee/first-playable/CONVERGENCE.md#32-commitpublication-order)) |
| `story_play_tool_effect` | PK `(attempt_id, effect_key)`; `ordinal`; `tool_name`; `tool_version`; `input_digest`; `effective_input_digest`; `status`; `receipt_ref`; `served_observations jsonb` (`{scope, document_id, revision, range}`); `result_digest`; timestamps ([§4.1](../../../../../designs/committee/first-playable/CONVERGENCE.md#41-records-story-play)) |

`ordinal` and `revision_seq` are allocated under the attempt row lock (or the set lock), held until the writing transaction commits, so allocation order equals visibility order.

## Operations (internal unless stated)

- **Admission (provider-free body).** `admitInTransaction(tx, command)` runs at READ COMMITTED (launch calls `createStoryInTransaction`, whose `requireAdoptableEdition` refuses any other isolation; launch also indexes up to 64 MiB under the source collection root, a recorded latency cost). WVW-07 implements the launch (initialization and prepared-opening) and retry branches; the opening-start and decision branches read `story_publication` and are added by WVW-08 T04b. It runs the provider-free T0 order of [§2.2](../../../../../designs/committee/first-playable/CONVERGENCE.md#22-launch-transaction-t0):
  1. the command-key lock `pg_advisory_xact_lock(STORY_COMMAND_LOCK_CLASS, hashtext(actor || key))`;
  2. for an existing story, the story root `FOR NO KEY UPDATE` through the Stories export `lockStoryRoot(tx, storyId)`, then `requireCurrentParticipant(tx, …, 'read')` (member `FOR SHARE`). This is the order every root holder uses (Stories member administration, `saveConfiguration`, publication: root, then member, then attempt), so admission cannot deadlock with them, and the head, slot and base-kind checks cannot race a publication. The participant check still precedes any receipt replay or conflict (§2.2 step 3);
  2b. receipt lookup: equal intent → replay; different → `operation-conflict`; then the shared content scope lock (a launch takes it right after `createStoryInTransaction`), because the intent's free-text fields are stored as content rows;
  3. the purpose-specific step:
     - launch: `createStoryInTransaction` (a `replayed` result re-reads the receipt, §2.2);
     - opening-start and decision: added by WVW-08 T04b (they need `story_publication`);
     - retry: the predecessor is `failed_known`;
  4. the admission or attempt, with `configuration_revision` from `readCaptureForAdmission`;
  5. the receipt.

  There is no quote verification (an API-layer concern) and no Usage step. Step 5 inserts the finance steps around this body. Not exported.
- **Fence (writes).** `fence(tx)` runs `requireCurrentParticipant(…, 'play')` (member row `FOR SHARE`), then locks the attempt `FOR NO KEY UPDATE`, requiring `running` and the exact `executor_ref`. Otherwise it throws `AuthorityDenied`. `FOR NO KEY UPDATE` does not conflict with the `FOR KEY SHARE` that FK inserts referencing the attempt take.
- **Read fence (R1-10, one rule for every read).** Locks are held only for short statements, and never during matching:
  - **Read transaction:** member row `FOR SHARE` (`can_play`), then attempt `FOR SHARE` (`running`, exact `executor_ref`), then the data. Each statement runs under `SET LOCAL statement_timeout` equal to the remaining operation deadline. A multi-page operation (grep, search) instead runs in **one `REPEATABLE READ` transaction** (required by WVW-10 `grepEdition`, which asserts it): the member and attempt checks are plain snapshot reads with **no row locks** (the member through the Stories export `readCurrentParticipant`), then the Collections pages and the working overlay are read from that one snapshot, with worker matching between pages. The snapshot makes the base and overlay consistent, so no watermark is needed, and no row lock is held while waiting or matching. A serialization failure (40001) in the opening checks is retried once. Authority is enforced by the locking effect transaction below before any result returns.
  - **Effect transaction:** after the read data commits and before any result returns to the model, a short transaction takes the **shared** content scope lock (its tool result is a content row), member `FOR SHARE`, then attempt `FOR NO KEY UPDATE` (allocating the ordinal), then writes the result content and the effect row. A fence failure here returns `denied` and no result.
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
  - Write order (the new text is encoded **before** the transaction against the captured base text, the revision the CAS token names; the digest is verified by decoding):
    1. `tx`;
    1b. the **shared** content scope lock `pg_advisory_xact_lock_shared(CONTENT_SCOPE_LOCK_CLASS, hashtext(story_id))` (every Story Play writer: scope lock, then member, then attempt, then working set);
    2. fence;
    3. set lock and `revision_seq + 1`;
    4. receipt lookup (same intent → stored result; different → held);
    5. CAS on `expectedMtime` (R1-2);
    6. content row:
       - lock the base and any existing target row in one statement, `FOR NO KEY UPDATE`, ascending digest order;
       - an erased target digest is refused `content-erased` (known-no-effect), so the model never reads back its own write as erased;
       - under the base lock, re-apply the chain policy to the stored values (base live, fewer than K = 16 live dependents, depth, chain bytes, the class base rule); if any check fails, insert a full frame (`encodeFull`) instead, so capture never fails for physical reasons;
       - insert with `ON CONFLICT (story_id, digest) DO UPDATE SET class = 'authoritative' WHERE excluded.class = 'authoritative' AND story_play_content.class = 'optional'`, upgrade-only; an upgraded row that is a delta on an optional base is re-encoded as a full frame in the same transaction (from the text in hand). Payload and `erased_at` of an existing row are never written by the conflict path;
    7. revision row;
    8. `working_file.current_revision_seq`;
    9. effect row;
    10. receipt.
  - After commit it reports `observe({kind: 'known-applied'})`. Each refusal before a write reports `known-no-effect`.
- **Selection.** `listChanges`, `discard(…)` with `path_occupied`, and `captureSelected(tx, setId, selection)` over the change list (R1-1; scratch refused).
- **Search and grep over the overlay:**
  - the base edition (masked via WVW-02) plus the bodies of the working revisions;
  - ranking with `rankWorkingBodies` per chunk, merged in WVW-02 order before `limit` (R1-7);
  - bounded execution and the tool surface: [group README, grep safety](../../../../open/wave-v-writer/README.md#grep-safety-retwspfnd). Grep `IncompleteReason` maps `scan-bytes` → `scan-limit` and `statement-timeout` → `deadline`. The executor is generic Collections code with no Story Play knowledge. WVW-07 T05 carries it because WVW-02 is joined and closed; the Collections owner (the construction coordinator) reviews that part at join.
- **Local tools.** `move_file`, `list_changes` and `discard_change`, bound with `bindLocalTool` (strict objects). The write tools take `context.effectKey`.
- **Read observations (PD-9).** `observationReadTracker` records the served revision, never the post-read `stat`.
- **Content and erasure:**
  - `putContent(tx, storyId, {text, base?}, mediaType, class)` is the single insert path above (parentless content is a full zstd frame). It requires the shared scope lock already held. An authoritative reference by digest alone triggers the upgrade; without the text in hand, the row's own chain is decoded under the row lock.
  - **Reads** decode with one recursive query (at most 33 rows, applied in recursion order) and `decodeChain`, which verifies the digest. An erased body returns the recoverable class `content-erased` with the digest and no bytes. A missing base or mismatch is `corrupt` (fail closed, nothing substituted). `CodecBusyError` maps to the recoverable `busy`.
  - `eraseContent(db, storyId, reference)` opens **its own** transaction and is never called inside one that holds domain or content locks. Order: exclusive content scope lock first; every affected attempt `FOR NO KEY UPDATE` and every affected working set, each in id order; then the base, the target `FOR UPDATE`, then the target's live direct dependents in digest order (at most K). Each dependent is re-encoded against the base, or as a full frame when the base is erased, at its cap, class-forbidden, or the new `chain_bytes` would exceed the stored value. The target's `payload` and `base_digest` are nulled and `erased_at` set. Already-erased is a no-op. Referencing rows read as erased. Invariant I-1 (no live row has an erased base) holds.
  - Not exported: its invoking authority, the player-data-lifecycle owner, is not built yet, and the Temporal part belongs to step 5 ([§3.3](../../../../../designs/committee/first-playable/CONVERGENCE.md#33-drafts-working-files-and-fork-owner-direction-od-w6-4)).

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
