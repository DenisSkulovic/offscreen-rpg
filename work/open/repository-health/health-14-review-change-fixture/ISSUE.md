# HEALTH-14 | The change-review test builds its own Git repository and runs in the unit pass

**Type:** Maintenance (test)
**State:** Done
**Blocked:** no.
**Parent:** [Repository health](../EPIC.md)
**Target branch:** `main`
**Selected by:** owner, 2026-12-19 "ok sure, continue"

## Outcome

`tools/db-migrations/scripts/review-change.test.mjs` is part of the package's `test:run`, so CI runs it. Its one test that read the real repository's history now builds a temporary Git repository, so it no longer reports itself unavailable (exit 2) on a branch behind `main`.

## Requirements

- **Kind of change:** maintenance against the baseline.
- **Requirements built to:** [db-migrations requirement set](../../../../tools/db-migrations/README.md): change review is read-only, needs no database, and refuses rewritten history. The unchanged requirements are the judge; the assertions keep their meaning.
- **Open questions:** none.

## Scope

- **In scope:** the last `describe` of `review-change.test.mjs`; the `test:run` script.
- **Out of scope:** `review-change.mjs` and its modules. `defaultRunGit(cwd)` already takes the repository directory, so no new parameter is needed.
- **Removed or replaced:** the test that compared `main` to `HEAD` of the real repository.

## Specification impact

| Specification | Disposition | Evidence or decision |
| ------------- | ----------- | -------------------- |
| Product       | unchanged   | no behavior change   |
| System        | unchanged   | no behavior change   |
| Component     | unchanged   | no behavior change   |
| Related pages | unchanged   |                      |

## Plan

1. Replace the real-repository test with a fixture: `git init` in a `mkdtemp` directory, commit a one-entry journal, its SQL and snapshot on `main`, add an unrelated commit as `HEAD`, run `reviewMigrationChange` with `defaultRunGit(dir)`, remove the directory.
2. Add the file to `test:run`.

## Verification plan

- **Acceptance criteria:** the suite passes with no access to the real repository; `pnpm --filter @offscreen/db-migrations test` includes it.
- **Checks and verification points:** that command; the file run from `/tmp`, outside any repository.
- **Not assigned here:** other checks.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 0              | 0                | 0            | 0              |
| Tests         | 50             | 12               | 49           | 12             |
| Documentation | 55             | 0                | see commit   | 0              |

## Progress

Done. Before, the package test ran 11 tests and never ran this file; now it runs 27 (11 plus the file's 16).
