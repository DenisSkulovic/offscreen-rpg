# @offscreen/usage

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md)** (USG-1..USG-71). Cross-package spending obligations: [financial integrity](../../../docs/system/financial-integrity.md). This README is the source map, consumer list, known gaps and verification notes.

The provider-expense ledger: paying accounts, limits per mode, scope and window, operations that hold a task's cap, attempts reserved, authorized once and settled at exact cost, the freeze of an account or the platform, flags, and the reads over them. Source-agnostic: a call is described by its source, provider and item. Native PostgreSQL/Drizzle under one advisory lock. Private workspace (`private: true`).

## Exports and consumers

| Subpath | Content | Consumers |
| --- | --- | --- |
| `@offscreen/usage` | `clearance`, `readOperation` and the shared types (`Mode`, `Outcome`, `DenyReason`, the result shapes) | Story Play (refusal-code types, reads) |
| `@offscreen/usage/composition` | `financeTransaction`, `lockPayer`, `openOperation`, `checkHeadroom`, `bindExecution`, `reserveAttempt`, `authorizeAttempt`, `releaseAttempt`, `settleAttempt`, `claimReconciliations`, `correctAttempt`, `postponeReconciliation`, `closeOperation`, `clearance`, `deliverability`, `attemptClearance`, `readOperation`, `usageOf` | Story Play only; dependency-cruiser (`usage-composition-importers`) restricts importers |
| `@offscreen/usage/administration` | `financeTransaction`, `createAccount`, `setFreeze`, `readPlatformFreeze`, `listUsageAccounts`, `setLimit`, `retireLimit`, `resolveAttempt`, `acknowledgeFlag`, `readAccountUsage`, `readAccountSpending`, `readPlatformLimits`, `readOperation` | `@offscreen/admin` (account reads, lifetime limits and freezes); the local scripts in `infra/development/` load the built file |
| `@offscreen/usage/db` | The thirteen Drizzle tables and the constants `ATTEMPT_STATES`, `FLAGS`, `MODES`, `SETTLEMENT_KINDS`, `WINDOWS` | `tools/db-migrations` schema registry and its identity test |
| `@offscreen/usage/testing` | `fakeUsage` for unit tests (USG-72); `createAccount`, `setFreeze`, `setLimit`, `retireLimit`, `resolveAttempt` for integration tests | Consumers' test files only (`testing-subpath-test-only`) |

Other consumers:

- **Migrations** in `packages/foundation/db/migrations/`: `0019_usage_ledger` moves every earlier Usage table whole into the `usage_archive` schema, creates the ledger, carries accounts, limits and money forward, and revokes from `game_runtime` delete and truncate everywhere, update of change and settlement records, and insert and update of limits.
- **Grants, local development only:** [admin-allowance-grants.sql](../../../infra/development/admin-allowance-grants.sql) for the `game_admin_allowance` login, checked by `@offscreen/admin` at startup (`src/db/permissions.ts`).
- **Local provisioning and recovery:** the `pnpm dev:play` commands in `infra/development/` set accounts and limits and settle held attempts with the migrator login.
- **Story Play erasure** never deletes Usage rows.

## Source map

| File | Responsibility |
| --- | --- |
| `src/transaction.ts` | `financeTransaction`: the lock, `busy`, `transaction_failed` and `commitUnknown`; the closed `DenyReason` list |
| `src/inputs.ts` | Every input's bounds (USG-46, USG-47) |
| `src/accounts.ts` | Accounts and `lockPayer` |
| `src/freeze.ts` | The versioned freeze changes of an account or the platform, and whether spending is frozen (USG-69) |
| `src/account-list.ts` | The paged list of accounts with their totals (USG-71) |
| `src/counting.ts` | What each limit counts at one admission time: its meter, calendar sums and current elapsed window |
| `src/admission.ts` | Opening and the headroom check (USG-9 to USG-13) |
| `src/windows.ts` | Records the elapsed windows an admission counts in (USG-64) |
| `src/meters.ts` | Meter movement: the one place meters, meter days and elapsed windows change (USG-38) |
| `src/calendar.ts` | The platform's calendar periods (USG-5) and what a meter settled in them |
| `src/limits.ts` | `setLimit` and `retireLimit`: versioned, recorded limit changes, retirement and reactivation, the active-limit bound |
| `src/operations.ts` | Bind and close; the row locks and allocation updates the other operations share |
| `src/decisions/` | Usage's rules, each a function from what was read to a decision: admission, operations, attempts, settlement, reconciliation, clearance, limit and freeze changes. The real operations and the fake call the same ones |
| `src/reservation-replay.ts` | Reads the recorded reservation a repeated call is compared with |
| `src/attempts.ts` | Reserve (including `expect: 'existing'`, the replay-only verification of USG-57), authorize and release |
| `src/clearance.ts` | `clearance` (USG-34), `deliverability` (USG-58) and `attemptClearance`, the one-attempt read of USG-56 |
| `src/settlement.ts` | Settle, operator resolution and flag acknowledgement |
| `src/reconciliation.ts` | Which estimates are due to be reconciled, their correction and their next read (USG-73 to USG-75) |
| `src/settlement-record.ts` | Flags and the settlement record of an attempt's reported outcomes |
| `src/composition/operations.ts` | `usageOf`: Usage's operations as one argument a consumer takes (USG-54) |
| `src/testing.ts`, `src/testing/` | The `testing` entry (USG-60) and the fake Usage in memory (USG-72): storage, told answers and transactions |
| `src/reads.ts` | `readOperation` |
| `src/account-usage.ts` | `readAccountUsage` (USG-36) and the paged `readAccountSpending` (USG-65) |
| `src/money.ts` | Exact decimal and micro-USD arithmetic |
| `src/db/tables/index.ts` | Schema |

Starting symbols: `financeTransaction`, `openOperation`, `authorizeAttempt`, `settleAttempt`.

## Known gaps

- **Deferred.** Sliding windows, participant-facing period ends (the read exposes them), finer-grained locking, and a budget-management screen.
- **Failed work closed before it counted.** Operations closed as failed while an account's limits left their cost out keep those meters: what they had spent by then stays on the platform's only, a hold settled later counts on both, and reconciliation (USG-38) does not hold for the account. No migration restates them; development databases are disposable.
- **Unknown outcome without an effect identity.** An attempt reported `unknown` with no provider effect identity cannot be looked up; an operator resolves it with evidence gathered by hand through `resolveAttempt`.
- **Tidying owed (built-result review 01, M04, L03, L05).** One helper for the route key (three copies today in `inputs.ts`, `admission.ts`, `reads.ts`); `clockTime` beside admission; file-local types not exported; `scope_key` with `COLLATE "C"` and one owner of its encoding (`meters.ts` `scopeKeyOf` repeats the generated column: a divergence would count a limit as zero); `limits.ts` reads "no current limit" from `undefined !== null`.
- **Story Play reads a whole operation for one figure.** Development inspection calls `readOperation` (about six queries) per attempt for its settled cost, and `readAttempt` for its mode; a light read would serve both (review M03).
- **One global lock.** All of Usage's changes serialize on advisory lock `714092631`.
- **Production roles.** Database roles and grants for production are not selected; the runtime login's limits revoke is the only Usage-specific grant in the shipped migrations.

## Scripts

| Script | Meaning |
| --- | --- |
| `build` / `typecheck` | `tsc` / `tsc --noEmit` |
| `test:unit` | Offline unit tests in `build/test/unit`; never needs a database |
| `test:integration` | The specification tests in `build/test/integration`, one file at a time |

## Specification tests

```text
DB_TEST_ADMIN_URL=postgres://postgres:<pw>@127.0.0.1:<port>/postgres pnpm test:integration --filter=@offscreen/usage
```

Needs one disposable PostgreSQL superuser URL. The fixture creates a fresh database with the real migration history (or one cut at a named migration), the `game_migrate` and `game_runtime` roles if absent, and removes what it created. Tests are named by the USG statement they prove. Limits are written through the migrator login, as the provisioning scripts do. No test makes a provider call.
