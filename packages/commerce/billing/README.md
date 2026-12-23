# Billing

**Requirements: [REQUIREMENTS.md](REQUIREMENTS.md).** Product policy: [membership and payments](../../../docs/product/policies/membership-and-payments.md). This README is the source map, the sandbox guide and the known gaps.

`@offscreen/billing` lets an account subscribe to the monthly membership through Stripe-hosted Checkout, manage it in the Stripe Customer Portal, and see it as Stripe says it is. It runs in Stripe **test mode only** and grants nothing else: it never touches [Usage](../usage/README.md) or [Entitlements](../entitlements/README.md). Later increments (credits per paid invoice, subscription-derived features, plan changes) consume its projections through explicit handoffs.

## How it works

```text
startCheckout ─► billing_operation (key + exact request, committed) ─► Stripe create ─► operation open, URL
Stripe webhook ─► receiveEvent: verify signature on raw bytes ─► billing_event (committed) ─► 200
               └► processEvent: claim ─► re-read object from Stripe ─► billing_subscription / billing_invoice
refreshAccount / reconcileBilling ─► list the Customer's subscriptions from Stripe ─► same projection
readBilling ─► projection only
```

- **Idempotency.** Every create that can lose its response (Customer, Checkout Session) is a `billing_operation` row whose key, `storyhand-billing-<operation id>`, and exact request are committed before the first send. A retry replays both. A Customer operation is replayed for 23 hours (Stripe keeps keys at least 24); after that Billing searches Stripe for the Customer by `storyhand_user_id`. A checkout operation is replayed for 25 minutes, then abandoned. Stripe saves a server error (`api_error`) under the key like any result, so replaying it is pointless: a checkout is abandoned at once and a Customer is searched for, with "not found" trusted only 5 minutes later because search lags. Only `startCheckout` creates a Customer; refresh and the sweep never do.
- **One in flight.** A partial unique index allows one pending or open operation per account and kind, and an advisory lock per account serializes their creation, so concurrent submits share one key and one session.
- **Ordering.** A projection write carries a ticket from `billing_sync_ticket`, taken before its Stripe read, and never replaces a row with a higher ticket.
- **No Stripe call inside a transaction.** Each step commits the intent, calls Stripe, then commits the outcome.

## Source map

Decisions over facts already read (replay windows, which events apply, ownership, the account view) are in the `*.rules.ts` file of each folder.

| Entrypoint | Module | Contents |
| --- | --- | --- |
| `@offscreen/billing` | `src/billing.module.ts` | `createBillingServices`: the services an application works with |
|  | `src/configuration/billing-config.rules.ts` | `readBillingConfig`: the three settings, test-mode keys only |
|  | `src/stripe/stripe-sdk.module.ts` | `STRIPE_API_VERSION`, `createStripeClient` |
|  | `src/stripe/stripe.client.ts` | Every call to Stripe and its parameters |
|  | `src/stripe/stripe-error.rules.ts` | Stripe error classification |
|  | `src/checkout/` | `startCheckout`; creating, settling and resolving a Checkout Session |
|  | `src/customers/` | The Customer mapping and its operation |
|  | `src/portal/portal.service.ts` | `openPortal` |
|  | `src/events/` | `receiveEvent`, `processEvent` |
|  | `src/projection/` | Subscription and invoice sync from Stripe objects |
|  | `src/account/` | `readBilling`, `refreshAccount`, the account view |
|  | `src/operating/` | Operation rows: opening one under the account lock, recording its outcome |
|  | `src/reconciling/` | The sweep |
| `@offscreen/billing/db` | `src/db/tables/billing.table.ts` | Five tables and the ticket sequence; the migration registry imports them |
| `@offscreen/billing/schemas` | `src/schemas/billing-view.schema.ts` | `billingViewSchema`, browser-safe |
| `pnpm --filter @offscreen/billing reconcile` | `src/reconciling/reconcile.entry.ts` | One bounded sweep |

Migration: `0025_billing` in [`@offscreen/db`](../../foundation/db/README.md). Consumers: the API's `BillingModule` ([API-75 to API-77](../../../apps/api/REQUIREMENTS.md)) and [`@offscreen/billing-web`](../../web/billing/README.md).

## Development

```bash
pnpm --filter @offscreen/billing build
pnpm test:unit --filter=@offscreen/billing     # unit and public surface, with coverage
```

The integration suite runs against a throwaway PostgreSQL 18.7 that [Testcontainers](https://node.testcontainers.org/modules/postgresql/) starts and removes, so `test:integration` needs Docker. To use a server you already run instead, set `DB_TEST_ADMIN_URL` to a disposable superuser URL; the suite creates and drops its own database there. Stripe is replaced by `test/fixtures/fake-stripe.ts`, an in-process HTTP server that the real SDK talks to (with Stripe's idempotency replay, saved server errors and injectable lost responses), so no test contacts Stripe.

## Sandbox guide (Stripe CLI)

Needs a Stripe account in test mode and the [Stripe CLI](https://docs.stripe.com/stripe-cli). Nothing here moves real money; use only test keys and [test cards](https://docs.stripe.com/testing).

1. **Product and Price.** In the Dashboard (test mode), create a product "Storyhand membership" with a recurring monthly Price. Copy its `price_…` ID.
2. **Dashboard settings.**
   - Checkout and Payment Links: enable **limit customers to one subscription** (defence in depth behind BIL-6 and BIL-7).
   - Customer Portal: allow **cancel subscriptions** and **update payment methods**; turn **off** switching plans and quantities (not in scope; another Price would project as no offer).
3. **Forward webhooks.** `stripe listen --forward-to localhost:<api-port>/api/billing/webhook` prints a `whsec_…` secret for this session.
4. **Settings** for the API, in the checkout's local env file, never committed:

   ```text
   STRIPE_SECRET_KEY=sk_test_…          # or a restricted rk_test_… key
   STRIPE_WEBHOOK_SECRET=whsec_…        # from stripe listen
   STRIPE_MEMBERSHIP_PRICE_ID=price_…
   ```

   Start the stack as usual. The billing routes exist only with all three set, and a live key refuses startup.
5. **Subscribe.** Open `/account/billing`, choose **Subscribe**, pay with `4242 4242 4242 4242`. Back on the page it shows "Confirming…", then active. `stripe listen` shows `checkout.session.completed`, `customer.subscription.created` and `invoice.paid` answered `200`.
6. **Failure cases.**
   - A card that attaches and then declines, `4000 0000 0000 0341`: the subscription is `incomplete` and the page says it needs attention.
   - Manage membership, then cancel in the Portal: the page shows when it ends; after "cancel immediately" it shows ended and offers Subscribe again.
   - Renewal failure: attach a [test clock](https://docs.stripe.com/billing/testing/test-clocks) to the customer and advance it past the period with a declining card: `past_due`.
7. **Replays and missed events.** `stripe events resend <evt_…>` must change nothing visible. Stop `stripe listen`, cancel in the Portal, start it again: the page stays stale until `pnpm --filter @offscreen/billing reconcile` runs (with `DATABASE_URL` and the three settings) or the page is opened with `?checkout=returned`.
8. **Signature.** `curl -X POST localhost:<api-port>/api/billing/webhook -H 'content-type: application/json' -d '{}'` answers `400 invalid_signature`.

## Known gaps

Production hardening, in rough priority order:

- **No schedule for `reconcile`.** It runs only by hand. Production needs a Kubernetes CronJob or a Worker schedule every few minutes.
- **No operator view or alert** for events ending `failed`, `owner_mismatch` or `unmapped_customer`, operations stuck pending, or a second live subscription on one Customer.
- **Events are processed in the API process after the response.** A crash in between leaves them to the sweep; a Worker consumer would take this load off the API.
- **Stripe rate limits** (lower in test mode) are not budgeted; `refreshAccount` is bounded only by the route rate limit and a 10-second quiet period.
- **A reused checkout URL is not re-checked** while more than a minute of its hour remains; if that session completed but its events were lost and the subscription was then cancelled, the participant reaches a finished session until it expires.
- **Webhook endpoint configuration** (the event types sent, secret rotation with two secrets) is manual.
- **Account deletion** removes neither the Stripe Customer nor Billing's rows; retention is unspecified, as for Entitlements.
- **Live mode** is refused everywhere. Enabling it needs the owner's authorization, a migration relaxing the `livemode = false` checks, tax and invoicing decisions, and a security review.
- **Membership grants nothing yet.** Credits per paid invoice (keyed by `billing_invoice.stripe_invoice_id`) and subscription-derived Entitlements are later increments.
- **No link from the account page** to `/account/billing` yet.
