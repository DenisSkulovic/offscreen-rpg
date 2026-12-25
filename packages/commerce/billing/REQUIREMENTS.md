# Billing requirements

Component requirements of `@offscreen/billing`, ID prefix `BIL`. **Owns:** the account ↔ Stripe Customer mapping, Checkout and Customer Portal sessions, the operations and idempotency keys of Stripe mutations, verified Stripe events, and the local projection of subscriptions and invoices. **Does not own:** the offer and its Price ([Pricing](../pricing/REQUIREMENTS.md)), features ([Entitlements](../entitlements/REQUIREMENTS.md)), allowances, limits and supplier expense ([Usage](../usage/REQUIREMENTS.md)), sessions ([AuthN](../../platform/authn/README.md)), or the HTTP routes ([API](../../../apps/api/REQUIREMENTS.md)). The cross-package guarantees are [customer payments](../../../docs/system/financial-integrity.md#required-behavior), linked and not restated. The source map, the sandbox guide and known gaps are in the [README](README.md).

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

- **BIL-10** `checkout.openPortal` returns `redirect` with the URL of a Stripe-hosted Customer Portal session for the account's own Customer, returning to the configured return URL with `?checkout=returned`, since the visit may have changed the membership and the page then asks for its state ([membership page](../../../docs/product/experience/membership.md#required-behavior)). An account without a Customer returns `no_customer` and sends nothing. A Stripe failure returns `retry_later` when its outcome is unknown and `failed` with Stripe's error code otherwise, as in BIL-8; nothing is stored.

**Events.** Constrained by [customer payments](../../../docs/system/financial-integrity.md#required-behavior).

- **BIL-11** `stripeEvents.receiveEvent(rawBody, signature)` verifies the `Stripe-Signature` header over the exact raw bytes with the webhook secret and Stripe's default tolerance. A missing, invalid or expired signature returns `invalid_signature` and writes nothing.
- **BIL-12** A verified event whose `livemode` is true returns `livemode_refused` and writes nothing.
- **BIL-13** A verified test-mode event is stored by its id, with its type, the id of its object and its creation time, and committed before `receiveEvent` returns `accepted`. A repeated delivery returns `accepted` with `duplicate: true` and changes nothing. Its payload is not stored.
- **BIL-14** `stripeEvents.processEvent(eventId)` claims a stored, unprocessed event that no other processor claimed in the last minute, re-reads the event's object from Stripe by id, applies BIL-16 to BIL-20 and marks the event processed with its outcome. An event already processed or claimed changes nothing. An object Stripe no longer has (`resource_missing`) marks it processed with the outcome `gone`. Each claim counts one attempt. Any other failure releases the claim and records Stripe's error code or the error's name, never its message. When the tenth attempt fails, or an event is claimed after ten attempts (its processes died), it is marked processed with the outcome `failed` for an operator to inspect.
- **BIL-15** Handled event types are `checkout.session.completed`, `checkout.session.expired`, every `customer.subscription.*` and every `invoice.*`. Any other type is marked processed with the outcome `ignored`.

**Projection.** Constrained by [only the payment service says it is paid](../../../docs/product/policies/membership-and-payments.md#invariants).

- **BIL-16** Syncing a subscription retrieves it from Stripe with its latest invoice and projects its status, Price, offer (the membership offer when the Price is the offer's, otherwise none), current period end, whether it ends with that period, when it ended, and its latest invoice (BIL-19). It ends with the period when Stripe says `cancel_at_period_end`, or gives a `cancel_at` no later than the period's end: that is how a cancellation in the Customer Portal arrives.
- **BIL-17** A subscription or invoice whose Customer is not mapped to an account is not projected, outcome `unmapped_customer`. One whose `storyhand_user_id` metadata names an account other than the Customer's is not projected, outcome `owner_mismatch`. A live-mode object is not projected, outcome `livemode_refused`.
- **BIL-18** A projection is never overwritten by a sync that started before the sync it holds, whatever order events, refreshes and reconciliation run in. Because two reads can reach Stripe in the other order, a projection is guaranteed only to converge to Stripe's state at the next sync of its Customer (BIL-23, BIL-24).
- **BIL-19** An invoice projection holds its subscription, account, status, amount due and amount paid in the currency's minor unit, and currency, under the same rule as BIL-18.
- **BIL-20** `checkout.session.completed` retrieves the session, marks its checkout operation `succeeded` and syncs its subscription. `checkout.session.expired` marks its operation `expired`.

**Reads.**

- **BIL-21** `membership.readBilling(userId)` returns the account's own view from the projection alone, without calling Stripe: its membership (BIL-22), its current subscription's status, period end and cancel-at-period-end (of several that have not ended the one with the latest period end; when all have ended the one that ended last, whatever order they were synced in), its latest invoice's status, whether a checkout is in progress, whether it may subscribe (no subscription that has not ended) and whether it may manage (it has a Customer), and that the mode is `test`.
- **BIL-22** An account is a `member` while it has a subscription of the membership offer whose status is `active` or `trialing`; otherwise it is `not_member`.

**Refresh and reconciliation.** Constrained by [unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior).

- **BIL-23** `membership.refreshAccount(userId)` lists the account's Customer's subscriptions from Stripe and syncs each, resolves its pending and expired checkout operations by BIL-8 and BIL-9, and returns the view of BIL-21. An account without a Customer, or whose Customer was synced in the last 10 seconds, returns its view without calling Stripe; a sync from before its open checkout opened does not count, because the payment may have come since. A checkout still `pending` was never shown to anyone and changes nothing here. When any of this fails at Stripe, the failure's code is logged and the view is returned from the projection as it stands.
- **BIL-24** `reconcileBilling(limit)` runs one bounded sweep, at most `limit` items per kind: pending operations (replay or BIL-4 resolution), stored events unprocessed for at least one minute, least recently attempted first (BIL-14), open checkout operations past expiry (BIL-9), and the Customers least recently synced (as BIL-23). It returns, for each kind, how many items it took and the code of each that failed: the error's code (BIL-14), `retry_later` when Stripe gave no final answer, or `event_given_up` for an event that is never tried again. An operation still waiting for Stripe's search index (BIL-4) has not failed. A failed item stops nothing; the next sweep takes it again.
- **BIL-25** The `reconcile` command (`storyhand-billing-reconcile`) reads the database and billing settings from the environment, runs one sweep, prints what it returned (BIL-24) and exits with status 0, or 1 when billing is not configured, the sweep could not run or any item failed.

**Public surface.**

- **BIL-26** `@offscreen/billing` exports at runtime exactly `createBillingServices`, `createStripeClient` and `readBillingConfig`. `createBillingServices({ db, stripe, config })` returns the services that carry the account's operations: `checkout` (BIL-5, BIL-10), `stripeEvents` (BIL-11, BIL-14) and `membership` (BIL-21, BIL-23). The sweep of BIL-24 is reached only through the `reconcile` command, the package's one `bin`.
- **BIL-27** `@offscreen/billing/db` exports at runtime exactly `billingCustomer`, `billingEvent`, `billingInvoice`, `billingOperation`, `billingSubscription` and `billingSyncTicket` (the sequence of BIL-18, exported for the migration registry).
- **BIL-28** `@offscreen/billing/schemas` exports at runtime exactly `billingViewSchema`, and imports only Zod.

## Services

Billing is these four services ([what this section is](../../../.agents/rules/service-structure.md#the-service-list)). A statement no row names (BIL-1, BIL-2 and BIL-26 to BIL-35) holds for the package as a whole.

| Service              | Responsible for                                                                    | Statements               | May call                                                     | Not its job               |
| -------------------- | ---------------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------ | ------------------------- |
| `ProjectionService`  | Keeping our copy of subscriptions and invoices the way Stripe has them             | BIL-16 to BIL-19         | none                                                         | Deciding when to sync     |
| `CheckoutService`    | Sending an account to Stripe's checkout and customer portal without charging twice | BIL-3 to BIL-10          | `ProjectionService`                                          | Webhooks                  |
| `StripeEventService` | Receiving each webhook, storing it once and applying it                            | BIL-11 to BIL-15, BIL-20 | `ProjectionService`, `CheckoutService`                       | Showing the membership    |
| `MembershipService`  | What the account sees, and catching up on missed events                            | BIL-21 to BIL-25         | `ProjectionService`, `CheckoutService`, `StripeEventService` | Starting a first checkout |

## Files

Billing is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list)).

| Folder           | Holds                                                                          | May import from                                                     |
| ---------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `db/`            | The table declarations                                                         | none                                                                |
| `configuration/` | The billing settings an environment gives                                      | none                                                                |
| `schemas/`       | The browser-safe shape of the account view                                     | none                                                                |
| `stripe/`        | Calls to Stripe and what their failures and fields mean                        | none                                                                |
| `projection/`    | Our copy of subscriptions and invoices                                         | `db/`, `stripe/`                                                    |
| `checkout/`      | The account's Customer, its Checkout Sessions and Portal, and their operations | `db/`, `stripe/`, `projection/`                                     |
| `events/`        | Stripe's webhook events                                                        | `db/`, `stripe/`, `projection/`, `checkout/`                        |
| `membership/`    | What the account sees and the sweep that catches up                            | `db/`, `schemas/`, `projection/`, `checkout/`, `events/`, `stripe/` |
| `reconciling/`   | The entry of the `reconcile` command                                           | `./`, `configuration/`, `stripe/`                                   |
| `./`             | The public root and the wiring                                                 | every folder                                                        |

| File                                    | Its job                                                                                                                                                    | Must not hold                                                                                      |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `index.ts`                              | The root entry: the named exports of BIL-26.                                                                                                               | Construction (`billing.module.ts`)                                                                 |
| `billing.module.ts`                     | Creates the services and their repositories and the Stripe SDK client with its stated API version and retry bounds (BIL-2, BIL-26).                        | Any call or decision (the services)                                                                |
| `configuration/billing-config.rules.ts` | Reads and refuses the three settings, test-mode keys only (BIL-1).                                                                                         | Which Price is the offer (`@offscreen/pricing`)                                                    |
| `db/tables/billing.table.ts`            | The `db` entry: the five tables, the ticket sequence and the shape of a stored request (BIL-27, BIL-30).                                                   | Queries (the `*.repository.ts` files)                                                              |
| `schemas/billing-view.schema.ts`        | The `schemas` entry: the account view's runtime schema (BIL-21, BIL-28).                                                                                   | How the view is decided (`membership/membership-view.rules.ts`)                                    |
| `stripe/stripe.client.ts`               | Every call to Stripe with its parameters, and the check of a webhook's signature.                                                                          | What an answer means (the services and rules)                                                      |
| `stripe/stripe-error.rules.ts`          | What a failed Stripe call means: known or unknown outcome, saved server error, missing object, the code to record.                                         | What a failure does to an operation (`checkout/operation.rules.ts`)                                |
| `stripe/stripe-object.rules.ts`         | Reads the id of an expandable Stripe field.                                                                                                                | What Billing keeps of an object (`projection/projection.rules.ts`)                                 |
| `projection/projection.service.ts`      | `ProjectionService`: reads subscriptions and invoices from Stripe and writes them under the ordering ticket.                                               | When to sync (the other services)                                                                  |
| `projection/projection.repository.ts`   | The ticket, the subscription and invoice rows, and the Customer's owner and last sync.                                                                     | The Customer mapping's creation (`checkout/checkout.repository.ts`)                                |
| `projection/projection.rules.ts`        | Who an object is projected for, what Billing keeps of a subscription, whether it has ended and which one an account sees (BIL-16, BIL-17, BIL-21).         | Building the stored row (`projection/projection.mapper.ts`)                                        |
| `projection/projection.mapper.ts`       | A Stripe subscription or invoice as the row Billing writes, with its owner and ticket (BIL-18, BIL-19).                                                    | Which facts of a subscription are kept (`projection/projection.rules.ts`)                          |
| `projection/projection.types.ts`        | The outcome of a sync and the ended and paid-up statuses.                                                                                                  | Stripe's own types                                                                                 |
| `checkout/checkout.service.ts`          | `CheckoutService`: the Customer, Checkout Sessions and the Portal, replaying each create with its committed key.                                           | SQL (`checkout/checkout.repository.ts`) and projection writes (`projection/projection.service.ts`) |
| `checkout/checkout.repository.ts`       | The Customer mapping, operation rows and the account lock (BIL-3, BIL-32).                                                                                 | Opening a transaction (`checkout/checkout.service.ts`)                                             |
| `checkout/checkout.rules.ts`            | Decisions about a Checkout Session: reuse, ask, replay or abandon, its request, and what a session read from Stripe means (BIL-5, BIL-7 to BIL-9, BIL-20). | The Customer create's windows (`checkout/customer.rules.ts`)                                       |
| `checkout/customer.rules.ts`            | Whether a Customer create is replayed or searched for, how long "not found" is trusted, and which result is the account's (BIL-4).                         | Checkout Session windows (`checkout/checkout.rules.ts`)                                            |
| `checkout/operation.rules.ts`           | The row a new operation starts as, and what a failed call does to it (BIL-8, BIL-32).                                                                      | Reading the clock or making ids (`checkout/checkout.service.ts`)                                   |
| `checkout/checkout.types.ts`            | The operation record and the results of checkout, portal and Customer calls.                                                                               | Event results (`events/event.types.ts`)                                                            |
| `events/stripe-event.service.ts`        | `StripeEventService`: verifies, stores, claims and applies webhook events.                                                                                 | How a session settles its operation (`checkout/checkout.service.ts`)                               |
| `events/event.repository.ts`            | Event rows: insert once, claim, finish, release (BIL-13, BIL-14).                                                                                          | Which events apply (`events/event.rules.ts`)                                                       |
| `events/event.rules.ts`                 | Which object an event makes Billing read, and what an error on an attempt means (BIL-13 to BIL-15).                                                        | Stripe error classification (`stripe/stripe-error.rules.ts`)                                       |
| `events/event.types.ts`                 | The results of receiving and processing an event.                                                                                                          | The stored row's type (`db/tables/billing.table.ts`)                                               |
| `membership/membership.service.ts`      | `MembershipService`: the account view, a refresh from Stripe and one bounded sweep.                                                                        | Settling an operation itself (`checkout/checkout.service.ts`)                                      |
| `membership/membership-view.rules.ts`   | The account view from stored facts, and whether a Customer was just synced (BIL-21 to BIL-23).                                                             | Reading those facts (`membership/membership.service.ts`)                                           |
| `membership/sweep.rules.ts`             | The bound on one sweep's items (BIL-35), and which answers of an item mean that it failed (BIL-24).                                                        | The phases of a sweep (`membership/membership.service.ts`)                                         |
| `reconciling/reconcile.entry.ts`        | The `reconcile` command: settings, database, one sweep, exit status (BIL-25).                                                                              | The sweep itself (`membership/membership.service.ts`)                                              |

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
- A clock of its own: the release definition runs `reconcile` periodically ([WL-22](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)).
