# @offscreen/usage

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md)** (USG-1..USG-71). Cross-package spending obligations: [financial integrity](../../../docs/system/financial-integrity.md). This README is the source map, consumer list, known gaps and verification notes.

The provider-expense ledger: paying accounts, limits per mode, scope and window, operations that hold a task's cap, attempts reserved, authorized once and settled at a reported or estimated cost, the freeze of an account or the platform, and the reads over them. Source-agnostic: a call is described by its source, provider and item. Native PostgreSQL/Drizzle under one advisory lock. Private workspace (`private: true`).

## Exports and consumers

| Subpath | Content | Consumers |
| --- | --- | --- |
| `@offscreen/usage` | `readOperation` and the shared types (`Mode`, `Outcome`, `DenyReason`, the result shapes) | Story Play (refusal-code types, reads) |
| `@offscreen/usage/composition` | `createUsageServices`: the services for funded work (`finance`, `payers`, `admission`, `operations`, `attempts`, `settlement`, `reconciliation`, `clearance`, `reads`) | Story Play only; dependency-cruiser (`usage-composition-importers`) restricts importers |
| `@offscreen/usage/administration` | `financeTransaction`, `createAccount`, `setFreeze`, `readPlatformFreeze`, `listUsageAccounts`, `setLimit`, `retireLimit`, `readAccountUsage`, `readAccountSpending`, `readPlatformLimits`, `readOperation` | `@offscreen/admin` (account reads, lifetime limits and freezes); the local scripts in `infra/development/` load the built file |
| `@offscreen/usage/db` | The twelve Drizzle tables and the constants `ATTEMPT_STATES`, `MODES`, `WINDOWS` | `tools/db-migrations` schema registry and its identity test |
| `@offscreen/usage/testing` | `fakeUsage` for unit tests (USG-72); `createAccount`, `setFreeze`, `setLimit`, `retireLimit` for integration tests | Consumers' test files only (`testing-subpath-test-only`) |

Other consumers:

- **Migrations** in `packages/foundation/db/migrations/`: `0019_usage_ledger` moves every earlier Usage table whole into the `usage_archive` schema, creates the ledger, carries accounts, limits and money forward, and revokes from `game_runtime` delete and truncate everywhere, update of change and settlement records, and insert and update of limits.
- **Grants, local development only:** [admin-allowance-grants.sql](../../../infra/development/admin-allowance-grants.sql) for the `game_admin_allowance` login, checked by `@offscreen/admin` at startup (`src/db/permissions.ts`).
- **Local provisioning:** the `pnpm dev:play` commands in `infra/development/` set accounts and limits with the migrator login.
- **Story Play erasure** never deletes Usage rows.

## Source map

| File | Responsibility |
| --- | --- |
| `src/usage.module.ts`, `src/usage-services.types.ts` | `createUsageServices` and the services a consumer takes as one argument (USG-54) |
| `src/finance/` | `FinanceTransactionService.financeTransaction`: the lock, `busy`, `transaction_failed` and `commitUnknown`; the closed `DenyReason` list |
| `src/ledger/` | The rows several operations lock and change, an allocation’s money moving with its meters, and whether a payer may spend |
| `src/meters/` | Meter movement: the one place meters, meter days and elapsed windows change (USG-38); scope keys |
| `src/counting/` | What each limit counts at one admission time: its meter, the platform's calendar periods (USG-5) and sums, and its current elapsed window |
| `src/admitting/` | Opening and the headroom check (USG-9 to USG-13), and the elapsed windows an admission counts in (USG-64) |
| `src/operating/` | Bind and close |
| `src/attempting/` | Reserve (including `expect: 'existing'`, the replay-only verification of USG-57), authorize and release |
| `src/settling/` | `recordEffect` and `settleAttempt`: the effect’s identity, then the cost; the one correction of a cost; and the append of a settlement record (USG-22 to USG-29) |
| `src/reconciling/` | Which estimates are due to be reconciled, their correction and their next read (USG-73 to USG-75), and how much spending still waits for one (USG-36) |
| `src/clearing/` | `deliverability` (USG-58) and `attemptClearance`, the one-attempt read of USG-56 |
| `src/limiting/`, `src/freezing/`, each feature’s `*.rules.ts` | Usage’s rules, each a function from what was read to a decision. The real services and the fake call the same ones |
| `src/values/` | The values every input is made of, with their bounds (USG-46, USG-47); each feature's own inputs are its `*.schema.ts` |
| `src/accounts/` | Accounts: `lockPayer` and `createAccount` |
| `src/freezing/` | The versioned freeze changes of an account or the platform, and whether spending is frozen (USG-69) |
| `src/limiting/` | `setLimit` and `retireLimit`: versioned, recorded limit changes, retirement and reactivation, the active-limit bound |
| `src/reading/` | `readOperation`, the paged account list (USG-71), `readAccountUsage` and the platform's limits (USG-36) and the paged `readAccountSpending` (USG-65) |
| `src/account-administration.ts` | The `administration` entry (USG-53) |
| `src/testing/` | The `testing` entry (USG-60) and the fake Usage in memory (USG-72): storage, told answers and transactions |
| `src/money/` | Exact decimal and micro-USD arithmetic |
| `src/db/tables/index.ts` | Schema |

Starting symbols: `financeTransaction`, `openOperation`, `authorizeAttempt`, `settleAttempt`.

## Known gaps

- **Deferred.** Sliding windows, participant-facing period ends (the read exposes them), finer-grained locking, and a budget-management screen.
- **Failed work closed before it counted.** Operations closed as failed while an account's limits left their cost out keep those meters: what they had spent by then stays on the platform's only, a hold settled later counts on both, and reconciliation (USG-38) does not hold for the account. No migration restates them; development databases are disposable.
- **Tidying owed (built-result review 01, M04, L03, L05).** One helper for the route key (three copies today in `admitting/`, `reading/`); file-local types not exported; `scope_key` with `COLLATE "C"` and one owner of its encoding (`meters/meter.rules.ts` `scopeKeyOf` repeats the generated column: a divergence would count a limit as zero); `limiting/limit-change.rules.ts` reads "no current limit" from `undefined !== null`.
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
