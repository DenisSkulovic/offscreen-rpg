# packages/commerce/billing requirements

- **ID prefix:** `BIL`
- **Kind:** server package
- **Owns:** the mapping of accounts to Stripe Customers, Checkout and Customer Portal sessions, the operations and idempotency keys of Stripe mutations, verified Stripe events, and the local projection of subscriptions and invoices.
- **Does not own:** the offer and its Price ([Pricing](../pricing/REQUIREMENTS.md)), features ([Entitlements](../entitlements/REQUIREMENTS.md)), allowances, limits and supplier expense ([Usage](../usage/REQUIREMENTS.md)), sessions ([AuthN](../../platform/authn/README.md)), the HTTP routes ([API](../../../apps/api/REQUIREMENTS.md)), the guarantees across packages ([customer payments](../../../docs/system/financial-integrity.md#required-behavior)).

## Purpose

Billing lets an account start and manage the [monthly membership](../../../docs/product/policies/membership-and-payments.md) through Stripe-hosted pages, and keeps an account's membership as Stripe says it is.
Stripe is the authority for customers, subscriptions and invoices; Billing is the authority for which account a customer belongs to and for its own operations and events.
Consumers: `apps/api` (the account's routes, the webhook and the settings), `@offscreen/billing-web` (`./schemas`), `tools/db-migrations` (`./db`), and the billing repair of the release definition, which runs the `reconcile` command.

## Interface

### Offers

| Name                                                          | Kind                | Statements                                                    |
| ------------------------------------------------------------- | ------------------- | ------------------------------------------------------------- |
| `findBillingConfig`                                           | function            | BIL-1, BIL-36 to BIL-40                                       |
| `createStripeClient`                                          | function            | BIL-2, BIL-41, BIL-42                                         |
| `createBillingServices`                                       | function            | BIL-26, BIL-125                                               |
| `checkout.startCheckout`                                      | method              | BIL-5 to BIL-9, BIL-50 to BIL-71, BIL-134 to BIL-138, BIL-141 |
| `checkout.openPortal`                                         | method              | BIL-10, BIL-72 to BIL-76                                      |
| `stripeEvents.receiveEvent`                                   | method              | BIL-11 to BIL-13, BIL-77 to BIL-80                            |
| `stripeEvents.processEvent`                                   | method              | BIL-14, BIL-15, BIL-20, BIL-81 to BIL-92, BIL-139             |
| `membership.readBilling`                                      | method              | BIL-21, BIL-22, BIL-98 to BIL-105                             |
| `membership.refreshAccount`                                   | method              | BIL-23, BIL-106 to BIL-112                                    |
| `BillingConfig`, `BillingServices`                            | types               | BIL-1, BIL-125                                                |
| `CheckoutResult`, `PortalResult`                              | types               | BIL-5, BIL-6, BIL-10, BIL-60, BIL-67, BIL-73 to BIL-75        |
| `./db`: the five tables and `billingSyncTicket`               | tables and sequence | BIL-27                                                        |
| `./db`: `OperationRequest`                                    | type                | BIL-45, BIL-55                                                |
| `./schemas`: `billingViewSchema`, `BillingView`               | schema and type     | BIL-28, BIL-105                                               |
| The command `storyhand-billing-reconcile`, script `reconcile` | command             | BIL-24, BIL-25, BIL-113 to BIL-124, BIL-126                   |

### Errors

The answers of a method name their outcome in `kind`; a `refused` or `failed` one carries a `code`.

| Error                                    | Means                                                                                                                       | What changed                                                      | Statements                                      |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------- |
| `already_subscribed`                     | The account has a subscription that has not ended, or has just paid                                                         | No new session; what Stripe says is synced                        | BIL-6, BIL-57, BIL-69                           |
| `no_customer`                            | The account has no Stripe Customer to manage                                                                                | Nothing                                                           | BIL-73                                          |
| `retry_later`                            | Stripe gave no final answer                                                                                                 | Unknown at Stripe; a repeat never makes a second Checkout Session | BIL-8, BIL-60, BIL-62, BIL-74, BIL-135, BIL-136 |
| `failed` with Stripe's error code        | Stripe refused the request                                                                                                  | The operation is `failed`; a portal session stores nothing        | BIL-66, BIL-67, BIL-75                          |
| `failed` `livemode_refused`              | Stripe answered with a live-mode Customer                                                                                   | The operation is `failed`; no Customer is mapped                  | BIL-134                                         |
| `failed` `customer_of_another_account`   | Stripe answered with a Customer mapped to another account                                                                   | The operation is `failed`; the Customer is not used               | BIL-141                                         |
| `failed` `unexpected_session`            | Stripe answered with a live-mode session, another Customer's, or no URL                                                     | The operation is `failed`; no URL is handed out                   | BIL-137                                         |
| `refused` `invalid_signature`            | The delivery's signature is missing, invalid or expired                                                                     | Nothing                                                           | BIL-78                                          |
| `refused` `livemode_refused`             | The event is a live-mode one                                                                                                | Nothing                                                           | BIL-12                                          |
| `skipped` from `processEvent`            | The event is already processed or claimed                                                                                   | Nothing                                                           | BIL-83                                          |
| `failed` with a code from `processEvent` | This attempt to process the event failed                                                                                    | The claim is released                                             | BIL-86, BIL-87                                  |
| `Error` that names a setting             | The billing settings are incomplete or not valid                                                                            | Nothing                                                           | BIL-36 to BIL-40                                |
| `RangeError` from the sweep              | The limit is outside its bounds                                                                                             | Nothing                                                           | BIL-132                                         |
| Any other error, thrown                  | The database failed, or a defect; when it fails as Stripe's subscriptions are synced, `startCheckout` returns `retry_later` | What was committed before stays; no event was accepted            | BIL-13                                          |

### Configuration

| Setting                               | Required                    | Checked by                                                         | Statements            |
| ------------------------------------- | --------------------------- | ------------------------------------------------------------------ | --------------------- |
| `STRIPE_SECRET_KEY`                   | With the other two, or none | `findBillingConfig`                                                | BIL-1, BIL-36, BIL-37 |
| `STRIPE_WEBHOOK_SECRET`               | With the other two, or none | `findBillingConfig`                                                | BIL-1, BIL-36, BIL-38 |
| `STRIPE_MEMBERSHIP_PRICE_ID`          | With the other two, or none | `findBillingConfig`, through [Pricing](../pricing/REQUIREMENTS.md) | BIL-1, BIL-36, BIL-39 |
| The database settings, by the command | Yes                         | [`@offscreen/db`](../../foundation/db/REQUIREMENTS.md)             | BIL-25, BIL-124       |

## Required behavior

### Configuration

- **BIL-1** Where none of `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_MEMBERSHIP_PRICE_ID` is set, `findBillingConfig(env)` returns `undefined` ([secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials)).
- **BIL-36** If only some of the three settings are set, `findBillingConfig` throws.
- **BIL-37** If the secret key is not a test-mode key (`sk_test_` or `rk_test_`), `findBillingConfig` throws ([test mode](../../../docs/product/policies/membership-and-payments.md#test-mode)).
- **BIL-38** If the webhook secret does not start with `whsec_`, `findBillingConfig` throws.
- **BIL-39** If the Price ID is invalid ([PRC-3](../pricing/REQUIREMENTS.md)), `findBillingConfig` throws.
- **BIL-40** An error of `findBillingConfig` names the setting and never its value.
- **BIL-2** `createStripeClient(config)` returns the official Stripe SDK client with the API version `2026-12-16.endive` stated explicitly.

### Customers

- **BIL-3** An account has at most one Stripe Customer ([only your own](../../../docs/product/policies/membership-and-payments.md#invariants)).
- **BIL-43** A Stripe Customer belongs to at most one account.
- **BIL-44** A Customer that Billing creates carries the metadata `storyhand_user_id` and no other personal data.
- **BIL-45** Before Billing sends the create of a Customer, it commits a `customer` operation that holds the idempotency key and the exact request.
- **BIL-4** When a pending `customer` operation is retried within 23 hours of its creation, Billing sends the committed request again with the committed key.
- **BIL-46** If 23 hours have passed, or Stripe has answered the operation with a server error (`api_error`), Billing searches Stripe for a Customer whose `storyhand_user_id` is the account, and does not send the request again.
  Stripe saves such an answer under the key and would replay it unchanged.
- **BIL-47** When the search finds the account's Customer, that Customer is mapped to the account.
- **BIL-134** If the Customer that Stripe answers with is a live-mode one, it is not mapped, its operation is marked `failed`, and `startCheckout` returns `failed` with `livemode_refused`.
- **BIL-48** If the search finds none within 5 minutes of the operation's last attempt, the operation stays pending, because Stripe's search index may lag.
- **BIL-49** If the search finds none later than that, the operation is abandoned.
- **BIL-142** If the search itself fails, the operation stays pending and keeps the server error of BIL-46, so that the request is not sent again; the failure is answered as BIL-60 and BIL-67 say.
- **BIL-50** After a `customer` operation is abandoned or `failed`, only a call that needs a Customer (`startCheckout`) starts a new one; refreshing and reconciling never start one.
- **BIL-141** If the Customer that Stripe answers with is mapped to another account, it is not used, its operation is marked `failed`, and `startCheckout` returns `failed` with `customer_of_another_account`.
- **BIL-135** While the operation waits for the search index (BIL-48), `startCheckout` returns `retry_later`.

### Starting a checkout

- **BIL-5** When `checkout.startCheckout` has a Checkout Session for the account, it returns `redirect` with the URL of that Stripe-hosted session.
- **BIL-51** The session is in `subscription` mode, for the account's Customer and one unit of the membership offer's Price.
- **BIL-52** The session carries the account in `client_reference_id`, and as `storyhand_user_id` in its own metadata and the subscription's.
- **BIL-53** The session returns to the configured return URL, with `?checkout=returned` on success and `?checkout=cancelled` on cancel.
- **BIL-55** Before Billing sends the create of a Checkout Session, it commits a `checkout` operation that holds the idempotency key and the exact request.
- **BIL-6** While the account has a subscription that has not ended, `startCheckout` returns `already_subscribed` and creates no session ([never charged twice](../../../docs/product/policies/membership-and-payments.md#invariants)).
- **BIL-56** A subscription has ended when its status is `canceled` or `incomplete_expired`, and with no other status.
- **BIL-57** Before `startCheckout` creates a new Checkout Session, it lists the Customer's subscriptions from Stripe and syncs them (BIL-16).
  A subscription whose events have not arrived yet therefore refuses too.
- **BIL-7** An account has at most one `checkout` operation that is `pending` or `open`, however many calls meet.
- **BIL-58** While the operation is open and more than one minute from its expiry, `startCheckout` returns its URL and creates no second Checkout Session.
- **BIL-59** While the operation is pending and may still be sent again (BIL-63), `startCheckout` sends its committed request again with its key, and creates no second Checkout Session.
- **BIL-65** When the account's last `checkout` operation is `failed`, `abandoned` or `expired`, `startCheckout` starts a new one, unless BIL-6 refuses it.
- **BIL-136** If three operations in a row settle within one call of `startCheckout` without a session, it returns `retry_later` and starts no further one.

### When Stripe fails

- **BIL-8** If the outcome of the create of a Customer or a Checkout Session is unknown, its operation stays pending for a replay with the same key, except as BIL-62 says.
- **BIL-60** If the outcome of a Stripe call of `startCheckout` is unknown, `startCheckout` returns `retry_later`.
- **BIL-61** The outcome of a Stripe call is unknown after a connection error, a timeout, a `5xx`, a `429` or a `409`.
- **BIL-62** If Stripe answers the create of a Checkout Session with a server error (`api_error`), its operation is abandoned at once.
  Stripe would replay that answer under the key, and the session, if any, was never handed out.
- **BIL-64** When a `checkout` operation is still pending 25 minutes after its creation, it is abandoned and not sent again.
- **BIL-66** If Stripe answers the create of a Customer or a Checkout Session with any other error, its operation is marked `failed`.
- **BIL-67** If Stripe answers a call of `startCheckout` with any other error, `startCheckout` returns `failed` with Stripe's error code.
- **BIL-137** If a new session is a live-mode one, belongs to another Customer or has no URL, its operation is marked `failed` and `startCheckout` returns `failed` with `unexpected_session`.

### When a checkout reaches its expiry

- **BIL-9** When an open `checkout` operation is past its expiry or at most one minute from it, `startCheckout` reads its session from Stripe before it returns a URL or starts another operation.
- **BIL-68** When the session read is `complete`, the operation is marked `succeeded` and its subscription is synced (BIL-16).
- **BIL-69** When the session read is `complete`, `startCheckout` returns `already_subscribed`.
- **BIL-70** When the session read is `expired`, the operation is marked `expired`.
- **BIL-138** If Stripe no longer has the session (`resource_missing`), the operation is marked `expired`; BIL-57 still finds a subscription that was paid for.
- **BIL-71** When the session read is still `open`, `startCheckout` returns its URL.

### The Customer Portal

- **BIL-10** `checkout.openPortal` returns `redirect` with the URL of a Stripe-hosted Customer Portal session for the account's own Customer.
- **BIL-72** The portal session returns to the configured return URL with `?checkout=returned`.
  The visit may have changed the membership, and the page then asks for its state ([membership page](../../../docs/product/experience/membership.md#required-behavior)).
- **BIL-73** If the account has no Customer, `openPortal` returns `no_customer` and sends nothing.
- **BIL-74** If the outcome of the create of a portal session is unknown (BIL-61), `openPortal` returns `retry_later`.
- **BIL-75** If Stripe answers the create of a portal session with any other error, `openPortal` returns `failed` with Stripe's error code.
- **BIL-76** `openPortal` stores nothing.

### Receiving events

- **BIL-11** `stripeEvents.receiveEvent(rawBody, signature)` verifies the `Stripe-Signature` header over the exact raw bytes with the webhook secret ([customer payments](../../../docs/system/financial-integrity.md#required-behavior)).
- **BIL-77** A signature is accepted within Stripe's default tolerance of its time.
- **BIL-78** If the signature is missing, invalid or expired, `receiveEvent` returns `refused` with `invalid_signature` and writes nothing.
- **BIL-12** If a verified event's `livemode` is true, `receiveEvent` returns `refused` with `livemode_refused` and writes nothing.
- **BIL-13** When a verified test-mode event arrives, its record is committed before `receiveEvent` returns `accepted`.
- **BIL-79** An event's record is identified by the event's id and holds its type, the id of its object and its creation time, never its payload.
- **BIL-80** When a stored event is delivered again, `receiveEvent` returns `accepted` with `duplicate: true` and changes nothing.

### Processing events

- **BIL-14** `stripeEvents.processEvent(eventId)` claims a stored, unprocessed event only when no other processor claimed it in the last minute.
- **BIL-81** When an event is claimed, `processEvent` reads the event's object from Stripe by its id and applies what Stripe holds then (BIL-16 to BIL-20).
- **BIL-82** When an event is applied, it is marked processed with its outcome.
- **BIL-83** If the event is already processed or claimed, `processEvent` changes nothing and returns `skipped`.
- **BIL-84** If Stripe no longer has the object (`resource_missing`), the event is marked processed with the outcome `gone`.
- **BIL-85** Each claim counts as one attempt, also when its process dies.
- **BIL-86** If processing fails in any other way before the tenth attempt, the claim is released and the event stays unprocessed.
- **BIL-87** A failed attempt records Stripe's error code or the error's name, never its message.
- **BIL-88** If the tenth attempt fails, the event is marked processed with the outcome `failed`, for an operator to inspect, and `processEvent` returns that outcome.
- **BIL-89** When an event is claimed after ten attempts, whose processes died, it is marked processed with the outcome `failed` and is not attempted again.
- **BIL-15** The event types that are applied are `checkout.session.completed`, `checkout.session.expired`, every `customer.subscription.*` and every `invoice.*`.
- **BIL-90** When an event of any other type is processed, it is marked processed with the outcome `ignored`.
- **BIL-139** If an event's object has no id, the event is marked processed with the outcome `ignored`.
- **BIL-20** When `checkout.session.completed` is processed, the `checkout` operation in flight for the session is marked `succeeded`.
- **BIL-91** When `checkout.session.completed` is processed, the session's subscription is synced.
- **BIL-92** When `checkout.session.expired` is processed, the `checkout` operation in flight for the session is marked `expired`.

### The projection

- **BIL-16** When a subscription is synced, it is read from Stripe with its latest invoice, and its status, Price, offer, current period end, whether it ends with that period, when it ended and its latest invoice are projected ([only the payment service says it is paid](../../../docs/product/policies/membership-and-payments.md#invariants)).
- **BIL-93** A subscription's offer is the membership offer when its Price is the offer's, and none otherwise.
- **BIL-94** A subscription ends with its period when Stripe says `cancel_at_period_end`, or gives a `cancel_at` no later than the period's end.
  That is how a cancellation in the Customer Portal arrives.
- **BIL-17** If the Customer of a subscription or an invoice is not mapped to an account, the object is not projected, with the outcome `unmapped_customer`.
- **BIL-95** If the `storyhand_user_id` metadata of a subscription or an invoice names an account other than the Customer's, the object is not projected, with the outcome `owner_mismatch`.
- **BIL-96** If an object is a live-mode one, it is not projected, with the outcome `livemode_refused`.
- **BIL-19** An invoice's projection holds its subscription, account, status, currency, and the amounts due and paid in the currency's minor unit.
- **BIL-140** When an invoice is synced on its own, its subscription is synced after it.
- **BIL-18** A sync never overwrites the projection of a subscription or an invoice that a later-started sync wrote, whatever order events, refreshes and reconciliation run in.

### Reading the membership

- **BIL-21** `membership.readBilling(userId)` returns the account's own view, and nothing of another account.
- **BIL-98** `readBilling` answers from the stored records alone, without calling Stripe.
- **BIL-99** The view shows the account's membership (BIL-22), its current subscription's status, period end and whether it ends with that period, its latest invoice's status, and that the mode is `test`.
- **BIL-100** While the account has subscriptions that have not ended, its current subscription is the one of them with the latest period end.
- **BIL-101** When all of the account's subscriptions have ended, its current subscription is the one that ended last, whatever order they were synced in.
- **BIL-102** The view says that a checkout is in progress while the account may subscribe (BIL-103) and has a `checkout` operation that is pending, or open and before its expiry.
- **BIL-103** The view says that the account may subscribe exactly when it has no subscription that has not ended (BIL-56).
- **BIL-104** The view says that the account may manage its membership exactly when it has a Customer.
- **BIL-105** Every view matches `billingViewSchema`.
- **BIL-22** An account is a `member` while it has a subscription of the membership offer whose status is `active` or `trialing`; otherwise it is `not_member`.

### Refreshing an account

- **BIL-23** `membership.refreshAccount(userId)` lists the subscriptions of the account's Customer from Stripe, syncs each, and returns the view of BIL-21 ([unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior)).
- **BIL-106** When `refreshAccount` has synced the subscriptions, it resolves the account's `checkout` operation that is pending or has reached its expiry, as `startCheckout` does (BIL-59, BIL-62, BIL-64, BIL-66, BIL-9, BIL-68, BIL-70).
- **BIL-107** If the account has no Customer, `refreshAccount` returns its view without calling Stripe.
- **BIL-108** While the account's Customer was synced in the last 10 seconds, `refreshAccount` returns its view without calling Stripe.
- **BIL-109** A sync from before the account's open checkout opened does not count for BIL-108, because the payment may have come since.
- **BIL-110** A pending checkout does not lift BIL-108, because it was never shown to anyone.

### Reconciling

- **BIL-24** `reconcileBilling(limit)` runs one sweep that takes at most `limit` items of each of four kinds: pending operations, stored events, open checkouts and Customers.
- **BIL-113** A sweep takes pending operations and replays or resolves each (BIL-4, BIL-46 to BIL-49, BIL-59, BIL-64).
- **BIL-114** A sweep takes stored events that are unprocessed for at least one minute, least recently attempted first, and processes each (BIL-14).
- **BIL-115** A sweep takes open `checkout` operations past their expiry and checks each with Stripe (BIL-68, BIL-70).
- **BIL-116** A sweep takes the Customers least recently synced and syncs the subscriptions of each (BIL-23).
- **BIL-117** `reconcileBilling` returns, for each kind, how many items it took and the code of each that failed.
- **BIL-118** The code of a failed item is the error's code (BIL-87), or `retry_later` when Stripe gave no final answer.
- **BIL-119** When a sweep gives an event up (BIL-88, BIL-89), the item's code is `event_given_up`, in place of the error's code.
- **BIL-120** An operation that still waits for Stripe's search index (BIL-48) has not failed.
- **BIL-121** If an item fails, the sweep goes on with the others.
- **BIL-122** An item that failed and is still due is taken again by a later sweep.
- **BIL-25** The command `storyhand-billing-reconcile` reads the database and billing settings from the environment, runs one sweep and prints what it returned (BIL-117).
- **BIL-123** When the sweep ran and no item failed, the command exits with status 0.
- **BIL-124** If billing is not configured, the sweep could not run or an item failed, the command exits with status 1.

### Public surface

- **BIL-26** `@offscreen/billing` exports at runtime exactly `createBillingServices`, `createStripeClient` and `findBillingConfig`.
- **BIL-125** The type of what `createBillingServices({ db, stripe, config, logger })` returns offers exactly `checkout` (`startCheckout`, `openPortal`), `stripeEvents` (`receiveEvent`, `processEvent`) and `membership` (`readBilling`, `refreshAccount`).
- **BIL-126** The sweep of BIL-24 is offered only through the `reconcile` command, the package's one `bin`.
- **BIL-27** `@offscreen/billing/db` exports at runtime exactly `billingCustomer`, `billingEvent`, `billingInvoice`, `billingOperation`, `billingSubscription` and the sequence `billingSyncTicket`.
- **BIL-28** `@offscreen/billing/schemas` exports at runtime exactly `billingViewSchema`.
- **BIL-127** `@offscreen/billing/schemas` imports only Zod.

## Services

A statement no row names holds for the package as a whole.

| Service              | Responsible for                                                                    | Statements                                                     | May call                                                     | Not its job               |
| -------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------- |
| `ProjectionService`  | Keeping our copy of subscriptions and invoices the way Stripe has them             | BIL-16 to BIL-19, BIL-93 to BIL-97, BIL-140                    | none                                                         | Deciding when to sync     |
| `CheckoutService`    | Sending an account to Stripe's checkout and customer portal without charging twice | BIL-3 to BIL-10, BIL-43 to BIL-76, BIL-134 to BIL-138, BIL-141 | `ProjectionService`                                          | Webhooks                  |
| `StripeEventService` | Receiving each webhook, storing it once and applying it                            | BIL-11 to BIL-15, BIL-20, BIL-77 to BIL-92, BIL-133, BIL-139   | `ProjectionService`, `CheckoutService`                       | Showing the membership    |
| `MembershipService`  | What the account sees, and catching up on missed events                            | BIL-21 to BIL-25, BIL-98 to BIL-124                            | `ProjectionService`, `CheckoutService`, `StripeEventService` | Starting a first checkout |

## Files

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

| File                                    | Its job                                                                                                                                                                                         | Must not hold                                                                                      |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `index.ts`                              | The root entry: the named exports of BIL-26                                                                                                                                                     | Construction (`billing.module.ts`)                                                                 |
| `billing.module.ts`                     | Creates the services and their repositories and the Stripe SDK client with its stated API version and retry bounds (BIL-2, BIL-41, BIL-42, BIL-125)                                             | Any call or decision (the services)                                                                |
| `configuration/billing-config.rules.ts` | Reads and refuses the three settings, test-mode keys only (BIL-1, BIL-36 to BIL-40)                                                                                                             | Which Price is the offer (`@offscreen/pricing`)                                                    |
| `db/tables/billing.table.ts`            | The `db` entry: the five tables, the ticket sequence and the shape of a stored request (BIL-27, BIL-30)                                                                                         | Queries (the `*.repository.ts` files)                                                              |
| `schemas/billing-view.schema.ts`        | The `schemas` entry: the account view's runtime schema (BIL-28, BIL-105, BIL-127)                                                                                                               | How the view is decided (`membership/membership-view.rules.ts`)                                    |
| `stripe/stripe.client.ts`               | Every call to Stripe with its parameters, and the check of a webhook's signature                                                                                                                | What an answer means (the services and rules)                                                      |
| `stripe/stripe-error.rules.ts`          | What a failed Stripe call means: known or unknown outcome, saved server error, missing object, the code to record                                                                               | What a failure does to an operation (`checkout/operation.rules.ts`)                                |
| `stripe/stripe-object.rules.ts`         | Reads the id of an expandable Stripe field                                                                                                                                                      | What Billing keeps of an object (`projection/projection.rules.ts`)                                 |
| `projection/projection.service.ts`      | `ProjectionService`: reads subscriptions and invoices from Stripe and writes them under the ordering ticket                                                                                     | When to sync (the other services)                                                                  |
| `projection/projection.repository.ts`   | The ticket, the subscription and invoice rows, and the Customer's owner and last sync                                                                                                           | The Customer mapping's creation (`checkout/checkout.repository.ts`)                                |
| `projection/projection.rules.ts`        | Who an object is projected for, what Billing keeps of a subscription, whether it has ended and which one an account sees (BIL-17, BIL-56, BIL-93 to BIL-96, BIL-100, BIL-101)                   | Building the stored row (`projection/projection.mapper.ts`)                                        |
| `projection/projection.mapper.ts`       | A Stripe subscription or invoice as the row Billing writes, with its owner and ticket (BIL-18, BIL-19)                                                                                          | Which facts of a subscription are kept (`projection/projection.rules.ts`)                          |
| `projection/projection.types.ts`        | The outcome of a sync and the ended and paid-up statuses                                                                                                                                        | Stripe's own types                                                                                 |
| `checkout/checkout.service.ts`          | `CheckoutService`: the Customer, Checkout Sessions and the Portal, replaying each create with its committed key                                                                                 | SQL (`checkout/checkout.repository.ts`) and projection writes (`projection/projection.service.ts`) |
| `checkout/checkout.repository.ts`       | The Customer mapping, operation rows and the account lock (BIL-3, BIL-7, BIL-43)                                                                                                                | Opening a transaction (`checkout/checkout.service.ts`)                                             |
| `checkout/checkout.rules.ts`            | Decisions about a Checkout Session: reuse, ask, replay or abandon, its request, and what a session read from Stripe means (BIL-51 to BIL-54, BIL-58, BIL-59, BIL-64, BIL-68 to BIL-71, BIL-137) | The Customer create's windows (`checkout/customer.rules.ts`)                                       |
| `checkout/customer.rules.ts`            | Whether a Customer create is replayed or searched for, how long "not found" is trusted, and which result is the account's (BIL-4, BIL-46 to BIL-49)                                             | Checkout Session windows (`checkout/checkout.rules.ts`)                                            |
| `checkout/operation.rules.ts`           | The row a new operation starts as, and what a failed call does to it (BIL-8, BIL-62, BIL-66, BIL-129)                                                                                           | Reading the clock or making ids (`checkout/checkout.service.ts`)                                   |
| `checkout/checkout.types.ts`            | The operation record and the results of checkout, portal and Customer calls                                                                                                                     | Event results (`events/event.types.ts`)                                                            |
| `events/stripe-event.service.ts`        | `StripeEventService`: verifies, stores, claims and applies webhook events                                                                                                                       | How a session settles its operation (`checkout/checkout.service.ts`)                               |
| `events/event.repository.ts`            | Event rows: insert once, claim, finish, release (BIL-13, BIL-14, BIL-80, BIL-86)                                                                                                                | Which events apply (`events/event.rules.ts`)                                                       |
| `events/event.rules.ts`                 | Which object an event makes Billing read, and what an error on an attempt means (BIL-15, BIL-84, BIL-88, BIL-90, BIL-139)                                                                       | Stripe error classification (`stripe/stripe-error.rules.ts`)                                       |
| `events/event.types.ts`                 | The results of receiving and processing an event                                                                                                                                                | The stored row's type (`db/tables/billing.table.ts`)                                               |
| `membership/membership.service.ts`      | `MembershipService`: the account view, a refresh from Stripe and one bounded sweep                                                                                                              | Settling an operation itself (`checkout/checkout.service.ts`)                                      |
| `membership/membership-view.rules.ts`   | The account view from stored facts, and whether a Customer was just synced (BIL-22, BIL-99, BIL-102 to BIL-104, BIL-108 to BIL-110)                                                             | Reading those facts (`membership/membership.service.ts`)                                           |
| `membership/sweep.rules.ts`             | The bound on one sweep's items (BIL-35), and which answers of an item mean that it failed (BIL-118 to BIL-120)                                                                                  | The phases of a sweep (`membership/membership.service.ts`)                                         |
| `reconciling/reconcile.entry.ts`        | The `reconcile` command: settings, database, one sweep, exit status (BIL-25, BIL-123, BIL-124)                                                                                                  | The sweep itself (`membership/membership.service.ts`)                                              |

## Owned data

The columns are in [the table declarations](src/db/tables/billing.table.ts); the migrations are in [`@offscreen/db`](../../foundation/db/README.md).

| Data                               | Kept until                                            | Erased by                      | Statements                            |
| ---------------------------------- | ----------------------------------------------------- | ------------------------------ | ------------------------------------- |
| `billing_customer`                 | [Not settled](#open-questions) after account deletion | [Not settled](#open-questions) | BIL-3, BIL-29, BIL-30, BIL-43         |
| `billing_operation`                | [Not settled](#open-questions) after account deletion | [Not settled](#open-questions) | BIL-7, BIL-29, BIL-32, BIL-45, BIL-55 |
| `billing_event`                    | [Not settled](#open-questions)                        | [Not settled](#open-questions) | BIL-29, BIL-30, BIL-79                |
| `billing_subscription`             | [Not settled](#open-questions) after account deletion | [Not settled](#open-questions) | BIL-16, BIL-30, BIL-128               |
| `billing_invoice`                  | [Not settled](#open-questions) after account deletion | [Not settled](#open-questions) | BIL-19, BIL-30, BIL-128               |
| The sequence `billing_sync_ticket` | It is a counter and holds no record                   | Nothing                        | BIL-18                                |

- **BIL-29** Billing is the authority for the Customer mapping, its operations and its stored events. (inspection)
- **BIL-128** Subscription and invoice rows are a projection of Stripe's and are rebuilt from Stripe by BIL-23 and BIL-24. (inspection)
- **BIL-30** Every row of a Customer, a subscription, an invoice or an event has `livemode` false, enforced by the schema.
- **BIL-31** No row holds card or payment-method details, an email, a name, an address or an event payload. (inspection)

## Invariants

- **BIL-32** An operation's idempotency key is committed before its first request. (inspection)
- **BIL-129** An operation's idempotency key never changes. (inspection)
- **BIL-33** No Stripe call runs inside a database transaction. (inspection)
- **BIL-34** Billing writes only its own tables.
- **BIL-130** Billing depends on neither Usage nor Entitlements, so no payment changes a limit, a meter or a feature.

## Bounds

- **BIL-35** **Limit:** `reconcileBilling` takes a whole `limit` from 1 to 500.
- **BIL-131** When `reconcileBilling` is called without a limit, it uses 25.
- **BIL-132** If the limit is outside BIL-35, `reconcileBilling` throws a `RangeError` before any work.
- **BIL-41** **Limit:** the client of `createStripeClient` retries a request at most 2 times over the network.
- **BIL-42** **Limit:** the client of `createStripeClient` waits at most 20 seconds for an answer.
- **BIL-54** **Limit:** a Checkout Session expires one hour after its operation was created.
- **BIL-63** **Limit:** a pending `checkout` operation is sent again for 25 minutes after its creation, while its expiry is still at least 30 minutes ahead, as Stripe requires.
- **BIL-133** **Limit:** an event is attempted at most 10 times.

| Policy value                                          | Value      | Serves          |
| ----------------------------------------------------- | ---------- | --------------- |
| Replay of a pending `customer` operation              | 23 hours   | BIL-4, BIL-46   |
| Trust in a Customer search that found nothing         | 5 minutes  | BIL-48, BIL-49  |
| Replay of a pending `checkout` operation              | 25 minutes | BIL-63, BIL-64  |
| Lifetime of a Checkout Session                        | 1 hour     | BIL-54          |
| Margin before expiry in which a session is read again | 1 minute   | BIL-9, BIL-58   |
| Time a claim on an event holds                        | 1 minute   | BIL-14          |
| Age at which a sweep takes an unprocessed event       | 1 minute   | BIL-114         |
| Attempts of an event                                  | 10         | BIL-88, BIL-133 |
| Quiet period after a Customer was synced              | 10 seconds | BIL-108         |

## Best effort

- **BIL-97** A projection is guaranteed only to converge to Stripe's state at the next sync of its Customer (BIL-23, BIL-24), because two reads can reach Stripe in the other order. (analysis)
- **BIL-111** If a sync during `refreshAccount` fails, at Stripe or in the database, the failure's code is logged as a warning.
- **BIL-112** If a sync during `refreshAccount` fails, at Stripe or in the database, the view is returned from the projection as it stands.

## Concerns

| Concern                   | Answer                                                                                                               |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Authorization             | BIL-10, BIL-17, BIL-21, BIL-95; the caller has established the account ([API-76](../../../apps/api/REQUIREMENTS.md)) |
| Untrusted input           | BIL-11, BIL-12, BIL-78, BIL-132                                                                                      |
| Secrets and personal data | BIL-31, BIL-40, BIL-44, BIL-79, BIL-87                                                                               |
| Concurrent calls          | BIL-3, BIL-7, BIL-14, BIL-18, BIL-83                                                                                 |
| Repetition and retry      | BIL-4, BIL-8, BIL-58, BIL-59, BIL-80, BIL-83                                                                         |
| A dependency fails        | BIL-8, BIL-60 to BIL-62, BIL-66, BIL-67, BIL-74, BIL-75, BIL-86, BIL-111, BIL-112, BIL-121                           |
| Atomicity                 | BIL-13, BIL-32, BIL-33, BIL-45, BIL-55                                                                               |
| Retention and erasure     | [Open question](#open-questions)                                                                                     |
| Telemetry                 | BIL-87, BIL-88, BIL-111, BIL-117                                                                                     |
| Paid or external calls    | BIL-6, BIL-7, BIL-32, BIL-37, BIL-57, BIL-59                                                                         |

## Not required

- Plan changes, credit purchases, metered billing, tax, refunds and disputes ([membership and payments](../../../docs/product/policies/membership-and-payments.md#not-required)).
- Granting credits or features from a subscription: later increments, through explicit handoffs to [Usage](../usage/REQUIREMENTS.md) and [Entitlements](../entitlements/REQUIREMENTS.md).
- A clock of its own: the release definition runs `reconcile` periodically ([WL-22](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)).

## Open questions

- **Needs clarification:** how long Billing's rows and the Stripe Customer are kept after an account is deleted, how long events are kept, and what erases them. Decides: the owner, with account deletion in [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md). Waits: the retention of every table.
