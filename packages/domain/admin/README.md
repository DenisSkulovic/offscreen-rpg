# @offscreen/admin

Local-development administration: which staff member may see or change which account, and the audit of it. It is not a production permission system.

| Entry | Contents |
| --- | --- |
| `@offscreen/admin` | `createAdminOperations`, `createAccountAdministration` (from Usage), the profile readers, the two database login checks, `errorCode` |
| `@offscreen/admin/schemas` | Browser-safe request, response and grant shapes |
| `@offscreen/admin/db` | The `admin.access_audit` table |

| File | What it does |
| --- | --- |
| `src/access.ts` | Grant checks, session recheck, refusal codes |
| `src/accounts.ts` | Account list, account summary, Usage read |
| `src/operations.ts` | Allowance change, request limit (four at once) and shutdown |
| `src/audit.ts` | Audit insert |
| `src/local-profile.ts` | The private `.env.admin` file and its four grants |
| `src/allowance-login-check.ts` | Compares the allowance login's real rights with the grant file |
| `src/runtime-login-check.ts` | Refuses an ordinary API login that is not `game_runtime`, can read or change the audit, can write financial policy or receipts, or belongs to another role |
| `src/failures.ts` | Names the step and error code of an unexpected failure |

Local setup and API startup both run the two login checks.

Every read is audited and then rechecked before it is returned. A change is audited and rechecked before Usage is called, and rechecked again before the receipt is returned.

## Limits

- A lost response or an ended session can hide the receipt of a change that was saved (`outcome_unknown`). Read the account again; nothing is undone or retried automatically.
- A logout that happens while Usage is already writing does not cancel that write.
- Grants are fixed when the process starts. Removing or renewing one needs a restart.
- **Low:** a change in flight at shutdown is saved but answered `outcome_unknown`, because the shared auth drain refuses the final session check. Resending the same command returns the receipt.
- **Low:** a timeout between two statements is logged with code `unknown`.
- Account reads slow down as platform history grows; see [Usage](../../commerce/usage/README.md#local-account-administration).
- Only unit or source tests cover an unacknowledged audit insert, cleanup after a failed startup, symlinked or malformed profile files and two payer accounts in the browser.
- Unexpected failures answer `unavailable` or `outcome_unknown`. The API log names the step (`session-check`, `account-lookup`, `audit`, `usage-read`, `allowance-write` or the operation) and an error code such as a SQLSTATE, never the message, SQL or values.

```bash
pnpm --filter @offscreen/admin... build
pnpm --filter @offscreen/admin test
```
