# @offscreen/admin

Local-development administration: which staff member may see or change which account, and the audit of it. It is not a production permission system.

| Entry | Contents |
| --- | --- |
| `@offscreen/admin` | `createAdminOperations`, `createAccountAdministration` (from Usage), `parseLocalAdminProfile`, `readLocalAdminProfile` |
| `@offscreen/admin/schemas` | Browser-safe request, response and grant shapes |
| `@offscreen/admin/db` | The `admin.access_audit` table |

| File | What it does |
| --- | --- |
| `src/access.ts` | Grant checks, session recheck, refusal codes |
| `src/accounts.ts` | Account list, account summary, Usage read |
| `src/operations.ts` | Allowance change, request limit (four at once) and shutdown |
| `src/audit.ts` | Audit insert |
| `src/local-profile.ts` | The private `.env.admin` file and its four grants |
| `src/allowance-login-check.ts` | Compares the database login's real rights with the grant file; used by local setup and API startup |

Every read is audited and then rechecked before it is returned. A change is audited and rechecked before Usage is called, and rechecked again before the receipt is returned.

## Limits

- A lost response or an ended session can hide the receipt of a change that was saved (`outcome_unknown`). Read the account again; nothing is undone or retried automatically.
- A logout that happens while Usage is already writing does not cancel that write.
- Grants are fixed when the process starts. Removing or renewing one needs a restart.
- Unexpected failures answer `unavailable` or `outcome_unknown` without logging the cause, so diagnosing one needs a debugger or database logs.

```bash
pnpm --filter @offscreen/admin... build
pnpm --filter @offscreen/admin test
```
