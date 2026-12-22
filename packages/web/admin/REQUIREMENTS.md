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
- **ADW-5** A refused (`403`) and a missing (`404`) account read the same, "not available", without saying which. The account page asks for the name and creation time only of the operator's own account, the only one the local profile grants them for; for any other it says the summary is not available without asking for it.

**Reading spending.** Constrained by [reading spending](../../../docs/product/experience/operator-accounts-and-spending.md#reading-spending).

- **ADW-6** The account page shows the scripted and the live mode separately: for each, every active limit of the account and of the platform with what it covers (all spending, a kind of usage, a supplier or a model), its window and version, the current period's end when it has one, and the settled, held, counted and remaining amounts; and the account's spending by scope one page at a time, with a control for the next page; scripted amounts are labelled as never real money. When part of a mode's spending is an estimate that may still change, one line beside the spending says so with its amount; when none is, nothing is said.
- **ADW-7** Amounts are shown exactly from their integer microdollar text, signed, without rounding; negative headroom stays negative ([exact amounts](../../../docs/system/financial-integrity.md#invariants)).
- **ADW-8** A limit that is not set reads "not set", never zero; a mode without limits and a missing account are each shown as what they are; a missing account shows no figure and still offers the change form, whose change creates the account.
- **ADW-9** While a read is loading, the screen says so; if it fails, it says the figures are unavailable and offers a retry; it never shows a failed or unread figure as zero.
- **ADW-10** Figures kept after a failed refresh are labelled with the time they were read, in the operator's local date and time.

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
