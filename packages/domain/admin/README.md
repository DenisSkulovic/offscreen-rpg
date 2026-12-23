# @offscreen/admin

Local-development administration: which staff member may see or change which account, and the audit of it. It is not a production permission system.

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** This page maps the source, its verification and its known gaps.

## Entry points

| Entry | Contents | Consumers |
| --- | --- | --- |
| `@offscreen/admin` | Server only: `createAdminServices` (the API's operations) and `createAdminLoginServices` (`logins`, the two database login checks and the allowance role lookup, and `profiles`, the private profile reader); the service and `AdminCaller`/`AdminResult` types; `expectedAllowanceRights`; `errorCode`. Only this package may import `@offscreen/usage/administration` | `apps/api` local Admin entry; `infra/development/admin-setup.mjs` (built files) |
| `@offscreen/admin/schemas` | Browser-safe request, response and grant shapes | `apps/api` Admin controller, `@offscreen/admin-web` |
| `@offscreen/admin/db` | The `admin.access_audit` table | `tools/db-migrations` schema registry |

## Source map

| Path | What it does |
| --- | --- |
| `src/admin.module.ts` | Creates the services |
| `src/requests/` | The operations the API calls (`admin-operations.service.ts`) and the four-request limit and shutdown (`request-gate.service.ts`) |
| `src/authorizing/` | Exact grants and the session and database-clock checks (`access.*`), the target check and its concealed denial (`permission.service.ts`), the audit insert and the audited release of a read |
| `src/accounts/` | The caller's actions, the account list and account summary |
| `src/reading-usage/` | The Usage read of both modes, later pages of spending, the Usage account list, the platform's freeze read, and the database-clock grant check around every read of Usage |
| `src/changing-usage/` | The allowance and freeze changes (`spending-control.service.ts`) and what they share: admission, the check that the named account is the user's, the grant checks around Usage's write and the outcomes; after Usage is called nothing unexpected is answered as "not saved" |
| `src/local-profile/` | The private `.env.admin` file and its grants |
| `src/database-logins/` | What the two database logins really are and may do, read from PostgreSQL's catalogs; the allowance login is compared with [`admin-allowance-grants.sql`](../../../infra/development/admin-allowance-grants.sql), whose small grammar it reads strictly; also whether the allowance login exists |
| `src/failures/` | Names the step and error code of an unexpected failure; a failing reporter changes no answer |
| `src/admin.schema.ts` | The shapes shared with the API and the browser, with `freeze.schema.ts` and `values.schema.ts` |
| `src/db/` | The `admin.access_audit` table and the Drizzle type narrowing |

Host: `apps/api/src/admin-dev-main.ts`, `apps/api/src/bootstrap/local-admin.ts` and `apps/api/src/modules/admin/`. Setup and use: [local Admin access](../../../docs/guides/local-admin.md). Local setup and API startup both run the two login checks.

`src/db/drizzle.mapper.ts` holds the package's one type conversion. Cause: `@offscreen/db` is compiled as CommonJS and this package as an ES module, and TypeScript then reports Drizzle's declarations as incompatible. AuthN's `src/db/queries.ts` has the same one. Removing it belongs to the Foundation DB and AuthN boundary; building `@offscreen/db` as an ES module is one candidate fix, not an established requirement, and no module-format migration is commissioned.

## Verification

```bash
pnpm --filter @offscreen/admin... build
pnpm test:unit --filter=@offscreen/admin
DB_TEST_ADMIN_URL=postgres://postgres:<pw>@127.0.0.1:<port>/postgres pnpm test:integration --filter=@offscreen/admin
```

The unit tests cover everything before Usage is called. The integration tests (`test/integration/usage.integration.ts`) run the Usage read and the change against a fresh migrated database as the real `game_admin_allowance` login with the grant file applied: figures per mode, spending pages, replay, conflict, stale version, foreign account, database-clock expiry, answers after Usage wrote, and that the runtime login cannot write limits or delete Usage ledger rows. The API's `admin-startup` and `admin-routes` tests, the setup tests in `infra/development/config.integration.mjs` and the local Admin journey (`infra/development/local-admin.e2e.mjs`) cover the rest.

## Known gaps

- A lost response or an ended session can hide the receipt of a change that was saved (`outcome_unknown`). Read the account again; nothing is undone or retried automatically.
- A logout that happens while Usage is already writing does not cancel that write.
- Grants are fixed when the process starts. Removing or renewing one needs a restart.
- A grant that expires between the change and its commit is checked by the second database-clock check, but no test reaches that instant deterministically.
- The Usage read is two snapshots, one per mode, not one moment across both.
- **Low:** a change in flight at shutdown is saved but answered `outcome_unknown`, because the shared auth drain refuses the final session check. Resending the same command returns the receipt.
- **Low:** a timeout between two statements is logged with code `unknown`.
- **Low:** a target refused by the database-time grant check after the process-clock check passed answers 404 without a denial audit row.
- `changing-usage/change.rules.ts` maps a `retired` receipt that `setLimit` never returns, because Usage's `setLimit` and `retireLimit` share a result type.
- Only unit or source tests cover an unacknowledged audit insert, cleanup after a failed startup, symlinked or malformed profile files and two payer accounts in the browser.
- Unexpected failures answer `unavailable` or `outcome_unknown`. The API log names the step (`session-check`, `account-lookup`, `grant-check`, `audit`, `usage-read`, `allowance-write` or the operation) and an error code such as a SQLSTATE, never the message, SQL or values.
- The local Admin journey (`pnpm test:e2e:root`) refuses a wrong login natively: on the allowance login an extra table right, a grant option, a parameter privilege and a missing column right; on the ordinary login an audit read, audit `REFERENCES` and `MAINTAIN`, a finance column write directly and through PUBLIC, a membership, a trigger right, an audit grant option, ownership of a finance table and an executable security-definer function. No retained test covers a wrong database or role.
