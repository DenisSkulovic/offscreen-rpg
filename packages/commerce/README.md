# Commerce packages

Node-only workspaces for commercial boundaries around inference: what may run, what credits apply, and (future) how customers pay. Layout follows the [foundation package conventions](../foundation/README.md): production code under `src/`, offline suites under `test/unit/`, cross-package checks under `test/integration/` where applicable, and shared harness code under `test/fixtures/`.

## Intended owners

| Package | Status | Role |
| --- | --- | --- |
| [`pricing`](pricing/) | README-only candidate | Product catalogue, versioned plans/offers, tariffs, Stripe Price binding |
| [`billing`](billing/) | README-only candidate | Stripe customer mapping, Checkout/Portal, invoices, webhooks, purchase outcomes |
| [`@offscreen/entitlements`](entitlements/) | Active workspace | Pure entitlement, restriction and dispatch-authority resolution (no spending) |
| [`@offscreen/usage`](usage/) | Active workspace | Budget allocation (`./budgets`), transactional reserves, dispatch, settlement, recovery and schema |

**Architectural decisions (2026-12-02, HOR Commerce Renewal 03):**

- Customer **payment** (money via Stripe), **service credits** (metered product allowance), and **provider expense** (upstream inference cost) are independent quantities; no single ledger may silently conflate them.
- Initial commercial model: **subscriptions with included credits** and optional **prepaid credit purchases**; no unrestricted postpaid spending against provider balances.
- Relocation of legacy financial schema into future `pricing` / `billing` workspaces is **deferred** until Story Persistence renewal resolves existing FK dependencies. Until cutover, current financial tables and safeguards remain unchanged and authoritative.

## Active workspace scripts

| Script | `@offscreen/entitlements` | `@offscreen/usage` |
| --- | --- | --- |
| `build` | `tsc` | `tsc` |
| `typecheck` | `tsc --noEmit` | `tsc --noEmit` |
| `test` | `build` + `dist/test/unit/*.test.js` | `build` + quoted recursive `'dist/test/unit/**/*.test.js'` |
| `test:integration` | — | `build` + inference closure build + `dist/test/integration/*.test.js` |

Public export paths: `@offscreen/entitlements/{policy,resolution,dispatch-authority}`, `@offscreen/usage`, `@offscreen/usage/schema`, and `@offscreen/usage/budgets`.