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

- **AD-P1** **Nobody looks or acts without a grant.** An operator is somebody who was made one by name, for named actions and a limited time. Nothing that a person owns, does or sends from a browser makes them one. When the grant has run out or the sign-in has ended, the next answer is withheld and the next change is not made. An account that they may not see looks as if it did not exist, and they do not learn how many there are. Taking a grant back early still needs a restart, which is a defect.
  For: [operator access](../../../docs/system/identity-and-access.md#operator-and-developer-access), [authority comes from grants](../../../docs/product/policies/operator-authority.md#authority-comes-from-grants), [finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account).
- **AD-P2** **An operator sees little of a person.** Where it is granted: a name and the time of sign-up; what the account may spend and has spent; whether its spending is frozen. Never an email address or a payment detail. A grant for an account never opens a word of a story: that needs a grant of its own, and is not built yet.
  For: [what an operator sees](../../../docs/product/policies/operator-authority.md#what-an-operator-sees), [who sees a story](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story), [finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account).
- **AD-P4** **Every action of an operator leaves a record first.** It says which operator, what, about whom, when, why and under which grant. If the record cannot be written, nothing is shown and nothing is changed. The application that writes the record cannot alter it. It stays for 5 years, or longer where the law requires it. Some actions, the reason for a look and the deletion after 5 years are [still missing](#defects-to-fix).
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
- **AD-P10** **The power over spending stays in one place.** While Storyhand runs, only the local Admin can change what accounts may spend or freeze them; besides it, only the setup scripts on a developer's machine set limits. If a login to the database could do more than it should, or the private file that names the operator is not in order, Admin does not start.
  For: [secrets and credentials](../../../docs/system/security-boundaries.md#secrets-and-credentials), [the API](../../../apps/api/REQUIREMENTS.md) (API-67), [local development](../../../infra/development/REQUIREMENTS.md) (DEV-20).
- **AD-P11** **A failure says where, and nothing private.** The developer is told which step failed and a short code for the kind of failure. What the error said, what somebody typed and anything about a person stay out of the logs and the answers.
  For: [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [trust boundaries](../../../docs/system/security-boundaries.md#trust-boundaries).

## Interface

### Offers

| Name                                                                                              | Kind      | Statements                               |
| ------------------------------------------------------------------------------------------------- | --------- | ---------------------------------------- |
| `createAdminServices`: the operations below, over two databases and the grants                    | function  | AD-20                                    |
| `me`                                                                                              | method    | AD-7                                     |
| `listAccounts`, `readAccount`                                                                     | methods   | AD-8, AD-42                              |
| `listUsageAccounts`                                                                               | method    | AD-17, AD-42                             |
| `readUsage`, `readSpending`                                                                       | methods   | AD-10, AD-11, AD-26, AD-39, AD-40, AD-42 |
| `readPlatformFreeze`                                                                              | method    | AD-43                                    |
| `setAllowance`                                                                                    | method    | AD-12 to AD-15, AD-27, AD-44 to AD-47    |
| `setFreeze`, `setPlatformFreeze`                                                                  | methods   | AD-13 to AD-16, AD-27, AD-45 to AD-47    |
| `stopAdmission`, `settled`                                                                        | methods   | AD-54                                    |
| `createAdminLoginServices().localSetup`: `readProfile`                                            | method    | AD-6, AD-55                              |
| `localSetup`: `checkAllowanceDatabaseRole`, `checkRuntimeDatabaseRole`, `allowanceRoleExists`     | methods   | AD-56 to AD-60                           |
| `expectedAllowanceRights`, `errorCode`                                                            | functions | AD-31, AD-57                             |
| `./schemas`: the shapes of requests, answers, grants and refusals, for the server and the browser | schemas   | AD-2, AD-46, AD-67                       |
| `./db`: the table of the record                                                                   | table     | AD-2                                     |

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
| `unavailable`                                                    | Something it needs could not be reached, or too many requests are running | Nothing                                     | AD-15, AD-21, AD-26, AD-30 |
| `outcome_unknown`                                                | The change may or may not have been saved                                 | Unknown; the same command can be sent again | AD-15, AD-28               |
| An error thrown by `createAdminServices`                         | The grants are not in order                                               | Nothing: Admin does not start               | AD-20                      |
| An error thrown by `readProfile` or `checkAllowanceDatabaseRole` | The profile, or the file of rights, is not in order                       | Nothing: Admin does not start               | AD-55, AD-57               |

### Configuration

| Setting                                  | Required                               | Checked by                   | Statements   |
| ---------------------------------------- | -------------------------------------- | ---------------------------- | ------------ |
| `db`: the API's ordinary database login  | Yes                                    | `checkRuntimeDatabaseRole`   | AD-58, AD-59 |
| `usageDb`: the allowance login           | Yes                                    | `checkAllowanceDatabaseRole` | AD-32, AD-56 |
| `environment`, `grants`                  | Yes                                    | `createAdminServices`        | AD-20        |
| `now`, `reportFailure`                   | No; the machine's clock, and no report | The types                    | AD-21, AD-31 |
| The five lines of the profile, `ADMIN_*` | Yes                                    | `readProfile`                | AD-6, AD-55  |

## Required behavior

### Operators and their grants

Constrained by [authority comes from grants](../../../docs/product/policies/operator-authority.md#authority-comes-from-grants).

- **AD-4** Only the private profile of a checkout makes somebody an operator: the local setup writes it for one user who has signed up, and only a repeat of that setup renews it. (for AD-P1)
- **AD-6** The profile grants its user entering Control, the platform's freeze, the summary of their own account, and the usage and the allowance of every account.
  Only this profile may give a grant for every account, and only for those two; a grant for a summary names one user. (for AD-P1, AD-P2)
- **AD-5** There are five grants: entering Control, the platform's freeze, and for accounts reading the summary, reading the usage, and changing the allowance, which includes the account's freeze.
  None of them gives another. (for AD-P1, AD-P2)
- **AD-19** Nothing but a grant to the user of the verified session gives authority: not a story, the first sign-up, an email address or a GitHub identity, nor anything that a browser sends.
  A grant names the operator, the action, the account, the environment, the purpose and the expiry.
  Several grants give together what each gives, and no more. (for AD-P1)
- **AD-20** When Admin is created with a grant that is malformed, given twice or meant for another environment, or with more grants than `MAX_GRANTS`, it does not start. (for AD-P1)
- **AD-34** When a grant is taken back, it ends at once, also for a page that is already open. (not built)
  Without it, somebody who should no longer be an operator would remain one until the next restart, or until the grant expires. (for AD-P1)
- **AD-7** `me` answers with the environment and with each action that the caller may do now, once.
  It tells nothing about an account, and so leaves no row in the record.
  Without it, the screens could not offer an operator what they may do. (for AD-P4, AD-P8)
- **AD-36** If the caller may not enter Control, no operation reads, changes or records anything, and a well-formed request is answered with `forbidden`.
  Without it, anybody who is signed in could fill the record. (for AD-P1, AD-P4)
- **AD-9** If the grant for it is missing, or the account does not exist, the answer is the same: `not_available`. (for AD-P1)

### Finding an account

Constrained by [finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account).

- **AD-8** `listAccounts` returns exactly the existing users whose summary is granted to the caller; one who no longer exists is left out without a word.
  Of a person, `listAccounts` and `readAccount` tell the user id, the display name and the time of sign-up, and nothing more. (for AD-P1, AD-P2)
- **AD-17** For a caller who may read the usage of every account, `listUsageAccounts` returns at most `PAGE_SIZE` accounts that can spend, and whether there are more.
  Each has its user id, creation time, frozen or not, and per mode the allowance, the settled money and the part that may still change; no name or address. (for AD-P2, AD-P5)

### Reading spending

Constrained by [reading spending](../../../docs/product/experience/operator-accounts-and-spending.md#reading-spending). What the figures mean is [Usage's](../../commerce/usage/REQUIREMENTS.md#reads).

- **AD-11** `readUsage` returns, for each mode, every active limit of the account and of the platform: whose it is, what it covers, its amount, version and current period, and what is counted, settled, held and left.
  Also: the account's id, the part of each mode's settled money that may still change, and both last freeze changes: who, when, why. (for AD-P5)
- **AD-39** The account's spending by kind, supplier and model comes in pages of at most `PAGE_SIZE`: the first of each mode with `readUsage`, each later one from `readSpending`, which goes on after the entry that the page before names in `next`.
  The last page names none. (for AD-P5, AD-P9)
- **AD-10** The two modes, scripted and live, have figures and limits of their own: neither is shown in place of the other or added to it, and a change names the one it is for. (for AD-P5, AD-P6)
- **AD-40** When a user has no usage account, the answer is `missingAccount`, with the platform's freeze from `readUsage`, and never zeros.
  Without it, somebody who was never given an allowance would look like somebody who has spent nothing. (for AD-P5)
- **AD-42** Every answer about accounts, their spending or the platform's freeze says when it was read.
  Without it, a figure of an hour ago would pass for one of now. (for AD-P5)
- **AD-43** For a caller who may change it, `readPlatformFreeze` returns the last change of the platform's freeze, or that there was none.
  Without it, an operator could not say which state they want to change. (for AD-P8)

### Changing an allowance or a freeze

Constrained by [setting the limit](../../../docs/product/experience/operator-accounts-and-spending.md#setting-the-limit) and [freezing spending](../../../docs/product/experience/operator-accounts-and-spending.md#freezing-spending). [Usage](../../commerce/usage/REQUIREMENTS.md#setting-limits) carries a change out.

- **AD-12** `setAllowance` sets the lifetime limit of one account in one mode to an absolute amount. (for AD-P8)
- **AD-44** When `setAllowance` names no usage account, the user's account is created if there is none, together with the limit, or neither is.
  Without it, somebody without an account could never be given an allowance, or an account would remain that nobody asked for. (for AD-P7, AD-P8)
- **AD-16** `setFreeze` freezes or unfreezes the spending of one account, and `setPlatformFreeze` that of everybody. (for AD-P8)
- **AD-13** If the usage account that a change names is not that of the user it names, nothing is saved, and the answer is `allowance_unavailable`, or `not_available` for a freeze. (for AD-P6)
- **AD-45** If the limit or the freeze no longer has the version that the change names, or already exists where it names none, nothing is saved, and the answer is `allowance_revision_mismatch` or `freeze_revision_mismatch`. (for AD-P6)
- **AD-46** If a change has no reason, or it or the cursor of `listUsageAccounts` has anything missing, unknown or outside the bounds of `./schemas`, the answer is `invalid_request`, and nothing is recorded, saved or cut to fit.
  Such a request learns and changes nothing, so it is no action to record. (for AD-P6, AD-P9)
- **AD-18** For an account granted to them, an operator sees each feature, whether the account holds it, its configuration and its last change with who, when and why, and grants, revokes or configures it under the rules for a change of the allowance ([features](../../../docs/product/experience/operator-accounts-and-spending.md#features)).
  That never changes a limit or spending. (not built) (for AD-P6, AD-P8)
- **AD-33** An operator with the grant gives an ordinary, shared or public document collection, with or without an Owner, a new Owner ([DC-167](../../platform/document-collections/REQUIREMENTS.md#named-collaboration)), under the rules for a change of the allowance; never a private one. (not built)
  Without the last, an operator could become Owner of a private one and read it. (for AD-P2, AD-P8)

### What became of a change

- **AD-14** When an operator who still holds the grant sends the same command again, the answer is `sameCommand` with the version that it gave the first time, and nothing changes, also after later changes. (for AD-P7)
- **AD-47** If a command id arrives with another content, for another account or from another operator, nothing is saved, and the answer is `allowance_command_conflict` or `freeze_command_conflict`, which tells nothing of the first command.
  Without it, a second change would be answered as saved and never made. (for AD-P7)
- **AD-15** If the answer to a change is a refusal other than `outcome_unknown`, `unauthenticated` and `web_owner_changed`, this sending of it has saved nothing.
  If anything goes wrong after Usage may have saved it, the answer is `outcome_unknown`. (for AD-P7)
- **AD-28** If only the check after a change finds that the session or a grant has ended, the change stays as it was made, but the operator is not told its result: the answer is `unauthenticated`, `web_owner_changed` when the browser now belongs to another account, or, for a grant, `outcome_unknown`. (for AD-P1, AD-P7)

### The record

Constrained by [every action is attributed](../../../docs/product/policies/operator-authority.md#invariants).

- **AD-22** Before anything about an account is released, and before a change is handed to Usage, a row for each account concerned, or one for the platform, is stored for good; if that is not certain, nothing is released or changed.
  A list with nobody in it leaves one row. (for AD-P4)
- **AD-23** When an operator asks for a user who is not granted to them or does not exist, a row with the outcome `denied` is stored before the answer.
  Without it, nobody could see that an operator tries accounts that are none of their business. (for AD-P4)
- **AD-52** The row of such a refusal names the user who was asked for if they exist, and nothing of what was typed otherwise. (not built)
  Without it, the record would show that somebody tried, but not whose account. (for AD-P4)
- **AD-50** Reading the platform's freeze leaves a row, and so does every refusal as `not_available`: also one that concerns no single account, and one by the database's clock (AD-29). (not built)
  Without it, an operator could try what they may not do, and nobody would see it. (for AD-P4)
- **AD-24** A row names the operator, the environment, the action and its purpose, the outcome, the grant, the account or the platform, the time, and an id: of the command, or one shared by the rows of a read.
  It holds no name, address, amount, session, credential or content.
  Without that, private facts would outlast the account. (for AD-P2, AD-P4)
- **AD-25** The row of a change says that it was allowed, not that it was made: what was saved stands in Usage's own record, under the same command id, with the operator and the reason ([USG-86, USG-190](../../commerce/usage/REQUIREMENTS.md#setting-limits)).
  Without it, a change that failed would stand on record as made. (for AD-P4)
- **AD-70** An operator gives a reason for each look at an account too, and the record keeps it, with that of a refused request.
  It names a case or a cause, and no private fact about the person. (not built)
  Without it, nobody could tell afterwards whether the operator had cause to look. (for AD-P4)
- **AD-71** With a grant of its own, an operator sees [how a passage was written](../../../docs/product/experience/operator-investigation.md#required-behavior), after giving a reason that names the case; the look is recorded first and changes nothing of the story. (not built)
  Without it, nobody could find out why a passage is wrong, or a private story could be read unnoticed. (for AD-P2, AD-P4)

### Failures and shutdown

- **AD-26** If something a request needs, also the database's clock, cannot be reached, or a read fails in part or has an unexpected shape, the answer is `unavailable` without any figure, or for a change as AD-15 says.
  No weaker check takes its place, nothing is cut to fit, and no outage is answered with `not_available`. (for AD-P1, AD-P5)
- **AD-31** When an operation fails unexpectedly, the host is told the step that failed, and `errorCode` makes of the error a short code that may be logged, and never its message, its SQL or a value.
  A refusal holds its code and nothing about the cause. (for AD-P11)
- **AD-72** For a connection that could not be had ([DB-71](../../foundation/db/REQUIREMENTS.md#errors)), `errorCode` gives the code of the reason, where there is one.
  Without it, a wrong password and a server that is down would look alike. (for AD-P11)
- **AD-54** When Admin is told to stop, it admits no further request, and `settled` resolves once the admitted ones have ended.
  Without it, the databases could close under an admitted request, and nobody would know whether the change was saved. (for AD-P7, AD-P9)

### Local setup

What the setup command and the API's start use before there is an operator. Whoever finds a problem with it does not start Admin ([API-67](../../../apps/api/REQUIREMENTS.md)).

- **AD-55** If the profile is not a regular file that only its owner can read, is larger than `MAX_PROFILE_BYTES`, does not hold exactly its five lines, or names another checkout, login or database, it is refused, with a message that repeats none of its values. (for AD-P10, AD-P11)
- **AD-56** `checkAllowanceDatabaseRole` names each right and power that the allowance login has beyond its [file of rights](../../../infra/development/admin-allowance-grants.sql), and each that it lacks. (for AD-P10)
- **AD-57** If the file of rights holds anything that cannot be understood with certainty, it is refused before the database is asked.
  Without it, the setup could run a statement that is hidden in the file and gives something to another login, which no check of this one would show. (for AD-P10)
- **AD-58** `checkRuntimeDatabaseRole` reports each way in which the API's ordinary login could do more to the record than add a row, or pass that right on: by a right of its own or of everybody, a power, a role, ownership or a function.
  Without it, whoever has that login could erase what an operator did. (for AD-P4, AD-P10)
- **AD-59** `checkRuntimeDatabaseRole` reports, in the same ways, whether that login could write a limit, a limit change or a freeze; delete, empty or put a trigger on Usage's totals, on what each limit has counted, or on the budgets of tasks; or change in which period an operation was counted ([USG-248](../../commerce/usage/REQUIREMENTS.md#owned-data)). (for AD-P10)
- **AD-60** `allowanceRoleExists` says whether the allowance login exists.
  Without it, the setup could not tell a first setup from one whose profile or login was lost. (for AD-P10)

### Public surface

- **AD-1** `@offscreen/admin` exports at runtime exactly `createAdminLoginServices`, `createAdminServices`, `errorCode` and `expectedAllowanceRights`.
  Without it, another package could reach accounts past the checks and the record. (for AD-P1, AD-P4)
- **AD-2** `@offscreen/admin/schemas` exports at runtime exactly `accountUsageSchema`, `adminAccountSchema`, `adminAccountsSchema`, `adminActionSchema`, `adminGrantSchema`, `adminGrantsSchema`, `adminMeSchema`, `adminProblemSchema`, `allowanceReceiptSchema`, `environmentSchema`, `freezeReceiptSchema`, `lowercaseUuidSchema`, `modeSchema`, `platformFreezeSchema`, `setAllowanceSchema`, `setFreezeSchema`, `setPlatformFreezeSchema`, `spendingPageSchema`, `spendingQuerySchema`, `usageAccountsQuerySchema`, `usageAccountsSchema` and `userIdSchema`.
  `@offscreen/admin/db` exports at runtime exactly `accessAudit` and `adminSchema`. (no reason found)

## Services

Five, because the local setup checks run before any grant or login exists, so they cannot be part of the service that answers requests.
A statement no row names holds for the package as a whole. AD-18 (features), AD-33 (the Owner of a collection) and AD-71 (how a passage was written), all not built, are in no row: building them needs its own decision on this list.

| Service                  | Responsible for                                                             | Statements                                                                  | May call                                          | Not its job                    |
| ------------------------ | --------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------ |
| `AccessService`          | Who may do what now, and the audit row written first                        | AD-5, AD-9, AD-19 to AD-26, AD-29, AD-34, AD-36, AD-50, AD-52, AD-63, AD-70 | none                                              | Reading accounts or money      |
| `AccountReadingService`  | What an operator may see: own actions, accounts, usage, platform freeze     | AD-7, AD-8, AD-10, AD-11, AD-17, AD-39, AD-40, AD-42, AD-43, AD-67          | `AccessService`                                   | Changes                        |
| `SpendingControlService` | Setting allowances and freezes, and what each outcome means                 | AD-12 to AD-16, AD-27, AD-28, AD-44 to AD-47, AD-65                         | `AccessService`                                   | The ledger, which is Usage's   |
| `AdminOperationsService` | The API's entry point: four requests at once, clean shutdown, safe failures | AD-30, AD-31, AD-54, AD-69                                                  | `AccountReadingService`, `SpendingControlService` | Any rule about grants or money |
| `LocalSetupService`      | Checking the private profile file and database logins                       | AD-4, AD-6, AD-55 to AD-60                                                  | none                                              | Requests                       |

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
| `db/access-audit.table.ts`               | Declares `admin.access_audit`, the `./db` entry (AD-2).                                                                                                                     | Building a row (`access/audit.mapper.ts`)                                                                 |
| `db/drizzle.mapper.ts`                   | Binds a list of strings as one SQL array.                                                                                                                                   | Queries (the repositories)                                                                                |
| `failures/failure-log.client.ts`         | `FailureLog`: tells the host's log the failing step, and survives a log that throws (AD-31, AD-69).                                                                         | Choosing what a request answers (the services)                                                            |
| `failures/failures.errors.ts`            | Declares `StepFailed`, what a named step threw.                                                                                                                             | Reporting it (`failures/failure-log.client.ts`)                                                           |
| `failures/failures.mapper.ts`            | Names the step of whatever a piece of work throws.                                                                                                                          | The error code (`failures/failures.rules.ts`)                                                             |
| `failures/failures.rules.ts`             | Decides the short error code that may be logged (AD-31).                                                                                                                    | Writing to the log (`failures/failure-log.client.ts`)                                                     |
| `access/access.service.ts`               | `AccessService`: trusts the grants, checks grant, session and database clock, writes the audit row and then releases or admits (AD-9, AD-21 to AD-23, AD-29).               | Reading an account or a figure for a response (`reading/account-reading.service.ts`)                      |
| `access/access.repository.ts`            | `AccessRepository`: inserts audit rows and asks the database clock whether grants are unexpired.                                                                            | A user's summary, which AuthN's directory gives the services; any call to Usage (`usage/usage.client.ts`) |
| `access/access.rules.ts`                 | Decides which grant covers what and what a lapsed grant or ended session answers (AD-6, AD-19 to AD-21).                                                                    | Reading the clock or the session (`access/access.service.ts`)                                             |
| `access/audit.mapper.ts`                 | Builds the audit rows of a disclosure, a list, a denial and a change attempt (AD-24).                                                                                       | Writing them (`access/access.repository.ts`)                                                              |
| `access/audit.types.ts`                  | Declares one audit row as a caller states it.                                                                                                                               | Building it (`access/audit.mapper.ts`)                                                                    |
| `access/admin-result.types.ts`           | Declares the caller, its session answer and the result shape.                                                                                                               | Figures or receipts (the feature that answers them)                                                       |
| `access/admin-result.mapper.ts`          | Makes a success or a refusal result.                                                                                                                                        | Choosing the refusal code (the rules)                                                                     |
| `usage/usage.client.ts`                  | `UsageClient`: every call to Usage, with the allowance login, and the bound of a change's transaction (AD-65).                                                              | Grant checks and what an answer means (`spending/`)                                                       |
| `usage/usage.types.ts`                   | Declares what Usage answers about one account's usage and spending.                                                                                                         | Calling Usage (`usage/usage.client.ts`)                                                                   |
| `reading/account-reading.service.ts`     | `AccountReadingService`: what an operator may do and see: accounts, usage, spending pages, usage accounts and the platform freeze (AD-7, AD-8, AD-11, AD-17, AD-39, AD-43). | Shaping figures for the wire (`reading/usage-figures.mapper.ts`)                                          |
| `reading/usage-figures.mapper.ts`        | Converts Usage's limits, spending, freezes and account list into the wire's shapes (AD-11, AD-17, AD-39).                                                                   | Calling Usage (`usage/usage.client.ts`)                                                                   |
| `spending/spending-control.service.ts`   | `SpendingControlService`: admits a change, has Usage write it inside the two grant checks and answers the receipt (AD-12, AD-15, AD-16, AD-28, AD-44).                      | What a Usage answer means (`spending/spending.rules.ts`)                                                  |
| `spending/spending.rules.ts`             | Validates the three commands and decides what each Usage answer means (AD-14, AD-15, AD-45 to AD-47).                                                                       | The arguments Usage is given (`spending/spending.mapper.ts`)                                              |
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

The columns are in [the table's declaration](src/db/access-audit.table.ts); the migrations are in [`tools/db-migrations`](../../../tools/db-migrations/README.md).

| Data                             | Kept until                                                                                                                    | Erased by                      | Statements                        |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | --------------------------------- |
| `admin.access_audit`: the record | [5 years, or longer where the law requires it](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted) | [Nothing yet](#defects-to-fix) | AD-22, AD-24, AD-58, AD-61, AD-62 |

- **AD-61** A row stays when the account of the operator or of the user it names is deleted. (inspection) (for AD-P4)
- **AD-62** When a row is 5 years old, or older where the law requires it to be kept longer, it is deleted, and never before. (not built)
  Without it, who was looked at and when would be kept for ever. (for AD-P4)

## Invariants

- **AD-21** A grant ends at the instant at which it expires.
  Before anything is released and before a change is handed to Usage, the operator's session and every grant used are looked at again; if one has ended or changed or cannot be checked, everything is withheld and nothing is changed. (for AD-P1)
- **AD-29** For spending and freezes, a grant counts only while the database's clock agrees, before and after a read, before a change and right before it is final.
  If that clock says that it has expired, the answer is `not_available` and nothing is saved.
  Without it, a slow clock or a slow change would prolong a grant. (for AD-P1)
- **AD-63** The database's clock is asked in the same way for the summary of an account and for the list of them. (not built) (for AD-P1)
- **AD-27** A change of an allowance alters no freeze, no other limit, no recorded cost and nothing still held or owed, also when it sets the limit below that; a freeze alters no limit, no cost and nothing held.
  Neither alters a feature, or the record of an earlier change ([USG-244](../../commerce/usage/REQUIREMENTS.md#owned-data)). (for AD-P6)
- **AD-64** Admin never sends a change a second time by itself, asks for nothing repeatedly and starts no story's writing. (inspection)
  Without it, a change that the operator had given up could still be made. (for AD-P6)
- **AD-32** The allowance login is read only from the private profile and used only by the API's local Admin entry; the ordinary API, the Worker, the Web and every release build never receive it. (inspection) (for AD-P10)

## Bounds

- **AD-30** **Limit:** at most `MAX_ACTIVE_REQUESTS` requests run at once in a process; a further one is refused at once as `unavailable` and never waits. (for AD-P9)
- **AD-65** **Limit:** the transaction of a change ends within 5 s, after waiting at most as long for Usage's lock as [Usage allows](../../commerce/usage/REQUIREMENTS.md#bounds) (USG-48).
  Without it, a stuck change would hold up everybody's paid work. (for AD-P9)
- **AD-67** **Limit:** money is a whole number of microdollars in decimal text, never a floating point number; a total that is longer than 100 characters makes the read `unavailable` instead of being cut. (for AD-P5)

| Policy value                         | Value                                                                       | Serves       |
| ------------------------------------ | --------------------------------------------------------------------------- | ------------ |
| `MAX_ACTIVE_REQUESTS`                | 4                                                                           | AD-30        |
| `PAGE_SIZE`                          | 50                                                                          | AD-17, AD-39 |
| `MAX_GRANTS`                         | 200, and so at most 200 accounts in the list of AD-8                        | AD-20        |
| `MAX_PROFILE_BYTES`                  | 64 KiB                                                                      | AD-55        |
| User id                              | 1 to 256 UTF-8 bytes, no control character                                  | AD-46        |
| Command, account and designation id  | A UUID in lowercase                                                         | AD-46        |
| Reason                               | 1 to 1,024 UTF-8 bytes, not blank, no control character                     | AD-46        |
| `MAX_NAME_BYTES`: a display name     | 4,096 UTF-8 bytes                                                           | AD-26        |
| Amount, version                      | 0, for a version 1, to 2^63 − 1                                             | AD-46        |
| Life of a grant from the local setup | 7 days ([`admin-setup.ts`](../../../infra/development/admin-setup.ts))      | AD-4, AD-21  |
| Connections of the allowance login   | 2 ([its rights](src/local-setup/grant-file.rules.ts))                       | AD-56        |
| Its pool, for the API's start        | 2 s to connect, 5 s for a statement or an idle transaction ([source][pool]) | AD-65        |

[pool]: ../../../apps/api/src/host/local-admin/local-admin.service.ts

## Best effort

- **AD-69** If the host's log fails while a failure is reported to it, the report is lost and the answer to the operator stays the same. (for AD-P7)

## Concerns

| Concern                   | Answer                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| Authorization             | AD-4 to AD-6, AD-9, AD-19, AD-21, AD-29, AD-34, AD-36                                               |
| Untrusted input           | AD-19, AD-20, AD-46, AD-55, AD-57                                                                   |
| Secrets and personal data | AD-8, AD-24, AD-31, AD-32, AD-55                                                                    |
| Concurrent calls          | AD-30, AD-45                                                                                        |
| Repetition and retry      | AD-14, AD-47, AD-64                                                                                 |
| A dependency fails        | AD-15, AD-22, AD-26, AD-69                                                                          |
| Atomicity                 | AD-29, AD-44; the row of the record is stored before the change and apart from it (AD-22, AD-25)    |
| Retention and erasure     | AD-24, AD-61, AD-62                                                                                 |
| Telemetry                 | AD-31, AD-69                                                                                        |
| Paid or external calls    | None: it calls only its two databases. What an account may spend is set here and enforced by Usage. |

## Not required

- Limits, their windows, the counting of spending, what a freeze stops, and the record of each change: [Usage](../../commerce/usage/REQUIREMENTS.md).
- Limits by period, kind, supplier or model, platform limits, and removing a limit: [open in Usage](../../commerce/usage/REQUIREMENTS.md#open-questions). Creating an account without an allowance: the provisioning scripts in `infra/development/`.
- Operators of a real release, with their own way of signing in, a renewed sign-in before a change, grants for a case and a screen that gives grants: intended, not built ([operator access](../../../docs/system/identity-and-access.md#not-required), [Administration](https://github.com/DenisSkulovic/offscreen-rpg/issues/175)). The local profile is no model for them.
- Acting as a participant, general SQL, a role that opens everything ([operator authority](../../../docs/product/policies/operator-authority.md#invariants)); refunds, offers and payments ([back office](https://github.com/DenisSkulovic/offscreen-rpg/issues/175)).
- Editing a story, its history or its Library ([operator investigation](../../../docs/product/experience/operator-investigation.md#not-required)).
- Protection against the owner of the machine or a taken-over API process, and a check of every right in the database: the two logins keep trusted code paths apart, no more. [Usage's known gaps](../../commerce/usage/README.md#known-gaps) and [the database package](../../foundation/db/REQUIREMENTS.md#not-required) say what remains.
- Sessions and what ends one: [identity and access](../../../docs/system/identity-and-access.md#authentication).

## Open questions

### Defects to fix

Here a page above this set, or a promise of it, says one thing and the build does another. The target is settled; only the way there is open. Admin runs only on a developer's machine today, so no real person is affected yet.

- **Defect:** a grant that is taken back goes on working until the API is started again, for at most the 7 days until it expires. The [product](../../../docs/product/policies/operator-authority.md#authority-comes-from-grants) ends it at once, also for pages that are open. It matters little while there is one operator, and has to be fixed before there is a second. Decides: the tech lead, how. Waits: AD-P1, AD-34.
- **Defect:** the record is never deleted. Target: [5 years, or longer where the law requires it](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted). The API's login may not delete a row, so another one has to do it. Decides: the period is settled; the tech lead, how. Waits: AD-P4, AD-62.
- **Defect:** some actions leave no record: reading the platform's freeze; a refusal that concerns no single account, such as asking for the list of all accounts without the grant; and a refused read when only the database's clock says that the grant has expired. The [product](../../../docs/product/policies/operator-authority.md#invariants) records every action. The check on the table forbids a row for reading the freeze today. Decides: the tech lead, how. Waits: AD-P4, AD-50.
- **Defect:** the record of a refusal does not say whose account was asked for, so it cannot show whom a misuse was aimed at. The check on the table forbids the name of the user today. Decides: the tech lead, how. Waits: AD-P4, AD-52.
- **Defect:** the record does not say why an operator looked: every row holds the same purpose, a fixed text. Only a change that was saved has a reason, in Usage's own record. The product wants [who and why](../../../docs/product/policies/operator-authority.md#invariants) for every action. Target, decided by the owner: a reason for each change and for reading somebody's private story text, not for every look, because a reason typed each time would soon mean nothing. That page, AD-70 and ADW-67 of [Admin Web](../../web/admin/REQUIREMENTS.md) still ask for more and change with it. Decides: the tech lead, how the reason is asked for and kept. Waits: AD-P4, AD-70 ([#286](https://github.com/DenisSkulovic/offscreen-rpg/issues/286)).
- **Defect:** an operator cannot see how a passage was written, though the product [describes it](../../../docs/product/experience/operator-investigation.md) and gives it to Admin. Decides: the tech lead, when. Waits: AD-P2, AD-71.
- **Defect:** the name and the sign-up time of a person are shown by the application's clock alone. If that clock is slow, an expired grant still opens them. Decides: the tech lead, how. Waits: AD-P1, AD-63.
- **Defect:** an operator can neither see nor change an account's features, nor give a shared collection a new Owner, though both are decided. Decides: the tech lead, when; [Entitlements](../../commerce/entitlements/REQUIREMENTS.md) holds no feature yet ([issue 160](https://github.com/DenisSkulovic/offscreen-rpg/issues/160)), and [Document Collections](../../platform/document-collections/REQUIREMENTS.md) does not offer its part. Waits: AD-P8, AD-18, AD-33.
- **Defect:** when a change that is not confirmed is sent again and refused, the screen says "Not saved", though the first sending may have saved it. It is a defect of [Admin Web](../../web/admin/REQUIREMENTS.md#defects-to-fix), whose ADW-56 asks for the opposite: AD-15 speaks of one sending.

### Questions for the owner

- **Needs clarification:** may an operator find a person by their email address? Somebody who writes to us for help gives their address, and today no operator can get from it to an account, so they cannot be helped. Finding them means that an operator may ask whether an address has an account here. Recommended: yes, for one exact address at a time, never a part of one, with a grant of its own and a record of each search. Decides: the owner. Waits: AD-P2, AD-8.

### For the tech lead to find out

- **Needs clarification:** what else must an operator be able to do, and who writes the statements for it? The product promises more than this set holds: [the state of the services we rely on](../../../docs/product/experience/operator-service-health.md); restoring a closed account; answering a person's request about their data; and removing what the law or safety requires. Who may invoke a deletion is [open for the whole system](../../../docs/system/privacy-and-data-lifecycle.md#not-required). Recommended: one issue for each. Decides: the tech lead, the order. Waits: statements for each.
- **Needs clarification:** who reads the record, and how? No screen, command or login shows it; only the owner of the database can look, though the [information view](../../../docs/architecture/information.md) names operators with a grant as its readers. Recommended: a read of its own with a grant of its own, before a second person becomes an operator. Decides: the tech lead. Waits: AD-P4.
- **Needs clarification:** what does an operator see of an account that is closed or deleted? Once its details are gone, its spending can no longer be read here, though Usage keeps it and the list still shows it. Recommended: settle it with the deletion of accounts ([AN-98](../../platform/authn/REQUIREMENTS.md)). Decides: the tech lead. Waits: AD-9, AD-17.
- **Needs clarification:** how fast must a read be? No target is set, and nobody has measured one. Recommended: none while there is one local operator. Decides: the tech lead. Waits: a statement under Bounds.
- **Needs clarification:** what goes wrong when `./schemas` or `./db` exports one more name? The [verification rule](../../../.agents/rules/verification.md#tests-are-specification) asks for the exact names, and nobody was found whom one more would harm. Recommended: settle it once for all sets. Decides: the tech lead. Waits: AD-2.
