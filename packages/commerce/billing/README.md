# Billing (candidate)

**Status:** README-only architectural reservation. No package manifest, export, dependency, or source. **Subscriptions and payments are not implemented.**

Future home for **payment and subscription lifecycle** against Stripe—collecting money, reconciling provider events, and emitting verified purchase outcomes—without mutating inference usage balances or provider spending counters directly.

## Owns

- Internal **account → Stripe Customer** mapping and durable linkage metadata.
- **Stripe Hosted Checkout** and **Customer Portal** integration for subscribe, change plan, and buy credits.
- Subscription, invoice, payment, refund, and dispute lifecycle as reflected in Stripe and mirrored for internal reconciliation.
- **Verified, durable, idempotent** webhook processing and periodic reconciliation so every monetary event has exactly one authoritative outcome.
- Official **Stripe SDK** usage only; no custom card processing or PCI scope expansion.

Verified purchase and subscription outcomes are published for downstream consumers: [@offscreen/entitlements](../entitlements/README.md) for grant and restriction changes, [@offscreen/usage](../usage/README.md) for future credit ledger effects—each through explicit, auditable handoff contracts, not ad hoc SQL.

## Excludes

- Catalogue, plan versioning, tariff math, or Stripe Price ID publication ([pricing](../pricing/README.md)).
- Direct mutation of usage envelopes, reserves, settled microusd, or generation-claim rows ([@offscreen/usage](../usage/README.md)).
- Provider protocol adapters, dispatch, or settlement of inference attempts (inference and Usage).

## Commerce model (intended)

Customer **payment**, **service credits**, and **provider expense** remain **independent quantities**. Billing records money movement and subscription state; pricing defines what was sold; usage applies credits to metered work and records provider liability; entitlements gate eligibility.

Initial model: subscriptions with included credits and optional prepaid purchases—**no** unrestricted postpaid spending.

Financial schema relocation into dedicated commerce packages waits on **Story Persistence renewal** to unwind existing FK dependencies. Legacy financial tables and safeguards stay in place until a separately commissioned cutover proves safe migration.

## Related owners

| Owner | Role |
| --- | --- |
| [pricing](../pricing/README.md) | Plans, offers, tariffs, Stripe Price binding |
| [entitlements](../entitlements/README.md) | Capability permissions and restrictions after purchase |
| [usage](../usage/README.md) | Provider expense, reservation, and settlement |