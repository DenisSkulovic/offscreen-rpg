# Billing web requirements

Component requirements of `@offscreen/billing-web`, ID prefix `BLW`. **Owns:** the [membership page](../../../docs/product/experience/membership.md)'s screen, its loader and its two actions. **Does not own:** the route and its access boundary (`apps/web`), the view's schema and meaning ([Billing](../../commerce/billing/REQUIREMENTS.md) BIL-21, BIL-28), the API routes ([API-76](../../../apps/api/REQUIREMENTS.md)) or the transport ([web-http](../http/REQUIREMENTS.md)). The source map is in the [README](README.md).

## Purpose

Show the participant their own membership and let them start or manage it on Stripe's pages. Consumer: `apps/web` at `/account/billing`.

## Required behavior

- **BLW-1** `loadBilling(request)` reads `GET /api/billing` on the server with the participant's cookie and owner tag and returns `{ status: 'ready', view }`, `{ status: 'unavailable' }` when the API answers `404` (billing not configured), or `{ status: 'error' }` on any other failure. It never invents a view.
- **BLW-2** `BillingScreen` shows, from the view: not a member with **Subscribe**; a checkout in progress, still with Subscribe; active with the period end, and "ends on" when it cancels at period end, with **Manage membership**; needing attention (`past_due`, `unpaid`, `incomplete`) with Manage membership; ended with Subscribe. Manage membership appears only when the view allows managing, Subscribe only when it allows subscribing. The test-mode notice is shown while the view's mode is `test`.
- **BLW-3** For `unavailable` the screen says membership is not available and shows no action; for `error` it says the membership could not be loaded and offers to try again.
- **BLW-4** Subscribe posts `/api/billing/checkout` and Manage membership `/api/billing/portal`, each with the owner tag, and on success sends the browser to the returned URL. While a request is in flight its button is disabled, so one click sends one request. A refusal is shown as a message and the page stays.
- **BLW-5** When the page is opened with `checkout=returned`, the screen posts `/api/billing/refresh` once, shows "confirming your membership" until it answers, and then shows the refreshed view. Opening the page this way never shows the membership as active by itself.
- **BLW-6** `@offscreen/billing-web` exports exactly `BillingScreen` and, from `./server`, `loadBilling`.
