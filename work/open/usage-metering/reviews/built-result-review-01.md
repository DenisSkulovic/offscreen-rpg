# Built-result review 01 | USG-D02 Usage metering (issues 02 to 05)

**Verdict: Approved with conditions.** No Critical or High finding. The money-moving mechanism, admission, windows, allocations, supplier binding and migration meet their requirements on reading. Two conditions (M01, M02) are owed before epic acceptance, not before joining into the epic branch. See [Disposition](#disposition).

| Item     | Value                                                                                                                                                                                                                                         |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Role     | Independent built-result reviewer (read-only)                                                                                                                                                                                                 |
| Date     | 2026-12-20                                                                                                                                                                                                                                    |
| Branch   | `change/usg-d02-02-usage-metering-core` at 6f9be10d9 (commits 7f47ccd8e, d047bcd5b, records 6f9be10d9)                                                                                                                                        |
| Baseline | 8f3b3853a (`implementation/usage-metering`)                                                                                                                                                                                                   |
| Scope    | USG-D02-02 Usage core and migration 0025; 03 Story Play, Models and Worker binding and route allocations; 04 Admin, web admin and API route; 05 `infra/development` scripts                                                                   |
| Lands    | 116 files, +16,634 −3,449. About 6,100 lines are the generated `0025_snapshot.json` and the copied `schema-baseline.json`; the USG-49 receipt is about 2,380 lines. Usage source 2,602 → 4,006 lines (+2,173 −769); Usage tests +2,570 −1,750 |

## Requirements

Owners read first (PROPOSAL, EPIC, the Usage, Story Play, Models, Admin and web admin sets), then diffed.

- Most of the requirement diff removes `(not built)` marks; each statement text is identical to the baseline.
- Real edits: USG-36 and USG-53 add `readPlatformLimits` (needs a recorded decision, M01); USG-55 and the interface line name `src/db/tables/index.ts`; Admin's usage read adds `GET .../usage/spending?mode=&after=` and AD-2 adds `spendingPageSchema` and `spendingQuerySchema` (PROPOSAL needs a next page, and web admin must call something); Admin "Credential isolation" is rewritten. The baseline said the runtime login "cannot write" the new meter, window and allocation tables, which cannot hold because Usage's runtime writes them; the rewrite matches PROPOSAL R01-M02 (no delete, truncate or trigger; no update of `usage_operation_window`), `permissions.ts` implements exactly that wording and 0025 revokes exactly that. All but the first are legitimate reconciliations.
- Built as written, checked on reading: USG-4, 5, 6, 9, 11, 12, 16, 17, 22, 25, 36, 38, 43, 61 to 67; SP-202, SP-203, MOD-38; ADW-6; Admin usage read.
- Stale requirement text: none in the requirement sets. Stale non-normative facts: M05.

## Completeness

Evidence is reading plus the author's claims (Usage integration 91/91, db-migrations, offline suites); the reviewer ran nothing.

- **Refusal order and atomicity.** `openOperationAt` (`admission.ts:208-250`): replay, payer, limits (account before platform), live restriction (after the limits, as before), then writes. A refusal writes nothing; replay returns before any check.
- **Admission time.** `openOperation` and `checkHeadroom` read `clockTime(tx)` only after `assertActive(fin, tx)`; `opened_at` and `opened_day` derive from that `at`; 0025 drops the `now()` default.
- **First-use windows.** `recordWindows` (`windows.ts`) starts a window at `at` only if the newest is not current (`ends_at > at`, half-open) and writes one `usage_operation_window` row per applicable elapsed limit. Refusal, `checkHeadroom`, reads and replay start nothing. Retire and re-set keep the same `usage_limit` row, so the window survives (USG-61).
- **Counting.** Lifetime reads the meter; day, week and month sum `usage_meter_day` over the Vilnius period containing `at` by date range (DST-safe); elapsed counts the newest window if current. Holds always come from the meter.
- **`moveMeters`** (`meters.ts`): held delta to the 10 meters; settled to the platform meters; account-settled is 0 for a failed operation (checked in `spec-allocations`); a window gets its delta only through the operation's recorded rows whose limit scope matches the route; an overrun floors the allocation's own hold at 0 and touches no other allocation.
- **Allocation isolation.** `reservationRefusal` checks the allocation's own remainder; a non-allocation route is `route_mismatch` (`attempts.ts:123`); the composite foreign key makes an unadmitted route unstorable.
- **Replay.** USG-11 compares allocations as a set (`sameOpening`); USG-57 `verifyExistingReservation` allocates nothing.
- **USG-7, finance-first locking, USG-50.** The finance lock is untouched, every function takes `FinanceLock`, the live restriction is kept.
- **Limits.** Version, change-identity replay, mandatory (3) and `limit_bound` as specified, also on reactivation (`limits.ts:115-120`). Retiring or lowering never touches open obligations.
- **Keyset paging.** `readAccountSpending` orders by stored `scope_key`, resumes with `gt(scopeKey, scopeKeyOf(after))`, one repeatable-read transaction per page, `limit` 1 to 100; Admin asks for 51 to set `next`.
- **`scope_key` collision (owner condition).** U+001F separator, CHECK forbids it in each part, test `spec-limits` USG-38.
- **Migration 0025.** Preconditions (open operation, multi-route operation, unmapped provider listing attempt ids); carry (one allocation per operation with attempts; provider to host and remapped); meters and days in one data-modifying CTE; exact equality assertion against `usage_total`, then the drop, then the grants; one transaction, nothing reset. Cases in `migration.integration.ts`.
- **Matrix coverage.** Overlapping limits, window kinds with DST weeks, lock order, elapsed lifecycle, holds across boundaries, allocations, concurrency, limit lifecycle, failure accounting, reconciliation, migration, Story Play, Models, Worker, spending pages, scope shapes, reactivation and Admin are present. Reconciliation runs after each scenario in 11 of 12 integration files (`transaction.integration.ts` does not call it). Scripted/live isolation has no new named test; it rests on older limit-level tests and on every query filtering by mode: acceptable but thin.
- **NOT RUN, recorded by the author:** the provider query on an existing database (not authorized), the timed USG-49 after the newest-window correction (M02), `test:admin:e2e`, the `pnpm dev:play` journey.

## Necessity

Usage source grew 2,602 → 4,006 lines (net +1,404) against the design's +450 to +600 and the issue's net +500 (about 2.3×). Schema 289 → 504 (about 200 new tables and CHECKs; about 75 scaffolding of the `tables/` split). `counting.ts` (261), `calendar.ts` (87), `windows.ts` (34) and `account-usage.ts` (192) replace `totals.ts` (188); the estimate did not budget the calendar, paged spending, retirement, replay and per-limit read, which are requirements. No mechanism a simpler implementation could drop without losing a requirement. Small reductions:

1. Three copies of the route-key idiom (`inputs.ts:129` `routeKey`, `admission.ts:153` local `key`, `reads.ts` `allocationsOf` sort); one helper would do.
2. `clockTime` lives in `counting.ts` but is the admission clock used by limits, reads and admission.
3. File-local types exported and unused elsewhere: `CurrentWindow`, `LimitRow`, `CountAt`, `MovingOperation`, `Movement`, `AllocationMoney`, `scopeInput`.
4. `limit-replay.ts` (60) and `reservation-replay.ts` (84) each serve one file; readable, recorded, not blocking.
5. `readPlatformLimits` adds a public function and an `accountId: null` branch for one script (M01).

No dead code; nothing remains of `totals.ts`.

## Transition

Gone: `usage_total`, `totals.ts`, the operation money columns and `usage_operation_amounts_check`, `settledBySource`, `MAX_SOURCES`, `LIMIT_SLOTS`, the old `MAX_LIMITS = 4`, the one-cap opening, the `now()` default, Admin's `usage_total`, `usage_operation` and `usage_attempt` grants. Admin's `MAX_LIMITS = 64` is a new response bound mirroring USG-67. No coexistence. Existing local databases: the migration refuses with a named error and never resets; the provider mapping is frozen and unverified against real data (not authorized). Consumers coherent: no raw SQL on `usage_operation` or `usage_attempt` outside Usage and the operator script; Story Play reads through `readOperation`; `scripted-route.json` carries `supplier`; the guide tells the owner to add `"supplier": "openrouter"` to the private live route file.

## Findings

- **M01 (Medium). `readPlatformLimits` is a public contract added during construction.** USG-36 and USG-53 gained it (`account-usage.ts:117`, `activeLimits` null branch, `usage-operator.mjs:91-92,175`); the approved baseline did not list it. The need is real (provisioning reads platform limits before any account exists) and follows "change the provider, not bend the consumer", and it is written and tested. Condition: record this tech-lead decision in the EPIC as well as the issue.
- **M02 (Medium). USG-49 is not demonstrated on the final code.** The receipt `prototypes/receipts/usg49-1m.json` is of 7f47ccd8e (`"dirty": true`, `"met": false`), before the newest-window correction; the correction is proved by a plan in README prose (99.9 ms → 0.115 ms at 160,000 windows), not stored in the receipt. Condition: rerun the measurement on the final commit and save a clean receipt, or the owner accepts NOT RUN.
- **M03 (Medium). Story Play reads a whole operation to get one number.** `inspection/steps.ts:99-114` (`withExpense`) calls `readOperation` (about six queries) per attempt for `settledMicrousd`; `attempt/context.ts` calls it for `mode` only. Plan-compliant (the EPIC planned it); the consumer pays for a provider shape. Recommended: a light Usage read; follow-up, not blocking.
- **M04 (Medium). Growth 2.3× the issue estimate, not reconciled in the record.** Cause is requirements the estimate did not count. Record why; apply Necessity items 1 to 3 when the files are next touched.
- **M05 (Medium). Stale maintained facts.** `docs/architecture/information.md:17` lists `usage_total`; `apps/api/README.md:60` omits `GET /admin/accounts/:userId/usage/spending`.
- **L01 (Low).** `allowance.ts:49` maps a `retired` status `setLimit` can never return, because `setLimit` and `retireLimit` share a return type; a `setLimit` return of `'set' | 'existing'` removes it.
- **L02 (Low).** `route_mismatch` is reported as `model_failure` plus `console.error` (`model-call/transitions.ts:54-60`); SP-203's "configuration fault" is only a log line.
- **L03 (Low).** `scope_key` has no explicit collation (`COLLATE "C"` would make page order collation-independent); `scopeKeyOf` (`meters.ts:42`) and the generated column encode the key separately, and a divergence would make `metersOf` miss meters (a limit would count zero: fail open). Tests exercise the agreement.
- **L04 (Low).** `spec-lock-order.integration.ts:59,68,73` interleave by timers (`sleep(400/100/700)`).
- **L05 (Low).** `calendar.ts:37` maps a missing column to an empty period; `limits.ts:109,117` rely on `undefined !== null` to mean "no current limit".
- **L06 (Low).** A local `.env.play.route.json` without `supplier` fails in `config.mjs` with a message that does not name the field.
- **L07 (Low).** 02 to 05 landed as one commit (7f47ccd8e) because the commit hook builds every dependent unit; reviewable only by directory.
- **Info.** `reserveAttempt` checks route membership before the closed, expired and payer refusals (USG-16, USG-17 silent on order); reservation replay does not compare `host` (evidence only).

## Limits of this review

Nothing was run (tests, lint, typecheck, gate, build, database); the migration and grants were read, not applied. Not read in full: the `spec-*` integration files and fixtures beyond titles, `reconcile.ts` and `spec-lock-order`; Admin and web admin tests; `local-admin.e2e.mjs`; the snapshot against `drizzle-kit generate`; `schema-baseline.json`; the USG-49 loader and plans; `tables/limits.ts`, `tables/operations.ts`, `clearance.ts`; web admin's page reset on refresh. `docs/system/financial-integrity.md` and the product pages were not re-read against the build. The journey is not demonstrated. Footprint and per-file size were not reviewed as a gate.

## Disposition

Recorded by the coordinator on the candidate's branch; the review text above is the reviewer's, condensed in layout only.

- **M01:** recorded in the [EPIC](../implementation/EPIC.md#construction-decisions-tech-lead).
- **M02:** met. Rerun on 6f9be10d9, receipt `usg49-1m-final.json`: largest phase p95 42.9 ms at 20 changes per second, reconciliation PASS.
- **M03:** follow-up in the EPIC's remaining obligations; inspection is development-only (SP-140).
- **M04:** the estimate was low because it did not count the calendar, paging, retirement, replay and per-limit read; Necessity items 1 to 3 go with the next change to those files (EPIC remaining obligations).
- **M05:** fixed in place.
- **L01 to L07:** L02 is reported to the owner (a persisted reason is a Story Play contract change); L01, L03, L05, L06 are follow-ups in the EPIC; L04 and L07 recorded, no change.
