# WVW-07 | Story Play working custody

**State: PLANNED, corrected through R3 (2026-12-05). Not commissioned; re-review pending.** [Group](../README.md). Branch `change/wvw-07-story-play-working`. Depends on WVW-02 (edition provider, masking, `extractLines`), WVW-04 (`requireCurrentParticipant`, capture) and WVW-05 (bindings, `classifyMastraResult`).

**Outcome.** A new package `packages/domain/story-play` (`@offscreen/story-play`), `src/working/` and `src/attempts/`.

**Tables:**

- `story_play_admission`: id, story_id, `base_sequence`, `purpose` (`initialization` or `continuation`), member_id, `intent text`, `configuration_revision`; `UNIQUE(story_id, base_sequence)`;
- `story_play_attempt`: id, admission_id, ordinal, `status` (`running`, `sealed`, `published` or `failed_known`), `executor_ref`, `sealed_proposal jsonb` (nullable); partial unique "one live attempt per admission";
- `working_set`, `working_file`, `working_receipt` exactly as in [WSP E2](../../../../designs/open/workspace/E2-CONSOLIDATED.md) §3, with `working_set.attempt_id` FK.

**No production admission.** Admission and attempt rows are inserted only by test fixtures in this group. T0 decision admission is held for step 5 (PD-2).

**Working operations:**

- **Fence (writes).** `fence(tx)` runs `requireCurrentParticipant(tx, …, 'play')` (member row `FOR SHARE`), then locks the attempt `FOR UPDATE` and requires `running` with the exact `executor_ref`. Otherwise it throws `AuthorityDenied`.
- **Read fence (R1-10).** Every read (`readFile`, `readdir`, `stat`, `exists`, `grep`, search, `list_changes`) runs in its own transaction that first takes the member row `FOR SHARE` (`can_play`), then the attempt row `FOR SHARE` (`running`, exact `executor_ref`), before reading any data. The order is member then attempt, as in the global order (WVW-04).
- **Effect resolution (R3).** `resolveWorkingEffect(db, {attemptId, executorRef, userId, effectKey, intentSha256})` is non-mutating:
  1. member row `FOR SHARE` (`can_play`);
  2. attempt row `FOR SHARE`: exact `executor_ref`, **any** status (`running`, `sealed` or `published`);
  3. look up the receipt by `effectKey`:
     - found with the same intent → the stored result;
     - found with a different intent → held;
     - not found and the attempt is no longer `running` → known no-effect, because every working write requires `running` under the fence;
     - not found while `running` → not found (the caller may retry the operation).

  It never reopens or modifies the attempt. WVW-08 reuses it for the seal receipt.
- **Views.** `effective_documents(W)` per WSP §3a: the candidate view masks base documents by `document_id`; scratch has no base.
- **Provider.** `workingFilesystem({db, setId, area, fence, invocation: {effectKey, intentSha256, observe}})` (from the WVW-05 binding context) implements Mastra's `WorkspaceFilesystem`: read, readdir, stat (`modifiedAt = new Date(revision)`), exists, writeFile, deleteFile (a tombstone), moveFile and grep.
  - There is no `resolveAbsolutePath`.
  - Write order: `tx` → `fence` → set lock and `revision_seq + 1` → receipt lookup by `effectKey` (same intent returns the stored result; a different intent is held) → CAS on `expectedMtime` (R1-2 token rule) → write → receipt.
  - After commit, `observe({kind: 'known-applied', …receipt id})`. For every refusal decided before a write, `observe({kind: 'known-no-effect'})` (R1-6).
- **Selection.** `listChanges`, `discard(…)` with `path_occupied`, and `captureSelected(tx, setId, selection)` over the change list, so removals are selectable. Path entries and `{removed: basePath}` entries are handled per R1-1; scratch is refused.
- **Search over the overlay.** Search and grep combine the base edition (masked via WVW-02) with the working rows. Working rows are ranked with WVW-02 `rankWorkingBodies`, which works per chunk, so an 8 MiB working body never builds a whole-body vector. Results merge under the WVW-02 order before `limit` (R1-7).
- **Local tools.** `move_file`, `list_changes` and `discard_change` are bound with `bindLocalTool` (strict objects). The write operations (`move_file`, `discard_change`) take `effectKey` from the operation's fourth `context` parameter (WVW-05), and `intentSha256` per WVW-05.
- **Read observations (PD-9).** `observationReadTracker`, a Mastra `FileReadTracker`, keeps `{scope, document_id, revision}` and records the **served** revision, never the post-read `stat`.

**Quotas** (policy values, PD-6):

| Quota | Limit |
| --- | --- |
| Open sets per story | 8 |
| Entries per set | 512 |
| Per file | 8 MiB |
| Candidate-area live bytes | 8 MiB |

**Not here:** publication, retained drafts, documents at hand, writer composition and **published-passage protection** (WVW-08). The protection needs `story_publication_document`, which WVW-08 creates. WVW-08 may edit this package's working provider.

**Manifest and migration (R1-13).** On the Change branch, in the Change worktree, the worker creates the package's `package.json` (name, exports, scripts) together with its first source. The custodian adds the dependency block and the lockfile update on that same Change branch before the first build. Nothing is committed to the integration branch for a package before its Change joins. T06 adds `@offscreen/story-play: workspace:*` to `tools/db-migrations/package.json`.



[TASKS](TASKS.md) · [SOURCE-MAP](SOURCE-MAP.md) · [PROOF](PROOF.md).
