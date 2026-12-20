# USG-D02-02 | Usage meters spending by scope and enforces scoped, windowed limits on route allocations

**Type:** Feature
**State:** In progress
**Blocked:** no
**Parent:** [USG-D02-E1](../EPIC.md)
**Target branch:** `implementation/usage-metering`
**Branch:** `change/usg-d02-02-usage-metering-core`, worktree `../offscreen-rpg-usg-d02-02`, from the epic branch c8d084700
**Selected by:** owner, 2026-12-20 (epic USG-D02-E1, issues 02 to 05)

## Outcome

Usage's `(not built)` statements (USG-4, 5, 6, 9, 11, 12, 16, 17, 22, 25, 36, 38, 43, 61 to 67) pass their specification tests from USG-D02-01, the old running totals are gone, and a development database migrates once with meters equal to the old totals.

## Requirements

- **Kind of change:** requirements change, baselined 2026-12-19.
- **Requirements built to:** [Usage requirements](../../../../../packages/commerce/usage/REQUIREMENTS.md) as baselined at d22bd1c63; [financial integrity](../../../../../docs/system/financial-integrity.md); the [design](../../PROPOSAL.md).
- **Open questions:** none; the construction decisions are in the [epic](../EPIC.md#construction-decisions-tech-lead).

## Scope

- **In scope:** see the epic's Owns row.
- **Out of scope:** consumers (03 to 05); finer-grained locking; concurrent live spending (USG-50 stays).
- **Kept:** SPR-01's `attemptClearance` (USG-56) and the replay-only `reserveAttempt({ expect: 'existing' })` (USG-57). The replay compares the stored route, binding and amount within the attempt's allocation and never moves money; their tests are extended, not replaced.
- **Removed or replaced:** `usage_total`, `src/totals.ts`, the operation-level settled and reserved columns, the old one-cap `openOperation` and `checkHeadroom` inputs, and the tests that assert them (listed by USG-D02-01's report).

## Subtasks

Serial, one worktree. Each ends with the unit's typecheck, its offline tests, the integration files it touches and `pnpm check:structure`.

| Subtask                               | Outcome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Stop when                                                                                                                                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T01 Schema and migration              | `usage_operation` and its id are kept (Story Play's `story_attempt` references it); Tables, CHECKs (including U+001F), `scope_key`, indexes and the migration with its preconditions, frozen mapping and reconstruction; registry, baseline and identity test; grants SQL. A seeded pre-metering fixture proves the four migration cases                                                                                                                                                                                                                                                                                                                                                                                       | the provider query shows a value outside the frozen mapping; the generator cannot express a constraint and hand-written SQL changes the registry identity in a way the registry test cannot follow |
| T02 Meters, allocations and admission | Meter movement replaces `totals.ts`; `openOperation`, `checkHeadroom`, reserve (with `route_mismatch`), authorize, settle, release, close and operator resolution move money per allocation; admission time read after the lock; the reconciliation helper; lock-order and midnight cases `readOperation` (USG-35) reports its totals from the allocations. Every function that chooses a calendar day, period or elapsed window (opening, `checkHeadroom`, `setLimit` and reactivation) reads `clock_timestamp()` once after the lock and passes it as `at`; settlement, release and resolution attribute to the window recorded at admission and choose none; `now()` (the transaction start) never chooses a window or day. | an existing USG statement other than the changed ones would have to weaken                                                                                                                         |
| T03 Limits and windows                | `setLimit` with scope, window and duration; `retireLimit`; reactivation keeping a current window; `limit_bound`, `limit_mandatory`; elapsed windows and attribution                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | none expected                                                                                                                                                                                      |
| T04 Reads                             | `readAccountUsage` over active limits with periods; `readAccountSpending` keyset pages by `scope_key`; 250-scope paging with null-bearing keys                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | none expected                                                                                                                                                                                      |
| T05 Surface and measurement           | Export lists and public-surface tests; USG-49 measured on a disposable PostgreSQL (synthetic loader, 1 M operations, 64 limits, 8 allocations), plans and p95 recorded here This issue records every public signature that changed, for 03 to 05 to check their imports against.                                                                                                                                                                                                                                                                                                                                                                                                                                               | the objective is not met: record it and stop for the tech lead                                                                                                                                     |

## Verification plan

- **Acceptance criteria:** every listed statement's test passes with its mark removed; reconciliation holds after every scenario; a migration on the seeded fixture refuses each precondition and otherwise yields meters equal to the old totals.
- **Checks:** Usage typecheck, unit and integration (disposable PostgreSQL), db-migrations tests, `pnpm check:structure`.
- **Not assigned here:** consumer compilation and journeys (03 to 05, epic acceptance).

## Footprint

Estimated: Usage source about +1,400 −900, tests about +1,200 −500, one migration and snapshot (generated), grants SQL about +20.
