# Pricing requirements

Component requirements of `@offscreen/pricing`, ID prefix `PRC`. **Owns:** the commercial offers an account can buy and their binding to the payment service's prices. **Does not own:** taking payment and the subscription lifecycle ([Billing](../billing/REQUIREMENTS.md)), features ([Entitlements](../entitlements/REQUIREMENTS.md)), spending ([Usage](../usage/REQUIREMENTS.md)). The source map is in the [README](README.md).

## Purpose

Pricing answers "what can be bought, and which Stripe Price is it in this environment?" for [membership and payments](../../../docs/product/policies/membership-and-payments.md#the-offer). Consumer: Billing.

## Required behavior

- **PRC-1** The catalogue holds one offer, `membership-monthly`: a subscription billed monthly, quantity one.
- **PRC-2** `readMembershipOffer(env)` returns the offer bound to the Stripe Price ID in `STRIPE_MEMBERSHIP_PRICE_ID`, or `null` when that setting is absent or empty. The price amount and currency are the Stripe Price's, never Storyhand's.
- **PRC-3** A Price ID that is not `price_` followed by 1 to 250 letters, digits or underscores throws, naming the setting and not its value.
- **PRC-4** `@offscreen/pricing` exports at runtime exactly `MEMBERSHIP_OFFER_ID` and `readMembershipOffer`.

## Services

None: Pricing is one pure calculation without I/O ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)).

## Files

Pricing is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder | Holds         | May import from |
| ------ | ------------- | --------------- |
| `./`   | The one offer | every folder    |

| File             | Its job                                                                        | Must not hold                       |
| ---------------- | ------------------------------------------------------------------------------ | ----------------------------------- |
| `index.ts`       | The root entry: the named exports of PRC-4.                                    | Decisions (`offer.rules.ts`)        |
| `offer.rules.ts` | The one offer and its binding to the configured Stripe Price (PRC-1 to PRC-3). | Stripe calls (`@offscreen/billing`) |

## Not required

- Plan versions, tiers, tariffs, credit offers, currencies and amounts held in Storyhand: later increments ([membership and payments](../../../docs/product/policies/membership-and-payments.md#not-required)).
