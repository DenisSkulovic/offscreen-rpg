# packages/commerce/pricing requirements

- **ID prefix:** `PRC`
- **Kind:** server package
- **Owns:** the commercial offers an account can buy and their binding to the payment service's prices.
- **Does not own:** taking payment and the subscription lifecycle ([Billing](../billing/REQUIREMENTS.md)), features ([Entitlements](../entitlements/REQUIREMENTS.md)), spending ([Usage](../usage/REQUIREMENTS.md)).

## Purpose

Pricing answers "what can be bought, and which Stripe Price is it in this environment?" for [membership and payments](../../../docs/product/policies/membership-and-payments.md#the-offer).
Consumers: Billing.

## Interface

### Offers

| Name                  | Kind     | Statements          |
| --------------------- | -------- | ------------------- |
| `findMembershipOffer` | function | PRC-2, PRC-3, PRC-6 |
| `MEMBERSHIP_OFFER_ID` | constant | PRC-1               |
| `MembershipOffer`     | type     | PRC-1, PRC-2        |

### Errors

| Error                                           | Means                                       | What changed | Statements |
| ----------------------------------------------- | ------------------------------------------- | ------------ | ---------- |
| `Error` that names `STRIPE_MEMBERSHIP_PRICE_ID` | The setting holds something else than an ID | Nothing      | PRC-3      |

### Configuration

| Setting                      | Required | Checked by            | Statements          |
| ---------------------------- | -------- | --------------------- | ------------------- |
| `STRIPE_MEMBERSHIP_PRICE_ID` | No       | `findMembershipOffer` | PRC-2, PRC-3, PRC-6 |

## Required behavior

### The offer

- **PRC-1** The catalogue holds one offer, `membership-monthly`: a subscription billed monthly, quantity one.
- **PRC-2** When `STRIPE_MEMBERSHIP_PRICE_ID` holds a Stripe Price ID, `findMembershipOffer(env)` returns the offer bound to it.
- **PRC-6** When `STRIPE_MEMBERSHIP_PRICE_ID` is absent or empty, `findMembershipOffer(env)` returns `undefined`.
- **PRC-3** If `STRIPE_MEMBERSHIP_PRICE_ID` holds anything else than `price_` followed by 1 to 250 letters, digits or underscores, the call throws an error that names the setting and not its value.
- **PRC-5** The amount and the currency of an offer are the Stripe Price's; an offer carries neither.

### Public surface

- **PRC-4** `@offscreen/pricing` exports at runtime exactly `MEMBERSHIP_OFFER_ID` and `findMembershipOffer`.

## Services

None: Pricing is one pure calculation without I/O.

## Files

| Folder | Holds         | May import from |
| ------ | ------------- | --------------- |
| `./`   | The one offer | none            |

| File             | Its job                                                                                     | Must not hold                       |
| ---------------- | ------------------------------------------------------------------------------------------- | ----------------------------------- |
| `index.ts`       | The `.` entry: the names of PRC-4                                                           | Decisions (`offer.rules.ts`)        |
| `offer.rules.ts` | The one offer and its binding to the configured Stripe Price (PRC-1 to PRC-3, PRC-5, PRC-6) | Stripe calls (`@offscreen/billing`) |

## Owned data

None: the offer is code and the price is Stripe's; nothing is stored.

## Invariants

None: the one operation is a pure function and keeps no state between calls.

## Bounds

- **Policy:** a Price ID has at most 250 characters after its prefix (PRC-3).

## Best effort

None: no work is started that could be lost.

## Concerns

| Concern                   | Answer                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------ |
| Authorization             | None: the offer is the same for everybody; who may buy it is Billing's question.           |
| Untrusted input           | PRC-3                                                                                      |
| Secrets and personal data | None: a Price ID is no secret, and PRC-3 still keeps a wrongly pasted value out of errors. |
| Concurrent calls          | None: a pure function shares nothing.                                                      |
| Repetition and retry      | None: the same setting gives the same answer.                                              |
| A dependency fails        | None: the package calls nothing.                                                           |
| Atomicity                 | None: nothing is written.                                                                  |
| Retention and erasure     | None: nothing is stored.                                                                   |
| Telemetry                 | None: the caller reports a refused configuration at startup.                               |
| Paid or external calls    | None: Stripe is called by Billing only.                                                    |

## Not required

- Plan versions, tiers, tariffs, credit offers, currencies and amounts held in Storyhand: later increments ([membership and payments](../../../docs/product/policies/membership-and-payments.md#not-required)).

## Open questions

None: the one offer is settled in product policy.
