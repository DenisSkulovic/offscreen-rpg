# Design review 02: versioned text persistence (E1, revision 2), re-review by impact

Recorded unchanged by the integrator from the read-only reviewer's report.

**Binding.** Candidate `20afb5712`. Prior candidate `c46a630dc` (review 01, Changes requested). Baseline `main` `a8bd45047`. Branch `design/text-persistence`. Proposal `work/open/text-persistence/PROPOSAL.md`. Scope: re-review by impact of H1-H4, the restated D4, the withdrawn D2, the changed contracts and regressions from the corrections. Role: independent design reviewer (same reviewer as review 01), read-only. Date: 2026-12-19.

**Verdict: Approved.** No Critical or High finding remains in scope. The owner's baseline decisions D1, D3 and D4 are still the owner's (see "Owner matters"). This approval grants no authority.

## Evidence and limits

- I re-read the whole revised proposal, including the disposition table. I did not run `git diff`.
- I re-used these source facts from review 01:
  - `lockStoryRoot` is `FOR NO KEY UPDATE` on the story row, and both `eraseStory` and `settle` take it.
  - DC `commitEdit` takes `lockRoot` before `writeContents`.
  - Migration 0022 grants SP `UPDATE (base_id, payload, erased_at)` on `story_text`.
  - Migration 0005 revoked `UPDATE, DELETE` on `collection_content` from the runtime.
  - Migrations contain no triggers.
- NOT re-verified this pass:
  - That every `putText` call site in SP runs after `lockStoryRoot`. I confirmed that `settle`, `store`, `file-commit` and `tool-results` do. I did not confirm `publish-prepared` and `publish-proposal` (see M1).
  - The `deployment.md` and `ROADMAP.md` citations behind the data status.
  - That the codec package may depend on `@offscreen/db`.
  - That `drizzle-orm` and `@offscreen/db` are free of top-level `await`, so TV-16 holds.
  - PostgreSQL behavior by experiment. The reasoning below uses my knowledge. The READ COMMITTED claim (each statement after the lock sees all prior commits) is standard.

## Former blocking findings

| ID  | Result                                        | Reason                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | Closed                                        | Row locks, the extra grant columns and the trigger are gone. The caller-serialization contract is stated and matches source. D4 now says its real necessity: the grant equals SP's existing one, and DC newly gains it. The late-write cause is corrected: the lock is not the gap, the missing erased marker is.                                                                                                                                       |
| H2  | Closed                                        | `eraseTexts` and materialization are removed. DC-66 stays `not built` and records three open questions: occurrence versus content, handling surviving dependents, and `CodecBusyError` with time bounds. D2 is withdrawn. DC keeps today's digest reuse, so the A to B to A counterexample no longer changes behavior.                                                                                                                                  |
| H3  | Closed                                        | The scope-upsert path is specified and sound given serialization. `putTexts` inserts the scope row if absent, then reads `erased_at` in a new statement. `eraseScope` upserts with `coalesce`, which covers an empty scope, then tombstones in a new statement. The tests are named: an empty scope erased then written, and a write after erasure. The earlier `NO KEY UPDATE` versus `KEY SHARE` concern vanishes, since no shared scope lock exists. |
| H4  | Closed, with the owner's confirmation pending | Reference-level and derived-row assertions and an abort case are added. The data-status evidence is now cited, but I did not verify the citations. D3 stays an owner decision.                                                                                                                                                                                                                                                                          |

## Regression check (changed contracts)

- **`liveTextsByDigest`.** It preserves DC's reuse and keeps search text and chunks one per distinct body. That also settles earlier M2. Tombstones are excluded from reuse, so an erased text is never revived through reuse. Under DC's lock the lookup and the write are consistent.
- **Grants without a trigger.** It is internally consistent. I find no new unsafe state.
- **Caller contract.** It is the same property both consumers have today.
- **No regression found** in the migration order, the composite foreign keys or the erased-write path.

## Findings (all deferred, none blocking)

- **M1 | Medium | The caller contract is unenforced.**
  - The store cannot check that the caller holds the serializing lock.
  - I confirmed only four of SP's six `putText` call sites; the publication two I did not read.
  - Closure for the plan (TP-01/TP-03): list every write and erase call site with the lock it runs under. Add a test or review checklist for any new consumer. The proposal's own risk entry already covers a future consumer.
- **M2 | Medium | The erased-write signal is unspecified.**
  - `putTexts` returns only ids. A late `settle` stores its output already erased but cannot learn that. `settle` still returns `{ kind: 'accepted', resultText }` from memory to the step flow.
  - Whether downstream code then uses that text, or the attempt (already failed `cancelled` by `eraseStory`) blocks it, I did not verify.
  - The late-write test proves the stored state. It does not prove the in-memory flow.
  - Closure: TP-01 states what a consumer does when its scope is erased, for example a returned flag or a re-read, and tests it for settlement.
- **M3 | Medium | "Never revived" is a rule, not a database guarantee.**
  - The runtime grant `UPDATE (base_id, payload, erased_at)` lets a buggy statement set `erased_at` back to null with a payload. The check constraint allows that. The same holds for `text_scope.erased_at`, which the late-write fix now relies on.
  - SP carries the same exposure today. D4 states it honestly.
  - Specify it as the store's invariant in CONTRACT.md and test that the store's own paths never clear it. The owner decides whether grant-level enforcement matters (D4).
- **M4 | Medium | The migration's erased-scope heuristic is lossy.**
  - Step 3 marks a scope erased when all its texts are erased. A story erased before it had texts, or one with a live late-written text from the existing defect, is not marked.
  - Dev data only. Define it as "at least one text and all erased" and record the limit in the migration comment.
- **L1 | Low.** An erased-on-write row still needs an `encoding` (not null) and depth 0. Name the values.
- **L2 | Low.** `liveTextsByDigest` can match several live texts. Name the deterministic choice (earliest by `created_at`, then `id`). The partial index is not unique.
- **L3 | Low.** The TV-16 statement and the codec package's dependency on `@offscreen/db` are unverified. The plan checks both before TP-02.

## Owner matters (not review findings)

- **D1.** Separate or combined package. I still lean toward a separate package, so the codec stays storage-free. Non-blocking.
- **D3.** One-shot migration, depending on the data-status premise, which the owner should confirm.
- **D4.** Accepting DC's new `UPDATE` on content weakens the DC-70 wording. The recommendation is honest, and its alternative (two tables) is stated.

## Re-review

None needed unless the plan or the owner changes D1 or the grant model. The review covers only `20afb5712`; later edits need their own binding.

**Next consumer:** the owner, for baseline and D1, D3 and D4. After that, the plan, which carries M1, M2 and M4.
