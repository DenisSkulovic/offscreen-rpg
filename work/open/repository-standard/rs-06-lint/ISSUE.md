# RS-06 | Lint and the trace check hold the new rules

**Type:** Tooling
**State:** Proposed
**Blocked:** yes, on the owner's yes to change protected quality controls
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/rs-standard`
**Selected by:** owner, 2026-12-25, with the epic

## Outcome

What a tool can judge in the SQL, TypeScript, file-order and unit-test rules, a tool refuses. Review keeps only what needs a reader.

## Requirements

- **Kind of change:** maintenance (perfective) of the quality controls. The rules are already binding.
- **Open questions:** the owner's yes to the changes under Scope. They touch files that only an authorized tooling issue may change.

## Scope

- **In scope, each switched on for a unit when that unit is converted, so that no list of exceptions exists:**
  - two development dependencies: `eslint-plugin-sql` (the layout of SQL) and `@vitest/eslint-plugin` (the form of a unit test);
  - the SQL rules of the [SQL study](../evidence/sql-and-data-access.md);
  - the TypeScript rules marked "take" in the [TypeScript study](../evidence/backend-typescript.md#4-lint), with `no-console` among them;
  - the test rules marked "take" in the [unit test study](../evidence/unit-tests.md#5-lint);
  - at most 400 lines for a unit spec, a new threshold: 31 of 599 are longer today;
  - `*.interceptor.ts` as a file kind of `check:trace`, the suffix NestJS itself uses.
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

1. The plugins and the rules, for the units that already follow them: Pricing and Entitlements.
2. One line in each later conversion adds its unit.

## Verification plan

- **Acceptance criteria:** every new rule has a case it refuses and a case it accepts; `pnpm lint` passes with no inherited list.
- **Checks:** the lint of each converted unit, `pnpm check:structure`, a run of the whole lint for its duration.

## Footprint

| Lines              | Expected added | Expected removed | Actual added | Actual removed |
| ------------------ | -------------- | ---------------- | ------------ | -------------- |
| Tool configuration | 250            | 0                |              |                |
| Tests              | 150            | 0                |              |                |

## Progress

Studied and measured outside the repository. Nothing is changed.
