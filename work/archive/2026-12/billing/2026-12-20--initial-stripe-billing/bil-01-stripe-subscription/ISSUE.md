# BIL-01 | One Stripe test-mode monthly membership

**State:** Done
Squash-merged to `main` on 2026-12-20 from `change/bil-01-stripe-subscription` (last branch commit before the merge: `9c0e70a56`). [Proposal](../PROPOSAL.md).

## Outcome

A signed-in participant subscribes to the monthly membership through Stripe-hosted Checkout (test mode), manages it in the Stripe Customer Portal, and sees on `/account/billing` the state Stripe holds, confirmed from Stripe objects and never from the browser's return. Membership grants nothing else.

## Requirements

Baselined in the [proposal](../PROPOSAL.md#requirements-baseline): product [membership and payments](../../../../../../docs/product/policies/membership-and-payments.md) and [membership page](../../../../../../docs/product/experience/membership.md); system [financial integrity](../../../../../../docs/system/financial-integrity.md) (customer payments) and [privacy](../../../../../../docs/system/privacy-and-data-lifecycle.md); components PRC-1..4, BIL-1..35, API-70, API-71, API-75..77, BLW-1..6.

## Scope

In: Customer mapping, server-owned offer and Price, Checkout (subscription mode), Portal, verified and stored webhooks, subscription and invoice projection, account refresh and a bounded `reconcile` command, the page. Out: credits, plan changes, metered billing, tax, refunds, disputes, live mode, any change to Usage, Entitlements or Story Play.

## Specification impact

Requirements change; specifications first, then tests (seen failing), then code. API-70 and API-71, written earlier for any provider webhook and marked not built, are now built for Stripe; API-71 names the owning package, not a Worker source, as the one that processes the event, and the Worker's pointer follows.

## Plan

As in the [proposal](../PROPOSAL.md#plan); one branch, no subtasks.

## Verification

| Check                                                                                                                       | Result                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Pricing unit and public surface                                                                                             | PASS 4/4                                                                                                        |
| Billing unit and public surface (`test:run`)                                                                                | PASS 9/9                                                                                                        |
| Billing `test` (unit, public surface and integration on a Testcontainers PostgreSQL 18.7, fake Stripe through the real SDK) | PASS 47/47; coverage 91.78% lines, 86.34% branches (floor 90/85)                                                |
| `@offscreen/db-migrations` (registry identity, history, schema check)                                                       | PASS 15 + 27                                                                                                    |
| API offline suite                                                                                                           | PASS 121, 0 fail, 1 pre-existing todo (API-68)                                                                  |
| billing-web (vitest)                                                                                                        | PASS 11/11                                                                                                      |
| apps/web typecheck, telemetry routes                                                                                        | PASS; 39/39                                                                                                     |
| ESLint on every touched unit; `pnpm check:structure`                                                                        | PASS                                                                                                            |
| Built-result review                                                                                                         | [built-result review 01](../reviews/built-review-01.md): no Critical or High; Medium and Low findings corrected |
| Manual sandbox journey ([guide](../../../../../../packages/commerce/billing/README.md#sandbox-guide-stripe-cli))            | NOT RUN: contacting Stripe is not authorized                                                                    |
| Next production build, browser end-to-end                                                                                   | NOT RUN                                                                                                         |

## Footprint

Pricing (activated), Billing (activated), `@offscreen/billing-web` (new), `apps/api` billing module and raw-body route, `apps/web` page, migration `0025_billing` and its registry partition, product and system documents. Migration `0025_billing` is additive; Entitlements took 0024 on `main` first, so it was regenerated at the merge (identical SQL), with the registry baseline and journal digest.

## Progress

- 2026-12-20: requirements, tests and construction on the branch (7f2454ab1); design review 01 findings all applied.
- 2026-12-20: built-result review 01 corrections: BIL-4, BIL-8, BIL-14 and BIL-35 revised, four specification tests added and seen failing, then passing; the billing migration regenerated without the unused operation `attempts` column.
- 2026-12-20: merged current `main`, migration renumbered `0025_billing`; first landing attempt refused by CI: Billing's own `test` run covered 35% (the integration suite ran only by hand) and the browser screen imported a type from the server module. Billing's `test` now runs its integration suite on a Testcontainers PostgreSQL, with tests for BIL-1, BIL-10 (Portal failure, newly stated) and BIL-35 and one dead config branch removed; the type moved to `wire.ts`; squash-merged to `main`. Owner defaults D1–D4 stand by convention until the owner changes them; the Stripe sandbox journey is NOT RUN and is left to later testing by the owner's decision.
