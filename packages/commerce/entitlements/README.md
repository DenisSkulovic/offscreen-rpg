# Entitlements

**Requirements: [CONTRACT.md](CONTRACT.md).** Product policy: [access and entitlements](../../../docs/product/policies/access-and-entitlements.md). This README is the source map, development notes and known gaps.

`@offscreen/entitlements` answers whether an account holds a feature (`live_writing`) and records operators' changes to them. It owns two tables and never touches money or counts anything. The catalog is the feature definition, `entitlement_feature` and `entitlement_change` hold the account's own assignment, and `checkFeature` and `readFeatures` answer the effective decision; today's only sources are the catalog default and the account's last change ([purpose](CONTRACT.md#purpose)).

## Source map

| Entrypoint                   | Module             | Contents                                                                                                            |
| ---------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/entitlements`    | `src/catalog.ts`   | The feature catalog                                                                                                 |
|                              | `src/features.ts`  | `checkFeature`, `setFeature`, `readFeatures` and their result types                                                |
| `@offscreen/entitlements/db` | `src/db/tables.ts` | `entitlement_feature` (current state) and `entitlement_change` (every change); the migration registry imports them |

Migrations: `0020_entitlement_features` and `0024_entitlements_retire_daily_steps` in [`@offscreen/db`](../../foundation/db/README.md).

## Consumers

- The migration registry in [`tools/db-migrations`](../../../tools/db-migrations/README.md) imports the tables.
- Story Play's step admission calls `checkFeature` for `live_writing` inside the `financeTransaction` that opens the operation. Admin (`readFeatures`, `setFeature`) is the intended second consumer and does not use it yet ([proposal](../../../work/open/entitlements/PROPOSAL.md)).

## Development

From this package directory, with workspace dependencies built:

```bash
pnpm run build
pnpm run typecheck
ENTITLEMENTS_TEST_ADMIN_URL=postgres://postgres:…@127.0.0.1:…/postgres pnpm test:integration
```

The integration suite needs one disposable PostgreSQL superuser URL. It creates a fresh database from the real migration history and removes it afterwards.

## Known gaps

- **Admin does not use Entitlements.** No operator can show or change features yet, so only the default and changes made directly in the database reach Story Play.
- **Usage still decides account permission** through `usage_account.enabled` (`payer_disabled`). It leaves Usage when Story Play checks `live_writing`.
- **Database roles.** Both tables are writable by the runtime login, like every application table. Which login may change features is decided with Admin.
- **Upgrading a database that holds daily-step records.** `0024_entitlements_retire_daily_steps` refuses to run while any feature state or change record names `daily_steps` or a daily limit, and changes nothing; no later migration can apply until then. No code ever wrote such a record outside tests, and no environment holding data was checked when it was written (none was running). If one refuses, the coordinator stops and brings the owner the affected records and the retention options; no database is reset.
- **Retention after account deletion** is not specified ([requirements](CONTRACT.md#owned-data)).
