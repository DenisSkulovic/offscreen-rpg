# Design review 01: versioned text persistence (E1)

Recorded unchanged by the integrator from the read-only reviewer's report.

**Binding.** Candidate `c46a630dc`. Baseline `main` `a8bd45047`. Branch `design/text-persistence`. Worktree `/home/dskul/projects/offscreen-rpg-text-persistence`. Proposal `work/open/text-persistence/PROPOSAL.md`. Scope: the whole E1 proposal (schema, operations, concurrency, erasure, migration, D1-D4). Role: independent design reviewer, read-only. Date: 2026-12-19.

**Verdict: Changes requested.** Four High findings (H1-H4) block the affected scope. The direction is sound: one owner for stored text, uuid identity, and a scope-confined delta base. The blocking problems are in the concurrency and erasure mechanism, the migration premise, and the shape of D4.

## Evidence read

I read the proposal and the following source. I did not run anything.

- `packages/foundation/text-versioning/CONTRACT.md`: TV-1 to TV-25, including TV-16 (CJS `require`), TV-18 (no I/O) and the "Not required" list.
- DC `src/content/content.ts` and `src/db/tables.ts`.
- DC `src/documents/edit.ts`, which uses `lockRoot`, `writeContents`, digest-keyed `planChanges` and `sameVersion`.
- SP `src/content/{write,read,erase}.ts`, `src/model-call/settle.ts` and `src/progress/erase-story.ts`.
- A grep of every `putText`/`lockStoryRoot` call site in SP.
- `lockStoryRoot`, which is `FOR NO KEY UPDATE` on the story row.
- Migrations 0005 and 0022: the existing grants, including SP's `UPDATE (base_id, payload, erased_at)` on `story_text`, and DC's `REVOKE UPDATE, DELETE` on `collection_content`.
- `docs/system/data-integrity.md`: the lock-order line.
- `.agents/rules/{review-policy,design,stack-data,architecture-boundaries}.md`.

A grep of the migration SQL found no existing trigger or function, so this design would add a new class of database mechanism.

## Limits (NOT verified)

- I did not read these in full: the DC and SP REQUIREMENTS.md files, the other three `docs/system` files, the SP `db/tables/*` files, DC `search/*` and `editions/*`, `file-commit.ts`, the `tools/db-migrations` registry and migration 0022 beyond its grants.
- I did not check whether `@offscreen/text-versioning` may depend on `@offscreen/db` under the package dependency rules.
- I did not check the claim that no non-disposable data exists.
- I ran no PostgreSQL experiment. The PostgreSQL semantics below come from my knowledge. I am confident about the first four:
  - Row locks (`FOR KEY SHARE`, `FOR NO KEY UPDATE`, `FOR UPDATE`) need `UPDATE` privilege on at least one column.
  - Foreign-key checks run as the parent table's owner, so they need no runtime grant.
  - A plain `UPDATE` of a non-key column takes `FOR NO KEY UPDATE`, which does not conflict with `FOR KEY SHARE`.
  - In READ COMMITTED, each statement takes a new snapshot, and a locking statement that waited re-reads the newest row version.
- I am unsure about one point: whether a steady stream of `KEY SHARE` lockers can starve a waiting `FOR UPDATE`. See M4.

## Requirements, completeness, necessity, transition

- **Requirements.** The proposal lists the right statements: DC-66, 67, 68, 70, 76, 94, 97, SP-130, 164 and TV-17. It rewrites the TV-18 "Not required" list consistently. DC-70 is restated as "the runtime changes content only by erasure", which is a weakening of a protected guarantee. That is why D4 needs the owner (H1).
- **Completeness.** The late-write defect is real: `settle.ts` reads `cancelled` before the transaction and never checks erasure under the lock. The scope-erased marker does close it. The scope-lifecycle edge cases are not specified (H3).
- **Necessity.** The concurrency and per-text erasure machinery serves no consumer in this increment (H1, H2).
- **Transition.** The migration proof is good for chains. It does not cover the re-keyed references and derived rows, and the "no production data" premise is unevidenced (H4).

## Strongest alternative

- **Locking.** The caller serializes writers per scope, which is the contract both consumers already meet. The store keeps the scope row and its `erased_at` marker. Writers read the marker under the consumer's lock.
- **Erasure.** Only `eraseScope` is built: tombstone-only, no materialization.
- **Grants.** `stored_text` gets SP's existing grant `UPDATE (base_id, payload, erased_at)`, now shared with DC. There is no trigger exception for live rows.
- **DC-66.** It stays `not built`. The materialization design is recorded as a candidate and built when erasure authority is decided.

Compared with E1: the schema, the `(scope_id, id)` composite foreign keys, uuid identity, the four read states and the migration shape all stay the same. The per-base row locks, the three extra grant columns, the live-row branch of the guard trigger and `eraseTexts` go away.

## Falsifying examples

1. **The scope lock does not close the late-write defect.** `eraseStory` and `settle` already serialize on `lockStoryRoot`, so the lock never admitted the race. The defect exists because nothing records "erased" and `putText` ignores it. The `text_scope.erased_at` marker plus store-side "erased scope stores an erased row" fixes it. `FOR KEY SHARE` and `FOR UPDATE` on the scope add nothing for SP. DC takes `lockRoot` before every write and has no erasure.
2. **Erasing one occurrence does not erase the content (D2).**
   - In one document, edit A to B, then back to A. Version 3's body is a new text id with the same content as version 1.
   - Alternatively, create two documents with the same body.
   - Under D2's recommendation, erasing version 1's body tombstones one id. The identical content stays readable through the other id, and the surviving id may even be stored as a delta against the erased one, which materialization then rewrites in full.
   - The claim that erasure "reaches exactly the versions that carry it" holds only for versions that share a text id.

## Findings

### Blocking

**H1 | High | Store-owned row locking and D4 are unneeded machinery that weakens a protected guarantee.**

- _Evidence:_
  - Both consumers already serialize writers (`lockStoryRoot` and DC `lockRoot`).
  - SP already holds `UPDATE (base_id, payload, erased_at)`.
  - D4 says the grant is "needed for row locks and erasure in both consumers". That is inaccurate: the only grant growth beyond SP's existing one is `encoding`, `depth` and `chain_bytes`, and only materialization needs those. DC gains `UPDATE` on content, which the 0005 migration deliberately revoked.
  - The guard trigger cannot verify that a rewritten payload decodes to the digest. A bug can corrupt a live text, which then reads as `corrupt` rather than silently wrong.
  - Triggers are a mechanism type this schema has never used. The Drizzle snapshot cannot represent them, so they need hand SQL and registry handling that I did not verify.
- _Consequence:_ material avoidable complexity (unneeded generality and a repeated check). Also, D4 asks the owner to approve a weakening on an incorrect premise.
- _Closure:_
  - Either show a consumer in this increment that needs store-level concurrency, or state the caller-serialization contract and remove the per-base locks and the three extra grant columns.
  - Restate D4 with the alternative and the real necessity: what SP already has, and what DC newly gains.
  - Justify any trigger, or state that tombstone-only updates are enforced by grants plus a check constraint.
  - Correct the claim that the scope lock "closes the late-write defect by construction".

**H2 | High | Per-text erasure with materialization is designed without a caller, on unresolved authority and semantics.**

- _Evidence:_
  - `eraseTexts` serves only DC-66, which is `not built`, with erasure authority open.
  - Materialization decodes up to 16 dependents (each a chain of up to 32 deltas, up to 8 MiB) under the exclusive scope lock. SP deliberately prepares codec work outside lock windows (`prepareText`).
  - A transient `CodecBusyError` (TV-14) mid-erasure would roll back a privacy erasure, and the proposal does not say what happens then.
  - The D2 counterexample above shows the occurrence-versus-content semantics are undecided.
- _Consequence:_ an unresolved material decision plus an untested failure path, built ahead of any consumer.
- _Closure:_
  - Either defer `eraseTexts`, materialization and the trigger's live-row branch. Keep DC-66 `not built`, and record the mechanism as a candidate with the semantic question.
  - Or specify, with a test, the behavior under `CodecBusyError`, the bound on time under the lock, and the content-versus-occurrence rule, and have the owner confirm D2 against them.

**H3 | High | Scope lifecycle and the erasure path are underspecified. The late-write fix depends on them.**

- _Evidence:_
  - Scope rows are created on first write (`insert ... on conflict do nothing`).
  - `eraseScope` on a story with no texts yet has no row to lock. Presumably it must insert an erased row, but the text does not say so. That insert races a writer's insert.
  - Exclusion works only if the explicit `FOR UPDATE` precedes the update, because the update alone takes `NO KEY UPDATE`, which does not conflict with writers' `KEY SHARE`.
  - The proposal does not state that `eraseScope` re-reads the scope's texts in a new statement after the lock.
- _Consequence:_ unsafe concurrency ordering on the very path that fixes the privacy defect.
- _Closure:_ specify the absent-row path (the erase-first upsert) and its ordering against a concurrent writer. Specify a fresh statement after the lock. Add the verification cases: erase on an empty scope followed by a write, and concurrent first write and erase. State whether the scope lock stays at all once H1 is settled.

**H4 | High | Migration and D3: the unevidenced premise and the missing reference-level assertions.**

- _Evidence:_
  - `stack-data.md` requires expand, migrate/backfill, contract across releases for production-affecting changes. D3 rests on "no production data", which is asserted but not cited. A release environment exists in the repository.
  - The assertions cover `stored_text` rows only.
  - The migration also re-keys `collection_document_version`, `collection_search_text` and `collection_search_chunk` (digest to text id) and rebuilds the trigram and GIN indexes. No assertion covers that each version, passage and search row resolves to the same digest or text, or that counts match.
  - The one-shot copy and drop is irreversible.
- _Consequence:_ a missing essential migration mapping (High under the review policy).
- _Closure:_ cite evidence for the data status (what exists, where). If that cannot be shown, use expand/contract. Add reference-level assertions: every version and passage joins to a text with the original digest, and search text and chunk counts and digests match. Add them to the reconstruction test.

### Deferred (Medium and Low, no blocking effect)

- **M1 | Medium | D1 placement.** Putting tables and database access into the codec package changes TV-18 and may collide with TV-16 (CJS `require`). A separate package keeps the codec storage-free, at the cost of the policy split the proposal names. I did not check the dependency rules. This is the owner's call. I lean toward a separate package, but this does not block.
- **M2 | Medium | Cost of the digest move.** Reading the digest from `stored_text` adds a join to list-by-path, search and grep. Splitting identical bodies per document duplicates search text and chunks, and the trigram index grows with them. The proposal gives no workload estimate.
- **M3 | Medium | Lock-order sentence.** `settle` takes Usage rows (group 6) before the store (group 4). This is safe today only because the Usage advisory lock serializes those transactions. Say so when the sentence is added.
- **M4 | Medium | Possible writer starvation.** Continuous `KEY SHARE` writers could delay a waiting `FOR UPDATE` erasure. I am unsure of PostgreSQL's behavior here. It is moot if H1 is resolved by removing the shared lock.
- **M5 | Medium | Erasure reach for single-column foreign keys.** For `story_model_call`, `story_tool_call` and `story_workspace_revision`, erasure completeness depends on every referenced text lying in the story's scope, not only isolation. The baseline has the same property. Add a test that a text outside the scope cannot be referenced.
- **L1 | Low | Depth bookkeeping.** Clarify that a materialized root gets depth 0 and chain bytes 0, which the `base_id is not null or depth = 0` check requires, and that only its dependents keep their old upper bounds.
- **L2 | Low | LOC estimate.** The "net -150 source" estimate is unsupported, and the proposal does not show the DC re-keying cost.
- **L3 | Low | Redundant constraint.** `unique (scope_id, id)` beside the primary key is required only as the composite-FK target. A comment saying so would help.

## Questions upstream (for the designer)

1. What does a consumer that is not already serialized by a domain lock gain from store-level locking, and who is that consumer?
2. Is erasure by occurrence (D2) acceptable for DC-66, or must erasure reach all identical content?
3. What evidence shows that no data worth preserving exists?

## Re-review

Re-review by impact: H1-H4 and their fixes, the D4 and D2 restatements, changed contracts and any new lock or grant. A full re-review is needed only if the architecture changes materially, for example if D1 moves to a new package.

**Next consumer:** the designer, then the owner for D1-D4. The owner decides baseline.
