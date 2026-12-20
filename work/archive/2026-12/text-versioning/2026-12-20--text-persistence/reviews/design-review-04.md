# Review 04: Text Persistence TP-E1, two owner corrections (focused, by impact)

Recorded unchanged by the integrator from the read-only reviewer's report.

**Binding.** Candidate 0574388e9 on design/text-persistence. The prior approved revision is e4ebf402d and the baseline is a8bd45047. The document is work/open/text-persistence/PROPOSAL.md, read in the worktree /home/dskul/projects/offscreen-rpg-text-persistence. Role: independent design reviewer, read-only. Date: 2026-12-20. Scope is only (1) the tombstone-aware check with the guard's live to erased transition, and (2) scope integrity by key propagation. Nothing else was reopened.

## Evidence

- Schema block, PROPOSAL.md lines 72-97 (checks at lines 94-96). Guard transition at line 117. Key-propagation table at lines 103-112. Migration scope step at line 245. DC references at lines 100 and 207-208.
- Story Play tables: packages/domain/story-play/src/db/tables/records.ts (single-column FKs for attempt_id, input_text_id, result_text_id, step_id, text_id).
- Insert sites under /home/dskul/projects/offscreen-rpg-text-persistence/packages/domain/story-play/src: commands/admit.ts:137, model-call/store.ts:46, workspace/file-commit.ts:47 and :85, workspace/tool-calls.ts:47, workspace/tool-results.ts:79.

## Item 1: tombstone-aware check. Confirmed.

- **Erasure of any row satisfies all three checks.** Take any live row (raw, zstd, or zstd-delta at any depth) and apply the guard transition (erased_at set, payload and base_id null, everything else unchanged).
  - `(payload is null) = (erased_at is not null)`: both sides are true.
  - `erased_at is not null or (encoding='zstd-delta') = (base_id is not null)`: the first disjunct is true.
  - `erased_at is not null or base_id is not null or depth = 0`: the first disjunct is true.
  - So the delta depth 3 case from the owner's table now passes. The prior contradiction is removed.
- **The same holds for the other erased-row write.** `putTexts` in an erased scope stores a row already erased: encoding name kept, depth 0, no frame, no base. All three checks pass for it as well.
- **No live row can violate the old invariant.** Every disjunct is guarded by `erased_at is not null`, so for a live row the check reduces to `base_id is not null or depth = 0`, which is the old invariant. Tombstones are the only rows it exempts.
- **Side effects.**
  - Delta tombstones with `base_id` null and depth above 0 are legal. Readers are unaffected, because `readTexts` follows `base_id` and an erased row ends the chain as `erased`.
  - Erasing a base does not break dependents. The base clears its own `base_id`, and the dependent's composite FK to the base is unaffected under RESTRICT.
  - Erasing a dependent clears its `base_id` and releases the base.
- **Not proven (UNKNOWN).** The check list is not proven to be exhaustive against the real DDL, since this is a design text. The proposal's "erasure-across-encodings tests" (summary table, line 361) are the proof and are NOT RUN.

## Item 2: key propagation. Sound in design, with defects in the text.

**Transaction and lock order.** Composite FKs add no lock beyond the ordinary FK row-share locks on the parent. The writers I read (model-call, file-commit, tool-results) already take `lockStoryRoot` before `putText`, and that order is unchanged. FK checks run at insert time after that lock. I did not verify this against PostgreSQL behavior at runtime (UNKNOWN).

**Insert sites.**

- admit.ts: `input.storyId` is in scope (lines 97 and 125), so `story_attempt.story_id` is available. OK.
- model-call/store.ts: `input.storyId` is in scope (line 43). OK.
- file-commit.ts: `ctx.storyId` is in scope for both the revision and tool-call inserts. OK.
- tool-results.ts: `scope.storyId` is in scope. OK.
- **workspace/tool-calls.ts:47: no `storyId` appears in the file.** It is a bulk insert of `not_invoked` calls from `attemptId` alone, and it uses `db` rather than a visible `lockStoryRoot` transaction. The proposal's claim that "every insert site already holds the story id" (line 112) is therefore unverified or false for this site.

**DC closure.**

- `collection_document_version (collection_id, body_text_id)` and `collection_search_text (collection_id, text_id)` are explicit at line 100. Both close cross-collection references.
- **`collection_search_chunk` has no stated composite reference.** It is keyed by `text_id` (line 208), but neither a composite FK to `stored_text` nor to `collection_search_text(collection_id, text_id)` is written down. The owner's task asks that it be closed.

**Nullable references and MATCH SIMPLE.**

- `(story_id, result_text_id)` with a null `result_text_id` is skipped under MATCH SIMPLE. This is standard PostgreSQL behavior from knowledge, and the negative test must prove it.
- `story_id` is NOT NULL in every one of these tables, so a null text column is the only way to skip the check, which is intended.
- **`story_workspace_revision` keeps its FK `(attempt_id, tool_call_key) → story_tool_call(attempt_id, effect_key)`** (records.ts:138-141). Its attempt is already tied to the story by the new composite key, so no leak. The proposal should say so.

**Migration.** The backfill is chained (step to attempt, then to call and revision), and mismatches stop the migration and are never repaired. That is the right rule. The "stop" outcome must also cover an orphan chain where `story_attempt.step_id` has no step. This is implied but not stated.

## Findings

| ID    | Severity | Finding                                                                                                                                                                                                                                                                                                                                                                                             |
| ----- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R4-M1 | Medium   | The insert-site claim is unverified for workspace/tool-calls.ts:47. This is the one site with no `storyId` in the file, and it does not visibly run under `lockStoryRoot`. It needs a `storyId` parameter from its caller, or the proposal must name where it comes from. The statement "transaction boundaries and lock order do not change" must then be tied to the actual caller, not asserted. |
| R4-M2 | Medium   | `collection_search_chunk`'s relational scope closure is not specified. This is a specification gap against the owner's requirement, not a design flaw.                                                                                                                                                                                                                                              |
| R4-L1 | Low      | State explicitly that the tool-call-to-revision FK and the orphan-step case are covered. The negative-test list should include a cross-story case for each of the five Story Play single-column references, with a null-reference positive case.                                                                                                                                                    |

No Critical or High findings.

## Closure criteria

- **R4-M1.** The proposal names the `storyId` source for the `tool-calls.ts` insert, with the caller's transaction and lock if any. It states that the `lockStoryRoot` to `putText` order is unchanged at every site. Alternatively, a source note records that the caller already holds the story id.
- **R4-M2.** Add the composite reference for `collection_search_chunk` (to `stored_text(scope_id, id)` or to `collection_search_text(collection_id, text_id)`) with a negative test.
- **R4-L1.** Optional wording.

M1 and M2 are fixable in baselining and do not need a new design pass.

## Limits

This is a document-and-source reading. I did not execute PostgreSQL, the migration, or any test. I did not read the full set of insert-site callers. The MATCH SIMPLE and FOR SHARE semantics come from knowledge, not tests. Only about 4 files and 2 greps were examined.

## Verdict

**APPROVED WITH CONDITIONS.** Both corrections are architecturally sound. The tombstone check is correct for every encoding and depth, and no live row can violate the old invariant. The key propagation is the conventional design. Resolve R4-M1 and R4-M2 during baselining, with reviewer confirmation by impact on the affected paragraphs only.

Next consumer: the tech lead (TP-01 baselining).
