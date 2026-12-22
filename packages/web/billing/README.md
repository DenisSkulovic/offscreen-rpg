# Billing web

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** Experience: [membership page](../../../docs/product/experience/membership.md).

The membership screen for `/account/billing`: shows the participant's own membership from [Billing](../../commerce/billing/README.md)'s view and sends them to Stripe's Checkout or Customer Portal.

## Source map

| Entrypoint | Module | Contents |
| --- | --- | --- |
| `@offscreen/billing-web` | `src/billing-screen.tsx` | `BillingScreen` (client): states, Subscribe, Manage membership, the refresh after Checkout |
| `@offscreen/billing-web/server` | `src/server/index.ts` | `loadBilling`: the server read for the page |
| | `src/wire.ts` | The problem and redirect schemas and the API path |

## Development

```bash
pnpm test:unit --filter=@offscreen/billing-web
```
