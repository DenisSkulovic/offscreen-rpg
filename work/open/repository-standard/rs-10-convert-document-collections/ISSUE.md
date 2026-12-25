# RS-10 | Document collections follow the one format

**Type:** Refactor
**State:** In progress
**Blocked:** no
**Parent:** [Repository standard](../EPIC.md)
**Target branch:** `main`
**Branch:** `change/convert-document-collections`
**Selected by:** owner, 2026-12-25: bring the backend code to the standard before any new feature

## Outcome

`packages/platform/document-collections` has its requirements, SQL, tests and code in the one format, and lint holds it there.

## Requirements

- **Kind of change:** requirements change, small. Everything not listed here is maintenance against [the set](../../../../packages/platform/document-collections/REQUIREMENTS.md).
- **Changed:** the spelling of the refusals and outcomes that no table stores (`not_available` for `not-available`, and so on); the names of the methods, which say what they act on (`createCollection`, `revokeRole`, `retireCollection`, `restoreCollection`, `listCollections`, `readCurrentEdition`). Statements that held several rules are split, each with its own id.
- **Open questions:** those of the set, unchanged.

## Scope

- **In scope:** the package, and the consumers of what changes: API, Stories, Story Play, the seeds and the tests that script its statements.
- **Out of scope:** the values stored in `collection_operation` and `collection_indexed_edition`, whose change needs a migration; every statement marked not built.
- **Removed or replaced:** what the reading of the package shows to be unneeded; listed under Progress.

## Specification impact

| Specification | Disposition | Evidence or decision                                                  |
| ------------- | ----------- | --------------------------------------------------------------------- |
| Product       | Unchanged   | No participant sees a difference                                      |
| System        | Unchanged   | [Data integrity](../../../../docs/system/data-integrity.md) stands    |
| Component     | Changed     | Document Collections: format, split statements, and the changes above |
| Related pages | Changed     | The package's README                                                  |

## Plan

1. The requirement set.
2. The tests in the one form, which fail on the changed names.
3. The code and its consumers, until they pass.

## Verification plan

- **Acceptance criteria:** the strict lint, the trace check and every test of the package pass; the unit and integration tests of its consumers pass.
- **Checks:** those, then the push checks.

## Footprint

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Source        | 1200           | 1200             |              |                |
| Tests         | 5000           | 5000             |              |                |
| Documentation | 450            | 350              |              |                |

## Progress

- 2026-12-25: started.
