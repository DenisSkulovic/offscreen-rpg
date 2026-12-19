# HEALTH-10 | CI refuses a candidate that lowers a unit's coverage

**Type:** Improvement (tooling)
**State:** In progress
**Blocked:** no.
**Parent:** [Repository health](../EPIC.md) (decision D4; the open part of [HEALTH-08](../health-08-coverage-floors/ISSUE.md))
**Target branch:** `main`
**Branch:** `change/health-10-coverage-admission`
**Selected by:** owner, 2026-12-19, "ok so continue"

## Outcome

The `code` job refuses a candidate in which a unit that met its floor on `main` falls below it, a unit below its floor loses coverage, or a unit with sources and tests writes no coverage summary. Tests run once: coverage comes from each unit's ordinary `test` run.

## Requirements

- **Kind of change:** requirements change (the coverage statement is built, no longer marked not built).
- **Requirements built to:** [engineering environment](../../../../docs/system/engineering-environment.md#invariants), "Every unit meets a coverage floor".
- **Open questions:** none.

## Scope

- **In scope:** `test` scripts collect coverage; Turbo caches the summary; one check owns the floors; the `code` job runs it against `main`'s numbers; the check is a protected control.
- **Out of scope:** closing the nine units' gaps (their conformance work); the per-unit scripts and Vitest configs as protected controls.
- **Investigated source:** HEALTH-08 record, `turbo.json`, `.github/workflows/code.yml`, main 5780e6837.
- **Removed or replaced:** the per-unit `coverage` scripts, c8 floor flags and Vitest `coverage.thresholds`; the root `coverage` script now runs the tests then the check.

## Specification impact

| Specification | Disposition | Evidence or decision                         |
| ------------- | ----------- | -------------------------------------------- |
| Product       | unchanged   | no behavior change                           |
| System        | changed     | engineering environment: coverage statement  |
| Component     | unchanged   | no unit's provided behavior changes          |
| Related pages | changed     | HEALTH-08 record points here for the CI part |

## Plan

1. Units write `coverage/coverage-summary.json` from `test`; Turbo outputs replay it.
2. `scripts/repo-tools/check-coverage.mjs` and its specification tests; control list entry.
3. `code` job: restore main's numbers, check, and on pushes to main save them.

## Verification plan

- **Acceptance criteria:** the specification tests: a refused drop, a refused crossing below a floor, a reported existing gap, a refused missing summary.
- **Checks and verification points:** `node --test scripts/repo-tools/check-coverage.test.mjs`; one node:test and one Vitest unit's `test` writes the summary; the first CI run on main saves the numbers.
- **Not assigned here:** the whole repository's tests.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 0              | 0                |              |                |
| Tests         | 90             | 0                |              |                |
| Documentation | 70             | 5                |              |                |

## Progress

Built on the branch; not pushed. The first push to main creates the first target numbers; until then the check reports and refuses only a missing summary.

A branch based on an older main can be refused for a unit it did not touch; merging main fixes it.

## Verification record

Specification tests failed without the script (5 fail), pass with it (5 pass). text-versioning (c8) and web/http (Vitest) write the summary and the check reads both.
