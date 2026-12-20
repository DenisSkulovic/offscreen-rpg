# MEX-03 | Story Play cutover and migration

**State:** Done

**Standing:** Landed on `main` 2026-12-20 in the MEX-E1 squash that carries this record, with migration `0030_model_call_cutover`. [Review 01](review-01.md) conditions closed. Usage metering's route host and `route_mismatch` handling moved into the package at the merge (MEX-5). Applying the migration to an existing database is a separate owner decision.

## Outcome

Story Play runs every model call through `@offscreen/model-execution` with the story as scope, `lockStoryRoot` and `admit` (SP-207). `model-call/` and `story_model_call` are gone. One migration moves `story_model_call` rows into `model_call`, or stops without mutation.

## Requirements

- SP-58/59/65..68/115/201 become consumption statements of MEX.
- SP-64 is re-checked inside dispatch and settlement.
- SP-205 names model calls.
- New: SP-206 (live-only price cap) and SP-207 (`admit`).
- SP-182 states that an activity covers one step.
- Unchanged system requirements: financial integrity, and story membership in identity and access.

## Scope

- Story Play: source, specs, README and REQUIREMENTS.
- Migration `0030` and its tests.
- `tools/db-migrations` registry and identity test.
- `eslint.config.mjs`: Story Play's `settleAttempt` block deleted.
- The model-execution test fixture now uses the real migration.

## Specification impact

The Story Play statements are listed under Requirements. MEX statements are unchanged.

## Plan

One developer subtask in four commits (`d5a73470f`, `5911691bd`, `f99a3d58c`, `62a4cf722`). Review 01's fixes followed in `40b477311`.

## Verification plan

- Story Play unit and integration suites, the model-execution integration suite and the db-migrations integration suite, all on disposable PostgreSQL.
- The lead's mutation check of SP-207.
- The built-result review.
- `check:structure`, with the control edits declared, at the join to main.

## Footprint

Measured with `git diff --numstat 2c37484c4..40b477311`.

| Kind                                              | Lines                |
| ------------------------------------------------- | -------------------- |
| Hand-written (source, tests, docs, SQL)           | +900 / −1,046        |
| Story Play `src`                                  | 9,131 → 8,330 (−801) |
| Generated (snapshot, journal, baseline, lockfile) | +5,818 / −163        |

Deleted:

- `src/model-call/` (5 files) and `attempt/step-result.ts`;
- the `storyModelCall` table, `cancelRequestedUnderLock` and `MODEL_CALL_DDL`;
- the Story Play `settleAttempt` lint block;
- `test/spec/unit/step-usage.test.ts`, whose statement MEX-16 now proves.

## Progress

Developer runs:

- Story Play unit 41/41.
- Story Play integration: 221 pass and 4 todo before the review fixes; 29/29 in the touched files after them.
- model-execution 36/36 on the real migration.
- db-migrations integration 58/58.

Lead's mutation check:

- The two SP-207 tests pass with the real `admit` and fail when `admit` is forced true.

Not run yet:

- Knip, native and browser suites: NOT RUN.

## Obligations carried from earlier reviews

- MEX-02 review 01 M2: done. The real migration replaced `MODEL_CALL_DDL`. Story Play's provisioning fixture is not exported, so it is not shared.
- The Story Play `settleAttempt` lint block is deleted.
- SP-206 is written and tested.
