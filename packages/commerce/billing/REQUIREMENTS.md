# Billing requirements

Component requirements of `@offscreen/billing`, ID prefix `BIL`. **Owns:** the account ↔ Stripe Customer mapping, Checkout and Customer Portal sessions, the operations and idempotency keys of Stripe mutations, verified Stripe events, and the local projection of subscriptions and invoices. **Does not own:** the offer and its Price ([Pricing](../pricing/REQUIREMENTS.md)), features ([Entitlements](../entitlements/CONTRACT.md)), allowances, limits and supplier expense ([Usage](../usage/REQUIREMENTS.md)), sessions ([AuthN](../../platform/authn/README.md)), or the HTTP routes ([API](../../../apps/api/REQUIREMENTS.md)). The cross-package guarantees are [customer payments](../../../docs/system/financial-integrity.md#required-behavior), linked and not restated. The source map, the sandbox guide and known gaps are in the [README](README.md).

## Purpose

Billing lets an account start and manage the [monthly membership](../../../docs/product/policies/membership-and-payments.md) through Stripe-hosted pages, and keeps an account's membership as Stripe says it is. Stripe is the authority for customers, subscriptions and invoices; Billing is the authority for which account a customer belongs to and for its own operations and events. Consumers: the API (the account's routes and the webhook), the `reconcile` command, and billing-web through `./schemas`.

## Required behavior

**Configuration.** Constrained by [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials) and [test mode](../../../docs/product/policies/membership-and-payments.md#test-mode).

- **BIL-1** `readBillingConfig(env)` returns `null` when none of `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_MEMBERSHIP_PRICE_ID` is set. It throws, naming the setting and never its value, when only some are set, when the secret key is not a test-mode key (`sk_test_` or `rk_test_`), when the webhook secret does not start with `whsec_`, or when the Price ID is invalid ([PRC-3](../pricing/REQUIREMENTS.md)).
- **BIL-2** `createStripeClient(config)` returns the official Stripe SDK client with the API version `2026-12-16.endive` stated explicitly, at most 2 network retries and a 20-second timeout.

**Customers.** Constrained by [ownership](../../../docs/product/policies/membership-and-payments.md#invariants).

- **BIL-3** An account has at most one Stripe Customer and a Customer belongs to at most one account. Billing creates it with the metadata `storyhand_user_id` and no other personal data.
- **BIL-4** Before creating a Customer, Billing commits a `customer` operation holding its idempotency key and its exact request. A retry within 23 hours of the operation's creation replays that request with that key, unless Stripe has answered it with a server error (`api_error`), which Stripe saves under the key and would replay unchanged. After 23 hours, or after such an answer, Billing searches Stripe for a Customer whose `storyhand_user_id` is the account: one found is mapped. None found keeps the operation pending for 5 minutes after its last attempt, while Stripe's search index may lag, and then abandons it; only a call that needs a Customer (`startCheckout`) then starts a new one, so refreshing and reconciling never create a Customer.

**Checkout.** Constrained by [never charged twice](../../../docs/product/policies/membership-and-payments.md#invariants).

- **BIL-5** `checkout.startCheckout` returns `redirect` with the URL of a Stripe-hosted Checkout Session in `subscription` mode for the account's Customer, one unit of the membership offer's Price, `client_reference_id` and subscription metadata `storyhand_user_id` set to the account, the configured return URL with `?checkout=returned` on success and `?checkout=cancelled` on cancel, and an expiry one hour after the operation was created. The request is committed with a `checkout` operation and its key before it is sent.
- **BIL-6** While the account has a subscription whose status is not `canceled` or `incomplete_expired`, `startCheckout` returns `already_subscribed` and creates no session. Before creating a new Checkout Session it lists the Customer's subscriptions from Stripe and syncs them (BIL-16), so a subscription whose events have not arrived yet also refuses.
- **BIL-7** An account has at most one checkout operation `pending` or `open`. Concurrent or repeated calls while it is open and unexpired return its URL; while it is pending they replay its request with its key. Neither creates a second Checkout Session.
- **BIL-8** A Stripe failure whose outcome is unknown (a connection error, a timeout, a `5xx`, `429`, or a `409` idempotency conflict) returns `retry_later` and leaves the operation pending for a replay with the same key. A server error that Stripe answered (`api_error`) is saved by Stripe under the key and would be replayed unchanged, so a checkout operation that receives one is abandoned at once (its session, if any, was never handed out) and the next call starts a new one; a Customer operation follows BIL-4. A pending checkout operation is replayed for 25 minutes after its creation, while its stored expiry is still at least 30 minutes ahead as Stripe requires; after that it is abandoned and the next call starts a new one. Any other Stripe error marks the operation `failed` and returns `failed` with Stripe's error code; the next call starts a new operation. The same rules apply to the Customer operation of BIL-4.
- **BIL-9** An open checkout operation past its expiry is checked with Stripe before anything else: a `complete` session marks the operation `succeeded`, syncs its subscription (BIL-16) and returns `already_subscribed`; an `expired` session marks it `expired` and a new operation starts; a still `open` session returns its URL.

**Customer Portal.**

- **BIL-10** `portal.openPortal` returns `redirect` with the URL of a Stripe-hosted Customer Portal session for the account's own Customer, returning to the configured return URL. An account without a Customer returns `no_customer` and sends nothing. A Stripe failure returns `retry_later` when its outcome is unknown and `failed` with Stripe's error code otherwise, as in BIL-8; nothing is stored.

**Events.** Constrained by [customer payments](../../../docs/system/financial-integrity.md#required-behavior).

- **BIL-11** `eventReceipts.receiveEvent(rawBody, signature)` verifies the `Stripe-Signature` header over the exact raw bytes with the webhook secret and Stripe's default tolerance. A missing, invalid or expired signature returns `invalid_signature` and writes nothing.
- **BIL-12** A verified event whose `livemode` is true returns `livemode_refused` and writes nothing.
- **BIL-13** A verified test-mode event is stored by its id, with its type, the id of its object and its creation time, and committed before `receiveEvent` returns `accepted`. A repeated delivery returns `accepted` with `duplicate: true` and changes nothing. Its payload is not stored.
- **BIL-14** `eventProcessing.processEvent(eventId)` claims a stored, unprocessed event that no other processor claimed in the last minute, re-reads the event's object from Stripe by id, applies BIL-16 to BIL-20 and marks the event processed with its outcome. An event already processed or claimed changes nothing. An object Stripe no longer has (`resource_missing`) marks it processed with the outcome `gone`. Each claim counts one attempt. Any other failure releases the claim and records Stripe's error code or the error's name, never its message. When the tenth attempt fails, or an event is claimed after ten attempts (its processes died), it is marked processed with the outcome `failed` for an operator to inspect.
- **BIL-15** Handled event types are `checkout.session.completed`, `checkout.session.expired`, every `customer.subscription.*` and every `invoice.*`. Any other type is marked processed with the outcome `ignored`.

**Projection.** Constrained by [only the payment service says it is paid](../../../docs/product/policies/membership-and-payments.md#invariants).

- **BIL-16** Syncing a subscription retrieves it from Stripe with its latest invoice and projects its status, Price, offer (the membership offer when the Price is the offer's, otherwise none), current period end, whether it cancels at period end, when it ended, and its latest invoice (BIL-19).
- **BIL-17** A subscription or invoice whose Customer is not mapped to an account is not projected, outcome `unmapped_customer`. One whose `storyhand_user_id` metadata names an account other than the Customer's is not projected, outcome `owner_mismatch`. A live-mode object is not projected, outcome `livemode_refused`.
- **BIL-18** A projection is never overwritten by a sync that started before the sync it holds, whatever order events, refreshes and reconciliation run in. Because two reads can reach Stripe in the other order, a projection is guaranteed only to converge to Stripe's state at the next sync of its Customer (BIL-23, BIL-24).
- **BIL-19** An invoice projection holds its subscription, account, status, amount due and amount paid in the currency's minor unit, and currency, under the same rule as BIL-18.
- **BIL-20** `checkout.session.completed` retrieves the session, marks its checkout operation `succeeded` and syncs its subscription. `checkout.session.expired` marks its operation `expired`.

**Reads.**

- **BIL-21** `accountViews.readBilling(userId)` returns the account's own view from the projection alone, without calling Stripe: its membership (BIL-22), its current subscription's status, period end and cancel-at-period-end, its latest invoice's status, whether a checkout is in progress, whether it may subscribe (no subscription that has not ended) and whether it may manage (it has a Customer), and that the mode is `test`.
- **BIL-22** An account is a `member` while it has a subscription of the membership offer whose status is `active` or `trialing`; otherwise it is `not_member`.

**Refresh and reconciliation.** Constrained by [unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior).

- **BIL-23** `accountRefresh.refreshAccount(userId)` lists the account's Customer's subscriptions from Stripe and syncs each, resolves its pending and expired checkout operations by BIL-8 and BIL-9, and returns the view of BIL-21. An account without a Customer, or whose Customer was synced in the last 10 seconds, returns its view without calling Stripe.
- **BIL-24** `reconcileBilling(limit)` runs one bounded sweep, at most `limit` items per kind: pending operations (replay or BIL-4 resolution), stored events unprocessed for at least one minute, least recently attempted first (BIL-14), open checkout operations past expiry (BIL-9), and the Customers least recently synced (as BIL-23). It returns the count of each kind.
- **BIL-25** The `reconcile` command (`storyhand-billing-reconcile`) reads the database and billing settings from the environment, runs one sweep and exits with status 0, or 1 when billing is not configured or the sweep failed.

**Public surface.**

- **BIL-26** `@offscreen/billing` exports at runtime exactly `createBillingServices`, `createStripeClient` and `readBillingConfig`. `createBillingServices({ db, stripe, config })` returns the services that carry the account's operations: `checkout` (BIL-5), `portal` (BIL-10), `eventReceipts` (BIL-11), `eventProcessing` (BIL-14), `accountViews` (BIL-21) and `accountRefresh` (BIL-23). The sweep of BIL-24 is reached only through the `reconcile` command, the package's one `bin`.
- **BIL-27** `@offscreen/billing/db` exports at runtime exactly `billingCustomer`, `billingEvent`, `billingInvoice`, `billingOperation`, `billingSubscription` and `billingSyncTicket` (the sequence of BIL-18, exported for the migration registry).
- **BIL-28** `@offscreen/billing/schemas` exports at runtime exactly `billingViewSchema`, and imports only Zod.

## Owned data

The interface specification is [`src/db/tables/billing.table.ts`](src/db/tables/billing.table.ts); its migration is in [`@offscreen/db`](../../foundation/db/README.md).

- **BIL-29** Billing is the authority for the Customer mapping, its operations and its stored events. Its subscription and invoice rows are a projection of Stripe's and are rebuilt from Stripe by BIL-23 and BIL-24. (inspection)
- **BIL-30** Every stored row has `livemode` false, enforced by the schema.
- **BIL-31** No row holds card or payment-method details, an email, a name, an address or an event payload. (inspection)

## Invariants

- **BIL-32** An operation's idempotency key is committed before its first request and never changes. (inspection)
- **BIL-33** No Stripe call runs inside a database transaction. (inspection)
- **BIL-34** Billing writes only its own tables and depends on neither Usage nor Entitlements, so no payment changes a limit, a meter or a feature.

## Bounds

- **BIL-35** **Limit:** `reconcileBilling` takes a `limit` from 1 to 500 (default 25); a value outside refuses with a thrown `RangeError` before any work. A Checkout Session expires one hour after its operation's creation; a pending Customer operation is replayed for 23 hours and a pending checkout operation for 25 minutes; a Customer search that finds nothing is trusted 5 minutes after the last attempt; an event is attempted at most 10 times, each claim counting as an attempt, so a claim whose process dies still counts.

## Not required

- Plan changes, credit purchases, metered billing, tax, refunds and disputes ([membership and payments](../../../docs/product/policies/membership-and-payments.md#not-required)).
- Granting credits or features from a subscription: later increments, through explicit handoffs to Usage and Entitlements.
- A schedule for `reconcile`: a production gap in the README.
