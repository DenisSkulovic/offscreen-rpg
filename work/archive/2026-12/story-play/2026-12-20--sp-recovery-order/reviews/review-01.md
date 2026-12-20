# SP-FIX-01 built-result review 01

**Reviewed:** `0d7116d20`. **Reviewer:** independent agent (Claude), read-only. **Verdict:** APPROVED WITH CONDITIONS. No Critical or High findings.

The reviewer confirmed the following:

- The order is a true rotation:
  - a new admission queues behind every row last examined before it;
  - the mark comes before the examination, inside the per-row `try`;
  - the abort check comes before the mark;
  - each mark is one autocommit update, never held across Temporal or provider calls;
  - a crash between the mark and the examination only delays that row by one cycle.
- `updated_at` is untouched. The old index served no query. The column add is metadata only. The grant follows 0022's pattern. The partial index predicate comes from the same state list as the query.

| #   | Severity | Finding                                                         | Disposition                                                                                                                                                                                                                        |
| --- | -------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Medium   | The index case only pattern-matched `indexdef`                  | Fixed: `EXPLAIN` of the pass's query, with sequential scan and sort disabled, must use `story_attempt_recovery_idx` with no sort. The full index predicate is asserted.                                                            |
| L1  | Low      | Existing rows take the migration time, not their admission time | Lead's decision: no backfill. Testing a one-off data update would need a partial-history fixture, which earns nothing here. SP-116 now says that an attempt existing before the order was introduced counts from its introduction. |
| L2  | Low      | The competing-passes case name overclaimed                      | Renamed to what it proves.                                                                                                                                                                                                         |
| L3  | Low      | A doc comment was misplaced in `harness.ts`                     | Fixed.                                                                                                                                                                                                                             |
| L4  | Low      | The snapshot helper's exclusion was unnamed                     | The comment now names the one column.                                                                                                                                                                                              |

The reviewer's open question was whether the grant is exercised under `game_runtime`. It is: before the grant was added, every mark failed with "permission denied for table story_attempt".

**Lead's finding while verifying:** the business-times case compared times with `Date.parse`, which truncates to milliseconds and so flaked. It now compares microseconds from the database. Results after the fix: 12 consecutive clean runs of the spec. Over about 26 runs in total, case 1 failed once, unexplained. Its order is decided only by database timestamps. The likely cause is a backward step of the WSL2 clock under load, which would briefly reorder one pass in production but cannot break correctness.
