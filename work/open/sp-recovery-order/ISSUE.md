# SP-FIX-01 | Story Play recovery examines every attempt in turn

**State:** In verification

**Standing:** Built on `fix/sp-recovery-fairness`; [review 01](reviews/review-01.md) APPROVED WITH CONDITIONS, all closed. The owner assigned it on 2026-12-20, prescribing the design: a dedicated recovery time on `story_attempt` and a replaced partial index. It lands after TP-E1 and USG-D02-E1, with migration `0029_story_attempt_recovery_order`.

## Outcome

A recovery pass examines the non-final attempts that have waited longest since recovery last examined them. Old attempts that never resolve can no longer fill every pass and keep a newer attempt from being started or finished (SP-50, SP-110).

## Requirements

- **New, SP-116:** least recently examined first, ties broken by attempt id. The examination is recorded before it starts, including for one that then throws. The recovery time is kept apart from every deadline and expiry time. A pass that stops early leaves the attempts it did not reach in place.
- **SP-111:** a failed lookup changes nothing but the examination time.
- **SP-165:** the recovery access path is now "longest waiting since examined".
- **Unchanged:** SP-50, SP-110, SP-112 to SP-115, SP-199, and financial integrity (no send, regeneration or retry from recovery).

**Kind:** a corrective change. SP-116 states the guarantee that SP-50 and SP-110 already needed and that the code missed.

## Scope

- **Story Play:**
  - `story_attempt.recovery_examined_at` (not null, default `now()`), set at admission by that default;
  - `story_attempt_recovery_idx`, replaced: `(state, start_deadline)`, which no query used, becomes `(recovery_examined_at, id) where non-final`;
  - `recoverAttempts`, which records each examination with `now()` just before examining it;
  - the specification harness's `recover` options and the snapshot helper.
- **Migration:** adds the column. That is metadata only: existing rows take the migration's time, so there is no table rewrite and their first order is by id (SP-116 states this). It also replaces the index and grants `game_runtime` update on the new column.
- **`tools/db-migrations`:** the terminal identity pins.
- **Unchanged:**
  - the passes still do not overlap (Temporal schedule, overlap SKIP);
  - every concurrency guard, deadline and financial semantic;
  - no transaction is held across Temporal or provider calls (one autocommit update per row);
  - `updated_at`, which execution expiry reads, is not touched.

## Specification impact

- New `test/spec/integration/recovery-order.integration.ts`, with 6 cases on a row limit of 2 or 3:
  - starvation is reproduced, and the newer attempt is reached;
  - the older attempts keep their turns;
  - throwing lookups do not hold the queue;
  - cancellation, then a restarted pass;
  - competing passes;
  - business times unchanged;
  - the query plan uses the partial index, with no sort.
- New unit spec `test/spec/unit/recovery-order.test.ts` (3 cases, scripted database): the query's order and filter; the mark comes just before each examination, also when it throws; nothing is marked past a stop. CI's coverage check refused the change without it.
- The snapshot helper leaves out the recovery time, which is the pass's own bookkeeping.

## Plan

One change, by the lead. At landing: rebase onto main after TP-E1, then regenerate the migration with its final number, its snapshot and the identity pins.

## Verification plan

- The new spec, seen failing on the old code: 5 of 6 failed, and the competing-pass case passed both before and after.
- The full Story Play integration suite (the snapshot helper is shared).
- The `tools/db-migrations` tests and `packages/foundation/db` integration.
- Story Play lint, typecheck and unit tests; `check:structure`.

## Footprint

Lines from `git diff --numstat` against `origin/main` 77ef10c71:

| Area                                          | Kind                                     | Lines                  |
| --------------------------------------------- | ---------------------------------------- | ---------------------- |
| Story Play                                    | source                                   | +23 / −10              |
| Story Play                                    | tests (new spec 190, harness and helper) | about +225 / −10       |
| Story Play                                    | requirements                             | +3 / −2                |
| Migration                                     | SQL                                      | 4 statements           |
| Generated (snapshot, journal, baseline, pins) |                                          | regenerated at landing |

## Progress

On main `d2ced826f`, with migration `0029_story_attempt_recovery_order`:

- `recovery-order` spec: 6/6 PASS; on the old code, 5 FAIL. After the review fixes, 12 consecutive clean runs; one earlier unexplained case-1 failure is recorded in review 01.
- Story Play integration: 226 pass, 0 fail, 2 todo. An earlier run of the same tree failed two inspection cases (SP-140, SP-141); the inspection spec then passed 4 times alone and the full suite passed again. Inspection is untouched by this change.
- `tools/db-migrations` 29/29 and its scripts 27/27; `packages/foundation/db` integration 17/17.
- Lint, typecheck, `check:work` and `check:structure` PASS (before the rebase).

Not run: the durable (Temporal) suite, which recovery's ordering does not reach.
