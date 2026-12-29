# packages/commerce/usage requirements

- **ID prefix:** `USG`
- **Kind:** server package
- **Owns:** paying accounts, spending limits and their windows, the meters of spending by payer and scope, the pre-authorization of provider spending (holding a task's cap, reserving and authorizing each provider call, settling its exact cost, correcting an estimated one, releasing the rest), the expense ledger, the reads over them, and the operator's freeze of spending.
- **Does not own:** what a call will cost (the caller's quote, from the route's price in [Models](../../ai/models/REQUIREMENTS.md)), who may act on a story or an account (the [domain](../../../docs/system/identity-and-access.md#authorization) and [Admin](../../domain/admin/README.md)), payments and invoices ([Billing](../billing/README.md)), the spending guarantees across packages ([financial integrity](../../../docs/system/financial-integrity.md)).

## Purpose

Usage is the one authority over money spent on external providers: it answers whether a task may spend and how much, holds that answer against every limit before anything is sent, and records what each provider call cost, as the provider's own figure or as an estimate marked as one until that figure corrects it.
An operator may freeze spending for one account or for the platform.
It is source-agnostic: language-model generation, image generation and any other paid provider call use the same contract unchanged.
Consumers: `@offscreen/story-play` (funded story work), `@offscreen/model-execution` (each model call, and the reconciling of estimates), `@offscreen/image-jobs` (each image job), `@offscreen/admin` (the operator's account reads, limits and freezes), the provisioning scripts in `infra/development/` and the end-to-end support of `apps/web` (`./administration`, as a built file), `tools/db-migrations` (`./db`). The root entry has no consumer yet.

## Promises

- **USG-P1** **Never beyond a limit.** No paid work starts that every limit of the account and every ceiling of the platform cannot cover, however many requests arrive at once.
  For: [never beyond the limit](../../../docs/product/policies/charges-and-spending.md#invariants), [admission](../../../docs/system/financial-integrity.md#required-behavior).
- **USG-P2** **Never sent or charged twice.** Each provider call is permitted once and its cost is booked once, whatever is repeated, retried or lost on the way.
  For: [never charged twice](../../../docs/product/policies/charges-and-spending.md#invariants), [dispatch](../../../docs/system/financial-integrity.md#required-behavior).
- **USG-P3** **Only admitted work spends, and it gives back the rest.** Money is spent only by the task it was admitted for, on the calls and in the time it was admitted for, from the account that pays for that task, and what the task does not use is free again when it ends.
  For: [who pays and dispatch](../../../docs/system/financial-integrity.md#required-behavior).
- **USG-P4** **Every cost counts, exactly and where it belongs.** What a call cost counts in full, also when its work failed, under the right account, kind of usage, supplier and period, and scripted work never mixes with real money.
  For: [failed attempts count](../../../docs/product/policies/charges-and-spending.md#invariants), [exact amounts and counted once](../../../docs/system/financial-integrity.md#invariants).
- **USG-P5** **An unknown cost is an estimate until the supplier states it.** It counts at once, is marked as an estimate, is corrected at most once, and holds nobody up.
  For: [an unknown cost is estimated](../../../docs/product/policies/charges-and-spending.md#invariants), [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior), [Model Execution](../../ai/model-execution/REQUIREMENTS.md), which reads the suppliers' figures.
- **USG-P6** **Operators control how much may be spent.** An operator gives an account its allowance and sets, changes and removes limits, as recorded changes that rewrite no spending, disturb no work already admitted and hand out no fresh allowance early.
  For: [setting the limit](../../../docs/product/experience/operator-accounts-and-spending.md#setting-the-limit), [who pays and how much](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much).
- **USG-P7** **A freeze stops new spending and nothing else.** From the moment an operator freezes an account or the platform no further call is permitted, while what already runs is still counted and closed.
  For: [freezing spending](../../../docs/product/experience/operator-accounts-and-spending.md#freezing-spending).
- **USG-P8** **A result waits for its money.** Whoever publishes a result can learn first whether every call behind it is accounted for.
  For: [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md), [Model Execution](../../ai/model-execution/REQUIREMENTS.md), [Image Jobs](../../ai/image-jobs/REQUIREMENTS.md).
- **USG-P9** **Spending can be explained.** An operator sees what an account may spend, has spent and still holds, by kind, supplier and model, how much of it may still change, and whether spending is frozen; the packages that spend see what each of their calls cost and used.
  For: [reading spending](../../../docs/product/experience/operator-accounts-and-spending.md#reading-spending), [finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account), [Admin](../../domain/admin/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md).
- **USG-P10** **The record lasts and holds nothing private.** What was spent, limited or frozen is never lost or rewritten, also when what it was spent on is erased, and the record of a cost never contains what was sent or answered.
  For: [liabilities survive](../../../docs/system/financial-integrity.md#invariants), [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- **USG-P11** **A caller always learns what happened.** Every change ends as done, refused for a stated reason with nothing changed, or unknown and safe to ask again, and it never waits long for others or slows down as history grows.
  For: [refusals and recovery](../../../docs/system/financial-integrity.md#required-behavior), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).
- **USG-P12** **One ledger for every kind of paid work.** Any package can pay for any provider's calls through the same small interface, and test itself against Usage without a database.
  For: [Usage is the sole authority over provider expense](../../../docs/system/financial-integrity.md#purpose), [Model Execution](../../ai/model-execution/REQUIREMENTS.md), [Image Jobs](../../ai/image-jobs/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md).

## Interface

### Offers

| Name                                                                                                                                                    | Kind                | Statements                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------ |
| `./composition`: `createUsageServices`                                                                                                                  | function            | USG-54, USG-230                                  |
| `./administration`: `createAdministrationServices`                                                                                                      | function            | USG-53, USG-229                                  |
| `createUsageReadServices`                                                                                                                               | function            | USG-52, USG-228                                  |
| `finance.financeTransaction`                                                                                                                            | method              | USG-44, USG-48, USG-256 to USG-258, USG-260      |
| `accounts`: `lockPayer`, `createAccount`                                                                                                                | methods             | USG-1, USG-2, USG-76, USG-78                     |
| `accounts.setFreeze`                                                                                                                                    | method              | USG-69, USG-190 to USG-194                       |
| `limits`: `setLimit`, `retireLimit`                                                                                                                     | methods             | USG-4, USG-61, USG-87 to USG-91, USG-93          |
| `operations`: `openOperation`, `checkHeadroom`                                                                                                          | methods             | USG-9 to USG-13, USG-113, USG-124                |
| `operations`: `bindExecution`, `closeOperation`, `readDeliverability`                                                                                   | methods             | USG-14, USG-15, USG-33, USG-58, USG-127, USG-199 |
| `attempts`: `reserveAttempt`, `authorizeAttempt`, `releaseAttempt`, `readAttemptClearance`                                                              | methods             | USG-16 to USG-21, USG-56, USG-57                 |
| `settlement`: `recordEffect`, `settleAttempt`                                                                                                           | methods             | USG-22, USG-24 to USG-29                         |
| `settlement`: `claimReconciliations`, `correctAttempt`, `postponeReconciliation`                                                                        | methods             | USG-73 to USG-75                                 |
| `reports.findOperation`                                                                                                                                 | method              | USG-35, USG-210, USG-211                         |
| `reports`: `readAccountUsage`, `readPlatformLimits`, `findPlatformFreeze`                                                                               | methods             | USG-36, USG-214, USG-217, USG-221                |
| `reports`: `readAccountSpending`, `listUsageAccounts`                                                                                                   | methods             | USG-65, USG-71                                   |
| `Mode`, `Outcome`, `FinanceResult`, `Refusal`, `RefusalCode`, `Conflict`, `CommitUnknown`, `FinanceLock`                                                | types               | USG-3, USG-22, USG-44, USG-256                   |
| `OperationView`, `AttemptView`, `AttemptClearance`, `DueReconciliation`, `Settled`                                                                      | types               | USG-35, USG-56, USG-149, USG-172                 |
| `AccountUsage`, `AccountSpending`, `LimitUsage`, `ListedAccount`, `ScopeSpending`, `FreezeState`                                                        | types               | USG-36, USG-65, USG-71, USG-220                  |
| `UsageServices`, `AdministrationServices` and the class of each service an entry returns                                                                | types               | USG-53, USG-54, USG-228 to USG-230               |
| `OpenInput`, `CloseInput`, `DeliverabilityInput`, `ReserveInput`, `AttemptClearanceInput`, `EffectInput`, `ClaimInput`, `CorrectInput`, `PostponeInput` | types               | USG-46, USG-269                                  |
| `SetLimitInput`, `RetireLimitInput`, `SetFreezeInput`, `SpendingInput`                                                                                  | types               | USG-46, USG-263, USG-269                         |
| `./db`: the twelve tables, `ATTEMPT_STATES`, `MODES`, `WINDOWS`                                                                                         | tables              | USG-55                                           |
| `./testing`: `fakeUsage`, `createSeedingServices`, `FakeUsage`, `FakeUsageOptions`, `SeededOperation`, `SeededAttempt`                                  | functions and types | USG-60, USG-72, USG-232                          |

### Errors

A refusal is the answer `refused` with its `code`; the first rows are those codes.
The rows after `reservation_mismatch` are other answers a caller tells apart.

| Error                                                    | Means                                                                         | What changed                            | Statements                                                   |
| -------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------ |
| `invalid_input`                                          | The input is outside its bounds or its parts do not go together               | Nothing                                 | USG-84, USG-91, USG-269, USG-279                             |
| `busy`                                                   | The wait for Usage's lock was too long                                        | Nothing                                 | USG-48                                                       |
| `transaction_failed`                                     | The database failed before the commit                                         | Nothing: the transaction is rolled back | USG-257                                                      |
| `payer_missing`                                          | The user or the operation has no paying account                               | Nothing                                 | USG-13, USG-76                                               |
| `account_missing`                                        | The account to change does not exist, or a read found no account for the user | Nothing                                 | USG-90, USG-194, USG-218, USG-224                            |
| `frozen`                                                 | Spending is frozen for the account or the platform                            | Nothing                                 | USG-70                                                       |
| `version_mismatch`                                       | The named version of the limit or of the freeze is not the current one        | Nothing                                 | USG-87, USG-93, USG-191                                      |
| `limit_bound`                                            | The payer already has as many active limits in the mode as it may             | Nothing                                 | USG-67                                                       |
| `account_limit_exceeded`                                 | The account has no allowance, or one of its limits lacks room                 | Nothing                                 | USG-10, USG-118                                              |
| `platform_limit_exceeded`                                | A limit of the platform lacks room                                            | Nothing                                 | USG-119                                                      |
| `operation_missing`, `attempt_missing`                   | The operation or the attempt to change does not exist                         | Nothing                                 | USG-272, USG-273                                             |
| `operation_closed`                                       | The operation is closed                                                       | Nothing                                 | USG-135, USG-141                                             |
| `operation_expired`                                      | The operation's deadline has passed                                           | Nothing                                 | USG-20, USG-134                                              |
| `execution_mismatch`                                     | The caller names another execution than the bound one                         | Nothing                                 | USG-15, USG-127                                              |
| `route_mismatch`                                         | The operation has no allocation for the call's route                          | Nothing                                 | USG-131                                                      |
| `envelope_exceeded`                                      | The amount does not fit the rest of its allocation                            | Nothing                                 | USG-17                                                       |
| `attempts_exhausted`                                     | The operation has made as many attempts as it may                             | Nothing                                 | USG-133                                                      |
| `not_authorized`                                         | The attempt is not in a state that takes a cost or an identity                | Nothing                                 | USG-28, USG-159                                              |
| `not_settled`                                            | The attempt has no cost to correct or to read again                           | Nothing                                 | USG-185, USG-189                                             |
| `reservation_mismatch`                                   | The expected attempt is missing, differs or is no longer reserved             | Nothing                                 | USG-138                                                      |
| `conflict`                                               | The key, the identity or the outcome was used before with other facts         | Nothing                                 | USG-89, USG-121, USG-126, USG-137, USG-184, USG-193, USG-202 |
| `not_reserved`                                           | The attempt was authorized or released before, or may not be released         | Nothing                                 | USG-139, USG-145, USG-146                                    |
| `claimed` from `recordEffect`                            | Another attempt of the provider holds the identity                            | Nothing                                 | USG-158                                                      |
| `blocked`, `closed`, `absent`, `pending`                 | The result may not be delivered, or the attempt is not clear                  | Nothing: a read                         | USG-203, USG-204, USG-206 to USG-208                         |
| `settled` with the warning `overrun` or `effect_claimed` | The cost is above its reservation, or the identity belongs to another attempt | The cost is booked                      | USG-25, USG-161                                              |
| `settled` with the warning `report_ignored`              | The reported result is not this attempt's cost                                | Nothing                                 | USG-167                                                      |
| `commit_unknown`                                         | The commit was not acknowledged                                               | Unknown                                 | USG-256, USG-261                                             |
| The database's own error, thrown from a read             | The state could not be read                                                   | Nothing: a read                         | USG-274                                                      |
| Any other error, thrown                                  | A defect, or what the caller's own body threw                                 | Nothing: the transaction is rolled back | USG-260                                                      |

### Configuration

None: the package reads no setting; its database arrives with each call, and its bounds are policy values.

## Required behavior

### Accounts

- **USG-1** `lockPayer(userId)` returns the user's paying account and holds it for the rest of the transaction ([who pays](../../../docs/system/financial-integrity.md#required-behavior)). (for USG-P3)
- **USG-76** If the user has no paying account, `lockPayer` refuses with `payer_missing`. (for USG-P11)
- **USG-2** When a user has no paying account, `createAccount(userId)` creates it and returns it.
  It can then spend whatever allowance it is given (USG-10). (for USG-P6)
- **USG-78** When the user already has a paying account, `createAccount` returns that account unchanged, frozen or not. (for USG-P7, USG-P11)

### Modes

- **USG-3** Every limit, operation, attempt and total belongs to exactly one mode, `scripted` or `live` ([scripted and live spending are separate](../../../docs/system/financial-integrity.md#required-behavior)). (for USG-P4)
- **USG-81** Spending in one mode never changes a total or a headroom of the other. (for USG-P4)

### Routes and scopes

- **USG-82** A route is a source, a provider and an item.
  The source is the kind of usage, such as language-model generation; the provider is the supplier that charges for the call; the item is what that supplier prices. (for USG-P4)
- **USG-62** A route belongs to exactly five scopes: everything; its source; its provider, across all sources; its source and provider; its source, provider and item. (for USG-P6)
- **USG-83** A limit and a meter each have one scope, of one of the five kinds of USG-62. (for USG-P6)
- **USG-84** If a scope names an item without its source and provider, the call refuses with `invalid_input`. (for USG-P11)

### Setting limits

- **USG-85** A limit is identified by its mode, its payer (the platform, or one account), its scope and its window, with the duration of an `elapsed` window. (for USG-P6)
- **USG-4** When `setLimit` names the limit's current version, or none for a limit that does not exist yet, it sets the limit to an absolute amount of micro-USD and returns `set` with the limit's next version. (for USG-P6)
- **USG-86** When a limit changes, the change is recorded with the caller's change identity, the previous and the new amount, the operator and the reason. (for USG-P6)
- **USG-87** If the named version differs from the stored one, `setLimit` refuses with `version_mismatch` and changes nothing. (for USG-P6)
- **USG-88** When a recorded change identity arrives again with the same input, `setLimit` returns `existing` with the version that change gave, and changes nothing. (for USG-P11)
- **USG-89** If a recorded change identity arrives with a different input, `setLimit` returns `conflict` and changes nothing. (for USG-P11)
- **USG-90** If the limit is for an account that does not exist, `setLimit` refuses with `account_missing`. (for USG-P11)
- **USG-91** If an `elapsed` limit is for the platform, `setLimit` refuses with `invalid_input` ([ceilings have lifetime or calendar periods](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much)). (for USG-P6)
- **USG-92** Setting a limit never changes a recorded cost or another limit. (for USG-P6)
- **USG-61** When `retireLimit` names the limit's current version, it retires the limit and returns `retired` with the limit's next version. (for USG-P6)
- **USG-93** `retireLimit` answers a stale version, a repeated or reused change identity and a missing account as `setLimit` does (USG-87 to USG-90). (for USG-P6)
- **USG-94** When a limit is retired, the change is recorded as USG-86 says, with kind `retire`. (for USG-P6)
- **USG-95** While a limit is retired, it applies to no new operation and counts nothing toward admission. (for USG-P6)
- **USG-97** When a retired limit is set again, the same limit is active again, with the next version and with its windows. (for USG-P6)
- **USG-98** When the last elapsed window of a limit set again is still current, that window applies again with what it already counts. (for USG-P6)
- **USG-99** An operation admitted while an elapsed limit was retired is recorded in none of that limit's windows. (for USG-P6)

### Windows

- **USG-5** A `day`, `week` or `month` window is that calendar period in the platform's time zone, `Europe/Vilnius`, half-open, with weeks that start on Monday. (for USG-P4)
- **USG-102** An `elapsed` window lasts a whole number of minutes from its start, in elapsed time, independent of time zones. (for USG-P6)
- **USG-63** An operation's admission time is read once, after Usage's lock is held.
  Without it, a request that waited past midnight could count on the wrong day. (for USG-P4)
- **USG-103** The admission time decides everything about an operation's admission: its calendar day, the current calendar periods, which elapsed windows are current and the start of any window it opens. (for USG-P4)
- **USG-64** When an operation is admitted under an elapsed limit none of whose windows is current, a window starts at the operation's admission time and ends the limit's duration later. (for USG-P6)
- **USG-104** A refused opening, `checkHeadroom`, a read and the replay of an existing operation start no window.
  Without it, a repeated request could start a period nobody used. (for USG-P4)
- **USG-105** A limit has at most one current window, and its windows never overlap. (for USG-P4)
- **USG-106** When an operation is admitted, the window of every applicable elapsed limit it was counted in is recorded with it. (for USG-P4)

### What a limit counts

- **USG-6** A limit counts the settled cost of the operations in its payer and scope attributed to its current window, plus everything the operations in its payer and scope still hold, whatever window they were admitted in. (for USG-P1)
- **USG-108** Attributed to a `lifetime` window is every operation; to a calendar window, those admitted in the current period; to an elapsed window, those recorded in the current one, and none while no window is current. (for USG-P1, USG-P4)
- **USG-7** An account's limits count the settled cost of every operation, as the platform's do, however it closed: delivered, failed and cancelled work counts what was spent on it, in every scope and window ([failed attempts count](../../../docs/product/policies/charges-and-spending.md#invariants)). (for USG-P4)
- **USG-111** A reservation released unsent costs nothing. (for USG-P4)
- **USG-8** Lowering, retiring or setting a limit again never refuses a reservation, authorization, settlement, release or closure of an operation already open.
  Without it, lowering a limit would strand a step in the middle. (for USG-P6)

### Opening an operation

- **USG-113** When its allocations are admitted, `openOperation` opens one operation for one task, identified by a task key, in one mode, for one paying account, and returns `opened`. (for USG-P3)
- **USG-114** An operation has its allocations, a maximum number of attempts, a deadline and an attribution: the acting user, the purpose and, optionally, the consumer's id of what the work is for (`storyId`). (for USG-P3, USG-P9)
- **USG-115** An allocation is a distinct route with a maximum amount of at least 1 micro-USD. (for USG-P3)
- **USG-9** When an operation is opened, every allocation is held, all at once, against every limit of its mode whose payer is the platform or the account and whose scope is one of the allocation's five ([admission](../../../docs/system/financial-integrity.md#required-behavior)). (for USG-P1)
- **USG-116** Allocations of one operation that share a scope add up there. (for USG-P1)
- **USG-10** If the account's `lifetime` limit of scope everything in the operation's mode, its allowance, was never set or is retired, the allowance is zero and opening refuses with `account_limit_exceeded`. (for USG-P1)
- **USG-117** The allowance is the one limit an operation needs, in every mode: a platform limit that does not exist or is retired caps nothing. (for USG-P6)
- **USG-118** If the allocations do not fit within an applicable limit of the account, opening refuses with `account_limit_exceeded`. (for USG-P1)
- **USG-119** If the allocations fit the account's limits and not an applicable limit of the platform, opening refuses with `platform_limit_exceeded`. (for USG-P1)
- **USG-120** If opening is refused, nothing is written. (for USG-P11)
- **USG-11** When a task key that already has an operation is opened again with the same inputs, the allocations compared as a set, `openOperation` returns `existing` with that operation. (for USG-P2)
- **USG-121** If a task key that already has an operation is opened with any different input, `openOperation` returns `conflict`. (for USG-P2)
- **USG-122** Opening a task key again neither opens a second operation nor changes money. (for USG-P2)
- **USG-123** When operations are opened one after another in one transaction, each is checked against what the earlier ones hold. (for USG-P1)
- **USG-12** `checkHeadroom(accountId, mode, allocations)` answers whether an operation with those allocations would be admitted now: `ok`, or the refusal `openOperation` would give. (no reason found)
- **USG-124** `checkHeadroom` writes nothing. (no reason found)
- **USG-13** If the account is missing, opening refuses with `payer_missing`. (for USG-P11)

### Execution binding

- **USG-14** When an open operation has no execution yet, `bindExecution(operationId, execution)` binds it to that one reference and returns `bound` ([authorization is bound to the exact execution](../../../docs/system/financial-integrity.md#required-behavior)). (for USG-P3, USG-P9)
- **USG-125** When an operation is bound again to the same reference, `bindExecution` returns `bound`. (for USG-P11)
- **USG-126** If an operation is bound to another reference, `bindExecution` returns `conflict` and the binding is unchanged. (for USG-P3)
- **USG-15** If a reservation, authorization or release names an execution other than the bound one, or comes before any binding, it refuses with `execution_mismatch` and changes nothing. (for USG-P3)
- **USG-127** If a closure does not name the bound execution, or names one while the operation was never bound, it refuses with `execution_mismatch` and changes nothing. (for USG-P3)

### Reserving a provider call

- **USG-16** `reserveAttempt` reserves an amount for one provider call inside an open operation, within the allocation of the call's route ([dispatch](../../../docs/system/financial-integrity.md#required-behavior)). (for USG-P3)
- **USG-128** The amount reserved is the caller's quote for the call. (for USG-P1)
- **USG-129** When a call is reserved, its route is recorded. (for USG-P4)
- **USG-278** When the caller knows the call's execution host before dispatch, it is recorded with the call.
  Without it, the supplier's record of an estimated call could not be told from another host's. (for USG-P5)
- **USG-131** If the route is not one of the operation's allocations, the reservation refuses with `route_mismatch`. (for USG-P3)
- **USG-17** If the amount is more than the unreserved remainder of its allocation, the reservation refuses with `envelope_exceeded`. (for USG-P3)
- **USG-133** If the operation has its maximum number of attempts, a reservation refuses with `attempts_exhausted`. (for USG-P3)
- **USG-134** If the operation's deadline has passed, a reservation refuses with `operation_expired`. (for USG-P3)
- **USG-135** If the operation is closed, a reservation refuses with `operation_closed`. (for USG-P3)
- **USG-136** If a reservation is refused, for whatever reason, nothing is written. (for USG-P11)
- **USG-18** When an attempt key is reserved again with the same source, provider, item and amount, `reserveAttempt` returns `existing` with that attempt. (for USG-P2)
- **USG-137** If an attempt key is reserved again with another source, provider, item or amount, `reserveAttempt` returns `conflict`. (for USG-P2)
- **USG-57** When a reservation names an expected existing attempt, it only verifies that attempt against its original facts.
  Without it, a replayed call could reserve a second time. (for USG-P2)
- **USG-138** If the expected attempt is missing, differs or is no longer reserved, the call refuses with `reservation_mismatch` and allocates nothing. (for USG-P2)

### Authorizing and releasing a call

- **USG-19** When an attempt is reserved, `authorizeAttempt` moves it to authorized and returns `authorized` to the one call that made that change. (for USG-P2)
- **USG-139** Every other call to authorize the same attempt returns `not_reserved`, so a repeated request, a retry or a lost acknowledgement never authorizes a second send. (for USG-P2)
- **USG-140** An `authorized` answer permits the caller to send only after the transaction that returned it has committed. (inspection) (for USG-P2)
- **USG-20** If the operation's deadline has passed, `authorizeAttempt` refuses with `operation_expired`. (for USG-P3)
- **USG-141** If the operation is closed, `authorizeAttempt` refuses with `operation_closed`. (for USG-P3)
- **USG-142** If an authorization is refused, by the deadline, the closure or a freeze (USG-70), the attempt stays reserved. (for USG-P11)
- **USG-143** When the caller asks to release a reserved attempt, it is released. (for USG-P3)
- **USG-21** When the caller presents `notSent`, the proof that the request was never sent ([MOD-17](../../ai/models/REQUIREMENTS.md#invocation)), and Usage holds no effect identity for the attempt (USG-24), an authorized attempt is released. (for USG-P4)
- **USG-144** When `releaseAttempt` releases an attempt, it returns the attempt's amount to its operation and answers `released`. (for USG-P3)
- **USG-145** If an authorized attempt is to be released without `notSent`, or after an effect identity was recorded, `releaseAttempt` returns `not_reserved` and changes nothing. (for USG-P4)
- **USG-146** An attempt released once is no longer reserved or authorized: a second release returns `not_reserved`, and a later settlement refuses with `not_authorized` (USG-28).
  Without it, a second release would give the same money back twice. (for USG-P1)

### Settling a call

- **USG-22** `settleAttempt` records the cost of the call in exact decimal USD, zero included, and returns `settled` ([settlement](../../../docs/system/financial-integrity.md#required-behavior)). (for USG-P4)
- **USG-147** A settlement records its cost's basis: `reported` by the provider, which is the default, or `estimated`. (for USG-P5)
- **USG-148** A settlement always states a cost: a caller that does not know it states an estimate, never a zero ([unknown is never zero](../../../docs/system/financial-integrity.md#invariants)). (for USG-P5)
- **USG-149** `settled` carries the warnings of USG-25, USG-161, USG-167: what an operator should know of the report, and nothing waits for. (for USG-P9)
- **USG-150** When a settlement names the provider's identity for the charge, that identity is recorded with the attempt.
  Without it, the supplier's record could not be found to correct an estimate. (for USG-P5)
- **USG-151** When a settlement names no identity, the attempt keeps the one already recorded (USG-24). (for USG-P5)
- **USG-152** When a settlement says that the provider named contradicting identities, the attempt is left with none, so that no record is read for it (USG-68). (for USG-P5)
- **USG-153** Where the caller priced the cost, the settlement may carry the price list it used, which is recorded with it. (no reason found)
- **USG-154** When an attempt is settled, its allocation's settled total grows by the cost rounded up to whole micro-USD. (for USG-P4)
- **USG-155** When an attempt is settled while its operation is open, the rest of its reservation returns to its allocation. (for USG-P3)
- **USG-24** When an authorized attempt's cost is not known yet, `recordEffect` notes the provider's identity for its effect and returns `recorded`; the attempt then shows that identity. (for USG-P5)
- **USG-156** When `recordEffect` names a later identity for the attempt, it replaces the earlier one. (for USG-P5)
- **USG-157** `recordEffect` moves no money. (for USG-P4)
- **USG-158** If another attempt of the provider holds the identity (USG-26), `recordEffect` returns `claimed` and changes nothing. (for USG-P2)
- **USG-159** If the attempt is not authorized, `recordEffect` refuses with `not_authorized`. (for USG-P11)
- **USG-25** If a cost is above the attempt's reservation, it is recorded in full in every scope and the settlement returns the warning `overrun`. (for USG-P4)
- **USG-160** An overrun never gives another allocation or operation more room, and holds nothing back. (for USG-P1)
- **USG-26** One provider's effect identity belongs to at most one attempt. (for USG-P2)
- **USG-161** If a settlement names an identity already recorded for another attempt of that provider, its attempt is settled without the identity and the warning `effect_claimed` is returned. (for USG-P4)
- **USG-27** When a settled attempt is settled again with the same result, `settleAttempt` returns `settled` and changes nothing. (for USG-P2)
- **USG-162** A repeated result is the same also when it names no identity, or the one that was left out under USG-161. (for USG-P2)
- **USG-163** An `estimated` result never replaces anything of a settled attempt. (for USG-P5)
- **USG-164** When an `estimated` result names an identity no other attempt holds (USG-26) and the settled attempt is estimated and has none, the attempt takes that identity. (for USG-P5)
- **USG-165** When a `reported` result arrives for an estimated attempt, it is the attempt's correction: the cost, the totals and the settlement record change exactly as USG-74, USG-176 to USG-179 say. (for USG-P5)
- **USG-166** When a `reported` result corrects an estimated attempt that has no identity, the attempt takes the identity the result names.
  Without it, another attempt could claim the same charge. (for USG-P2)
- **USG-167** If a `reported` result is not the attempt's cost, it changes and records nothing and returns the warning `report_ignored`.
  That is a result other than the one a reported attempt has, or one that names another identity than the attempt's or one that another attempt already holds. (for USG-P5)
- **USG-28** If an attempt is neither authorized nor settled, `settleAttempt` refuses with `not_authorized`. (for USG-P4)
- **USG-168** Settlement is accepted after the operation's deadline, after its closure and while spending is frozen. (for USG-P4)
- **USG-29** Usage stores and reports the measurements a settlement carries: named whole-number quantities in the source's own units, such as input and output tokens or images. (for USG-P9)
- **USG-169** Usage never derives a cost from measurements. (for USG-P4)
- **USG-68** An estimated attempt that has the provider's identity keeps the time its provider record is next to be read; no other attempt does. (for USG-P5)

### Reconciling an estimate

- **USG-73** `claimReconciliations(provider, limit, claimSeconds)` returns the attempts of one provider whose record is due to be read, the longest due first, ties by id, at most `limit` (1 to 100). (for USG-P5)
- **USG-172** Each claimed attempt is returned with its identity for the effect, its route, its execution host if recorded, the time it ended and the amount it reserved. (for USG-P5)
- **USG-173** When an attempt is claimed, its next read moves `claimSeconds` (1 to 3,600) ahead, so that no other claim returns it before then. (for USG-P5)
- **USG-175** A claim changes no cost and no total. (for USG-P4)
- **USG-74** When the provider reports the exact cost of an estimated attempt, `correctAttempt` replaces the estimate with it and returns `corrected` with the cost and the difference in micro-USD. (for USG-P5)
- **USG-176** When an attempt is corrected, the correction is appended to its settlement record with the difference in micro-USD. (for USG-P10)
- **USG-177** When an attempt is corrected, its basis becomes `reported` and its reads end. (for USG-P5)
- **USG-178** When an attempt is corrected, its allocation's settled total and every total of USG-241 move by the difference, up or down. (for USG-P1, USG-P4)
- **USG-179** The difference of a correction goes to the day the operation was admitted on and to the windows it was counted in, whatever the current ones are. (for USG-P4)
- **USG-180** A correction is accepted after the operation's deadline, after its closure and while spending is frozen. (for USG-P5)
- **USG-181** If a corrected cost is above the attempt's reservation and within the bound of USG-279, it is booked in full. (for USG-P4)
- **USG-182** When a correction carries measurements, they replace the attempt's; without them the attempt keeps its own. (for USG-P9)
- **USG-183** When the cost of an attempt whose cost is already reported arrives again, `correctAttempt` returns `existing` and writes nothing. (for USG-P11)
- **USG-184** If another cost arrives for an attempt whose cost is already reported, `correctAttempt` returns `conflict` and writes nothing. (for USG-P5)
- **USG-185** If the attempt is not settled, `correctAttempt` refuses with `not_settled`. (for USG-P11)
- **USG-75** When less than 24 hours have passed since an attempt with a read due ended, `postponeReconciliation` moves the read to twice the time since then, at most 24 hours after the end, and returns `postponed` with that time. (for USG-P5)
- **USG-186** When 24 hours have passed since the attempt ended, `postponeReconciliation` returns `ended`: no further read is due and the estimate stands. (for USG-P5)
- **USG-187** When the caller says that the record belongs to another model or host (`otherIdentity`), `postponeReconciliation` returns `ended` at once: no further read is due and the estimate stands. (for USG-P5)
- **USG-188** When a settled attempt has no read due, `postponeReconciliation` returns `ended` and changes nothing. (for USG-P11)
- **USG-189** If the attempt is not settled, `postponeReconciliation` refuses with `not_settled`. (for USG-P11)

### Freezing spending

- **USG-69** When `setFreeze` names the current freeze version, or none where nothing was ever recorded, it records whether spending is frozen for one account or for the platform and returns `set` with the next version ([admission](../../../docs/system/financial-integrity.md#required-behavior)). (for USG-P7)
- **USG-190** When a freeze changes, the caller's change identity, the new state, the operator, the reason and the time are recorded. (for USG-P10)
- **USG-191** If the named version is not the current one, `setFreeze` refuses with `version_mismatch`. (for USG-P7)
- **USG-192** When a recorded change identity arrives again with the same input, `setFreeze` returns `existing` with the version that change gave, and changes nothing. (for USG-P11)
- **USG-193** If a recorded change identity arrives with a different input, `setFreeze` returns `conflict`. (for USG-P11)
- **USG-194** If the account does not exist, `setFreeze` refuses with `account_missing`. (for USG-P11)
- **USG-195** While no freeze change is recorded, spending is not frozen. (for USG-P7)
- **USG-70** While the latest change of the account or of the platform says frozen, `openOperation`, `checkHeadroom`, a new reservation and `authorizeAttempt` refuse with `frozen` and write nothing, in every mode and for every source. (for USG-P7)
- **USG-196** While spending is frozen, no further call is authorized; one already authorized may still be sent. (for USG-P7)
- **USG-197** While spending is frozen, nothing else is refused: release, settlement, recording an effect, closure, clearance, deliverability, reads and the replay of an existing opening or reservation work as before. (for USG-P7)
- **USG-198** When a freeze is committed before an authorization, the authorization is refused. (for USG-P7)

### Closing an operation

- **USG-33** `closeOperation(operationId, execution, outcome)` closes an open operation as `delivered` or `failed` and returns `closed`. (for USG-P3)
- **USG-199** When an operation closes, every reserved attempt and the unreserved remainder are released. (for USG-P3)
- **USG-200** When an operation closes, its authorized attempts stay held.
  Without it, a call that is still being charged would stop counting. (for USG-P1)
- **USG-201** When a closed operation is closed again with the same outcome, `closeOperation` returns `closed`. (for USG-P11)
- **USG-202** If a closed operation is closed with the other outcome, `closeOperation` returns `conflict`. (for USG-P11)

### Clearance and delivery

- **USG-56** Inside `financeTransaction`, `readAttemptClearance` reads one exact physical attempt by its operation, attempt key and binding: its state, the amount reserved for it and its settlement ([SP-58](../../domain/story-play/REQUIREMENTS.md#paying-for-model-calls)). (for USG-P8)
- **USG-203** `readAttemptClearance` answers `clear` when the attempt is settled and `pending` while it is not. (for USG-P8)
- **USG-204** When there is no such attempt, `readAttemptClearance` answers `absent`. (for USG-P8)
- **USG-58** Inside `financeTransaction`, `readDeliverability` answers `clear` when the operation is open and none of its attempts is reserved or authorized ([a result is delivered only after the operation is clear](../../../docs/system/financial-integrity.md#required-behavior)). (for USG-P8)
- **USG-206** While an attempt of an open operation is reserved or authorized, `readDeliverability` answers `blocked` with every reason. (for USG-P8)
- **USG-207** When the operation is closed, `readDeliverability` answers `closed`, whatever its attempts hold, so that a composer whose operation was closed learns it before it writes. (for USG-P8)
- **USG-208** When there is no such operation, `readDeliverability` answers `absent`. (for USG-P8)

### Reads

- **USG-35** `findOperation` returns one operation, found by its id or by its task key, with its attempts and its totals. (for USG-P9)
- **USG-210** Each attempt of a read operation shows its cost, the cost's basis, its measurements and who booked it. (for USG-P9)
- **USG-211** The totals of a read operation are its exact settled USD, and its settled, reserved for attempts, unreserved and held micro-USD. (for USG-P9)
- **USG-212** None of these reads writes anything or takes a lock.
  Without it, an operator's look would hold up paid work. (for USG-P11)
- **USG-213** The account read, a page of an account's spending, a page of accounts and the platform's limits each show one state of the database. (for USG-P9)
- **USG-36** `readAccountUsage(userId, mode)` returns, as of one moment, the account and each active limit of the account and of the platform in that mode. (for USG-P9)
- **USG-214** Each limit is read with its scope, window and duration, its version, the current period's start and end, and what it counts, settled, held and remaining. (for USG-P9)
- **USG-215** A `lifetime` limit is read without a period, and so is an elapsed limit that has no current window. (for USG-P9)
- **USG-216** The remaining amount of a limit is its amount less what it counts, so it is negative under a limit set below that. (for USG-P9)
- **USG-217** `readPlatformLimits(mode)` returns the same fields for each active platform limit alone, with no account, so that trusted provisioning can read them before any account exists. (for USG-P6)
- **USG-218** If the user has no account, `readAccountUsage` answers `account_missing`, never zeros. (for USG-P9)
- **USG-219** `readAccountUsage` returns how much of the account's settled money in that mode is provisional: the estimated costs whose provider record is still to be read (USG-68).
  An estimate that stands is not counted. (for USG-P9)
- **USG-220** `readAccountUsage` returns the account's own latest freeze change (frozen, version, operator, reason, time), or none. (for USG-P9)
- **USG-221** The platform's latest freeze change comes only from `findPlatformFreeze()`. (for USG-P9)
- **USG-65** `readAccountSpending(userId, mode, after, limit)` returns one page of at most `limit` (1 to 100) of the account's scopes in that mode, in a stable order, starting after the scope `after` names. (for USG-P9)
- **USG-222** Each scope of a page is returned with its settled and its held money. (for USG-P9)
- **USG-223** Successive pages of `readAccountSpending` return every scope once. (for USG-P9)
- **USG-224** If the user has no account, `readAccountSpending` answers `account_missing`. (for USG-P9)
- **USG-71** `listUsageAccounts(after, limit)` returns one page of at most `limit` (1 to 100) accounts in user-identifier order, strictly after `after`. (for USG-P9)
- **USG-225** Each listed account shows its user identifier, its creation time and whether its latest freeze change says frozen. (for USG-P9)
- **USG-226** Each listed account shows, for each mode, its allowance (the `lifetime` limit of scope everything, or none), its settled money and how much of that is provisional (USG-219). (for USG-P9)
- **USG-275** `listUsageAccounts` moves a `limit` outside 1 to 100 to the nearest number inside. (no reason found)
- **USG-227** A page of accounts shorter than its `limit`, once moved into range, is the last. (for USG-P9)

### Public surface

- **USG-52** `@offscreen/usage` exports at runtime exactly `createUsageReadServices`. (no reason found)
- **USG-228** `createUsageReadServices` returns `reports`. (no reason found)
- **USG-53** `@offscreen/usage/administration` exports at runtime exactly `createAdministrationServices`. (for USG-P12)
- **USG-229** `createAdministrationServices` returns `finance`, `accounts`, `limits` and `reports`, each one of the [services](#services). (for USG-P12)
- **USG-54** `@offscreen/usage/composition` exports at runtime exactly `createUsageServices`. (for USG-P12)
- **USG-230** `createUsageServices` returns `finance`, `accounts`, `operations`, `attempts`, `settlement` and `reports`, each one of the [services](#services). (for USG-P12)
- **USG-231** A consumer calls Usage through an argument its unit tests can set, and nothing replaces a function inside Usage. (inspection) (for USG-P12)
- **USG-55** `@offscreen/usage/db` exports at runtime exactly the tables `usageAccount`, `usageAllocation`, `usageAttempt`, `usageFreezeChange`, `usageLimit`, `usageLimitChange`, `usageLimitWindow`, `usageMeter`, `usageMeterDay`, `usageOperation`, `usageOperationWindow` and `usageSettlement`, and the constants `ATTEMPT_STATES`, `MODES` and `WINDOWS`. (for USG-P12)
- **USG-60** `@offscreen/usage/testing` exports at runtime exactly `createSeedingServices` and `fakeUsage`. (for USG-P12)
- **USG-232** `createSeedingServices` returns `accounts` and `limits` of `@offscreen/usage/administration`, so that a consumer's integration tests can seed Usage's state without importing the operator entry. (for USG-P12)
- **USG-233** Only test files import `@offscreen/usage/testing`. (inspection)
  Without it, the running system could spend on a ledger that records nothing. (for USG-P4)

### Usage in memory for consumers' tests

- **USG-72** `fakeUsage` is Usage in memory for the unit tests of its consumers: the services of `createUsageServices` without `checkHeadroom`, over the accounts and operations the case states. (for USG-P12)
- **USG-234** Each service of the fake answers as the real one does for opening, binding, reserving, authorizing, releasing, recording an effect, settling, reconciling, clearance, closure, reading and a freeze; one set of contract cases runs against both. (for USG-P12)
- **USG-235** When a transaction of the fake does not commit, it leaves nothing. (for USG-P12)
- **USG-236** A case may tell any operation of the fake what to answer: every refusal, an error, or a later answer. (for USG-P12)
- **USG-237** A case reads every call the fake received, with its input. (for USG-P12)
- **USG-238** If a case told the fake an answer nobody asked for, the case fails. (for USG-P12)
- **USG-239** The fake holds no limits: a refusal by a limit is told. (for USG-P12)

## Services

Seven, because settling a call is as large as making one, the reads change nothing and serve operators, and every change runs in the one transaction runner.
A statement no row names holds for the package as a whole; a bound that several services enforce is in the row of the one it mainly concerns.

| Service                     | Responsible for                                                                                                                                                           | Statements                                                                                                                                                  | May call                         | Not its job                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ----------------------------------------------- |
| `FinanceTransactionService` | The one transaction every change runs in: Usage's lock, and what a failed transaction answers                                                                             | USG-44, USG-48, USG-255 to USG-258, USG-260, USG-261, USG-272 to USG-274                                                                                    | none                             | Anything about money                            |
| `AccountService`            | Who pays: paying accounts, the freeze of an account or the platform, and whether a payer may spend now                                                                    | USG-1, USG-2, USG-69, USG-70, USG-76, USG-78, USG-190 to USG-198                                                                                            | none                             | Amounts and limits                              |
| `LimitService`              | How much may be spent: setting and retiring limits, what each limit counts at a moment, and whether an amount fits all of them                                            | USG-3 to USG-8, USG-10, USG-61, USG-62, USG-67, USG-81 to USG-102, USG-108, USG-111, USG-117 to USG-119, USG-268                                            | none                             | Opening operations; the freeze                  |
| `OperationService`          | One task's budget: opening it against the limits, binding it to an execution, closing it, and whether its result may be delivered                                         | USG-9, USG-11 to USG-15, USG-33, USG-58, USG-63, USG-64, USG-103 to USG-106, USG-113 to USG-116, USG-120 to USG-127, USG-199 to USG-202, USG-206 to USG-208 | `AccountService`, `LimitService` | Single provider calls                           |
| `AttemptService`            | One provider call before its cost is known: reserving, authorizing and releasing it, and whether it is clear                                                              | USG-16 to USG-21, USG-56, USG-57, USG-128 to USG-146, USG-278, USG-203, USG-204                                                                             | `AccountService`                 | What the call cost                              |
| `SettlementService`         | What a provider call cost: the provider's identity for it, the cost, its one correction, and when an estimate is checked again                                            | USG-22, USG-24 to USG-29, USG-68, USG-73 to USG-75, USG-147 to USG-189, USG-279                                                                             | none                             | Permission to send; reading a provider's record |
| `UsageReportService`        | Every read for people and consumers: one operation, an account's usage and spending, the account list, the platform's limits and freeze. Takes no lock and writes nothing | USG-35, USG-36, USG-65, USG-71, USG-210 to USG-227, USG-275, USG-280                                                                                        | `LimitService`                   | Any decision to spend                           |

## Files

`testing/` mirrors the services with one fake for each that a consumer of funded work is given.

| Folder                 | Holds                                                                                                                     | May import from                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `./`                   | The wiring                                                                                                                | every folder                                                                                                                                                           |
| `public/`              | The entries for reads, for funded work and for operators, one file each; `testing/` and `db/tables/` keep their own       | `input/`, `transaction/`, `allowance/accounts/`, `allowance/limits/`, `spending/operations/`, `spending/attempts/`, `spending/settlement/`, `reports/`, `./`           |
| `db/`                  | The table declarations and the database's time: its clock, the calendar periods around an instant, and an instant as text | none                                                                                                                                                                   |
| `money/`               | Exact decimal and micro-USD arithmetic, and the bounds of an amount                                                       | none                                                                                                                                                                   |
| `input/`               | The plain input values every call shares, with their bounds                                                               | `db/`                                                                                                                                                                  |
| `transaction/`         | The one transaction every change runs in: its lock, its answers and its refusals                                          | `db/`                                                                                                                                                                  |
| `allowance/accounts/`  | Who pays, and whether a payer is frozen                                                                                   | `db/`, `input/`, `transaction/`                                                                                                                                        |
| `allowance/limits/`    | How much may be spent                                                                                                     | `db/`, `money/`, `input/`, `transaction/`, `allowance/meters/`, `allowance/accounts/`                                                                                  |
| `allowance/meters/`    | The stored totals per payer and route scope, the only code that changes their money, and what a scope is                  | `db/`, `input/`, `transaction/`                                                                                                                                        |
| `spending/operations/` | One task's budget and its split by route                                                                                  | `db/`, `money/`, `input/`, `transaction/`, `allowance/meters/`, `allowance/accounts/`, `allowance/limits/`                                                             |
| `spending/attempts/`   | One provider call before its cost is known                                                                                | `db/`, `money/`, `input/`, `transaction/`, `allowance/meters/`, `allowance/accounts/`, `spending/operations/`                                                          |
| `spending/settlement/` | What a provider call cost, and checking estimates again                                                                   | `db/`, `money/`, `input/`, `transaction/`, `spending/operations/`, `spending/attempts/`                                                                                |
| `reports/`             | Every read for people and consumers                                                                                       | `db/`, `money/`, `input/`, `transaction/`, `allowance/meters/`, `allowance/accounts/`, `allowance/limits/`                                                             |
| `testing/`             | Usage in memory for consumers' unit tests, and the test entry                                                             | `money/`, `input/`, `transaction/`, `allowance/meters/`, `allowance/accounts/`, `spending/operations/`, `spending/attempts/`, `spending/settlement/`, `reports/`, `./` |

| File                                            | Its job                                                                                                                                                                                                | Must not hold                                                                                                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `usage.module.ts`                               | Creates the repositories and services for funded work, reads, administration and seeding, and connects them; the services for funded work also expose `checkHeadroom` (USG-12).                        | Exports for a particular consumer (the three entries and `testing/index.ts`)                                                                             |
| `usage-services.types.ts`                       | Declares which methods of which services each create function returns (USG-228 to USG-230, USG-232).                                                                                                   | The shapes a service takes or answers (that feature's schema, rules or types file)                                                                       |
| `public/reads.index.ts`                         | The root entry (USG-52): exports `createUsageReadServices` and the shared read and result types.                                                                                                       | Anything that changes money (`public/composition.index.ts`, `public/administration.index.ts`)                                                            |
| `public/composition.index.ts`                   | The `composition` entry (USG-54): exports `createUsageServices` and the types a caller of funded work names.                                                                                           | Anything for operators: creating accounts, freezes, limits (`public/administration.index.ts`)                                                            |
| `public/administration.index.ts`                | The `administration` entry (USG-53): exports `createAdministrationServices` and the types an operator's caller names.                                                                                  | Funded work: operations, attempts, settlement (`public/composition.index.ts`)                                                                            |
| `db/instant-text.mapper.ts`                     | Builds the SQL expression that reads a stored instant as ISO 8601 UTC text with microseconds, so it can be passed back unchanged.                                                                      | Reading the current time (`db/database-clock.repository.ts`)                                                                                             |
| `db/database-clock.repository.ts`               | `DatabaseClockRepository`: reads the database's clock as ISO text (USG-63), and the platform's day, week and month around an instant (USG-5).                                                          | Whether a limit's window has passed at that time (`allowance/limits/limit.repository.ts`)                                                                |
| `db/calendar.types.ts`                          | Declares the platform time zone and the shape of the calendar periods around an instant (USG-5).                                                                                                       | Reading those periods (`db/database-clock.repository.ts`)                                                                                                |
| `db/tables/column.table.ts`                     | Declares the column types and CHECK fragments the table files share, and the closed value lists: modes, windows, limit changes, attempt states, cost bases, closing outcomes.                          | A table of its own (the other files in `db/tables/`)                                                                                                     |
| `db/tables/account.table.ts`                    | Declares the paying account and freeze change tables (USG-37, USG-190).                                                                                                                                | Whether a freeze change is accepted (`allowance/accounts/account.rules.ts`)                                                                              |
| `db/tables/limit.table.ts`                      | Declares the limit, limit change, elapsed window and operation window tables.                                                                                                                          | The bound on active limits (`allowance/limits/limit.rules.ts`)                                                                                           |
| `db/tables/meter.table.ts`                      | Declares the meter and meter day tables, including the generated scope key.                                                                                                                            | The list of scopes a route belongs to (`allowance/meters/meter.rules.ts`)                                                                                |
| `db/tables/operation.table.ts`                  | Declares the operation, allocation, attempt and settlement record tables.                                                                                                                              | Which attempt state may follow which (`spending/attempts/attempt.rules.ts`)                                                                              |
| `db/tables/index.ts`                            | The `db` entry (USG-55): exports the tables and the value lists other packages use.                                                                                                                    | Table declarations (the `*.table.ts` files beside it)                                                                                                    |
| `money/money.errors.ts`                         | Declares `MoneyFormatError`, the refusal of text that is not an exact decimal amount; it never repeats the rejected text.                                                                              | Refusals a caller is answered with (`transaction/refusal.rules.ts`)                                                                                      |
| `money/money.rules.ts`                          | Parses a decimal USD amount exactly within its bounds, writes it in one canonical form, rounds it up to micro-USD once (USG-41, USG-253), and holds the largest storable amount.                       | What a cost does to an attempt or a total (`spending/settlement/settlement.rules.ts`)                                                                    |
| `money/money.schema.ts`                         | Declares the micro-USD amount an input may carry, from zero to the largest storable amount (USG-265).                                                                                                  | The text of a provider's cost (`spending/settlement/settlement.schema.ts`)                                                                               |
| `input/input-value.rules.ts`                    | The schema of a text of a bounded number of UTF-8 bytes without NUL (USG-46).                                                                                                                          | The named values built from it (`input/input-value.schema.ts`)                                                                                           |
| `input/input-value.schema.ts`                   | Declares the plain input values every call shares, with their bounds: text, id, mode, operator and reason, and the longest page (USG-46, USG-263).                                                     | Amounts (`money/money.schema.ts`); routes and scopes (`allowance/meters/scope.schema.ts`)                                                                |
| `transaction/database-failure.rules.ts`         | Decides what a failed finance transaction answers: `busy`, `transaction_failed`, `commit_unknown`, or the error propagates (USG-256 to USG-260).                                                       | Opening or retrying the transaction (`transaction/finance-transaction.service.ts`)                                                                       |
| `transaction/finance-lock.repository.ts`        | `FinanceLockRepository`: takes Usage's one advisory lock for a transaction, waiting at most the time of USG-48.                                                                                        | What a timed-out wait answers (`transaction/database-failure.rules.ts`)                                                                                  |
| `transaction/finance-lock.state.ts`             | `FinanceLock`: the proof that a call runs inside one live `financeTransaction` body, checked against that transaction.                                                                                 | Taking the database lock (`transaction/finance-lock.repository.ts`)                                                                                      |
| `transaction/finance-transaction.service.ts`    | `FinanceTransactionService`: runs a change in one transaction under Usage's lock and answers committed, refused or `commit_unknown` (USG-44, USG-48).                                                  | Any money read, write or decision (the feature services)                                                                                                 |
| `transaction/refusal.rules.ts`                  | Holds the closed list of refusal codes, the refusal, conflict, unknown-commit and result shapes, and how a refusal (`refused`) and a conflict are made.                                                | Choosing which code applies (the feature's rules)                                                                                                        |
| `allowance/accounts/account.repository.ts`      | `AccountRepository`: reads and writes the account and freeze change tables, including one page of accounts.                                                                                            | Whether a payer may spend (`allowance/accounts/account.rules.ts`)                                                                                        |
| `allowance/accounts/account.rules.ts`           | Decides why a payer cannot spend (USG-13, USG-70), and whether a freeze change is a replay, a conflict, refused or new (USG-69). Declares `FreezeState`, the latest freeze change.                     | Whether an operation is still open to spending (`spending/operations/operation.rules.ts`)                                                                |
| `allowance/accounts/account.schema.ts`          | Declares the input of a user identifier and of a freeze change.                                                                                                                                        | Checks that need stored data, such as the current freeze version (`allowance/accounts/account.rules.ts`)                                                 |
| `allowance/accounts/account.service.ts`         | `AccountService`: locks and creates a user's paying account (USG-1, USG-2), records a freeze change (USG-69) and says whether a payer may spend now (USG-70).                                          | Amounts and limits (`allowance/limits/limit.service.ts`)                                                                                                 |
| `allowance/limits/limit-input.rules.ts`         | Decides whether a limit input's window and duration go together, with the elapsed duration bounds and the refusal text (USG-268).                                                                      | Whether a change of a stored limit is made (`allowance/limits/limit.rules.ts`)                                                                           |
| `allowance/limits/limit.repository.ts`          | `LimitRepository`: reads and writes the limit and limit change tables, and reads each elapsed limit's newest window.                                                                                   | Adding settled money to a window (`allowance/meters/meter-movement.repository.ts`)                                                                       |
| `allowance/limits/limit.rules.ts`               | Decides whether a limit change is a replay, refused or new (USG-4, USG-61, USG-67), what each limit counts at one time (USG-5, USG-6) and whether allocations fit them all (USG-10, USG-118, USG-119). | How the meters move when money does (`allowance/meters/meter-movement.repository.ts`), or why a payer is refused (`allowance/accounts/account.rules.ts`) |
| `allowance/limits/limit.schema.ts`              | Declares the inputs that set and retire a limit (USG-85).                                                                                                                                              | The bound on how many limits are active (`allowance/limits/limit.rules.ts`), or the elapsed duration bounds (`allowance/limits/limit-input.rules.ts`)    |
| `allowance/limits/limit.service.ts`             | `LimitService`: sets, retires and reactivates limits with a change record, counts the active limits at a moment and checks that allocations fit them.                                                  | Opening an operation or asking about the freeze (`spending/operations/operation.service.ts`)                                                             |
| `allowance/meters/meter.repository.ts`          | `MeterRepository`: reads the meters of a payer's scopes, and their settled sums per calendar period (USG-5)                                                                                            | Changing a meter (`allowance/meters/meter-movement.repository.ts`)                                                                                       |
| `allowance/meters/meter-movement.repository.ts` | `MeterMovementRepository`: the only writer of money on meters, meter days and elapsed windows, by the difference between an allocation's two positions (USG-38, USG-242)                               | Changing an allocation (`spending/operations/allocation.repository.ts`)                                                                                  |
| `allowance/meters/meter.rules.ts`               | Decides which five scopes a route belongs to (USG-62), how scope, route and meter keys are spelled, and what an allocation, new or changed, holds and has settled in the meters.                       | Whether a total fits a limit (`allowance/limits/limit.rules.ts`)                                                                                         |
| `allowance/meters/scope.schema.ts`              | Declares the input of a route part and of a scope, whose item names its source and provider (USG-84).                                                                                                  | Which scopes a route belongs to (`allowance/meters/meter.rules.ts`)                                                                                      |
| `spending/operations/operation-input.mapper.ts` | Parsed allocations in route order with the cap they sum to (USG-66).                                                                                                                                   | Which allocations are accepted (`spending/operations/operation.schema.ts`)                                                                               |
| `spending/operations/allocation.repository.ts`  | `AllocationRepository`: writes, locks and changes an operation's allocations, moving the meters with every change of their money (USG-9, USG-199, USG-242).                                            | The arithmetic on the meters themselves (`allowance/meters/meter-movement.repository.ts`)                                                                |
| `spending/operations/operation.repository.ts`   | `OperationRepository`: reads and writes operations, records the windows an operation joins (USG-64), counts its attempts, and releases and reads the states of its attempts at closure and delivery.   | Allocations and their money (`spending/operations/allocation.repository.ts`)                                                                             |
| `spending/operations/operation.rules.ts`        | Decides replay (USG-11), windows joined (USG-64), binding, closing, deliverability and whether an operation may still spend. Declares `Decided`, an answer and whether to write, for all of spending.  | Whether an amount fits a limit (`allowance/limits/limit.rules.ts`)                                                                                       |
| `spending/operations/operation.schema.ts`       | Declares the inputs to check headroom, open, bind, close and ask deliverability; bounds their allocations (USG-267).                                                                                   | Comparing a request with the stored operation (`spending/operations/operation.rules.ts`)                                                                 |
| `spending/operations/operation.service.ts`      | `OperationService`: checks headroom, opens an operation against the payer and the limits, binds it, closes it and says whether its result may be delivered (USG-12, USG-14, USG-33, USG-58).           | Reserving one provider call (`spending/attempts/attempt.service.ts`)                                                                                     |
| `spending/attempts/attempt.repository.ts`       | `AttemptRepository`: reads an attempt and writes its reservation, authorization and release.                                                                                                           | Writing a cost (`spending/settlement/settlement.repository.ts`); the count of attempts on the operation (`spending/operations/operation.repository.ts`)  |
| `spending/attempts/attempt.rules.ts`            | Decides replay and verification of a reservation (USG-18, USG-57), whether the amount fits the allocation (USG-16, USG-17), authorization and release (USG-19 to USG-21) and clearance (USG-56).       | Why a payer is refused (`allowance/accounts/account.rules.ts`)                                                                                           |
| `spending/attempts/attempt.schema.ts`           | Declares the inputs to reserve, authorize, release and ask clearance.                                                                                                                                  | Cost and effect identity inputs (`spending/settlement/settlement.schema.ts`)                                                                             |
| `spending/attempts/attempt.service.ts`          | `AttemptService`: reserves an amount for one call, authorizes it once, releases it and reports whether it is clear (USG-16, USG-19, USG-21, USG-56).                                                   | What the call cost (`spending/settlement/settlement.service.ts`)                                                                                         |
| `spending/settlement/settlement.repository.ts`  | `SettlementRepository`: writes an attempt's cost, effect identity and next read time, appends settlement records (USG-39, USG-40) and finds the reads that are due (USG-73).                           | Moving allocation or meter money (`spending/operations/operation.repository.ts`)                                                                         |
| `spending/settlement/settlement.rules.ts`       | Decides what a reported effect identity, cost or correction does to an attempt and which warnings it carries (USG-22, USG-24 to USG-28, USG-68, USG-74, USG-279).                                      | When an estimate is read again (`spending/settlement/reconciliation.rules.ts`)                                                                           |
| `spending/settlement/reconciliation.rules.ts`   | Decides when the provider's record of an estimated attempt is read again, or that the estimate stands (USG-75).                                                                                        | Calling a provider or reading its record (the consumer of Usage)                                                                                         |
| `spending/settlement/settlement.schema.ts`      | Declares the inputs to record an effect, settle, claim due reads, correct and postpone, with the bounds of a cost, measurements and a claim (USG-47, USG-73, USG-173, USG-266).                        | Turning a cost into micro-USD (`spending/settlement/settlement.rules.ts`)                                                                                |
| `spending/settlement/settlement.service.ts`     | `SettlementService`: records the effect identity, settles and corrects a cost and moves its allocation, claims due reads and postpones them (USG-22, USG-24, USG-73 to USG-75).                        | Permission to send a call (`spending/attempts/attempt.service.ts`)                                                                                       |
| `reports/usage-report.repository.ts`            | `UsageReportRepository`: the selects behind the reads of one operation, scope spending and the account list, including provisional money. It writes and locks nothing.                                 | Reads that feed a change, with their row locks (`spending/operations/operation.repository.ts`, `spending/attempts/attempt.repository.ts`)                |
| `reports/usage-report.rules.ts`                 | Works out an operation's totals from its allocations (USG-35) and an account's totals by mode from the summed rows (USG-36, USG-71), and puts routes in their order.                                   | What a limit counts (`allowance/limits/limit.rules.ts`)                                                                                                  |
| `reports/usage-report.mapper.ts`                | Turns a stored attempt and counted limits into the shapes the reads return, limits in a stable order.                                                                                                  | Summing an operation's totals (`reports/usage-report.rules.ts`)                                                                                          |
| `reports/usage-report.schema.ts`                | Declares the input of one page of an account's scope spending (USG-65).                                                                                                                                | Inputs that change anything (the owning feature's `*.schema.ts`)                                                                                         |
| `reports/usage-report.service.ts`               | `UsageReportService`: reads one operation, the account list, an account's limits and scope spending, and the platform's limits and freeze (USG-35, USG-36, USG-65, USG-71, USG-213).                   | Any decision to spend or any write (the other services)                                                                                                  |
| `reports/usage-report.types.ts`                 | Declares the shapes the reads return: listed account, limit usage, account usage, scope spending, attempt, allocation and operation views.                                                             | The freeze as it is stored and answered (`allowance/accounts/account.rules.ts`)                                                                          |
| `testing/index.ts`                              | The `testing` entry: exports `fakeUsage`, its seed types and `createSeedingServices` (USG-60).                                                                                                         | Any part of the fake a consumer does not name: its ledger, gate or told answers (their own files)                                                        |
| `testing/fake-usage.module.ts`                  | `fakeUsage`: builds the fake services over one ledger, offers told answers, freeze, calls and operation reads to a test, and fails a test whose told answer was never asked for (USG-72, USG-238).     | What any one operation answers (the `fake-*.service.ts` files)                                                                                           |
| `testing/fake-gate.service.ts`                  | `FakeGateService`: passes every faked call through one place that records it, answers as told or from the ledger, and requires the finance lock.                                                       | Storing what was told and asked (`testing/told-answers.state.ts`)                                                                                        |
| `testing/fake-transaction.service.ts`           | `FakeTransactionService`: runs fake finance transactions one at a time and restores the ledger unless one commits.                                                                                     | Deciding what a database failure answers (`transaction/database-failure.rules.ts`)                                                                       |
| `testing/fake-account.service.ts`               | `FakeAccountService`: `lockPayer` over the ledger in memory.                                                                                                                                           | Freezing (`setFrozen` in `testing/fake-usage.module.ts`)                                                                                                 |
| `testing/fake-operation.service.ts`             | `FakeOperationService`: open, bind, close and deliverability over the ledger, decided by the real rules.                                                                                               | Limits, which the fake does not have (a test tells `openOperation` to refuse)                                                                            |
| `testing/fake-attempt.service.ts`               | `FakeAttemptService`: reserve, authorize, release and clearance over the ledger, decided by the real rules.                                                                                            | Settling a cost (`testing/fake-settlement.service.ts`)                                                                                                   |
| `testing/fake-settlement.service.ts`            | `FakeSettlementService`: effect, settle, claim, correct and postpone over the ledger, decided by the real rules.                                                                                       | Its own version of a settlement decision (`spending/settlement/settlement.rules.ts`)                                                                     |
| `testing/fake-report.service.ts`                | `FakeReportService`: `findOperation` over the ledger.                                                                                                                                                  | Building the operation view (`testing/fake-ledger.mapper.ts`)                                                                                            |
| `testing/fake-ledger.state.ts`                  | `FakeLedgerState`: the current ledger, clock and id source one fake shares, and the `Rules` shape its services implement.                                                                              | Told answers and recorded calls (`testing/told-answers.state.ts`)                                                                                        |
| `testing/fake-ledger.mapper.ts`                 | Turns seeds into the ledger's records with their defaults, and a record into the view `findOperation` answers, totals included. Declares those records and seeds.                                      | Changing a record already in the ledger (the fake service of that change)                                                                                |
| `testing/told-answers.state.ts`                 | `ToldAnswers`: what a test told the fake to answer and what it was asked, with the types of each call's input and answer.                                                                              | Ledger data (`testing/fake-ledger.state.ts`)                                                                                                             |

## Owned data

The columns are in [the table declarations](src/db/tables/index.ts); the migrations are in [`tools/db-migrations`](../../../tools/db-migrations/README.md).

| Data                                                          | Kept until          | Erased by | Statements               |
| ------------------------------------------------------------- | ------------------- | --------- | ------------------------ |
| `usage_account`                                               | It is never deleted | Nothing   | USG-37, USG-39           |
| `usage_freeze_change`                                         | It is never deleted | Nothing   | USG-39, USG-190, USG-244 |
| `usage_limit`                                                 | It is never deleted | Nothing   | USG-39, USG-85, USG-245  |
| `usage_limit_change`                                          | It is never deleted | Nothing   | USG-39, USG-86, USG-244  |
| `usage_limit_window`                                          | It is never deleted | Nothing   | USG-39, USG-105, USG-241 |
| `usage_operation`                                             | It is never deleted | Nothing   | USG-37, USG-39, USG-246  |
| `usage_operation_window`                                      | It is never deleted | Nothing   | USG-39, USG-106, USG-244 |
| `usage_allocation`                                            | It is never deleted | Nothing   | USG-39, USG-66, USG-243  |
| `usage_attempt`                                               | It is never deleted | Nothing   | USG-37, USG-39, USG-246  |
| `usage_settlement`                                            | It is never deleted | Nothing   | USG-39, USG-40, USG-244  |
| `usage_meter`                                                 | It is never deleted | Nothing   | USG-38, USG-39, USG-241  |
| `usage_meter_day`                                             | It is never deleted | Nothing   | USG-38, USG-39, USG-241  |
| The schema `usage_archive`: the records of the earlier ledger | It is never deleted | Nothing   | USG-39                   |

- **USG-240** Usage is the authority for accounts, limits and their change records, freeze change records, operations, attempts and settlement records. (inspection) (for USG-P12)
- **USG-37** An account is identified by its user, one per user; an operation by its task key; an attempt by its operation and attempt key. (for USG-P2)
- **USG-241** Usage keeps, per mode, payer and scope, the settled and held money of every scope a route has touched, the settled money per calendar day, and the settled money of each elapsed window.
  Without it, every opening would have to add up all past spending. (for USG-P11)
- **USG-38** The totals of USG-241 always equal the totals computed from the operations, allocations, attempts and recorded window attributions. (for USG-P4)
- **USG-242** Each total of USG-241 changes in the same transaction as the operation, allocation or attempt that moves it. (for USG-P4)
- **USG-66** Every operation that is opened has allocations whose maximum amounts sum to its cap. (for USG-P1)
- **USG-243** An operation without an allocation is closed, has no attempts, and holds and settled nothing. (no reason found)
- **USG-39** Nothing in Usage expires or is deleted. (for USG-P10)
- **USG-244** Limit changes, freeze changes, window attributions and settlement records are only ever added, and none is rewritten: a correction is a new record (USG-176), and an attempt shows its current cost. (for USG-P10)
- **USG-245** A limit's identity is never reused for another limit. (inspection) (for USG-P10)
- **USG-246** When what the money was spent on is erased, or its user loses access, the records of the spending stay ([liabilities survive](../../../docs/system/financial-integrity.md#invariants)). (inspection) (for USG-P10)
- **USG-247** The database role of the applications can delete nothing of Usage and can rewrite no record of USG-244 ([threat model](../../../docs/architecture/threat-model.md)). (for USG-P10)
- **USG-248** The database role of the applications can neither write a limit or a limit change nor record a freeze ([AD-59](../../domain/admin/REQUIREMENTS.md#local-setup)). (for USG-P6)
- **USG-40** A settlement record holds only the provider's identity for the effect, the cost and its basis, the measurements, the price list, who reported it and when, never a prompt, a provider payload or a credential. (for USG-P10)
- **USG-249** The settlement records that moved money are numbered from 1 in their attempt: the charge, then its correction.
  Without it, a charge or its correction could be recorded twice. (for USG-P2)
- **USG-250** Each numbered settlement record holds the micro-USD it added or took back, and those of an attempt add up to its cost. (for USG-P9)
- **USG-251** A settlement record without a number is a report that moved no money. (inspection) (no reason found)
- **USG-252** An attempt reads as settled by whoever reported its charge. (no reason found)

## Invariants

- **USG-41** Money is exact: a cost is kept as the provider's exact decimal USD, never floating point and never clipped. (for USG-P4)
- **USG-253** Totals are whole micro-USD, with each attempt's cost rounded up on its own. (for USG-P4)
- **USG-42** While an operation is open, its settled total plus what it holds equals its cap, unless an overrun exceeded it. (for USG-P1)
- **USG-43** Concurrent openings, however they interleave, never let what any limit counts, of any scope or window, exceed it. (for USG-P1)
- **USG-254** Concurrent settlements never book one charge identity twice. (for USG-P2)
- **USG-44** Every Usage change runs inside `financeTransaction`, which serializes Usage's changes.
  Without it, two openings could both be given the same room. (for USG-P1)
- **USG-255** Usage's lock is the first in the [lock order across units](../../../docs/system/data-integrity.md#invariants). (inspection)
  Without it, two packages could wait for each other forever. (for USG-P11)
- **USG-256** If a commit is not acknowledged, `financeTransaction` answers `commit_unknown` instead of guessing. (for USG-P11)
- **USG-257** If the database fails before the body has finished, `financeTransaction` refuses with `transaction_failed`, also when a lock timeout inside the body is the failure; only a lock timeout while it waits for Usage's own lock is `busy` (USG-48). (for USG-P11)
- **USG-258** A database failure is an error for which [db](../../foundation/db/REQUIREMENTS.md#errors) reports the server's `sqlstate` (DB-80).
  Without it, a defect in the caller's own code could be answered as a database failure. (for USG-P11)
- **USG-260** If any other error is thrown, it propagates unchanged. (for USG-P11)
- **USG-272** If a change names an operation that does not exist, it refuses with `operation_missing`; `readDeliverability` answers as USG-208 says. (for USG-P11)
- **USG-273** If a change names an attempt that does not exist, it refuses with `attempt_missing`; `readAttemptClearance` answers as USG-204 says. (for USG-P11)
- **USG-274** If the database fails in a read outside `financeTransaction`, the database's own error reaches the caller. (for USG-P11)
- **USG-261** Every change is idempotent by its keys, so a caller retries after a database failure or `commit_unknown`. (for USG-P2)
- **USG-45** Usage applies no rule that depends on a particular source, provider or item. (inspection) (for USG-P12)
- **USG-262** Usage makes no provider call. (inspection)
  Without it, all spending would wait for a supplier while the lock is held. (for USG-P11)

## Bounds

- **USG-46** **Limit:** a key, source, provider, item, purpose, id of what the work is for, charge identity, user or execution reference has 1 to 256 UTF-8 bytes without a NUL character, which PostgreSQL cannot store. (for USG-P11)
- **USG-277** **Limit:** the id of an account or an operation is a UUID. (for USG-P11)
- **USG-263** **Limit:** the operator of a limit change or a freeze change has 1 to 256 UTF-8 bytes and its reason 1 to 1,024. (for USG-P11)
- **USG-264** **Limit:** an operation allows 1 to 1,000 attempts. (for USG-P11)
- **USG-265** **Limit:** amounts and caps are whole micro-USD from 0 to 2⁶³ − 1, and a cap is at least 1. (for USG-P4)
- **USG-47** **Limit:** a settlement carries at most 20 measurements. (for USG-P11)
- **USG-266** **Limit:** the text of a cost has at most 64 characters. (for USG-P11)
- **USG-276** **Limit:** a cost has at most 32 digits before its exponent, and an exponent from −18 to 18. (for USG-P11)
- **USG-267** **Limit:** an operation has 1 to 8 allocations. (for USG-P11)
- **USG-268** **Limit:** the duration of an elapsed window is 60 to 527,040 minutes. (no reason found)
- **USG-269** If a call is outside a limit of USG-46, USG-47, USG-263 to USG-268, USG-276, USG-277, it refuses with `invalid_input` and writes nothing. (for USG-P11)
- **USG-279** **Limit:** a correction takes at most 1000000000000000 micro-USD, one billion US dollars; a larger one refuses with `invalid_input`, writes nothing and leaves the estimate.
  [MOD-178](../../ai/models/REQUIREMENTS.md#bounds) bounds which reply cost is believed; this one guards the totals, whoever calls.
  Without it, one wrong figure could stop every later booking. (for USG-P4)
- **USG-271** If a source, provider or item of a scope or an allocation holds the character U+001F, which separates the parts of a stored scope, the call refuses with `invalid_input`.
  Without it, two different scopes could be stored as one. (for USG-P4)
- **USG-67** **Limit:** at most 32 limits are active per mode for the platform and 32 per mode for each account; setting or reactivating one more refuses with `limit_bound` and writes nothing. (for USG-P11)
- **USG-48** **Limit:** `financeTransaction` waits at most 1 s for Usage's lock, then refuses with `busy`. (for USG-P11)
- **USG-270** **Limit:** opening, reserving, authorizing, settling and closing read and write a number of rows found by key that is bounded by the bounds on limits and allocations (USG-67, USG-267), whatever the number of past operations. (analysis) (for USG-P11)
- **USG-280** **Limit:** a page of accounts is read with the same number of queries whatever number of accounts it shows.
  Without it, a full page waits for one more round trip per account. (for USG-P11)
- **USG-49** **Objective:** the duration of opening, reserving, authorizing, settling and closing does not grow with history: p95 is at most 100 ms at 1,000,000 past operations and 20 changes per second. (analysis) (for USG-P11)

| Policy value                                 | Value                     | Serves                 |
| -------------------------------------------- | ------------------------- | ---------------------- |
| `MAX_MEASUREMENTS`                           | 20                        | USG-47                 |
| `LOCK_WAIT`                                  | 1 s                       | USG-48                 |
| `MAX_ACTIVE_LIMITS`                          | 32                        | USG-67                 |
| `MAX_ALLOCATIONS`                            | 8                         | USG-267                |
| `MAX_ATTEMPTS`                               | 1,000                     | USG-264                |
| `MIN_ELAPSED_MINUTES`, `MAX_ELAPSED_MINUTES` | 60, 527,040               | USG-268                |
| `MAX_BIGINT`                                 | 9,223,372,036,854,775,807 | USG-265                |
| `MAX_CORRECTION_MICROUSD`                    | 1,000,000,000,000,000     | USG-279                |
| `MAX_PAGE`                                   | 100                       | USG-65, USG-71, USG-73 |
| `MAX_CLAIM_SECONDS`                          | 3,600                     | USG-173                |
| `READ_FOR_MS`                                | 24 hours                  | USG-75, USG-186        |
| `PLATFORM_TIME_ZONE`                         | `Europe/Vilnius`          | USG-5                  |

## Best effort

None: every change is recorded or refused, every read answers from committed records, and an estimate that no figure corrects stays marked as one.

## Concerns

| Concern                   | Answer                                                                                                                                   |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Authorization             | USG-15, USG-247, USG-248; who may act for an account or as an operator is decided before Usage is called ([not required](#not-required)) |
| Untrusted input           | USG-84, USG-91, USG-269, USG-271, USG-279                                                                                                |
| Secrets and personal data | USG-40                                                                                                                                   |
| Concurrent calls          | USG-43, USG-44, USG-105, USG-139, USG-173, USG-198, USG-254                                                                              |
| Repetition and retry      | USG-11, USG-18, USG-27, USG-88, USG-125, USG-139, USG-183, USG-192, USG-201, USG-261                                                     |
| A dependency fails        | USG-48, USG-256, USG-257, USG-274                                                                                                        |
| Atomicity                 | USG-9, USG-120, USG-136, USG-242                                                                                                         |
| Retention and erasure     | USG-39, USG-244, USG-246, USG-247                                                                                                        |
| Telemetry                 | USG-149: Usage logs nothing, and the caller that receives a warning reports it                                                           |
| Paid or external calls    | USG-19, USG-139, USG-140, USG-145, USG-262                                                                                               |

## Not required

- A limit of its own on a whole change: the transaction limit of [db](../../foundation/db/REQUIREMENTS.md) (DB-76) bounds it.
- Working out what a call will cost: the caller's quote, from the route's price ([Models](../../ai/models/REQUIREMENTS.md)). Usage holds and books the amounts it is given.
- Limits below the account, for one piece of what its money is spent on: spending belongs to the account ([who pays](../../../docs/system/financial-integrity.md#required-behavior)).
- Sliding windows, which count the spending of the last fixed interval at every instant: deferred by the owner for their cost. Elapsed windows start at first use instead.
- Deciding who may read or change an account or a limit: [Admin](../../domain/admin/README.md) for operators, the [domain](../../../docs/system/identity-and-access.md#authorization) for the person whose account it is.
- Payments, invoices, refunds and renewing allowances: [Billing](../billing/README.md) and [Pricing](../pricing/README.md). A cost is never refunded.
- Pausing a task when its account runs out and continuing when it is topped up: the [continuation design](https://github.com/DenisSkulovic/offscreen-rpg/issues/173).
- Reading a provider's record of an estimated call: [model execution](../../ai/model-execution/REQUIREMENTS.md) reads it and calls `correctAttempt` or `postponeReconciliation`. Usage keeps which estimates are due and applies the reported cost.
- Keeping paid work stopped after a restore that lost records, until they are compared with the suppliers': the [PostgreSQL platform](../../../infra/kubernetes/platform/postgres/REQUIREMENTS.md#backup-and-restore) (PG-22).
- Database roles and grants for production: not selected ([financial integrity](../../../docs/system/financial-integrity.md#not-required)).

## Open questions

- **Defect:** nothing here is ever deleted, also after a person deletes their account. Target: [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted): the records of what operators limited or froze go after 5 years, or later where the law requires it. Decides: the period is settled; the tech lead, how, and whether the record of what an account spent on models is a record of payments and goes with them. Waits: USG-39, USG-P10.
- **Needs clarification:** who will ask whether money would be available without starting anything? `checkHeadroom` answers it and nothing in production calls it. Decides: the owner. Waits: USG-12, USG-124.
- **Needs clarification:** who will read Usage without paying or administering? The root entry was made for that and nothing in production imports it. Decides: the owner. Waits: USG-52, USG-228.
- **Needs clarification:** who reads the price list, the reports that moved no money, and who booked a charge? They are recorded, and nobody outside Usage was found to use them. Decides: the owner. Waits: USG-153, USG-251, USG-252.
- **Needs clarification:** may the rule for operations without an allocation go? It appears to describe only records carried over from the earlier ledger. Decides: the tech lead. Waits: USG-243.
- **Needs clarification:** what sets the shortest and longest recurring period, and why is a wrong page size of the account list moved into range when the other reads refuse one? Decides: the tech lead. Waits: USG-268, USG-275.
- **Needs clarification:** where does a person lower their own limit? The [product](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much) promises it, no unit provides it, and USG-248 lets only operators write limits. Decides: the owner. Waits: USG-P6.
- **Needs clarification:** where does an operator set limits per kind, supplier, model or period, set a live platform ceiling, or remove a limit? Usage offers all of it; Admin sets only the lifetime allowance, and local scripts set the platform's scripted limits. Decides: the owner. Waits: USG-P6.
- **Needs clarification:** may a removed recurring limit be replaced by one of another length, which starts afresh? The length is part of its identity (USG-85), so a used-up allowance is given again early. Decides: the owner. Waits: USG-P6.
- **Needs clarification:** is one charge that two attempts report booked once or twice? The [system](../../../docs/system/financial-integrity.md#invariants) counts each charge once; USG-161 books the second in full, with a warning. Decides: the owner. Waits: USG-P2.
- **Needs clarification:** what does a caller learn when the connection is lost inside a change? USG-258 needs the server's SQLSTATE, so a connection that just ends is thrown as any other error. A transaction cut between two statements by the transaction limit ([db](../../foundation/db/REQUIREMENTS.md), DB-76) gives such an error: Usage throws it raw, Admin answers `outcome_unknown` although nothing was saved, and Story Play answers an unexpected error. db tells the kinds apart (DB-80). Decides: the tech lead. Waits: USG-257, USG-258.
- **Needs clarification:** may one limit cover a model that two suppliers sell? The [product](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much) says "on one model"; USG-84 needs its supplier too. Decides: the owner. Waits: USG-84.
- **Needs clarification:** may the first booking of a cost stay without a bound here? `settleAttempt` on an authorized attempt books any storable amount. No live path reaches it today: text is bounded ([MOD-178](../../ai/models/REQUIREMENTS.md#bounds)) and live images state no exact cost. The first image supplier that states one makes it real. Recommended: one bound in Usage for every cost, added with that supplier. Decides: the owner. Waits: USG-22, USG-279.
- **Needs clarification:** does one person's story hold up everybody else's spending? Every change of money takes one lock for the whole platform, before anything else in its transaction, and Story Play then does the rest of its work under it: a start creates the whole story, a publication saves the passage and its documents. Whoever waits longer than a second is refused as busy. This was read from the code and not measured. Recommended: measure it first, then compare doing the other work before the lock with one lock for each account. Decides: the tech lead. Waits: USG-44, USG-48, USG-49, USG-63, USG-255 ([#174](https://github.com/DenisSkulovic/offscreen-rpg/issues/174)).
- **Defect:** remains of the ledger before the present one are kept, though nothing reads them: the schema `usage_archive`, the tables, types and statements that allow for its records, and the tests of its conversion. The owner agreed to delete them, provided that no database holds the records of real customers; [liabilities survive](../../../docs/system/financial-integrity.md) has to allow it first. Decides: the tech lead, when. Waits: USG-243, USG-251, USG-252 ([#228](https://github.com/DenisSkulovic/offscreen-rpg/issues/228)).
