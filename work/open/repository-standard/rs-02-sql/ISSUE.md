# RS-02 | Every SQL statement has one layout and one wording

**Type:** Improvement
**State:** In progress
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** none open; the first part is merged
**Selected by:** owner, 2026-12-25, with the epic

## Outcome

Every statement in source, table declarations and tests follows the [SQL rule](../../../../.agents/rules/sql.md): uppercase keywords, a clause a line, names that say what the rows are. Lint refuses what it can judge.

## Requirements

- **Kind of change:** maintenance (perfective). No statement changes its meaning; the requirement sets of the units and their specification tests judge the result unchanged.
- **Open questions:** lint is a protected quality control; the owner's yes for it is asked once for the whole epic.

## Scope

- **In scope:** the rule, two wrong sentences of [stack data](../../../../.agents/rules/stack-data.md), the lint rule, about 93 files with SQL text, and the 20 table files with one generated migration.
- **Out of scope:** changing what a query does, applied migrations, names of existing constraints.
- **Removed or replaced:** the advice to write `${table.column}` in hand-written SQL.

## Specification impact

| Specification | Disposition | Evidence or decision                                                         |
| ------------- | ----------- | ---------------------------------------------------------------------------- |
| Product       | Unchanged   | No behavior changes                                                          |
| System        | Unchanged   | No guarantee changes                                                         |
| Component     | Unchanged   | A statement composed of fragments may move to its own file; its row is added |
| Related pages | Changed     | Stack data, the format index, `AGENTS.md`, `.agents/README.md`               |

## Plan

1. The rule.
2. The lint rule, switched on for a package as that package is converted, so no list of exceptions is kept.
3. The packages, providers first, each judged by its own integration tests.
4. The table declarations of all packages together, with one migration.

The table declarations are converted too, though the [study](../evidence/sql-and-data-access.md) would leave them: databases hold no data worth keeping yet, so the migration is cheapest now, and an exception would stay forever.

## Verification plan

- **Acceptance criteria:** lint refuses a lowercase keyword, a whole statement on one line and a statement in quotes, each with a refused case; the tokens and strings of a converted statement are the same before and after, except for the names the rule changes; the package's integration tests pass.
- **Checks:** each package's integration tests; `check:schema` and `check:history` for the migration.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 1500           | 700              |              |                |
| Tests         | 1500           | 700              |              |                |
| Documentation | 200            | 5                |              |                |

## Progress

The rule is written. Its four examples pass the formatter unchanged.

The first part, with the foundation packages, is on `main` since 2026-12-25 (6e612a624c). The issue stays in progress until the remaining units are converted.
