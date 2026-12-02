# HOR Commerce Renewal 03 | Pricing and Billing boundaries

**When:** 2026-12-02  
**Baseline:** `a2a42277d8a4a209c0ce35d4dcc144442569f9cd`  
**Authority:** owner HOR direct-main exception  
**Scope:** README-only architectural reservations for `packages/commerce/pricing` and `packages/commerce/billing`; update `packages/commerce/README.md` and `packages/README.md` to name the four intended commerce owners (pricing, billing, entitlements, usage). No manifest, source, schema, lockfile, dependency, or runtime changes. Development remains frozen.

## Integrated

- `packages/commerce/pricing/README.md`: catalogue, plans/offers, tariffs, Stripe Price binding; excludes payment, entitlements, usage custody.
- `packages/commerce/billing/README.md`: Stripe customer mapping, Checkout/Portal, subscription/invoice lifecycle, idempotent webhooks, official SDK; verified outcomes for entitlements/usage; excludes direct usage balance mutation.
- Documented: payment vs service credits vs provider expense as independent quantities; subscriptions with included credits plus optional prepaid purchases (no unrestricted postpaid); financial schema relocation deferred until Story Persistence renewal; legacy financial tables unchanged.
- `packages/commerce/README.md`: four-owner table and architectural decision block.
- `packages/README.md`: inventory README-only list and longer-term commerce rows retargeted.

## Verification

| Gate | Result |
| --- | --- |
| `git diff --check` | PASS |
| Source / schema / lockfile | **unchanged** (documentation only) |

## Publication

Published SHA: `0f201757039e923e2df5092693d85f53b53e34e7` (HOR scope); receipt SHA fix on `90ba000902803814f511a0faaf0a6e55b848eb91` (`origin/main` equals local HEAD at push).