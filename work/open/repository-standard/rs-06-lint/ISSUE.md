# RS-06 | Lint holds the new rules

**Type:** Tooling
**State:** In progress
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** none open; the first part is merged
**Selected by:** owner, 2026-12-25, with a yes to change the protected quality controls as listed under Scope

## Outcome

What a tool can judge in the SQL, TypeScript, file-order and unit-test rules, a tool refuses. Review keeps only what needs a reader.

## Requirements

- **Kind of change:** maintenance (perfective) of the quality controls. The rules are already binding.
- **Open questions:** none.

## Scope

- **In scope, each switched on for a unit when that unit is converted, so that no list of exceptions exists:**
  - two development dependencies: `eslint-plugin-sql` (the layout of SQL) and `@vitest/eslint-plugin` (the form of a unit test);
  - the SQL rules of the [SQL study](../evidence/sql-and-data-access.md);
  - the TypeScript rules marked "take" in the [TypeScript study](../evidence/backend-typescript.md#4-lint), with `no-console` among them;
  - the test rules marked "take" in the [unit test study](../evidence/unit-tests.md#5-lint);
  - at most 400 lines for a unit spec, a new threshold: 31 of 599 are longer today;
  - messages that tell a coding agent what to write instead, and a ban on disabling the rules of form ([study of lint for agents](../evidence/lint-for-agents.md)).
- **Out of scope:** any rule that needs a list of inherited violations; web files, which the [frontend standard](../../frontend-standard/EPIC.md) decided.
- **Removed or replaced:** nothing is loosened.

## Specification impact

| Specification | Disposition | Evidence or decision                        |
| ------------- | ----------- | ------------------------------------------- |
| Product       | Unchanged   | No behavior changes                         |
| System        | Unchanged   | No guarantee changes                        |
| Component     | Unchanged   | The rules are the harness's                 |
| Related pages | Changed     | Each rule names the lint rule that holds it |

## Plan

1. The plugins and the rules, for the units converted so far: Pricing, Entitlements and Cache.
2. One line in each later conversion adds its unit.

## Verification plan

- **Acceptance criteria:** every new rule has a case it refuses and a case it accepts; `pnpm lint` passes with no inherited list.
- **Checks:** the lint of each converted unit, `pnpm check:structure`, a run of the whole lint for its duration.

## Footprint

| Lines              | Expected added | Expected removed | Actual added | Actual removed |
| ------------------ | -------------- | ---------------- | ------------ | -------------- |
| Tool configuration | 250            | 0                | 612          | 0              |
| Tests              | 150            | 0                | 526          | 0              |

## Progress

The rules stand in `eslint.server.config.mjs`, which the gate protects like the other lint files. They found 18 departures in the three units already called converted; those are corrected. `@vitest/eslint-plugin` is 1.6.28 because 1.6.29 was hours old and pnpm holds back so new a release.

It stays in progress until every server unit stands in `CONVERTED`. The configuration is larger than planned because each refusal carries its instruction, and because the words of SQL needed a rule of their own.

The first part, with the foundation packages, is on `main` since 2026-12-25 (6e612a624c). The issue stays in progress until the remaining units are converted.

## Verification record

| Check                                                       | Result                                             |
| ----------------------------------------------------------- | -------------------------------------------------- |
| The lint cases, before each part of the rules               | FAIL: 42, then 1, 11, 26 and 8 cases               |
| The lint cases with the rules                               | PASS, 84 cases                                     |
| The gate's witness `check-structure`                        | PASS, 82 cases                                     |
| Unit, database and Redis tests of the three converted units | PASS, 145 and 22 cases                             |
| Independent review, two rounds                              | 8 High findings, each corrected with a case for it |
| `pnpm lint` for every unit                                  | Run by the push to `main`, which refuses a failure |
