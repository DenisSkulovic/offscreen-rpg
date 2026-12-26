# packages/domain/admin requirements

- **ID prefix:** `AD`
- **Kind:** server package
- **Owns:** which operator may see or change which account, what an operator is shown of it, the operators' changes of allowances and freezes with the answer each gets, and the record of what operators looked at and changed.
- **Does not own:** limits, spending and freezes themselves and the record of their changes ([Usage](../../commerce/usage/REQUIREMENTS.md)), users and sign-in ([AuthN](../../platform/authn/REQUIREMENTS.md)), the routes ([the API](../../../apps/api/REQUIREMENTS.md)), the screens ([Admin Web](../../web/admin/REQUIREMENTS.md)).

## Purpose

Lets an operator find out why somebody's stories cannot continue, set how much an account may spend, and stop spending, within what was granted to that operator and with a record of it ([operator accounts and spending](../../../docs/product/experience/operator-accounts-and-spending.md)).
Today it runs only in local development, for the one developer who turned it on; operators of a real release need more ([not required](#not-required)).
Consumers: the API's local Admin entry (the operations, `./schemas`), `@offscreen/admin-web` (`./schemas`), the local setup in `infra/development/` (the checks of the profile and the logins, as built files), `tools/db-migrations` (`./db`).

## Promises

- **AD-P1** **Nobody looks or acts without a grant.** An operator is somebody who was made one by name, for named actions and a limited time. Nothing that a person owns, does or sends from a browser makes them one. When the grant has run out or the sign-in has ended, the next answer is withheld and the next change is not made. Taking a grant back early still needs a restart, which is a defect.
  For: [operator access](../../../docs/system/identity-and-access.md#operator-and-developer-access), [authority comes from grants](../../../docs/product/policies/operator-authority.md#authority-comes-from-grants).
- **AD-P2** **An operator sees little of a person.** Where it is granted: a name and the time of sign-up; what the account may spend and has spent; whether its spending is frozen. Never an email address, a payment detail or a word of a story.
  For: [what an operator sees](../../../docs/product/policies/operator-authority.md#what-an-operator-sees), [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account).
- **AD-P3** **What is not granted looks as if it did not exist.** An operator cannot find out whether there is an account that they may not see, nor how many there are.
  For: [operator access](../../../docs/system/identity-and-access.md#operator-and-developer-access), [finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account).
- **AD-P4** **Every look at an account and every change leaves a record first.** It says which operator, what, about whom, when and under which grant; the reason of a change is kept with the change. If the record cannot be written, nothing is shown and nothing is changed. The application that writes the record cannot alter it. It stays for 5 years, or longer where the law requires it; that it is then deleted is not built yet.
  For: [every action is attributed](../../../docs/product/policies/operator-authority.md#invariants), [records of what operators did](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted).
- **AD-P5** **An operator sees what an account may spend, exactly or not at all.** The figures are complete, to the last fraction of a cent, with what is still uncertain and what may still change. Test play stands apart from real money. A figure that could not be read is never shown as zero.
  For: [reading spending](../../../docs/product/experience/operator-accounts-and-spending.md#reading-spending), [unknown is never zero](../../../docs/system/financial-integrity.md#invariants), [Admin Web](../../web/admin/REQUIREMENTS.md) (ADW-6 to ADW-10).
- **AD-P6** **A change does what the operator asked, and nothing else.** It alters one limit of one account, or one freeze. It never rewrites what was spent, and it is refused when somebody else changed the same thing in the meantime.
  For: [only the targeted account changes, limits never rewrite spending, a freeze changes nothing else](../../../docs/product/experience/operator-accounts-and-spending.md#invariants), [acting](../../../docs/product/policies/operator-authority.md#acting).
- **AD-P7** **The operator learns what became of a change.** The answer is saved, not saved, or not known, and is never a guess. The same change can be sent again and counts once.
  For: [the result of an action is shown as it actually is](../../../docs/product/policies/operator-authority.md#acting), [command identity](../../../docs/system/data-integrity.md#required-behavior), [Admin Web](../../web/admin/REQUIREMENTS.md) (ADW-19 to ADW-21).
- **AD-P8** **An operator can let an account spend, limit it, and stop it.** They set an account's allowance, also the first one, and freeze and unfreeze the spending of one account or of everybody. Giving a feature, and giving a shared collection a new Owner, are not built yet.
  For: [setting the limit, freezing spending, features](../../../docs/product/experience/operator-accounts-and-spending.md#required-behavior), [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted), [Admin Web](../../web/admin/REQUIREMENTS.md) (ADW-1, ADW-11).
- **AD-P9** **Operators hold up nobody.** Their work is limited in number, size and time, so that the stories of others go on, and it ends in an orderly way when the application stops.
  For: [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [submitted input is size-bounded](../../../docs/system/performance-and-capacity.md#admission-and-bounds), [the API](../../../apps/api/REQUIREMENTS.md) (API-58).
- **AD-P10** **The power over spending stays in one place.** Only the local Admin holds the database login that changes allowances and freezes. If that login, or the ordinary one of the API, may do more than it should, or the private file that names the operator is not in order, Admin does not start.
  For: [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials), [the API](../../../apps/api/REQUIREMENTS.md) (API-67), [local development](../../../infra/development/REQUIREMENTS.md) (DEV-20).
- **AD-P11** **A failure says where, and nothing private.** The developer learns which step failed and a short code. No text of an error, no value and nothing about a person gets into a log or an answer.
  For: [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [trust boundaries](../../../docs/system/security-boundaries.md#trust-boundaries).

## Interface

### Offers

| Name                                                                                              | Kind      | Statements                            |
| ------------------------------------------------------------------------------------------------- | --------- | ------------------------------------- |
| `createAdminServices`: the operations below, over two databases and the grants                    | function  | AD-20                                 |
| `me`                                                                                              | method    | AD-7                                  |
| `listAccounts`, `readAccount`                                                                     | methods   | AD-8, AD-37, AD-42                    |
| `listUsageAccounts`                                                                               | method    | AD-17, AD-68                          |
| `readUsage`, `readSpending`                                                                       | methods   | AD-10, AD-11, AD-38 to AD-42          |
| `readPlatformFreeze`                                                                              | method    | AD-43                                 |
| `setAllowance`                                                                                    | method    | AD-12 to AD-15, AD-27, AD-44 to AD-48 |
| `setFreeze`, `setPlatformFreeze`                                                                  | methods   | AD-13 to AD-16, AD-27, AD-45 to AD-48 |
| `stopAdmission`, `settled`                                                                        | methods   | AD-54                                 |
| `createAdminLoginServices().localSetup`: `readProfile`                                            | method    | AD-6, AD-55                           |
| `localSetup`: `checkAllowanceDatabaseRole`, `checkRuntimeDatabaseRole`, `allowanceRoleExists`     | methods   | AD-56 to AD-60                        |
| `expectedAllowanceRights`, `errorCode`                                                            | functions | AD-31, AD-57                          |
| `./schemas`: the shapes of requests, answers, grants and refusals, for the server and the browser | schemas   | AD-2, AD-46, AD-66, AD-67             |
| `./db`: the table of the record                                                                   | table     | AD-3                                  |

### Errors

An operation returns its refusal as a code; nothing is thrown.

| Error                                                            | Means                                                                     | What changed                                | Statements                 |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------- | -------------------------- |
| `forbidden`                                                      | The caller may not enter Control                                          | Nothing                                     | AD-36                      |
| `not_available`                                                  | It is not granted, or does not exist; no difference is made               | Nothing                                     | AD-9, AD-13, AD-29         |
| `invalid_request`                                                | The command or the cursor is not well formed                              | Nothing                                     | AD-46                      |
| `allowance_revision_mismatch`, `freeze_revision_mismatch`        | It changed after the operator read it                                     | Nothing                                     | AD-45                      |
| `allowance_command_conflict`, `freeze_command_conflict`          | The command id belongs to another change                                  | Nothing                                     | AD-47                      |
| `allowance_unavailable`                                          | The usage account named is not that user's                                | Nothing                                     | AD-13                      |
| `unauthenticated`, `web_owner_changed`                           | The operator's session has ended or is another one                        | Nothing by a read; unknown for a change     | AD-21, AD-28               |
| `unavailable`                                                    | Something it needs could not be reached, or too many requests are running | Nothing                                     | AD-21, AD-26, AD-30, AD-41 |
| `outcome_unknown`                                                | The change may or may not have been saved                                 | Unknown; the same command can be sent again | AD-28, AD-48               |
| An error thrown by `createAdminServices`                         | The grants are not in order                                               | Nothing: Admin does not start               | AD-20                      |
| An error thrown by `readProfile` or `checkAllowanceDatabaseRole` | The profile, or the file of rights, is not in order                       | Nothing: Admin does not start               | AD-55, AD-57               |

### Configuration

| Setting                                  | Required                               | Checked by                   | Statements   |
| ---------------------------------------- | -------------------------------------- | ---------------------------- | ------------ |
| `db`: the API's ordinary database login  | Yes                                    | `checkRuntimeDatabaseRole`   | AD-58, AD-59 |
| `usageDb`: the allowance login           | Yes                                    | `checkAllowanceDatabaseRole` | AD-32, AD-56 |
| `environment`, `grants`                  | Yes                                    | `createAdminServices`        | AD-20        |
| `now`, `reportFailure`                   | No; the machine's clock, and no report | The types                    | AD-31, AD-35 |
| The five lines of the profile, `ADMIN_*` | Yes                                    | `readProfile`                | AD-6, AD-55  |

## Required behavior

### Operators and their grants

Constrained by [authority comes from grants](../../../docs/product/policies/operator-authority.md#authority-comes-from-grants).

- **AD-4** Only the private profile of a checkout makes somebody an operator: the local setup writes it for one user who has signed up, and only a repeat of that setup renews it. (for AD-P1)
- **AD-6** The profile grants its user entering Control, the platform's freeze, the summary of their own account, and the usage and the allowance of every account.
  Any grant for a summary names one user. (for AD-P1, AD-P2)
- **AD-5** There are five grants: entering Control, the platform's freeze, and for accounts reading the summary, reading the usage, and changing the allowance, which includes the account's freeze.
  None of them gives another. (for AD-P1, AD-P2)
- **AD-19** Nothing but a grant to the user of the verified session gives authority: not a story, the first sign-up, an email address or a GitHub identity, nor an operator, a grant or a mark that a browser sends.
  Several grants give together what each gives, and no more. (for AD-P1)
- **AD-20** When Admin is created with a grant that is malformed, given twice or meant for another environment, or with more grants than `MAX_GRANTS`, it does not start. (for AD-P1)
- **AD-35** A grant ends at the instant at which it expires. (for AD-P1)
- **AD-34** When a grant is taken back, it ends at once, also for a page that is already open. (not built)
  Without it, somebody who should no longer be an operator would remain one until the next restart. (for AD-P1)
- **AD-7** `me` answers with the environment and with each action that the caller may do now, once, and with nothing about an account.
  Without it, the screens could not offer an operator what they may do. (for AD-P8)
- **AD-36** If the caller may not enter Control, no operation reads, changes or records anything, and a well-formed request is answered with `forbidden`.
  Without it, anybody who is signed in could fill the record. (for AD-P1, AD-P4)
- **AD-9** If the grant for it is missing, or the account does not exist, the answer is the same: `not_available`. (for AD-P1, AD-P3)

### Finding an account

Constrained by [finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account).

- **AD-8** `listAccounts` returns exactly the existing users whose summary is granted to the caller; one who no longer exists is left out without a word. (for AD-P1, AD-P3)
- **AD-37** Of a person, `listAccounts` and `readAccount` tell the user id, the display name and the time of sign-up, and nothing more. (for AD-P2)
- **AD-17** For a caller who may read the usage of every account, `listUsageAccounts` returns a page of the accounts that can spend: user id, creation time, frozen or not, and in each mode the allowance, the settled money and the part of it that may still change.
  It holds no name and no address. (for AD-P2, AD-P5)

### Reading spending

Constrained by [reading spending](../../../docs/product/experience/operator-accounts-and-spending.md#reading-spending). What the figures mean is [Usage's](../../commerce/usage/REQUIREMENTS.md#reads).

- **AD-11** `readUsage` returns, for each mode, every active limit of the account and of the platform: whose it is, what it covers, its amount, version and current period, and what it counts, has settled, holds and leaves. (for AD-P5)
- **AD-38** `readUsage` also returns the id of the usage account, how much of each mode's settled money is an estimate that may still change, and the last freeze change of the account and of the platform, with who made it, when and why. (for AD-P5)
- **AD-39** The account's spending by kind, supplier and model comes in pages: the first of each mode with `readUsage`, each later one from `readSpending`, which goes on after the entry that the page before names in `next`.
  The last page names none. (for AD-P5)
- **AD-10** The two modes, scripted and live, have figures and limits of their own: neither is shown in place of the other or added to it, and a change names the one it is for. (for AD-P5, AD-P6)
- **AD-40** When a user has no usage account, the answer is `missingAccount`, with the platform's freeze from `readUsage`, and never zeros.
  Without it, somebody who was never given an allowance would look like somebody who has spent nothing. (for AD-P5)
- **AD-41** If any part of a read of spending fails or does not have the expected shape, the answer is `unavailable`, without a figure. (for AD-P5)
- **AD-42** Every answer about accounts, their spending or the platform's freeze says when it was read.
  Without it, a figure of an hour ago would pass for one of now. (for AD-P5)
- **AD-43** For a caller who may change it, `readPlatformFreeze` returns the last change of the platform's freeze, or that there was none.
  Without it, an operator could not say which state they want to change. (for AD-P8)

### Changing an allowance or a freeze

Constrained by [setting the limit](../../../docs/product/experience/operator-accounts-and-spending.md#setting-the-limit) and [freezing spending](../../../docs/product/experience/operator-accounts-and-spending.md#freezing-spending). [Usage](../../commerce/usage/REQUIREMENTS.md#setting-limits) carries a change out.

- **AD-12** `setAllowance` sets the lifetime limit of one account in one mode to an absolute amount. (for AD-P8)
- **AD-44** When `setAllowance` names no usage account, the user's account is created together with the limit, or neither is.
  Without it, somebody without an account could never be given an allowance, or an account would remain that nobody asked for. (for AD-P7, AD-P8)
- **AD-16** `setFreeze` freezes or unfreezes the spending of one account, and `setPlatformFreeze` that of everybody. (for AD-P8)
- **AD-13** If the usage account that a change names is not that of the user it names, nothing is saved, and the answer is `allowance_unavailable`, or `not_available` for a freeze. (for AD-P6)
- **AD-45** If the limit or the freeze no longer has the version that the change names, or already exists where it names none, nothing is saved, and the answer is `allowance_revision_mismatch` or `freeze_revision_mismatch`. (for AD-P6)
- **AD-46** If a change has no reason, or anything in it is missing, unknown or out of bounds, the answer is `invalid_request`, and nothing is recorded or saved. (for AD-P4, AD-P6)
- **AD-18** For an account granted to them, an operator sees each feature, whether the account holds it, its configuration and its last change with who, when and why, and grants, revokes or configures it under the rules for a change of the allowance ([features](../../../docs/product/experience/operator-accounts-and-spending.md#features)). (not built) (for AD-P8)
- **AD-33** An operator to whom it is granted gives an ordinary document collection a new Owner ([DC-167](../../platform/document-collections/REQUIREMENTS.md#named-collaboration)), under the rules for a change of the allowance. (not built) (for AD-P8)

### What became of a change

- **AD-14** When an operator who still holds the grant sends the same command again, the answer is `sameCommand` with the version that it gave the first time, and nothing changes, also after later changes. (for AD-P7)
- **AD-47** If a command id arrives with another content, for another account or from another operator, nothing is saved, and the answer is `allowance_command_conflict` or `freeze_command_conflict`, which tells nothing of the first command.
  Without it, a second change would be answered as saved and never made. (for AD-P7)
- **AD-15** If the answer to a change is a refusal other than `outcome_unknown`, `unauthenticated` and `web_owner_changed`, this sending of it has saved nothing. (for AD-P7)
- **AD-48** If anything goes wrong after Usage may have saved a change, the answer is `outcome_unknown`. (for AD-P7)
- **AD-28** If only the check after a change finds that the session or a grant has ended, the change stays as it was made and its receipt is withheld: the answer is `unauthenticated` or `web_owner_changed` for the session, and otherwise `outcome_unknown`. (for AD-P1, AD-P7)

### The record

Constrained by [every action is attributed](../../../docs/product/policies/operator-authority.md#invariants).

- **AD-22** Before anything about an account is released, and before a change is handed to Usage, a row for each account concerned, or one for the platform, is stored for good; if that is not certain, nothing is released or changed.
  A list with nobody in it leaves one row. (for AD-P4)
- **AD-23** When an operator asks for a user who is not granted to them or does not exist, a row with the outcome `denied` is stored before the answer.
  Without it, nobody could see that an operator tries accounts that are none of their business. (for AD-P4)
- **AD-49** When the database's clock says that a grant for one account has expired (AD-29), a row with the outcome `denied` is stored too. (not built) (for AD-P4)
- **AD-52** The row of such a refusal does not say which user was asked for. (no reason found)
- **AD-50** Reading the platform's freeze, and a refusal that concerns no single account, leave no row. (no reason found)
- **AD-24** A row names the operator, the environment, the action and its purpose, the outcome, the grant's designation, the account concerned or the platform, the time, and an id: that of the command, or one that joins the rows of one read. (for AD-P4)
- **AD-51** A row holds no name, address, amount, reason, session, credential or content.
  Without it, private facts would be kept for years after the account is gone. (for AD-P2)
- **AD-25** The row of a change says that it was allowed, not that it was made: what was saved stands in Usage's own record, under the same command id, with the operator and the reason ([USG-86, USG-190](../../commerce/usage/REQUIREMENTS.md#setting-limits)).
  Without it, a change that failed would stand on record as made. (for AD-P4)

### Failures and shutdown

- **AD-26** If something that decides about a request cannot be reached, the request is refused as `unavailable`, or for a change as AD-48 says; no weaker check takes its place, and an outage is never answered with `not_available`. (for AD-P1, AD-P7)
- **AD-31** When an operation fails unexpectedly, the host is told the step that failed, and `errorCode` makes of the error a short code that may be logged, and never its message, its SQL or a value. (for AD-P11)
- **AD-53** A refusal holds its code and nothing about the cause. (for AD-P11)
- **AD-54** When Admin is told to stop, it admits no further request, and `settled` resolves once the admitted ones have ended.
  Without it, a change could be cut off in the middle. (for AD-P9)

### Local setup

What the setup command and the API's start use before there is an operator. Whoever finds a problem with it does not start Admin ([API-67](../../../apps/api/REQUIREMENTS.md)).

- **AD-55** If the profile is not a regular file that only its owner can read, does not hold exactly its five lines, or names another checkout, login or database, it is refused, with a message that repeats none of its values. (for AD-P10, AD-P11)
- **AD-56** `checkAllowanceDatabaseRole` names each right and power that the allowance login has beyond its [file of rights](../../../infra/development/admin-allowance-grants.sql), and each that it lacks. (for AD-P10)
- **AD-57** If the file of rights holds anything that cannot be understood with certainty, it is refused before the database is asked.
  Without it, the setup could run a statement that is hidden in the file and gives something to another login, which no check of this one would show. (for AD-P10)
- **AD-58** `checkRuntimeDatabaseRole` reports each way in which the API's ordinary login could do more to the record than add a row, or pass that right on: by a right of its own or of everybody, a power, a role, ownership or a function.
  Without it, whoever has that login could erase what an operator did. (for AD-P4, AD-P10)
- **AD-59** `checkRuntimeDatabaseRole` reports, in the same ways, whether that login could write a limit, a limit change or a freeze, or delete, empty or put a trigger on Usage's totals, windows and allocations, or change in which window an operation was counted ([USG-248](../../commerce/usage/REQUIREMENTS.md#owned-data)). (for AD-P10)
- **AD-60** `allowanceRoleExists` says whether the allowance login exists.
  Without it, the setup could not tell a first setup from one whose profile or login was lost. (for AD-P10)

### Public surface

- **AD-1** `@offscreen/admin` exports at runtime exactly `createAdminLoginServices`, `createAdminServices`, `errorCode` and `expectedAllowanceRights`.
  Without it, another package could reach accounts past the checks and the record. (for AD-P1, AD-P4)
- **AD-2** `@offscreen/admin/schemas` exports at runtime exactly `accountUsageSchema`, `adminAccountSchema`, `adminAccountsSchema`, `adminActionSchema`, `adminGrantSchema`, `adminGrantsSchema`, `adminMeSchema`, `adminProblemSchema`, `allowanceReceiptSchema`, `environmentSchema`, `freezeReceiptSchema`, `lowercaseUuidSchema`, `modeSchema`, `platformFreezeSchema`, `setAllowanceSchema`, `setFreezeSchema`, `setPlatformFreezeSchema`, `spendingPageSchema`, `spendingQuerySchema`, `usageAccountsQuerySchema`, `usageAccountsSchema` and `userIdSchema`. (no reason found)
- **AD-3** `@offscreen/admin/db` exports at runtime exactly `accessAudit` and `adminSchema`. (no reason found)

## Services

Five, because the local setup checks run before any grant or login exists, so they cannot be part of the service that answers requests.
A statement no row names holds for the package as a whole. AD-18 (features) and AD-33 (the Owner of a collection), both not built, are in no row: building them needs its own decision on this list.

| Service                  | Responsible for                                                             | Statements                                                               | May call                                          | Not its job                    |
| ------------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------- | ------------------------------ |
| `AccessService`          | Who may do what now, and the audit row written first                        | AD-5, AD-9, AD-19 to AD-26, AD-29, AD-34 to AD-36, AD-49 to AD-52, AD-63 | none                                              | Reading accounts or money      |
| `AccountReadingService`  | What an operator may see: own actions, accounts, usage, platform freeze     | AD-7, AD-8, AD-10, AD-11, AD-17, AD-37 to AD-43, AD-67, AD-68            | `AccessService`                                   | Changes                        |
| `SpendingControlService` | Setting allowances and freezes, and what each outcome means                 | AD-12 to AD-16, AD-27, AD-28, AD-44 to AD-48, AD-65                      | `AccessService`                                   | The ledger, which is Usage's   |
| `AdminOperationsService` | The API's entry point: four requests at once, clean shutdown, safe failures | AD-30, AD-31, AD-53, AD-54, AD-69                                        | `AccountReadingService`, `SpendingControlService` | Any rule about grants or money |
| `LocalSetupService`      | Checking the private profile file and database logins                       | AD-4, AD-6, AD-55 to AD-60                                               | none                                              | Requests                       |

`AccessService` has five constructor dependencies: besides the grants, the clock, the failure log and its records, AuthN's user directory, because a request about an unknown account is answered before anything is disclosed. `AccountReadingService` receives the same directory for the summaries it shows.

## Files

The folder column counts type-only imports.

| Folder         | Holds                                                | May import from                                             |
| -------------- | ---------------------------------------------------- | ----------------------------------------------------------- |
| `schemas/`     | The browser-safe shapes and the `./schemas` entry    | none                                                        |
| `db/`          | The audit table and one SQL value                    | none                                                        |
| `failures/`    | What may be said about an unexpected failure         | none                                                        |
| `access/`      | Who may do what now, and the audit row               | `schemas/`, `db/`, `failures/`                              |
| `usage/`       | Admin's calls to Usage through the allowance login   | `db/`                                                       |
| `reading/`     | What an operator may see                             | `schemas/`, `access/`, `usage/`, `failures/`                |
| `spending/`    | Setting allowances and freezes                       | `schemas/`, `failures/`, `access/`, `usage/`                |
| `operations/`  | The API's entry point                                | `schemas/`, `failures/`, `access/`, `reading/`, `spending/` |
| `local-setup/` | The private profile file and the two database logins | `schemas/`, `db/`                                           |
| `./`           | The server entry and the wiring                      | every folder                                                |

| File                                     | Its job                                                                                                                                                                     | Must not hold                                                                                             |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `index.ts`                               | The server entry: the two create functions, the two pure rules, and the types a host names (AD-1).                                                                          | Wiring (`admin.module.ts`)                                                                                |
| `admin.module.ts`                        | Creates the services for the API and for local setup.                                                                                                                       | Any check or default decision about a request (the services)                                              |
| `schemas/index.ts`                       | The `./schemas` entry: exports the names of AD-2.                                                                                                                           | Declarations (the `*.schema.ts` files beside it)                                                          |
| `schemas/admin.schema.ts`                | Declares grants, the caller's actions, account, usage, spending, allowance and problem shapes, and the refusal codes.                                                       | Freeze shapes (`schemas/freeze.schema.ts`)                                                                |
| `schemas/freeze.schema.ts`               | Declares the freeze commands, receipts, the platform freeze and the Usage account list.                                                                                     | Field bounds used by other shapes (`schemas/values.schema.ts`)                                            |
| `schemas/values.schema.ts`               | Declares the bounded values: IDs, amounts, versions, reason, instant.                                                                                                       | Shapes of a request or response (the other two schema files)                                              |
| `schemas/values.rules.ts`                | The byte-length, control-character and bigint-range checks of those values, and the schemas built from them.                                                                | The values themselves (`schemas/values.schema.ts`)                                                        |
| `db/access-audit.table.ts`               | Declares `admin.access_audit`, the `./db` entry (AD-3).                                                                                                                     | Building a row (`access/audit.mapper.ts`)                                                                 |
| `db/drizzle.mapper.ts`                   | Binds a list of strings as one SQL array.                                                                                                                                   | Queries (the repositories)                                                                                |
| `failures/failure-log.client.ts`         | `FailureLog`: tells the host's log the failing step, and survives a log that throws (AD-31, AD-69).                                                                         | Choosing what a request answers (the services)                                                            |
| `failures/failures.errors.ts`            | Declares `StepFailed`, what a named step threw.                                                                                                                             | Reporting it (`failures/failure-log.client.ts`)                                                           |
| `failures/failures.mapper.ts`            | Names the step of whatever a piece of work throws.                                                                                                                          | The error code (`failures/failures.rules.ts`)                                                             |
| `failures/failures.rules.ts`             | Decides the short error code that may be logged (AD-31).                                                                                                                    | Writing to the log (`failures/failure-log.client.ts`)                                                     |
| `access/access.service.ts`               | `AccessService`: trusts the grants, checks grant, session and database clock, writes the audit row and then releases or admits (AD-9, AD-21 to AD-23, AD-29).               | Reading an account or a figure for a response (`reading/account-reading.service.ts`)                      |
| `access/access.repository.ts`            | `AccessRepository`: inserts audit rows and asks the database clock whether grants are unexpired.                                                                            | A user's summary, which AuthN's directory gives the services; any call to Usage (`usage/usage.client.ts`) |
| `access/access.rules.ts`                 | Decides which grant covers what and what a lapsed grant or ended session answers (AD-6, AD-19, AD-20, AD-35).                                                               | Reading the clock or the session (`access/access.service.ts`)                                             |
| `access/audit.mapper.ts`                 | Builds the audit rows of a disclosure, a list, a denial and a change attempt (AD-24, AD-52).                                                                                | Writing them (`access/access.repository.ts`)                                                              |
| `access/audit.types.ts`                  | Declares one audit row as a caller states it.                                                                                                                               | Building it (`access/audit.mapper.ts`)                                                                    |
| `access/admin-result.types.ts`           | Declares the caller, its session answer and the result shape.                                                                                                               | Figures or receipts (the feature that answers them)                                                       |
| `access/admin-result.mapper.ts`          | Makes a success or a refusal result.                                                                                                                                        | Choosing the refusal code (the rules)                                                                     |
| `usage/usage.client.ts`                  | `UsageClient`: every call to Usage, with the allowance login, and the bound of a change's transaction (AD-65).                                                              | Grant checks and what an answer means (`spending/`)                                                       |
| `usage/usage.types.ts`                   | Declares what Usage answers about one account's usage and spending.                                                                                                         | Calling Usage (`usage/usage.client.ts`)                                                                   |
| `reading/account-reading.service.ts`     | `AccountReadingService`: what an operator may do and see: accounts, usage, spending pages, usage accounts and the platform freeze (AD-7, AD-8, AD-11, AD-17, AD-39, AD-43). | Shaping figures for the wire (`reading/usage-figures.mapper.ts`)                                          |
| `reading/usage-figures.mapper.ts`        | Converts Usage's limits, spending, freezes and account list into the wire's shapes (AD-11, AD-38).                                                                          | Calling Usage (`usage/usage.client.ts`)                                                                   |
| `spending/spending-control.service.ts`   | `SpendingControlService`: admits a change, has Usage write it inside the two grant checks and answers the receipt (AD-12, AD-16, AD-28, AD-44, AD-48).                      | What a Usage answer means (`spending/spending.rules.ts`)                                                  |
| `spending/spending.rules.ts`             | Validates the three commands and decides what each Usage answer means (AD-14, AD-15, AD-45 to AD-48).                                                                       | The arguments Usage is given (`spending/spending.mapper.ts`)                                              |
| `spending/spending.mapper.ts`            | Converts a command into the arguments of Usage's limit and freeze changes (AD-13, AD-27).                                                                                   | Refusing a command (`spending/spending.rules.ts`)                                                         |
| `spending/spending.types.ts`             | Declares the commands, a change, Usage's answers and the receipt.                                                                                                           | Errors (`spending/spending.errors.ts`)                                                                    |
| `spending/spending.errors.ts`            | Declares the two errors that roll Usage's transaction back.                                                                                                                 | Deciding when to roll back (`spending/spending-control.service.ts`)                                       |
| `operations/admin-operations.service.ts` | `AdminOperationsService`: runs a bounded number of requests at once, drains at shutdown and answers `unavailable` for a failure (AD-30, AD-54).                             | Grants and money (the services it calls)                                                                  |
| `local-setup/local-setup.service.ts`     | `LocalSetupService`: reads the private profile and checks both database logins.                                                                                             | Parsing the file or the grant file (`local-setup/*.rules.ts`)                                             |
| `local-setup/profile-file.client.ts`     | `ProfileFileClient`: reads a private regular file from this machine's disk.                                                                                                 | What the text must contain (`local-setup/local-profile.rules.ts`)                                         |
| `local-setup/local-profile.rules.ts`     | Validates the profile text and file properties and expands the designation into grants (AD-6, AD-55).                                                                       | Opening the file (`local-setup/profile-file.client.ts`)                                                   |
| `local-setup/grant-file.rules.ts`        | Reads the allowance grant file strictly and compares rights (AD-56, AD-57).                                                                                                 | Reading the catalogs (`local-setup/login-rights.repository.ts`)                                           |
| `local-setup/login-rights.repository.ts` | `LoginRightsRepository`: reads from PostgreSQL's catalogs what the two logins may do (AD-56, AD-58 to AD-60).                                                               | The expected rights (`local-setup/grant-file.rules.ts`)                                                   |
| `local-setup/login.types.ts`             | Names the two logins and the local database.                                                                                                                                | Rights (`local-setup/grant-file.rules.ts`)                                                                |

## Owned data

The columns are in [the table's declaration](src/db/access-audit.table.ts); the migrations are in [`@offscreen/db`](../../foundation/db/README.md).

| Data                             | Kept until                                                                                                                    | Erased by                      | Statements                               |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ---------------------------------------- |
| `admin.access_audit`: the record | [5 years, or longer where the law requires it](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted) | [Nothing yet](#defects-to-fix) | AD-22, AD-24, AD-51, AD-58, AD-61, AD-62 |

- **AD-61** A row stays when the account of the operator or of the user it names is deleted. (inspection) (for AD-P4)
- **AD-62** When a row is 5 years old, or older where the law requires it to be kept longer, it is deleted, and never before. (not built)
  Without it, who was looked at and when would be kept for ever. (for AD-P4)

## Invariants

- **AD-21** Before anything is released and before a change is handed to Usage, the operator's session and every grant used are looked at again; if one has ended or changed or cannot be checked, everything is withheld and nothing is changed. (for AD-P1)
- **AD-29** For spending and freezes, a grant counts only while the database's clock agrees, before and after a read, before a change and right before it is final; otherwise the answer is `not_available` and nothing is saved.
  Without it, a slow clock or a slow change would prolong a grant. (for AD-P1)
- **AD-63** The database's clock is asked in the same way for the summary of an account and for the list of them. (not built) (for AD-P1)
- **AD-27** A change of an allowance alters no freeze, no other limit, no recorded cost and nothing that is still held or owed, also when it sets the limit below that; a freeze alters no limit, no cost and nothing held.
  Neither alters a feature. (for AD-P6)
- **AD-64** Admin never sends a change a second time by itself, asks for nothing repeatedly and starts no writing. (inspection)
  Without it, a change that the operator had given up could still be made. (for AD-P6)
- **AD-32** The allowance login is read only from the private profile and used only by the API's local Admin entry; the ordinary API, the Worker, the Web and every release build never receive it. (inspection) (for AD-P10)

## Bounds

- **AD-30** **Limit:** at most `MAX_ACTIVE_REQUESTS` requests run at once in a process; a further one is refused at once as `unavailable` and never waits. (for AD-P9)
- **AD-65** **Limit:** the transaction of a change ends within 5 s, after waiting at most as long for Usage's lock as [Usage allows](../../commerce/usage/REQUIREMENTS.md#bounds) (USG-48).
  Without it, a stuck change would hold up everybody's paid work. (for AD-P9)
- **AD-66** **Limit:** an id, a reason, a name, a cursor, an amount and a version stay within the bounds of `./schemas`, and the profile within `MAX_PROFILE_BYTES`; what is over them is refused, never cut. (for AD-P9)
- **AD-67** **Limit:** money is a whole number of microdollars in decimal text, never a floating point number; a total that is longer than 100 characters makes the read `unavailable` instead of being cut. (for AD-P5)
- **AD-68** **Limit:** a page of spending or of usage accounts holds at most `PAGE_SIZE` entries, and says whether there are more. (for AD-P9)

| Policy value                         | Value                                                                       | Serves       |
| ------------------------------------ | --------------------------------------------------------------------------- | ------------ |
| `MAX_ACTIVE_REQUESTS`                | 4                                                                           | AD-30        |
| `PAGE_SIZE`                          | 50                                                                          | AD-68        |
| `MAX_GRANTS`                         | 200, and so at most 200 accounts in the list of AD-8                        | AD-20        |
| `MAX_PROFILE_BYTES`                  | 64 KiB                                                                      | AD-66        |
| User id                              | 1 to 256 UTF-8 bytes, no control character                                  | AD-66        |
| Command, account and designation id  | A UUID in lowercase                                                         | AD-66        |
| Reason                               | 1 to 1,024 UTF-8 bytes, not blank, no control character                     | AD-46, AD-66 |
| `MAX_NAME_BYTES`: a display name     | 4,096 UTF-8 bytes                                                           | AD-66        |
| Amount, version                      | 0, for a version 1, to 2^63 − 1                                             | AD-66        |
| Life of a grant from the local setup | 7 days ([`admin-setup.ts`](../../../infra/development/admin-setup.ts))      | AD-4, AD-35  |
| Connections of the allowance login   | 2 ([its rights](src/local-setup/grant-file.rules.ts))                       | AD-56        |
| Its pool, for the API's start        | 2 s to connect, 5 s for a statement or an idle transaction ([source][pool]) | AD-65        |

[pool]: ../../../apps/api/src/host/local-admin/local-admin.service.ts

## Best effort

- **AD-69** If the host's log fails while a failure is reported to it, the report is lost and the answer to the operator stays the same. (for AD-P7)

## Concerns

| Concern                   | Answer                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| Authorization             | AD-4 to AD-6, AD-9, AD-19, AD-21, AD-29, AD-34 to AD-36                                             |
| Untrusted input           | AD-19, AD-20, AD-46, AD-55, AD-57, AD-66                                                            |
| Secrets and personal data | AD-31, AD-32, AD-37, AD-51, AD-53, AD-55                                                            |
| Concurrent calls          | AD-30, AD-45                                                                                        |
| Repetition and retry      | AD-14, AD-47, AD-64                                                                                 |
| A dependency fails        | AD-22, AD-26, AD-41, AD-48, AD-69                                                                   |
| Atomicity                 | AD-29, AD-44; the row of the record is stored before the change and apart from it (AD-22, AD-25)    |
| Retention and erasure     | AD-51, AD-61, AD-62                                                                                 |
| Telemetry                 | AD-31, AD-53, AD-69                                                                                 |
| Paid or external calls    | None: it calls only its two databases. What an account may spend is set here and enforced by Usage. |

## Not required

- Limits, their windows, the counting of spending, what a freeze stops, and the record of each change: [Usage](../../commerce/usage/REQUIREMENTS.md).
- Limits by period, kind, supplier or model, and platform limits: [open in Usage](../../commerce/usage/REQUIREMENTS.md#open-questions). Creating an account without an allowance: the provisioning scripts in `infra/development/`.
- Operators of a real release, with their own way of signing in, a renewed sign-in before a change, grants for a case and a screen that gives grants: intended, not built ([operator access](../../../docs/system/identity-and-access.md#not-required), [Administration](../../../work/backlog/administration/PROPOSAL.md)). The local profile is no model for them.
- Acting as a participant, general SQL, a role that opens everything ([operator authority](../../../docs/product/policies/operator-authority.md#invariants)); refunds, offers and payments ([back office](../../../work/backlog/operator-back-office/PROPOSAL.md)).
- Editing a story, its history or its Library ([operator investigation](../../../docs/product/experience/operator-investigation.md#not-required)).
- Protection against the owner of the machine or a taken-over API process, and a check of every right in the database: the two logins keep trusted code paths apart, no more. [Usage's known gaps](../../commerce/usage/README.md#known-gaps) and [the database package](../../foundation/db/REQUIREMENTS.md#not-required) say what remains.
- Sessions and what ends one: [identity and access](../../../docs/system/identity-and-access.md#authentication).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open. Admin runs only on a developer's machine today, so no real person is affected yet.

- **Defect:** a grant that is taken back goes on working until the API is started again, for at most the 7 days until it expires. The [product](../../../docs/product/policies/operator-authority.md#authority-comes-from-grants) ends it at once, also for pages that are open. Decides: the tech lead, how, before anybody but the developer becomes an operator. Waits: AD-P1, AD-34.
- **Defect:** the record is never deleted. Target: [5 years, or longer where the law requires it](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted). The API's login may not delete a row, so another one has to do it. Decides: the period is settled; the tech lead, how. Waits: AD-P4, AD-62.
- **Defect:** when a grant for one account is still valid by the application's clock and expired by the database's, the operator is refused and the record says nothing of it. Decides: the tech lead, how. Waits: AD-P4, AD-49.
- **Defect:** the name and the sign-up time of a person are shown by the application's clock alone. If that clock is slow, an expired grant still opens them. Decides: the tech lead, how. Waits: AD-P1, AD-63.
- **Defect:** an operator can neither see nor change an account's features, nor give a shared collection a new Owner, though both are decided. Decides: the tech lead, when; [Entitlements](../../commerce/entitlements/REQUIREMENTS.md) offers its part, [Document Collections](../../platform/document-collections/REQUIREMENTS.md) not yet. Waits: AD-P8, AD-18, AD-33.
- **Defect:** when a change that is not confirmed is sent again and refused, the screen says "Not saved", though the first sending may have saved it. It is a defect of [Admin Web](../../web/admin/REQUIREMENTS.md#open-questions) (ADW-20): AD-15 speaks of one sending.

### Questions for the owner

No question about a person, money or the product was found that a product page does not answer.

### For the tech lead to find out

- **Needs clarification:** what else must an operator be able to do, and who writes the statements for it? The product promises more than this set holds: [looking into how a passage was written](../../../docs/product/experience/operator-investigation.md), which the [system pages](../../../docs/system/observability-and-operability.md#not-required) give to Admin, with a reason tied to a case, for which the record has no place; [the state of the services we rely on](../../../docs/product/experience/operator-service-health.md); restoring a closed account; answering a person's request about their data; and removing what the law or safety requires. Recommended: one issue for each, beginning with who may invoke a deletion, which is [open for the whole system](../../../docs/system/privacy-and-data-lifecycle.md#not-required). Decides: the tech lead, the order. Waits: statements for each.
- **Needs clarification:** should looking at the platform's freeze leave a record too, and a refusal that names no account? The [product](../../../docs/product/policies/operator-authority.md#invariants) records every operator action, and no reason was found for these exceptions. Recommended: record both; it costs one row. Decides: the tech lead. Waits: AD-P4, AD-50.
- **Needs clarification:** why does the record of a refusal not say whose account was asked for? The operator cannot read the record, so nothing would be given away, and whoever examines a misuse needs it. Recommended: name the user when there is one, and nothing otherwise, because an operator may have typed anything. Decides: the tech lead. Waits: AD-23, AD-52.
- **Needs clarification:** who reads the record, and how? No screen, command or login shows it; only the owner of the database can look, though the [information view](../../../docs/architecture/information.md) names operators with a grant as its readers. Recommended: a read of its own with a grant of its own, before a second person becomes an operator. Decides: the tech lead. Waits: AD-P4.
- **Needs clarification:** how does an operator find the person who writes to them? The local operator sees the name of their own account only, and all others as user ids; there is no way from an email address to an account. Recommended: a lookup of one exact address under a grant of its own, with a record, as support tools commonly do it; the [product page](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account) has to say so first. Decides: the tech lead proposes the wording, the owner approves it. Waits: AD-P2, AD-P5.
- **Needs clarification:** what does an operator see of an account that is closed or deleted? Once its details are gone, its spending can no longer be read here, though Usage keeps it and the list still shows it. Recommended: settle it with the deletion of accounts ([AN-98](../../platform/authn/REQUIREMENTS.md)). Decides: the tech lead. Waits: AD-9, AD-17.
- **Needs clarification:** may a grant cover every account? The [product](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account) speaks of a grant for every account's spending, while the [system page](../../../docs/system/identity-and-access.md#operator-and-developer-access) wants each grant to name its subject. Recommended: say on the system page that the subject may be every account, for spending only. Decides: the tech lead. Waits: AD-6.
- **Needs clarification:** how fast must a read be? No target is set, and nobody has measured one. Recommended: none while there is one local operator. Decides: the tech lead. Waits: a statement under Bounds.
- **Needs clarification:** what goes wrong when `./schemas` or `./db` exports one more name? The [verification rule](../../../.agents/rules/verification.md#tests-are-specification) asks for the exact names, and nobody was found whom one more would harm. Recommended: settle it once for all sets. Decides: the tech lead. Waits: AD-2, AD-3.
