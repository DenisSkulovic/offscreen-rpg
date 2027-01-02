# packages/commerce/usage requirements

- **ID prefix:** `USG`
- **Kind:** server package
- **Owns:** paying accounts, spending limits and their windows, the meters of spending by payer and scope, the pre-authorization of provider spending (holding a task's cap, reserving and authorizing each provider call, settling its exact cost, correcting an estimated one, releasing the rest), the expense ledger, the reads over them, and the operator's freeze of spending.
- **Does not own:** what a call will cost (the caller's quote, from the route's price in [Models](../../ai/models/REQUIREMENTS.md)), who may act on a story or an account (the [domain](../../../docs/system/identity-and-access.md#authorization) and [Admin](../../domain/admin/README.md)), payments and invoices ([Billing](../billing/README.md)), the spending guarantees across packages ([financial integrity](../../../docs/system/financial-integrity.md)).

## Purpose

Usage is the one authority over money spent on external providers: it answers whether a task may spend and how much, decides it before anything is sent from what every limit has spent, and records what each provider call cost, as the provider's own figure or as an estimate marked as one until that figure corrects it.
An operator may freeze spending for one account or for the platform.
It is source-agnostic: language-model generation, image generation and any other paid provider call use the same contract unchanged.
Consumers: `@offscreen/story-play` (funded story work), `@offscreen/model-execution` (each model call, and the reconciling of estimates), `@offscreen/image-jobs` (each image job), `@offscreen/admin` (the operator's account reads, limits and freezes), the provisioning scripts in `infra/development/` and the end-to-end support of `apps/web` (`./administration`, as a built file), the measurement `infra/development/load/money.ts` (`./administration` and `./composition`, as built files), `tools/db-migrations` (`./db`), and the evaluation command `tools/storyteller-evaluation` (`./administration`: the allowance of a trial's person, in a database that it made itself and removes). The root entry has no consumer yet.

## Promises

- **USG-P1** **Never far beyond a limit.** No paid work starts once a limit of the account or a ceiling of the platform is spent, and an account has a bounded number of operations at once, so how far spending can pass a limit is bounded, however many requests arrive at once.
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
- **USG-P9** **Spending can be explained.** An operator sees what an account may spend, has spent, without what running work holds, by kind, supplier and model, how much of it may still change, and whether spending is frozen; the packages that spend see what each of their calls cost and used.
  For: [reading spending](../../../docs/product/experience/operator-accounts-and-spending.md#reading-spending), [finding an account](../../../docs/product/experience/operator-accounts-and-spending.md#finding-an-account), [Admin](../../domain/admin/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md).
- **USG-P10** **The record lasts and holds nothing private.** What was spent, limited or frozen is never lost or rewritten, also when what it was spent on is erased, and the record of a cost never contains what was sent or answered.
  For: [liabilities survive](../../../docs/system/financial-integrity.md#invariants), [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- **USG-P11** **A caller always learns what happened.** Every change ends as done, refused for a stated reason with nothing changed, or unknown and safe to ask again, and it never waits long for others or slows down as history grows.
  For: [refusals and recovery](../../../docs/system/financial-integrity.md#required-behavior), [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants).
- **USG-P12** **One ledger for every kind of paid work.** Any package can pay for any provider's calls through the same small interface, and test itself against Usage without a database.
  For: [Usage is the sole authority over provider expense](../../../docs/system/financial-integrity.md#purpose), [Model Execution](../../ai/model-execution/REQUIREMENTS.md), [Image Jobs](../../ai/image-jobs/REQUIREMENTS.md), [Story Play](../../domain/story-play/REQUIREMENTS.md).

## Interface

### Offers

| Name                                                                                                                                                    | Kind                | Statements                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ---------------------------------------------------------- |
| `./composition`: `createUsageServices`                                                                                                                  | function            | USG-54, USG-230                                            |
| `./administration`: `createAdministrationServices`                                                                                                      | function            | USG-53, USG-229                                            |
| `createUsageReadServices`                                                                                                                               | function            | USG-52, USG-228                                            |
| `finance.financeTransaction` | method | USG-44, USG-256 to USG-258, USG-260, USG-301 to USG-307, USG-313, USG-319, USG-321 |
| `accounts`: `lockPayer`, `createAccount`                                                                                                                | methods             | USG-1, USG-2, USG-76, USG-78                               |
| `accounts.setFreeze`                                                                                                                                    | method              | USG-69, USG-190 to USG-194                                 |
| `limits`: `setLimit`, `retireLimit`                                                                                                                     | methods             | USG-4, USG-61, USG-87 to USG-91, USG-93                    |
| `operations`: `openOperation`, `checkOpening`                                                                                                           | methods             | USG-10, USG-11, USG-13, USG-113, USG-124, USG-291, USG-294 |
| `operations`: `bindExecution`, `closeOperation`, `readDeliverability`                                                                                   | methods             | USG-14, USG-15, USG-33, USG-58, USG-127, USG-199           |
| `attempts`: `reserveAttempt`, `authorizeAttempt`, `releaseAttempt`, `readAttemptClearance`                                                              | methods             | USG-16 to USG-21, USG-56, USG-57                           |
| `settlement`: `recordEffect`, `settleAttempt`                                                                                                           | methods             | USG-22, USG-24 to USG-29                                   |
| `settlement`: `claimReconciliations`, `correctAttempt`, `postponeReconciliation`                                                                        | methods             | USG-73 to USG-75                                           |
| `reports.findOperation`                                                                                                                                 | method              | USG-35, USG-210, USG-211                                   |
| `reports`: `readAccountUsage`, `readPlatformLimits`, `findPlatformFreeze`, `findAccountFreeze`                                                          | methods             | USG-36, USG-295, USG-217, USG-220, USG-221, USG-281        |
| `reports`: `readAccountSpending`, `listUsageAccounts`                                                                                                   | methods             | USG-65, USG-71                                             |
| `Mode`, `Outcome`, `FinanceResult`, `Refusal`, `RefusalCode`, `Conflict`, `CommitUnknown`, `FinanceLock`, `NamedPayer`                                  | types               | USG-3, USG-22, USG-44, USG-256, USG-301                    |
| `OperationView`, `AttemptView`, `AttemptClearance`, `DueReconciliation`, `Settled`                                                                      | types               | USG-35, USG-56, USG-149, USG-172                           |
| `AccountFreeze`, `AccountUsage`, `AccountSpending`, `LimitUsage`, `ListedAccount`, `ScopeSpending`, `FreezeState`                                       | types               | USG-36, USG-65, USG-71, USG-220                            |
| `UsageServices`, `AdministrationServices` and the class of each service an entry returns                                                                | types               | USG-53, USG-54, USG-228 to USG-230                         |
| `OpenInput`, `CloseInput`, `DeliverabilityInput`, `ReserveInput`, `AttemptClearanceInput`, `EffectInput`, `ClaimInput`, `CorrectInput`, `PostponeInput` | types               | USG-46, USG-269                                            |
| `SetLimitInput`, `RetireLimitInput`, `SetFreezeInput`, `SpendingInput`                                                                                  | types               | USG-46, USG-263, USG-269                                   |
| `./db`: the twelve tables, `ATTEMPT_STATES`, `MODES`, `WINDOWS`                                                                                         | tables              | USG-55                                                     |
| `./testing`: `fakeUsage`, `createSeedingServices`, `createFinanceByPayersAlone`, `FakeUsage`, `FakeUsageOptions`, `SeededOperation`, `SeededAttempt`                                  | functions and types | USG-60, USG-72, USG-232, USG-320                                    |

### Errors

A refusal is the answer `refused` with its `code`; the first rows are those codes.
The rows after `reservation_mismatch` are other answers a caller tells apart.

| Error                                                    | Means                                                                               | What changed                            | Statements                                                   |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------ |
| `invalid_input`                                          | The input is outside its bounds or its parts do not go together                     | Nothing                                 | USG-84, USG-91, USG-269, USG-279                             |
| `busy`                                                   | The wait for one of Usage's locks was too long, before, in or after the body        | Nothing                                 | USG-313                                                      |
| `transaction_failed`                                     | The database failed before the commit                                               | Nothing: the transaction is rolled back | USG-257                                                      |
| `payer_missing`                                          | The user or the operation has no paying account                                     | Nothing                                 | USG-13, USG-76                                               |
| `account_missing`                                        | The account to change does not exist, or a read found no account for the user       | Nothing                                 | USG-90, USG-194, USG-218, USG-224                            |
| `frozen`                                                 | Spending is frozen for the account or the platform                                  | Nothing                                 | USG-70                                                       |
| `version_mismatch`                                       | The named version of the limit or of the freeze is not the current one              | Nothing                                 | USG-87, USG-93, USG-191                                      |
| `limit_bound`                                            | The payer already has as many active limits in the mode as it may                   | Nothing                                 | USG-67                                                       |
| `account_limit_exceeded`                                 | The account has no allowance, or one of its limits is used up                       | Nothing                                 | USG-10, USG-291                                              |
| `platform_limit_exceeded`                                | A limit of the platform is used up                                                  | Nothing                                 | USG-291                                                      |
| `too_many_open`                                          | Three operations of the account, of this mode and purpose, can still cost something | Nothing                                 | USG-287                                                      |
| `operation_missing`, `attempt_missing`                   | The operation or the attempt to change does not exist                               | Nothing                                 | USG-272, USG-273                                             |
| `operation_closed`                                       | The operation is closed                                                             | Nothing                                 | USG-135, USG-141                                             |
| `operation_expired`                                      | The operation's deadline has passed                                                 | Nothing                                 | USG-20, USG-134                                              |
| `execution_mismatch`                                     | The caller names another execution than the bound one                               | Nothing                                 | USG-15, USG-127                                              |
| `route_mismatch`                                         | The operation has no allocation for the call's route                                | Nothing                                 | USG-131                                                      |
| `envelope_exceeded`                                      | The amount does not fit the rest of its allocation                                  | Nothing                                 | USG-17                                                       |
| `attempts_exhausted`                                     | The operation has made as many attempts as it may                                   | Nothing                                 | USG-133                                                      |
| `not_authorized`                                         | The attempt is not in a state that takes a cost or an identity                      | Nothing                                 | USG-28, USG-159                                              |
| `not_settled`                                            | The attempt has no cost to correct or to read again                                 | Nothing                                 | USG-185, USG-189                                             |
| `reservation_mismatch`                                   | The expected attempt is missing, differs or is no longer reserved                   | Nothing                                 | USG-138                                                      |
| `conflict`                                               | The key, the identity or the outcome was used before with other facts               | Nothing                                 | USG-89, USG-121, USG-126, USG-137, USG-184, USG-193, USG-202 |
| `not_reserved`                                           | The attempt was authorized or released before, or may not be released               | Nothing                                 | USG-139, USG-145, USG-146                                    |
| `claimed` from `recordEffect`                            | Another attempt of the provider holds the identity                                  | Nothing                                 | USG-158                                                      |
| `blocked`, `closed`, `absent`, `pending`                 | The result may not be delivered, or the attempt is not clear                        | Nothing: a read                         | USG-203, USG-204, USG-206 to USG-208                         |
| `settled` with the warning `overrun` or `effect_claimed` | The cost is above its reservation, or the identity belongs to another attempt       | The cost is booked                      | USG-25, USG-161                                              |
| `settled` with the warning `report_ignored`              | The reported result is not this attempt's cost                                      | Nothing                                 | USG-167                                                      |
| `commit_unknown`                                         | The commit was not acknowledged                                                     | Unknown                                 | USG-256, USG-261                                             |
| The database's own error, thrown from a read             | The state could not be read                                                         | Nothing: a read                         | USG-274                                                      |
| Any other error, thrown                                  | A defect, or what the caller's own body threw                                       | Nothing: the transaction is rolled back | USG-260                                                      |

### Configuration

None: the package reads no setting; its database arrives with each call, and its bounds are policy values.

## Required behavior

### Accounts

- **USG-1** `lockPayer(userId)` returns the user's paying account, which the transaction already holds until it ends (USG-301) ([who pays](../../../docs/system/financial-integrity.md#required-behavior)). (for USG-P3)
- **USG-76** If the user has no paying account, `lockPayer` refuses with `payer_missing`. (for USG-P11)
- **USG-2** When a user has no paying account, `createAccount(userId)` creates it and returns it.
  It can then spend whatever allowance it is given (USG-10). (for USG-P6)
- **USG-78** When the user already has a paying account, `createAccount` returns that account unchanged, frozen or not. (for USG-P7, USG-P11)

### Modes

- **USG-3** Every limit, operation, attempt and total belongs to exactly one mode, `scripted` or `live` ([scripted and live spending are separate](../../../docs/system/financial-integrity.md#required-behavior)). (for USG-P4)
- **USG-81** Spending in one mode never changes a total, or what may be opened, in the other. (for USG-P4)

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
- **USG-104** A refused opening, `checkOpening`, a read and the replay of an existing operation start no window.
  Without it, a repeated request could start a period nobody used. (for USG-P4)
- **USG-105** A limit has at most one current window, and its windows never overlap. (for USG-P4)
- **USG-106** When an operation is admitted, the window of every applicable elapsed limit it was counted in is recorded with it. (for USG-P4)

### What a limit counts

- **USG-108** Attributed to a `lifetime` window is every operation; to a calendar window, those admitted in the current period; to an elapsed window, those recorded in the current one, and none while no window is current. (for USG-P1, USG-P4)
- **USG-7** An account's limits count the settled cost of every operation, as the platform's do, however it closed: delivered, failed and cancelled work counts what was spent on it, in every scope and window ([failed attempts count](../../../docs/product/policies/charges-and-spending.md#invariants)). (for USG-P4)
- **USG-111** A reservation released unsent costs nothing. (for USG-P4)
- **USG-8** Lowering, retiring or setting a limit again never refuses a reservation, authorization, settlement, release or closure of an operation already open.
  Without it, lowering a limit would strand a step in the middle. (for USG-P6)

### Opening an operation

- **USG-113** When its allocations are admitted, `openOperation` opens one operation for one task, identified by a task key, in one mode, for one paying account, and returns `opened`. (for USG-P3)
- **USG-114** An operation has its allocations, a maximum number of attempts, a deadline and an attribution: the acting user, the purpose and, optionally, a subject (`subjectId`): the caller's own id of what the work is for, to which Usage gives no meaning. (for USG-P3, USG-P9)
- **USG-317** Neighbouring releases, at once or after a step back, each read the subject (USG-114) of an operation that the other opened.
  Without it, an update would refuse a repeated opening or lose a subject. (for USG-P2, USG-P9)
- **USG-318** The migration that adds `subject_id`, and that of the release which stops reading `story_id`, each copy every subject missing there; with more than 100,000 to copy it refuses and changes nothing.
  Without it, subjects would be lost, or rows locked long. (for USG-P9, USG-P11)
- **USG-325** The migration that drops `story_id` refuses and changes nothing while an operation has a subject there and none in `subject_id`.
  Without it, that subject would be lost. (for USG-P9)
- **USG-115** An allocation is a distinct route with a maximum amount of at least 1 micro-USD. (for USG-P3)
- **USG-10** If the account's `lifetime` limit of scope everything in the operation's mode, its allowance, was never set or is retired, the allowance is zero and opening refuses with `account_limit_exceeded`. (for USG-P1)
- **USG-117** The allowance is the one limit an operation needs, in every mode: a platform limit that does not exist or is retired caps nothing. (for USG-P6)
- **USG-120** If opening is refused, nothing is written. (for USG-P11)
- **USG-11** When a task key that already has an operation is opened again with the same inputs, the allocations compared as a set, `openOperation` returns `existing` with that operation. (for USG-P2)
- **USG-121** If a task key that already has an operation is opened with any different input, `openOperation` returns `conflict`. (for USG-P2)
- **USG-122** Opening a task key again neither opens a second operation nor changes money. (for USG-P2)
- **USG-286** The answer of `checkOpening` (USG-294) is advice: it is read from committed state without Usage's lock or a row's, so near a limit it can be wrong for a moment, and only `openOperation` decides. (for USG-P11)
- **USG-124** `checkOpening` writes nothing. (for USG-P11)
- **USG-285** A consumer of funded work is given `checkOpening` among its [services](#services) (`UsageServices`), so that it can say before it begins anything that opening would be refused. (for USG-P11)
- **USG-13** If the account is missing, opening refuses with `payer_missing`. (for USG-P11)

### Spending goes on until a limit is used up

For what took the place of held amounts in admission, see [how far spending goes](../../../docs/product/policies/charges-and-spending.md#how-far-spending-goes).

- **USG-287** An account has at most three operations of one mode and one purpose that count as open (USG-288): `openOperation` refuses another with `too_many_open` and writes nothing.
  A freeze or a used-up limit is answered first.
  Without it, spending has no bound, because what runs is not yet spent. (for USG-P1)
- **USG-288** An operation counts while it is open before its deadline, and while one of its calls is authorized and unsettled, also after its closure, until one hour after the deadline.
  Without these, money in flight escapes the bound, or a dead process keeps its place for good. (for USG-P1, USG-P3)
- **USG-289** The count is taken from the operations themselves, while the transaction holds the account's row (USG-301), and no count is stored.
  Without the first, openings at once could all pass; without the second, a crash would leave a stored count wrong. (for USG-P1)
- **USG-290** Only operations of one paying account, mode and purpose count toward its three.
  A task key that already has an operation is answered (USG-11, USG-121) before anything is counted.
  Without these, pictures would stop reading, and a repeated start would be refused. (for USG-P2, USG-P3)
- **USG-291** `openOperation` opens when every limit of its mode, of the platform or the payer, in one of the five scopes of a route, has spent less than its amount.
  What the allocations ask is not compared.
  Else `account_limit_exceeded`, or `platform_limit_exceeded` when only the platform's is used up. (for USG-P1)
- **USG-292** A limit has spent the settled cost of its current window (USG-108), estimates from their booking, nothing that runs.
  It is read after the opening locked the account's row and counted its open operations, the platform's totals without a lock.
  Counted later, a step that ends in between would be neither. (for USG-P1, USG-P11)
- **USG-293** However openings and settlements interleave, a limit's spending passes its amount by less than the caps of the operations that counted (USG-288) when it was reached.
  Higher bills (USG-25), upward corrections (USG-178), lowered limits (USG-8) and late settlements of calls that no longer counted (USG-288) come on top. (for USG-P1)
- **USG-294** `checkOpening(db, userId, mode, routes, purpose)` answers as an opening of that purpose on those routes would now: `ok`, or its refusal.
  It takes no amounts. (for USG-P11)
- **USG-295** A limit is read with its scope, window and duration, its version, its current period, what it has spent and what remains.
  No amount that is held is read.
  A held amount decides nothing, so an operator would read it as money that is gone. (for USG-P9)
- **USG-296** Each scope of a page of an account's spending is returned with its settled money alone. (for USG-P9)
- **USG-297** What an account spent today is the settled money of its `live` operations admitted on the current UTC day, late corrections among it (USG-179). (for USG-P9)
- **USG-298** **Limit:** the number of rows that a page of accounts reads does not grow with the number of past operations: it is bounded by the operations of the current UTC day and those with an estimate still to be checked (USG-68).
  Without it, the list would slow down as history grows. (for USG-P11)
- **USG-299** Only a settlement and a correction change a total of USG-241; opening, reserving, releasing and closing change none, and the totals keep no held money.
  Without it, every opening and closing would change the platform's rows for a figure that decides nothing. (for USG-P4, USG-P11)
- **USG-300** Neighbouring releases, at once or after a step back, close each other's operations on the database as the newer of them leaves it.
  Without it, the database would refuse closings during an update. (for USG-P3, USG-P11)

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
- **USG-70** While the latest change of the account or of the platform says frozen, `openOperation`, `checkOpening`, a new reservation and `authorizeAttempt` refuse with `frozen` and write nothing, in every mode and for every source. (for USG-P7)
- **USG-196** While spending is frozen, no further call is authorized; one already authorized may still be sent. (for USG-P7)
- **USG-197** While spending is frozen, nothing else is refused: release, settlement, recording an effect, closure, clearance, deliverability, reads and the replay of an existing opening or reservation work as before. (for USG-P7)
- **USG-198** When a freeze is committed before an authorization, the authorization is refused. (for USG-P7)

### People who spend at once do not wait for each other

USG-305, USG-309 to USG-311, USG-315 and USG-322 are accepted and not built ([issue 630](https://github.com/DenisSkulovic/offscreen-rpg/issues/630)).
Until then Usage's one lock (USG-44) is taken before the rows of the payers, so nobody's change passes it.
The locks that replace it are built: the tests of USG-305, USG-306, USG-308, USG-309, USG-322 and USG-323 run without the one lock, which alone keeps USG-305, USG-309 and USG-322 open.

- **USG-301** `financeTransaction` is told who pays, and holds the row of each payer's account from before its body runs until it ends.
  The caller names a user, an operation, an attempt, operations that it lists, or nobody.
  Without it, once the one lock is gone, one payer's changes would cross. (for USG-P1, USG-P11)
- **USG-319** If who is named has no paying account, or does not exist, `financeTransaction` locks nobody and the body runs.
  Without it, the refusals of USG-76, USG-272 and USG-273 would have no one to give them. (for USG-P11)
- **USG-302** When a transaction has several payers, `financeTransaction` locks their rows in the order of their account ids.
  Without it, two such transactions could each wait for the other for ever. (for USG-P11)
- **USG-303** If a body asks for the payer, opens an operation or changes the money of one, and `financeTransaction` holds another payer or none, Usage throws and the transaction is rolled back.
  Without it, a caller that names the wrong payer would change money unguarded. (for USG-P1, USG-P2)
- **USG-304** Before it throws as USG-303 says, `financeTransaction` begins again, twice at most, and finds the payers anew each time.
  Without it, erasing a story could miss money that another person's start began between the reading of the payers and the story's lock. (for USG-P4)
- **USG-305** A change of one payer's money does not wait for an uncommitted transaction that changes only another payer's. (not built)
  Replaces the serialization of USG-44.
  Without it, one person's story holds up everybody else's spending. (for USG-P11)
- **USG-306** When changes of two payers run at once, in either order, none ends in a deadlock and the totals equal the records.
  Without it, a settlement could be lost to a deadlock, or a total drift from what was spent. (for USG-P4, USG-P11)
- **USG-321** `financeTransaction` adds what its body settled to the totals of USG-241 once, after the body, the platform's totals first and always in the same order, and locks nothing after them.
  Without it, two transactions that each settle calls of two routes could wait for each other for ever. (for USG-P4, USG-P11)
- **USG-307** If a body that has moved a total of USG-241 then opens an operation, Usage throws before it reads a total, and the transaction is rolled back.
  Without it, the opening would be admitted against totals that miss that money. (for USG-P1)
- **USG-308** A freeze, of an account or the platform, commits only after every authorization and freeze begun before it has ended; an authorization that begins while the freeze waits is decided after it.
  Without it, calls could be granted after the freeze, or a busy platform could put it off for ever. (for USG-P7)
- **USG-309** A change of a platform limit waits for other changes of platform limits and for no payer's transaction. (not built)
  Without the first, changes at once could pass the bound on limits; without the second, paid work holds up the operator. (for USG-P6, USG-P11)
- **USG-322** A change of an account's limit waits for other changes of that account's limits and for no payer's transaction. (not built)
  Rarely, two accounts share that lock.
  One change identity sent at once for two payers can end `transaction_failed` once.
  Without these, changes could pass the limit bound, or paid work would hold up the operator. (for USG-P6, USG-P11)
- **USG-323** Opening, and `checkOpening`, wait for no change of a limit: one statement reads every limit that applies, so each is decided by all of a change or none of it.
  Reserving and authorizing read no limit (USG-8).
  Without it, an operator's change would hold up paid work, or an opening would be decided by half a change. (for USG-P6, USG-P11)
- **USG-310** Usage keeps each total of the platform in at most 16 parts, chosen by the paying account, whose sum is the total. (not built)
  Replaces the one row for each platform total of USG-241.
  Without it, every settlement of the platform queues for one row. (for USG-P11)
- **USG-311** A part of a platform total may be below zero, and the sum of its parts is not. (not built)
  Without it, a downward correction written to another part than its charge would be refused for ever. (for USG-P4, USG-P5)
- **USG-327** Each read of a platform total adds up all its parts, whatever the sign of each.
  Without it, a release that reads would miss the money that another wrote to another part. (for USG-P1, USG-P4)
- **USG-328** Until the paying account chooses the part (USG-310), a settlement and a correction add to part 0 of each platform total alone, whatever other parts exist, and an account's total has no other part.
  Without it, a step back from a release that writes parts would book one cost once in every part. (for USG-P4)
- **USG-329** Neighbouring releases, at once or after a step back, each add to the platform's totals and read those that the other wrote, on the database as the newer of them leaves it.
  Without it, the database would refuse settlements during an update. (for USG-P3, USG-P11)
- **USG-312** While another transaction records an identity, `settleAttempt` does not wait: it books without it (`effect_claimed`), and `recordEffect` returns `claimed`, even if that one fails.
  An attempt holding it keeps it; to a settled one without it, it counts as held (USG-164, USG-167).
  Rarely, two identities share a lock and count as one.
  Waiting could deadlock. (for USG-P4, USG-P11)
- **USG-314** `claimReconciliations` passes over a due attempt that another transaction holds, and waits for none.
  Without it, two claims at once could both be given one attempt. (for USG-P5, USG-P11)
- **USG-315** While neighbouring releases run at once, or after a step back to the one before, no change of money passes a lock that the other relies on, and each reads the other's totals. (not built)
  Without it, an update would lose or double count money. (for USG-P4, USG-P11)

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
- **USG-326** Each attempt of a read operation tells when it was authorized and when it ended, settled or released, or that it was not.
  Without it, nobody could tell how long a provider call lasted, and one that was never sent could pass for one that was. (for USG-P9)
- **USG-211** The totals of a read operation are its exact settled USD, and its settled, reserved for attempts, unreserved and held micro-USD. (for USG-P9)
- **USG-212** None of these reads writes anything or takes a lock.
  Without it, an operator's look would hold up paid work. (for USG-P11)
- **USG-213** The account read, a page of an account's spending, a page of accounts and the platform's limits each show one state of the database. (for USG-P9)
- **USG-36** `readAccountUsage(userId, mode)` returns, as of one moment, the account and each active limit of the account and of the platform in that mode. (for USG-P9)
- **USG-215** A `lifetime` limit is read without a period, and so is an elapsed limit that has no current window. (for USG-P9)
- **USG-216** The remaining amount of a limit is its amount less what it has spent, so it is negative under a limit set below that. (for USG-P9)
- **USG-217** `readPlatformLimits(mode)` returns the same fields for each active platform limit alone, with no account, so that trusted provisioning can read them before any account exists. (for USG-P6)
- **USG-218** If the user has no account, `readAccountUsage` answers `account_missing`, never zeros. (for USG-P9)
- **USG-219** `readAccountUsage` returns how much of the account's settled money in that mode is provisional: the estimated costs whose provider record is still to be read (USG-68).
  An estimate that stands is not counted. (for USG-P9)
- **USG-220** `findAccountFreeze(userId)` returns the user's account and its own latest freeze change (frozen, version, operator, reason, time), or none.
  It reads no limit and no total, so a freeze can be changed while the figures cannot be read. (for USG-P7, USG-P9)
- **USG-281** If the user has no account, `findAccountFreeze` answers `account_missing`. (for USG-P9)
- **USG-221** The platform's latest freeze change comes only from `findPlatformFreeze()`. (for USG-P9)
- **USG-65** `readAccountSpending(userId, mode, after, limit)` returns one page of at most `limit` (1 to 100) of the account's scopes in that mode, in a stable order, starting after the scope `after` names. (for USG-P9)
- **USG-223** Successive pages of `readAccountSpending` return every scope once. (for USG-P9)
- **USG-224** If the user has no account, `readAccountSpending` answers `account_missing`. (for USG-P9)
- **USG-71** `listUsageAccounts(after, limit)` returns one page of at most `limit` (1 to 100) accounts in the order of what each spent today (USG-297), the most first, and accounts with the same amount in user-identifier order, strictly after the position `after` names: such an amount and a user identifier. (for USG-P9)
- **USG-283** A further page is read in the order as it stands then.
  An account whose amount did not change between two pages is on exactly one of them; one whose amount changed may be on both or on neither, and has its place again from the first page on. (for USG-P9)
- **USG-225** Each listed account shows its user identifier, its creation time, whether its latest freeze change says frozen, and what it spent today (USG-297). (for USG-P9)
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
- **USG-60** `@offscreen/usage/testing` exports at runtime exactly `createFinanceByPayersAlone`, `createSeedingServices` and `fakeUsage`. (for USG-P12)
- **USG-232** `createSeedingServices` returns `accounts` and `limits` of `@offscreen/usage/administration`, so that a consumer's integration tests can seed Usage's state without importing the operator entry. (for USG-P12)
- **USG-320** `createFinanceByPayersAlone` returns `finance` of `@offscreen/usage/composition` without Usage's one lock, which locks the rows of the named payers alone, for integration tests only.
  Without it, the deadlocks that the one lock hides would be found in the running system, on the day that it goes. (for USG-P12)
- **USG-233** Only test files import `@offscreen/usage/testing`. (inspection)
  Without it, the running system could spend on a ledger that records nothing. (for USG-P4)

### Usage in memory for consumers' tests

- **USG-72** `fakeUsage` is Usage in memory for the unit tests of its consumers: the services of `createUsageServices`, over the accounts and operations the case states. (for USG-P12)
- **USG-234** Each service of the fake answers as the real one does for opening, binding, checking an opening, reserving, authorizing, releasing, recording an effect, settling, reconciling, clearance, closure, reading and a freeze; one set of contract cases runs against both. (for USG-P12)
- **USG-235** When a transaction of the fake does not commit, it leaves nothing. (for USG-P12)
- **USG-236** A case may tell any operation of the fake what to answer: every refusal, an error, or a later answer. (for USG-P12)
- **USG-237** A case reads every call the fake received, with its input. (for USG-P12)
- **USG-238** If a case told the fake an answer nobody asked for, the case fails. (for USG-P12)
- **USG-239** The fake holds no limits: a refusal by a limit is told. (for USG-P12)

## Services

Seven, because settling a call is as large as making one, the reads change nothing and serve operators, and every change runs in the one transaction runner.
A statement no row names holds for the package as a whole; a bound that several services enforce is in the row of the one it mainly concerns.

| Service                     | Responsible for                                                                                                                                                           | Statements                                                                                                                                                                                         | May call                         | Not its job                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ----------------------------------------------- |
| `FinanceTransactionService` | The one transaction every change runs in: Usage's lock, the rows of its payers, the totals that its body moved, and what a failed transaction answers | USG-44, USG-255 to USG-258, USG-260, USG-261, USG-272 to USG-274, USG-301 to USG-307, USG-313, USG-319, USG-321, USG-328, USG-329 | none | Deciding whether money may be spent, and computing what the totals gain |
| `AccountService` | Who pays: paying accounts, the freeze of an account or the platform, and whether a payer may spend now | USG-1, USG-2, USG-69, USG-70, USG-76, USG-78, USG-190 to USG-198, USG-308 | none | Amounts and limits |
| `LimitService` | How much may be spent: setting and retiring limits, what each limit has spent at a moment, and whether something may be opened on routes | USG-3 to USG-5, USG-7, USG-8, USG-10, USG-61, USG-62, USG-67, USG-81 to USG-102, USG-108, USG-111, USG-117, USG-268, USG-291 to USG-293, USG-299, USG-309 to USG-311, USG-322, USG-327 | none | Opening operations; the freeze |
| `OperationService`          | One task's budget: opening it against the limits, binding it to an execution, closing it, and whether its result may be delivered                                         | USG-11, USG-13 to USG-15, USG-33, USG-58, USG-63, USG-64, USG-103 to USG-106, USG-113 to USG-115, USG-120 to USG-127, USG-199 to USG-202, USG-206 to USG-208, USG-286 to USG-290, USG-294, USG-300 | `AccountService`, `LimitService` | Single provider calls                           |
| `AttemptService`            | One provider call before its cost is known: reserving, authorizing and releasing it, and whether it is clear                                                              | USG-16 to USG-21, USG-56, USG-57, USG-128 to USG-146, USG-278, USG-203, USG-204                                                                                                                    | `AccountService`                 | What the call cost                              |
| `SettlementService` | What a provider call cost: the provider's identity for it, the cost, its one correction, and when an estimate is checked again | USG-22, USG-24 to USG-29, USG-68, USG-73 to USG-75, USG-147 to USG-189, USG-279, USG-312, USG-314 | none | Permission to send; reading a provider's record |
| `UsageReportService`        | Every read for people and consumers: one operation, an account's usage and spending, the account list, the platform's limits and freeze. Takes no lock and writes nothing | USG-35, USG-36, USG-65, USG-71, USG-210 to USG-227, USG-275, USG-280, USG-283, USG-295 to USG-298                                                                                                  | `LimitService`                   | Any decision to spend                           |

`LimitService` has five constructor dependencies: the locks are the fifth, because what its changes check, the number of limits and the change's identity, holds only under their own locks (USG-309, USG-322).

## Folders

`testing/` mirrors the services with one fake for each that a consumer of funded work is given.

| Folder                 | Holds                                                                                                                     | May import from                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `./`                   | The wiring                                                                                                                | every folder                                                                                                                                                           |
| `public/`              | The entries for reads, for funded work and for operators, one file each; `testing/` and `db/tables/` keep their own       | `input/`, `transaction/`, `allowance/accounts/`, `allowance/limits/`, `spending/operations/`, `spending/attempts/`, `spending/settlement/`, `reports/`, `./`           |
| `db/`                  | The table declarations and the database's time: its clock, the calendar periods around an instant, and an instant as text | none                                                                                                                                                                   |
| `money/`               | Exact decimal and micro-USD arithmetic, and the bounds of an amount                                                       | none                                                                                                                                                                   |
| `input/`               | The plain input values every call shares, with their bounds                                                               | `db/`                                                                                                                                                                  |
| `transaction/`         | The one transaction every change runs in: who pays, its locks, its answers and its refusals                               | `db/`, `input/`, `allowance/meters/`                                                                                                                                   |
| `allowance/accounts/`  | Who pays, and whether a payer is frozen                                                                                   | `db/`, `input/`, `transaction/`                                                                                                                                        |
| `allowance/limits/`    | How much may be spent                                                                                                     | `db/`, `money/`, `input/`, `transaction/`, `allowance/meters/`, `allowance/accounts/`                                                                                  |
| `allowance/meters/`    | The stored totals per payer and route scope, the only code that changes their money, and what a scope is                  | `db/`, `input/`                                                                                                                                                        |
| `spending/operations/` | One task's budget and its split by route                                                                                  | `db/`, `money/`, `input/`, `transaction/`, `allowance/meters/`, `allowance/accounts/`, `allowance/limits/`                                                             |
| `spending/attempts/`   | One provider call before its cost is known                                                                                | `db/`, `money/`, `input/`, `transaction/`, `allowance/meters/`, `allowance/accounts/`, `spending/operations/`                                                          |
| `spending/settlement/` | What a provider call cost, and checking estimates again                                                                   | `db/`, `money/`, `input/`, `transaction/`, `spending/operations/`, `spending/attempts/`                                                                                |
| `reports/`             | Every read for people and consumers                                                                                       | `db/`, `money/`, `input/`, `transaction/`, `allowance/meters/`, `allowance/accounts/`, `allowance/limits/`                                                             |
| `testing/`             | Usage in memory for consumers' unit tests, and the test entry                                                             | `money/`, `input/`, `transaction/`, `allowance/meters/`, `allowance/accounts/`, `spending/operations/`, `spending/attempts/`, `spending/settlement/`, `reports/`, `./` |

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
- **USG-241** Usage keeps, per mode, payer and scope, the settled money of every scope a cost has reached, that money per calendar day, and the settled money of each elapsed window.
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
- **USG-254** Concurrent settlements never book one charge identity twice. (for USG-P2)
- **USG-44** Every Usage change runs inside `financeTransaction`, which serializes Usage's changes.
  Without it, two openings could both be given the same room. (for USG-P1)
- **USG-255** Usage's lock, and after it the rows of the payers, are the first in the [lock order across units](../../../docs/system/data-integrity.md#invariants). (inspection)
  Without it, two packages could wait for each other forever. (for USG-P11)
- **USG-256** If a commit is not acknowledged, `financeTransaction` answers `commit_unknown` instead of guessing. (for USG-P11)
- **USG-257** If the database fails before the commit is begun, also in the totals (USG-321), `financeTransaction` refuses with `transaction_failed` and the failure's kind and server code (DB-80), never its text; only a wait over the limit of USG-313 is `busy`.
  Without the kind, a caller would repeat what fails every time. (for USG-P11)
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
- **USG-313** **Limit:** `financeTransaction` waits at most 1 s for each lock that keeps payers and operators apart, then refuses with `busy`, which names the lock, and writes nothing, also after its body.
  They are Usage's one lock, the payers' rows, the locks of USG-308, USG-309 and USG-322, and the totals.
  Without it, a caller could wait without end. (for USG-P11)
- **USG-270** **Limit:** opening, reserving, authorizing, settling and closing read and write a number of rows found by key that is bounded by the bounds on limits and allocations (USG-67, USG-267), whatever the number of past operations. (analysis)
  An opening also counts those of its mode and purpose due later than one hour ago (USG-288). (for USG-P11)
- **USG-280** **Limit:** a page of accounts is read with the same number of queries whatever number of accounts it shows.
  Without it, a full page waits for one more round trip per account. (for USG-P11)
- **USG-49** **Objective:** the duration of opening, reserving, authorizing, settling and closing does not grow with history: p95 is at most 100 ms at 1,000,000 past operations and 20 changes per second. (analysis) (for USG-P11)
- **USG-316** **Objective:** with 1 ms added to every message to the database, 24 payers at once make at least 1,250 changes of money a second. (analysis) (not built)
  Replaces the load of 20 changes a second in USG-49.
  Without it, the design load is not reachable across a network. (for USG-P11)

| Policy value                                 | Value                     | Serves                 |
| -------------------------------------------- | ------------------------- | ---------------------- |
| `MAX_MEASUREMENTS`                           | 20                        | USG-47                 |
| `LOCK_WAIT`                                  | 1 s                       | USG-313                |
| `MAX_BEGINNINGS`                             | 3                         | USG-304                |
| `MAX_ACTIVE_LIMITS`                          | 32                        | USG-67                 |
| `MAX_ALLOCATIONS`                            | 8                         | USG-267                |
| `MAX_ATTEMPTS`                               | 1,000                     | USG-264                |
| `MIN_ELAPSED_MINUTES`, `MAX_ELAPSED_MINUTES` | 60, 527,040               | USG-268                |
| `MAX_BIGINT`                                 | 9,223,372,036,854,775,807 | USG-265                |
| `MAX_CORRECTION_MICROUSD`                    | 1,000,000,000,000,000     | USG-279                |
| `MAX_OPEN_OPERATIONS`                        | 3                         | USG-287                |
| `UNSETTLED_CALL_COUNTS_FOR`                  | 1 hour                    | USG-288                |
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
| Concurrent calls | USG-44, USG-105, USG-139, USG-173, USG-198, USG-254, USG-293, USG-301 to USG-315, USG-319, USG-322, USG-323 |
| Repetition and retry      | USG-11, USG-18, USG-27, USG-88, USG-125, USG-139, USG-183, USG-192, USG-201, USG-261                                                     |
| A dependency fails        | USG-313, USG-256, USG-257, USG-274                                                                                                        |
| Atomicity                 | USG-120, USG-136, USG-242                                                                                                                |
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

- **Defect:** nothing here is ever deleted, also after a person deletes their account. Target: [when an account is deleted](../../../docs/product/policies/privacy-and-data.md#when-an-account-is-deleted): the records of what operators limited or froze go after 5 years, or later where the law requires it. Deleting an old `usage_attempt` scans all of `model_call`, which has no index on it, so the deletion adds that index. Decides: the period is settled; the tech lead, how, and whether the record of what an account spent on models is a record of payments and goes with them. Waits: USG-39, USG-P10.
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
- **Defect:** remains of the ledger before the present one are kept, though nothing reads them: the schema `usage_archive`, the tables, types and statements that allow for its records, and the tests of its conversion. The owner agreed to delete them, provided that no database holds the records of real customers; [liabilities survive](../../../docs/system/financial-integrity.md) has to allow it first. Decides: the tech lead, when. Waits: USG-243, USG-251, USG-252 ([#228](https://github.com/DenisSkulovic/offscreen-rpg/issues/228)).
