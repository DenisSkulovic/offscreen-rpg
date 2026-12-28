# @offscreen/entitlements

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

Whether an account holds a product feature. A feature is never money: it neither grants nor counts spending.

No feature exists yet, so the check refuses every name. Nothing is stored.

## Using it

```ts
import { createEntitlementServices } from '@offscreen/entitlements';

const { features } = createEntitlementServices();
const refusal = await features.checkFeature({ userId, feature });
if (refusal !== undefined) {
  return refusal;
}
```

## Adding the first feature

It is added in one piece, never ahead of its use ([issue 160](https://github.com/DenisSkulovic/offscreen-rpg/issues/160)):

1. The product page names the feature, who holds it and what a person reads who does not ([access and entitlements](../../../docs/product/policies/access-and-entitlements.md)).
2. The requirements of this package gain the feature and the source that gives it, such as a membership or an operator's change.
3. Its name goes into `FEATURES`, the answer from its source into `FeatureService`, and the code that asks for it into the unit that owns the step.

## Development

From this directory, with the workspace dependencies built:

```bash
pnpm run build
pnpm run typecheck
pnpm run test:unit
```
