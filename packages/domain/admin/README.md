# @offscreen/admin

Local-development administration: which staff member may see or change which account, and the audit of it. It is not a production permission system.

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** This page maps the source, its verification and its known gaps.

## Entry points

| Entry | Contents | Consumers |
| --- | --- | --- |
| `@offscreen/admin` | Server only: `createAdminOperations` and the `AdminOperations`, `AdminCaller` and `AdminResult` types; `readLocalAdminProfile`; the two database login checks `checkRuntimeDatabaseRole` and `checkAllowanceDatabaseRole`, `expectedAllowanceRights` and the role lookup `allowanceRoleExists`; `errorCode`; `createAccountAdministration`, re-exported from Usage because only this package may import `@offscreen/usage/administration` | `apps/api` local Admin entry; `infra/development/admin-setup.mjs` (built files) |
| `@offscreen/admin/schemas` | Browser-safe request, response and grant shapes | `apps/api` Admin controller, `@offscreen/admin-web` |
| `@offscreen/admin/db` | The `admin.access_audit` table | `tools/db-migrations` schema registry |

## Source map

| File | What it does |
| --- | --- |
| `src/authorization.ts` | Exact grants, the fresh session and grant check, the target check and its concealed denial |
| `src/accounts.ts` | Account list, account summary and Usage read |
| `src/allowance.ts` | The allowance change: admission before Usage, Usage's write, and the receipt or refusal; after Usage is called nothing unexpected is answered as "not saved" |
| `src/operations.ts` | The public operations, the four-request limit and shutdown |
| `src/failures.ts` | Names the step and error code of an unexpected failure; a failing reporter changes no answer |
| `src/local-profile.ts` | The private `.env.admin` file and its four grants |
| `src/schemas.ts` | The shapes shared with the API and the browser |
| `src/db/tables.ts` | The `admin.access_audit` table |
| `src/db/queries.ts` | The audit insert |
| `src/db/permissions.ts` | What the two database logins really are and may do, read from PostgreSQL's catalogs; the allowance login is compared with [`admin-allowance-grants.sql`](../../../infra/development/admin-allowance-grants.sql), whose small grammar it reads strictly; `allowanceRoleExists` tells setup whether the allowance login exists |

Host: `apps/api/src/admin-dev-main.ts`, `apps/api/src/bootstrap/local-admin.ts` and `apps/api/src/modules/admin/`. Setup and use: [local Admin access](../../../docs/runbooks/development.md#local-admin-access). Local setup and API startup both run the two login checks.

`src/db/queries.ts` holds the package's one type conversion. Observed cause: `@offscreen/db` is compiled as CommonJS and this package as an ES module, and TypeScript then reports Drizzle's declarations as incompatible. AuthN's `admin-accounts.ts` has the same one. Removing it belongs to the Foundation DB and AuthN boundary; building `@offscreen/db` as an ES module is one candidate fix, not an established requirement, and no module-format migration is commissioned.

## Verification

```bash
pnpm --filter @offscreen/admin... build
pnpm --filter @offscreen/admin test
```

The API's `admin-startup` and `admin-routes` tests, the setup tests in `infra/development/config.test.mjs`, Usage's native account-administration suites and the local Admin journey (`infra/development/local-admin.e2e.mjs`) cover the rest.

## Known gaps

- A lost response or an ended session can hide the receipt of a change that was saved (`outcome_unknown`). Read the account again; nothing is undone or retried automatically.
- A logout that happens while Usage is already writing does not cancel that write.
- Grants are fixed when the process starts. Removing or renewing one needs a restart.
- Lane binding and the no-lane read (ADM-02) are proven by unit, API, browser-component and native Usage tests, including a live lane appearing after a scripted read, and by the local Admin journey on an independently provisioned live lane through the API. A missing lane with an existing account is proven by unit tests only, because Usage cannot create that state.
- **Low:** a change in flight at shutdown is saved but answered `outcome_unknown`, because the shared auth drain refuses the final session check. Resending the same command returns the receipt.
- **Low:** a timeout between two statements is logged with code `unknown`.
- **Low:** a target refused by Usage's own database-time grant check after Admin's check passed answers 404 without a denial audit row.
- Account reads slow down as platform history grows; see [Usage](../../commerce/usage/README.md#known-gaps).
- Only unit or source tests cover an unacknowledged audit insert, cleanup after a failed startup, symlinked or malformed profile files and two payer accounts in the browser.
- Unexpected failures answer `unavailable` or `outcome_unknown`. The API log names the step (`session-check`, `account-lookup`, `audit`, `usage-read`, `allowance-write` or the operation) and an error code such as a SQLSTATE, never the message, SQL or values.
- The local Admin journey (`pnpm test:admin:e2e`) refuses a wrong login natively: on the allowance login an extra table right, a grant option, a parameter privilege and a missing column right; on the ordinary login an audit read, audit `REFERENCES` and `MAINTAIN`, a finance column write directly and through PUBLIC, a membership, a trigger right, an audit grant option, ownership of a finance table and an executable security-definer function. A wrong database or role was verified once by ADM-SIMP-01 ([evidence](../../../work/changes/archive/2026-12/other/2026-12-09--adm-simp-01-admin-renewal/evidence/native-permissions.md)), not by a retained test.
