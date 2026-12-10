# Entitlements

**Requirements: [CONTRACT.md](CONTRACT.md).** Product policy: [access and entitlements](../../../docs/product/policies/access-and-entitlements.md). This README is the source map, development notes and known gaps.

`@offscreen/entitlements` answers whether an account holds a feature (`live_writing`, `daily_steps`) and records operators' changes to them. It owns two tables and reads Usage's operation count for the daily limit. It never touches money.

## Source map

| Entrypoint                   | Module             | Contents                                                                                                            |
| ---------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `@offscreen/entitlements`    | `src/catalog.ts`   | The feature catalog and `DEFAULT_DAILY_STEPS` (policy)                                                              |
|                              | `src/features.ts`  | `checkFeature`, `checkQuota`, `setFeature`, `readFeatures` and their result types                                   |
| `@offscreen/entitlements/db` | `src/db/tables.ts` | `entitlement_feature` (current state) and `entitlement_change` (every change); the migration registry imports them |

Migration: `0020_entitlement_features` in [`@offscreen/db`](../../foundation/db/README.md).

## Consumers

- The migration registry in [`tools/db-migrations`](../../../tools/db-migrations/README.md) imports the tables.
- No runtime consumer yet. Story Play's step admission (`checkFeature` for `live_writing`, `checkQuota` for `daily_steps`, inside the `financeTransaction` that opens the operation) and Admin (`readFeatures`, `setFeature`) are the intended ones ([proposal](../../../work/open/entitlements/PROPOSAL.md)).

## Development

From this package directory, with workspace dependencies built:

```bash
pnpm run build
pnpm run typecheck
ENTITLEMENTS_TEST_ADMIN_URL=postgres://postgres:…@127.0.0.1:…/postgres pnpm test:integration
```

The integration suite needs one disposable PostgreSQL superuser URL. It creates a fresh database from the real migration history and removes it afterwards. It inserts Usage operations directly in SQL to exercise the daily count.

## Known gaps

- **No runtime consumer.** Story Play does not check `live_writing` or `daily_steps`, and Admin cannot show or change features, so the policy is not enforced anywhere yet.
- **Usage still decides account permission** through `usage_account.enabled` (`payer_disabled`). It leaves Usage when Story Play checks `live_writing`.
- **Database roles.** Both tables are writable by the runtime login, like every application table. Which login may change features is decided with Admin.
- **`DEFAULT_DAILY_STEPS` is provisional** (200) until measured against real sessions.
- **Retention after account deletion** is not specified ([requirements](CONTRACT.md#owned-data)).
