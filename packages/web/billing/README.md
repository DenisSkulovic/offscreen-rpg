# Billing web

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** Experience: [membership page](../../../docs/product/experience/membership.md).

The membership screen for `/account/billing`: shows a person's own membership from [Billing](../../commerce/billing/README.md)'s view and sends them to Stripe's Checkout or Customer Portal.

## Source map

[Folders](REQUIREMENTS.md#folders).

## Development

```bash
pnpm test:unit --filter=@offscreen/billing-web
```
