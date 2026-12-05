# WVW-07 | Story Play working custody

**State: PLANNED. Not commissioned and not reviewed.** [Group](../README.md). Branch `change/wvw-07-story-play-working`. Depends on WVW-02 (edition provider, masking, `extractLines`), WVW-04 (`requireCurrentParticipant`, capture) and WVW-05 (bindings, `classifyMastraResult`).

**Outcome.** A new package `packages/domain/story-play` (`@offscreen/story-play`), `src/working/` and `src/attempts/`.

**Tables:**

- `story_play_admission`: id, story_id, `base_sequence`, `purpose` (`initialization` or `continuation`), member_id, `intent text`, `configuration_revision`; `UNIQUE(story_id, base_sequence)`;
- `story_play_attempt`: id, admission_id, ordinal, `status` (`running`, `sealed`, `published` or `failed_known`), `executor_ref`, `sealed_proposal jsonb` (nullable); partial unique "one live attempt per admission";
- `working_set`, `working_file`, `working_receipt` exactly as in [WSP E2](../../../../designs/open/workspace/E2-CONSOLIDATED.md) §3, with `working_set.attempt_id` FK.

**No production admission.** Admission and attempt rows are inserted only by test fixtures in this group. T0 decision admission is held for step 5 (PD-2).

**Working operations:**

- **Fence.** `fence(tx)` runs `requireCurrentParticipant(tx, …, 'play')`, then locks the attempt `FOR UPDATE` and requires `running` with the exact `executor_ref`. Otherwise it throws `AuthorityDenied`.
- **Views.** `effective_documents(W)` per WSP §3a: the candidate view masks base documents by `document_id`; scratch has no base.
- **Provider.** `workingFilesystem({db, setId, area, fence, invocation})` implements Mastra's `WorkspaceFilesystem`: read, readdir, stat (`modifiedAt = new Date(revision)`), exists, writeFile, deleteFile (a tombstone), moveFile and grep.
  - There is no `resolveAbsolutePath`.
  - Write order: `tx` → `fence` → set lock and `revision_seq + 1` → receipt lookup (same intent returns the stored result; a different intent is held) → CAS on `expectedMtime` → write → receipt.
- **Selection.** `listChanges`, `discard(…)` with `path_occupied`, and `captureSelected(tx, setId, selection)` over the change list, so removals are selectable (R1-1; scratch refused).
- **Search over the overlay.** Search and grep combine the base edition (masked via WVW-02) with the working rows.
- **Local tools.** `move_file`, `list_changes` and `discard_change` are bound with `bindLocalTool` (strict objects).
- **Read observations (PD-9).** `observationReadTracker`, a Mastra `FileReadTracker`, keeps `{scope, document_id, revision}` and records the **served** revision, never the post-read `stat`.

**Quotas** (policy values, PD-6):

| Quota | Limit |
| --- | --- |
| Open sets per story | 8 |
| Entries per set | 512 |
| Per file | 8 MiB |
| Candidate-area live bytes | 8 MiB |

**Not here:** publication, retained drafts, documents at hand and writer composition (WVW-08).


## R1 corrections

These bind over any conflicting text above; the contracts are in the [group README](../README.md#review-corrections-r1-independent-audit-of-6bec7e47f-2026-12-05).

- **R1-1, R1-2:** selection and CAS token as specified there.
- **R1-6:** the provider calls `observe` with `known-applied` (receipt id) after commit, and with `known-no-effect` for every refusal made before a write.
- **R1-10 (corrected in R2):**
  - every read first takes `FOR SHARE` on the member row (`can_play`), then on the attempt row (`running`, exact `executor_ref`), in that order, before reading any data;
  - the fence precedes the receipt lookup, and the receipt lookup precedes CAS.
  - Native two-connection proof: a share-locked read blocks a revocation until it commits; a revocation committed first makes the next read `denied` with no content; a removed participant's replay is denied.
  - Contract: group README R1-10.
- **R1-12:** writes, moves and deletes of an earlier publication's passage document are refused (`published-passage`, known-no-effect).
- **R1-13:** the custodian creates the manifest immediately before dispatch. The migration Change adds `@offscreen/story-play` to `tools/db-migrations/package.json`.

[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
