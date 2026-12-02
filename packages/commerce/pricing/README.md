# Pricing (candidate)

**Status:** README-only architectural reservation. No package manifest, export, dependency, or source.

Future home for **commercial catalogue and tariff semantics**—what customers may buy and how metered units map to service credits—not for payment execution, entitlement grants, or inference custody.

## Owns

- Product catalogue, versioned plans and commercial offers.
- Subscription prices and one-time or prepaid **credit purchase** offers.
- Versioned **tariffs** that convert normalized metered usage (tokens, images, and other attributed units) into customer-facing service credits.
- Binding each published offer revision to authoritative **Stripe Price IDs** so checkout and billing always reference an immutable commercial definition.

## Excludes

- Payment execution, card capture, refunds, disputes, or Stripe webhook handling ([billing](../billing/README.md)).
- Entitlement mutation, restriction intersection, or dispatch-authority capture ([@offscreen/entitlements](../entitlements/README.md)).
- Consumption accounting, reserves, settlement, or provider spending counters ([@offscreen/usage](../usage/README.md)).

## Commerce model (intended)

Customer **payment** (money collected via Stripe), **service credits** (in-account allowance for metered product use), and **provider expense** (actual upstream inference cost) are **independent quantities**. Pricing publishes the rules that relate purchased credits to commercial offers; usage custody enforces spends against credits and records provider liability separately.

The initial intended commercial shape is **subscriptions with included credits** plus optional **prepaid credit purchases**. There is no design for unrestricted postpaid spending against an open provider balance.

Relocation of financial tables into future commerce workspaces is **deferred** until Story Persistence renewal resolves existing foreign-key and migration dependencies. Until then, legacy financial schema and operational safeguards remain authoritative and unchanged.

## Related owners

| Owner | Role |
| --- | --- |
| [billing](../billing/README.md) | Stripe customer mapping, Checkout, Portal, invoices, webhooks |
| [entitlements](../entitlements/README.md) | What features and routes an account may use |
| [usage](../usage/README.md) | Atomic credit custody, dispatch, settlement, recovery |