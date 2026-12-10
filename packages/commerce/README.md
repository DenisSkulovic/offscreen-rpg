# Commerce packages

Node-only workspaces for commercial boundaries around inference: what may run, what provider expense is allowed, and (future) how customers pay. Layout follows the [foundation package conventions](../foundation/README.md): production code under `src/`, offline suites under `test/unit/`, cross-package checks under `test/integration/` where applicable, and shared harness code under `test/fixtures/`.

## Intended owners

| Package | Status | Role |
| --- | --- | --- |
| [`pricing`](pricing/) | README-only candidate | Product catalogue, versioned plans/offers, tariffs, Stripe Price binding |
| [`billing`](billing/) | README-only candidate | Stripe customer mapping, Checkout/Portal, invoices, webhooks, purchase outcomes |
| [`@offscreen/entitlements`](entitlements/) | Active workspace | Capability permissions, restrictions, and future account grants (no spending) |
| [`@offscreen/usage`](usage/) | Private workspace composed by Story Play and local Offscreen Control ([exports and consumers](usage/README.md#exports-and-consumers)) | Provider expense, monetary caps, task envelopes, physical dispatch, settlement/recovery ([requirements](usage/REQUIREMENTS.md)); no customer credits or funded activation |

**Service credits**, **subscriptions**, and **payments** are **not implemented** in the active workspaces. Customer **payment** (money via Stripe), **service credits** (metered product allowance), and **provider expense** (upstream inference cost) remain independent quantities; no single ledger may conflate them.

**Schema placement:**

- Usage owns provider expense and monetary budget enforcement only. Customer credits remain a separate future product decision.
- Entitlements owns capability permissions, restrictions, and future account grants.
- Pricing owns offers and tariffs.
- Billing owns customer payment and subscription lifecycle.
- **Grant** and **platform-policy** schema ownership is an open question that depends on foreign-key reconciliation with story persistence.

## Active workspace scripts

`@offscreen/usage` uses `build`, `typecheck`, `test` (offline unit) and a separate native `test:integration` that is not part of any routine run.

| Script | `@offscreen/entitlements` |
| --- | --- |
| `build` | `tsc` |
| `typecheck` | `tsc --noEmit` |
| `test` | tests compiled into `build/test/unit/*.test.js` |

Public export path: `@offscreen/entitlements` (root: the pure account-eligibility evaluator). Usage exports are listed in its [README](usage/README.md).
