# Billing

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** Product policy: [membership and payments](../../../docs/product/policies/membership-and-payments.md). This README is the source map, the sandbox guide and the known gaps.

`@offscreen/billing` lets an account subscribe to the monthly membership through Stripe-hosted Checkout, manage it in the Stripe Customer Portal, and see it as Stripe says it is. It runs in Stripe **test mode only** and grants nothing else: it never touches [Usage](../usage/README.md) or [Entitlements](../entitlements/README.md). Later increments (credits per paid invoice, subscription-derived features, plan changes) consume its projections through explicit handoffs.

## How it works

```text
startCheckout ─► billing_operation (key + exact request, committed) ─► Stripe create ─► operation open, URL
Stripe webhook ─► receiveEvent: verify signature on raw bytes ─► billing_event (committed) ─► 200
               └► dispatchEvent: the id, on the broker ─► Worker ─► processEvent: claim ─► re-read object from Stripe ─► billing_subscription / billing_invoice
refreshAccount ─► list the Customer's subscriptions, or before there is one read the open session ─► same projection
reconcileBilling ─► carry out the unfinished orders ─► list the events Stripe could not deliver ─► billing_event ─► processEvent
readBilling ─► projection only
endMembership ─► billing_membership_ending (in the caller's transaction) ─► no checkout and no Stripe page while unfinished
```

- **Idempotency.** A Checkout Session create is a `billing_operation` row whose key, `storyhand-billing-<operation id>`, and exact request are committed before the first send. A retry replays both, for 25 minutes; then the operation is abandoned. Stripe saves a server error (`api_error`) under the key like any result, so such a checkout is abandoned at once.
- **The Customer.** Billing creates none. Checkout makes one when the person pays, and Billing links it to the account from `storyhand_user_id` on the subscription. A payment on another Customer takes the link over while the linked one has no subscription; otherwise the checkout stays open and the event records `unmapped_customer`.
- **One in flight.** A partial unique index allows one pending or open operation per account and kind, and an advisory lock per account serializes their creation, so concurrent submits share one key and one session.
- **Ordering.** A projection write carries a ticket from `billing_sync_ticket`, taken before its Stripe read, and never replaces a row with a higher ticket.
- **Ending a membership.** The repair abandons or expires the checkout in flight, cancels every subscription that our records or Stripe know of, and finishes the order once Stripe has confirmed all of it. Orders come first in a run.
- **No Stripe call inside a transaction.** Each step commits the intent, calls Stripe, then commits the outcome.

## Source map

The folders, what each is for and which may import which are in [the requirements](REQUIREMENTS.md#folders). The entries are `@offscreen/billing`, `@offscreen/billing/db` (the migration registry imports the tables), `@offscreen/billing/schemas` (browser-safe) and `pnpm --filter @offscreen/billing reconcile`.

Migration: `0025_billing` in [`tools/db-migrations`](../../../tools/db-migrations/README.md). Consumers: the API's `BillingModule` ([API-75 to API-77](../../../apps/api/REQUIREMENTS.md)) and [`@offscreen/billing-web`](../../web/billing/README.md).

## Development

```bash
pnpm --filter @offscreen/billing build
pnpm test:unit --filter=@offscreen/billing     # unit and public surface, with coverage
```

The integration suite needs PostgreSQL ([check and test a change](../../../docs/guides/testing.md)). Stripe is replaced by `test/fixtures/fake-stripe.ts`, an in-process HTTP server that the real SDK talks to (with Stripe's idempotency replay, saved server errors and injectable lost responses), so no test contacts Stripe.

## Sandbox guide (Stripe CLI)

Needs a Stripe account in test mode and the [Stripe CLI](https://docs.stripe.com/stripe-cli). Nothing here moves real money; use only test keys and [test cards](https://docs.stripe.com/testing).

1. **Product and Price.** In the Dashboard (test mode), create a product "Storyhand membership" with a recurring monthly Price. Copy its `price_…` ID. A membership is recognized by this product: to change what it costs, add a new Price **to the same product** and put its ID in the settings, and whoever pays an earlier one stays a member. A Price on another product would end every existing member's membership in Storyhand while Stripe goes on charging them.
2. **Dashboard settings.**
   - Checkout and Payment Links: enable **limit customers to one subscription** (defence in depth behind BIL-6 and BIL-7).
   - Customer Portal: allow **cancel subscriptions** and **update payment methods**; turn **off** switching plans and quantities (not in scope) and **pausing** (it was on in a new sandbox): the product has no paused membership, and the page would not say that one pauses.
3. **Webhook secret.** `read -rs STRIPE_API_KEY && export STRIPE_API_KEY`, paste the test key and press Enter (this keeps it out of the shell history), then `stripe listen --print-secret` prints the `whsec_…` secret; it stays the same for one key. Forwarding itself needs no command: `pnpm dev` does it once the settings below are filled, and says in one line when it cannot. With a test key it also needs [story writing](../../../docs/guides/story-play.md) and the [message broker](../../../infra/development/README.md#optional-rabbitmq-service), and names the command of what is missing.
4. **Settings** for the API, as three lines of the checkout's `.env.api`, never committed. All three may stay empty (billing is off):

   ```text
   STRIPE_SECRET_KEY=sk_test_…
   STRIPE_WEBHOOK_SECRET=whsec_…
   STRIPE_MEMBERSHIP_PRICE_ID=price_…
   ```

   A restricted `rk_test_…` key works too; it needs to read Prices, or members at an earlier Price are not brought up to date, and events, or the repair finds nothing. The repair also needs to write Checkout Sessions and Subscriptions, and to read Customers, or no membership is ended. The file takes no comments, quotes or spaces. Restart `pnpm dev` after a change. The billing routes exist only with all three set, and a live key refuses startup.

5. **Subscribe.** Open `/account/billing`, choose **Subscribe**, pay with `4242 4242 4242 4242`. Back on the page it shows "Confirming…", then active. The output of `pnpm dev` shows `checkout.session.completed`, `customer.subscription.created` and `invoice.paid` answered `200`.
6. **Failure cases.**
   - A card that attaches and then declines, `4000 0000 0000 0341`: Checkout says the card was declined and stays open; the page says a checkout is in progress, and **Subscribe** returns to the same one, where another card pays.
   - Manage membership, then cancel in the Portal: the page shows when it ends; after "cancel immediately" it shows ended and offers Subscribe again.
   - Renewal failure: needs a [test clock](https://docs.stripe.com/billing/testing/test-clocks), which Stripe only accepts when a Customer is created. Create a clock and a Customer on it with the metadata `storyhand_user_id`, insert its row into `billing_customer` before the first **Subscribe**, pay, attach `pm_card_chargeCustomerFail` to the Customer, make the payment method that returns the subscription's default and advance the clock two hours past the period: `past_due`, and the page says it needs attention.
7. **Replays and missed events.** `stripe events resend <evt_…>` must change nothing visible. `pnpm --filter @offscreen/billing reconcile` (with `DATABASE_URL`, `STRIPE_SECRET_KEY` and `STRIPE_MEMBERSHIP_PRICE_ID`) takes what Stripe lists as not delivered to a webhook endpoint. Whether that includes what `stripe listen` missed while `pnpm dev` was stopped is not verified; opening the page with `?checkout=returned` reads the membership from Stripe either way.
8. **Signature.** `curl -k -X POST https://127.0.0.1:<api-port>/api/billing/webhook -H 'content-type: application/json' -d '{}'` answers `400 invalid_signature`.

## Known gaps

Production hardening, in rough priority order:

- **`reconcile` has not run on a cluster yet.** The release definition runs it every 5 minutes where billing is on ([WL-22](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)); in development it is run by hand.
- **The repair works off a long backlog slowly.** It takes one event at a time and starts none 3 minutes after it began, so thousands of missed messages need several runs. It reads at most what Stripe lists in 2 minutes, from the newest: of a longer list the oldest are not reached, and the report says `cut_off`.
- **An event given up is not tried again.** After 900 attempts, about three days of failing Stripe reads at one try in each run of the repair, only a later event, or asking Stripe for the account when the person comes back from its pages or subscribes, corrects the membership. The same holds for a message that was confirmed and then lost in a database restore.
- **No operator view or alert** for events ending `failed`, `owner_mismatch` or `unmapped_customer`, operations stuck pending, or a second live subscription on one Customer.
- **A message that is not sent is not sent again.** A crash after the response, or a broker that is down, leaves the event to the sweep.
- **The index `billing_operation_state_idx` has no reader** since the repair no longer goes through operations.
- **Stripe rate limits** (lower in test mode) are not budgeted; `refreshAccount` is bounded only by the route rate limit and a 10-second quiet period.
- **A reused checkout URL is not re-checked** while more than a minute of its hour remains; if that session completed but its events were lost and the subscription was then cancelled, the person reaches a finished session until it expires.
- **Webhook endpoint configuration** (the event types sent, secret rotation with two secrets) is manual.
- **Account deletion** removes neither the Stripe Customer nor Billing's rows, nothing calls `endMembership` yet and nothing carries its order out; what must go and what stays is [settled](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted) and not built.
- **Live mode** is refused everywhere. Enabling it needs the owner's authorization, a migration relaxing the `livemode = false` checks, tax and invoicing decisions, and a security review.
- **Membership grants nothing yet.** Credits per paid invoice (keyed by `billing_invoice.stripe_invoice_id`) and subscription-derived Entitlements are later increments.
- **A cancel date set by hand** in the Dashboard is not shown as such: one after the current period appears only when its last period starts, and one before the period's end may be shown as the period's end. The Customer Portal never sets either.
- **No link from the account page** to `/account/billing` yet.
