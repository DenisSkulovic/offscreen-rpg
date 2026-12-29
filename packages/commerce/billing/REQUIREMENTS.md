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

- **BIL-P1** **Never charged twice.** However often a membership is started, clicked, repeated or picked up again after a lost answer, an account gets at most one, and pays at most once for each period.
  For: [never charged twice](../../../docs/product/policies/membership-and-payments.md#invariants), [customer payments](../../../docs/system/financial-integrity.md#required-behavior).
- **BIL-P2** **Only Stripe says who is a member.** An account becomes a member, and stops being one, only on Stripe's own word about its membership; coming back from a payment page, or a forged, old or late message, proves nothing.
  For: [only the payment service says it is paid](../../../docs/product/policies/membership-and-payments.md#invariants), [customer payments](../../../docs/system/financial-integrity.md#required-behavior), [the webhook](../../../apps/api/REQUIREMENTS.md) (API-70).
- **BIL-P3** **Only your own.** People see, start and manage only their own membership, and nothing they send chooses whose it is or what it costs.
  For: [only your own](../../../docs/product/policies/membership-and-payments.md#invariants), [customer payments](../../../docs/system/financial-integrity.md#required-behavior).
- **BIL-P4** **Nothing Stripe tells us is lost.** Each message is stored before it is confirmed and worked off once however often it comes; one that failed and one that never came are made good later, without anybody asking, and a request left without an answer when the account next asks.
  For: [customer payments](../../../docs/system/financial-integrity.md#required-behavior), [admitted work survives](../../../docs/system/durability-and-recovery.md#required-behavior), [the webhook](../../../apps/api/REQUIREMENTS.md) (API-71), [the billing repair](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior) (WL-22, WL-23).
- **BIL-P5** **Paying and managing always has a way on.** A person can start a membership, continue an unfinished checkout, start afresh when one has failed or run out, and manage what they have, on Stripe's own pages, and comes back to the membership page.
  For: [paying and managing](../../../docs/product/policies/membership-and-payments.md#paying-and-managing), [membership page](../../../docs/product/experience/membership.md#required-behavior).
- **BIL-P6** **The membership page can always say where things stand.** It can tell not a member, checkout in progress, active, ending, needing attention and ended apart, can have Stripe asked again after a visit to its pages, and, when Stripe does not answer, still shows the last known state and says that it could not be confirmed.
  For: [membership page](../../../docs/product/experience/membership.md#required-behavior), [Billing web](../../web/billing/REQUIREMENTS.md).
- **BIL-P7** **No payment details and nothing private.** Billing keeps no card details and no email, name or address of a payer, and no record, message or log shows a secret key or a private text.
  For: [no payment details and no private content](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials), [paying and managing](../../../docs/product/policies/membership-and-payments.md#paying-and-managing).
- **BIL-P8** **Off, or in test mode.** Payments work only where they are set up completely, and then only with test money, and people are told so, until the owner allows real payments. An incomplete, malformed or live-mode setup is refused at the start, with the name of the setting.
  For: [test mode](../../../docs/product/policies/membership-and-payments.md#test-mode), [unavailable](../../../docs/product/experience/membership.md#required-behavior), [API settings](../../../apps/api/REQUIREMENTS.md) (API-75), [customer payments](../../../docs/system/financial-integrity.md#required-behavior), [development settings](../../../infra/development/REQUIREMENTS.md) (DEV-28).
- **BIL-P9** **A clear answer from bounded work.** Every request ends as done, as refused with a reason, or as unknown and safe to ask again; what was refused is not tried again by itself, and no request or repair waits or works without end.
  For: [repeating with the same key](../../../docs/system/financial-integrity.md#required-behavior), [refusals are not retried](../../../docs/system/durability-and-recovery.md#required-behavior), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [the billing routes](../../../apps/api/REQUIREMENTS.md) (API-76).
- **BIL-P10** **Payments change nothing else.** No payment raises a spending limit, counts as spending or grants a feature.
  For: [payments are not spending](../../../docs/product/policies/membership-and-payments.md#invariants), [what a membership gives](../../../docs/product/policies/membership-and-payments.md#what-a-membership-gives), [customer payments](../../../docs/system/financial-integrity.md#required-behavior).
- **BIL-P11** **An operator can see what went wrong.** The repair says truthfully what it did and what failed, and a message of Stripe that repeating does not cure is given up after a fixed number of tries and left on record with its cause.
  For: [status tells the truth](../../../docs/system/observability-and-operability.md#operator-control), [bounded retries](../../../docs/system/durability-and-recovery.md#bounds), [the billing repair](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior) (WL-22).
- **BIL-P12** **Each user of Billing gets its own small part.** The API, the membership page and the database migrations each take exactly what is made for them, and nothing of the server reaches the browser.
  For: [API](../../../apps/api/REQUIREMENTS.md) (API-76, API-77), [Billing web](../../web/billing/REQUIREMENTS.md), [migrations](../../../tools/db-migrations/REQUIREMENTS.md), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials).

## Interface

### Offers

| Name                                                          | Kind                | Statements                                                                                                            |
| ------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `findBillingConfig`                                           | function            | BIL-1, BIL-36 to BIL-40, BIL-149                                                                                      |
| `createStripeClient`                                          | function            | BIL-2, BIL-41, BIL-42                                                                                                 |
| `createBillingServices`                                       | function            | BIL-26, BIL-125                                                                                                       |
| `checkout.startCheckout`                                      | method              | BIL-5 to BIL-9, BIL-51 to BIL-71, BIL-136 to BIL-138, BIL-146, BIL-148, BIL-152, BIL-155, BIL-171 to BIL-177, BIL-179 |
| `checkout.openPortal`                                         | method              | BIL-10, BIL-72 to BIL-76, BIL-175 to BIL-177                                                                          |
| `stripeEvents.receiveEvent`                                   | method              | BIL-11 to BIL-13, BIL-77 to BIL-80, BIL-147                                                                           |
| `stripeEvents.processEvent`                                   | method              | BIL-14, BIL-15, BIL-20, BIL-81 to BIL-92, BIL-139, BIL-153                                                            |
| `membership.readBilling`                                      | method              | BIL-21, BIL-22, BIL-98 to BIL-105, BIL-143, BIL-144                                                                   |
| `membership.refreshAccount`                                   | method              | BIL-23, BIL-106 to BIL-112, BIL-169, BIL-170, BIL-175 to BIL-179, BIL-190, BIL-191, BIL-194                           |
| `BillingConfig`, `BillingServices`                            | types               | BIL-1, BIL-125                                                                                                        |
| `CheckoutResult`, `PortalResult`                              | types               | BIL-5, BIL-6, BIL-10, BIL-60, BIL-67, BIL-73 to BIL-75                                                                |
| `./db`: the five tables and `billingSyncTicket`               | tables and sequence | BIL-27                                                                                                                |
| `./db`: `OperationRequest`                                    | type                | BIL-55                                                                                                                |
| `./schemas`: `billingViewSchema`, `BillingView`               | schema and type     | BIL-28, BIL-105                                                                                                       |
| The command `storyhand-billing-reconcile`, script `reconcile` | command             | BIL-24, BIL-25, BIL-114, BIL-117 to BIL-119, BIL-121 to BIL-124, BIL-126, BIL-154, BIL-160 to BIL-166                 |

### Errors

The answers of a method name their outcome in `kind`; a `refused` or `failed` one carries a `code`.

| Error                                    | Means                                                                                                                       | What changed                                                      | Statements                                      |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------- |
| `already_subscribed`                     | The account has a subscription that has not ended, or has just paid                                                         | No new session; what Stripe says is synced                        | BIL-6, BIL-57, BIL-69                           |
| `no_customer`                            | The account has no Stripe Customer to manage                                                                                | Nothing                                                           | BIL-73                                          |
| `retry_later`                            | Stripe gave no final answer                                                                                                 | Unknown at Stripe; a repeat never makes a second Checkout Session | BIL-8, BIL-60, BIL-62, BIL-74, BIL-136, BIL-176 |
| `failed` with Stripe's error code        | Stripe refused the request                                                                                                  | The operation is `failed`; a portal session stores nothing        | BIL-66, BIL-67, BIL-75                          |
| `failed` `unexpected_session`            | Stripe answered with a live-mode session, another Customer's, or no URL                                                     | The operation is `failed`; no URL is handed out                   | BIL-137                                         |
| `refused` `invalid_signature`            | The delivery's signature is missing, invalid or expired                                                                     | Nothing                                                           | BIL-78                                          |
| `refused` `livemode_refused`             | The event is a live-mode one                                                                                                | Nothing                                                           | BIL-12                                          |
| `skipped` from `processEvent`            | The event is already processed or claimed                                                                                   | Nothing                                                           | BIL-83                                          |
| `failed` with a code from `processEvent` | This attempt to process the event failed                                                                                    | The claim is released                                             | BIL-86, BIL-87                                  |
| `Error` that names a setting             | The billing settings are incomplete or not valid                                                                            | Nothing                                                           | BIL-36 to BIL-40                                |
| `membership_price_missing`               | Stripe has no Price of the configured ID, so a subscription at another Price cannot be judged                               | That subscription is not written                                  | BIL-158                                         |
| Any other error, thrown                  | The database failed, or a defect; when it fails as Stripe's subscriptions are synced, `startCheckout` returns `retry_later` | What was committed before stays; no event was accepted            | BIL-13, BIL-170                                 |

### Configuration

| Setting                               | Required                    | Checked by                                                       | Statements                     |
| ------------------------------------- | --------------------------- | ---------------------------------------------------------------- | ------------------------------ |
| `STRIPE_SECRET_KEY`                   | With the other two, or none | `findBillingConfig`; by the command, `findRepairConfig`          | BIL-1, BIL-36, BIL-37, BIL-166 |
| `STRIPE_WEBHOOK_SECRET`               | With the other two, or none | `findBillingConfig`; the command does not read it                | BIL-1, BIL-36, BIL-38, BIL-166 |
| `STRIPE_MEMBERSHIP_PRICE_ID`          | With the other two, or none | as the secret key, through [Pricing](../pricing/REQUIREMENTS.md) | BIL-1, BIL-36, BIL-39, BIL-166 |
| The database settings, by the command | Yes                         | [`@offscreen/db`](../../foundation/db/REQUIREMENTS.md)           | BIL-25, BIL-124                |

## Required behavior

### Configuration

- **BIL-1** Where none of `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_MEMBERSHIP_PRICE_ID` is set, `findBillingConfig(env)` returns `undefined` ([secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials)). (for BIL-P8)
- **BIL-36** If only some of the three settings are set, `findBillingConfig` throws. (for BIL-P8)
- **BIL-37** If the secret key is not a test-mode key (`sk_test_` or `rk_test_`), `findBillingConfig` throws ([test mode](../../../docs/product/policies/membership-and-payments.md#test-mode)). (for BIL-P8)
- **BIL-38** If the webhook secret does not start with `whsec_`, `findBillingConfig` throws.
  Without it, every message of Stripe would be refused while payments look set up. (for BIL-P8)
- **BIL-39** If the Price ID is invalid ([PRC-3](../pricing/REQUIREMENTS.md)), `findBillingConfig` throws. (for BIL-P8)
- **BIL-40** An error of `findBillingConfig` names the setting that is wrong. (for BIL-P8)
- **BIL-149** An error of `findBillingConfig` never holds the value of a setting. (for BIL-P7)
- **BIL-166** The `reconcile` command takes `STRIPE_SECRET_KEY` and `STRIPE_MEMBERSHIP_PRICE_ID` and never reads `STRIPE_WEBHOOK_SECRET`.
  With neither of the two set, billing is not configured; otherwise both are refused as `findBillingConfig` refuses them.
  Without it, whoever broke into the repair could forge Stripe's messages. (for BIL-P7)
- **BIL-2** `createStripeClient(config)` returns the official Stripe SDK client with the API version `2026-12-16.endive` stated explicitly.
  Without it, a new version at Stripe could change what its answers mean. (for BIL-P2)

### Customers

- **BIL-3** An account has at most one linked Stripe Customer ([only your own](../../../docs/product/policies/membership-and-payments.md#invariants)).
  Without it, a membership under a second Customer would not be found, and could be paid for again. (for BIL-P1)
- **BIL-43** A Stripe Customer belongs to at most one account. (for BIL-P3)

### Starting a checkout

- **BIL-5** When `checkout.startCheckout` has a Checkout Session for the account, it returns `redirect` with the URL of that Stripe-hosted session. (for BIL-P5)
- **BIL-51** The session is in `subscription` mode, for one unit of the membership offer's Price. (for BIL-P3, BIL-P5)
- **BIL-152** The session is for the account's linked Customer.
  For an account without one it names none, and [Stripe creates one when the person pays](https://docs.stripe.com/api/checkout/sessions/create). (for BIL-P3, BIL-P5)
- **BIL-52** The session gives its subscription the account as `storyhand_user_id` in the subscription's metadata.
  Without it, a subscription placed under the wrong Customer would not be noticed (BIL-95). (for BIL-P3)
- **BIL-148** The session carries the account in `client_reference_id`, and as `storyhand_user_id` in its own metadata. (no reason found)
- **BIL-53** The session returns to the configured return URL, with `?checkout=returned`, when the payment is done. (for BIL-P5, BIL-P6)
- **BIL-155** The session returns to the configured return URL, with `?checkout=cancelled`, when the person cancels.
  Without a mark of its own, the page would say that it is confirming a payment nobody made. (for BIL-P5, BIL-P6)
- **BIL-55** Before Billing sends the create of a Checkout Session, it commits a `checkout` operation that holds the idempotency key and the exact request. (for BIL-P1)
- **BIL-6** While the account has a subscription that has not ended, `startCheckout` returns `already_subscribed` and creates no session ([never charged twice](../../../docs/product/policies/membership-and-payments.md#invariants)). (for BIL-P1)
- **BIL-56** A subscription has ended when its status is `canceled` or `incomplete_expired`, and with no other status.
  Without it, a membership whose payment failed could be bought a second time. (for BIL-P1)
- **BIL-57** Before `startCheckout` creates a new Checkout Session for a linked Customer, it lists the Customer's subscriptions from Stripe and syncs them (BIL-16).
  A subscription whose events have not arrived yet therefore refuses too. (for BIL-P1)
- **BIL-7** An account has at most one `checkout` operation that is `pending` or `open`, however many calls meet. (for BIL-P1)
- **BIL-171** A call changes an operation only while it is still in the state the call read: `pending` for a create's answer, a failed attempt and giving up, `open` for what its session came to.
  Without it, a late call could leave two payment pages open. (for BIL-P1)
- **BIL-172** If `startCheckout` gets the session of an operation that is no longer pending, it does not answer from it and looks at the account again.
  Without it, the page of an operation given up meanwhile would be handed out beside the newer one. (for BIL-P1)
- **BIL-58** While the operation is open and more than one minute from its expiry, `startCheckout` returns its URL and creates no second Checkout Session. (for BIL-P1, BIL-P5)
- **BIL-59** While the operation is pending and may still be sent again (BIL-63), `startCheckout` sends its committed request again with its key, and creates no second Checkout Session. (for BIL-P1)
- **BIL-65** When the account's last `checkout` operation is `failed`, `abandoned` or `expired`, `startCheckout` starts a new one, unless BIL-6 refuses it. (for BIL-P5)
- **BIL-136** If `startCheckout` has looked at the account three times within one call without an answer, it returns `retry_later` and looks no further. (for BIL-P9)

### When Stripe fails

- **BIL-8** If the outcome of the create of a Checkout Session is unknown, its operation stays pending for a replay with the same key, except as BIL-62 says. (for BIL-P1)
- **BIL-60** If the outcome of a Stripe call of `startCheckout` is unknown, `startCheckout` returns `retry_later`. (for BIL-P9)
- **BIL-176** A Stripe call without an answer when its time (BIL-175, BIL-178) ends counts as unknown (BIL-61); one not yet sent by then is not sent, and counts the same. (for BIL-P1, BIL-P9)
- **BIL-177** `startCheckout`, `openPortal` and `refreshAccount` ask the SDK for no retry over the network; the person asks again.
  Without it, requests would still be sent to Stripe after the person had been answered.
  The SDK still repeats once after a reset connection; that is harmless, because the key is the same. (for BIL-P9)
- **BIL-61** The outcome of a Stripe call is unknown after a connection error, a timeout, a `5xx`, a `429` or a `409`.
  Without it, a lost answer would count as a refusal, and a new request would be sent beside the first. (for BIL-P1)
- **BIL-179** If a page of subscriptions is empty but says that more follow, the listing fails with an unknown outcome (BIL-61).
  Without it, a list cut short would count as complete, and a member could pay twice. (for BIL-P1)
- **BIL-62** If Stripe answers the create of a Checkout Session with a server error (`api_error`), its operation is abandoned at once.
  Stripe would replay that answer under the key, and the session, if any, was never handed out. (for BIL-P5)
- **BIL-64** When a `checkout` operation is still pending 25 minutes after its creation, it is abandoned and not sent again.
  Without it, a request that never gets an answer would keep the account from starting again. (for BIL-P5)
- **BIL-66** If Stripe answers the create of a Checkout Session with any other error, its operation is marked `failed`.
  Without it, the refused request would be sent again in place of a new one. (for BIL-P5)
- **BIL-67** If Stripe answers a call of `startCheckout` with any other error, `startCheckout` returns `failed` with Stripe's error code. (for BIL-P9)
- **BIL-137** If a new session is a live-mode one, names a Customer other than its request's or has no URL, its operation is marked `failed` and `startCheckout` returns `failed` with `unexpected_session`. (for BIL-P3, BIL-P8)
- **BIL-174** If `startCheckout` returns `failed`, it logs the answer's code, once and nothing else, as a warning.
  Without it, an operator could not tell why people cannot subscribe. (for BIL-P11)

### When a checkout reaches its expiry

- **BIL-9** When an open `checkout` operation is past its expiry or at most one minute from it, `startCheckout` reads its session from Stripe before it returns a URL or starts another operation.
  Without it, a person who has just paid could start a second checkout, or be sent to a page that has run out. (for BIL-P1, BIL-P5)
- **BIL-68** When the session read is `complete`, the operation is marked `succeeded`.
  Without it, an account whose membership has ended would still be answered `already_subscribed`. (for BIL-P5)
- **BIL-146** When the session read is `complete`, its subscription is synced (BIL-16).
  Without it, a payment whose messages were lost would not show. (for BIL-P4)
- **BIL-173** The operation of a `complete` session is marked `succeeded` only once its subscription is projected, or Stripe no longer has it (`resource_missing`); else it stays `open`.
  Without it, a call could find no operation in flight and no subscription, and start a second page. (for BIL-P1)
- **BIL-69** When the session read is `complete`, `startCheckout` returns `already_subscribed`. (for BIL-P1)
- **BIL-70** When the session read is `expired`, the operation is marked `expired`. (for BIL-P5)
- **BIL-138** If Stripe no longer has the session (`resource_missing`), the operation is marked `expired`; for a linked Customer, BIL-57 still finds a subscription that was paid for. (for BIL-P5)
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
- **BIL-79** An event's record is identified by the event's id and holds its type and the id of its object. (for BIL-P4)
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
- **BIL-86** If processing fails in any other way before the 900th attempt, the claim is released and the event stays unprocessed. (for BIL-P4)
- **BIL-87** A failed attempt records Stripe's error code or the error's name, never its message. (for BIL-P7, BIL-P11)
- **BIL-88** If the 900th attempt fails, the event is marked processed with the outcome `failed`, for an operator to inspect.
  At one try in each run of the repair that is about three days, as long as Stripe itself [sends a message again](https://docs.stripe.com/webhooks#automatic-retries). (for BIL-P4, BIL-P11)
- **BIL-153** When the 900th attempt fails, `processEvent` returns the outcome `failed`.
  Without it, the repair could not report that the event was given up (BIL-119). (for BIL-P11)
- **BIL-89** When an event is claimed after 900 attempts, whose processes died, it is marked processed with the outcome `failed` and is not attempted again. (for BIL-P11)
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
- **BIL-93** A subscription's offer is the membership offer when its Price belongs to the same product at Stripe as the offer's Price, and none otherwise.
  Without the product, a member who started at an earlier price would count as none once a new price is set; with any product, paying for something else at Stripe would make a member. (for BIL-P2)
- **BIL-156** A subscription at the offer's own Price is given the offer without asking Stripe for the product.
  Without it, a failure of that question would hide a membership bought at the price set now. (for BIL-P2)
- **BIL-157** If the product of the offer's Price cannot be read, the sync of a subscription at another Price fails and does not write that subscription.
  Without it, a member at an earlier price would be shown as no member whenever Stripe does not answer. (for BIL-P2)
- **BIL-158** When Stripe has no Price of the offer's ID, the sync of BIL-157 fails with the code `membership_price_missing`, and no event is marked `gone` for it (BIL-84).
  Without it, a wrong setting would settle every message about a membership at another price as if its object were gone. (for BIL-P4)
- **BIL-159** The product of the offer's Price, once Stripe has answered with it, is kept in memory for the life of the process and not asked for again: the product of a Price never changes.
  Without it, syncs would use up requests that Stripe allows for everybody. (for BIL-P9)
- **BIL-94** A subscription ends with its period when Stripe says `cancel_at_period_end`, or gives a `cancel_at` no later than the period's end.
  That is how a cancellation in the Customer Portal arrives. (for BIL-P6)
- **BIL-17** If the Customer of a subscription or an invoice is linked to no account, the object is not projected, with the outcome `unmapped_customer`. (for BIL-P3)
- **BIL-186** When a synced subscription's Customer is linked to no account, and its `storyhand_user_id` names an account that has a `checkout` operation, the Customer is linked to that account first.
  Without it, a first payment would never show, whichever message arrives first. (for BIL-P2, BIL-P4)
- **BIL-187** A live-mode subscription links no Customer. (for BIL-P8)
- **BIL-188** A Customer linked to one account is never linked to another, and an account's link changes only as BIL-192 says. (for BIL-P1, BIL-P3)
- **BIL-192** The link moves to the Customer of a subscription that has not ended, naming an account with a `checkout` operation, when the linked Customer has no subscription at all.
  Without it, a payment on another Customer would never show. (for BIL-P1, BIL-P2)
- **BIL-193** Before a link moves, the linked Customer's subscriptions are listed from Stripe and synced.
  Else one that our copy lacks would be hidden, and paid for again. (for BIL-P1)
- **BIL-189** When an invoice's Customer is linked to no account, its subscription is synced and the invoice is then projected.
  An invoice's message may arrive first. (for BIL-P4)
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
- **BIL-102** The view says that a checkout is in progress while the account may subscribe (BIL-103) and has a `checkout` operation that is open and before its expiry, or pending and still to be sent again (BIL-63). (for BIL-P6)
- **BIL-103** The view says that the account may subscribe exactly when it has no subscription that has not ended (BIL-56).
  Without it, a person whose membership has ended would not be offered Subscribe. (for BIL-P5)
- **BIL-104** The view says that the account may manage its membership exactly when it has a Customer.
  Without it, a member would not be offered the page on which to cancel. (for BIL-P5)
- **BIL-105** Every view matches `billingViewSchema`.
  Without it, the page would refuse the answer and show nothing. (for BIL-P6)
- **BIL-22** An account is a `member` while it has a subscription of the membership offer whose status is `active` or `trialing`; otherwise it is `not_member`. (for BIL-P2)

### Refreshing an account

- **BIL-23** `membership.refreshAccount(userId)` lists the subscriptions of the account's Customer from Stripe, syncs each, and returns the view of BIL-21, which says whether it is unconfirmed (BIL-112, BIL-169) ([unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior)). (for BIL-P6)
- **BIL-106** Before it syncs the subscriptions, `refreshAccount` resolves the account's `checkout` operation that is pending or has reached its expiry, as `startCheckout` does (BIL-59, BIL-62, BIL-64, BIL-66, BIL-9, BIL-68, BIL-70, BIL-146).
  It syncs them whatever that answers, also when Stripe fails it.
  Else a payment could stay unseen. (for BIL-P6)
- **BIL-107** If the account has no Customer and no `checkout` operation in flight, `refreshAccount` returns its view without calling Stripe. (for BIL-P6)
- **BIL-190** For an account without a Customer, `refreshAccount` reads the session of its open checkout from Stripe however far from its expiry, and applies it (BIL-20, BIL-70, BIL-146).
  There are no subscriptions to list yet, and the payment may have no message yet. (for BIL-P6)
- **BIL-191** While a refresh read that session in the last 10 seconds, `refreshAccount` does not read it again and returns the view as unconfirmed.
  Opening the checkout holds no read back.
  Without it, reloading could use up the requests that Stripe allows for everybody. (for BIL-P9)
- **BIL-194** Of calls of `refreshAccount` that meet on such a checkout, one reads its session.
  Without it, parallel requests would each ask Stripe. (for BIL-P9)
- **BIL-108** While the account's Customer was synced in the last 10 seconds, `refreshAccount` returns its view without calling Stripe.
  Without it, one person who reloads the page could use up the requests that Stripe allows for everybody. (for BIL-P9)
- **BIL-109** A sync from before the account's open checkout opened does not count for BIL-108, because the payment may have come since. (for BIL-P6)
- **BIL-110** A pending checkout does not lift BIL-108, because it was never shown to anyone. (for BIL-P9)

### Reconciling

- **BIL-24** `reconcileBilling(report)` runs one sweep: it first stores the messages Stripe could not deliver, then works off the stored events. (for BIL-P4, BIL-P9)
- **BIL-160** A sweep reads, newest first, every event Stripe lists as not delivered to a webhook endpoint, as far back as Stripe holds them (30 days), and stores each of an applied type (BIL-15) as BIL-13 does ([Stripe's recovery](https://docs.stripe.com/webhooks/process-undelivered-events)).
  It reads them all again every time: Stripe goes on listing them. (for BIL-P4)
- **BIL-161** A listed message that is stored already is left as it is, so one that also arrives at the webhook counts once. (for BIL-P4)
- **BIL-162** A sweep asks for no further page of the list 2 minutes after it began, and reports the listing as cut off.
  Without it, a long list would leave no time to work any message off. (for BIL-P4, BIL-P9)
- **BIL-164** If Stripe does not give the list, the sweep reports the error's code and goes on with the stored events.
  Without it, a key that may not list events would also stop the retries of what arrived. (for BIL-P4)
- **BIL-114** A sweep then takes the stored events that are unprocessed, those it has just stored included, and processes each (BIL-14). (for BIL-P4)
- **BIL-154** A sweep takes the least recently attempted events first, those never attempted before all others.
  Without it, events that keep failing would keep the others waiting. (for BIL-P4)
- **BIL-163** A sweep starts no further event 3 minutes after it began; those left are taken by a later sweep.
  Without it, the release would stop the run in the middle of its work ([WL-23](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)). (for BIL-P9)
- **BIL-117** A sweep's report holds how many messages Stripe listed and how many of them were new, whether the listing is running, complete, cut off or failed, how many events were due and how many taken, how many failed with each code, and whether the sweep is running, complete or cut off. (for BIL-P11)
- **BIL-165** A sweep gives its report after each page of the list, when the listing ends, however it ends, after each event it takes and at its end.
  Without it, a run that is stopped from outside would say nothing about what it did. (for BIL-P11)
- **BIL-118** The code of a failed item is the error's code (BIL-87). (for BIL-P11)
- **BIL-119** When a sweep gives an event up (BIL-88, BIL-89), the item's code is `event_given_up`, in place of the error's code. (for BIL-P11)
- **BIL-121** If an event fails, the sweep goes on with the others. (for BIL-P4)
- **BIL-122** An event that failed and is still unprocessed is taken again by a later sweep. (for BIL-P4)
- **BIL-25** The command `storyhand-billing-reconcile` reads the database settings and its billing settings (BIL-166) from the environment, runs one sweep and prints each report it gives as one line of JSON (BIL-117, BIL-165). (for BIL-P4, BIL-P11)
- **BIL-123** When the sweep ran, its listing was not cut off and nothing failed, the command exits with status 0. (for BIL-P11)
- **BIL-124** If billing is not configured, the sweep could not run, its listing was cut off or something failed, the command exits with status 1. (for BIL-P11)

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

| Service              | Responsible for                                                                    | Statements                                                                                                                               | May call                                                     | Not its job               |
| -------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------- |
| `ProjectionService`  | Keeping our copy of subscriptions and invoices the way Stripe has them             | BIL-16 to BIL-19, BIL-93 to BIL-97, BIL-140, BIL-145, BIL-156 to BIL-159, BIL-186 to BIL-189, BIL-192, BIL-193                           | none                                                         | Deciding when to sync     |
| `CheckoutService`    | Sending an account to Stripe's checkout and customer portal without charging twice | BIL-3 to BIL-10, BIL-43, BIL-51 to BIL-76, BIL-136 to BIL-138, BIL-146, BIL-148, BIL-152, BIL-155, BIL-171 to BIL-174                    | `ProjectionService`                                          | Webhooks                  |
| `StripeEventService` | Receiving each webhook or listed message, storing it once and applying it          | BIL-11 to BIL-15, BIL-20, BIL-77 to BIL-92, BIL-139, BIL-147, BIL-153, BIL-160, BIL-161                                                  | `ProjectionService`, `CheckoutService`                       | Showing the membership    |
| `MembershipService`  | What the account sees, and catching up on missed events                            | BIL-21 to BIL-25, BIL-98 to BIL-124, BIL-143, BIL-144, BIL-154, BIL-162 to BIL-165, BIL-169, BIL-170, BIL-178, BIL-190, BIL-191, BIL-194 | `ProjectionService`, `CheckoutService`, `StripeEventService` | Starting a first checkout |

## Files

| Folder           | Holds                                                            | May import from                                                               |
| ---------------- | ---------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `db/tables/`     | The table declarations, one table per file                       | none                                                                          |
| `configuration/` | The billing settings an environment gives                        | none                                                                          |
| `schemas/`       | The browser-safe shape of the account view                       | none                                                                          |
| `stripe/`        | Calls to Stripe and what their failures and fields mean          | none                                                                          |
| `subscriptions/` | Our copy of subscriptions and invoices                           | `db/tables/`, `stripe/`                                                       |
| `checkout/`      | The account's Checkout Sessions and Portal, and their operations | `db/tables/`, `stripe/`, `subscriptions/`                                     |
| `events/`        | Stripe's webhook events and the sweep that repairs               | `db/tables/`, `stripe/`, `subscriptions/`, `checkout/`                        |
| `membership/`    | What the account sees                                            | `db/tables/`, `schemas/`, `subscriptions/`, `checkout/`, `events/`, `stripe/` |
| `./`             | The public root, the wiring and the command's entry              | every folder                                                                  |

| File                                     | Its job                                                                                                                                                                                     | Must not hold                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `index.ts`                               | The root entry: the named exports of BIL-26                                                                                                                                                 | Construction (`billing.module.ts`)                                                                    |
| `billing.module.ts`                      | Creates the services and their repositories and the Stripe SDK client with its stated API version and retry bounds (BIL-2, BIL-41, BIL-42, BIL-125)                                         | Any call or decision (the services)                                                                   |
| `reconcile.entry.ts`                     | The `reconcile` command: settings, database, one sweep, exit status (BIL-25, BIL-123, BIL-124)                                                                                              | The sweep itself (`membership/membership.service.ts`)                                                 |
| `configuration/billing-config.rules.ts`  | Reads and refuses the three settings, and the two of the command, test-mode keys only (BIL-1, BIL-36 to BIL-40, BIL-149, BIL-166)                                                           | Which Price is the offer (`@offscreen/pricing`)                                                       |
| `db/tables/index.ts`                     | The `db` entry: the five tables and the ticket sequence (BIL-27)                                                                                                                            | Table declarations (the `*.table.ts` files beside it)                                                 |
| `db/tables/column.table.ts`              | The column types the tables share and the ticket sequence (BIL-18, BIL-30)                                                                                                                  | A table of its own (the other files in `db/tables/`)                                                  |
| `db/tables/customer.table.ts`            | The table of the Customer each account is linked to (BIL-3, BIL-43)                                                                                                                         | Linking a Customer (`subscriptions/projection.repository.ts`)                                         |
| `db/tables/operation.table.ts`           | The operation table and the shape of a stored request (BIL-7, BIL-55)                                                                                                                       | What a failed call does to a row (`checkout/operation.rules.ts`)                                      |
| `db/tables/subscription.table.ts`        | The table of our copy of subscriptions (BIL-16)                                                                                                                                             | What is kept of a subscription (`subscriptions/projection.rules.ts`)                                  |
| `db/tables/invoice.table.ts`             | The table of our copy of invoices (BIL-19)                                                                                                                                                  | Building the stored row (`subscriptions/projection.mapper.ts`)                                        |
| `db/tables/event.table.ts`               | The table of verified Stripe events (BIL-31, BIL-79)                                                                                                                                        | Claiming and finishing an event (`events/event.repository.ts`)                                        |
| `schemas/billing-view.schema.ts`         | The `schemas` entry: the account view's runtime schema (BIL-28, BIL-105, BIL-127)                                                                                                           | How the view is decided (`membership/membership-view.rules.ts`)                                       |
| `stripe/stripe.client.ts`                | Every call to Stripe with its parameters, the time a request leaves them (BIL-175 to BIL-179), and the check of a webhook's signature                                                       | What an answer means (the services and rules)                                                         |
| `stripe/stripe-error.rules.ts`           | What a failed Stripe call means: known or unknown outcome, saved server error, missing object, the code to record                                                                           | What a failure does to an operation (`checkout/operation.rules.ts`)                                   |
| `stripe/stripe-object.rules.ts`          | Reads the id of an expandable Stripe field                                                                                                                                                  | What Billing keeps of an object (`subscriptions/projection.rules.ts`)                                 |
| `subscriptions/projection.service.ts`    | `ProjectionService`: syncs subscriptions and invoices from Stripe under the ordering ticket, reads the offer's product once, and offers the Price that is sold (BIL-51, BIL-156 to BIL-159) | When to sync (the other services)                                                                     |
| `subscriptions/projection.repository.ts` | The ticket, the subscription and invoice rows, and the Customer's link, owner and last sync (BIL-186, BIL-188, BIL-192)                                                                     | Which account may be linked (`subscriptions/projection.rules.ts`)                                     |
| `subscriptions/projection.rules.ts`      | Who an object is projected for, what Billing keeps of a subscription, whether it has ended and which one an account sees (BIL-17, BIL-56, BIL-93 to BIL-96, BIL-100, BIL-101, BIL-187)      | Building the stored row (`subscriptions/projection.mapper.ts`)                                        |
| `subscriptions/projection.mapper.ts`     | A Stripe subscription or invoice as the row Billing writes, with its owner and ticket (BIL-18, BIL-19)                                                                                      | Which facts of a subscription are kept (`subscriptions/projection.rules.ts`)                          |
| `subscriptions/projection.types.ts`      | The outcome of a sync and the ended and paid-up statuses                                                                                                                                    | Stripe's own types                                                                                    |
| `checkout/checkout.service.ts`           | `CheckoutService`: Checkout Sessions and the Portal, replaying a session's create with its committed key                                                                                    | SQL (`checkout/checkout.repository.ts`) and projection writes (`subscriptions/projection.service.ts`) |
| `checkout/checkout.repository.ts`        | The account's linked Customer, operation rows and the account lock (BIL-3, BIL-7)                                                                                                           | Opening a transaction (`checkout/checkout.service.ts`)                                                |
| `checkout/checkout.rules.ts`             | A Checkout Session's request, its reuse, replay or end, and what a read one means (BIL-51 to BIL-54, BIL-58, BIL-59, BIL-64, BIL-68 to BIL-71, BIL-137, BIL-146, BIL-148, BIL-152, BIL-155) | Who is linked (`subscriptions/projection.service.ts`)                                                 |
| `checkout/operation.rules.ts`            | The row a new operation starts as, and what a failed call does to it (BIL-8, BIL-62, BIL-66, BIL-129)                                                                                       | Reading the clock or making ids (`checkout/checkout.service.ts`)                                      |
| `checkout/checkout.types.ts`             | The operation record and the results of checkout and portal calls                                                                                                                           | Event results (`events/event.types.ts`)                                                               |
| `events/stripe-event.service.ts`         | `StripeEventService`: verifies, stores, claims and applies webhook events                                                                                                                   | How a session settles its operation (`checkout/checkout.service.ts`)                                  |
| `events/event.repository.ts`             | Event rows: insert once, claim, finish, release (BIL-13, BIL-14, BIL-80, BIL-86)                                                                                                            | Which events apply (`events/event.rules.ts`)                                                          |
| `events/event.rules.ts`                  | Which object an event makes Billing read, and what an error on an attempt means (BIL-15, BIL-84, BIL-88, BIL-90, BIL-139)                                                                   | Stripe error classification (`stripe/stripe-error.rules.ts`)                                          |
| `events/event.types.ts`                  | The results of receiving and processing an event                                                                                                                                            | The stored row's type (`db/tables/event.table.ts`)                                                    |
| `events/sweep.rules.ts`                  | A sweep's time limits, its report, and which answers of an event mean that it failed (BIL-118, BIL-119, BIL-162, BIL-163, BIL-165)                                                          | The steps of a sweep (`membership/membership.service.ts`)                                             |
| `membership/membership.service.ts`       | `MembershipService`: the account view, a refresh from Stripe and one bounded sweep that reports as it goes                                                                                  | Settling an operation itself (`checkout/checkout.service.ts`)                                         |
| `membership/membership-view.rules.ts`    | The account view from stored facts, and whether a Customer was just synced (BIL-22, BIL-99, BIL-102 to BIL-104, BIL-108 to BIL-110, BIL-143, BIL-144)                                       | Reading those facts (`membership/membership.service.ts`)                                              |

## Owned data

The columns are in [the table declarations](src/db/tables/index.ts); the migrations are in [`tools/db-migrations`](../../../tools/db-migrations/README.md).

| Data                               | Kept until                                                                                                                                           | Erased by                      | Statements                              |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | --------------------------------------- |
| `billing_customer`                 | [Not settled](#open-questions) after account deletion                                                                                                | [Not settled](#open-questions) | BIL-3, BIL-29, BIL-30, BIL-43           |
| `billing_operation`                | [Not settled](#open-questions) after account deletion                                                                                                | [Not settled](#open-questions) | BIL-7, BIL-29, BIL-55, BIL-191          |
| `billing_event`                    | [Not settled](#open-questions)                                                                                                                       | [Not settled](#open-questions) | BIL-29, BIL-30, BIL-31, BIL-79, BIL-147 |
| `billing_subscription`             | [5 years after account deletion, or longer where the law requires it](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted) | [Nothing yet](#open-questions) | BIL-16, BIL-30                          |
| `billing_invoice`                  | [5 years after account deletion, or longer where the law requires it](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted) | [Nothing yet](#open-questions) | BIL-19, BIL-30, BIL-145                 |
| The sequence `billing_sync_ticket` | It is a counter and holds no record                                                                                                                  | Nothing                        | BIL-18                                  |

- **BIL-29** Billing is the authority for the Customer mapping, its operations and its stored events. (inspection)
  Without it, nobody could say whose Customer it is or which request was sent. (for BIL-P1, BIL-P3)
- **BIL-30** Every row of a Customer, a subscription, an invoice or an event has `livemode` false, enforced by the schema. (for BIL-P8)
- **BIL-31** No row holds card or payment-method details, an email, a name, an address or an event payload. (inspection) (for BIL-P7)

## Invariants

- **BIL-129** An operation's idempotency key never changes. (inspection) (for BIL-P1)
- **BIL-33** No Stripe call runs inside a database transaction. (inspection)
  Without it, a slow answer of Stripe would hold the database up for everybody. (for BIL-P9)
- **BIL-34** Billing writes only its own tables. (for BIL-P10)
- **BIL-130** Billing depends on neither Usage nor Entitlements, so no payment changes a limit, a meter or a feature. (for BIL-P10)

## Bounds

- **BIL-167** **Limit:** a sweep takes at most 10000 stored events. (for BIL-P9)
- **BIL-41** **Limit:** the client of `createStripeClient` retries a request at most 2 times over the network. (for BIL-P9)
- **BIL-42** **Limit:** the client of `createStripeClient` gives up an attempt after 20 seconds without a word from Stripe, once connected; calls under BIL-175 have less. (for BIL-P9)
- **BIL-175** **Limit:** one call of `startCheckout`, `openPortal` or `refreshAccount` waits for Stripe no longer than until 10 seconds after it began, all its Stripe calls together.
  The page gives up after 15; 10 leave 5 for our database and the network.
  Without it, the page cannot say what happened. (for BIL-P9)
- **BIL-178** **Limit:** `refreshAccount` spends at most 5 of those 10 seconds on settling the checkout.
  Without it, one slow answer would keep the subscriptions from being listed (BIL-106), and a payment unseen. (for BIL-P6)
- **BIL-54** **Limit:** a Checkout Session expires one hour after its operation was created.
  Without it, a lost request could not be repeated for 25 minutes, because Stripe refuses a session that expires in less than 30. (for BIL-P5)
- **BIL-63** **Limit:** a pending `checkout` operation is sent again for 25 minutes after its creation, while its expiry is still at least 30 minutes ahead, as Stripe requires. (for BIL-P1, BIL-P5)

| Policy value                                               | Value      | Serves           |
| ---------------------------------------------------------- | ---------- | ---------------- |
| Replay of a pending `checkout` operation                   | 25 minutes | BIL-63, BIL-64   |
| Lifetime of a Checkout Session                             | 1 hour     | BIL-54           |
| Margin before expiry in which a session is read again      | 1 minute   | BIL-9, BIL-58    |
| Time a claim on an event holds                             | 1 minute   | BIL-14           |
| Attempts of an event                                       | 900        | BIL-88, BIL-89   |
| Time in which a sweep asks for more of the list            | 2 minutes  | BIL-162          |
| Time in which a sweep starts another event                 | 3 minutes  | BIL-163          |
| Stored events one sweep takes                              | 10000      | BIL-167          |
| Quiet period after a Customer was synced or a session read | 10 seconds | BIL-108, BIL-191 |
| Time for Stripe in a call that a person waits for          | 10 seconds | BIL-175          |
| Of it, settling the checkout in a refresh                  | 5 seconds  | BIL-178          |

## Best effort

- **BIL-97** A projection is guaranteed only to converge to Stripe's state at the next sync of it or of its Customer (BIL-23, BIL-57, BIL-81), because two reads can reach Stripe in the other order. (analysis)
  Until that sync, a membership may be shown as it was a moment earlier. (for BIL-P2)
- **BIL-168** A sweep does not make good a message older than 30 days, given up (BIL-88), beyond a cut-off list (BIL-162), or confirmed and then lost in a database restore; for a disabled endpoint this [is not known](#for-the-tech-lead-to-find-out). (analysis)
  Only a later message or asking Stripe (BIL-23, BIL-57) corrects the membership. (for BIL-P4)
- **BIL-111** If a sync or the settling of the checkout during `refreshAccount` fails, at Stripe or elsewhere, the failure's code is logged as a warning.
  Without it, a wrong Price ID or a lost database would show only as a request that failed. (for BIL-P11)
- **BIL-112** If a failure of Stripe stops `refreshAccount` while it syncs the Customer's subscriptions or reads the session of BIL-190, the view is returned from the projection as it stands and says that it is unconfirmed.
  Without it, somebody who has just paid could read that they are no member. (for BIL-P6)
- **BIL-169** Every other view says that it is not unconfirmed: that of `readBilling`, and of a `refreshAccount` that did not have to ask Stripe (BIL-107, BIL-108) or that synced the subscriptions, however the settling went.
  Without it, a page would say after an ordinary visit that something could not be confirmed. (for BIL-P6)
- **BIL-170** If a failure during `refreshAccount` is not Stripe's, such as one of the database, `refreshAccount` throws it.
  Without it, a fault of our own would pass for an answer that Stripe did not give. (for BIL-P11)

## Concerns

| Concern                   | Answer                                                                                                                                                    |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | BIL-10, BIL-17, BIL-21, BIL-95; the caller has established the account ([API-76](../../../apps/api/REQUIREMENTS.md))                                      |
| Untrusted input           | BIL-11, BIL-12, BIL-78                                                                                                                                    |
| Secrets and personal data | BIL-31, BIL-87, BIL-149, BIL-166                                                                                                                          |
| Concurrent calls          | BIL-3, BIL-7, BIL-14, BIL-18, BIL-83, BIL-171, BIL-172                                                                                                    |
| Repetition and retry      | BIL-8, BIL-58, BIL-59, BIL-80, BIL-83                                                                                                                     |
| A dependency fails        | BIL-8, BIL-60 to BIL-62, BIL-66, BIL-67, BIL-74, BIL-75, BIL-86, BIL-111, BIL-112, BIL-121, BIL-157, BIL-158, BIL-164, BIL-170, BIL-176, BIL-177, BIL-179 |
| Atomicity                 | BIL-13, BIL-33, BIL-55                                                                                                                                    |
| Retention and erasure     | [Open question](#open-questions)                                                                                                                          |
| Telemetry                 | BIL-87, BIL-88, BIL-111, BIL-117, BIL-174                                                                                                                 |
| Paid or external calls    | BIL-6, BIL-7, BIL-55, BIL-37, BIL-57, BIL-59                                                                                                              |

## Not required

- Plan changes, credit purchases, metered billing, tax, refunds and disputes ([membership and payments](../../../docs/product/policies/membership-and-payments.md#not-required)).
- Granting credits or features from a subscription: later increments, through explicit handoffs to [Usage](../usage/REQUIREMENTS.md) and [Entitlements](../entitlements/REQUIREMENTS.md).
- A clock of its own: the release definition runs `reconcile` periodically ([WL-22](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** a person has paid and the checkout is still `open`: every message about it was lost and the membership ended within the hour, or the subscription could not be read (BIL-173). Subscribe then sends them back to the finished checkout, until it expires or, in the second case, until a message or the sweep records the payment. Target: Subscribe never sends a person to a finished checkout. It is rare and costs no money. Decides: the tech lead, whether it is worth asking Stripe each time. Waits: BIL-P5, BIL-58.
- **Defect:** when a person deletes their account, nothing is deleted, here or at Stripe, and nothing ends their membership. Target: [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted): the records of payments stay for 5 years, or longer where the law requires it, and the rest follows from the table. Decides: the periods are settled; the tech lead, how the membership ends, and which rows beside subscriptions and invoices are records of payments. Waits: account deletion, and the retention of every table.
- **Defect:** a listing that began before a payment and ended after the payment page opened counts as a sync of that page. A refresh within 10 seconds then says `not_member`, and not that this is unconfirmed. Target: only a listing that began after the page opened counts (BIL-109). A later refresh shows the membership. Decides: the tech lead. Waits: BIL-108, BIL-109.
- **Defect:** processing one message can take longer than its claim of one minute (BIL-14), because each call to Stripe may make three attempts of 20 seconds once connected, and a connect that hangs ends only when the system gives up, after about 2 minutes here, so a second processor may take it meanwhile. Each reads Stripe again, a later sync is not overwritten (BIL-18) and a settled checkout is not moved (BIL-171); only the attempts are counted twice. Target: a claim outlasts its processing. Decides: the tech lead. Waits: BIL-14, BIL-83.
- **Defect:** an event that a sweep starts near its 3 minutes (BIL-163) can run into the time limit at which the release stops the run ([WL-23](../../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)). What was reported stays (BIL-165), and the event is taken again once its claim ends (BIL-14). Target: a sweep ends by itself. Decides: the tech lead. Waits: BIL-163.
- **Defect:** a membership is judged by its status alone, so when the message about its end is given up or lost the account stays a member for good. Target: each run of the repair asks Stripe again about a limited number of memberships that have not ended and whose paid time was over more than a day ago, the longest overdue first, and one whose question fails does not keep the others waiting; the date alone ends nothing. Decides: the tech lead, how. Waits: BIL-P2, BIL-22, BIL-24, BIL-168 ([#343](https://github.com/DenisSkulovic/offscreen-rpg/issues/343)).
- **Defect:** after a database is restored from an earlier copy, memberships stay wrong until Stripe's next message about them, because Stripe counts what arrived since then as delivered. Whoever first subscribed after the copy has no link to their customer any more and could buy a second membership. Target: one command that an operator runs after a restore. It goes through Stripe's list and not ours, brings back missing links, can be repeated, and nobody can subscribe until it has ended. Decides: the tech lead, how. Waits: BIL-P4, BIL-168 ([#284](https://github.com/DenisSkulovic/offscreen-rpg/issues/284)).
- **Defect:** nothing stops a sale at a price that is not monthly, or that belongs to another product than the memberships already sold. With another product those people would stop being members while they go on paying. Target: Billing reads the price from Stripe before it sells and refuses both, the page says that membership is not available, and the operator's log says why. Decides: the tech lead, how. Waits: BIL-51, BIL-156 ([#294](https://github.com/DenisSkulovic/offscreen-rpg/issues/294)).

### Questions for the owner

- **Needs clarification:** what if a person has two memberships, for example because one was made by hand at Stripe? They pay twice every month and nobody notices; Billing itself never starts a second one. Choices: tell an operator, or end one automatically. Recommended: tell an operator, because a program cannot know which one the person wants. Decides: the owner. Waits: BIL-P1.
- **Needs clarification:** how does an operator learn that a payment message was given up, or that a payment belongs to nobody we know? The person may have paid without being a member. Today it stands only in the database; a run of the repair reports once that a message was given up, but not which one, and no later run tries it again, so the membership stays as it was until another message, or until the person comes back from Stripe's pages or subscribes; opening the membership page alone asks Stripe nothing. Choices: a page in Admin, an alert, or both. Recommended: an alert first, a page when there are real customers. Decides: the owner. Waits: BIL-P11.
- **Needs clarification:** shall we go on keeping each person's invoices? Nobody sees or uses them today, and Stripe shows people their own. The [README](README.md#known-gaps) plans to give credits for each paid invoice, which would need them. Choices: keep them for that plan, or remove them until it is built. Recommended: keep them, if you still want such credits. After a loss of our copy only the latest invoice of each membership would come back. Decides: the owner. Waits: BIL-19, BIL-143, BIL-145.

### For the tech lead to find out

- **Needs clarification:** what happens to a person whose record at Stripe was deleted there? Billing goes on using the deleted one, so they may be unable to subscribe or manage anything, and every refresh of it may fail. How Stripe answers was not verified. Recommended: try it in test mode, then state the behavior. Decides: the tech lead. Waits: BIL-3, BIL-23.
- **Needs clarification:** who makes sure that Stripe's management page offers what the [product](../../../docs/product/policies/membership-and-payments.md#paying-and-managing) promises? It is set up by hand at Stripe, and nothing checks that people can cancel, change their payment method and see their invoices there, and cannot change plan or pause. Recommended: check the setup once at each release. Decides: the tech lead. Waits: BIL-P5, BIL-10.
- **Needs clarification:** does Stripe list as not delivered a message of an endpoint that was disabled, or one forwarded only by `stripe listen`? Its documentation does not say, and no call was made. Recommended: try both in test mode. Decides: the tech lead. Waits: BIL-160.
- **Needs clarification:** which of two system pages holds for a request to Stripe without an answer? [Durability](../../../docs/system/durability-and-recovery.md#required-behavior) says never repeat it, only read; [customer payments](../../../docs/system/financial-integrity.md#required-behavior) says send the same request with the same key, as Billing does. Recommended: add the second as a named exception to the first. Decides: the tech lead. Waits: BIL-59.
- **Needs clarification:** may the visit to Stripe's management page be opened without a stored record? [Customer payments](../../../docs/system/financial-integrity.md#required-behavior) wants one for every request whose answer can be lost; Billing stores none. A lost one leaves an unused link and moves no money. Recommended: name the exception there. Decides: the tech lead. Waits: BIL-76.
- **Needs clarification:** can three recorded or shown facts go? Nothing was found that uses the time Stripe created a message, or the account written on the checkout itself. The view also carries the offer, the day a membership ended and the invoice's amounts, which no statement names. Recommended: remove what nobody reads. Decides: the tech lead. Waits: BIL-99, BIL-147, BIL-148.
