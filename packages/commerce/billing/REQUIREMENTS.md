# packages/commerce/billing requirements

- **ID prefix:** `BIL`
- **Kind:** server package
- **Owns:** the mapping of accounts to Stripe Customers, Checkout and Customer Portal sessions, the operations and idempotency keys of Stripe mutations, verified Stripe events, and the local projection of subscriptions and invoices.
- **Does not own:** the offer and its Price ([Pricing](../pricing/REQUIREMENTS.md)), features ([Entitlements](../entitlements/REQUIREMENTS.md)), allowances, limits and supplier expense ([Usage](../usage/REQUIREMENTS.md)), sessions ([AuthN](../../platform/authn/README.md)), the HTTP routes ([API](../../../apps/api/REQUIREMENTS.md)), the guarantees across packages ([customer payments](../../../docs/system/financial-integrity.md#required-behavior)).

## Purpose

Billing lets an account start and manage the [monthly membership](../../../docs/product/policies/membership-and-payments.md) through Stripe-hosted pages, and keeps an account's membership as Stripe says it is.
Stripe is the authority for customers, subscriptions and invoices; Billing is the authority for which account a customer belongs to and for its own operations and events.
Consumers: `apps/api` (the account's routes, the webhook and the settings), `@offscreen/billing-web` (`./schemas`), `tools/db-migrations` (`./db`), and the billing repair of the release definition, which runs the `reconcile` command.

## Promises

- **BIL-P1** **Never charged twice.** However often a membership is started, clicked, repeated or picked up again after a lost answer, an account gets at most one, and pays for it once.
  For: [never charged twice](../../../docs/product/policies/membership-and-payments.md#invariants), [customer payments](../../../docs/system/financial-integrity.md#required-behavior).
- **BIL-P2** **Only Stripe says who is a member.** An account becomes a member, and stops being one, only on Stripe's own word about its membership; coming back from a payment page, or a forged, old or late message, proves nothing.
  For: [only the payment service says it is paid](../../../docs/product/policies/membership-and-payments.md#invariants), [customer payments](../../../docs/system/financial-integrity.md#required-behavior).
- **BIL-P3** **Only your own.** People see, start and manage only their own membership, and nothing they send chooses whose it is or what it costs.
  For: [only your own](../../../docs/product/policies/membership-and-payments.md#invariants), [customer payments](../../../docs/system/financial-integrity.md#required-behavior).
- **BIL-P4** **Nothing Stripe tells us is lost.** Each message is stored before it is confirmed and worked off once however often it comes; one that failed, one that never came and a request left without an answer are made good later, without anybody asking.
  For: [customer payments](../../../docs/system/financial-integrity.md#required-behavior), [admitted work survives](../../../docs/system/durability-and-recovery.md#required-behavior), [the webhook](../../../apps/api/REQUIREMENTS.md) (API-70, API-71), [the billing repair](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior) (WL-22, WL-23).
- **BIL-P5** **Paying and managing always has a way on.** A person can start a membership, continue an unfinished checkout, start afresh when one has failed or run out, and manage what they have, on Stripe's own pages, and comes back to the membership page.
  For: [paying and managing](../../../docs/product/policies/membership-and-payments.md#paying-and-managing), [membership page](../../../docs/product/experience/membership.md#required-behavior).
- **BIL-P6** **The membership page can always say where things stand.** It can tell not a member, checkout in progress, active, ending, needing attention and ended apart, can have Stripe asked again after a visit to its pages, and still shows the last known state when Stripe does not answer.
  For: [membership page](../../../docs/product/experience/membership.md#required-behavior), [Billing web](../../web/billing/REQUIREMENTS.md).
- **BIL-P7** **No payment details and nothing private.** Billing keeps no card details and no email, name or address of a payer, and no record, message or log shows a secret key or a private text.
  For: [no payment details and no private content](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials), [paying and managing](../../../docs/product/policies/membership-and-payments.md#paying-and-managing).
- **BIL-P8** **Off, or in test mode.** Payments work only where they are set up completely, and then only with test money until the owner allows real payments; a half-finished or wrong setup is refused at the start, with the name of what is wrong.
  For: [test mode](../../../docs/product/policies/membership-and-payments.md#test-mode), [unavailable](../../../docs/product/experience/membership.md#required-behavior), [API settings](../../../apps/api/REQUIREMENTS.md) (API-75), [development settings](../../../infra/development/REQUIREMENTS.md) (DEV-28).
- **BIL-P9** **A clear answer from bounded work.** Every request ends as done, as refused with a reason, or as unknown and safe to ask again; what was refused is not tried again by itself, and no request or repair waits or works without end.
  For: [unknown outcomes and retries](../../../docs/system/durability-and-recovery.md#required-behavior), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [the billing routes](../../../apps/api/REQUIREMENTS.md) (API-76).
- **BIL-P10** **Payments change nothing else.** No payment raises a spending limit, counts as spending or grants a feature.
  For: [payments are not spending](../../../docs/product/policies/membership-and-payments.md#invariants), [what a membership gives](../../../docs/product/policies/membership-and-payments.md#what-a-membership-gives), [customer payments](../../../docs/system/financial-integrity.md#required-behavior).
- **BIL-P11** **An operator can see what went wrong.** The repair says truthfully what it did and what failed, and trouble that repeating does not cure is given up after a fixed number of tries and left on record with its cause.
  For: [status tells the truth](../../../docs/system/observability-and-operability.md#operator-control), [bounded retries](../../../docs/system/durability-and-recovery.md#bounds), [the billing repair](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior) (WL-22).
- **BIL-P12** **Each user of Billing gets its own small part.** The API, the membership page and the database migrations each take exactly what is made for them, and nothing of the server reaches the browser.
  For: [API](../../../apps/api/REQUIREMENTS.md) (API-76, API-77), [Billing web](../../web/billing/REQUIREMENTS.md), [migrations](../../../tools/db-migrations/README.md), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials).

## Interface

### Offers

| Name                                                          | Kind                | Statements                                                                               |
| ------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------- |
| `findBillingConfig`                                           | function            | BIL-1, BIL-36 to BIL-40                                                                  |
| `createStripeClient`                                          | function            | BIL-2, BIL-41, BIL-42                                                                    |
| `createBillingServices`                                       | function            | BIL-26, BIL-125                                                                          |
| `checkout.startCheckout`                                      | method              | BIL-5 to BIL-9, BIL-50 to BIL-71, BIL-134 to BIL-138, BIL-141, BIL-142, BIL-146, BIL-148 |
| `checkout.openPortal`                                         | method              | BIL-10, BIL-72 to BIL-76                                                                 |
| `stripeEvents.receiveEvent`                                   | method              | BIL-11 to BIL-13, BIL-77 to BIL-80, BIL-147                                              |
| `stripeEvents.processEvent`                                   | method              | BIL-14, BIL-15, BIL-20, BIL-81 to BIL-92, BIL-139                                        |
| `membership.readBilling`                                      | method              | BIL-21, BIL-22, BIL-98 to BIL-105, BIL-143, BIL-144                                      |
| `membership.refreshAccount`                                   | method              | BIL-23, BIL-106 to BIL-112                                                               |
| `BillingConfig`, `BillingServices`                            | types               | BIL-1, BIL-125                                                                           |
| `CheckoutResult`, `PortalResult`                              | types               | BIL-5, BIL-6, BIL-10, BIL-60, BIL-67, BIL-73 to BIL-75                                   |
| `./db`: the five tables and `billingSyncTicket`               | tables and sequence | BIL-27                                                                                   |
| `./db`: `OperationRequest`                                    | type                | BIL-45, BIL-55                                                                           |
| `./schemas`: `billingViewSchema`, `BillingView`               | schema and type     | BIL-28, BIL-105                                                                          |
| The command `storyhand-billing-reconcile`, script `reconcile` | command             | BIL-24, BIL-25, BIL-113 to BIL-124, BIL-126                                              |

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

- **BIL-1** Where none of `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_MEMBERSHIP_PRICE_ID` is set, `findBillingConfig(env)` returns `undefined` ([secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials)). (for BIL-P8)
- **BIL-36** If only some of the three settings are set, `findBillingConfig` throws. (for BIL-P8)
- **BIL-37** If the secret key is not a test-mode key (`sk_test_` or `rk_test_`), `findBillingConfig` throws ([test mode](../../../docs/product/policies/membership-and-payments.md#test-mode)). (for BIL-P8)
- **BIL-38** If the webhook secret does not start with `whsec_`, `findBillingConfig` throws.
  Without it, every message of Stripe would be refused while payments look set up. (for BIL-P8)
- **BIL-39** If the Price ID is invalid ([PRC-3](../pricing/REQUIREMENTS.md)), `findBillingConfig` throws. (for BIL-P8)
- **BIL-40** An error of `findBillingConfig` names the setting and never its value. (for BIL-P7)
- **BIL-2** `createStripeClient(config)` returns the official Stripe SDK client with the API version `2026-12-16.endive` stated explicitly.
  Without it, a new version at Stripe could change what its answers mean. (for BIL-P2)

### Customers

- **BIL-3** An account has at most one Stripe Customer ([only your own](../../../docs/product/policies/membership-and-payments.md#invariants)).
  Without it, a membership under a second Customer would not be found, and could be paid for again. (for BIL-P1)
- **BIL-43** A Stripe Customer belongs to at most one account. (for BIL-P3)
- **BIL-44** A Customer that Billing creates carries the metadata `storyhand_user_id` and no other personal data.
  Without the account in it, a Customer whose creation got no answer could not be found again. (for BIL-P1, BIL-P7)
- **BIL-45** Before Billing sends the create of a Customer, it commits a `customer` operation that holds the idempotency key and the exact request.
  Without it, a crash after the send would leave nothing to repeat, and a second Customer would be made. (for BIL-P1)
- **BIL-4** When a pending `customer` operation is retried within 23 hours of its creation, Billing sends the committed request again with the committed key. (for BIL-P1)
- **BIL-46** If 23 hours have passed, or Stripe has answered the operation with a server error (`api_error`), Billing searches Stripe for a Customer whose `storyhand_user_id` is the account, and does not send the request again.
  Stripe saves such an answer under the key and would replay it unchanged. (for BIL-P1)
- **BIL-47** When the search finds the account's Customer, that Customer is mapped to the account. (for BIL-P1)
- **BIL-134** If the Customer that Stripe answers with is a live-mode one, it is not mapped, its operation is marked `failed`, and `startCheckout` returns `failed` with `livemode_refused`. (for BIL-P8)
- **BIL-48** If the search finds none within 5 minutes of the operation's last attempt, the operation stays pending, because Stripe's search index may lag. (for BIL-P1)
- **BIL-49** If the search finds none later than that, the operation is abandoned.
  Without it, the account could never start a membership. (for BIL-P5)
- **BIL-142** If the search itself fails, the operation stays pending and keeps the server error of BIL-46, so that the request is not sent again; the failure is answered as BIL-60 and BIL-67 say. (for BIL-P1)
- **BIL-50** After a `customer` operation is abandoned or `failed`, only a call that needs a Customer (`startCheckout`) starts a new one; refreshing and reconciling never start one.
  Without it, every sweep would send again what Stripe has refused. (for BIL-P9)
- **BIL-141** If the Customer that Stripe answers with is mapped to another account, it is not used, its operation is marked `failed`, and `startCheckout` returns `failed` with `customer_of_another_account`. (for BIL-P3)
- **BIL-135** While the operation waits for the search index (BIL-48), `startCheckout` returns `retry_later`. (for BIL-P9)

### Starting a checkout

- **BIL-5** When `checkout.startCheckout` has a Checkout Session for the account, it returns `redirect` with the URL of that Stripe-hosted session. (for BIL-P5)
- **BIL-51** The session is in `subscription` mode, for the account's Customer and one unit of the membership offer's Price. (for BIL-P3, BIL-P5)
- **BIL-52** The session gives its subscription the account as `storyhand_user_id` in the subscription's metadata.
  Without it, a subscription placed under the wrong Customer would not be noticed (BIL-95). (for BIL-P3)
- **BIL-148** The session carries the account in `client_reference_id`, and as `storyhand_user_id` in its own metadata. (no reason found)
- **BIL-53** The session returns to the configured return URL, with `?checkout=returned` on success and `?checkout=cancelled` on cancel. (for BIL-P5)
- **BIL-55** Before Billing sends the create of a Checkout Session, it commits a `checkout` operation that holds the idempotency key and the exact request. (for BIL-P1)
- **BIL-6** While the account has a subscription that has not ended, `startCheckout` returns `already_subscribed` and creates no session ([never charged twice](../../../docs/product/policies/membership-and-payments.md#invariants)). (for BIL-P1)
- **BIL-56** A subscription has ended when its status is `canceled` or `incomplete_expired`, and with no other status.
  Without it, a membership whose payment failed could be bought a second time. (for BIL-P1)
- **BIL-57** Before `startCheckout` creates a new Checkout Session, it lists the Customer's subscriptions from Stripe and syncs them (BIL-16).
  A subscription whose events have not arrived yet therefore refuses too. (for BIL-P1)
- **BIL-7** An account has at most one `checkout` operation that is `pending` or `open`, however many calls meet. (for BIL-P1)
- **BIL-58** While the operation is open and more than one minute from its expiry, `startCheckout` returns its URL and creates no second Checkout Session. (for BIL-P1, BIL-P5)
- **BIL-59** While the operation is pending and may still be sent again (BIL-63), `startCheckout` sends its committed request again with its key, and creates no second Checkout Session. (for BIL-P1)
- **BIL-65** When the account's last `checkout` operation is `failed`, `abandoned` or `expired`, `startCheckout` starts a new one, unless BIL-6 refuses it. (for BIL-P5)
- **BIL-136** If three operations in a row settle within one call of `startCheckout` without a session, it returns `retry_later` and starts no further one. (for BIL-P9)

### When Stripe fails

- **BIL-8** If the outcome of the create of a Customer or a Checkout Session is unknown, its operation stays pending for a replay with the same key, except as BIL-62 says. (for BIL-P1)
- **BIL-60** If the outcome of a Stripe call of `startCheckout` is unknown, `startCheckout` returns `retry_later`. (for BIL-P9)
- **BIL-61** The outcome of a Stripe call is unknown after a connection error, a timeout, a `5xx`, a `429` or a `409`.
  Without it, a lost answer would count as a refusal, and a new request would be sent beside the first. (for BIL-P1)
- **BIL-62** If Stripe answers the create of a Checkout Session with a server error (`api_error`), its operation is abandoned at once.
  Stripe would replay that answer under the key, and the session, if any, was never handed out. (for BIL-P5)
- **BIL-64** When a `checkout` operation is still pending 25 minutes after its creation, it is abandoned and not sent again.
  Without it, a request that never gets an answer would keep the account from starting again. (for BIL-P5)
- **BIL-66** If Stripe answers the create of a Customer or a Checkout Session with any other error, its operation is marked `failed`.
  Without it, the refused request would be sent again in place of a new one. (for BIL-P5)
- **BIL-67** If Stripe answers a call of `startCheckout` with any other error, `startCheckout` returns `failed` with Stripe's error code. (for BIL-P9)
- **BIL-137** If a new session is a live-mode one, belongs to another Customer or has no URL, its operation is marked `failed` and `startCheckout` returns `failed` with `unexpected_session`. (for BIL-P3, BIL-P8)

### When a checkout reaches its expiry

- **BIL-9** When an open `checkout` operation is past its expiry or at most one minute from it, `startCheckout` reads its session from Stripe before it returns a URL or starts another operation.
  Without it, a person who has just paid could start a second checkout, or be sent to a page that has run out. (for BIL-P1, BIL-P5)
- **BIL-68** When the session read is `complete`, the operation is marked `succeeded`.
  Without it, an account whose membership has ended would still be answered `already_subscribed`. (for BIL-P5)
- **BIL-146** When the session read is `complete`, its subscription is synced (BIL-16).
  Without it, a payment whose messages were lost would not show. (for BIL-P4)
- **BIL-69** When the session read is `complete`, `startCheckout` returns `already_subscribed`. (for BIL-P1)
- **BIL-70** When the session read is `expired`, the operation is marked `expired`. (for BIL-P5)
- **BIL-138** If Stripe no longer has the session (`resource_missing`), the operation is marked `expired`; BIL-57 still finds a subscription that was paid for. (for BIL-P5)
- **BIL-71** When the session read is still `open`, `startCheckout` returns its URL. (for BIL-P1, BIL-P5)

### The Customer Portal

- **BIL-10** `checkout.openPortal` returns `redirect` with the URL of a Stripe-hosted Customer Portal session for the account's own Customer. (for BIL-P3, BIL-P5)
- **BIL-72** The portal session returns to the configured return URL with `?checkout=returned`.
  The visit may have changed the membership, and the page then asks for its state ([membership page](../../../docs/product/experience/membership.md#required-behavior)). (for BIL-P5, BIL-P6)
- **BIL-73** If the account has no Customer, `openPortal` returns `no_customer` and sends nothing. (for BIL-P9)
- **BIL-74** If the outcome of the create of a portal session is unknown (BIL-61), `openPortal` returns `retry_later`. (for BIL-P9)
- **BIL-75** If Stripe answers the create of a portal session with any other error, `openPortal` returns `failed` with Stripe's error code. (for BIL-P9)
- **BIL-76** `openPortal` stores nothing. (no reason found)

### Receiving events

- **BIL-11** `stripeEvents.receiveEvent(rawBody, signature)` verifies the `Stripe-Signature` header over the exact raw bytes with the webhook secret ([customer payments](../../../docs/system/financial-integrity.md#required-behavior)). (for BIL-P2)
- **BIL-77** A signature is accepted within Stripe's default tolerance of its time.
  Without it, a genuine message that arrives a moment late would be refused. (for BIL-P4)
- **BIL-78** If the signature is missing, invalid or expired, `receiveEvent` returns `refused` with `invalid_signature` and writes nothing. (for BIL-P2)
- **BIL-12** If a verified event's `livemode` is true, `receiveEvent` returns `refused` with `livemode_refused` and writes nothing. (for BIL-P8)
- **BIL-13** When a verified test-mode event arrives, its record is committed before `receiveEvent` returns `accepted`. (for BIL-P4)
- **BIL-79** An event's record is identified by the event's id and holds its type and the id of its object, never its payload. (for BIL-P4, BIL-P7)
- **BIL-147** An event's record holds the time at which Stripe created the event. (no reason found)
- **BIL-80** When a stored event is delivered again, `receiveEvent` returns `accepted` with `duplicate: true` and changes nothing. (for BIL-P4)

### Processing events

- **BIL-14** `stripeEvents.processEvent(eventId)` claims a stored, unprocessed event only when no other processor claimed it in the last minute.
  Without the end of the claim, an event whose process died would never be taken again. (for BIL-P4)
- **BIL-81** When an event is claimed, `processEvent` reads the event's object from Stripe by its id and applies what Stripe holds then (BIL-16 to BIL-20). (for BIL-P2)
- **BIL-82** When an event is applied, it is marked processed with its outcome. (for BIL-P4, BIL-P11)
- **BIL-83** If the event is already processed or claimed, `processEvent` changes nothing and returns `skipped`. (for BIL-P4)
- **BIL-84** If Stripe no longer has the object (`resource_missing`), the event is marked processed with the outcome `gone`.
  Without it, an object that is rightly gone would be reported as a failure. (for BIL-P11)
- **BIL-85** Each claim counts as one attempt, also when its process dies.
  Without it, an event that kills its process would be tried for ever. (for BIL-P11)
- **BIL-86** If processing fails in any other way before the tenth attempt, the claim is released and the event stays unprocessed. (for BIL-P4)
- **BIL-87** A failed attempt records Stripe's error code or the error's name, never its message. (for BIL-P7, BIL-P11)
- **BIL-88** If the tenth attempt fails, the event is marked processed with the outcome `failed`, for an operator to inspect, and `processEvent` returns that outcome. (for BIL-P11)
- **BIL-89** When an event is claimed after ten attempts, whose processes died, it is marked processed with the outcome `failed` and is not attempted again. (for BIL-P11)
- **BIL-15** The event types that are applied are `checkout.session.completed`, `checkout.session.expired`, every `customer.subscription.*` and every `invoice.*`. (for BIL-P4)
- **BIL-90** When an event of any other type is processed, it is marked processed with the outcome `ignored`.
  Without it, a message that needs no work would be tried again and reported as a failure. (for BIL-P11)
- **BIL-139** If an event's object has no id, the event is marked processed with the outcome `ignored`.
  Without it, a message that needs no work would be tried again and reported as a failure. (for BIL-P11)
- **BIL-20** When `checkout.session.completed` is processed, the `checkout` operation in flight for the session is marked `succeeded`.
  Without it, a person whose membership ends soon after would be sent back to the finished checkout. (for BIL-P5)
- **BIL-91** When `checkout.session.completed` is processed, the session's subscription is synced.
  Without it, a payment whose other messages were lost would show only after the repair. (for BIL-P4)
- **BIL-92** When `checkout.session.expired` is processed, the `checkout` operation in flight for the session is marked `expired`.
  Without it, a checkout that Stripe ended early would still be offered. (for BIL-P5)

### The projection

- **BIL-16** When a subscription is synced, it is read from Stripe, and its status, Price, offer, current period end, whether it ends with that period and when it ended are projected ([only the payment service says it is paid](../../../docs/product/policies/membership-and-payments.md#invariants)). (for BIL-P2, BIL-P6)
- **BIL-145** When a subscription is synced, its latest invoice is read and projected with it. (no reason found)
- **BIL-93** A subscription's offer is the membership offer when its Price is the offer's, and none otherwise.
  Without it, paying for something else at Stripe would make a member. (for BIL-P2)
- **BIL-94** A subscription ends with its period when Stripe says `cancel_at_period_end`, or gives a `cancel_at` no later than the period's end.
  That is how a cancellation in the Customer Portal arrives. (for BIL-P6)
- **BIL-17** If the Customer of a subscription or an invoice is not mapped to an account, the object is not projected, with the outcome `unmapped_customer`. (for BIL-P3)
- **BIL-95** If the `storyhand_user_id` metadata of a subscription or an invoice names an account other than the Customer's, the object is not projected, with the outcome `owner_mismatch`. (for BIL-P3)
- **BIL-96** If an object is a live-mode one, it is not projected, with the outcome `livemode_refused`. (for BIL-P8)
- **BIL-19** An invoice's projection holds its subscription, account, status, currency, and the amounts due and paid in the currency's minor unit. (no reason found)
- **BIL-140** When an invoice is synced on its own, its subscription is synced after it.
  Without it, a renewal whose other messages were lost would show only after the repair. (for BIL-P4)
- **BIL-18** A sync never overwrites the projection of a subscription or an invoice that a later-started sync wrote, whatever order events, refreshes and reconciliation run in. (for BIL-P2)

### Reading the membership

- **BIL-21** `membership.readBilling(userId)` returns the account's own view, and nothing of another account. (for BIL-P3)
- **BIL-98** `readBilling` answers from the stored records alone, without calling Stripe.
  Without it, the page could not be shown while Stripe is down. (for BIL-P6)
- **BIL-99** The view shows the account's membership (BIL-22), its current subscription's status, period end and whether it ends with that period. (for BIL-P6)
- **BIL-143** The view shows the status of the current subscription's latest invoice. (no reason found)
- **BIL-144** The view says that the mode is `test`.
  Without it, the page could not say that no real money moves. (for BIL-P8)
- **BIL-100** While the account has subscriptions that have not ended, its current subscription is the one of them with the latest period end.
  Without it, an account with two would be shown one of them now and the other later. (for BIL-P6)
- **BIL-101** When all of the account's subscriptions have ended, its current subscription is the one that ended last, whatever order they were synced in. (for BIL-P6)
- **BIL-102** The view says that a checkout is in progress while the account may subscribe (BIL-103) and has a `checkout` operation that is pending, or open and before its expiry. (for BIL-P6)
- **BIL-103** The view says that the account may subscribe exactly when it has no subscription that has not ended (BIL-56). (for BIL-P6)
- **BIL-104** The view says that the account may manage its membership exactly when it has a Customer. (for BIL-P6)
- **BIL-105** Every view matches `billingViewSchema`.
  Without it, the page would refuse the answer and show nothing. (for BIL-P6)
- **BIL-22** An account is a `member` while it has a subscription of the membership offer whose status is `active` or `trialing`; otherwise it is `not_member`. (for BIL-P2)

### Refreshing an account

- **BIL-23** `membership.refreshAccount(userId)` lists the subscriptions of the account's Customer from Stripe, syncs each, and returns the view of BIL-21 ([unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior)). (for BIL-P6)
- **BIL-106** When `refreshAccount` has synced the subscriptions, it resolves the account's `checkout` operation that is pending or has reached its expiry, as `startCheckout` does (BIL-59, BIL-62, BIL-64, BIL-66, BIL-9, BIL-68, BIL-70, BIL-146).
  Without it, a request without an answer would show as a checkout in progress until the next repair. (for BIL-P6)
- **BIL-107** If the account has no Customer, `refreshAccount` returns its view without calling Stripe. (for BIL-P6)
- **BIL-108** While the account's Customer was synced in the last 10 seconds, `refreshAccount` returns its view without calling Stripe.
  Without it, one person who reloads the page could use up the requests that Stripe allows for everybody. (for BIL-P9)
- **BIL-109** A sync from before the account's open checkout opened does not count for BIL-108, because the payment may have come since. (for BIL-P6)
- **BIL-110** A pending checkout does not lift BIL-108, because it was never shown to anyone. (for BIL-P9)

### Reconciling

- **BIL-24** `reconcileBilling(limit)` runs one sweep that takes at most `limit` items of each of four kinds: pending operations, stored events, open checkouts and Customers. (for BIL-P4, BIL-P9)
- **BIL-113** A sweep takes pending operations and replays or resolves each (BIL-4, BIL-46 to BIL-49, BIL-59, BIL-64). (for BIL-P4)
- **BIL-114** A sweep takes stored events that are unprocessed for at least one minute, least recently attempted first, and processes each (BIL-14).
  Without the order, events that keep failing would keep the others waiting. (for BIL-P4)
- **BIL-115** A sweep takes open `checkout` operations past their expiry and checks each with Stripe (BIL-68, BIL-70, BIL-146). (for BIL-P4)
- **BIL-116** A sweep takes the Customers least recently synced and syncs the subscriptions of each (BIL-23). (for BIL-P4)
- **BIL-117** `reconcileBilling` returns, for each kind, how many items it took and the code of each that failed. (for BIL-P11)
- **BIL-118** The code of a failed item is the error's code (BIL-87), or `retry_later` when Stripe gave no final answer. (for BIL-P11)
- **BIL-119** When a sweep gives an event up (BIL-88, BIL-89), the item's code is `event_given_up`, in place of the error's code. (for BIL-P11)
- **BIL-120** An operation that still waits for Stripe's search index (BIL-48) has not failed. (for BIL-P11)
- **BIL-121** If an item fails, the sweep goes on with the others. (for BIL-P4)
- **BIL-122** An item that failed and is still due is taken again by a later sweep. (for BIL-P4)
- **BIL-25** The command `storyhand-billing-reconcile` reads the database and billing settings from the environment, runs one sweep and prints what it returned (BIL-117). (for BIL-P4, BIL-P11)
- **BIL-123** When the sweep ran and no item failed, the command exits with status 0. (for BIL-P11)
- **BIL-124** If billing is not configured, the sweep could not run or an item failed, the command exits with status 1. (for BIL-P11)

### Public surface

- **BIL-26** `@offscreen/billing` exports at runtime exactly `createBillingServices`, `createStripeClient` and `findBillingConfig`. (for BIL-P12)
- **BIL-125** The type of what `createBillingServices({ db, stripe, config, logger })` returns offers exactly `checkout` (`startCheckout`, `openPortal`), `stripeEvents` (`receiveEvent`, `processEvent`) and `membership` (`readBilling`, `refreshAccount`). (for BIL-P12)
- **BIL-126** The sweep of BIL-24 is offered only through the `reconcile` command, the package's one `bin`.
  Without the command, the release would have no repair to run. (for BIL-P4, BIL-P12)
- **BIL-27** `@offscreen/billing/db` exports at runtime exactly `billingCustomer`, `billingEvent`, `billingInvoice`, `billingOperation`, `billingSubscription` and the sequence `billingSyncTicket`. (for BIL-P12)
- **BIL-28** `@offscreen/billing/schemas` exports at runtime exactly `billingViewSchema`. (for BIL-P12)
- **BIL-127** `@offscreen/billing/schemas` imports only Zod. (for BIL-P12)

## Services

A statement no row names holds for the package as a whole.

| Service              | Responsible for                                                                    | Statements                                                                                | May call                                                     | Not its job               |
| -------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------- |
| `ProjectionService`  | Keeping our copy of subscriptions and invoices the way Stripe has them             | BIL-16 to BIL-19, BIL-93 to BIL-97, BIL-140, BIL-145                                      | none                                                         | Deciding when to sync     |
| `CheckoutService`    | Sending an account to Stripe's checkout and customer portal without charging twice | BIL-3 to BIL-10, BIL-43 to BIL-76, BIL-134 to BIL-138, BIL-141, BIL-142, BIL-146, BIL-148 | `ProjectionService`                                          | Webhooks                  |
| `StripeEventService` | Receiving each webhook, storing it once and applying it                            | BIL-11 to BIL-15, BIL-20, BIL-77 to BIL-92, BIL-139, BIL-147                              | `ProjectionService`, `CheckoutService`                       | Showing the membership    |
| `MembershipService`  | What the account sees, and catching up on missed events                            | BIL-21 to BIL-25, BIL-98 to BIL-124, BIL-143, BIL-144                                     | `ProjectionService`, `CheckoutService`, `StripeEventService` | Starting a first checkout |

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

| File                                    | Its job                                                                                                                                                                       | Must not hold                                                                                      |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `index.ts`                              | The root entry: the named exports of BIL-26                                                                                                                                   | Construction (`billing.module.ts`)                                                                 |
| `billing.module.ts`                     | Creates the services and their repositories and the Stripe SDK client with its stated API version and retry bounds (BIL-2, BIL-41, BIL-42, BIL-125)                           | Any call or decision (the services)                                                                |
| `configuration/billing-config.rules.ts` | Reads and refuses the three settings, test-mode keys only (BIL-1, BIL-36 to BIL-40)                                                                                           | Which Price is the offer (`@offscreen/pricing`)                                                    |
| `db/tables/billing.table.ts`            | The `db` entry: the five tables, the ticket sequence and the shape of a stored request (BIL-27, BIL-30)                                                                       | Queries (the `*.repository.ts` files)                                                              |
| `schemas/billing-view.schema.ts`        | The `schemas` entry: the account view's runtime schema (BIL-28, BIL-105, BIL-127)                                                                                             | How the view is decided (`membership/membership-view.rules.ts`)                                    |
| `stripe/stripe.client.ts`               | Every call to Stripe with its parameters, and the check of a webhook's signature                                                                                              | What an answer means (the services and rules)                                                      |
| `stripe/stripe-error.rules.ts`          | What a failed Stripe call means: known or unknown outcome, saved server error, missing object, the code to record                                                             | What a failure does to an operation (`checkout/operation.rules.ts`)                                |
| `stripe/stripe-object.rules.ts`         | Reads the id of an expandable Stripe field                                                                                                                                    | What Billing keeps of an object (`projection/projection.rules.ts`)                                 |
| `projection/projection.service.ts`      | `ProjectionService`: reads subscriptions and invoices from Stripe and writes them under the ordering ticket                                                                   | When to sync (the other services)                                                                  |
| `projection/projection.repository.ts`   | The ticket, the subscription and invoice rows, and the Customer's owner and last sync                                                                                         | The Customer mapping's creation (`checkout/checkout.repository.ts`)                                |
| `projection/projection.rules.ts`        | Who an object is projected for, what Billing keeps of a subscription, whether it has ended and which one an account sees (BIL-17, BIL-56, BIL-93 to BIL-96, BIL-100, BIL-101) | Building the stored row (`projection/projection.mapper.ts`)                                        |
| `projection/projection.mapper.ts`       | A Stripe subscription or invoice as the row Billing writes, with its owner and ticket (BIL-18, BIL-19)                                                                        | Which facts of a subscription are kept (`projection/projection.rules.ts`)                          |
| `projection/projection.types.ts`        | The outcome of a sync and the ended and paid-up statuses                                                                                                                      | Stripe's own types                                                                                 |
| `checkout/checkout.service.ts`          | `CheckoutService`: the Customer, Checkout Sessions and the Portal, replaying each create with its committed key                                                               | SQL (`checkout/checkout.repository.ts`) and projection writes (`projection/projection.service.ts`) |
| `checkout/checkout.repository.ts`       | The Customer mapping, operation rows and the account lock (BIL-3, BIL-7, BIL-43)                                                                                              | Opening a transaction (`checkout/checkout.service.ts`)                                             |
| `checkout/checkout.rules.ts`            | A Checkout Session's request, its reuse, replay or end, and what a read one means (BIL-51 to BIL-54, BIL-58, BIL-59, BIL-64, BIL-68 to BIL-71, BIL-137, BIL-146, BIL-148)     | The Customer create's windows (`checkout/customer.rules.ts`)                                       |
| `checkout/customer.rules.ts`            | Whether a Customer create is replayed or searched for, how long "not found" is trusted, and which result is the account's (BIL-4, BIL-46 to BIL-49)                           | Checkout Session windows (`checkout/checkout.rules.ts`)                                            |
| `checkout/operation.rules.ts`           | The row a new operation starts as, and what a failed call does to it (BIL-8, BIL-62, BIL-66, BIL-129)                                                                         | Reading the clock or making ids (`checkout/checkout.service.ts`)                                   |
| `checkout/checkout.types.ts`            | The operation record and the results of checkout, portal and Customer calls                                                                                                   | Event results (`events/event.types.ts`)                                                            |
| `events/stripe-event.service.ts`        | `StripeEventService`: verifies, stores, claims and applies webhook events                                                                                                     | How a session settles its operation (`checkout/checkout.service.ts`)                               |
| `events/event.repository.ts`            | Event rows: insert once, claim, finish, release (BIL-13, BIL-14, BIL-80, BIL-86)                                                                                              | Which events apply (`events/event.rules.ts`)                                                       |
| `events/event.rules.ts`                 | Which object an event makes Billing read, and what an error on an attempt means (BIL-15, BIL-84, BIL-88, BIL-90, BIL-139)                                                     | Stripe error classification (`stripe/stripe-error.rules.ts`)                                       |
| `events/event.types.ts`                 | The results of receiving and processing an event                                                                                                                              | The stored row's type (`db/tables/billing.table.ts`)                                               |
| `membership/membership.service.ts`      | `MembershipService`: the account view, a refresh from Stripe and one bounded sweep                                                                                            | Settling an operation itself (`checkout/checkout.service.ts`)                                      |
| `membership/membership-view.rules.ts`   | The account view from stored facts, and whether a Customer was just synced (BIL-22, BIL-99, BIL-102 to BIL-104, BIL-108 to BIL-110, BIL-143, BIL-144)                         | Reading those facts (`membership/membership.service.ts`)                                           |
| `membership/sweep.rules.ts`             | The bound on one sweep's items (BIL-35), and which answers of an item mean that it failed (BIL-118 to BIL-120)                                                                | The phases of a sweep (`membership/membership.service.ts`)                                         |
| `reconciling/reconcile.entry.ts`        | The `reconcile` command: settings, database, one sweep, exit status (BIL-25, BIL-123, BIL-124)                                                                                | The sweep itself (`membership/membership.service.ts`)                                              |

## Owned data

The columns are in [the table declarations](src/db/tables/billing.table.ts); the migrations are in [`@offscreen/db`](../../foundation/db/README.md).

| Data                               | Kept until                                            | Erased by                      | Statements                       |
| ---------------------------------- | ----------------------------------------------------- | ------------------------------ | -------------------------------- |
| `billing_customer`                 | [Not settled](#open-questions) after account deletion | [Not settled](#open-questions) | BIL-3, BIL-29, BIL-30, BIL-43    |
| `billing_operation`                | [Not settled](#open-questions) after account deletion | [Not settled](#open-questions) | BIL-7, BIL-29, BIL-45, BIL-55    |
| `billing_event`                    | [Not settled](#open-questions)                        | [Not settled](#open-questions) | BIL-29, BIL-30, BIL-79, BIL-147  |
| `billing_subscription`             | [Not settled](#open-questions) after account deletion | [Not settled](#open-questions) | BIL-16, BIL-30, BIL-128          |
| `billing_invoice`                  | [Not settled](#open-questions) after account deletion | [Not settled](#open-questions) | BIL-19, BIL-30, BIL-128, BIL-145 |
| The sequence `billing_sync_ticket` | It is a counter and holds no record                   | Nothing                        | BIL-18                           |

- **BIL-29** Billing is the authority for the Customer mapping, its operations and its stored events. (inspection)
  Without it, nobody could say whose Customer it is or which request was sent. (for BIL-P1, BIL-P3)
- **BIL-128** Subscription and invoice rows are a projection of Stripe's and are rebuilt from Stripe by BIL-23 and BIL-24. (inspection) (for BIL-P2)
- **BIL-30** Every row of a Customer, a subscription, an invoice or an event has `livemode` false, enforced by the schema. (for BIL-P8)
- **BIL-31** No row holds card or payment-method details, an email, a name, an address or an event payload. (inspection) (for BIL-P7)

## Invariants

- **BIL-129** An operation's idempotency key never changes. (inspection) (for BIL-P1)
- **BIL-33** No Stripe call runs inside a database transaction. (inspection)
  Without it, a slow answer of Stripe would hold the database up for everybody. (for BIL-P9)
- **BIL-34** Billing writes only its own tables. (for BIL-P10)
- **BIL-130** Billing depends on neither Usage nor Entitlements, so no payment changes a limit, a meter or a feature. (for BIL-P10)

## Bounds

- **BIL-35** **Limit:** `reconcileBilling` takes a whole `limit` from 1 to 500. (for BIL-P9)
- **BIL-131** When `reconcileBilling` is called without a limit, it uses 25.
  Without it, the repair of the release, which names no limit, would have none. (for BIL-P9)
- **BIL-132** If the limit is outside BIL-35, `reconcileBilling` throws a `RangeError` before any work. (for BIL-P9)
- **BIL-41** **Limit:** the client of `createStripeClient` retries a request at most 2 times over the network. (for BIL-P9)
- **BIL-42** **Limit:** the client of `createStripeClient` waits at most 20 seconds for an answer. (for BIL-P9)
- **BIL-54** **Limit:** a Checkout Session expires one hour after its operation was created.
  Without it, a lost request could not be repeated for 25 minutes, because Stripe refuses a session that expires in less than 30. (for BIL-P5)
- **BIL-63** **Limit:** a pending `checkout` operation is sent again for 25 minutes after its creation, while its expiry is still at least 30 minutes ahead, as Stripe requires. (for BIL-P1, BIL-P5)

| Policy value                                          | Value      | Serves         |
| ----------------------------------------------------- | ---------- | -------------- |
| Replay of a pending `customer` operation              | 23 hours   | BIL-4, BIL-46  |
| Trust in a Customer search that found nothing         | 5 minutes  | BIL-48, BIL-49 |
| Replay of a pending `checkout` operation              | 25 minutes | BIL-63, BIL-64 |
| Lifetime of a Checkout Session                        | 1 hour     | BIL-54         |
| Margin before expiry in which a session is read again | 1 minute   | BIL-9, BIL-58  |
| Time a claim on an event holds                        | 1 minute   | BIL-14         |
| Age at which a sweep takes an unprocessed event       | 1 minute   | BIL-114        |
| Attempts of an event                                  | 10         | BIL-88, BIL-89 |
| Quiet period after a Customer was synced              | 10 seconds | BIL-108        |

## Best effort

- **BIL-97** A projection is guaranteed only to converge to Stripe's state at the next sync of its Customer (BIL-23, BIL-24), because two reads can reach Stripe in the other order. (analysis) (for BIL-P2)
- **BIL-111** If a sync during `refreshAccount` fails, at Stripe or in the database, the failure's code is logged as a warning. (for BIL-P11)
- **BIL-112** If a sync during `refreshAccount` fails, at Stripe or in the database, the view is returned from the projection as it stands. (for BIL-P6)

## Concerns

| Concern                   | Answer                                                                                                               |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Authorization             | BIL-10, BIL-17, BIL-21, BIL-95; the caller has established the account ([API-76](../../../apps/api/REQUIREMENTS.md)) |
| Untrusted input           | BIL-11, BIL-12, BIL-78, BIL-132                                                                                      |
| Secrets and personal data | BIL-31, BIL-40, BIL-44, BIL-79, BIL-87                                                                               |
| Concurrent calls          | BIL-3, BIL-7, BIL-14, BIL-18, BIL-83                                                                                 |
| Repetition and retry      | BIL-4, BIL-8, BIL-58, BIL-59, BIL-80, BIL-83                                                                         |
| A dependency fails        | BIL-8, BIL-60 to BIL-62, BIL-66, BIL-67, BIL-74, BIL-75, BIL-86, BIL-111, BIL-112, BIL-121                           |
| Atomicity                 | BIL-13, BIL-33, BIL-45, BIL-55                                                                                       |
| Retention and erasure     | [Open question](#open-questions)                                                                                     |
| Telemetry                 | BIL-87, BIL-88, BIL-111, BIL-117                                                                                     |
| Paid or external calls    | BIL-6, BIL-7, BIL-45, BIL-55, BIL-37, BIL-57, BIL-59                                                                 |

## Not required

- Plan changes, credit purchases, metered billing, tax, refunds and disputes ([membership and payments](../../../docs/product/policies/membership-and-payments.md#not-required)).
- Granting credits or features from a subscription: later increments, through explicit handoffs to [Usage](../usage/REQUIREMENTS.md) and [Entitlements](../entitlements/REQUIREMENTS.md).
- A clock of its own: the release definition runs `reconcile` periodically ([WL-22](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)).

## Open questions

- **Needs clarification:** how long Billing's rows and the Stripe Customer are kept after an account is deleted, how long events are kept, and what erases them. Decides: the owner, with account deletion in [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md). Waits: the retention of every table.
- **Needs clarification:** who reads the latest invoice? Billing keeps its status and amounts and shows them in the view, the membership page uses none of it, and the [product](../../../docs/product/experience/membership.md#not-required) leaves invoices to Stripe's page. The view also carries the offer, the day a membership ended and the invoice's amounts, which no statement names. Decides: the owner. Waits: BIL-19, BIL-143, BIL-145.
- **Needs clarification:** who reads the time at which Stripe created an event, and the account written on the Checkout Session itself? Both are recorded and nothing was found that uses them. Decides: the tech lead. Waits: BIL-147, BIL-148.
- **Needs clarification:** may opening the Customer Portal stay without a stored operation? The [system](../../../docs/system/financial-integrity.md#required-behavior) wants one for every request to Stripe whose outcome can be lost; BIL-76 stores nothing. Decides: the tech lead. Waits: BIL-76.
- **Needs clarification:** is a person who pays an earlier price still a member after the makers choose a new one? The [product](../../../docs/product/policies/membership-and-payments.md#what-a-membership-gives) says that whoever is paid up is a member. BIL-93 knows only the Price that is set now, so BIL-22 would call them no member while BIL-6 still refuses a new checkout. Decides: the owner. Waits: BIL-93, BIL-22.
- **Needs clarification:** who notices when an account has two memberships that have not ended, for example one made by hand at Stripe? BIL-6 prevents a second one from Storyhand; nothing reports or ends one that exists. Decides: the owner. Waits: BIL-P1.
- **Needs clarification:** who makes sure that Stripe's management page offers cancelling but no change of plan and no pause? The [product](../../../docs/product/policies/membership-and-payments.md#paying-and-managing) offers no change of plan; it is a setting made by hand at Stripe, and nothing checks it. Decides: the tech lead. Waits: BIL-P5.
- **Needs clarification:** where does an operator see events that were given up, or that belong to no account or to another one, and operations that stay pending? They stand only in the database; the repair's report names an event only in the run that gave it up. Decides: the owner. Waits: BIL-P11.
- **Needs clarification:** what does a person get who has paid, whose messages were all lost and whose membership then ended within the hour? BIL-58 sends them back to the finished checkout until it expires. Decides: the tech lead. Waits: BIL-58.
- **Needs clarification:** may the repair hold the webhook secret, which it never uses? The [system](../../../docs/system/security-boundaries.md#secrets-and-credentials) gives each process only the secrets of its own role; BIL-1 and BIL-36 take the three settings as one. Decides: the tech lead. Waits: BIL-36.
