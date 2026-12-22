# Use local Admin

**Type:** guide. **Task:** Give your own account access to Control (`/control`, titled Offscreen Control) in your checkout, to see Usage accounts, set allowances and freeze spending. **Reader:** a contributor whose checkout [runs locally](fresh-clone-bootstrap.md).

Nobody has Admin access until you grant it. How the grant works is described in [`infra/development/`](../../infra/development/README.md#local-admin-access); what Admin may do is owned by [`@offscreen/admin`](../../packages/domain/admin/README.md).

## Prerequisites

- This checkout's PostgreSQL runs and is migrated (`pnpm dev:db`, `pnpm dev:migrate`).
- You have signed up in the browser. `<email>` is that account's address.

## Steps

1. Grant access:

   ```sh
   pnpm dev:admin setup <email>
   ```

   It grants that one account Admin access for 7 days and writes `.env.admin`. It does not fund the account.

2. Restart `pnpm dev` (or start it).

3. To renew after 7 days, run the same `setup` again and restart the API. The same command gives the existing login the rights an update added: stop `pnpm dev`, run `pnpm dev:migrate`, run `setup`, start again.

4. To turn Admin off, stop `pnpm dev`, then:

   ```sh
   pnpm dev:admin disable
   ```

   The setting is kept as `.env.admin.disabled`; `setup` with the same email turns it on again. A running API keeps Admin until it restarts.

On `/control` you see your own account, the list of every Usage account of this checkout (by user ID, yours marked) and a button that freezes spending for the whole platform. Each account's page sets its allowance, also for a user who has none yet, and freezes or unfreezes that account.

Changing an allowance or a freeze in Control takes effect without a restart; granting, renewing or removing access needs one.

## Result

`http://127.0.0.1:<web-port>/control` opens for the granted account and shows its Usage and allowance, the Usage accounts and the platform's freeze.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `setup` refuses | A half-finished role, a recreated database, or a different account than the existing grant | It changed nothing; follow [local Admin access](../../infra/development/README.md#local-admin-access) to recover deliberately |
| The API stops at start with an Admin error | `.env.admin` is invalid, a link, readable by others, or present together with `.env.admin.disabled` | Fix or remove the file; the API does not start until then |
