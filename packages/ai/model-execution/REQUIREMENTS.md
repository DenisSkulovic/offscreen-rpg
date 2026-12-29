# Model execution requirements

These are the component requirements of `@offscreen/model-execution`. Statement IDs use the prefix `MEX`.

**Owns:**

- one funded text call, end to end: its durable logical identity and recorded input, the per-call financial transaction sequence around one physical send, settlement from the supplier's evidence, the later correction of an estimate from the supplier's record, and the committed result; replay and recovery of that call from its records; the adapter from an agent's step request to such a call.

**Does not own:**

- admitting the task, opening its operation and choosing its allocations or route: the consumer does, for example [Story Play](../../domain/story-play/REQUIREMENTS.md);
- membership, cancellation policy and what a result means: the consumer;
- money: [Usage](../../commerce/usage/REQUIREMENTS.md);
- the provider protocol, the wire and the supplier's evidence: [Models](../models/REQUIREMENTS.md);
- the turn loop: [Agents](../agents/REQUIREMENTS.md);
- text storage and erasure: [Text Versioning](../../foundation/text-versioning/REQUIREMENTS.md);
- tool effects and workspaces.

## Purpose

Let any server-side consumer make a paid model call, or run an agent whose steps are paid model calls, under the guarantees of [financial integrity](../../../docs/system/financial-integrity.md#required-behavior), whatever the call is for. Consumers: Story Play's attempt (SP-58) and the standalone integration test that proves the mechanism without Story Play (MEX-04).

## Promises

- **MEX-P1** **Never sent twice.** However often a paid call is repeated, restarted or left without an answer, it goes to its supplier once: it is sent again only when it is proven that nothing was sent.
  For: [never charged twice](../../../docs/product/policies/charges-and-spending.md#invariants), [dispatch](../../../docs/system/financial-integrity.md#required-behavior), [unknown outcomes are read, never repeated](../../../docs/system/durability-and-recovery.md#required-behavior).
- **MEX-P2** **Nothing is sent without leave.** Before each send the money for exactly that request is held, the consumer has just said that the work may go on, and there is time left for it. What is stopped before its send costs nothing and gives its money back.
  For: [admission and dispatch](../../../docs/system/financial-integrity.md#required-behavior), [who pays and how much](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-207).
- **MEX-P3** **Every cost is recorded at once, and set right later.** What a call cost is recorded when it ends, also when its result is of no use. A cost that nobody stated is an estimate, never nothing, and the estimate for a call is replaced by the supplier's own figure once that can be read.
  For: [an unknown cost is estimated, and failed attempts count](../../../docs/product/policies/charges-and-spending.md#invariants), [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior), [unknown is never zero](../../../docs/system/financial-integrity.md#invariants).
- **MEX-P4** **Paid work is not thrown away.** The usable answer of a model call is kept together with its cost and given again when it is asked for again, and a short disturbance loses no answer that was paid for. An answer that is broken, cancelled or without a recorded cost never carries the work on.
  For: [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior), [terminal output is validated](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-58, SP-332).
- **MEX-P5** **It comes to an end, and says how.** A call ends with its result or as failed for a stated reason, and one whose outcome is not known says so. After a crash, a lost answer or a busy database it can be run again or closed from its record, so that nobody waits for ever and the money of work that may have been sent does not stay held.
  For: [admitted work survives](../../../docs/system/durability-and-recovery.md#required-behavior), [refusals and recovery](../../../docs/system/financial-integrity.md#required-behavior), [writing paused and failed states](../../../docs/product/experience/reading-and-choosing.md#states), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-110, SP-115).
- **MEX-P7** **Erasure reaches what was asked.** Once a consumer has erased what its calls were for, the texts of those calls can no longer be read, and no new call is started for it.
  For: [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [erasure is not undone](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-218).
- **MEX-P8** **Nothing private leaks.** No log, trace, failure reason or record that outlives an erasure holds a private text, a prompt or a credential.
  For: [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants).
- **MEX-P9** **A model call can be followed.** Those who may look can see what a call was asked, how it ended, what it used and cost and what was unusual about it, and a developer can watch the answer as it is written. Watching changes nothing.
  For: [Storyteller attempts are observable in development](../../../docs/system/observability-and-operability.md#telemetry), [the model work it ran](../../../docs/product/experience/operator-investigation.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-57, SP-181, SP-225, SP-227).
- **MEX-P10** **One way to pay for models.** Any server-side package can make a paid call or run an agent through the same small set of operations, whatever it is for, and brings only what is its own.
  For: [every provider call goes through the guarded path](../../../docs/system/financial-integrity.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-58), [migrations](../../../tools/db-migrations/REQUIREMENTS.md), [Worker](../../../apps/worker/REQUIREMENTS.md) (WRK-65).
- **MEX-P11** **No work without end.** Every call and every pass that corrects has a limit on its time, an unsent call is tried again only a few times, and waiting for a supplier never holds up anybody else's paid work.
  For: [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [bounded retries](../../../docs/system/durability-and-recovery.md#bounds), [a transaction contains only store work](../../../docs/system/data-integrity.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-221).

## Services

Three services, because a call, its money and the later correction of an estimate have different transactions.

| Service                     | Responsible for                                                                                      | Statements                                                                                                                                                                                        | May call            | Not its job                                  |
| --------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | -------------------------------------------- |
| `ModelCallService`          | One model call or agent step: record, send once, settle and answer, a replayed call from its records | MEX-1 to MEX-3, MEX-8, MEX-9, MEX-11 to MEX-15, MEX-17, MEX-21, MEX-53, MEX-58, MEX-60 to MEX-69, MEX-71, MEX-72, MEX-74 to MEX-77, MEX-79 to MEX-96, MEX-189, MEX-191, MEX-192, MEX-194, MEX-206 | `CallBudgetService` | Usage itself, which `CallBudgetService` asks |
| `CallBudgetService`         | A call's money: reserve, authorize, release, settle, and the closing of an open call from its record | MEX-5, MEX-6, MEX-10, MEX-16, MEX-18, MEX-20, MEX-26, MEX-54, MEX-70, MEX-73, MEX-97 to MEX-111, MEX-113 to MEX-115, MEX-190, MEX-207, MEX-210 to MEX-215                                         | none                | Sending anything                             |
| `CostReconciliationService` | Correcting estimated costs later                                                                     | MEX-55 to MEX-57, MEX-116 to MEX-120, MEX-122 to MEX-128                                                                                                                                          | none                | Open calls                                   |

MEX-22 to MEX-25, MEX-27, MEX-169, MEX-170, MEX-188, MEX-193, MEX-208 and MEX-209 hold for the package as a whole.

`ModelCallService` and `CallBudgetService` have six: the fifth is the text store (`texts`), where the first stores what a call sends and reads back what it recorded, and the second stores the result with its settlement and refuses an erased scope; the sixth is the package's log, `CallLogClient`, through which every service that logs writes (MEX-208).

## Files

| Folder            | Holds                                                                         | May import from            |
| ----------------- | ----------------------------------------------------------------------------- | -------------------------- |
| `./`              | The public surface, the wiring, and `ModelCallService` with what only it uses | every folder               |
| `db/tables/`      | The tables and the closed set they enforce                                    | none                       |
| `telemetry/`      | The instrumentation scope, the span of a resolved call and the log            | none                       |
| `record/`         | The record of a funded call and what one run of it carries                    | `db/tables/`, `telemetry/` |
| `budget/`         | A call's money in Usage and its answer from the records                       | `record/`, `telemetry/`    |
| `steps/`          | An agent's step as a call, and the call's result as the step's observation    | `record/`                  |
| `reconciliation/` | Estimates corrected from the suppliers' records                               | `telemetry/`               |

| File                                            | Its job                                                                                                                                           | Must not hold                                                                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `index.ts`                                      | The package's named exports (MEX-22)                                                                                                              | Construction, which is `model-execution.module.ts`                                                             |
| `model-execution.module.ts`                     | The `createModelExecutionServices` function that constructs and connects the services                                                             | A choice made from a value of a request: its service                                                           |
| `model-call.service.ts`                         | `ModelCallService`: a call's record, its one send and the settlement of the reply, the answer of a replayed call, and an agent step as such calls | A Usage call or a transaction with one: `budget/call-budget.service.ts`                                        |
| `charge.rules.ts`                               | What a sent call cost, from its reply (MEX-13, MEX-14)                                                                                            | A settlement without a reply: `budget/attempt-outcome.rules.ts`                                                |
| `settlement.rules.ts`                           | Whether a reply's output may be kept and what the settlement makes of the call (MEX-15)                                                           | The price of the reply: `charge.rules.ts`                                                                      |
| `early-effects.state.ts`                        | The provider ids one stream has named and their pending records                                                                                   | The record itself: `budget/call-budget.service.ts`                                                             |
| `db/tables/index.ts`                            | The `./db` entry: the table                                                                                                                       | A table declaration, which is its `*.table.ts`                                                                 |
| `db/tables/model-call.table.ts`                 | `model_call` (MEX-23)                                                                                                                             | A query: `record/model-call.repository.ts`                                                                     |
| `db/tables/timestamp.table.ts`                  | The one column shape of a time                                                                                                                    | A table                                                                                                        |
| `telemetry/telemetry.types.ts`                  | The instrumentation scope's name                                                                                                                  | Span attributes: the file that writes the span                                                                 |
| `telemetry/call-telemetry.client.ts`            | The span of a call resolved after its run ended (MEX-54)                                                                                          | The span of a running call: `record/call-trace.state.ts`                                                       |
| `telemetry/call-log.client.ts`                  | `CallLogClient`: each line this package writes to the application's logger, and the loss of one that cannot be written (MEX-208, MEX-209)         | A decision about a call: its service or rules                                                                  |
| `record/model-call.types.ts`                    | A call's input, result, row and the value one run carries                                                                                         | Step shapes of an agent turn: `steps/step.types.ts`                                                            |
| `record/model-call.errors.ts`                   | The errors a call throws (MEX-3, MEX-20)                                                                                                          | A result a call answers: `record/model-call.types.ts`                                                          |
| `record/model-call.repository.ts`               | Reads and writes of `model_call`, by text id, and its operation lock                                                                              | Opening a transaction, reading or storing a text, or deciding what a row means: the service that owns the step |
| `record/call.rules.ts`                          | Decisions about a call's keys, state, cutoff and refusals                                                                                         | Decisions about a reply's settlement: `settlement.rules.ts`                                                    |
| `record/call-trace.state.ts`                    | The span of one running call and why it is held or refused (MEX-53)                                                                               | The span of a resolved call: `telemetry/call-telemetry.client.ts`                                              |
| `budget/call-budget.service.ts`                 | `CallBudgetService`: the finance transactions of calls, each Usage step, the kept result, and the closing of an open call                         | The order of the send: `model-call.service.ts`                                                                 |
| `budget/attempt-outcome.rules.ts`               | What a settlement states without a reply: the estimate at the reservation and decimal USD                                                         | A Usage call: `budget/call-budget.service.ts`; a reply's rating: `charge.rules.ts`                             |
| `budget/settlement-repeat.rules.ts`             | Which failed settlement is tried again, how long to wait, and what an earlier try left (MEX-109, MEX-110, MEX-210 to MEX-212)                     | Waiting: `budget/settlement-repeat.state.ts`                                                                   |
| `budget/settlement-repeat.state.ts`             | The tries of one settlement: when they end, the wait before the next, and its abort (MEX-211, MEX-214)                                            | A transaction: `budget/call-budget.service.ts`                                                                 |
| `steps/step.mapper.ts`                          | An agent step request as a call input, and a call's result or stored result as an observation                                                     | Retries of a step: `model-call.service.ts`                                                                     |
| `steps/step.types.ts`                           | What a consumer fixes for the steps of one turn                                                                                                   | A single call's input: `record/model-call.types.ts`                                                            |
| `reconciliation/cost-reconciliation.service.ts` | `CostReconciliationService`: one bounded pass over the estimates due                                                                              | Closing open calls: `budget/call-budget.service.ts`                                                            |
| `reconciliation/reconciliation.types.ts`        | The pass's budget and what a supplier is (MEX-56)                                                                                                 | A supplier's client, which Models provides                                                                     |

## Required behavior

**The call and its record.** Constrained by [every side effect has a stable effect identity recorded before it happens](../../../docs/system/data-integrity.md#invariants).

- **MEX-1** `ModelCallService.runModelCall` identifies a logical call by its Usage operation and an ordinal of at least 1, which the consumer chooses.
  Running the same identity again is a replay of that call and never a new call. (for MEX-P1)
- **MEX-2** Before anything of a call is reserved or sent, its exact input text is stored in the consumer's text scope and its deadline is fixed, in one transaction under the consumer's scope lock.
  Without it, a crash could leave a call that nobody knows was sent, or what it asked. (for MEX-P1, MEX-P9)
- **MEX-60** If a call's input cannot be stored, the call is not sent.
  For an erased scope the text store reports no error but that it is erased, and a call that overlooks it would send the erased text to a supplier. (for MEX-P1, MEX-P7)
- **MEX-61** A replay keeps the stored deadline.
  Without it, a call that is run again and again would never run out of time. (for MEX-P11)
- **MEX-189** The send is given the stored deadline of its call, at which Models ends the step (MOD-56).
  Without it, a supplier that never finishes its answer would keep the call open without end. (for MEX-P11)
- **MEX-3** The first call of an operation fixes the operation's text scope.
  A call naming another scope for that operation, or a row whose scope differs from the caller's, fails with an error before any lock, write, read or send.
  Without it, a text could be filed under another scope, and erasing its own scope would not reach it. (for MEX-P7)

**Dispatch.** Constrained by [dispatch](../../../docs/system/financial-integrity.md#required-behavior).

- **MEX-5** A call reserves the consumer's quote for the exact wire within the operation's allocation for its route. (for MEX-P2)
- **MEX-97** A replay of an earlier reservation verifies it and never reserves again.
  Without it, money would be held twice for one send, or held for another request than the one sent. (for MEX-P2)
- **MEX-98** The reservation names the upstream execution host, which Usage records as evidence.
  Without it, the supplier's later record could not be told from the record of another call, and an estimate could not be corrected. (for MEX-P3)
- **MEX-99** If the allocation does not cover the call's route, the call ends failed as `model_failure`, unsent. (for MEX-P2)
- **MEX-100** If the allocation does not cover the call's route, the refusal is logged as a configuration fault. (for MEX-P9)
- **MEX-101** If a reservation is refused for good, the call ends failed with the reason: `work_limit` for an exhausted allocation (attempts or amount), `deadline` for an expired operation, and `model_failure` for any other final refusal except a freeze (MEX-102). (for MEX-P5)
- **MEX-102** If a reservation is refused as `frozen` ([USG-70](../../commerce/usage/REQUIREMENTS.md#freezing-spending)), the call ends failed as `paused`, unsent.
  Without it, a person whose work is only paused would be told that it failed. (for MEX-P2, MEX-P5)
- **MEX-6** Immediately before the send, one finance transaction takes, in order, the finance lock, the consumer's scope lock and the consumer's `admit` check, then authorizes the one send. (for MEX-P2)
- **MEX-103** When `admit` returns false, the reservation is released in that same transaction and the call fails as `cancelled`.
  Nothing is sent. (for MEX-P2)
- **MEX-104** If an authorization is refused as `frozen`, the reservation is released in that transaction and the call fails as `paused`. (for MEX-P2, MEX-P5)
- **MEX-105** The consumer's `admit` returns false when its subject no longer exists. (inspection)
  Without it, a call could go out for something that was erased. (for MEX-P2, MEX-P7)
- **MEX-190** The consumer's `admit` only reads and makes no Usage call. (inspection)
  Without it, a Usage change from inside would hold the platform's one finance lock for a second and then be refused `busy` (USG-48), and a write would be committed with an unrelated release. (for MEX-P2, MEX-P11)
- **MEX-8** A call is sent at most once per authorization, through Models with a one-use permit bound to the sha256 of the exact wire.
  A request whose bytes are not those priced in this run is not sent, and its reservation is released. (for MEX-P1, MEX-P2)
- **MEX-106** Every stop before the send (deadline, cancellation, a refused authorization) leaves the call unsent and releases its reservation exactly once; a refused input (MEX-206) releases nothing. (for MEX-P2)
- **MEX-107** A release counts as done only when Usage acknowledges it.
  Without it, a call would be reported as over while its money stays held. (for MEX-P2, MEX-P5)
- **MEX-9** A call reaching its deadline before its send is never sent, and no new authorization is created for it. (for MEX-P2)
- **MEX-10** Every released call was proven unsent: released before its authorization, or after it on Models' proof that nothing was sent.
  Without it, a call that the supplier charges for would count as free and could be sent again. (for MEX-P1, MEX-P3)
- **MEX-62** A later run of a released call may reserve again, under the next key.
  Without it, a call that was stopped before it was sent could never be made. (for MEX-P5)
- **MEX-63** A call that may have been sent is never sent again. (for MEX-P1)
- **MEX-206** A call not yet sent, or released, goes out only with its recorded input (MEX-2).
  Otherwise, or with that record missing or damaged, the run fails as `model_failure`, sends nothing, asks Usage nothing and logs which, without content.
  Without it, the supplier is asked one question and the record shows another. (for MEX-P1, MEX-P9)
- **MEX-207** A call whose scope is erased before its authorization is not sent: it is released and fails as `cancelled`, as when `admit` returns false.
  Its recorded input can no longer be compared (MEX-206). (for MEX-P7)
- **MEX-11** The call path holds no database transaction open while the provider is called. (inspection)
  Without it, everybody's paid work would wait for one supplier's answer. (for MEX-P11)

**Provider identity and settlement.** Constrained by [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior) and [unknown is never zero](../../../docs/system/financial-integrity.md#invariants).

- **MEX-12** When Models reports the provider's effect id during the stream, the call records it in Usage (USG-24), without delaying the stream.
  Without it, the cost of a call whose process dies could never be corrected from the supplier's record. (for MEX-P3)
- **MEX-108** If the early record of an effect id fails or is refused, that is logged without content and changes nothing else. (for MEX-P4, MEX-P8)
- **MEX-13** After the send, the call settles its attempt once, at the cost and basis `decideCharge` (MOD-42) states from the reply, the route's prices and the amount reserved. (for MEX-P3)
- **MEX-64** The settlement names the provider's effect id when exactly one was seen. (for MEX-P3)
- **MEX-65** The settlement carries the provider's token counts: input, output and, where stated, cached input.
  Without it, nobody could see what a step used (SP-227). (for MEX-P9)
- **MEX-66** The settlement carries the price list of the route. (no reason found)
- **MEX-67** The settlement first waits for any early report of MEX-12 to finish.
  Without it, the early report would come too late, be refused, and log a failure that did not happen. (for MEX-P9)
- **MEX-109** If a settlement's transaction fails and nothing is known to be stored, it is tried again in place: after a busy Usage, no connection, no answer, a lock timeout, a serialization failure or a cancelled statement.
  Without it, a short disturbance would throw away a reply that is paid for. (for MEX-P4)
- **MEX-110** If a settlement's commit is not acknowledged, it is tried again, reading what is stored under Usage's lock first: a stored result is answered as accepted and not stored again, even if `admit` now returns false (MEX-70), unless the scope is erased; Usage changes nothing (USG-27).
  Without it, a call could be settled twice. (for MEX-P1, MEX-P4)
- **MEX-210** A settlement that the server refused for any other cause is not tried again; a refusal that arrives at the commit looks unacknowledged (MEX-110) and is tried until the time is over.
  Without it, a refusal that always comes back would only make everybody wait. (for MEX-P5)
- **MEX-211** **Limit:** the tries end 60 s after the first failure, or at the call's deadline where that is sooner, but not sooner than 5 s after the failure.
  Then the run fails (MEX-20) and the call is settled later, as an estimate (MEX-111). (for MEX-P4, MEX-P11)
- **MEX-212** **Limit:** the wait before a try is 0.5 s, then twice as long each time up to 5 s, each shortened by a random part of up to half.
  Without it, all waiting calls would come back at the same instant. (for MEX-P11)
- **MEX-213** No connection, transaction or lock is held between two tries.
  Without it, waiting calls would keep others from the database. (for MEX-P11)
- **MEX-214** An abort of the call's signal ends the wait at once and no other begins: one more try follows, or as many as make five in all, one after another.
  Without it, a stopping Worker would be kept waiting, or a cancelled call would be left as an estimate by a Usage that is only busy. (for MEX-P3, MEX-P11)
- **MEX-215** A settlement closed only after more than one try, or given up, writes one warning with the attempt's id, the number of tries and the kind of the last failure, and no private content.
  Without it, nobody could see that paid answers are at risk. (for MEX-P8, MEX-P9)
- **MEX-169** Every warning Usage returns with a settlement (USG-25, USG-161, USG-167) is logged with the attempt's id, once however many tries it takes, and changes nothing. (for MEX-P9)
- **MEX-14** Two different effect ids for one call settle it at the whole reservation, estimated. (for MEX-P3)
- **MEX-191** When a reply names several effect ids, a warning in the log names them. (for MEX-P9)
- **MEX-68** When a reply names two effect ids, the settlement says that the identities contradict each other, so the attempt keeps none, the early one included, and no record is read for it.
  Without it, one of two records would be taken for the whole cost. (for MEX-P3)
- **MEX-69** A reply that names two effect ids is used as any other. (for MEX-P4)
- **MEX-15** A sent call is settled whether or not its output is valid, erased or cancelled. (for MEX-P3)
- **MEX-70** Only an answer or proposals, with confirmed cleanup and no cancellation (neither the abort signal nor the consumer's `admit` in the settlement transaction), are kept as the call's accepted result. (for MEX-P4)
- **MEX-71** Any other result settles the call as failed: `deadline` when the step reached its cutoff, `cancelled` when it was cancelled, and `model_failure` otherwise. (for MEX-P5)
- **MEX-72** When a call ends as `cancelled`, its unused result is returned to the consumer.
  Without it, the consumer could not record which proposed tool calls never ran (SP-250). (for MEX-P9)
- **MEX-16** The accepted result is stored in the call's scope in the transaction that settles its cost.
  Without it, a crash between the two could leave a cost without its answer. (for MEX-P4)
- **MEX-192** The accepted result is stored together with the provider-reported token counts of its step. (analysis)
  Without them, a replayed step would count as the most it could have used, and its turn would end early (SP-332). (for MEX-P4)
- **MEX-73** If Usage refuses a settlement, no result is kept: the call answers `held` and stays open for MEX-18. (for MEX-P3, MEX-P4)

**Delivery, replay and recovery.** Constrained by [a result is delivered only after the operation is clear](../../../docs/system/financial-integrity.md#required-behavior).

- **MEX-17** A replay never sends or charges again; only a call that was released unsent may go out under a new reservation (MEX-62). (for MEX-P1)
- **MEX-74** When a call is accepted and its result text is present and not erased in its scope, a replay returns the committed result. (for MEX-P4)
- **MEX-75** A replay answers `failed` for a settled call and `released` for a released call. (for MEX-P5)
- **MEX-76** When a call is still authorized, a replay first settles it as in MEX-18 and then answers `failed`, or `released` when Usage had released it. (for MEX-P5)
- **MEX-77** If the result of an accepted call cannot be read, a replay answers `held`.
  Without it, a paid result that is gone would look like a call that failed. (for MEX-P5)
- **MEX-18** `settleOpenCalls` closes each authorized call of an operation from Usage's record of its exact physical attempt and leaves no call open: the call ends as settled, or as released when its attempt was. (for MEX-P5)
- **MEX-111** When the attempt of an open call is still authorized, `settleOpenCalls` settles it at once at the amount reserved, estimated, so a call whose process died waits for nobody. (for MEX-P3, MEX-P5)
- **MEX-113** If Usage does not know the attempt of an open call, or refuses its settlement, `settleOpenCalls` fails with an error that changes nothing.
  Without it, a call would be marked as closed although its cost was never recorded. (for MEX-P3)
- **MEX-114** `settleOpenCallsIn` does the same inside a finance transaction its consumer holds, so the resolutions commit or roll back with the consumer's own records.
  Without it, a step could be recorded as over while its money stays held. (for MEX-P5)
- **MEX-115** `settleOpenCallsIn` writes no span. (inspection)
  Without it, a resolution that is rolled back afterwards would still be reported as done. (for MEX-P9)
- **MEX-55** `reconcileCosts` corrects estimated costs from the suppliers' records: for each supplier it is given, it reads the record of each due attempt of that supplier ([USG-73](../../commerce/usage/REQUIREMENTS.md#reconciling-an-estimate), MOD-22) once, the longest due first, and a cost corrects the attempt (USG-74). (for MEX-P3)
- **MEX-116** A pass claims at most the caller's row limit of each supplier's due attempts. (for MEX-P11)
- **MEX-117** A pass commits its claim of the attempts before it reads anything.
  Without it, two passes at once would read the same records, and a pass whose claim was refused would read all the same. (for MEX-P11)
- **MEX-118** A pass reads each record with no transaction open and records each answer in a transaction of its own.
  Without it, everybody's paid work would wait for a supplier's answer. (for MEX-P11)
- **MEX-119** When a record is of another model or host, it ends the reads of its attempt (USG-187).
  Without it, a record that can never give the cost would go on being read for a day. (for MEX-P11)
- **MEX-120** Any other answer postpones the reads of its attempt (USG-75), a cost that Usage refuses included.
  Without it, a record that is only not ready yet would never correct the estimate. (for MEX-P3)
- **MEX-122** If a row fails, its attempt is left to a later pass and the others go on. (for MEX-P3)
- **MEX-123** Once its budget is spent or the caller aborts, a pass takes no further row. (for MEX-P11)
- **MEX-124** If a read is cut short by the budget or the caller, nothing is recorded, and the attempt is due again when its claim ends.
  Without it, a stopped process would look like a supplier that has no record. (for MEX-P3)
- **MEX-125** With no supplier, `reconcileCosts` does nothing.
  Without it, a process that has no supplier's key would fail at each pass. (for MEX-P10)
- **MEX-20** If Usage does not acknowledge a transition, or the transition meets a busy database, the run fails with `ModelCallUnacknowledged`; a settlement only once its tries are over (MEX-211).
  After a failed write of the record, or of a settlement by a thrown database failure, its cause is [db](../../foundation/db/REQUIREMENTS.md#errors)'s error, unchanged.
  Without it nobody could tell what failed. (for MEX-P5, MEX-P8)

**Agent steps.** For SP-58 and MEX-04.

- **MEX-21** `ModelCallService.generateStep` turns an agent step request into a funded call and the call's accepted result into the step observation. (for MEX-P10)
- **MEX-194** A call built from an agent step allows as many output tokens as the smaller of the limit its quote is priced at and what the turn has left.
  Without it, a long answer could cost far more than was held for it. (for MEX-P2)
- **MEX-79** `generateStep` calls the consumer's `onResult` with each call result.
  Without it, the consumer would not learn why a step failed, nor which tool calls never ran (SP-250). (for MEX-P5, MEX-P9)
- **MEX-80** `generateStep` gives failed and unsent-exhausted calls as the observation the turn treats as failed, and a `held` answer as the one it treats as unknown. (for MEX-P5)
- **MEX-81** A call proven unsent is retried at most three times within one run of its step; when the consumer runs the step again, they count anew. (for MEX-P11)
- **MEX-82** One agent turn runs per operation: the step number is the call's ordinal, so running a step again under the same operation is a replay of its call. (for MEX-P1)
- **MEX-58** When a call, or the steps of a turn, is given a preview port in the type of Models' `InvokeContext.preview` (MOD-32), the call hands it to Models with its one send, which offers it the reply's text and tool-call inputs as they arrive. (for MEX-P9)
- **MEX-83** The preview port changes nothing else: not the record, the wire, the settlement or the answer. (for MEX-P9)
- **MEX-84** A replayed call previews nothing.
  Without it, the stored answer could be played through the port, and a developer would see it as if it were being written now (SP-181). (for MEX-P9)

**Public surface.**

- **MEX-22** The main entry exports `createModelExecutionServices`, which creates the services of funded calls (`calls.runModelCall` and `calls.generateStep`, `budget.settleOpenCalls` and `budget.settleOpenCallsIn`, `reconciliation.reconcileCosts`), its policy constant `RECONCILIATION_BUDGET_MS` and the types its callers use, `ModelCallInput` among them.
  A single funded call is a one-step turn through `calls.generateStep`. (for MEX-P10)
- **MEX-170** `./db` exports the table `modelCall`, for the migration registry and consumers' read-only joins. (for MEX-P10)
- **MEX-208** `createModelExecutionServices` takes the application's logger, and everything this package logs is written through it, as a fixed message with its values in fields, among them Usage's attempt id as `usageAttemptId` or the call's operation and ordinal.
  Without it, no search of the application's logs finds the line, and nobody can tell which call it is about. (for MEX-P9)
- **MEX-209** A logger that throws changes nothing of a call, a settlement or a correction.
  Without it, a fault in a line could leave a sent call unsettled, or undo its settlement. (for MEX-P3, MEX-P4)

## Owned data

The schema is `modelCall` in [`src/db/tables/index.ts`](src/db/tables/index.ts). Its privacy is covered by [privacy and erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).

- **MEX-23** A `model_call` row is identified by its id and, uniquely, by its operation and ordinal.
  Without it, two runs at the same moment could each record the same call, and each could send it. (for MEX-P1)
- **MEX-178** The operation of a `model_call` row is a Usage operation and its physical attempt is a Usage attempt, both by foreign key. (inspection)
  Without it, a call could be on record whose money nobody can find. (for MEX-P3)
- **MEX-179** The input and result texts of a `model_call` row are texts of its own scope, by a composite foreign key.
  Without it, erasing a scope could miss a text that belongs to it. (for MEX-P7)
- **MEX-180** The reservation key of a `model_call` row is unique in its operation.
  Without it, two sends could share one reservation. (for MEX-P1)
- **MEX-181** The state of a `model_call` row is one of `recorded`, `reserved`, `authorized`, `accepted`, `settled` and `released`.
  Without it, a sent call could stand in a state that MEX-18 passes over, and never be closed. (for MEX-P5)
- **MEX-24** Only this package writes `model_call`.
  A consumer may join it read-only through the operation. (inspection)
  Without it, other code could mark a sent call as unsent. (for MEX-P1)
- **MEX-25** When a call's scope is erased, the row, its evidence and Usage's records stay in place and its texts become unreadable. (for MEX-P3, MEX-P7)
- **MEX-193** A `model_call` row and its `evidence` hold no input, output or error text: they name the stored texts by id. (inspection)
  Without it, an erasure would leave a part of the erased text in the record that stays. (for MEX-P7, MEX-P8)

## Invariants

- **MEX-26** A logical call has at most one authorized, unsettled physical attempt at a time.
  Concurrent runs of one call obtain at most one send permit. (for MEX-P1)
- **MEX-27** A call that may have been sent is settled at once at a reported or an estimated cost (MEX-13, MEX-111), never at zero for want of evidence: none keeps a reservation waiting for the provider.
  Without it, a cost that Usage refuses twice could leave the money held. (for MEX-P3)
- **MEX-56** **Limit:** a reconciliation pass takes at most 30 s, the last read included.
  **Policy:** `RECONCILIATION_BUDGET_MS` in [`src/reconciliation/reconciliation.types.ts`](src/reconciliation/reconciliation.types.ts). (for MEX-P11)
- **MEX-126** **Limit:** the claims of a pass end 30 s after the caller's budget, so no other pass reads an attempt this one still may. (for MEX-P11)

## Best effort

- **MEX-53** Each run of `runModelCall` is one client span `chat <model>` of the scope `offscreen.model-execution`, a child of the span active when it starts, following the OpenTelemetry GenAI semantic conventions where one names the fact ([Storyteller attempts are observable in development](../../../docs/system/observability-and-operability.md#telemetry)). (for MEX-P9)
- **MEX-85** The span of a run carries the identifiers its consumer supplies as `traceAttributes`, `gen_ai.operation.name` (`chat`), `gen_ai.provider.name` (the route's supplier), `gen_ai.request.model` and `offscreen.model_call.step` (the ordinal). (for MEX-P9)
- **MEX-86** The span of a run carries `offscreen.model_call.outcome`: `accepted`, `failed`, `released`, `held`, or `error` when it threw. (for MEX-P9)
- **MEX-87** The span of a run that reserves carries its `offscreen.model_call.try`, and `offscreen.model_call.dispatch` says `sent`, `not_sent` or `replayed` (answered from the record). (for MEX-P9)
- **MEX-88** The span of a call Models did not send carries Models' code as `offscreen.model_call.result_code`, and that of a call Usage refused carries Usage's reason as `offscreen.model_call.refusal`. (for MEX-P9)
- **MEX-89** The span of a sent call carries the supplier's `offscreen.model_call.result` (`answer`, `proposals`, `refused`, `failed`, `unknown`, `cancelled`), its code, the number of proposed tool calls as `offscreen.model_call.proposed_calls`, and, where the supplier reports them, `gen_ai.response.id` (the first effect id) and `gen_ai.response.finish_reasons`. (for MEX-P9)
- **MEX-90** The span of a sent call carries `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens` (the reply's counts), `gen_ai.usage.cache_read.input_tokens` and `gen_ai.usage.reasoning.output_tokens`, each only where known. (for MEX-P9)
- **MEX-91** The span of a sent call carries `offscreen.model_call.settlement`: `unresolved` from the moment the call is sent until Usage holds its charge as `settled`. (for MEX-P9)
- **MEX-92** The span of a sent call carries `offscreen.usage.cost_known`, true only together with `offscreen.usage.cost_usd`.
  The cost is the one this run stated to Usage; its basis, measurements and prices are read from Usage, not from the span. (for MEX-P9)
- **MEX-93** When the charge or result of a held run is unresolved, its span says why as `offscreen.model_call.settlement_reason`: `usage-refused`, `unresolved-record` (a replay) or `result-unavailable`. (for MEX-P9)
- **MEX-94** The span of a `failed`, `held` or `error` run carries an error status and, as `error.type`, its failure reason, its settlement reason or Usage's refusal, and for a throw the error class (`ModelCallUnacknowledged`, `ScopeMismatch` or `exception`). (for MEX-P9)
- **MEX-95** The span of a run carries no input, output or error message. (for MEX-P8)
- **MEX-96** The span of a run never changes the call ([telemetry never changes an outcome](../../../docs/system/observability-and-operability.md#invariants)). (for MEX-P9)
- **MEX-54** A call that `settleOpenCalls` later resolves is one span `resolve model call` of the same scope, with the consumer's `traceAttributes`, `offscreen.model_call.step`, `offscreen.model_call.settlement` (`settled` or `released`), `offscreen.usage.cost_known` and, where Usage holds a cost, `offscreen.usage.cost_usd` and `gen_ai.response.id`. (for MEX-P9)
- **MEX-188** The spans of MEX-53 and MEX-54 carry no attribute the development collector does not declare, since it drops the whole span for one ([OBG-4](../../../infra/platform/observability/dev/REQUIREMENTS.md#required-behavior)). (inspection) (for MEX-P9)
- **MEX-57** A pass that claimed attempts of a supplier is one span `reconcile costs` of the same scope, with `gen_ai.provider.name` and the number of attempts `offscreen.reconciliation.claimed`, `.corrected`, `.unchanged` (the cost was reported already), `.postponed`, `.ended` and `.failed`. (for MEX-P9)
- **MEX-127** A pass that found no attempt due writes no span.
  Without it, every run of a consumer's schedule would leave a span about nothing, and the passes that corrected a cost would be lost among them. (for MEX-P9)
- **MEX-128** A corrected cost above the reservation, a cost that contradicts one already reported, a cost that Usage refuses, a record of another model or host and a failed row are each logged with the attempt's id and a fixed text, never a record or an error's own text. (for MEX-P8, MEX-P9)

## Not required

- Deciding whether an account can afford the work, holding its limits and freezing it: [Usage](../../commerce/usage/REQUIREMENTS.md). This package asks before each send and obeys the answer.
- Deciding who may ask for work, whether it may still go on, and what a result means: the consumer, for example [Story Play](../../domain/story-play/REQUIREMENTS.md).
- Giving back what was held for a call that was reserved and never came to its send: [Usage](../../commerce/usage/REQUIREMENTS.md) does it when the consumer closes the operation (USG-199).
- Working out what a request costs at most, and what a reply cost: [Models](../models/REQUIREMENTS.md).
- Starting recovery and cost correction: the consumer's schedule, for example [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-221).
- Funded calls that are not one synchronous model step.
- Persistence of tool effects: the consumer, for example [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-57).

## Open questions

### For the tech lead to find out

- **Needs clarification:** is the price list to be kept with each cost? It goes with every settlement and was meant for working out a cost again; nothing was found that reads it, and [Usage](../../commerce/usage/REQUIREMENTS.md#open-questions) asks the same. Choices: keep it, so that an old cost can be explained and corrected when a price was wrong, or stop recording it. Recommended: keep it; it is a few numbers, and an estimate is worked out from them. Decides: the tech lead, once for both sets. Waits: MEX-66, USG-153.
- **Needs clarification:** when do the records of calls go? They hold no private text, but they belong to the money records of Usage and are to go with them, not before; nothing removes them today. How long private content and payment records stay is for [privacy and data](../../../docs/product/policies/privacy-and-data.md) to say; whether what was spent on models counts as a payment record is a question for [Usage](../../commerce/usage/REQUIREMENTS.md). Decides: the tech lead. Waits: MEX-25.
- **Needs clarification:** which tests are to prove two statements that no test reaches? No test tries a call record without its Usage operation or attempt (MEX-178, by inspection), and the answers in the tests carry no token counts, so MEX-192 rests on the answer being stored whole. Recommended: a case for MEX-192; the schema shows the keys of MEX-178. Decides: the tech lead. Waits: MEX-178, MEX-192.
- **Needs clarification:** what does running a released call again do? MEX-62 lets it be sent under a new reservation, as the build does, and MEX-75 says that the replay answers `released`, which happens only when the same run found the call released. The set also does not say that a reservation which no longer matches ends in `held`. Recommended: say both plainly. Decides: the tech lead. Waits: MEX-97, MEX-62, MEX-75.
- **Needs clarification:** what may be lost of a cancelled answer? Only its proposed tool calls are handed back, not a text, and a crash just after the settlement loses them too ([README](README.md#known-gaps)), so that nobody records that they never ran. Decides: the tech lead. Waits: MEX-72.
- **Needs clarification:** is what a model was sent to be stored as the difference from the call before it? Each call of a turn repeats the one before and adds a little, but every input is stored whole. With ordinary text and 10 calls that took 286 KB in a separate script, against 36 KB as differences. [Text Versioning](../../foundation/text-versioning/REQUIREMENTS.md) can already store such differences. Recommended: yes, with the whole text wherever the earlier input cannot be read. Decides: the tech lead, when. Waits: MEX-2 ([#273](https://github.com/DenisSkulovic/offscreen-rpg/issues/273)).
- **Needs clarification:** is the catch around a throwing logger still needed? A log call never throws any more (OBS-56), so `CallLogClient`, MEX-209 and its tests may guard against nothing. Decides: the tech lead. Waits: MEX-209 ([#314](https://github.com/DenisSkulovic/offscreen-rpg/issues/314)).
