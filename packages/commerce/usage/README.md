# @offscreen/usage

Provider-expense custody component for Usage E1: whole-task cost envelopes, reservations, one-use private dispatch permits, exact settlement and protected operator recovery. Selected by [USG-D01-01](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-04--usg-d01-01-provider-expense-custody/CHANGE.md); contract in its [INTERFACES](https://github.com/DenisSkulovic/offscreen-rpg/blob/cfa863550be962b04e1a169fdfb408936dc654e9/work/changes/archive/2026-12/other/2026-12-04--usg-d01-01-provider-expense-custody/INTERFACES.md).

**Status:** private workspace (`private: true`). Local Offscreen Control uses `@offscreen/usage/administration`. Production funded activation is not provided.

## Exports

| Path | Content |
| --- | --- |
| `@offscreen/usage` | `inspectOperation` (read-only) and the types `OperationLocator`, `ReadScope`, `OperationInspection`, `FinancialDisposition` only |
| `@offscreen/usage/administration` | Server only, for local Admin: `createAccountAdministration(db, { environment, grants })` with `readAccountUsage` and `setAccountAllowance` |
| `@offscreen/usage/db` | Exactly the seven Drizzle table objects, consumed by `tools/db-migrations` for schema generation |

Everything else (`openOperation`, `reserveAttempt`, `authorizeDispatch`, `consumePermit`, `observeAttempt`, `executeAdminCommand`, `closeOperation`) is a **private API** in package-local modules under `src/`. There is no public permit or operator command.

## Monetary policy belongs to the lane

Every policy revision carries the `lane_id` of the lane it governs: the key is `(lane_id, scope_kind, scope_key, revision)` and the `publish_policy` receipt names the same lane. The account stays shared; each lane keeps its own platform and account rules, so a live lane and a scripted lane never read, consume or replace each other's allowances. Admission, reserve, authorize, account administration and the expense read use the lane of the admitted operation; a lane with no policy refuses new expenditure and never falls back to another lane's. Settlement and closure do not read policy, so an old liability always settles and closes. A retired story policy that still holds rules in any lane refuses new funding for its story. Migration `0018` filled `lane_id` from each revision's unique publish receipt and refuses a revision whose receipt is missing or ambiguous.

## Selected-operation expense read

`@offscreen/usage/composition` exports `readOperationExpense(tx, scope, after?)`, a read-only projection of one operation's dispatch rows, exact booked USD, micro-USD totals, final-observation token coverage and the admitted sponsored-lifetime limit. Run it inside the caller's repeatable-read transaction. It takes no finance lock and writes nothing. The scope must be well formed and match the stored operation exactly, and the account must be owned by `actorId`; otherwise the result is `unavailable`. An `after` cursor beyond the operation's admitted dispatch bound gives `invalid-after`. The current Workbench caller is local `development-poc` only, using the existing `play prepare` grant profile in `infra/development/usage-custody-grants.sql`; the shipped game_runtime role is not qualified for this read. Reconcile its unbounded incident EXISTS predicate with the owning incident/disposition and totals semantics whenever those change. No new financial authority or production activation follows from this interface.

## Local account administration

`readAccountUsage` reads one user's account in a single read-only repeatable-read snapshot without the finance lock. `setAccountAllowance` publishes the `sponsored-lifetime` rule of that account's policy as an absolute amount, leaving every other rule as it was. It does not enable a payer, resume a lane or touch recorded expense. Both check the caller's shell and exact-target grants at database time.

`db` must be the `game_admin_allowance` login. Its column grants are [admin-allowance-grants.sql](../../../infra/development/admin-allowance-grants.sql); a query that needs another column fails until the file changes. That login cannot write acknowledgment or reconciliation receipts. Holding its password still allows inserting any policy row, so it is for a trusted local process only.

Time limits: each transaction sets `transaction_timeout = 5s`; a write waits at most 1s for the finance lock before that 5s starts. A read projects up to 40 rules plus one lifetime sum for the administration-selected transport (`live` when a live lane exists, otherwise the sole scripted lane) and returns `unavailable` rather than partial totals. Rule headroom and administration usage never mix scripted and live lane accounting.

Measured on one developer machine, synthetic history (2 attempts and 2 observations per operation, 2 account and 1 platform rule), PostgreSQL 18. Not a capacity claim.

| Operations | Account read (median) |
| --- | --- |
| 1,000 | 15–17 ms |
| 10,000 | 85 ms |
| 100,000 | 1.2 s (1.0 s on 17) |
| 300,000 | 3.1 s |
| 500,000 | `unavailable` at the 5s limit |

The uncontended allowance write stayed at 6–9 ms up to 300,000. Request duration and connection use under sustained load are not measured.

Known limits:

- **Medium:** read time grows with total platform history, because the platform sum and the lane hold facts scan all of it; more rules reach the timeout sooner. A partial index on `usage_observation(attempt_id) where requires_hold` is an untested idea for the hold facts only.
- **Medium, gameplay admission:** it runs the same sums while holding the finance lock, about 1.0–1.2 s at 100,000 operations, longer than the 1s other finance work waits. Durations measured; the collision was not reproduced. [USG-D01 E2](../../../work/designs/open/usage/E2-INVESTIGATION.md) holds the capacity investigation.
- **Low:** with no free Admin connection for 2s the write throws and is reported as unconfirmed although nothing was sent. Resending is safe. A fix belongs in the finance runner shared with gameplay.
- **Low, tests:** `test/fixtures/authority.ts` orders policy revisions as text and breaks from revision 10.
- **Low, tests:** WSL2 can step the wall clock back by seconds; the "grant expires while waiting for the finance lock" test depends on a 600 ms sleep and can flake.

## Scripts

| Script | Meaning |
| --- | --- |
| `build` / `typecheck` | `tsc` / `tsc --noEmit` |
| `test` | `tsc -p tsconfig.test.json` into `build/`, then offline `build/test/unit/*.test.js`; never imports a native fixture and never needs a database |
| `test:integration` | `tsc -p tsconfig.test.json` then `node --test --test-concurrency=1 build/test/integration/*.integration.js` (G03; native) |

## Native custody qualification (G03) — not accepted

The assigned native command is

```text
USAGE_TEST_DISPOSABLE=1 USAGE_TEST_PG_MAJOR=<17|18> USAGE_TEST_ADMIN_URL=postgres://postgres:<pw>@127.0.0.1:<port>/postgres \
  pnpm --filter @offscreen/usage test:integration
```

It requires a separately authorized, owned, fresh, loopback PostgreSQL primary (dev pin 18 and CI compatibility 17) on a distinct port, plus `psql` and `bash`. The fixture refuses ambient `DATABASE_URL`, any URL option or role/database override, a non-`postgres` admin, other databases or roles, and any preexisting `game`, `lab`, `game_migrate`, `game_runtime` or fixture role. It creates and removes only its own databases and roles, never adopts anything, and uses a loopback plaintext fault proxy only against that instance. `USAGE_TEST_DISPOSABLE=1` is an operator assertion, not proof of ownership or authorization.

The suite passed for ADM-D01 A: 97/97 on PostgreSQL 18.7 at `08c1ce878`, and 96/96 on 17.12 at the earlier `03d12e8f9` source (before one later Usage case). That is not a G03 or G04 acceptance. Nothing here claims actual supplier charge, privacy or funded activation.
