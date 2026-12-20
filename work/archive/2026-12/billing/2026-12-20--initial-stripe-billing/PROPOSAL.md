# BIL-D01 | Initial Stripe Billing: one sandbox monthly membership

**State:** Done
Closed 2026-12-20: [BIL-01](bil-01-stripe-subscription/ISSUE.md) merged to `main`. What remains open lives in maintained homes: production gaps in the [Billing README](../../../../../packages/commerce/billing/README.md#known-gaps), the sandbox journey there too (NOT RUN).
Selected by the owner on 2026-12-20 as an engineering-education increment, with Opus leading; the owner's assignment fixes the scope, the boundaries and the essential correctness rules, and authorizes the design, requirements, tests and construction in one pass. Owner decisions taken by convention are listed under [owner briefing](#owner-briefing); each is reversible before the join.

**Issue:** [BIL-01](bil-01-stripe-subscription/ISSUE.md). **Reviews:** [design and plan review 01](reviews/design-review-01.md).

## Problem

Payments were deliberately out of scope ([charges and spending](../../../../../docs/product/policies/charges-and-spending.md)). The owner now wants a working, understandable Stripe subscription slice to study and evolve: an account subscribes to one monthly membership through Stripe-hosted Checkout, manages it in the Stripe-hosted Customer Portal, and sees its status, with Stripe's events verified, stored and reconciled. The slice runs in Stripe test mode only and grants nothing that costs real money.

## Requirements (baseline)

Written into their owners before construction:

| Owner     | Change                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product   | New policy [membership and payments](../../../../../docs/product/policies/membership-and-payments.md); new experience [membership page](../../../../../docs/product/experience/membership.md); [charges and spending](../../../../../docs/product/policies/charges-and-spending.md) and [access and entitlements](../../../../../docs/product/policies/access-and-entitlements.md) link to it in place of their "payments not required" lines |
| System    | [Financial integrity](../../../../../docs/system/financial-integrity.md) gains the customer-payment guarantees (verified events, persisted idempotency, no grant from a browser return, test mode never funds live spending); [privacy](../../../../../docs/system/privacy-and-data-lifecycle.md) states that card details are never held                                                                                                     |
| Component | [Pricing](../../../../../packages/commerce/pricing/REQUIREMENTS.md) PRC-1..4 (activated); [Billing](../../../../../packages/commerce/billing/REQUIREMENTS.md) BIL-1..35 (activated); [API](../../../../../apps/api/REQUIREMENTS.md) API-75..77, with API-70 and API-71 now built for Stripe; [billing-web](../../../../../packages/web/billing/REQUIREMENTS.md) BLW-1..6 (new)                                                                |

## Design

Conventional Stripe Billing, as Stripe's [build-subscriptions guide](https://docs.stripe.com/billing/subscriptions/build-subscriptions) describes it, with our own customer mapping and a local projection.

```text
browser ── POST /api/billing/checkout ──► API ── startCheckout ──► Billing ──► Stripe Checkout Session (hosted)
browser ◄── 303 to session.url ───────────────────────────────────────────────┘
Stripe ── POST /api/billing/webhook (signed, raw body) ──► API ── receiveEvent ─► billing_event (commit) ─► 200
                                                                └─ processEvent ─► retrieve subscription/invoice from Stripe
                                                                                    └► billing_subscription / billing_invoice
browser ── GET /api/billing ──► readBilling (projection only)
browser ── POST /api/billing/refresh (after the Checkout return) ──► refreshAccount: list the account's subscriptions from Stripe
operator ── pnpm --filter @offscreen/billing reconcile ──► bounded sweep of pending operations, unprocessed events, stale customers
```

**Units.**

- `@offscreen/pricing` (activated): one offer, `membership-monthly`, and `readMembershipOffer(env)`, which binds it to the environment's Stripe Price ID. No catalogue engine.
- `@offscreen/billing` (activated): config, the SDK client, tables, operations (`startCheckout`, `openPortal`, `receiveEvent`, `processEvent`, `refreshAccount`, `reconcileBilling`, `readBilling`), a browser-safe `./schemas` entry and a `reconcile` command. It imports neither Usage nor Entitlements.
- `@offscreen/billing-web` (new): the membership screen and its two actions.
- `apps/api`: a `BillingModule` registered only when billing is configured; the webhook route takes the raw body and is exempt from the session and origin checks. `apps/web`: `/account/billing` mounts the screen.

**Stripe SDK.** `stripe` 23.4.0 with `apiVersion: '2026-12-16.endive'` stated explicitly, `maxNetworkRetries: 2` (the SDK retries with the same idempotency key) and a 20 s timeout. Billing refuses a secret key that is not a test-mode key (`sk_test_` or `rk_test_`) at configuration, and refuses every object or event whose `livemode` is true; the tables also carry `CHECK (livemode = false)`.

**Data** (one migration).

| Table                  | Key                                                                                               | Holds                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `billing_customer`     | `user_id`; unique `stripe_customer_id`                                                            | The account ↔ Stripe Customer mapping                                                                                                                   |
| `billing_operation`    | `id` (uuid); unique `idempotency_key`; partial unique `(user_id, kind)` while `pending` or `open` | Each ambiguous Stripe mutation: kind `customer` or `checkout`, the exact request sent, its state, the Stripe object, the Checkout URL and expiry        |
| `billing_subscription` | `stripe_subscription_id`                                                                          | Projection: user, customer, price, offer (null when not ours), status, period end, cancel at period end, latest invoice, `sync_ticket`                  |
| `billing_invoice`      | `stripe_invoice_id`                                                                               | Projection: subscription, user, status, amounts due and paid, currency, `sync_ticket`; the future key for one credit grant per paid invoice             |
| `billing_event`        | `stripe_event_id`                                                                                 | Each verified event: type, object id, received and processed times, outcome, attempts, last error code. No payload: state is always re-read from Stripe |

**Idempotency** ([Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests)). Before a Stripe create, Billing commits an operation row holding the key `storyhand-billing-<operation id>` and the exact request. Every retry, after a timeout, crash or `409` idempotency-in-progress, replays the same request with the same key. Stripe keeps keys for at least 24 hours, so a pending Customer operation is replayed only within 23 hours of its creation, and a pending checkout operation within 25 minutes (its stored expiry must stay 30 minutes ahead); after that a customer operation is resolved by searching Stripe for the customer carrying our user id, and a checkout operation is abandoned (its session would have expired anyway, and a completed one is found through the account's subscriptions). A deterministic `4xx` marks the operation failed; the next request starts a new one.

**No duplicate subscription.** The partial unique index allows one in-flight checkout per account, so concurrent submits share one operation, one key and therefore one Stripe session. Checkout refuses `already_subscribed` while the account has a subscription that has not ended, and before creating a session it lists the Customer's subscriptions from Stripe, so a completed Checkout whose events are delayed also refuses (review finding 4). An open session is returned again until it expires; an expired-by-clock session is retrieved from Stripe before a new one is made, and if it completed, its subscription is synced instead. Residual race (two sessions completed across expiry while events are delayed) is closed in Stripe by the Dashboard setting "limit customers to one subscription", which the sandbox guide requires; a second live subscription is projected and shown, never merged.

**Webhooks** ([Stripe webhooks](https://docs.stripe.com/webhooks)). `stripe.webhooks.constructEvent` verifies the signature against the unparsed body (an Express `raw` parser mounted on that one path). A verified test-mode event is inserted with `on conflict do nothing` and committed before `200`. Processing starts after the response, under a one-minute claim on the event row so the request and the reconciler never process it at once; a failure leaves it for the reconciler, least recently attempted first, and an object Stripe no longer has ends it as `gone`. Processing never trusts the payload: it retrieves the subscription, invoice or Checkout Session by id and projects that.

**Ordering.** Each projection write takes a ticket from a sequence before its Stripe read and writes only if its ticket is greater than the stored one (`on conflict do update … where sync_ticket < excluded.sync_ticket`). A sync that started earlier never overwrites a later one. Two reads can still reach Stripe in the other order, so the guarantee is convergence at the next sync of the Customer, which refresh and the sweep provide (review finding 2).

**Ownership.** The account is always the session's user. A Stripe object belongs to an account only through `billing_customer`; an object whose customer is unmapped is ignored, and one whose `storyhand_user_id` metadata names another account is refused and recorded. No route takes an account, a price or a customer from the client.

**Fulfilment.** In this increment membership is visible state only: `member` while a subscription of our offer is `active` or `trialing`. Billing writes nothing outside its tables. Credits (one grant per paid invoice, keyed by `stripe_invoice_id`) and subscription-derived Entitlements are later increments that consume these projections through explicit handoffs.

**Transactions.** No Stripe call runs inside a database transaction. Each operation is: commit the intent, call Stripe, commit the outcome.

## Alternatives not taken

- Letting Checkout create the customer: simpler, but a customer per attempt and the mapping arrives only by webhook.
- Storing event payloads and projecting them: violates "reconcile against authoritative objects" and stores personal data we do not need.
- A Temporal workflow or queue for event processing: the stored event table plus a bounded sweep is sufficient at this scale.

## Plan

One issue, [BIL-01](bil-01-stripe-subscription/ISSUE.md), on `change/bil-01-stripe-subscription` from `main` 95c26786b:

1. Product, system and component requirements (this baseline).
2. Specification tests, failing: Billing integration (disposable PostgreSQL plus an in-process fake Stripe HTTP server driven through the real SDK), Pricing unit, public surfaces, API webhook raw-body route, web screen.
3. Pricing, Billing tables, migration, operations; API module and raw body route; web package and page.
4. Structure gate, focused tests, one independent built-result review, the sandbox guide.

**Coordination.** Text Persistence and Usage metering held migration numbers on their branches; Entitlements took 0024 on `main` first, so Billing's migration was regenerated as `0025_billing` at the merge, with the registry baseline and journal digest. Billing touches no Story Play, Usage or Entitlements source.

## Owner briefing

Taken by convention (memory: the owner defers to industry convention); each is reversible before the join.

1. **Membership counts `active` and `trialing` only.** `past_due` shows a payment problem and is not membership ("when in doubt, no").
2. **Reconciliation runs as a command** (`pnpm --filter @offscreen/billing reconcile`), plus an account refresh when the browser returns from Checkout. A schedule (Kubernetes CronJob) is a production gap.
3. **Stripe holds the email.** Billing creates the customer with only our user id in metadata; Checkout collects the email. Billing stores no personal data beyond ids and statuses.
4. **Billing is off unless configured.** Without the three Stripe settings the routes are not registered and the page says billing is unavailable.

## Production-hardening gaps

Recorded in the [Billing README](../../../../../packages/commerce/billing/README.md#known-gaps).
