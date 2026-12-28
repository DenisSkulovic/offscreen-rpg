# packages/web/admin requirements

- **ID prefix:** `ADW`
- **Kind:** web package
- **Owns:** the operator pages of Offscreen Control: the lists of accounts, an account's figures, the forms that change its limit and freeze or unfreeze spending, what each of them shows and refuses to show, and the check whether Control may open.
- **Does not own:** who may see or change what, the record of it and what each answer means ([Admin](../../domain/admin/REQUIREMENTS.md)), what the figures mean ([Usage](../../commerce/usage/REQUIREMENTS.md)), what a visitor sees who is not let in ([Web](../../../apps/web/REQUIREMENTS.md)), the end of a session ([AuthN Web](../authn/REQUIREMENTS.md)).

## Purpose

Shows an operator the accounts they may see, so that they can answer why somebody's stories cannot continue, and lets them change what an account may spend and stop spending ([operator accounts and spending](../../../docs/product/experience/operator-accounts-and-spending.md#purpose)).
Consumers: the `/control` pages of `apps/web`.

## Promises

- **ADW-P1** **Only an operator gets in, and sees no more than they may.** Control, the operators' part of the site, opens only when the server says that this person is an operator, and offers only the changes that they may make. What they may not see looks the same as what does not exist, and goes from the screen once the server refuses it. Nothing secret reaches the browser.
  For: [operator access](../../../docs/system/identity-and-access.md#operator-and-developer-access), [authority comes from grants](../../../docs/product/policies/operator-authority.md#authority-comes-from-grants), [finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account), [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials), [Web](../../../apps/web/REQUIREMENTS.md) (WEB-16 to WEB-18).
- **ADW-P2** **A figure is exact, or the page says what is wrong with it.** Amounts are shown to the last fraction of a cent, and test play apart from real money. An estimate is called one. What is not set, not there, still loading or could not be read is never shown as zero, and figures that could not be refreshed carry the time they were read.
  For: [reading spending](../../../docs/product/experience/operator-accounts-and-spending.md#reading-spending), [exact amounts, and unknown is never zero](../../../docs/system/financial-integrity.md#invariants).
- **ADW-P3** **An operator finds out why somebody cannot continue.** They find the account, and see every limit that counts for it, what is spent and what is left, and whether its spending or everybody's is frozen, with who did that, when and why. Which features it holds is not shown yet.
  For: [purpose, finding an account, reading spending, freezing spending and features](../../../docs/product/experience/operator-accounts-and-spending.md#purpose).
- **ADW-P4** **A change does what the operator meant.** Before they send it, the page says in which environment they are, which account and which money it is about, and what it will do. It accepts no amount that it cannot read and asks for a reason. Nothing is sent that was decided for another account, or from a state that the page knows to be old. The dialog of a freeze does not name its target yet.
  For: [acting](../../../docs/product/policies/operator-authority.md#acting), [setting the limit](../../../docs/product/experience/operator-accounts-and-spending.md#setting-the-limit), [only the targeted account changes](../../../docs/product/experience/operator-accounts-and-spending.md#invariants), [Admin](../../domain/admin/REQUIREMENTS.md) (AD-45, AD-47).
- **ADW-P5** **One press sends one change.** By themselves the pages send nothing, neither again nor later.
  For: [unknown outcomes are never repeated](../../../docs/system/durability-and-recovery.md#required-behavior), [nothing changes that the operator did not ask for](../../../docs/product/policies/operator-authority.md#acting).
- **ADW-P6** **The operator learns what became of a change.** The page says saved, not saved, or not known. In the last case they can send the very same change again, and are asked before they leave it behind; only the browser's Back button leaves without asking. Three cases still go wrong ([ADW-56, ADW-62 and ADW-78](#defects-to-fix)).
  For: [the result of an action is shown as it actually is](../../../docs/product/policies/operator-authority.md#acting), [setting the limit](../../../docs/product/experience/operator-accounts-and-spending.md#setting-the-limit), [Admin](../../domain/admin/REQUIREMENTS.md) (AD-14, AD-15).
- **ADW-P7** **An operator can let an account spend, limit it, and stop it.** They set an account's allowance, also the first one, and freeze and unfreeze the spending of one account or of everybody; a freeze takes no more than one question. Changing a feature is not built yet.
  For: [setting the limit, freezing spending and features](../../../docs/product/experience/operator-accounts-and-spending.md#required-behavior).
- **ADW-P8** **Control works without a mouse and without seeing it.** Everything can be reached with the keyboard, which keeps its place while something is sent or read. Everything has a name that a screen reader can say, and what became of a change is announced.
  For: [the rule for every screen](../../../.agents/rules/web-interface.md#accessibility).
- **ADW-P9** **The pages look at people only when the operator does.** [Admin](../../domain/admin/REQUIREMENTS.md) records each look under the operator's name, so that record must tell what the operator did and no more. The pages ask for something only when the operator opens a page, asks for it or changes something, and forget it when the page closes. Asking the operator why they look is not built yet.
  For: [every action is attributed](../../../docs/product/policies/operator-authority.md#invariants), [Admin](../../domain/admin/REQUIREMENTS.md) (AD-22, AD-70).

## Interface

### Offers

| Name                         | Kind      | Statements                                                                                    |
| ---------------------------- | --------- | --------------------------------------------------------------------------------------------- |
| `AccountListScreen`          | screen    | ADW-3 to ADW-5, ADW-34, ADW-39, ADW-40, ADW-43, ADW-63, ADW-81, ADW-82                        |
| `AccountDetailScreen`        | screen    | ADW-5 to ADW-26, ADW-35, ADW-36, ADW-42, ADW-47 to ADW-65, ADW-67 to ADW-71, ADW-77 to ADW-80 |
| `ControlShell`               | component | ADW-72                                                                                        |
| `ControlLoading`             | component | ADW-9, ADW-68                                                                                 |
| `ControlUnavailable`         | component | ADW-2                                                                                         |
| `loadAdminEntry`, `./server` | function  | ADW-1: whether Control may open, and what this operator may do                                |

### Errors

The first two are answers of `loadAdminEntry`; nothing is thrown. The others are what the operator reads after a change.

| Error                                                                                             | Means                                         | What changed            | Statements     |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------- | ----------------------- | -------------- |
| `denied`                                                                                          | This person may not enter                     | Nothing                 | ADW-1          |
| `unavailable`                                                                                     | Whether they may enter could not be found out | Nothing                 | ADW-1, ADW-2   |
| "Not saved": `invalid_request`, `not_available`, `unavailable`                                    | Admin refused the change                      | Nothing by this sending | ADW-20, ADW-56 |
| "Not saved": `forbidden`                                                                          | The operator may no longer enter Control      | Nothing by this sending | ADW-56, ADW-78 |
| "Not saved": `allowance_revision_mismatch`, `allowance_command_conflict`, `allowance_unavailable` | Admin refused a change of a limit             | Nothing                 | ADW-20         |
| "Not saved": `freeze_revision_mismatch`, `freeze_command_conflict`                                | Admin refused a freeze or unfreeze            | Nothing                 | ADW-20         |
| "Not confirmed": `outcome_unknown`, a lost, unreadable or unexpected answer                       | Nobody can say yet                            | Unknown                 | ADW-21, ADW-57 |

### Configuration

None: the package reads no setting; `apps/web` hands it the address of the API and what the operator may do.

## Required behavior

### Getting in

Constrained by [operator and developer access](../../../docs/system/identity-and-access.md#operator-and-developer-access) and Admin's [operators and their grants](../../domain/admin/REQUIREMENTS.md#operators-and-their-grants).

- **ADW-1** `loadAdminEntry` answers `admitted`, with what the operator may do, only when the API's entry read succeeds, matches its schema and lists `control.enter`; `denied` after a `403` or a `404`, or without `control.enter`; and `unavailable` after anything else, also a deadline or a malformed body.
  Without the difference, an outage would tell an operator that they are none. (for ADW-P1)
- **ADW-2** `ControlUnavailable` says that Control is unavailable, and shows nothing of any account. (for ADW-P1)
- **ADW-72** `ControlShell` puts a header on every page of Control that names Control and its environment, says that it is for local development only, and leads to the list page.
  Without the environment, an operator who has two of them open could change the wrong one. (for ADW-P4)

### Finding an account

Constrained by [finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account). The list page has two lists: the accounts granted by name, and Usage's own records.

- **ADW-3** The first list shows exactly the accounts that the API returns. (for ADW-P1, ADW-P3)
- **ADW-39** The filter of the first list works in the browser and asks the server for nothing.
  Without it, each letter that is typed would leave a row in the record. (for ADW-P9)
- **ADW-4** When the API returns no account, the first list says that nothing is granted, and shows no count ([finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account)). (for ADW-P1)
- **ADW-40** The first list has a shortcut to the operator's own account exactly when that is among its accounts, and the second list marks it. (no reason found)
- **ADW-34** The second list shows each of Usage's records by its user ID, never by a name or an email address, linked to that account's page, with when the record was created, whether it is frozen, and for each mode its allowance and the money spent. (for ADW-P1, ADW-P3)
- **ADW-43** The second list comes one page at a time, with a control for the next page and one back to the first, both there as soon as there is more than one page.
  While another page is read, the one before stays, dimmed.
  Undimmed, it would pass for the page that was asked for. (for ADW-P2, ADW-P3)
- **ADW-5** If the API refuses an account, a list, a page of spending or the platform's freeze (`403`), or does not find it (`404`), the screen says "not available", not which of the two, and what was read of it before is gone, with the forms that rest on it. (for ADW-P1)
- **ADW-42** The account page asks for the name and the time of the sign-up only of the operator's own account, the only one that the local profile grants them for; for any other it says that the summary is not available.
  Without it, each look at another account would leave a refusal in the record. (for ADW-P9)
- **ADW-67** Before anything of an account is read, the page asks the operator for the reason of the look, and sends it along ([AD-70](../../domain/admin/REQUIREMENTS.md#the-record)). (not built)
  Without it, the record could never say why somebody looked. (for ADW-P9)

### Reading spending

Constrained by [reading spending](../../../docs/product/experience/operator-accounts-and-spending.md#reading-spending).

- **ADW-6** The account page shows the scripted and the live mode separately, and labels scripted amounts as never real money. (for ADW-P2)
- **ADW-48** For each mode it shows every active limit of the account and of the platform: what it covers (all spending, a kind of usage, a supplier or a model), its window, version and amount, the end of the current period when it has one, and what is settled, held, counted and left. (for ADW-P3)
- **ADW-49** For each mode it shows the account's spending by kind, supplier and model, one page at a time, with a control for the next page. (for ADW-P3)
- **ADW-47** When part of a mode's spending is an estimate that may still change, one line beside the spending says so with its amount, on both pages; when none is, nothing is said. (for ADW-P2)
- **ADW-7** Every amount shown as a fact is exactly the one that the API sent, from its whole microdollars, with its sign and without rounding; what is left stays negative when it is negative.
  The browser computes no cap, balance or affordability, except the preview (ADW-15). (for ADW-P2)
- **ADW-8** A limit or an allowance that is not set reads "not set", never zero.
  If a mode has no limits, or the user has no usage account, the page says just that; without an account it shows no figure at all. (for ADW-P2)
- **ADW-9** While something is read, the screen says so; if the read fails, it says that it could not be loaded and offers to try again.
  A figure that was not read is never shown as zero. (for ADW-P2)
- **ADW-10** When a refresh of the figures fails, they stay, with the time at which they were read. (for ADW-P2)
- **ADW-81** When a refresh of the platform's freeze fails, its state too stays with the time at which it was read. (not built) (for ADW-P2)
- **ADW-52** Every instant is shown in the operator's local date and time, to the minute ([DS-50](../design-system/REQUIREMENTS.md)), also the one at which an account's figures were observed.
  With a date alone, the figures of this morning would pass for those of now. (for ADW-P2)

### Setting the limit

Constrained by [setting the limit](../../../docs/product/experience/operator-accounts-and-spending.md#setting-the-limit).

- **ADW-11** The form for the limit appears only when the operator may change allowances; whether they may change this account is decided by the server. (for ADW-P1)
- **ADW-51** When the user has no usage account, the form is there too, and its change creates the account ([AD-44](../../domain/admin/REQUIREMENTS.md#changing-an-allowance-or-a-freeze)).
  Without it, somebody new could never be given an allowance here. (for ADW-P7)
- **ADW-12** The form sets the whole lifetime limit of one mode, which it names; the amount is not added to the limit before. (for ADW-P4, ADW-P7)
- **ADW-13** An amount is accepted only as a plain, non-negative amount in USD with at most six decimal places, and is sent exactly; for anything else nothing is sent, and the field says why. (for ADW-P4)
- **ADW-80** Of an amount that is too large, the field says that it is too large. (not built)
  Told of decimal places instead, the operator would look for the wrong mistake. (for ADW-P4)
- **ADW-14** A change needs a reason, and the field for it starts empty.
  The button works while something is missing: pressed then, it sends nothing, says at each field what is missing and moves the focus to the first of them.
  From then on the messages follow what is typed. (for ADW-P4, ADW-P8)
- **ADW-15** The form shows what the new limit would leave after all that the mode already counts (settled and held), labelled as a preview, not a reservation.
  If that is less than nothing, nothing is sent until the operator confirms that those amounts remain owed; another amount needs a new confirmation. (for ADW-P4)
- **ADW-79** ADW-15 holds also for a first limit of a mode that has already spent. (not built)
  Without it, an operator could give an account a first limit so that it can spend, and not notice that it still cannot. (for ADW-P4)

### Freezing spending

Constrained by [freezing spending](../../../docs/product/experience/operator-accounts-and-spending.md#freezing-spending).

- **ADW-35** The account page shows whether the account's spending is frozen and whether the whole platform's is, each with its last change (who, when and why) or that there was none. (for ADW-P3)
- **ADW-63** An operator who may change allowances can freeze and unfreeze the account on its page.
  One who may freeze the platform sees its state, as ADW-35 shows it, on the list page and can change it there; for anybody else that state is not read there. (for ADW-P1, ADW-P7)
- **ADW-64** One button opens an ordinary dialog, which says what the change does and asks for a reason as ADW-14 does, and for nothing more. (for ADW-P4, ADW-P7)
- **ADW-77** The dialog names what it would freeze or unfreeze, and so does the button that confirms it: this account, by its reference and, where the page may show it, its name, or the whole platform. (not built)
  Without it, an operator could stop everybody's stories and mean those of one person. (for ADW-P4)
- **ADW-65** The dialog of an unfreeze says which calls stay stopped: an account's, that none is allowed while the platform is frozen; the platform's, that accounts frozen themselves stay frozen. (for ADW-P4)
- **ADW-36** If the state, or what an unfreeze would do, is no longer what the open dialog shows, or the state is being read or could not be read, confirming sends nothing, and the dialog says why. (for ADW-P4)

### Sending a change

These hold for a change of a limit and for a freeze or unfreeze. Constrained by [acting](../../../docs/product/policies/operator-authority.md#acting) and Admin's [what became of a change](../../domain/admin/REQUIREMENTS.md#what-became-of-a-change).

- **ADW-17** While what is to be changed is being read, or could not be read, no new change can be sent, and the screen says that one can be made once it is read again. (for ADW-P4)
- **ADW-18** A new change carries a new command identity, the version just read of the limit or the freeze, and its target: the account, that the user has none yet, or the platform; for a limit also the mode.
  Without the version, it could undo what another operator did in the meantime. (for ADW-P4)
- **ADW-19** What is said of a change names what it was to change: the mode, the account's freeze or the platform's.
  It is shown as saved only when Admin acknowledged it, as `applied` or `sameCommand`. (for ADW-P6)
- **ADW-20** If Admin refuses a change with one of the codes for which [Errors](#errors) names this statement, the screen says that it is not saved and why, except as ADW-56 says.
  Its words do not claim that the figures have been read again. (for ADW-P6)
- **ADW-78** The screen says the same when Admin refuses a change as `forbidden`, because the operator may no longer enter Control. (not built) (for ADW-P6)
- **ADW-56** If an unconfirmed change is sent again and refused as `unavailable`, `not_available` or `forbidden`, it stays not confirmed, with its retry. (not built)
  Admin's refusal speaks of one sending only (AD-15); the first may have been saved. (for ADW-P6)
- **ADW-21** After any other failure the screen says that the change is not confirmed, and offers to send the identical one again: the same identity and the same body.
  With a new identity, a change that was saved would come back as refused. (for ADW-P6)
- **ADW-57** Until it is confirmed, refused or discarded (ADW-22), such a change keeps its message, also while it is sent again, and its form accepts no other.
  Without it, a second change would take the place of the retry. (for ADW-P6)
- **ADW-55** After every outcome, what the change was about is read again.
  Without it, the old figures would stand beside "Saved", and after an unknown outcome nobody could see what holds. (for ADW-P2, ADW-P6)
- **ADW-62** When the refused read of ADW-5 follows a change, what became of that change stays on the screen. (not built) (for ADW-P6)
- **ADW-22** When a refresh shows another account, or none where there was one, the draft, its confirmation, its outcome and its retry are discarded.
  When it shows a first account, or another version of the chosen mode's limit, only the draft and its confirmation are; otherwise all four stay.
  Without it, an old decision would meet new figures. (for ADW-P4, ADW-P6)
- **ADW-23** While a change is being sent or not confirmed, closing or reloading the page, an address outside it and every link of Control, the header's included, ask before they leave.
  Whoever declines keeps the page, the change and its retry.
  The browser's Back button within Control does not ask. (for ADW-P6)

### Features

Constrained by [features](../../../docs/product/experience/operator-accounts-and-spending.md#features) and Admin's AD-18.

- **ADW-25** The account page shows each feature, whether the account holds it, its configuration, and who last changed it, when and why. (not built) (for ADW-P3)
- **ADW-26** The operator grants or revokes a feature, or changes its configuration, under the rules for a change of a limit: the reason, the outcome, the identity, the retry and the refresh. (not built) (for ADW-P7)

### Accessibility

Constrained by [the rule for every screen](../../../.agents/rules/web-interface.md#accessibility).

- **ADW-27** Every control and every table has a label, and every control can be operated with the keyboard. (for ADW-P8)
- **ADW-68** Each page of Control has one level-one heading, also while it loads. (for ADW-P8)
- **ADW-69** That something is loading, is being sent or was saved is announced politely; a refusal or a failure is an alert. (for ADW-P8)
- **ADW-82** That another page of the second list is being read is announced too. (not built) (for ADW-P8)
- **ADW-24** When the outcome of a change arrives, the focus moves to it. (for ADW-P8)
- **ADW-70** A button that is busy because it was pressed keeps the focus, and so do the two controls of ADW-43 where they lead nowhere.
  When the last page of spending takes its button away, the heading of the spending gets the focus.
  Without it, whoever uses the keyboard would start again at the top of the page. (for ADW-P8)
- **ADW-71** A text that a person wrote, a name or a reason, has its own direction.
  Without it, who changed something and why could be shown in the wrong order, in Arabic or Hebrew. (for ADW-P3)

### Public surface

- **ADW-32** `@offscreen/admin-web` exports at runtime exactly `AccountDetailScreen`, `AccountListScreen`, `ControlLoading`, `ControlShell` and `ControlUnavailable`, and `@offscreen/admin-web/server` exactly `loadAdminEntry`. (no reason found)

## Services

None: the package has no server-side logic beyond the one read of `server/admin-entry.ts`.

## Files

Paths are relative to `src/` ([what this section is](../../../.agents/rules/service-structure.md#the-file-list), [the kinds of a web package](../../../.agents/rules/stack-web.md#web-package-shape)).

| Folder        | Holds                                                                   | May import from               |
| ------------- | ----------------------------------------------------------------------- | ----------------------------- |
| `screens/`    | What a Control page mounts                                              | `components/`, `hooks/`, `./` |
| `components/` | The parts of a Control screen                                           | `hooks/`, `./`                |
| `hooks/`      | How a change is sent and guarded, and which account a change belongs to | `./`                          |
| `server/`     | The server-only check a Control route asks first                        | none                          |
| `./`          | The public entry, the requests and the plain modules                    | `components/`, `screens/`     |

| File                                 | Its job                                                                                                                                                                                                     | Must not hold                                                                                                                                                            |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `index.ts`                           | The root entry: exports exactly the five Control components (ADW-32).                                                                                                                                       | Anything but exports                                                                                                                                                     |
| `address.ts`                         | The addresses of Control's pages: one account's page, and the filter in the list page's query, read and written (ADW-34, ADW-39).                                                                           | Which accounts are linked, or when the filter changes (`components/granted-accounts.tsx`, `components/usage-accounts.tsx`)                                               |
| `money.ts`                           | Exact conversion between USD text and microdollar text, both ways (ADW-7, ADW-13).                                                                                                                          | Which limit or mode an amount belongs to (`modes.ts`)                                                                                                                    |
| `modes.ts`                           | What the operator is told a spending mode is, its name and what its amounts are (ADW-6, ADW-12), and which of a mode's limits an allowance change sets (ADW-8, ADW-12).                                     | Writing an amount (`money.ts`)                                                                                                                                           |
| `scopes.ts`                          | What a limit or an amount covers, in words: all spending, a kind of usage, a supplier or a model (ADW-48, ADW-49).                                                                                          | Which limits or amounts are shown (`components/usage-view.tsx`, `components/spending-by-scope.tsx`)                                                                      |
| `queries.ts`                         | The read options and cache keys, the reads and the two change requests (ADW-28, ADW-29, ADW-31, ADW-75).                                                                                                    | What a failure means (`refusals.ts`)                                                                                                                                     |
| `refusals.ts`                        | Which failures mean that nothing is available, and which that nothing was saved, with what the operator is told (ADW-5, ADW-20).                                                                            | What the screen does about a failure (`components/change-outcome.tsx` and the screens)                                                                                   |
| `hooks/use-account-generation.ts`    | Counts how often the account on the page was replaced, so that what belongs to the one before can be discarded; an account appearing where there was none is not a replacement (ADW-22).                    | What is discarded (`screens/account-detail-screen.tsx`)                                                                                                                  |
| `components/account-freeze.tsx`      | The account page's freeze part: the platform's and the account's state, the change the grant allows, what an unfreeze leaves frozen and the account's name for its dialog (ADW-35, ADW-63, ADW-65, ADW-77). | The button, dialog and command (`components/freeze-change.tsx`)                                                                                                          |
| `components/account-summary.tsx`     | The name and creation time of an account: its read, asked for only when the operator may have it, and its states (ADW-9, ADW-42).                                                                           | The figures (`components/usage-view.tsx`)                                                                                                                                |
| `components/allowance-draft.tsx`     | The draft of a limit change: amount, reason, preview, the confirmation below what is counted, and one new command for each submit (ADW-13 to ADW-18).                                                       | Sending the command or showing its outcome (`components/allowance-form.tsx`)                                                                                             |
| `components/allowance-form.tsx`      | One account's limit change: the mode choice, what the change replaces, what became of the command, and when the draft starts empty (ADW-12, ADW-18, ADW-22).                                                | The typed fields and their checks (`components/allowance-draft.tsx`) or how a command is sent (`hooks/use-change-save.ts`)                                               |
| `components/change-outcome.tsx`      | What became of a limit or freeze change: saved, not saved or not confirmed, announced, focused and with its retry (ADW-19 to ADW-21, ADW-24, ADW-69).                                                       | The command it reports on or the reason of a refusal (`components/allowance-form.tsx`, `components/freeze-change.tsx`, `refusals.ts`)                                    |
| `components/control-link.tsx`        | A link between Control's pages, which asks before it leaves a change in doubt (ADW-23).                                                                                                                     | Whether a change is in doubt (`hooks/use-change-save.ts`)                                                                                                                |
| `components/control-loading.tsx`     | What a Control route shows while it asks whether it may open (ADW-9, ADW-68).                                                                                                                               | What a failed or refused check shows (`components/control-unavailable.tsx`)                                                                                              |
| `components/control-section.tsx`     | A part of a Control page: a region with its heading, at the level its place asks for (ADW-68).                                                                                                              | The page and its one level-one heading (`Page` and `PageHeader` of the design system)                                                                                    |
| `components/control-shell.tsx`       | What stands around every Control screen: the header that names Control and its environment and leads to the list page (ADW-72).                                                                             | Asking whether Control may open (`server/admin-entry.ts`)                                                                                                                |
| `components/control-unavailable.tsx` | What a Control route shows instead of a screen when admission could not be checked (ADW-2).                                                                                                                 | Asking whether Control may open (`server/admin-entry.ts`)                                                                                                                |
| `components/freeze-change.tsx`       | The Freeze or Unfreeze button of an account or the platform, its dialog, its command and its outcome (ADW-36, ADW-64, ADW-77).                                                                              | What an unfreeze of this subject leaves frozen (`components/account-freeze.tsx`, `components/platform-freeze.tsx`) or how a command is sent (`hooks/use-change-save.ts`) |
| `components/freeze-summary.tsx`      | Whether an account or the platform is frozen, with its last change (ADW-35).                                                                                                                                | Changing it (`components/freeze-change.tsx`)                                                                                                                             |
| `components/granted-accounts.tsx`    | The accounts granted by name: their read and its states, the shortcut to the operator's own, and the filter, which the address holds (ADW-3 to ADW-5, ADW-39, ADW-40).                                      | Usage's account records (`components/usage-accounts.tsx`)                                                                                                                |
| `components/platform-freeze.tsx`     | The platform's freeze on the list page: its read, its states and what its unfreeze leaves frozen (ADW-63, ADW-65, ADW-81).                                                                                  | The button, dialog and command (`components/freeze-change.tsx`)                                                                                                          |
| `components/text-field.tsx`          | One line of text a change needs, an amount or a reason: its label, its help and what is said when it cannot be sent (ADW-13, ADW-14).                                                                       | Whether what is typed is acceptable (`components/allowance-draft.tsx`, `components/freeze-change.tsx`)                                                                   |
| `components/usage-accounts.tsx`      | Usage's account records one page at a time, the operator's own marked (ADW-34, ADW-43).                                                                                                                     | The accounts granted by name and their filter (`components/granted-accounts.tsx`)                                                                                        |
| `components/spending-by-scope.tsx`   | One mode's spending by scope, a page at a time, and what a refused or failed next page shows (ADW-5, ADW-47, ADW-49).                                                                                       | The limits (`components/usage-view.tsx`) or the wording of a scope (`scopes.ts`)                                                                                         |
| `components/usage-view.tsx`          | The figures of one read: per mode its limits, with its spending beside them, or that there is no account (ADW-6, ADW-8, ADW-48).                                                                            | The change forms or the read of the figures (`screens/account-detail-screen.tsx`)                                                                                        |
| `hooks/use-change-save.ts`           | How one change is sent: one for each press, the state read again afterwards, what became of it, whether a new one may start, and the guard of the page (ADW-17, ADW-23, ADW-55, ADW-57, ADW-73).            | What is sent, or which failure is a refusal (its caller, `refusals.ts`)                                                                                                  |
| `screens/account-detail-screen.tsx`  | The account page: reads the figures, shows their states and the parts each grant allows, and discards change state when the account changes (ADW-5, ADW-9 to ADW-11, ADW-22).                               | The tables of figures or a change's draft (`components/usage-view.tsx`, `components/allowance-form.tsx`)                                                                 |
| `screens/account-list-screen.tsx`    | The list page: the granted accounts, the platform freeze for whom it is granted, and Usage's accounts (ADW-3, ADW-34, ADW-63).                                                                              | The read or the filter of any of them (its component)                                                                                                                    |
| `server/admin-entry.ts`              | `loadAdminEntry`: the server-only admission check, its one read of the API and what each answer means (ADW-1).                                                                                              | What a route shows for each answer (`components/control-unavailable.tsx`)                                                                                                |
| `server/index.ts`                    | The `server` entry: exports exactly `loadAdminEntry` (ADW-32).                                                                                                                                              | Anything but exports                                                                                                                                                     |

## Owned data

None: nothing is stored; what was read lives in the browser's memory until the page closes (ADW-75).

## Invariants

- **ADW-28** No change is sent, sent again, adapted to a newer state or given a new identity by itself: only an operator's action sends one, as a command of the session scope ([AW-19, AW-35](../authn/REQUIREMENTS.md)). (for ADW-P5)
- **ADW-73** One press sends one change, also when the button is pressed again before the screen shows that it is sending. (for ADW-P5)
- **ADW-29** The pages read only when one opens, when the operator asks and after a change: nothing is read on the server before the page, repeatedly, again after a failure, or because the window or the connection came back. (for ADW-P9)
- **ADW-75** Nothing that was read is kept after its page closes.
  Without it, an operator could look at an account again and leave no record. (for ADW-P9)
- **ADW-31** Every answer is checked against Admin's schema for it, and one that does not fit counts as a failed read or an unconfirmed change. (for ADW-P2, ADW-P6)
- **ADW-76** Browser code imports of Admin only its schemas, and holds no credential and no grant; the server entry is server-only. (inspection) (for ADW-P1)

## Bounds

None: the package limits no quantity itself; [Admin](../../domain/admin/REQUIREMENTS.md#bounds) sets the size of a page and of a text, and [web-http](../http/REQUIREMENTS.md) (WH-14, WH-22) the time and size of a request.

## Best effort

None: whatever is not done is said on the screen.

## Concerns

| Concern                   | Answer                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Authorization             | ADW-1, ADW-2, ADW-5, ADW-11, ADW-63; what is shown or hidden here decides nothing, the server does                  |
| Untrusted input           | ADW-13, ADW-14, ADW-31                                                                                              |
| Secrets and personal data | ADW-42, ADW-75, ADW-76                                                                                              |
| Concurrent calls          | ADW-18, ADW-22, ADW-36, ADW-57, ADW-73                                                                              |
| Repetition and retry      | ADW-21, ADW-28, ADW-29, ADW-56                                                                                      |
| A dependency fails        | ADW-1, ADW-9, ADW-10, ADW-17, ADW-20, ADW-21                                                                        |
| Atomicity                 | None: each change is one request, which Admin carries out whole or not at all.                                      |
| Retention and erasure     | ADW-75                                                                                                              |
| Telemetry                 | None: the package records nothing; Admin keeps the record of looks and changes, and `apps/web` reports what breaks. |
| Paid or external calls    | None: it calls only the API, and no call of Control starts paid work.                                               |

## Not required

- Deciding who may see or change what, the record, and whether an amount is sound: [Admin](../../domain/admin/REQUIREMENTS.md) and [Usage](../../commerce/usage/REQUIREMENTS.md).
- Looking up what became of an earlier change, showing the record, managing grants, or any page for the staff of a real release ([Admin](../../domain/admin/REQUIREMENTS.md#not-required)).
- Limits by period, kind, supplier or model: they are shown, and set nowhere yet ([Usage](../../commerce/usage/REQUIREMENTS.md#open-questions)).
- Refunds, goodwill grants and offers ([accounts and spending](../../../docs/product/experience/operator-accounts-and-spending.md#not-required)).
- A target for speed: none is set ([Admin](../../domain/admin/REQUIREMENTS.md#for-the-tech-lead-to-find-out)).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open. Control runs only on a developer's machine today, so no real operator is affected yet.

- **Defect:** a change that is not confirmed is sent again, and Admin refuses this second sending as `unavailable` or `not_available`. The page then says "Not saved" and offers no retry, though the first sending may have saved the change. Target: ADW-56. Decides: the tech lead, how. Waits: ADW-P6, ADW-56.
- **Defect:** an operator's right ends while a change is on its way. Admin answers that the outcome is unknown ([AD-28](../../domain/admin/REQUIREMENTS.md#what-became-of-a-change)), the read that follows is refused, and the page shows only "not available": not a word about the change, which may have been saved. It is the same for a freeze. Target: ADW-62. Decides: the tech lead, how. Waits: ADW-P6, ADW-62.
- **Defect:** an operator may no longer enter Control and sends a change. Admin answers `forbidden`, which means that nothing was saved (AD-15), and the page says that nobody knows. Target: ADW-78. Decides: the tech lead, how. Waits: ADW-P6, ADW-78.
- **Defect:** the dialog of a freeze has the same words for one account and for everybody, though the product gives each action [one target and a stated effect](../../../docs/product/policies/operator-authority.md#acting). Target: ADW-77. Decides: the tech lead, the words. Waits: ADW-P4, ADW-77.
- **Defect:** an account has spent, but its mode has no lifetime limit. The form then neither shows what a first one would leave nor asks for a confirmation, though such a limit [counts what was spent before](../../../docs/product/experience/operator-accounts-and-spending.md#setting-the-limit) and may leave the account unable to spend. The figures that Admin sends hold no total for such a mode. Target: ADW-79. Decides: the tech lead, how. Waits: ADW-P4, ADW-79.
- **Defect:** an amount that is too large is refused with the words about decimal places. Target: ADW-80. Decides: the tech lead, the words. Waits: ADW-P4, ADW-80.
- **Defect:** when the platform's freeze cannot be read again, the page says so and keeps the old state, but not from when it is; the product shows [what is delayed as delayed](../../../docs/product/experience/operator-accounts-and-spending.md#reading-spending). Target: ADW-81. Decides: the tech lead, how. Waits: ADW-P2, ADW-81.
- **Defect:** while the second list reads another page, a screen reader hears nothing. Target: ADW-82. Decides: the tech lead, how. Waits: ADW-P8, ADW-82.
- **Defect:** a page that is open goes on showing an account after the operator's right to it has ended, until it next asks the server. The target, that a right ends at once also for an open page, is [Admin's](../../domain/admin/REQUIREMENTS.md#defects-to-fix) (AD-34), which has to tell the page. Waits: ADW-P1, ADW-29.

### Questions for the owner

None was found.

### For the tech lead to find out

- **Needs clarification:** which further pages does Control need, and who writes their statements? Admin is to offer how a passage was written (AD-71) and a new Owner for a shared collection (AD-33), and [asks itself](../../domain/admin/REQUIREMENTS.md#for-the-tech-lead-to-find-out) about more, such as [the state of the services we rely on](../../../docs/product/experience/operator-service-health.md). This set says nothing of them. Recommended: write them with the issue that builds each at Admin. Decides: the tech lead. Waits: statements for each.
- **Needs clarification:** should the second list and the platform's freeze always say when they were read, not only after a refresh that failed (ADW-81)? Admin sends the time with both (AD-42), and only an account's figures show it, so a list that has been open for an hour looks like one of now. Recommended: yes, as ADW-52 does. Decides: the tech lead. Waits: ADW-P2.
- **Needs clarification:** does the second list need a reason too? It shows what everybody spends, and each account in it gets a row in the record, but [Admin](../../domain/admin/REQUIREMENTS.md#the-record) (AD-70) speaks of a look at an account. Recommended: yes, one reason for opening the list. Decides: the tech lead, with AD-70. Waits: ADW-67.
- **Needs clarification:** who needs the shortcut to the operator's own account, and its mark in the second list? No page asks for them. Recommended: keep them while there is one local operator, who mostly looks at their own account. Decides: the tech lead. Waits: ADW-40.
- **Needs clarification:** what goes wrong when the package exports one more name? It is [Admin's question](../../domain/admin/REQUIREMENTS.md#for-the-tech-lead-to-find-out) for all sets. Decides: the tech lead. Waits: ADW-32.
