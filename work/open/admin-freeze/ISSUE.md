# FREEZE-01 | an operator can stop and resume spending, for one account or the platform

**Type:** Feature
**State:** In verification
**Blocked:** no
**Parent:** none
**Target branch:** `main`
**Branch:** `change/FREEZE-01-admin-freeze`
**Selected by:** owner, 2026-12-22

## Outcome

In the Admin an operator freezes and unfreezes spending for one account and for the whole platform, and permits a user to spend by setting an allowance, with no command line. Once a freeze is saved, no paid step starts and no further provider call is authorized; a call authorized before the freeze may still be sent.

Owner decision, 2026-12-22: the usage allowance is the only automatic limit on real spend. The freeze is the operator's manual stop. No typed codes and no confirmation beyond an ordinary dialog.

## Behaviour

- **Frozen** (the account or the platform): no operation opens and no further call is reserved or authorized; one already authorized may still be sent. It finishes, is settled and counted. Settling, releasing, closing, publishing, reconciling and reading go on.
- **A running step** stops at its next call and ends failed with reason `paused`. A step whose last call was already authorized may still publish. The participant reads "Writing was paused." and can retry after the unfreeze.
- **Both modes.** Decided: the freeze stops scripted mode too. It is one rule with no mode branch, it can be tried at no cost, and scripted mode exists only in development (SP-122). It is also what the replaced `enabled` flag did.
- **Images** use the same opening, reservation and authorization, so they stop with no rule of their own. A new request answers `writing_paused`. A job caught between request and send fails with its existing generic reason; asking again answers `writing_paused`.
- **`enabled` goes.** It is set `true` at creation; only tests and provisioning (which sets it back to `true`) write it. The freeze carries the one concept. Creating an account writes no freeze record, so provisioning cannot unfreeze.
- **Accounts that were disabled become active.** Migration `0039` drops the column and writes no freeze for a row that had `enabled = false`: that account can spend whatever allowance it has. No product action ever disabled an account, so such a row exists only where someone wrote it by hand or a test did, in a disposable development database; turning it into a freeze would record an operator decision, with an operator and a reason, that nobody made. An operator who wants it stopped freezes it.
- **Creating an account.** Today only `pnpm dev:play provision-live` creates one, and the Admin form needs one. Setting an allowance for a user without an account now creates it in the same transaction; any answer other than `set` or `existing` rolls all of it back, so an account never appears without the allowance that asked for it.
- **Every account of the checkout.** The local operator holds `account.usage.read` (needed to read the version a change names) and `account.allowance.set` (which covers freeze and unfreeze) for every account, from the local profile only, audited per account. The account summary and the list of granted accounts stay as they are. Any other account is reached from a second list on the same screen, built from Usage's own records (user ID, created, frozen, each mode's allowance and spent money, the operator's own marked), so it needs no new grant and reads no name or email.

## Requirements

- **Kind of change:** requirements change.
- **Requirements built to:** the statements under "Proposed statements". They are written into the units only after the boundary review.
- **Unchanged and judging:** USG-8, USG-14, USG-15, USG-19, USG-34, USG-44, USG-56, USG-58; MEX-8, MEX-33, MEX-34; SP-85, SP-216.
- **Open questions:** none.

## Scope

- **In scope:** freeze state and its refusal (Usage), the `paused` outcome (model-execution, Story Play, participant screens), Admin's freeze commands, account creation through the allowance change, the two switches.
- **Out of scope:** cancelling calls in flight; freezing a story, supplier or model; timed or automatic freezes; a freeze history screen (the records keep it); production operator authority.
- **Investigated source:** `bcac99e1d`; COST-01 end state read from its record at `d309cfe6e`. This builds on COST-01: its step 1 (migration `0038`) lands first, and nothing here uses flags, `resolveAttempt` or `held`.
- **Removed or replaced:** `usage_account.enabled`, `setAccountEnabled`, the refusal `payer_disabled`, the enable step of provisioning, the `enabled` field and sentence of the Admin read. Nothing coexists.

## Allocation

| Responsibility                                                                 | Owning unit                                   | Covering clause                                                                                      | Rejected placements                                                                                                         |
| ------------------------------------------------------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Freeze state, its change record, and the refusal                               | Usage                                         | Owns "paying accounts, spending limits", "pre-authorization of provider spending" (add "the freeze") | Admin: cannot bind a send, which Usage authorizes under its lock. Story Play: images and any later consumer would repeat it |
| Ending a call refused as frozen with `paused`                                  | model-execution                               | Owns "the per-call financial transaction sequence" (MEX-5)                                           | Agents, Models: neither knows Usage's reasons                                                                               |
| Participant refusal and failure reason                                         | Story Play                                    | SP-36, SP-46                                                                                         | Web: words only                                                                                                             |
| Participant words                                                              | Web story-play and stories                    | SPW-20, STW-14                                                                                       |                                                                                                                             |
| HTTP status of the new codes                                                   | API                                           | API-41 table                                                                                         |                                                                                                                             |
| Who may freeze, audit, commands, creating the account with its first allowance | Admin                                         | Purpose (amended), "Allowance change"                                                                | Usage: applies no operator authority. A separate "create account" command: a second step no one needs                       |
| The switches, dialogs and state                                                | Admin Web                                     | Owns "forms that change an account's limit" (add the freeze)                                         |                                                                                                                             |
| Grant file, provisioning                                                       | development environment (`infra/development`) | DEV-18                                                                                               | A migration granting to the local role: a second owner of the grants                                                        |

## Proposed statements

### Usage

- **USG-1** `lockPayer(userId)` returns the user's paying account and holds it for the rest of the transaction; with none it refuses with `payer_missing`. It does not consult the freeze (USG-70).
- **USG-2** `createAccount(userId)` creates the user's paying account and returns it, so that it can spend whatever allowance it is given (USG-10); for a user who already has one it returns that account unchanged. It never writes a freeze record.
- **USG-13** If the account is missing, opening refuses with `payer_missing`.
- **USG-17**, **USG-20**: `frozen` (USG-70) replaces "`payer_disabled` when the account is disabled".
- **USG-28**: "while spending is frozen" replaces "while the account is disabled".
- **USG-69** (new) `setFreeze` records that spending is frozen or not for one account or for the platform, against the current freeze version, or none where nothing was ever recorded. A change gets the next version and records the caller's change identity, the new state, the operator, the reason and the time; a different current version refuses with `version_mismatch`. Repeating a change identity with the same input returns `existing` with its version; with a different input, `conflict`. An account that does not exist refuses with `account_missing`. With no record, spending is not frozen.
- **USG-71** (new) `listUsageAccounts(after, limit)` returns one page of accounts in user-identifier order with their freeze, allowances and settled money, and writes nothing.
- **USG-70** (new) While the latest change of the account or of the platform says frozen, `openOperation`, `checkHeadroom`, a new reservation and `authorizeAttempt` refuse with `frozen` and write nothing, in every mode and for every source. Nothing else is refused: release, settlement, recording an effect, closure, clearance, deliverability, reads and the replay of an existing opening or reservation work as before. A freeze committed before an authorization refuses that send.
- **USG-36** adds: the account read also returns the account's own latest freeze change (state, version, operator, reason, time), or none. The platform's comes only from `readPlatformFreeze()`.
- **USG-37**, **USG-39** add freeze change records: kept, only ever added.
- **USG-46** adds: a freeze reason has the bounds of a limit change's reason.
- **USG-53**: `setAccountEnabled` leaves; `setFreeze` and `readPlatformFreeze` join. **USG-55**: table `usageFreezeChange` joins. **USG-60**: `setFreeze` replaces `setAccountEnabled`.
- **Owns** and **Purpose** add the operator's freeze.

### Model execution

- **MEX-5** adds: a refusal as `frozen` ends the call failed as `paused`, unsent.
- **MEX-6** adds: an authorization refused as `frozen` releases the reservation in that transaction and the call fails as `paused`.

### Story Play, API, participant screens

- **SP-36** adds: Usage's `frozen` refusal becomes `writing_paused`.
- **SP-46** adds `paused` to the reasons: a further call was refused because spending is frozen. What the attempt spent stays counted, and it may be retried.
- **SPW-49** (new) The refusal `writing_paused` reads "Writing is paused for now. Nothing was started." A step failed as `paused` reads "Writing did not finish, and the story is unchanged. Writing was paused."
- **STW-14** adds "writing paused" to the named reasons.
- **API:** `writing_paused` 503; `freeze_revision_mismatch` and `freeze_command_conflict` 409, in the refusal table (API-41). No statement changes.

### Admin

- **Purpose** adds: freeze and unfreeze spending for one granted account or the platform; an allowance for a user without an account creates it.
- **Five actions.** Adds `platform.freeze.set` (no target). `account.allowance.set` also covers freezing and unfreezing that account.
- **Exact grants**, one exception: the local profile's `account.usage.read` and `account.allowance.set` have no target and cover every account of its own environment. No other action, and no other source of grants, may. Audit rows still name the one account.
- **Usage read.** No enablement. Both answers (`account`, `missingAccount`) carry the platform's freeze; `account` also the account's.
- **Allowance change** adds: the command names the account ID, or none for a user with no account, with no expected version; then the account is created and its limit set in one transaction, which is rolled back on any answer other than `set` or `existing`. An account with a limit there already answers `allowance_revision_mismatch`. A replay returns the receipt.
- **Freeze** (new). `PUT /api/admin/accounts/:userId/usage/freeze/:commandId` (`accountId`, `frozen`, `expectedVersion`, `reason`) and, under `platform.freeze.set`, `GET /api/admin/freeze` and `PUT /api/admin/freeze/:commandId` (the same without `accountId`). Admission, audit of changes, database-time grant checks, replay and outcomes are those of the allowance change, with `freeze_revision_mismatch` and `freeze_command_conflict`.
- **Usage accounts** (new). Under the every-account `account.usage.read`, `GET /api/admin/usage-accounts?cursor=` returns one page of Usage's account records (USG-71); each disclosed account gets one audit row.
- **Audit content** adds: a platform change records coverage `platform` and no subject. Reading the platform's freeze writes no row.
- **Financial scope:** "An allowance change never freezes or unfreezes; a freeze never changes a limit, a cost or a hold" replaces "never enables an account".
- **Credential isolation:** "limit, limit-change or freeze tables".
- **AD-2** adds `freezeReceiptSchema`, `platformFreezeSchema`, `setFreezeSchema`, `setPlatformFreezeSchema`.
- **Not required:** "Creating or enabling accounts" becomes "Creating an account without an allowance"; "payer enablement" goes.

### Admin Web

As written into [the requirement set](../../../packages/web/admin/REQUIREMENTS.md): ADW-8 (a missing account offers the form that creates it), ADW-18 and ADW-22 (no account, and one appearing), ADW-34 (the Usage account list), ADW-35 (frozen or not with the last change, one button and an ordinary dialog with a reason) and ADW-36 (a freeze change follows the limit change's rules).

### Development environment

- **DEV-18**: "creates the signed-up user's Usage account when it is absent" (nothing about enabling; it never unfreezes).
- **DEV-20** (new) `pnpm dev:admin setup` run again for the same user applies the grant file to the existing Admin login before checking it, so a new right needs no manual repair. The API's refusal of a login with other rights names that command.
- **DEV-21** (new) `provision-scripted` gives every account its scripted allowance.

## Data

```text
usage_freeze_change            append-only; the latest version per subject is the state
  change_id   uuid primary key
  account_id  uuid null references usage_account     null: the platform
  version     integer > 0
  frozen      boolean
  operator_id text
  reason      text            limit change's byte bounds
  changed_at  timestamptz
  unique (account_id, version) nulls not distinct
```

Migrations `0039` (freeze table, `enabled` dropped), `0040` (`paused`) and `0041` (audit action and coverage), after COST-01's `0038`.

1. Create the table; revoke insert, update, delete and truncate from `PUBLIC` and `game_runtime`; drop `usage_account.enabled`. Add `paused` to `story_attempt_failure_reason_value_check`.
2. `admin.access_audit`: action `platform.freeze.set` and coverage `platform` (no subject, outcome mutation-authorized).

Grant file: `usage_account` select without `enabled` and insert of `(id, user_id, created_at)`; select and insert on `usage_freeze_change`. Admin's runtime-login check lists the freeze table beside the limit tables.

## Screen

- Account page: a "Freeze" block with the platform's and the account's state and last change, and Freeze or Unfreeze for the account. The allowance form also shows for a user with no account.
- Account list: the granted accounts, the platform's freeze with its button, and the Usage accounts one page at a time.
- Dialog: one sentence on what will happen, a reason field and the confirming button.

## Specification impact

| Specification                               | Disposition | Evidence or decision                                                                                                                                                                                                                                                              |
| ------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product `charges-and-spending.md`           | changed     | "Who pays": an operator can freeze one account or everyone; paid work then neither starts nor asks a provider again, what was asked is finished and counted, the participant is told writing is paused. "The allowance is all that permits" gains "unless spending is frozen"     |
| Product `operator-accounts-and-spending.md` | changed     | Owns adds the freeze; new "Freezing spending" (one account or platform, recorded with reason, state and last change shown); an allowance can be given to a user who has never spent                                                                                               |
| Product `reading-and-choosing.md`           | changed     | States gains "Writing paused"; the illustration refusals gain it                                                                                                                                                                                                                  |
| System `financial-integrity.md`             | changed     | "Who pays": "or a disabled one" goes. Admission: while frozen nothing is admitted, reserved or sent; an authorized send finishes. "Live spending is possible exactly when ..." gains "and spending is not frozen"                                                                 |
| Component                                   | changed     | Usage, model-execution, Story Play, web story-play and stories, Admin, Admin Web, development environment, as above                                                                                                                                                               |
| Related pages                               | changed     | `docs/architecture/concepts/cost-control.md`; `docs/guides/local-admin.md`, `story-play.md`, `docs/architecture/information.md`; `work/open/entitlements/PROPOSAL.md` (its other replacement of `enabled` is reconciled); READMEs of Usage, Admin, Admin Web, `infra/development` |

## Plan

Each step: statements, failing tests, code.

Landing order for a running checkout: stop `pnpm dev`, `pnpm dev:migrate`, `pnpm dev:admin setup <email>`, start.

1. **The stop.** Usage freeze and removal of `enabled` (with provisioning, the Admin read and grant file, DEV-20), `paused` in model-execution and Story Play, `writing_paused` and the participant words, the product and system texts for them.
2. **The buttons.** Admin grant, commands and account creation, audit, API routes, Admin Web.

## Verification plan

- **Acceptance criteria:** frozen account refuses opening, reservation and authorization, another account does not; platform freeze refuses both; an authorized attempt still settles and the operation closes; a turn frozen after its first call ends `paused` with that call counted and no second send; retry answers `writing_paused`, then works after unfreeze; re-provisioning leaves the freeze; a user with no account gets one with the allowance, once across replay.

| Unit                                                | Specification tests                                                                                                               |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Usage (integration and unit)                        | USG-1, 2, 13, 17, 20, 28, 36, 53, 55, 60, 69, 70, 71                                                                              |
| model-execution (integration)                       | MEX-5, MEX-6: `paused` at reservation and at authorization, scripted provider records no send; an image job refused sends nothing |
| Story Play (integration)                            | SP-36, SP-46; a freeze during a scripted turn                                                                                     |
| Web story-play, stories                             | SPW-49, STW-14 wording                                                                                                            |
| API                                                 | the three codes; admin routes                                                                                                     |
| Admin (unit, integration as `game_admin_allowance`) | grants, replay, stale version, foreign account, account creation, audit rows, login checks                                        |
| Admin Web                                           | ADW-8, 22, 34, 35, 36                                                                                                             |
| `infra/development`                                 | DEV-18, DEV-20                                                                                                                    |

- **Checks and verification points:** the touched units' tests, `pnpm check:structure`, both migrations on a disposable database. No provider call.
- **Not assigned here:** the live journey.

## Rejected alternatives

- Keep `enabled` and add a freeze: two switches meaning the same.
- A platform limit of zero: does not stop operations already open (USG-8) and overwrites the ceiling.
- A flag column plus a history table: two records of one fact.
- Freeze live only: a mode branch, and nothing to try without spending.
- Cancel running workflows on freeze: the next refused call already stops them.

## Footprint

Actual lines are against the tip of `change/COST-01-settle-at-once`. Migration snapshots and the schema baseline (21,330 added) are generated and not counted.

| Lines         | Expected added | Expected removed | Actual added | Actual removed |
| ------------- | -------------- | ---------------- | ------------ | -------------- |
| Product code  | 700            | 80               | 2049         | 472            |
| Tests         | 700            | 60               | 1778         | 207            |
| Documentation | 90             | 20               | 316          | 75             |

Product code is well over the estimate: the Usage account list, its screen and route were added after the estimate, and the shared change sequence of Admin was moved to its own file (removals).

## Progress

Built and merged with the final `change/COST-01-settle-at-once` and `main`. The review's findings are fixed. On the resulting code the Admin browser journey (`pnpm test:admin:e2e`) passes, 20 of 20: freezing an account in the browser, with real sessions and the real database logins; it does not freeze the platform or lift a freeze there. NOT RUN: the story-play integration and durable suites (run by the coordinator) and any live call.

A running checkout updates by: stop `pnpm dev`, `pnpm dev:migrate`, `pnpm dev:admin setup <email>`, `pnpm dev`.
