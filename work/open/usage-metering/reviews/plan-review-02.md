# Plan review 02 | USG-D02-E1 re-review by impact

**Verdict: Approved with conditions.** All four P01 High findings are resolved, one with a named gap. One new High (P02-H01) must be corrected in 03's Owns and 02's issue before selection. After the four conditions below the plan is ready for selection; the coordinator checks them without a further full re-review.

| Item   | Value                                                                                                                               |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| Role   | Independent plan reviewer (read-only, rigor level 3)                                                                                |
| Date   | 2026-12-19                                                                                                                          |
| Branch | `design/usg-metering` at 924ddec02 (as assigned; git was not run)                                                                   |
| Read   | `plan-review-01.md`, `implementation/EPIC.md`, `usg-d02-02-usage-metering-core/ISSUE.md`, `usg-d02-01-specification-tests/ISSUE.md` |

## Limits

Evidence is from reading files and grep; no git, tests or typecheck. The Entitlements branch diff stat was taken from the epic. The proposal's column list was taken from 02's issue.

## P01 findings

| ID      | Verdict           | Remaining                                                                                            |
| ------- | ----------------- | ---------------------------------------------------------------------------------------------------- |
| P01-H01 | Partly resolved   | The list is wider, but includes files the grep does not match, and no grep is recorded yet (P02-M01) |
| P01-H02 | Resolved          | Five serial subtasks with stop conditions; USG-56 and USG-57 kept and extended                       |
| P01-H03 | Resolved          | Diff stat recorded; wait, do not absorb; migration number sequenced                                  |
| P01-H04 | Resolved, one gap | Seam decided; verification-owner table exists; gap P02-M02                                           |
| P01-M01 | Resolved          | SPR-E1 marked satisfied                                                                              |
| P01-M02 | Partly resolved   | P02-H01, P02-M03                                                                                     |
| P01-M03 | Resolved          | 03 T01 starts early; `config.mjs` read-only for 05                                                   |
| P01-M04 | Resolved          | Marks name their issue; USG-10 and USG-46 explained                                                  |
| P01-L01 | Resolved          | Standing updated; generated-column fallback and registry files placed                                |

The `WRITER_ROUTES|writerRoutesSchema` grep matched only files 03 or 05 own (`local-admin.e2e.mjs` is 05's, acceptable since 05 rewrites its seeding).

## New findings

### P02-H01 | High | `inspection/steps.ts` is not recompile-only

`packages/domain/story-play/src/inspection/steps.ts:108` selects `usageOperation.settledMicrousd` and joins `usageOperation` at line 111; 02 removes the operation-level settled column, and the epic lists the file as recompile-only. The step inspection read breaks, and nothing says what supplies the expense. Correction: move it into 03 T02; name the Usage read that supplies per-operation settled spending (exported by Usage, not recomputed in Story Play); confirm in 02 T01 that `usage_operation` and its id survive for the foreign key at `db/tables/progression.ts:230`.

### P02-M01 | Medium | 03's list includes files outside the grep, and the grep is not recorded

`launcher.test.mjs`, `provision-cli.test.mjs`, `scripted-model.mjs`, `activate-live.mjs`, Models `execution/transport.ts` and Models fixtures do not match `WRITER_ROUTES`. Correction: 03's issue records that grep and one for route fields over `infra/development`, `apps` and Models, drops files that match neither, and says why each retained one is in scope.

### P02-M02 | Medium | The clock seam covers admission only

`operations.ts:59` (`deadline <= now()`) and `now()` in `settlement.ts`, `attempts.ts`, `limits.ts` read the transaction-start clock. Window attribution and reactivation must take `at` from the same post-lock read, or reconciliation disagrees at a boundary. Correction: 02 T02 names which operations take `at`, at least admission, the window-attributing paths, `setLimit` and reactivation, and replaces `now()` wherever a window or day is chosen.

### P02-M03 | Medium | The Story Play import survey is incomplete

Usage importers also include `commands/run.ts`, `reads/story.ts` (`liveHeld`) and `db/tables/progression.ts`. Whether `closeOperation`, `liveHeld`, settle and authorize keep their signatures is unverified. Correction: 02 T05 records every changed public signature; 03 checks each Story Play import against it.

### P02-L01 | Low

Write 03's issue and subtasks with stop conditions before selection. Say which of 03 T01 and 02 merges first, since both follow the retirement's Story Play edits.

## Conditions to carry into selection

1. Fix P02-H01.
2. Write 03's issue with recorded greps (P02-M01).
3. Extend the `at` decision to every window-choosing operation (P02-M02).
4. Record changed Usage signatures against all Story Play importers (P02-M03).
