# @offscreen/usage

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md)** (IDs `USG-n`). Cross-package spending obligations: [financial integrity](../../../docs/system/financial-integrity.md). This README is the consumer list, known gaps and verification notes.

The provider-expense ledger: paying accounts, limits per mode, scope and window, operations that hold a task's cap, attempts reserved, authorized once and settled at a reported or estimated cost, the freeze of an account or the platform, and the reads over them. Source-agnostic: a call is described by its source, provider and item. Native PostgreSQL/Drizzle under one advisory lock. Private workspace (`private: true`).

## Exports and consumers

| Subpath                           | Content                                                                                                                                   | Consumers                                                                                                                      |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `@offscreen/usage`                | `createUsageReadServices` (`reports`: `findOperation`) and the shared types (`Mode`, `Outcome`, `RefusalCode`, the result and view shapes) | No source imports it today                                                                                                     |
| `@offscreen/usage/composition`    | `createUsageServices`, the services for funded work: `finance`, `accounts`, `operations`, `attempts`, `settlement`, `reports`             | Story Play, model execution and image jobs; dependency-cruiser (`usage-composition-importers`) restricts importers                         |
| `@offscreen/usage/administration` | `createAdministrationServices`: `finance`, `accounts`, `limits`, `reports`                                                                | `@offscreen/admin` (account reads, lifetime limits and freezes); the local scripts in `infra/development/` load the built file; `tools/storyteller-evaluation`, in a database that it made itself |
| `@offscreen/usage/db`             | The twelve Drizzle tables and the constants `ATTEMPT_STATES`, `MODES`, `WINDOWS`                                                          | Story Play, model execution and image jobs (their table definitions); `tools/db-migrations` schema registry and its identity test          |
| `@offscreen/usage/testing`        | `fakeUsage` for unit tests (USG-72); `createSeedingServices` (`accounts`, `limits`) for integration tests                                 | Consumers' test files only (`testing-subpath-test-only`)                                                                       |

Other consumers:

- **Migrations** in [`tools/db-migrations/migrations/`](../../../tools/db-migrations/migrations): `0019_usage_ledger` moves every earlier Usage table whole into the `usage_archive` schema, creates the ledger, carries accounts, limits and money forward, and revokes from `game_runtime` delete and truncate everywhere, update of change and settlement records, and insert and update of limits.
- **Grants, local development only:** [admin-allowance-grants.sql](../../../infra/development/admin-allowance-grants.sql) for the `game_admin_allowance` login, checked by `@offscreen/admin` at startup (`src/db/permissions.ts`).
- **Local provisioning:** the `pnpm dev:play` commands in `infra/development/` set accounts and limits with the migrator login.
- **An erasure by a consumer** never deletes Usage rows.

## Source map

Every folder, with its job and what it may import, is in [Folders](REQUIREMENTS.md#folders); the services are in [Services](REQUIREMENTS.md#services).

Starting symbols: `financeTransaction`, `openOperation`, `authorizeAttempt`, `settleAttempt`.

## Known gaps

- **Deferred.** Sliding windows, showing people when a period ends (the read exposes it), and a budget-management screen.
- **Failed work closed before it counted.** Operations closed as failed while an account's limits left their cost out keep those meters: what they had spent by then stays on the platform's only, a hold settled later counts on both, and reconciliation (USG-38) does not hold for the account. No migration restates them; development databases are disposable.
- **The scope key has two owners.** `usage_meter.scope_key` has no `COLLATE "C"`, and its encoding has two owners, the generated column (`db/tables/meter.table.ts`) and `buildScopeKey` (`meters/meter.rules.ts`): a divergence would count a limit as zero.
- **Story Play reads a whole operation for one figure.** Development inspection calls `findOperation` (five queries) for each attempt's settled cost, and `AttemptOperationService.read` does the same for the operation's mode; a light read would serve both.
- **The account list reads each account's freeze with its own query**, up to 100 a page.
- **Page sizes are bounded two ways.** The account list clamps an out-of-range page size, while the spending read refuses it.
- **One operation is read without a snapshot.** `findOperation` runs its queries one after another, so a settlement committed between them can give totals that disagree; the account reads use one snapshot.
- **One global lock, then the payer's row.** All of Usage's changes serialize on advisory lock `714092631`. Each caller also names who pays (`NamedPayer`), whose `usage_account` row is locked next; freezes and changes of platform limits have advisory locks of their own (`finance-lock.repository.ts`). The one lock goes with [issue 630](https://github.com/DenisSkulovic/offscreen-rpg/issues/630).
- **The platform's totals can be in parts, and none is written yet.** `usage_meter.part` is 0 in every row: every read of the platform adds up all parts (USG-327), and the old key `usage_meter_scope_unique`, without the part, still admits one row for each total. The release that writes parts by paying account (USG-310) also drops that key and, for the platform's rows, the checks that no total is below zero, of `usage_meter` and of `usage_meter_day` (USG-311). The day table has no account column, so its check cannot stay for accounts alone. `reconciliation.integration.ts` and `spec-concurrent-payers.integration.ts` read `usage_meter` row by row and will have to sum.
- **Production roles.** Database roles and grants for production are not selected; the runtime login's limits revoke is the only Usage-specific grant in the shipped migrations.

## Scripts

| Script                | Meaning                                                                                                                                  |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `build` / `typecheck` | `tsc` / `tsc --noEmit`                                                                                                                   |
| `test:unit`           | The unit specs beside their files in `src/`, and the export check in `test/public`, which reads the built `dist`; never needs a database |
| `test:integration`    | The specification tests in `test/integration`, on a real PostgreSQL                                                                |

## Specification tests

```text
pnpm test:integration --filter=@offscreen/usage
```

It needs PostgreSQL ([check and test a change](../../../docs/guides/testing.md)). Tests are named by the USG statement they prove. Limits are written through the migrator login, as the provisioning scripts do. No test makes a provider call.
