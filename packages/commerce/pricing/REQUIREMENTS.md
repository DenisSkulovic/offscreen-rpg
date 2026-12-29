# packages/commerce/pricing requirements

- **ID prefix:** `PRC`
- **Kind:** server package
- **Owns:** the commercial offers an account can buy and their binding to the payment service's prices.
- **Does not own:** taking payment and the subscription lifecycle ([Billing](../billing/REQUIREMENTS.md)), features ([Entitlements](../entitlements/REQUIREMENTS.md)), spending ([Usage](../usage/REQUIREMENTS.md)).

## Purpose

Pricing answers "what can be bought, and which Stripe Price is it in this environment?" for [membership and payments](../../../docs/product/policies/membership-and-payments.md#the-offer).
Consumers: Billing.

## Promises

- **PRC-P1** **One offer, at the price the makers set at Stripe.** There is one thing to buy, a monthly membership. Its price is chosen at Stripe and is set nowhere else, and nobody who buys can choose another.
  For: [the offer](../../../docs/product/policies/membership-and-payments.md#the-offer), [only your own](../../../docs/product/policies/membership-and-payments.md#invariants), [customer payments](../../../docs/system/financial-integrity.md#required-behavior), [Billing](../billing/REQUIREMENTS.md) (BIL-51, BIL-93).
- **PRC-P2** **No price, no offer.** Where payments are not set up, nothing is for sale and everything else works. A setting that cannot be a price is refused by its name, and what it holds is never shown.
  For: [unavailable](../../../docs/product/experience/membership.md#required-behavior), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials), [Billing](../billing/REQUIREMENTS.md) (BIL-1, BIL-36, BIL-39, BIL-40).

## Interface

### Offers

| Name                  | Kind     | Statements                 |
| --------------------- | -------- | -------------------------- |
| `findMembershipOffer` | function | PRC-2, PRC-3, PRC-6, PRC-7 |
| `MEMBERSHIP_OFFER_ID` | constant | PRC-1                      |
| `MembershipOffer`     | type     | PRC-1, PRC-2               |

### Errors

| Error                                           | Means                                       | What changed | Statements   |
| ----------------------------------------------- | ------------------------------------------- | ------------ | ------------ |
| `Error` that names `STRIPE_MEMBERSHIP_PRICE_ID` | The setting holds something else than an ID | Nothing      | PRC-3, PRC-7 |

### Configuration

| Setting                      | Required | Checked by            | Statements                 |
| ---------------------------- | -------- | --------------------- | -------------------------- |
| `STRIPE_MEMBERSHIP_PRICE_ID` | No       | `findMembershipOffer` | PRC-2, PRC-3, PRC-6, PRC-7 |

## Required behavior

### The offer

- **PRC-1** The catalogue holds one offer, `membership-monthly`: a subscription billed monthly, quantity one. (for PRC-P1)
- **PRC-2** When `STRIPE_MEMBERSHIP_PRICE_ID` holds a Stripe Price ID, `findMembershipOffer(env)` returns the offer bound to it. (for PRC-P1)
- **PRC-6** When `STRIPE_MEMBERSHIP_PRICE_ID` is absent or empty, `findMembershipOffer(env)` returns `undefined`.
  Without it, a deployment without payments would not start. (for PRC-P2)
- **PRC-3** If `STRIPE_MEMBERSHIP_PRICE_ID` holds anything else than `price_` followed by 1 to 250 letters, digits or underscores, the call throws an error.
  Without it, the mistake would show only when somebody tries to pay. (for PRC-P2)
- **PRC-7** The error of PRC-3 names the setting and not its value.
  Without it, a secret pasted into the wrong setting would stand in the error. (for PRC-P2)
- **PRC-5** The amount and the currency of an offer are the Stripe Price's; an offer carries neither.
  Without it, the application could name one price while Stripe charges another. (for PRC-P1)

### Public surface

- **PRC-4** `@offscreen/pricing` exports at runtime `MEMBERSHIP_OFFER_ID` and `findMembershipOffer`.
  Without it, Billing would have to define the offer and read its setting a second time. (for PRC-P1)
- **PRC-8** `@offscreen/pricing` exports nothing else at runtime. (no reason found)

## Services

None: Pricing is one pure calculation without I/O.

## Files

| Folder | Holds         | May import from |
| ------ | ------------- | --------------- |
| `./`   | The one offer | none            |

| File             | Its job                                                                                       | Must not hold                       |
| ---------------- | --------------------------------------------------------------------------------------------- | ----------------------------------- |
| `index.ts`       | The `.` entry: the names of PRC-4 and no other (PRC-8)                                        | Decisions (`offer.rules.ts`)        |
| `offer.rules.ts` | The one offer and its binding to the configured Stripe Price (PRC-1 to PRC-3, PRC-5 to PRC-7) | Stripe calls (`@offscreen/billing`) |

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
| Untrusted input           | PRC-3, PRC-7                                                                               |
| Secrets and personal data | None: a Price ID is no secret, and PRC-7 still keeps a wrongly pasted value out of errors. |
| Concurrent calls          | None: a pure function shares nothing.                                                      |
| Repetition and retry      | None: the same setting gives the same answer.                                              |
| A dependency fails        | None: the package calls nothing.                                                           |
| Atomicity                 | None: nothing is written.                                                                  |
| Retention and erasure     | None: nothing is stored.                                                                   |
| Telemetry                 | None: the caller reports a refused configuration at startup.                               |
| Paid or external calls    | None: Stripe is called by Billing only.                                                    |

## Not required

- Plan versions, tiers, tariffs, credit offers, currencies and amounts held here: later increments ([membership and payments](../../../docs/product/policies/membership-and-payments.md#not-required)).

## Open questions

### Defects to fix

- **Defect:** the package has a misleading name and a weak boundary. It holds no price, only Billing uses it, and all it does is about Stripe, while what a plan includes is needed without a payment too. Target, decided by the owner: a package of its own, called Plans, that says what each plan includes and knows nothing of Stripe; the setting for the price moves to [Billing](../billing/REQUIREMENTS.md). Decides: the tech lead, when. Waits: PRC-1, PRC-2, PRC-3, PRC-6, PRC-7 ([#294](https://github.com/DenisSkulovic/offscreen-rpg/issues/294)).

### For the tech lead to find out

- **Needs clarification:** who makes sure that the price set at Stripe is a monthly one? Nothing compares it with the offer, so a yearly price would be sold as the [monthly membership](../../../docs/product/policies/membership-and-payments.md#the-offer). Only the [setup guide](../billing/README.md#sandbox-guide-stripe-cli) asks for a monthly one. Recommended: Billing, which is the one that calls Stripe, checks it. Decides: the tech lead. Waits: PRC-P1, PRC-1.
- **Needs clarification:** who uses what the offer says about its month and its quantity? Billing takes only the price from it and writes the quantity of one itself, so the same fact stands twice. Recommended: Billing takes both from the offer. Decides: the tech lead. Waits: PRC-1.
- **Needs clarification:** what goes wrong when Pricing exports one more name? The [verification rule](../../../.agents/rules/verification.md#tests-are-specification) asks for the exact names, and nobody was found whom one more would harm. Recommended: settle it once for all sets. Decides: the tech lead. Waits: PRC-8.
