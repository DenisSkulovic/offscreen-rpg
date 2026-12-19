# USG-D02-01 | Every metering statement has a specification test that fails today

**Type:** Feature
**State:** Done
**Blocked:** no
**Parent:** [USG-D02-E1](../EPIC.md)
**Target branch:** `main`, together with the USG-D02 baseline on `design/usg-metering`
**Branch:** `change/usg-d02-01-specification-tests`
**Selected by:** owner, 2026-12-19 (baseline approval: "proceed with requirements baselining, specification tests and reviewed implementation planning")

## Outcome

For each of the 24 statements `pnpm check:trace` reports as new `(not built)` against `origin/main` (USG-4, 5, 6, 9, 11, 12, 16, 17, 22, 25, 36, 38, 43, 61 to 67; SP-202, SP-203; MOD-38; ADW-6), a specification test titled with the ID asserts the target behavior through the public contract and is marked as an expected failure with the runner's native feature. `pnpm docs:check` passes; every unit's existing tests still pass.

## Requirements

- **Kind of change:** requirements change (the baseline's executable form).
- **Requirements built to:** the statements above, as written at `d22bd1c63`.
- **Not given a new test:** USG-10 (only names the scope of the mandatory limits, which are the scope-everything limits today; its existing test stays the judge) and USG-46 (unchanged; the new bounds are USG-67).
- **Each expected-failure mark names the issue that removes it** (USG-D02-02, 03 or 04), per [plan review 01](../../reviews/plan-review-01.md) P01-M04.
- **Open questions:** none. Operation names and shapes not yet exported are provisional, as in Document Collections' `spec-unbuilt.integration.ts`; construction may adjust names and shapes and keeps the asserted outcomes.

## Scope

- **In scope:** new test files and expected-failure marks in `packages/commerce/usage/test`, `packages/domain/story-play/test`, `packages/ai/models/test`, `packages/web/admin/test`.
- **Out of scope:** production source, schema, migrations, fixtures beyond what a test file needs locally.
- **Investigated source:** the Usage tests and fixtures, Document Collections' unbuilt-spec pattern.
- **Removed or replaced:** nothing.

## Specification impact

| Specification | Disposition                          | Evidence or decision                       |
| ------------- | ------------------------------------ | ------------------------------------------ |
| Product       | unchanged here                       | written in the baseline commit `d22bd1c63` |
| System        | unchanged here                       | written in the baseline commit             |
| Component     | tests added for the statements above | this issue                                 |
| Related pages | unchanged                            | none depend on test files                  |

## Plan

Two developers in this worktree on disjoint paths: Usage; and Story Play, Models and web admin. The coordinator reviews the tests against the statements and commits.

## Verification plan

- **Acceptance criteria:** `pnpm docs:check` passes (no new rule-3 finding); each new test is marked expected failure and would fail against today's code for the statement's reason, not a typo; the affected units' existing suites pass.
- **Checks:** typecheck and offline tests of the four units; Usage `test:integration` once on a disposable PostgreSQL if available, else NOT RUN with the reason; `pnpm check:structure`.
- **Not assigned here:** making the tests pass (USG-D02-02 to 04).

## Footprint

Test files only; estimated 600 to 900 lines.

## Progress

- 2026-12-19: issue opened; developers dispatched.
- 2026-12-20: tests committed (c09091f5e): Usage 25 integration and 3 surface todos, Story Play 3 unit and 2 integration todos, Models 1, web admin 1 `it.fails`; USG-53, 55, 60 marked `(not built)` with todo surface tests. The coordinator replaced the developer's `{ clock }` argument on `financeTransaction` with the epic's internal admission step and a real-time lock-order case. `docs:check` PASS; Usage, Story Play, Models, web admin offline PASS; Usage integration 59 pass, 25 todo, 0 fail on a throwaway PostgreSQL before the seam rewrite, NOT RUN after it (todo tests only; typecheck and lint cover the rewrite). Story Play integration NOT RUN. Old tests that contradict the baseline are listed for 02 to 04 in the developers' reports: Usage `accounts-limits`, `operations`, `attempts`, `data` integration and `fixtures/usage.ts`; web admin `account-detail-screen.test.tsx:177`; Story Play `attempt-driver.ts:190`. Merge to `main` with the baseline approved by the owner 2026-12-20.
- 2026-12-20: database evidence after the seam rewrite, on fresh throwaway PostgreSQL 18.7 containers (removed after): Usage integration 84 tests, 59 pass, 25 todo, 0 fail; each of the 25 todos fails on the not-built shape, export or table it names, none in setup. Story Play integration 220 tests, 216 pass, 4 todo, 0 fail; SP-203 then failed in setup (a second fixture in the same file refuses the existing roles), so it moved to its own provisioned block and, rerun on a fresh database, fails for its reason (the step publishes instead of ending as a configuration fault); SP-202 fails on the missing `usage_allocation`.
