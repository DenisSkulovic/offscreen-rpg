# @offscreen/usage

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md)** (IDs `USG-n`). Cross-package spending obligations: [financial integrity](../../../docs/system/financial-integrity.md). This README is the source map, consumer list, known gaps and verification notes.

The provider-expense ledger: paying accounts, limits per mode, scope and window, operations that hold a task's cap, attempts reserved, authorized once and settled at a reported or estimated cost, the freeze of an account or the platform, and the reads over them. Source-agnostic: a call is described by its source, provider and item. Native PostgreSQL/Drizzle under one advisory lock. Private workspace (`private: true`).

## Exports and consumers

| Subpath | Content | Consumers |
| --- | --- | --- |
| `@offscreen/usage` | `createUsageReadServices` (`reports`: `readOperation`) and the shared types (`Mode`, `Outcome`, `DenyReason`, the result and view shapes) | No source imports it today |
| `@offscreen/usage/composition` | `createUsageServices`, the services for funded work: `finance`, `accounts`, `operations`, `attempts`, `settlement`, `reports` | Story Play and model execution; dependency-cruiser (`usage-composition-importers`) restricts importers |
| `@offscreen/usage/administration` | `createAdministrationServices`: `finance`, `accounts`, `limits`, `reports` | `@offscreen/admin` (account reads, lifetime limits and freezes); the local scripts in `infra/development/` load the built file |
| `@offscreen/usage/db` | The twelve Drizzle tables and the constants `ATTEMPT_STATES`, `MODES`, `WINDOWS` | Story Play and model execution (their table definitions); `tools/db-migrations` schema registry and its identity test |
| `@offscreen/usage/testing` | `fakeUsage` for unit tests (USG-72); `createSeedingServices` (`accounts`, `limits`) for integration tests | Consumers' test files only (`testing-subpath-test-only`) |

Other consumers:

- **Migrations** in `packages/foundation/db/migrations/`: `0019_usage_ledger` moves every earlier Usage table whole into the `usage_archive` schema, creates the ledger, carries accounts, limits and money forward, and revokes from `game_runtime` delete and truncate everywhere, update of change and settlement records, and insert and update of limits.
- **Grants, local development only:** [admin-allowance-grants.sql](../../../infra/development/admin-allowance-grants.sql) for the `game_admin_allowance` login, checked by `@offscreen/admin` at startup (`src/db/permissions.ts`).
- **Local provisioning:** the `pnpm dev:play` commands in `infra/development/` set accounts and limits with the migrator login.
- **Story Play erasure** never deletes Usage rows.

## Source map

Each service's statements and the calls it may make are in [Services](REQUIREMENTS.md#services). A `*.rules.ts` file holds decisions from what was read; the services and the fake call the same ones. A `*.schema.ts` file holds a feature's inputs.

| Path under `src/` | Responsibility |
| --- | --- |
| `finance/` | `FinanceTransactionService`: the one transaction every change runs in, Usage's lock, `busy`, `transaction_failed` and `commitUnknown`. Also the closed `DenyReason` list, the database's clock and the values every input is made of, with their bounds (USG-46) |
| `accounts/` | `AccountService`: the paying account (`lockPayer`, `createAccount`), the versioned freeze of an account or the platform (USG-69), and whether a payer may spend now |
| `limits/` | `LimitService`: setting and retiring limits, what each limit counts at a moment (calendar periods, elapsed windows) and whether allocations fit all of them |
| `operations/` | `OperationService`: opening a task's budget, binding it to an execution, closing it and `deliverability` (USG-58). `OperationRepository` changes an allocation and moves its meters in one method |
| `attempts/` | `AttemptService`: reserving (including `expect: 'existing'`, the replay-only verification of USG-57), authorizing and releasing one provider call, and `attemptClearance` (USG-56) |
| `settlement/` | `SettlementService`: `recordEffect`, `settleAttempt`, the one correction of a cost, the settlement records, and which estimates are due to be checked again (USG-22 to USG-29, USG-73 to USG-75) |
| `reports/` | `UsageReportService`: `readOperation`, the paged account list (USG-71), `readAccountUsage`, the platform's limits and freeze (USG-36) and the paged `readAccountSpending` (USG-65) |
| `meters/` | `MeterRepository`, the one place meters, meter days and elapsed windows change (USG-38), and the scope and route keys |
| `money/` | Exact decimal and micro-USD arithmetic |
| `db/` | The schema (`tables/index.ts`) and how an instant is read as text |
| `composition/` | The `composition` entry (USG-54) |
| `testing/` | The `testing` entry (USG-60) and the fake Usage in memory (USG-72): one fake class for each service, the ledger, told answers and transactions |
| `usage.module.ts`, `usage-services.types.ts` | The create functions of the entries and the services each returns |
| `index.ts`, `account-administration.ts` | The root entry (USG-52) and the `administration` entry (USG-53) |

Starting symbols: `financeTransaction`, `openOperation`, `authorizeAttempt`, `settleAttempt`.

## Known gaps

- **Deferred.** Sliding windows, participant-facing period ends (the read exposes them), finer-grained locking, and a budget-management screen.
- **Failed work closed before it counted.** Operations closed as failed while an account's limits left their cost out keep those meters: what they had spent by then stays on the platform's only, a hold settled later counts on both, and reconciliation (USG-38) does not hold for the account. No migration restates them; development databases are disposable.
- **Tidying owed.** Some types that only their own file names are exported (for example `Payer` and `CreatedAccount` in `accounts/account.service.ts`, `Movement` in `meters/meter.repository.ts`). `usage_meter.scope_key` has no `COLLATE "C"`, and its encoding has two owners, the generated column (`db/tables/meter.table.ts`) and `buildScopeKey` (`meters/meter.rules.ts`): a divergence would count a limit as zero. `isActive` in `limits/limit.rules.ts` treats a limit that does not exist as not active only because `undefined !== null`.
- **Story Play reads a whole operation for one figure.** Development inspection calls `readOperation` (five queries) for each attempt's settled cost, and `AttemptOperationService.read` does the same for the operation's mode; a light read would serve both.
- **The account list reads each account's freeze with its own query**, up to 100 a page.
- **Page sizes are bounded two ways.** The account list clamps an out-of-range page size, while the spending read refuses it.
- **One global lock.** All of Usage's changes serialize on advisory lock `714092631`.
- **Production roles.** Database roles and grants for production are not selected; the runtime login's limits revoke is the only Usage-specific grant in the shipped migrations.

## Scripts

| Script | Meaning |
| --- | --- |
| `build` / `typecheck` | `tsc` / `tsc --noEmit` |
| `test:unit` | Offline unit tests in `build/test/unit` and the export check in `test/public`, which reads the built `dist`; never needs a database |
| `test:integration` | The specification tests in `build/test/integration`, one file at a time |

## Specification tests

```text
DB_TEST_ADMIN_URL=postgres://postgres:<pw>@127.0.0.1:<port>/postgres pnpm test:integration --filter=@offscreen/usage
```

Needs one disposable PostgreSQL superuser URL. The fixture creates a fresh database with the real migration history (or one cut at a named migration), the `game_migrate` and `game_runtime` roles if absent, and removes what it created. Tests are named by the USG statement they prove. Limits are written through the migrator login, as the provisioning scripts do. No test makes a provider call.
