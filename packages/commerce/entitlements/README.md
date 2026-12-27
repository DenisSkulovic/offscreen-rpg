# @offscreen/entitlements

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Whether an account holds a feature, and the operators' changes to that. A feature is never money: it neither grants nor counts spending.

## Using it

The database or the transaction comes with each call, so a check can join the caller's transaction:

```ts
import { createEntitlementServices } from '@offscreen/entitlements';

const { features } = createEntitlementServices();
const refusal = await features.checkFeature(tx, {
  userId,
  feature: 'live_writing',
});
if (refusal !== undefined) {
  return refusal;
}
```

The migration registry in [`tools/db-migrations`](../../../tools/db-migrations/README.md) imports the tables from `@offscreen/entitlements/db`.

## Development

From this directory, with the workspace dependencies built:

```bash
pnpm run build
pnpm run typecheck
pnpm run test:unit
pnpm run test:integration
```

The integration tests need PostgreSQL ([check and test a change](../../../docs/guides/testing.md)).

## Known gaps

- **No consumer.** No operator can show or change features, and no product step asks for one. Admin is the intended first consumer ([proposal](https://github.com/DenisSkulovic/offscreen-rpg/issues/160)).
- **Database roles.** The runtime login can write both tables, as it can every application table. Which login may change features is decided with Admin.
- **A database that still holds daily-step records cannot be upgraded.** Migration `0024_entitlements_retire_daily_steps` then refuses and changes nothing. Stop and bring the owner the records and the retention options; reset no database.
