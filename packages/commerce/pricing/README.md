# Pricing

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** Product policy: [membership and payments](../../../docs/product/policies/membership-and-payments.md#the-offer).

`@offscreen/pricing` holds what can be bought: today one offer, the monthly membership, bound to the environment's Stripe Price ID. The amount and currency live on the Stripe Price. Versioned plans, credit offers and tariffs that turn metered usage into service credits are later increments; payment is [Billing](../billing/README.md)'s, features [Entitlements](../entitlements/README.md)'s, spending [Usage](../usage/README.md)'s.

## Source map

| Entrypoint | Module | Contents |
| --- | --- | --- |
| `@offscreen/pricing` | `src/offer.rules.ts` | `MEMBERSHIP_OFFER_ID`, `readMembershipOffer(env)` |

Consumer: Billing.

## Development

```bash
pnpm --filter @offscreen/pricing build && pnpm test:unit --filter=@offscreen/pricing
```
