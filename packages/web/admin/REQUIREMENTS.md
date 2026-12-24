# Admin Web requirements

Component requirements of `@offscreen/admin-web`, ID prefix `ADW`. **Owns:** the operator screens of Offscreen Control: the account lists, an account's figures, and the forms that change an account's limit and features and freeze or unfreeze spending, with what each shows and refuses to show. **Does not own:** authorization, concealment, audit, financial validity and the outcome codes ([Admin](../../domain/admin/REQUIREMENTS.md), [Usage](../../commerce/usage/REQUIREMENTS.md)); admission to the area before anything renders ([WEB-16 to WEB-18](../../../apps/web/REQUIREMENTS.md)); the session fence ([AW-15 to AW-21](../authn/REQUIREMENTS.md)). The source map and known gaps are in the [README](README.md).

## Purpose

Give a designated operator an honest view of the accounts they were granted and a safe way to change one account's spending limit and features and to stop spending, so they can answer "why can't this participant continue?" ([accounts and spending](../../../docs/product/experience/operator-accounts-and-spending.md#purpose)). Consumer: the `/control` routes of `apps/web`.

## Required behavior

**Admission.** Constrained by [operator and developer access](../../../docs/system/identity-and-access.md#operator-and-developer-access) and the [Admin entry](../../domain/admin/REQUIREMENTS.md#required-behavior).

- **ADW-1** The server admission check answers admitted only when the API's entry read succeeds, matches its schema and lists `control.enter`; it answers refused for `403` or `404`, and unavailable for every other outcome, including a deadline and a malformed body.
- **ADW-2** The unavailable screen shows that Control is unavailable and nothing from any account.

**Finding an account.** Constrained by [finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account).

- **ADW-3** The list shows exactly the accounts the API returns, filtered only in the browser, with a shortcut to the operator's own account only when it is among them.
- **ADW-4** When the API returns no account, the list says nothing is granted and shows no count.
- **ADW-5** A refused (`403`) and a missing (`404`) account read the same, "not available", without saying which; so does a refused or missing next page of spending, and that mode's spending read before is then not shown. The account page asks for the name and creation time only of the operator's own account, the only one the local profile grants them for; for any other it says the summary is not available without asking for it.

**Reading spending.** Constrained by [reading spending](../../../docs/product/experience/operator-accounts-and-spending.md#reading-spending).

- **ADW-6** The account page shows the scripted and the live mode separately: for each, every active limit of the account and of the platform with what it covers (all spending, a kind of usage, a supplier or a model), its window and version, the current period's end when it has one, and the settled, held, counted and remaining amounts; and the account's spending by scope one page at a time, with a control for the next page; scripted amounts are labelled as never real money. When part of a mode's spending is an estimate that may still change, one line beside the spending says so with its amount; when none is, nothing is said.
- **ADW-7** Amounts are shown exactly from their integer microdollar text, signed, without rounding; negative headroom stays negative ([exact amounts](../../../docs/system/financial-integrity.md#invariants)).
- **ADW-8** A limit that is not set reads "not set", never zero; a mode without limits and a missing account are each shown as what they are; a missing account shows no figure and still offers the change form, whose change creates the account.
- **ADW-9** While a read is loading, the screen says so; if it fails, it says the figures are unavailable and offers a retry; it never shows a failed or unread figure as zero.
- **ADW-10** Figures kept after a failed refresh are labelled with the time they were read. Every instant a Control screen shows, that one and the time the figures were observed included, is in the operator's local date and time.

**Setting the limit.** Constrained by [setting the limit](../../../docs/product/experience/operator-accounts-and-spending.md#setting-the-limit), [the result of an action is shown as it actually is](../../../docs/product/policies/operator-authority.md#acting) and the Admin allowance change, replay and outcomes.

- **ADW-11** The change form appears only when the operator holds an allowance grant; whether this account may be changed is decided by the server.
- **ADW-12** The form sets the whole lifetime limit of one named mode, not an increment, and names that mode in its outcome.
- **ADW-13** An amount is accepted only as a plain non-negative USD amount with at most six decimal places, converted to microdollars without floating point; anything else cannot be submitted and the field says why.
- **ADW-14** A reason is required and starts empty.
- **ADW-15** A limit below what the mode already counts (settled plus held) needs explicit confirmation that those amounts remain owed.
- **ADW-16** A preview of remaining headroom is computed from the figures on screen and labelled as a preview, not a reservation.
- **ADW-17** While a read is running or has failed, no new change can be submitted.
- **ADW-18** A new change gets a new command identity and the account (or that there is none), mode and limit version just read.
- **ADW-19** A change is shown as saved only from an acknowledged receipt (`applied` or `sameCommand`), and the figures are then read again.
- **ADW-20** A definite refusal named by Admin's outcomes (`invalid_request`, `allowance_revision_mismatch`, `allowance_command_conflict`, `allowance_unavailable`, `not_available`, `unavailable`) is shown as not saved, followed by a fresh read.
- **ADW-21** Every other failure (`outcome_unknown`, a lost response, an unreadable or unexpected success) is shown as not confirmed, locks the form, and offers a retry that sends the identical command: the same identity and the same body.
- **ADW-22** A change belongs to one account: a refresh that shows another account, or none where there was one, discards the draft, its confirmation, its outcome and its retry; an account appearing where there was none empties the draft and keeps the outcome and the retry. Within the account, a refresh that shows another version of the chosen mode's limit empties the draft and its confirmation; an unconfirmed change survives every refresh.
- **ADW-23** While a change is sending or unconfirmed, leaving the page asks for confirmation.
- **ADW-24** After the operator submits a change, focus moves to its outcome when the outcome arrives, and the outcome is announced.

**Usage accounts and freezing.** Constrained by [finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account) and the Admin [freeze and usage accounts](../../domain/admin/REQUIREMENTS.md#required-behavior).

- **ADW-34** The list page also lists Usage's account records one page at a time, with a control for the next page and one back to the first: each by its user ID, linking to that account's page, with when it was created, whether it is frozen, and each mode's allowance ("not set" when there is none) and spent money, with the line of ADW-6 when part of it is an estimate that may still change. The operator's own is marked; no name or email is shown; a refused read says the list is not available.
- **ADW-35** The account page shows whether that account's spending is frozen and whether the whole platform's is, each with its last change (who, when and why) or that there was none. An operator holding the allowance grant can freeze or unfreeze the account there, and one holding the platform freeze grant sees the platform's state on the list page and can freeze or unfreeze it: one button opening an ordinary dialog that says what the change does and requires a reason, and nothing more. The dialog of an unfreeze never promises calls that the other freeze still stops: an account's says so when the platform is frozen, and the platform's that accounts frozen themselves stay frozen.
- **ADW-36** A freeze change gets a new command identity and the freeze version just read, names what it changes in its outcome, and follows ADW-17, ADW-19, ADW-21, ADW-23 and ADW-24; `freeze_revision_mismatch`, `freeze_command_conflict`, `invalid_request`, `not_available` and `unavailable` are shown as not saved, followed by a fresh read.

**Features.** Constrained by [features](../../../docs/product/experience/operator-accounts-and-spending.md#features).

- **ADW-25** The account page shows each feature, whether the account holds it, its limit, today's use and who last changed it, when and why. (not built: Admin has no features read and the API no route for it)
- **ADW-26** The operator can grant or revoke a feature, or set its limit, with a required reason, and sees the outcome as saved, refused or unknown under the same identity, retry and refresh rules as a limit change (ADW-18 to ADW-22). (not built: Admin has no features command and the API no route for it)

**Accessibility.** Constrained by [accessibility](../../../docs/product/policies/accessibility.md#required-behavior) and the [stack's component rules](../../../.agents/rules/stack-web.md#components).

- **ADW-27** Every control is labelled and operable by keyboard; loading and saved outcomes are announced politely and refusals and failures as alerts.

## Files

Admin Web is exactly these files ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                      | May import from           |
| ------------- | ---------------------------------------------------------- | ------------------------- |
| `screens/`    | What a Control page mounts                                 | `components/`, `./`       |
| `components/` | The parts of a Control screen                              | `./`                      |
| `server/`     | The server-only admission check a Control route asks first | none                      |
| `./`          | The public entry, the requests and the plain modules       | `components/`, `screens/` |

| File                                | Its job                                                                                                                                                                                                       | Must not hold                                                                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                          | The root entry: exports exactly the five Control components (ADW-32).                                                                                                                                         | Anything but exports                                                                                                                   |
| `money.ts`                          | Exact conversion between USD text and microdollar text, both ways (ADW-7, ADW-13).                                                                                                                            | Which limit or mode an amount belongs to (`modes.ts`)                                                                                  |
| `modes.ts`                          | What the operator is told a spending mode is, its name and what its amounts are (ADW-6, ADW-12), and which of a mode's limits an allowance change sets (ADW-8, ADW-18).                                       | Writing an amount (`money.ts`)                                                                                                         |
| `queries.ts`                        | The read options and cache keys, the reads and the two change requests (ADW-28, ADW-29).                                                                                                                      | What a failure means (`refusals.ts`)                                                                                                   |
| `refusals.ts`                       | Which failures mean that nothing is available, and which that nothing was saved, with what the operator is told (ADW-5, ADW-20, ADW-36).                                                                      | What the screen does about a failure (`components/change-outcome.tsx` and the screens)                                                 |
| `use-leave-warning.ts`              | Asks for confirmation before the page is left while the caller says a change is in doubt (ADW-23).                                                                                                            | Deciding when a change is in doubt (`components/allowance-form.tsx`, `components/freeze-control.tsx`)                                  |
| `components/allowance-draft.tsx`    | The draft of a limit change: amount, reason, the preview of what remains, the confirmation below what is counted, and one new command for each submit (ADW-13 to ADW-18).                                     | Sending the command or showing its outcome (`components/allowance-form.tsx`)                                                           |
| `components/allowance-form.tsx`     | One account's limit change: the mode choice, what the change replaces, the command in flight and its refusal or retry, and when the draft starts empty (ADW-12, ADW-18 to ADW-22).                            | The typed fields and their checks (`components/allowance-draft.tsx`)                                                                   |
| `components/change-outcome.tsx`     | What became of a limit or freeze change: saved, not saved or not confirmed, announced, focused and with its retry (ADW-19 to ADW-21, ADW-24, ADW-27).                                                         | The command it reports on or the reason of a refusal (`components/allowance-form.tsx`, `components/freeze-control.tsx`, `refusals.ts`) |
| `components/control-shell.tsx`      | What a Control route shows around or instead of a screen: the header with the environment, the unavailable screen and the loading view (ADW-2, ADW-27).                                                       | Asking whether Control may open (`server/admin-entry.ts`)                                                                              |
| `components/freeze-control.tsx`     | Whether an account or the platform is frozen with its last change, and the Freeze or Unfreeze button, its dialog, its command and its retry (ADW-35, ADW-36).                                                 | What an unfreeze of this subject leaves frozen (`screens/account-detail-screen.tsx`, `components/platform-freeze.tsx`)                 |
| `components/local-time.tsx`         | Shows an instant the server reported in the operator's local date and time (ADW-10).                                                                                                                          | When a figure counts as old (`screens/account-detail-screen.tsx`)                                                                      |
| `components/platform-freeze.tsx`    | The platform's freeze on the list page: its read, its states and what its unfreeze leaves frozen (ADW-35).                                                                                                    | The button, dialog and command (`components/freeze-control.tsx`)                                                                       |
| `components/read-states.tsx`        | A first read in progress, and a failed read with its retry (ADW-9, ADW-27).                                                                                                                                   | Which state a read is in (the screen or component that reads)                                                                          |
| `components/usage-accounts.tsx`     | Usage's account records one page at a time, the operator's own marked (ADW-34).                                                                                                                               | The accounts granted by name and their filter (`screens/account-list-screen.tsx`)                                                      |
| `components/spending-by-scope.tsx`  | One mode's spending by scope, a page at a time, what a refused or failed next page shows, and the wording of a scope (ADW-5, ADW-6, ADW-9).                                                                   | The limits or the read of the figures (`components/usage-view.tsx`)                                                                    |
| `components/usage-view.tsx`         | The figures of one read: per mode its limits, with its spending beside them, or that there is no account (ADW-6 to ADW-8).                                                                                    | The change forms or the read of the figures (`screens/account-detail-screen.tsx`)                                                      |
| `screens/account-detail-screen.tsx` | The account page: reads the summary and the figures, shows their states and the parts each grant allows, and discards change state when the account changes (ADW-5, ADW-9 to ADW-11, ADW-17, ADW-22, ADW-35). | The tables of figures or a change's draft (`components/usage-view.tsx`, `components/allowance-form.tsx`)                               |
| `screens/account-list-screen.tsx`   | The list page: the granted accounts with their filter in the address, and the platform freeze and Usage accounts parts (ADW-3 to ADW-5, ADW-35).                                                              | Usage's account records (`components/usage-accounts.tsx`)                                                                              |
| `server/admin-entry.ts`             | `loadAdminEntry`: the server-only admission check, its one read of the API and what each answer means (ADW-1).                                                                                                | What a route shows for each answer (`components/control-shell.tsx`)                                                                    |
| `server/index.ts`                   | The `server` entry: exports exactly `loadAdminEntry` (ADW-33).                                                                                                                                                | Anything but exports                                                                                                                   |

## Invariants

- **ADW-28** No change is sent, retried, rebased or given a new identity by itself: only an operator's action sends one, and the command is never paused or queued for a reconnect ([durability and recovery](../../../docs/system/durability-and-recovery.md#required-behavior)).
- **ADW-29** Reads happen only when a screen opens or the operator asks: no polling, no automatic retry, no refetch on focus or reconnect, and nothing is kept after the screen closes, because every read is audited ([Admin audit before effect](../../domain/admin/REQUIREMENTS.md#invariants)).
- **ADW-30** No cap, balance or affordability is computed and shown as fact; only the preview (ADW-16) is computed in the browser.
- **ADW-31** Browser code imports only Admin's browser-safe schemas, validates every response against them, and holds no credential or grant data; the server entry is server-only. (inspection)
- **ADW-32** `@offscreen/admin-web` exports exactly `AccountDetailScreen`, `AccountListScreen`, `ControlLoading`, `ControlShell` and `ControlUnavailable`, and nothing else at runtime.
- **ADW-33** `@offscreen/admin-web/server` exports exactly `loadAdminEntry` at runtime, and nothing else.

## Not required

- Deciding authorization, concealment, audit or financial validity: [Admin](../../domain/admin/REQUIREMENTS.md) and [Usage](../../commerce/usage/REQUIREMENTS.md).
- A receipt lookup, an audit view, grant management, or any production staff surface ([Admin, not required](../../domain/admin/REQUIREMENTS.md#not-required)).
- Refunds, goodwill grants and offers ([accounts and spending, not required](../../../docs/product/experience/operator-accounts-and-spending.md#not-required)).
- Latency targets: none is selected ([Admin bounds](../../domain/admin/REQUIREMENTS.md#bounds)).
