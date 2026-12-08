# @offscreen/usage

Provider-expense custody component for Usage E1: whole-task cost envelopes, reservations, one-use private dispatch permits, exact settlement and protected operator recovery. Selected by [USG-D01-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-04--usg-d01-01-provider-expense-custody/CHANGE.md); contract in its [INTERFACES](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-04--usg-d01-01-provider-expense-custody/INTERFACES.md).

**Status: source only.** The package is a private workspace (`private: true`), unconsumed by any app or package. Funded activation, provider calls and a production consumer are not provided.

## Exports

| Path | Content |
| --- | --- |
| `@offscreen/usage` | `inspectOperation` (read-only) and the types `OperationLocator`, `ReadScope`, `OperationInspection`, `FinancialDisposition` only |
| `@offscreen/usage/administration` | Server only, for local Admin: `createAccountAdministration(db, { environment, grants })` with `readAccountUsage` and `setAccountAllowance` |
| `@offscreen/usage/db` | Exactly the seven Drizzle table objects, consumed by `tools/db-migrations` for schema generation |

Everything else (`openOperation`, `reserveAttempt`, `authorizeDispatch`, `consumePermit`, `observeAttempt`, `executeAdminCommand`, `closeOperation`) is a **private API** in package-local modules under `src/`. There is no public permit or operator command.

## Local account administration

`readAccountUsage` reads one user's account in a single read-only repeatable-read snapshot without the finance lock. `setAccountAllowance` publishes the `sponsored-lifetime` rule of that account's policy as an absolute amount, leaving every other rule as it was. It does not enable a payer, resume a lane or touch recorded expense. Both check the caller's shell and exact-target grants at database time.

`db` must be the `game_admin_allowance` login. Its column grants are [admin-allowance-grants.sql](../../../infra/development/admin-allowance-grants.sql); a query that needs another column fails until the file changes. That login cannot write acknowledgment or reconciliation receipts. Holding its password still allows inserting any policy row, so it is for a trusted local process only.

Time limits (M03, not yet measured): each transaction sets `transaction_timeout = 5s`; a write waits at most 1s for the finance lock before that 5s starts. A read projects up to 40 rules plus one lifetime sum over raw history and returns `unavailable` rather than partial totals. Lock wait, transaction and request durations, pool and connection use, drain and large-history query plans still need native measurement.

## Scripts

| Script | Meaning |
| --- | --- |
| `build` / `typecheck` | `tsc` / `tsc --noEmit` |
| `test` | `tsc -p tsconfig.test.json` into `build/`, then offline `build/test/unit/*.test.js`; never imports a native fixture and never needs a database |
| `test:integration` | `tsc -p tsconfig.test.json` then `node --test --test-concurrency=1 build/test/integration/*.integration.js` (G03; native) |

## Native custody qualification (G03) — NOT RUN

The assigned native command is

```text
USAGE_TEST_DISPOSABLE=1 USAGE_TEST_PG_MAJOR=<17|18> USAGE_TEST_ADMIN_URL=postgres://postgres:<pw>@127.0.0.1:<port>/postgres \
  pnpm --filter @offscreen/usage test:integration
```

It requires a separately authorized, owned, fresh, loopback PostgreSQL primary (dev pin 18 and CI compatibility 17) on a distinct port, plus `psql` and `bash`. The fixture refuses ambient `DATABASE_URL`, any URL option or role/database override, a non-`postgres` admin, other databases or roles, and any preexisting `game`, `lab`, `game_migrate`, `game_runtime` or fixture role. It creates and removes only its own databases and roles, never adopts anything, and uses a loopback plaintext fault proxy only against that instance. `USAGE_TEST_DISPOSABLE=1` is an operator assertion, not proof of ownership or authorization.

**G03 and G04 are NOT RUN.** Nothing here claims native PASS, main integration, ordinary migration exposure (`pnpm dev:migrate`), actual supplier charge, privacy or funded activation.
