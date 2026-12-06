# WVW-10 | Proof

All of these are NOT RUN at planning. Native gates run on a disposable PostgreSQL 18.7 behind `DB_TEST_ADMIN_URL`. They skip only when the variable is unset, and then report NOT RUN.

| Gate | Before | Content |
| --- | --- | --- |
| G01 source | Join | Build, typecheck and unit tests for `@offscreen/text-versioning` and `@offscreen/document-collections`. `tools/db-migrations` tests (baseline, journal, rolling guards); module graph; lint |
| G02 native (worker, T07) | Join | The existing N01, RET-Q1–Q3 and R01 suites pass on the new relations, plus the cases below |
| G03 STOR-Q1 (acceptance lead) | Group acceptance | Codec and search qualification, below |
| G04 STOR-Q4 (acceptance lead) | Group acceptance | Backup, restore and replication, below |

## G02 cases

**Storage and reads:**
- **Storage (replaces LIB-Q3):** load the seeded `test/fixtures/edit-trace.ts` trace (1,000 revisions) as successive edits of one document.
  - `pg_total_relation_size(collection_content)` must be ≤ logical bytes ÷ 20.
  - Every version reads back byte-exact.
  - **Negative:** the same trace written with the policy argument `{…CHAIN_POLICY, maxDependents: 0}` (full frames only) is at least 8× larger.
- **8 MiB:** an 8 MiB document with 20 small edits. Every version reads back byte-exact, and the largest delta row is under 64 KiB.

**Migration:**
- Apply migrations up to 0004 and insert bodies, chunks, versions and a story configuration reference to a historical edition, including one body shared by two collections. Then apply the new migration. Afterwards:
  - the referenced historical edition is in `collection_indexed_edition`, and its digests are indexed;
  - every version reads byte-exact;
  - search over the current edition returns the same items as before;
  - the shared body exists once per collection;
  - `document_body` and `document_search_chunk` are gone.

**Indexed text:**
- An edit indexes the new digest and prunes the old one.
- Adopting an older edition indexes its digests, and a later edit does not prune them.
- Adopting the current edition inserts no search text.
- Restoring an unindexed version indexes it.
- A forced `CodecBusyError` during adoption indexing rolls back the caller's transaction: no reference and no indexed edition row are left.
- Adopting an edition with more than 64 MiB of unindexed text records `on-demand`, indexes nothing, and that edition's search still finds a historical-only term through the on-demand path.
- **Retry:** a grant revocation committed between the snapshot and the grant `FOR SHARE` makes the first attempt fail with 40001. The retry returns not-available.
- **Consistency:** while an edit of the head edition commits and prunes, a concurrent ranked search and a multi-page grep of the old head, each in its REPEATABLE READ transaction, return exactly the old head's matches, with no miss.

**On-demand search:**
- `grep` and ranked search over a non-indexed historical edition find the historical-only term.
- With a 1 MiB scan bound they return `incomplete: 'scan-bytes'` / `incomplete: true` with the deterministic prefix.
- **Negative:** the term is absent from `collection_search_text`.

**STOR-Q3, corruption and replay:**
- One flipped payload byte in a base row makes that version and its dependents fail with `CorruptContentError`. Other chains still read.
- An FK violation refuses a delta row inserted with a missing base.
- Replaying the same operation returns the receipt result and writes no new content rows.
- Two concurrent edits of different documents whose bodies share one base both commit, and both read back exactly.

**Privileges:** `game_runtime` cannot `UPDATE` or `DELETE` `collection_content`, and cannot `UPDATE` `collection_search_text`.

## G03 STOR-Q1 (script under `document-collections/test/qualification/`, run by the acceptance lead)

- **8 MiB encode and decode:** peak RSS per operation.
- **Load:** 8, 16 and 64 concurrent readers and writers, with event-loop delay p99 under 50 ms while decoding.
- **Admission:** saturation returns `CodecBusyError`, with no unbounded queue.
- **On-demand search at its bound:** grep over a 64 MiB historical edition, with latency recorded against the 5 s aggregate deadline. Ranked search is recorded against its 10 s deadline.
- **Adoption lock hold:** adopting a 64 MiB unindexed edition, with the time the root lock is held recorded.
- **Query plans:** `EXPLAIN (ANALYZE, BUFFERS)` of the chain CTE, indexed ranked search and indexed grep at about 10,000 documents.
- **Records:** results are recorded with their thresholds. A threshold miss returns to the planner and is not waived.

## G04 STOR-Q4

- **Dump and restore:** `pg_dump -Fc` and `pg_restore` of a populated disposable database into a fresh one. Every version reads back byte-exact, and search results are equal.
- **Logical replication:** replicate `collection_content` to a second disposable instance through a publication and subscription, then read back byte-exact.

## Owned elsewhere

- **STOR-Q2** (erasure with dependents, lock order and fan-out), and the Story Play parts of Q1 and Q3: WVW-07, proven in WVW-09.
- **STOR-Q5:** retained for real-agent calibration.
