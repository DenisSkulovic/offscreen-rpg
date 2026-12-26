# Authentication screens requirements

Component requirements of `@offscreen/authn-web`, ID prefix `AW`. **Owns:** the browser side of signing in and out, the account screen with the participant's personal settings, and the owner scope that confines every page's private browser state to one session. **Does not own:** sessions, the provider exchange, trusted origins and display-settings storage ([Authn](../../platform/authn/REQUIREMENTS.md)); the server-side session read and the redirect to sign-in ([WEB-10 to WEB-15](../../../apps/web/REQUIREMENTS.md)); how the settings are applied to a page ([WEB-50](../../../apps/web/REQUIREMENTS.md), [DS-8](../design-system/REQUIREMENTS.md)); keeping what a visitor typed before signing in (the screen that holds the text, today [stories-web](../stories/REQUIREMENTS.md)). The files are listed under [Files](#files); development notes and known gaps are in the [README](README.md).

## Purpose

Let a visitor sign in and out honestly, let a participant see their account and set their personal settings once for everywhere, and guarantee that no page shows, keeps or sends private data under a session other than the one that rendered it. Consumers: the sign-in, account and every authenticated and operator page of `apps/web`; every feature web package, which runs inside the owner scope.

## Required behavior

**Signing in.** Constrained by [signing in](../../../docs/product/experience/first-contact.md#signing-in) and [authentication](../../../docs/system/identity-and-access.md#authentication).

- **AW-1** The sign-in screen offers sign-in only through the external account provider ([AN-6](../../platform/authn/REQUIREMENTS.md)).
- **AW-2** Activating sign-in starts at most one provider sign-in while one is pending; the control shows and announces that it is pending, keeps the keyboard focus and ignores further presses ([DS-43](../design-system/REQUIREMENTS.md)). When the browser brings back the page as it was left, as its Back button can, the page reloads, so sign-in is offered again.
- **AW-3** If sign-in cannot start, the screen stays, says so in an alert and lets the visitor try again.
- **AW-4** When the provider sign-in fails or is abandoned, the visitor returns to the sign-in page with the failure notice (`error=signin`, [WEB-15](../../../apps/web/REQUIREMENTS.md)) and with the same return destination, so a further attempt still returns them where they were. This package alone reads and writes what that page's address says: `readSignInAddress` gives, from the page's query, whether to show the notice and the destination of AW-5. A parameter given more than once counts as not given. (not built: the notice does not appear, because Better Auth adds its own `error` to the address, and a parameter given twice counts as not given)
- **AW-5** A sign-in returns to the destination it was given only when that destination is a path on Web's own origin: one leading `/`, no second `/` or `\` after it in any decoding, no scheme, no dot segment and no control character. Any other value, and no value, returns to the home page. The same rule decides where the sign-in page sends a visitor who is already signed in (WEB-58), and its one implementation is exported for that.
- **AW-30** When a sign-in comes back because the account is closed, the sign-in page says that the account is closed, not only that signing in failed ([AN-96](../../platform/authn/REQUIREMENTS.md)). (not built)

**Signing out.** Constrained by [authentication](../../../docs/system/identity-and-access.md#authentication): sign-out reports success only after revocation is confirmed.

- **AW-6** Sign-out leaves for the sign-in page, by a full document load that discards all private browser state, only after the server confirms the session was revoked, also when the person has gone to another page of the application meanwhile. When the browser brings back the page that was left, as its Back button can, the page reloads, whichever page it was, so nothing of the ended session is shown.
- **AW-7** If sign-out is refused, fails or its outcome is unknown, the page stays, says in an alert that sign-out could not be confirmed and offers it again; it never navigates as if signed out. Sign-out runs as a command of the owner scope: a refused session ends the scope (AW-17), and the scope's end cancels it (AW-19).
- **AW-8** Sign-out starts at most one request while one is pending; it shows and announces that it is pending, keeps the keyboard focus and ignores further presses, as in AW-2.
- **AW-29** Sign-out carries the owner tag of the page it was pressed on, so that an old page cannot end the session of somebody who has signed in since ([AN-94](../../platform/authn/REQUIREMENTS.md)). (not built)

**Account and personal settings.** Constrained by [personal settings](../../../docs/product/experience/settings.md#personal-settings) and its [accessibility](../../../docs/product/experience/settings.md#accessibility).

- **AW-9** The account screen shows the signed-in person's name and email from the current-user read, the name in the direction of its own script, the sign-out action, and a link to their membership page ([getting around](../../../docs/product/experience/getting-around.md)); the header around it leads everywhere else.
- **AW-10** The account screen lets the participant set each personal setting the product names (color scheme with System as default, text size, contrast, reduced motion, sound and no-art) and shows each setting's current value from the account. (not built)
- **AW-11** Before a setting change is saved, the screen shows what it changes. (not built)
- **AW-12** A setting change is sent once and shown as saved only after the server confirms it; a refusal is shown as not saved and an unknown outcome as not confirmed, and none of them is retried automatically. (not built)
- **AW-13** After a confirmed save, the current page re-renders from the server with the new settings applied, without a manual reload. (not built)
- **AW-14** Every sign-in, sign-out and settings control is operable by keyboard and screen reader, with visible focus, and the sign-in and sign-out controls have a touch target of at least 44 by 44 CSS pixels ([accessibility](../../../.agents/rules/web-interface.md#accessibility)).

**The owner scope.** Constrained by [authentication](../../../docs/system/identity-and-access.md#authentication): a browser never applies a response or sends a command under a different session than the one that rendered the page; the stack rule for [state and data](../../../.agents/rules/web-data.md#one-persons-data).

- **AW-15** The owner scope gives all private browser data rendered for one session incarnation (its owner tag) one query cache, shared by the pages of that incarnation and by no other.
- **AW-16** When a page is rendered for an owner tag other than its scope's, the page shows nothing private, the scope clears its cache, cancels its reads, aborts its running commands and reloads the document once.
- **AW-17** When any read or command under the scope is refused with `401`, or `409` `web_owner_changed`, the scope removes every private view and its cached data, cancels its reads and aborts its running commands, never sends the refused command again, and shows a notice that asks the person to reload. It never reloads by itself, and concurrent refusals produce one notice.
- **AW-18** The scope's notice is a page of its own, with one `main` and one `h1`, and the scope moves focus to the notice when it shows it.
- **AW-26** When the scope ends while a command is running or its outcome is unconfirmed, its notice says that the command may or may not have taken effect, never that it failed ([unknown outcomes](../../../docs/system/durability-and-recovery.md#required-behavior)). (not built: only a command still running is reported; an unconfirmed outcome a feature package has recorded is not)
- **AW-19** Every command run under the scope receives an abort signal that is aborted when the scope ends. The type of what a command receives is declared once, by this package, so no feature checks it again.
- **AW-20** The scope sets the policy of reads and commands once. A read is fresh for 30 seconds and is retried once, only after a transient failure ([WH-28](../http/REQUIREMENTS.md)). A command is never retried and never waits for the network: issued offline, it runs at once and fails, and nothing sends it on reconnect ([durability and recovery](../../../docs/system/durability-and-recovery.md#required-behavior)). A feature states only its exceptions.
- **AW-21** Any other failure is left to the owning feature: it does not end the scope or clear its cache.
- **AW-22** Feature packages decide whether a failure is an owner refusal through `isOwnerRefusal` from `@offscreen/web-http` ([WH-23](../http/REQUIREMENTS.md)), not a copy of the rule. This package uses that same export.

## Files

Authentication screens are exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                              | May import from           |
| ------------- | ------------------------------------------------------------------ | ------------------------- |
| `screens/`    | What the sign-in and account pages mount                           | `./`, `components/`       |
| `components/` | The sign-in and sign-out controls and the owner scope              | `./`, `hooks/`            |
| `hooks/`      | The sign-in and sign-out commands, and a page's place in the scope | `./`                      |
| `testing/`    | What only the tests of other packages use                          | `./`                      |
| `./`          | The public entry, the vendor client and the plain modules          | `components/`, `screens/` |

| File                             | Its job                                                                                                                                                                 | Must not hold                                                                                                       |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                       | The root entry: exports exactly the two screens, the owner scope, the page identity, the reading of the sign-in address and the return-destination rule (AW-22, AW-27). | Anything but exports                                                                                                |
| `address.ts`                     | What the sign-in page's address says, and the address a failed provider sign-in comes back to (AW-4, AW-5).                                                             | The rule for an acceptable destination (`return-destination.ts`)                                                    |
| `auth-client.ts`                 | The one Better Auth browser client, on Web's own `/api/auth` (AW-1, AW-6).                                                                                              | What a sign-in or sign-out does with its answer (`hooks/use-sign-in.ts`, `hooks/use-sign-out.ts`)                   |
| `return-destination.ts`          | Which return destination is a path on Web's own origin in every decoding (AW-5).                                                                                        | Where a visitor goes without one (`address.ts`)                                                                     |
| `scope-defaults.ts`              | The policy of reads and commands under the scope, and the type of what a command receives (AW-19, AW-20).                                                               | A feature's exception (the feature's `queries.ts`), or which failure is transient (`@offscreen/web-http`)           |
| `components/owner-scope.tsx`     | The owner scope: one query cache per session incarnation, how it ends, what it aborts and the notice it shows (AW-15 to AW-21, AW-26).                                  | Which failure is an owner refusal (`@offscreen/web-http`) or the policy of reads and commands (`scope-defaults.ts`) |
| `components/page-identity.tsx`   | A page's content, shown only under the scope of the session it was rendered for (AW-16).                                                                                | When another session ends the scope (`hooks/use-page-scope.ts`)                                                     |
| `components/sign-in-button.tsx`  | The provider sign-in control and its wording, on the design system's ActionButton (AW-1 to AW-3, AW-14).                                                                | The request and its guard (`hooks/use-sign-in.ts`)                                                                  |
| `components/sign-out-button.tsx` | The sign-out control and its wording, on the design system's ActionButton (AW-6 to AW-8, AW-14).                                                                        | The request and leaving the page (`hooks/use-sign-out.ts`)                                                          |
| `hooks/use-page-scope.ts`        | The context of the current scope, and whether a page belongs to it: a page of another session ends the scope (AW-16).                                                   | What ending the scope does (`components/owner-scope.tsx`)                                                           |
| `hooks/use-sign-in.ts`           | One provider sign-in at a time, which returns to the destination it is given; outside the owner scope, so without a query client (AW-1 to AW-4).                        | Reading the address (`address.ts`)                                                                                  |
| `hooks/use-sign-out.ts`          | The sign-out command: one at a time, leaving only after the server confirms, and reloading a page that comes back (AW-6 to AW-8).                                       | Clearing the scope's cache (`components/owner-scope.tsx`): the new document does it                                 |
| `screens/account-screen.tsx`     | The account page: the person's name and email, the membership link and the sign-out control (AW-9).                                                                     | The sign-out request (`components/sign-out-button.tsx`)                                                             |
| `screens/sign-in-screen.tsx`     | The sign-in page: the failure notice, the provider control and the way home (AW-1, AW-4, AW-14).                                                                        | Reading the address for the notice (`address.ts`)                                                                   |
| `testing/index.ts`               | The `./testing` entry: the query client of a feature package's tests (AW-27, AW-28).                                                                                    | A policy of its own (`scope-defaults.ts`)                                                                           |

## Invariants

- **AW-23** This package writes nothing to browser storage and never reads, renders or sends the session credential; the credential stays in its HTTP-only cookie.
- **AW-24** Browser code imports only the browser-safe schemas of [Authn](../../platform/authn/REQUIREMENTS.md) and no server module. (inspection)
- **AW-25** Pages, titles, links, notices and controls are the design system's parts in their own variants and sizes, without local restyling. (inspection)
- **AW-27** `@offscreen/authn-web` exports exactly `AccountScreen`, `OwnerScope`, `PageIdentity`, `SignInScreen`, `readSignInAddress` (AW-4) and `returnDestination` (AW-5: the accepted destination, or `undefined`) at runtime, and nothing else. `@offscreen/authn-web/testing` exports exactly `scopedQueryClient` (AW-28).
- **AW-28** `scopedQueryClient` gives the tests of feature packages a query client with the scope's own policy and command signal (AW-19, AW-20); the signal is the test's when it passes one. Only the wait before a retry is shorter.

## Not required

- Password accounts, account creation forms and password recovery: sign-in is through the provider only ([first contact](../../../docs/product/experience/first-contact.md#not-required)).
- Self-service deletion or export of personal data: handled by authorized people, and no unit exposes erasure until it is decided ([privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure)).
- Cross-site request forgery protection: the server's trusted-origin check and cookie attributes ([Authn](../../platform/authn/REQUIREMENTS.md)).
- Storing and validating settings, and rendering them on the first paint: [Authn](../../platform/authn/REQUIREMENTS.md) (AN-54 to AN-56, AN-70) and [WEB-50](../../../apps/web/REQUIREMENTS.md).
- A story's own adjustments menu: the story screen ([settings, a story's adjustments](../../../docs/product/experience/settings.md#a-storys-adjustments)).
