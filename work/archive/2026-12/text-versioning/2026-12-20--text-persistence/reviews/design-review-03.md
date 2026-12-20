# Design review 03 | Versioned text persistence (TP-E1), revision 3

Recorded unchanged by the integrator from the read-only reviewer's report (a fresh reviewer, not the author of reviews 01 and 02).

**Binding.** Candidate f1d49ad16 on branch `design/text-persistence`. Baseline a8bd45047 (main). Proposal: `/home/dskul/projects/offscreen-rpg-text-persistence/work/open/text-persistence/PROPOSAL.md`. Scope: the five safeguards revision 3 changed (immutability guards, late work after erasure with R1–R5, migration step 4, "How DC-66 is met later", lock map and coordination table). Role: independent design reviewer. Date: 2026-12-20. This is a focused review by impact. It does not re-review what review 02 approved.

## Evidence read

- The full PROPOSAL.md at the candidate.
- Story Play source:
  - `model-call/settle.ts`
  - `progress/erase-story.ts`
  - `attempt/cancellation.ts`
  - `publication/publish-step.ts` (lines 55–135)
  - `workspace/tool-results.ts`
  - `workspace/file-commit.ts`
  - All `putText` call sites, found by grep: settle, model-call/store, publish-prepared, publish-proposal, file-commit, tool-results.
  - `commands/start-prepared.ts` (lock and create order, by grep).
  - `cancelRequestedAt` writers and readers across `packages`, by grep.
- Document Collections: DC-66, DC-67, DC-68, DC-70 and DC-94 in REQUIREMENTS.md; grep of `edit.ts` (`lockRoot` before `writeContents`).
- `text-versioning/CONTRACT.md` TV-1 to TV-3 (raw payload is the UTF-8 bytes of the text).
- `docs/system/privacy-and-data-lifecycle.md`, erasure section.
- The Entitlements retirement worktree contains `0024_entitlements_retire_daily_steps.sql`, and main has no 0024 (Glob).

## Limits (not verified)

- I had no shell, so I ran no `git diff` or `git log` of the three concurrent branches. The coordination table is therefore not verified against the diffs. I confirmed only the 0024 file in the Entitlements worktree and that main stops at 0023.
- Not read in full: `model-step.ts`, `reports.ts`, `model-call/store.ts` beyond its lock line, the `publish-*` bodies beyond `publish-step`, `managed.ts`, SP-64, SP-130, SP-131, SP-164 and SP-181 text, and the DC `edit.ts` reuse lookup body.
- Not verified: where the preview sink and the continuation are fed from in `model-step`. I rely on `settle` returning `resultText` in memory.
- PostgreSQL behaviour comes from knowledge and is marked below. Nothing was run, so no runtime behaviour is proven.

## Requirements, completeness, necessity, transition

- **Requirements.** The late-work outcome, the one-way guards and the DC-66 reach argument fit SP-130, DC-68, DC-70 and the privacy rule "erasure is not undone; settlement never depends on erased content".
- **Completeness.** Gaps are in R3-H1 and R3-M1 to R3-M4.
- **Necessity.** The guards are small and justified by D4. Nothing in scope is overbuilt.
- **Transition.** Migration step 4 is sound for what it can know. Its residual gap is acknowledged and acceptable.

## Findings

**R3-H1 (High): the store backstop does not decide what `settle` does when the store reports `erased`.**

- The proposal's primary defence in `settle` is the `cancel_requested_at` re-read. The backstop is the store storing the text erased and reporting it.
- Nothing says what `settle` does with that report. Today `settle` returns `{ kind: 'accepted', resultText }` straight from the in-memory result (settle.ts, lines 143–144). Unless the report is bound to the outcome, the continuation, preview and publication can still receive erased output while storage is clean.
- The `cancel_requested_at` flag is also narrower than the erasure fact. `eraseStory` sets it only on attempts in state `running` (erase-story.ts, lines 27–29). Other non-final attempts are failed without the flag.
- The authoritative fact is `text_scope.erased_at`, which `putTexts` already reads.
- Consequence: a late settlement whose attempt lacks the flag takes the backstop path, and the output is returned live to the agent. That breaks SP-130, which the owner asked to close.
- Closure:
  - The proposal states that `settle`, `model-call/store`, `tool-results`, `file-commit` and publication each treat `putTexts` `{ erased: true }` exactly as the cancelled outcome. That means `settled` with no result text or digest, `failed / cancelled`, no preview and no observation.
  - Alternatively, `settle` reads the scope's `erased_at` as well as the flag.
  - Add a test: attempt without the flag, scope erased, settlement returns cancelled and `model-step` returns no output.

**R3-M1 (Medium): the guard text rejects an idempotent re-erasure.**

- The `text_scope` guard admits "only `erased_at` from null to a value". `eraseScope` is an upsert whose conflict branch sets `erased_at = coalesce(existing, new)`.
- On an already-erased scope this is an UPDATE whose value does not change. A BEFORE UPDATE trigger still fires on it. I am confident that triggers fire for no-op updates, and that BEFORE INSERT triggers run before the ON CONFLICT DO UPDATE path.
- As written, a second `eraseStory` or `eraseScope` call would raise. The guards must admit an unchanged value, or `eraseScope` must avoid the UPDATE when the scope is already erased.
- Closure: state the rule, and add a guard test for "erase twice".

**R3-M2 (Medium): the claim "no change of schema" for DC-66 is false for grants and trigger.**

- The runtime grant is `UPDATE (base_id, payload, erased_at)`. The materialization rewrites a delta as a raw root. That also changes `encoding`, `depth` and `chain_bytes`.
- The CHECK constraints require `encoding = 'zstd-delta'` to match `base_id` and `depth = 0` when `base_id` is null. So encoding and depth must change in the same UPDATE.
- Building DC-66 later therefore needs a guard-trigger replacement and a wider column grant, which is a migration.
- This is not an identity, reuse or chain redesign, so the model does support DC-66. The text must say so honestly.
- The wider grant weakens "identity and frame metadata are immutable to the runtime" unless the trigger pins `scope_id`, `digest`, `byte_length` and `created_at`.
- Closure: restate the claim as "no identity, reuse or chain-model change; one guard and grant revision". Name the columns the extension updates.
- Cheap to settle now: grant `encoding`, `depth` and `chain_bytes` today, with the trigger forbidding any change on live to erased. The migration is already hand-written.

**R3-M3 (Medium): the BEFORE INSERT backstop is only as strong as the caller lock.**

- The claim "no missed check can leave readable text" holds for a path that forgot the check, under the lock. In READ COMMITTED, a trigger reading `text_scope` can miss an erasure committing concurrently if the writer does not hold the lock.
- The proposal's own risk section lists exactly that caller-contract violation.
- Credible fix, flagged as PostgreSQL knowledge to be verified in a test: the trigger reads the scope row with `FOR SHARE`. That conflicts with the UPDATE in `eraseScope`, so it is lock-independent and global-lock-free.
- Closure: either adopt it, or restate the backstop as "forgotten check, not a race".

**R3-M4 (Medium): the race tests do not cover the interleavings that decide correctness.**

- R1 covers erasure committing before settlement's transaction begins.
- Untested interleavings:
  - Erasure committing while `settle` waits for `lockStoryRoot`. The flag must be re-read after the lock, not taken from the stale `call.row`.
  - The backstop path (see R3-H1).
  - Idempotent re-erasure (R3-M1).
  - A tool-result or workspace write whose tool effect already happened. The agent must receive `cancelled`, and the call row must not point at a live text.
- R4 and R5 ("model input write") should also assert the model is not sent when the input lands erased.
- Closure: add these cases to R1–R5 as R1b, R1c and similar.

**R3-L1 (Low): the migration evidence is a code fact, not a database fact.**

- `story_attempt.cancel_requested_at` is writable by the runtime (grant in 0022). Only `eraseStory` writes it today. No other writer appears in the grep of `packages`.
- The proposal says this is so. It should say the evidence is "only writer today" and that a story erased with no texts and no running attempt is undetectable.
- The stop cases and the acceptance of that residual gap are reasonable. `eraseStory` has no application caller.
- The migration ordering (scopes, then copy, then the erasure update, with guards active) is workable. State it explicitly so the guards do not block the migration's own steps.

**R3-L2 (Low): the guard does not stop tombstoning a base that still has live dependents.**

- Whole-scope erase does this legitimately in one statement, so a per-row trigger cannot easily forbid it.
- For DC-66, the future `eraseTexts` is the only protection. Add a test then.

## Verified as sound

- **DC-66 reach.** Erasing one shared text id, with digest reuse giving every occurrence in the collection the same id, is consistent with DC-66's "no search or grep returns its text". A later identical write gets a new live id. Cross-collection withdrawal is already an open question. No redesign is needed.
- **Raw rewrite and digest check.** A raw frame is the UTF-8 bytes (TV-2). `sha256(bytea)` is built into PostgreSQL 11 and later. I am confident of this, and the proposal's digest is hex, so the comparison is `encode(sha256(payload), 'hex')`. The empty text works.
- **Trigger semantics under referential integrity.** RESTRICT composite foreign keys do not UPDATE `stored_text`, so they cannot trip the guards. This is from knowledge and is not tested.
- **Lock map.** Every `putText` call site in Story Play and `writeContents` in DC runs inside a transaction with the story or collection lock taken first:
  - `file-commit`: `lockStoryRoot` is at line 65, and `putText` at line 46 is in a helper called inside that transaction (inferred from the structure).
  - `tool-results`: the lock is at line 75.
  - `start-prepared`: create, then `lockStoryRoot`, then `publishPrepared`.
  - `settle`: finance transaction, then `lockStoryRoot`.
  - No cycle with `eraseStory`, which takes only `lockStoryRoot`.
  - No new global lock.
- **Finance independence.** Settlement reports and clearance do not read output, and R1's expected outcome is consistent with that.

## Deferred advice (not blocking)

- Make the scope's `erased_at` the single fact that settlement and writers consult. The attempt flag is then only the stop signal for the running executor.
- Specify an `erased` result for `putTexts` in each consumer's contract, as the same observable "cancelled".
- If the migration is to be generated by drizzle-kit, keep the guard triggers in a hand-written file and assert them in the registry test.
- Verify the concurrent branches by diff at planning time, since I could not.

## Verdict

**APPROVED WITH CONDITIONS.** The immutability, lock map and DC-66 model are sound. Before baseline approval, close R3-H1 (a required text change). Fix R3-M1 and R3-M2 in the same text edit, and add the tests in R3-M3 and R3-M4. Coordination remains unverified until someone runs the branch diffs I could not run.
