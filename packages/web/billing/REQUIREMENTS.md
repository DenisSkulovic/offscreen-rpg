# packages/web/billing requirements

- **ID prefix:** `BLW`
- **Kind:** web package
- **Owns:** the [membership page](../../../docs/product/experience/membership.md): what it shows and says in every state, its buttons, and its first read on the server.
- **Does not own:** who may open the page ([Web](../../../apps/web/REQUIREMENTS.md)), whether somebody is a member and what may be started ([Billing](../../commerce/billing/REQUIREMENTS.md)), the routes ([the API](../../../apps/api/REQUIREMENTS.md)), the end of a session ([AuthN Web](../authn/REQUIREMENTS.md)).

## Purpose

Shows people their own membership, and lets them start or manage it on the payment service's own pages.
Consumers: the page `/account/billing` of `apps/web`.

## Promises

- **BLW-P1** **The page says where the membership stands, and never guesses.** It tells apart: not a member, a checkout in progress, active and when the next payment comes, ending, needing attention, and ended. It says only what the application's server told it. When it could not learn that, or could not renew it, it says so and what the person can do.
  For: [membership page](../../../docs/product/experience/membership.md#required-behavior), [Billing](../../commerce/billing/REQUIREMENTS.md) (BIL-P6).
- **BLW-P2** **Coming back from the payment pages proves nothing.** When a payment page sends somebody back here, the page asks whether the membership changed, and until there is an answer says only that it is being confirmed. Somebody who may just have paid is not told then that they are no member, and is not offered to subscribe again, before that is known. Whoever comes by another way, such as the Back button, sees the page as on any visit.
  For: [only the payment service says it is paid](../../../docs/product/policies/membership-and-payments.md#invariants), [returning from the payment pages](../../../docs/product/experience/membership.md#required-behavior).
- **BLW-P3** **One press leads to the right payment page.** The page offers to subscribe or to manage the membership, whichever is possible, and after a membership ended also the way to its invoices. One press asks once, and nothing is asked again or later by itself. Nobody who has gone elsewhere in the application meanwhile is pulled away.
  For: [paying and managing, and never charged twice](../../../docs/product/policies/membership-and-payments.md#required-behavior), [unknown outcomes are never repeated](../../../docs/system/durability-and-recovery.md#required-behavior).
- **BLW-P4** **When it does not work, nobody has to fear for their money.** If a payment page does not open, the person reads why, or that it is not known, and nothing about their money that might be false.
  For: [an unknown outcome is never shown as success or failure](../../../docs/system/durability-and-recovery.md#required-behavior), [membership and payments](../../../docs/product/policies/membership-and-payments.md#purpose).
- **BLW-P5** **Test payments are called that.** As long as no real money moves, the page says so beside every membership it shows.
  For: [test mode](../../../docs/product/policies/membership-and-payments.md#test-mode), [membership page](../../../docs/product/experience/membership.md#required-behavior).
- **BLW-P6** **Everybody can use the page.** The keyboard keeps its place when a button waits or changes, and a screen reader hears that something is under way and what came of it.
  For: [accessibility](../../../docs/product/policies/accessibility.md#required-behavior), [the rule for every screen](../../../.agents/rules/web-interface.md#accessibility).
- **BLW-P7** **A page acts only for the person it was opened for.** If somebody else signs in meanwhile, an old page starts or shows nothing of theirs.
  For: [only your own](../../../docs/product/policies/membership-and-payments.md#invariants), [authentication](../../../docs/system/identity-and-access.md#authentication), [the API](../../../apps/api/REQUIREMENTS.md) (API-76).

## Interface

### Offers

| Name                      | Kind     | Statements                                                       |
| ------------------------- | -------- | ---------------------------------------------------------------- |
| `BillingScreen`           | screen   | BLW-2 to BLW-5, BLW-8 to BLW-30, BLW-35, BLW-36                  |
| `readBillingAddress`      | function | BLW-32, BLW-33: whether the page was opened after a payment page |
| `loadBilling`, `./server` | function | BLW-1, BLW-7: the membership for the first render                |

### Errors

Nothing is thrown. This is what the person reads.

| Error                         | Means                                        | What changed                              | Statements       |
| ----------------------------- | -------------------------------------------- | ----------------------------------------- | ---------------- |
| `not_available`, for the read | Payments are not set up here                 | Nothing                                   | BLW-15           |
| Any other failed read         | The membership is not known                  | Nothing                                   | BLW-3, BLW-16    |
| `already_subscribed`          | There is a membership already                | Nothing                                   | BLW-22           |
| `no_customer`                 | There is nothing to manage yet               | Nothing                                   | BLW-22           |
| `retry_later`                 | The payment service did not answer           | Perhaps a checkout, which charges nothing | BLW-22, BLW-24   |
| `billing_failed`              | The payment service refused to open its page | Nothing that costs money                  | BLW-22, BLW-24   |
| Any other failure of a button | Nobody can say whether it worked             | Perhaps a checkout, which charges nothing | BLW-22 to BLW-24 |

### Configuration

None: the package reads no setting; `apps/web` hands `loadBilling` the address of the API.

## Required behavior

Constrained by the [membership page](../../../docs/product/experience/membership.md#required-behavior).

### Reading the membership

- **BLW-1** `loadBilling` reads the membership on the server with the person's cookie, and the first view of the page shows it without reading it again. (no reason found)
- **BLW-7** If that read fails, for whatever reason, `loadBilling` leaves the membership out, and the screen reads it in the browser.
  Without it, a moment's fault on the server would cost the whole page. (for BLW-P1)
- **BLW-8** An answer that is not a membership view counts as a failed read; no view is ever made up. (for BLW-P1)
- **BLW-3** Until there is a membership, the screen says that it is loading; if the read fails, it says that the membership could not be loaded and offers to try again, which reads it again. (for BLW-P1)
- **BLW-15** When the API answers `not_available`, the screen says that membership is not available, and offers no action. (for BLW-P1)
- **BLW-16** When a later read fails, the membership stays, with a notice that it could not be refreshed and an offer to try again; the refresh of BLW-5 is not such a read. (for BLW-P1)

### Where it stands

- **BLW-2** The screen says what the view says: not a member; a checkout in progress; active, with the day of the next payment, which is the end of the period, or that it ends that day when it was cancelled; in need of attention (`past_due`, `unpaid`, `incomplete`); or ended. (for BLW-P1)
- **BLW-10** If a membership that has not ended is none of these, the screen says that it is not active.
  Without it, somebody whom Stripe may still charge would read that they have no membership. (for BLW-P1)
- **BLW-11** The end of the period is a date in the reader's own time zone ([DS-50](../design-system/REQUIREMENTS.md)), or "an unknown date" when the view has none.
  In another time zone, some would read the wrong day. (for BLW-P1)
- **BLW-14** While the view's mode is `test`, a notice says that no real money moves. (for BLW-P5)

### Subscribing and managing

- **BLW-12** **Subscribe** is offered only when the view allows subscribing, and **Manage membership** only when it allows managing and not subscribing. (for BLW-P3)
- **BLW-35** When the view has a subscription and allows both subscribing and managing, a quieter second button, **See your invoices**, opens the management page.
  Without it, somebody whose membership ended could not reach their invoices. (for BLW-P3)
- **BLW-36** Before **Subscribe**, the screen says that the membership renews monthly by itself and can be cancelled at any time on this page.
  That sentence describes the button, so that a screen reader reads it there.
  Without it, somebody could pay without knowing that payments go on. (for BLW-P3)
- **BLW-13** Subscribe and Manage membership are one control, so that the keyboard focus stays when the view changes which of them it is. (for BLW-P6)
- **BLW-4** Subscribe posts `/api/billing/checkout`, Manage membership and See your invoices `/api/billing/portal`, and on success the browser goes to the address in the answer. (for BLW-P3)
- **BLW-17** If the person has left the page meanwhile, the browser goes nowhere. (for BLW-P3)
- **BLW-18** An answer whose address is not `https:` counts as a failure, and the browser does not go there ([input is checked](../../../docs/system/security-boundaries.md#trust-boundaries)).
  Without it, the person could land on something that is not the payment page, and not learn that it failed. (for BLW-P3, BLW-P4)
- **BLW-19** While a request is under way, and while the browser is leaving for its address, every button of the page ignores presses, so that one press sends one request. (for BLW-P3)
- **BLW-20** Meanwhile the button keeps the keyboard focus, and the wait is announced. (for BLW-P6)
- **BLW-21** When the browser brings the page back as it was left, as its Back button can, the page reloads.
  Without it, the button would go on ignoring presses, and the page would show the membership from before. (for BLW-P1, BLW-P3)
- **BLW-22** If the request fails, the page stays and says so: each of the API's refusals in its own words, and anything else as an answer that is not known. (for BLW-P4)
- **BLW-23** The words for an unknown answer say of the pressed button only what is always true: starting a checkout charges nothing by itself, and opening the page that manages the membership changes nothing. (for BLW-P4)
- **BLW-24** After any failure the membership is read again before the button works; if that read fails too, the button works again, beside the notice of BLW-16.
  Without it, a checkout that was started after all would not show, and somebody who has a membership would still be offered to subscribe. (for BLW-P1, BLW-P3)

### Coming back

- **BLW-32** `readBillingAddress` says from the query of the page whether it was opened with `checkout=returned`, as the payment pages do after a payment and after managing, and not after cancelling ([BIL-53, BIL-72, BIL-155](../../commerce/billing/REQUIREMENTS.md)). (for BLW-P2)
- **BLW-33** In `readBillingAddress`, a parameter that is given more than once counts as not given. (no reason found)
- **BLW-5** When the page was opened this way, the screen, once it has a view, posts `/api/billing/refresh` once.
  Until that is answered it says "Confirming your membership" and shows no state and no button; being opened this way never makes a membership active. (for BLW-P2)
- **BLW-27** The answer replaces the membership read before, also when an older read is still under way, and is what the page then shows, unless BLW-29 applies. (for BLW-P1, BLW-P2)
- **BLW-29** If there is no answer, the answer is unconfirmed ([BIL-112](../../commerce/billing/REQUIREMENTS.md#best-effort)), or the membership is still a checkout in progress after it, the page says that it could not be confirmed yet and asks to reload it in a moment, and shows somebody who could subscribe neither a state nor Subscribe.
  They may have paid. (for BLW-P2)
- **BLW-30** Without a confirmed answer, somebody who could not subscribe, such as a member who comes back from Manage membership, still sees the membership as last known, with that button.
  Without it, a member would lose sight of what they have. (for BLW-P1)
- **BLW-28** "Confirming your membership" and the state that follows are announced as changes of a `status` that is on the page before them. (for BLW-P6)

### Public surface

- **BLW-6** `@offscreen/billing-web` exports at runtime exactly `BillingScreen` and `readBillingAddress`, and `@offscreen/billing-web/server` exactly `loadBilling`. (no reason found)

## Services

None: the package has no server-side logic beyond the one read of `server/billing-loader.ts`.

## Files

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                | May import from     |
| ------------- | ---------------------------------------------------- | ------------------- |
| `screens/`    | What the membership page mounts                      | `./`, `components/` |
| `components/` | The parts of the membership page                     | `./`, `hooks/`      |
| `hooks/`      | The page's commands                                  | `./`                |
| `server/`     | The server-only read the membership route does first | `./`                |
| `./`          | The public entry and the plain modules               | `screens/`          |

| File                                | Its job                                                                                                                                                                   | Must not hold                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `index.ts`                          | The root entry: exports exactly `BillingScreen` and `readBillingAddress` (BLW-6).                                                                                         | Anything but exports                                                     |
| `address.ts`                        | What the page's address says: whether the person comes back from the payment pages (BLW-32, BLW-33).                                                                      | What the page does then (`hooks/use-refresh-on-return.ts`)               |
| `queries.ts`                        | The membership read with its key, and the requests of the three commands (BLW-4, BLW-5, BLW-8, BLW-9).                                                                    | When a command is sent and what follows (`hooks/`)                       |
| `refusals.ts`                       | What is said when Subscribe or Manage membership fails, and which failed read means that payments are not set up (BLW-15, BLW-22, BLW-23).                                | What the page does after a failure (`hooks/use-membership-action.ts`)    |
| `wire.ts`                           | The schema of the address that Checkout and the Portal answer (BLW-18).                                                                                                   | The membership view's schema (`@offscreen/billing/schemas`)              |
| `components/membership-details.tsx` | The membership once it is read: the test-mode notice, the confirmation after a return and what may be shown until then (BLW-5, BLW-14, BLW-28 to BLW-30).                 | The sentence for a membership state (`components/membership-status.tsx`) |
| `components/membership-status.tsx`  | The one sentence that says where the membership stands (BLW-2, BLW-10, BLW-11).                                                                                           | Which actions the view offers (`components/membership-actions.tsx`)      |
| `components/membership-actions.tsx` | What can be pressed: Subscribe or Manage membership as one control, what is said before Subscribe, and the way to the invoices (BLW-12, BLW-13, BLW-20, BLW-35, BLW-36).  | The request (`hooks/use-membership-action.ts`)                           |
| `hooks/use-membership-action.ts`    | The command of the buttons: one at a time, leaving for the address, reading again after a failure, and reloading a page that comes back (BLW-17, BLW-19, BLW-21, BLW-24). | The wording of a refused action (`refusals.ts`)                          |
| `hooks/use-refresh-on-return.ts`    | The one confirmation after a return, whose answer replaces the membership read before; an unconfirmed one counts as none (BLW-5, BLW-27, BLW-29).                         | Subscribe or Manage membership (`hooks/use-membership-action.ts`)        |
| `screens/billing-screen.tsx`        | The membership page: loading, unavailable, failed, or the membership (BLW-3, BLW-15, BLW-16).                                                                             | What is shown of a membership (`components/membership-details.tsx`)      |
| `server/billing-loader.ts`          | `loadBilling`: the server-only read that fills the first render (BLW-1, BLW-7).                                                                                           | What the page says after a failed read (`screens/billing-screen.tsx`)    |
| `server/index.ts`                   | The `server` entry: exports exactly `loadBilling` (BLW-6).                                                                                                                | Anything but exports                                                     |

## Owned data

None: nothing is stored; the membership lives in the browser's memory under the session scope.

## Invariants

- **BLW-9** The read and the three requests carry the owner tag of the session that the page was opened under ([API-23](../../../apps/api/REQUIREMENTS.md)). (for BLW-P7)
- **BLW-25** Neither the request of a button nor the one of BLW-5 is sent again by itself, or kept to be sent when the connection returns ([AW-35](../authn/REQUIREMENTS.md)). (for BLW-P3)
- **BLW-26** The requests of the buttons and of BLW-5 run as commands of the session scope: a refused session ends the scope ([AW-17](../authn/REQUIREMENTS.md)), and the end of the scope cancels them ([AW-19](../authn/REQUIREMENTS.md)).
  Without it, somebody whose session has ended would read that the outcome is not known, instead of that they have to sign in again. (for BLW-P4, BLW-P7)

## Bounds

None: the package limits no quantity itself; [web-http](../http/REQUIREMENTS.md) (WH-14, WH-22) bounds the time and size of a request.

## Best effort

None: whatever is not done is said on the page.

## Concerns

| Concern                   | Answer                                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Authorization             | BLW-9, BLW-12; the API decides for whom and what                                                                        |
| Untrusted input           | BLW-8, BLW-18, BLW-32, BLW-33                                                                                           |
| Secrets and personal data | BLW-1, BLW-9: the cookie goes only from the server's read to the API; the page holds no payment details                 |
| Concurrent calls          | BLW-19, BLW-27                                                                                                          |
| Repetition and retry      | BLW-5, BLW-24, BLW-25                                                                                                   |
| A dependency fails        | BLW-3, BLW-7, BLW-15, BLW-16, BLW-22, BLW-29, BLW-30                                                                    |
| Atomicity                 | None: the page changes nothing itself; each request is one call of the API.                                             |
| Retention and erasure     | None: nothing is stored.                                                                                                |
| Telemetry                 | None: the package records nothing; `apps/web` reports what breaks.                                                      |
| Paid or external calls    | BLW-19, BLW-25: a checkout charges nothing by itself; [Billing](../../commerce/billing/REQUIREMENTS.md) keeps it to one |

## Not required

- Deciding who is a member, and starting at most one membership: [Billing](../../commerce/billing/REQUIREMENTS.md).
- Card details, invoices, cancelling and a change of the payment method: the payment service's own pages ([membership page](../../../docs/product/experience/membership.md#not-required)).
- The link to this page: [AuthN Web](../authn/REQUIREMENTS.md), on the account page.

## Open questions

### Defects to fix

- **Defect:** the membership page does not say what the membership costs. Target, decided by the owner: it shows the price, read from Stripe so that it is always the right one, and a member sees the amount of the next payment; when it cannot be read, the page says so. [Billing](../../commerce/billing/REQUIREMENTS.md) has to give the price in its view first. Decides: the tech lead, when. Waits: BLW-10, BLW-12 ([#379](https://github.com/DenisSkulovic/offscreen-rpg/issues/379)).

### Questions for the owner

None was found.

### For the tech lead to find out

- **Needs clarification:** what goes wrong without these two? The first read is made on the server, which only shows the membership sooner, and no page sets a speed; and a return that stands twice in the address of the page does not count. Recommended: keep the first, which is [the rule for every page](../../../.agents/rules/web-data.md), and drop the second from this set. Decides: the tech lead. Waits: BLW-1, BLW-33.
- **Needs clarification:** what goes wrong when the package exports one more name? It is [Admin's question](../../domain/admin/REQUIREMENTS.md#for-the-tech-lead-to-find-out) for all sets. Decides: the tech lead. Waits: BLW-6.
