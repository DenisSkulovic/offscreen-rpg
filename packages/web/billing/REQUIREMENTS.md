# Billing web requirements

Component requirements of `@offscreen/billing-web`, ID prefix `BLW`. **Owns:** the [membership page](../../../docs/product/experience/membership.md)'s screen, its loader and its two actions. **Does not own:** the route and its access boundary (`apps/web`), the view's schema and meaning ([Billing](../../commerce/billing/REQUIREMENTS.md) BIL-21, BIL-28), the API routes ([API-76](../../../apps/api/REQUIREMENTS.md)) or the transport ([web-http](../http/REQUIREMENTS.md)). The source map is [Files](#files).

## Purpose

Show the participant their own membership and let them start or manage it on Stripe's pages. Consumer: `apps/web` at `/account/billing`.

## Required behavior

- **BLW-1** `loadBilling(request)` reads `GET /api/billing` on the server with the participant's cookie and owner tag and returns `{ status: 'ready', view }`, `{ status: 'unavailable' }` when the API answers `404` (billing not configured), or `{ status: 'error' }` on any other failure. It never invents a view.
- **BLW-2** `BillingScreen` shows, from the view: not a member with **Subscribe**; a checkout in progress, still with Subscribe; active with the period end, and "ends on" when it cancels at period end, with **Manage membership**; needing attention (`past_due`, `unpaid`, `incomplete`) with Manage membership; ended with Subscribe. Manage membership appears only when the view allows managing, Subscribe only when it allows subscribing. The test-mode notice is shown while the view's mode is `test`.
- **BLW-3** For `unavailable` the screen says membership is not available and shows no action; for `error` it says the membership could not be loaded and offers to try again.
- **BLW-4** Subscribe posts `/api/billing/checkout` and Manage membership `/api/billing/portal`, each with the owner tag, and on success sends the browser to the returned URL, unless the participant has left the page in the meantime. While a request is in flight its button is disabled, so one click sends one request. A refusal is shown as a message and the page stays. Both requests, and the one of BLW-5, run as commands of the session scope: a refused session ends the scope ([AW-17](../authn/REQUIREMENTS.md)), the scope's abort signal cancels them ([AW-19](../authn/REQUIREMENTS.md)), and none is retried or held to be sent later.
- **BLW-5** When the page is opened with `checkout=returned`, the screen posts `/api/billing/refresh` once, shows "confirming your membership" until it answers, and then shows the refreshed view. While the answer is still a checkout in progress, or there is none, it says that the membership could not be confirmed yet and offers no Subscribe: the participant may have paid. A member, who also comes back this way from Manage membership ([BIL-10](../../commerce/billing/REQUIREMENTS.md)), then still sees the membership as last known, with Manage membership. Opening the page this way never shows the membership as active by itself.
- **BLW-6** `@offscreen/billing-web` exports exactly `BillingScreen` and, from `./server`, `loadBilling`.

## Files

Billing Web is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder     | Holds                                                | May import from |
| ---------- | ---------------------------------------------------- | --------------- |
| `screens/` | What the membership page mounts                      | `./`, `hooks/`  |
| `hooks/`   | The page's commands                                  | `./`            |
| `server/`  | The server-only read the membership route does first | `./`            |
| `./`       | The public entry and the plain modules               | `screens/`      |

| File                             | Its job                                                                                                                               | Must not hold                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `index.ts`                       | The root entry: exports exactly `BillingScreen` (BLW-6).                                                                              | Anything but exports                                                  |
| `billing.types.ts`               | `BillingLoad`: what the server read hands the screen (BLW-1, BLW-3).                                                                  | How the answers of the API become one (`server/billing-loader.ts`)    |
| `membership-status.ts`           | The one sentence that says where the membership stands (BLW-2).                                                                       | Which actions the view offers (`screens/billing-screen.tsx`)          |
| `refusals.ts`                    | What the participant is told when Subscribe or Manage membership fails (BLW-4).                                                       | What the page does after a failure (`hooks/use-membership-action.ts`) |
| `hooks/use-membership-action.ts` | The Subscribe or Manage membership request, and leaving for the returned address (BLW-4).                                             | The wording of a refused action (`refusals.ts`)                       |
| `hooks/use-refresh-on-return.ts` | The one confirmation after Checkout and the view it answers, with what it says when that fails (BLW-5).                               | Subscribe or Manage membership (`hooks/use-membership-action.ts`)     |
| `wire.ts`                        | The API's billing path and the schema of the address that Checkout and the Portal answer (BLW-4).                                     | The membership view's schema (`@offscreen/billing/schemas`)           |
| `screens/billing-screen.tsx`     | The membership page: which state is shown, the two actions, the test-mode notice and the reload after a failed load (BLW-2 to BLW-5). | The sentence for a membership state (`membership-status.ts`)          |
| `server/billing-loader.ts`       | `loadBilling`: the server-only read of the membership view and what each failure means (BLW-1).                                       | What the page says for each result (`screens/billing-screen.tsx`)     |
| `server/index.ts`                | The `server` entry: exports exactly `loadBilling` (BLW-6).                                                                            | Anything but exports                                                  |
