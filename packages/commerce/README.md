# Commerce packages

Node-only workspaces for commercial boundaries around inference: what may run, what provider expense is allowed, and (future) how customers pay. Layout follows the [foundation package conventions](../foundation/README.md): production code under `src/`, offline suites under `test/unit/`, cross-package checks under `test/integration/` where applicable, and shared harness code under `test/fixtures/`.

## Intended owners

| Package | Status | Role |
| --- | --- | --- |
| [`pricing`](pricing/) | README-only candidate | Product catalogue, versioned plans/offers, tariffs, Stripe Price binding |
| [`billing`](billing/) | README-only candidate | Stripe customer mapping, Checkout/Portal, invoices, webhooks, purchase outcomes |
| [`@offscreen/entitlements`](entitlements/) | Active workspace | Capability permissions, restrictions, and future account grants (no spending) |
| [`@offscreen/usage`](usage/) | Active workspace | Provider expense, budget allocation (`./budgets`), transactional reserves, dispatch, settlement, recovery and schema |

**Service credits**, **subscriptions**, and **payments** are **not implemented** in the active workspaces. Customer **payment** (money via Stripe), **service credits** (metered product allowance), and **provider expense** (upstream inference cost) remain independent quantities; no single ledger may conflate them.

**Schema placement (2026-12-02, HOR Commerce Renewal 03–04):**

- Usage owns provider expense, budget enforcement, and future service-credit accounting. Existing Storyteller **funding**, **run**, **attempt**, and **allocation** tables are future Usage ownership candidates—not Pricing or Billing tables.
- Entitlements owns capability permissions, restrictions, and future account grants.
- Pricing owns offers and tariffs.
- Billing owns customer payment and subscription lifecycle.
- **Grant** and **platform-policy** schema ownership remains **deferred** pending foreign-key reconciliation with Story Persistence. Until cutover, current financial tables and safeguards remain unchanged and authoritative.

## Active workspace scripts

| Script | `@offscreen/entitlements` | `@offscreen/usage` |
| --- | --- | --- |
| `build` | `tsc` | `tsc` |
| `typecheck` | `tsc --noEmit` | `tsc --noEmit` |
| `test` | `build` + `dist/test/unit/*.test.js` | `build` + quoted recursive `'dist/test/unit/**/*.test.js'` |
| `test:integration` | — | `build` + inference closure build + `dist/test/integration/*.test.js` |

Public export paths: `@offscreen/entitlements/{policy,resolution,dispatch-authority}`, `@offscreen/usage`, `@offscreen/usage/schema`, and `@offscreen/usage/budgets`.