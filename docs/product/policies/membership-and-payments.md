# Membership and payments

**Type:** product policy. **Owns:** what an account can buy, how it pays, what a membership gives it, and what participants are promised about payments. **Does not own:** the membership page ([membership](../experience/membership.md)), what Storyteller work costs and the spending limits ([charges and spending](charges-and-spending.md)), or which features an account holds ([access and entitlements](access-and-entitlements.md)).

## Purpose

Storyhand will be paid for by its participants. The first step is one monthly membership, paid through a specialized payment service, that participants can start, manage and trust: they are never charged twice, never charged for someone else, and never told they are members when the payment service says they are not.

## Required behavior

### The offer

- There is one offer: a monthly membership at the price the payment service holds for it. The makers choose that price there, not in Storyhand.
- An account holds at most one membership at a time. A participant who is already a member cannot start a second one; they manage the one they have.

### Paying and managing

- A participant starts a membership, enters payment details and confirms on the payment service's own pages. Storyhand never sees or keeps card details.
- A participant changes their payment method, sees their invoices and cancels on the payment service's own management pages, reached from the membership page. A cancelled membership lasts until the end of the period already paid for, unless the participant chooses otherwise there.
- Deleting an account ends its membership at once, without a refund for the rest of the month. `(not built)`
- Changing plan, buying credits, refunds and disputes are not offered. The one exception: a renewal charged before a deleted account's membership could be ended is refunded by hand when somebody asks. `(not built)`

### What a membership gives

- In this first increment a membership is shown on the account and gives nothing else: no feature, no allowance and no spending limit. A later increment adds the credits and features a membership includes ([charges and spending](charges-and-spending.md), [access and entitlements](access-and-entitlements.md)).
- An account is a member while its membership is paid up: active, or in a trial. A membership whose renewal payment failed is shown as needing attention and is not counted as paid up.

### Test mode

- Until the owner authorizes real payments, every payment runs in the payment service's test mode with test cards, and no real money moves. A test-mode membership never grants anything that costs real money.

## Invariants

- **Never charged twice.** Starting a membership, however often it is clicked, retried, reloaded or recovered after a lost connection, starts at most one membership and charges at most once per period.
- **Only the payment service says it is paid.** Returning from the payment pages proves nothing. An account becomes a member only when the payment service confirms it, and stops being one when the service says so.
- **Only your own.** A participant sees and manages only their own membership and payments. Nothing a participant sends chooses whose membership is started or managed, or at what price.
- **Payments are not spending.** Money a participant pays, the allowance the platform grants them and the platform's own expense with its suppliers are separate quantities. A payment never raises a spending limit by itself.

## Not required

- More than one offer, tiers, yearly billing, discounts, trials offered by Storyhand, taxes or invoices of Storyhand's own.
- Plan changes, credit purchases, usage-based billing, refunds and dispute handling in Storyhand.
- Real payments: a separate owner authorization.
