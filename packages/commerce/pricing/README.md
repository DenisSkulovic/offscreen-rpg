# @offscreen/pricing

Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).

What can be bought: today one offer, the monthly membership, bound to the environment's Stripe Price. The amount and the currency live on the Stripe Price.

## Using it

```ts
import { findMembershipOffer } from '@offscreen/pricing';

const offer = findMembershipOffer(process.env); // undefined when no Price is configured
```

## Development

```bash
pnpm --filter @offscreen/pricing build && pnpm test:unit --filter=@offscreen/pricing
```

## Known gaps

None.
