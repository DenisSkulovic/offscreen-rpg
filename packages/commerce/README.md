# Commerce packages

Node-only workspaces for commercial boundaries around inference: what may run, what provider expense is allowed, and (future) how customers pay. Layout follows the [foundation package conventions](../foundation/README.md): production code under `src/`, unit specs beside the files they prove, checks of the built package under `test/public/`, cross-package checks under `test/integration/` where applicable, and shared harness code under `test/fixtures/`.

## Intended owners

| Package                                    | Status                                                                                                                                | Role                                                                                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@offscreen/pricing`](pricing/)           | Active workspace ([requirements](pricing/REQUIREMENTS.md))                                                                            | The offers an account can buy and their Stripe Price binding; today one monthly membership                                                                                |
| [`@offscreen/billing`](billing/)           | Active workspace ([requirements](billing/REQUIREMENTS.md)), Stripe test mode only                                                     | Stripe Customer mapping, Checkout and Portal, verified webhooks, subscription and invoice projection, reconciliation                                                      |
| [`@offscreen/entitlements`](entitlements/) | Active workspace ([requirements](entitlements/REQUIREMENTS.md))                                                                       | Which features each account holds and within what daily limit, and operators' changes to them (no spending)                                                               |
| [`@offscreen/usage`](usage/)               | Private workspace composed by Story Play and local Offscreen Control ([exports and consumers](usage/README.md#exports-and-consumers)) | Provider expense, monetary caps, task envelopes, physical dispatch, settlement/recovery ([requirements](usage/REQUIREMENTS.md)); no customer credits or funded activation |

A test-mode monthly **membership** subscription is implemented and grants nothing; **service credits** and real **payments** are not implemented. Customer **payment** (money via Stripe), **service credits** (metered product allowance), and **provider expense** (upstream inference cost) remain independent quantities; no single ledger may conflate them.

**Schema placement:**

- Usage owns provider expense and monetary budget enforcement only. Customer credits remain a separate future product decision.
- Entitlements owns each account's features (`entitlement_feature`, `entitlement_change`).
- Pricing owns offers and tariffs.
- Billing owns customer payment and subscription lifecycle.

## Active workspace scripts

`@offscreen/usage` uses `build`, `typecheck`, `test:unit` and `test:integration`, which needs a disposable PostgreSQL; so does `@offscreen/entitlements` ([development](entitlements/README.md#development)).

Exports are listed in each package: [entitlements](entitlements/REQUIREMENTS.md#interface), [usage](usage/README.md).
