# HEALTH-08 | Every unit's coverage command fails below its floor

**Type:** Improvement (tooling)
**State:** In progress
**Blocked:** no.
**Parent:** [Repository health](../EPIC.md) (decision D4)
**Target branch:** `main`
**Selected by:** owner, decision D4, 2026-12-19

## Outcome

Each unit's coverage command fails when its line or branch coverage of `src/**` is below the floor of its kind. This reverses [MONO-17](../../strict-enforcement/mono-17-coverage-run/ISSUE.md) "no threshold".

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** [engineering environment](../../../../docs/system/engineering-environment.md#invariants), "Every unit meets a coverage floor".
- **Open questions:** where CI runs the floors (workflows are quality controls, reviewed separately).

## Scope

- **In scope:** the floor requirement, per-unit c8 and Vitest thresholds, tests for small gaps.
- **Out of scope:** lowering floors, exclusions or baselines; units needing Docker or PostgreSQL.
- **Investigated source:** `.c8rc.json`, root `coverage` scripts, MONO-17, main 7cc9b005a.
- **Removed or replaced:** the "no threshold" stance of MONO-17.

## Specification impact

| Specification | Disposition | Evidence or decision                              |
| ------------- | ----------- | ------------------------------------------------- |
| Product       | unchanged   | no behavior change                                |
| System        | changed     | engineering environment: coverage floor invariant |
| Component     | unchanged   | no unit's provided behavior changes               |
| Related pages | changed     | MONO-17 record states the reversal                |

## Plan

1. Measure each unit's coverage; write the floors into the engineering environment.
2. Give every unit a `coverage` command that fails below its floor; `pnpm coverage` runs them all.
3. Open: run coverage in CI from the same test run and refuse a lowered coverage; protect the floors as controls; close the nine units' gaps in their conformance work.

## Verification plan

- **Acceptance criteria:** a unit at or above its floor passes its coverage command; one below fails it.
- **Checks and verification points:** per-unit coverage commands, `pnpm check:structure`.
- **Not assigned here:** CI wiring ([HEALTH-10](../health-10-coverage-admission/ISSUE.md)).

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 0              | 0                |              |                |
| Tests         | small          | 0                |              |                |
| Documentation | 60             | 2                |              |                |

## Progress

The floors have one owner, `scripts/repo-tools/check-coverage.mjs` ([HEALTH-10](../health-10-coverage-admission/ISSUE.md)), reading each unit's test-run summary; `pnpm coverage` reports the units below them and CI refuses a drop. Units below their floor need tests of required behavior (large gaps, not closed here). CI admission is [HEALTH-10](../health-10-coverage-admission/ISSUE.md).

## Verification record

Measured on main 7cc9b005a plus this change (unit tests only; lines/branches, floor in brackets). PASS: cache 100/95.7, object-storage 99.6/97.3, observability 96/97.8, temporal-payloads 100/100, text-versioning 100/100 [90/85]; agents 92.9/93.4, models 97.8/93.3, admin 87.2/93.2, content-packages 97.2/92.1, authn 87.9/87.3 [85/75]; web admin, authn, document-viewer, http, library, stories, story-play, story-workbench [80/70]; api 89.8/90.3, worker 93.7/83.8 [70/60].
FAIL: db 82.6/87.6 [90/85]; entitlements 66.9/73.8, usage 47.3/97.6 [90/85]; stories 66.9/91.8, story-play 26.5/69.5, storyteller 57.8/90.6, document-collections 80.8/88.1 [85/75]; design-system (unit project) 56.1/55 [80/70]; apps/web 72.2/50.9 [70/60].
No `src` to measure: config, tools/storyteller-publish, tools/verification (no script added). NOT RUN: tools/db-migrations, tools/api-integration (PostgreSQL).
Enforcement proof: text-versioning and web/http exit 0; entitlements and design-system exit 1 with "does not meet global threshold".

**Coordinator, before landing:** the floors land as the rule, with `pnpm coverage` reporting the nine units below them (db, entitlements, usage, stories, story-play, storyteller, document-collections, design-system, apps/web branches). Two pieces stay open in this issue:

- **CI admission ([HEALTH-10](../health-10-coverage-admission/ISSUE.md)):** run coverage in the `code` job from the same test run (c8 or Vitest coverage wrapping each unit's `test` task, so tests do not run twice) and refuse a candidate that lowers a unit's coverage against `main`. Until then the requirement is marked not built.
- **Gaps:** each below-floor unit closes its gap with tests of required behavior, in that unit's conformance work.

**Review 01** (ACCEPT WITH FIXES), applied: `tools/storyteller-publish` has `src/` and now has its 70/60 floor and meets it at 88%/86% after its build moved to the `node` preset, whose source maps coverage needs (the earlier "no `src`" was wrong); `tools/db-migrations` has its floor although it needs PostgreSQL to measure. Open in this issue, beside CI admission: the gate does not protect the floors, so a later change could lower one; the tooling change that brings coverage into CI adds the `coverage` scripts and test configurations to the protected controls. `tools/verification` keeps its code in `runner/` and `suites/`, outside the `src/**` the floor measures.
