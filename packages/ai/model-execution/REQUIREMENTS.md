# Model execution requirements

These are the component requirements of `@offscreen/model-execution`. Statement IDs use the prefix `MEX`.

**Owns:**

- one funded provider call, end to end: a synchronous model step or an asynchronous image job. For a model step: its durable logical identity and recorded input, the per-call financial transaction sequence around one physical send, settlement from the supplier's evidence, the later correction of an estimate from the supplier's record, and the committed result; replay and recovery of that call from its records; the adapter from an agent's step request to such a call. For an image job: its record and route, reservation, authorization under the consumer's lock, the single submission, the polling schedule, the deadline and send margin, cancellation, acquisition, private storage and read-back of the image, settlement and release, the closed set of failure reasons, the disposal queue and its drain, the list of pending jobs, the Workflow that runs a job's steps on durable timers, its Activities, the start of that Workflow and the starting again of pending jobs.

**Does not own:**

- admitting the task, opening its operation and choosing its allocations or route: the consumer does, for example [Story Play](../../domain/story-play/REQUIREMENTS.md);
- membership, cancellation policy and what a result means (including what a delivered or failed image means for the consumer's record): the consumer;
- the id of a job's Workflow, the name under which a Worker registers it, the task queue, and when pending jobs are started again: the consumer;
- the prompt's text: the consumer derives it at submission;
- money: [Usage](../../commerce/usage/REQUIREMENTS.md);
- the provider protocol, the wire and the supplier's evidence: [Models](../models/REQUIREMENTS.md) for a model step, [Images](../images/REQUIREMENTS.md) for an image job; bytes: [Object Storage](../../foundation/object-storage/REQUIREMENTS.md);
- the turn loop: [Agents](../agents/REQUIREMENTS.md);
- text storage and erasure: [Text Versioning](../../foundation/text-versioning/REQUIREMENTS.md);
- tool effects and workspaces.

## Purpose

Let any server-side consumer make a paid model call, or run an agent whose steps are paid model calls, under the guarantees of [financial integrity](../../../docs/system/financial-integrity.md#required-behavior), whatever the call is for. Let any server-side consumer likewise generate an image through a funded asynchronous provider job, under the same guarantees, so that the lifecycle of a paid job (reserve, authorize, submit once, poll, settle, store, deliver, dispose) has one owner and the next consumer of a generated image does not copy it. Consumers: Story Play's attempt (SP-58) and illustration (SP-208), and the standalone integration test that proves the mechanism without Story Play (MEX-04).

## Promises

- **MEX-P1** **Never sent twice.** However often a paid call or image is repeated, restarted or left without an answer, it goes to its supplier once: it is sent again only when it is proven that nothing was sent.
  For: [never charged twice](../../../docs/product/policies/charges-and-spending.md#invariants), [dispatch](../../../docs/system/financial-integrity.md#required-behavior), [unknown outcomes are read, never repeated](../../../docs/system/durability-and-recovery.md#required-behavior).
- **MEX-P2** **Nothing is sent without leave.** Before each send the money for exactly that request is held, the consumer has just said that the work may go on, and there is time left for it. What is stopped before its send costs nothing and gives its money back.
  For: [admission and dispatch](../../../docs/system/financial-integrity.md#required-behavior), [who pays and how much](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-207, SP-214).
- **MEX-P3** **Every cost is recorded at once, and set right later.** What a call or an image cost is recorded when it ends, also when its result is of no use. A cost that nobody stated is an estimate, never nothing, and the estimate for a call or an image is replaced by the supplier's own figure once that can be read.
  For: [an unknown cost is estimated, and failed attempts count](../../../docs/product/policies/charges-and-spending.md#invariants), [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior), [unknown is never zero](../../../docs/system/financial-integrity.md#invariants).
- **MEX-P4** **Paid work is not thrown away.** The usable answer of a model call is kept together with its cost and given again when it is asked for again, and a short disturbance loses neither an answer nor an image that was paid for. An answer that is broken, cancelled or without a recorded cost never carries the work on.
  For: [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior), [terminal output is validated](../../../docs/system/security-boundaries.md#model-tools-and-agent-execution), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-58, SP-332).
- **MEX-P5** **It comes to an end, and says how.** A call or an image ends with its result or as failed for a stated reason, and one whose outcome is not known says so. After a crash, a lost answer or a busy database it can be run again or closed from its record, so that nobody waits for ever and the money of work that may have been sent does not stay held.
  For: [admitted work survives](../../../docs/system/durability-and-recovery.md#required-behavior), [refusals and recovery](../../../docs/system/financial-integrity.md#required-behavior), [writing paused, failed and illustration states](../../../docs/product/experience/reading-and-choosing.md#states), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-110, SP-115, SP-215, SP-221).
- **MEX-P6** **The right image, or none.** The consumer is given an image only when it is complete, not flagged by the supplier, accounted for and still wanted, and later reads back exactly the image that was stored or learns why it cannot.
  For: [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [a result is delivered only after the operation is clear](../../../docs/system/financial-integrity.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-216, SP-217, SP-240).
- **MEX-P7** **Erasure reaches what was asked and made.** Once a consumer has erased what its calls or images were for, the texts of those calls can no longer be read, no new call or image is started for it, and its images are deleted here and at the supplier, which is asked until it confirms. One image cannot be found at the supplier: one whose order was lost before the supplier told us its number.
  For: [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [erasure is not undone](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-218).
- **MEX-P8** **Nothing private leaks.** No log, trace, failure reason or record that outlives an erasure holds a private text, a prompt, the address of a picture or a credential, and images are stored where only the system can read them.
  For: [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [media is never at a public address](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story).
- **MEX-P9** **A model call can be followed.** Those who may look can see what a call was asked, how it ended, what it used and cost and what was unusual about it, and a developer can watch the answer as it is written. Watching changes nothing. Of an image, what was unusual about its cost is logged.
  For: [Storyteller attempts are observable in development](../../../docs/system/observability-and-operability.md#telemetry), [the model work it ran](../../../docs/product/experience/operator-investigation.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-57, SP-181, SP-225, SP-227).
- **MEX-P10** **One way to pay for models.** Any server-side package can make a paid call, run an agent or order an image through the same small set of operations, whatever it is for, and brings only what is its own.
  For: [every provider call goes through the guarded path](../../../docs/system/financial-integrity.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-58, SP-214), [migrations](../../../tools/db-migrations/REQUIREMENTS.md), [Worker](../../../apps/worker/REQUIREMENTS.md) (WRK-65).
- **MEX-P11** **No work without end.** Every call, every image and every pass that cleans up or corrects has a limit on its time, an unsent call is tried again only a few times, and waiting for a supplier never holds up anybody else's paid work.
  For: [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [bounded retries](../../../docs/system/durability-and-recovery.md#bounds), [a transaction contains only store work](../../../docs/system/data-integrity.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-221).

## Services

Eight services, because a text call and an image job have different transactions, and the web server opens, lists and reads image jobs without the provider or the consumer's hooks that running one needs.

| Service                     | Responsible for                                                                                      | Statements                                                                                                                                                                                        | May call                                | Not its job                                  |
| --------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | -------------------------------------------- |
| `ModelCallService`          | One model call or agent step: record, send once, settle and answer, a replayed call from its records | MEX-1 to MEX-4, MEX-8, MEX-9, MEX-11 to MEX-15, MEX-17, MEX-21, MEX-53, MEX-58, MEX-60 to MEX-69, MEX-71, MEX-72, MEX-74 to MEX-77, MEX-79 to MEX-96, MEX-189, MEX-191, MEX-192, MEX-194, MEX-206 | `CallBudgetService`                     | Usage itself, which `CallBudgetService` asks |
| `CallBudgetService`         | A call's money: reserve, authorize, release, settle, and the closing of an open call from its record | MEX-5, MEX-6, MEX-10, MEX-16, MEX-18, MEX-20, MEX-26, MEX-54, MEX-70, MEX-73, MEX-97 to MEX-111, MEX-113 to MEX-115, MEX-190, MEX-207                                                             | none                                    | Sending anything                             |
| `CostReconciliationService` | Correcting estimated costs later                                                                     | MEX-55 to MEX-57, MEX-116 to MEX-120, MEX-122 to MEX-128                                                                                                                                          | none                                    | Open calls                                   |
| `ImageJobRecordsService`    | What a consumer asks of its jobs' records: quote, open, list, start again, queue for disposal, read  | MEX-28, MEX-46, MEX-47, MEX-50, MEX-59, MEX-162 to MEX-168, MEX-195 to MEX-197                                                                                                                    | none                                    | Paying, or anything a consumer's hooks say   |
| `ImageJobService`           | A job's locked transaction with its consumer, its money and how it fails                             | MEX-30 to MEX-32, MEX-36, MEX-40, MEX-44, MEX-45, MEX-129 to MEX-140                                                                                                                              | none                                    | Talking to the provider                      |
| `ImageJobSubmissionService` | Submitting a job once and checking its progress                                                      | MEX-33 to MEX-35, MEX-37, MEX-38, MEX-141 to MEX-152                                                                                                                                              | `ImageJobService`                       | Delivery                                     |
| `ImageJobCompletionService` | Stopping a job, or settling and delivering it                                                        | MEX-39, MEX-41 to MEX-43, MEX-153 to MEX-156                                                                                                                                                      | `ImageJobService`, `StoredImageService` | Submitting                                   |
| `StoredImageService`        | Storing and deleting images                                                                          | MEX-48, MEX-49, MEX-157 to MEX-161                                                                                                                                                                | none                                    | Paying                                       |

MEX-22 to MEX-25, MEX-27, MEX-29, MEX-51, MEX-169 to MEX-188, MEX-193 and MEX-198 to MEX-205 hold for the package as a whole.

`ModelCallService` and `CallBudgetService` have five: the fifth is the text store (`texts`), where the first stores what a call sends and reads back what it recorded, and the second stores the result with its settlement and refuses an erased scope.

## Files

| Folder               | Holds                                                                                                    | May import from                         |
| -------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `./`                 | The public surface and the wiring                                                                        | every folder                            |
| `db/`                | The tables and the closed set they enforce                                                               | none                                    |
| `telemetry/`         | The instrumentation scope and the span of a resolved call                                                | none                                    |
| `money/`             | What a settlement of an attempt states                                                                   | none                                    |
| `calls/`             | The call as its consumer runs it, alone or as an agent step                                              | `calls/record/`, `calls/budget/`        |
| `calls/record/`      | The record of a funded call and what one run of it carries                                               | `db/`, `telemetry/`                     |
| `calls/budget/`      | A call's money in Usage and its answer from the records                                                  | `calls/record/`, `money/`, `telemetry/` |
| `reconciliation/`    | Estimates corrected from the suppliers' records                                                          | `telemetry/`                            |
| `images/`            | The record of an image job, its transaction, shapes, limits and decisions                                | `db/`, `money/`                         |
| `images/submission/` | A job until its provider answers                                                                         | `db/`, `images/`                        |
| `images/completion/` | The end of a submitted job                                                                               | `db/`, `images/`, `images/storage/`     |
| `images/storage/`    | A job's stored image and its deletion                                                                    | `db/`, `images/`                        |
| `worker/`            | A job's Workflow, its Activities and the start of the Workflow; the `./worker` and `./workflows` entries | `./`, `images/`                         |

| File                                                | Its job                                                                                                                                                          | Must not hold                                                                                                                                                                                    |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `index.ts`                                          | The package's named exports (MEX-22)                                                                                                                             | Construction, which is `model-execution.module.ts`                                                                                                                                               |
| `model-execution.module.ts`                         | The three `create…Services` functions that construct and connect the services                                                                                    | A choice made from a value of a request or a job: its service                                                                                                                                    |
| `db/index.ts`                                       | The `./db` entry: the three tables                                                                                                                               | A table declaration, which is its `*.table.ts`                                                                                                                                                   |
| `db/model-call.table.ts`                            | `model_call` (MEX-23)                                                                                                                                            | A query: `calls/record/model-call.repository.ts`                                                                                                                                                 |
| `db/image-job.table.ts`                             | `model_image_job` (MEX-51)                                                                                                                                       | The list of failure reasons: `db/image-job-failure.types.ts`                                                                                                                                     |
| `db/image-job-disposal.table.ts`                    | `model_image_job_disposal` (MEX-168)                                                                                                                             | The queue's reads and writes: `images/image-job.repository.ts`                                                                                                                                   |
| `db/image-job-failure.types.ts`                     | The closed set of job failure reasons (MEX-45), which the table's check repeats                                                                                  | When a reason applies: `images/image-job-step.rules.ts`                                                                                                                                          |
| `db/timestamp.table.ts`                             | The one column shape of a time                                                                                                                                   | A table                                                                                                                                                                                          |
| `telemetry/telemetry.types.ts`                      | The instrumentation scope's name                                                                                                                                 | Span attributes: the file that writes the span                                                                                                                                                   |
| `telemetry/call-telemetry.client.ts`                | The span of a call resolved after its run ended (MEX-54)                                                                                                         | The span of a running call: `calls/record/call-trace.state.ts`                                                                                                                                   |
| `money/attempt-outcome.rules.ts`                    | What a settlement states: the estimate at the reservation, an image job's stated cost, decimal USD and the text of Usage's warnings                              | A Usage call: each budget owner makes its own; a reply's rating: `calls/charge.rules.ts`                                                                                                         |
| `calls/model-call.service.ts`                       | `ModelCallService`: a call's record, its one send and the settlement of the reply, the answer of a replayed call, and an agent step as such calls                | A Usage call or a transaction with one: `calls/budget/call-budget.service.ts`                                                                                                                    |
| `calls/charge.rules.ts`                             | What a sent call cost, from its reply (MEX-13, MEX-14)                                                                                                           | A settlement without a reply: `money/attempt-outcome.rules.ts`                                                                                                                                   |
| `calls/settlement.rules.ts`                         | Whether a reply's output may be kept and what the settlement makes of the call (MEX-15)                                                                          | The price of the reply: `calls/charge.rules.ts`                                                                                                                                                  |
| `calls/early-effects.state.ts`                      | The provider ids one stream has named and their pending records                                                                                                  | The record itself: `calls/budget/call-budget.service.ts`                                                                                                                                         |
| `calls/step.mapper.ts`                              | An agent step request as a call input, and a call's result or stored result as an observation                                                                    | Retries of a step: `calls/model-call.service.ts`                                                                                                                                                 |
| `calls/step.types.ts`                               | What a consumer fixes for the steps of one turn                                                                                                                  | A single call's input: `calls/record/model-call.types.ts`                                                                                                                                        |
| `calls/record/model-call.types.ts`                  | A call's input, result, row and the value one run carries                                                                                                        | Step shapes of an agent turn: `calls/step.types.ts`                                                                                                                                              |
| `calls/record/model-call.errors.ts`                 | The errors a call throws (MEX-3, MEX-20)                                                                                                                         | A result a call answers: `calls/record/model-call.types.ts`                                                                                                                                      |
| `calls/record/model-call.repository.ts`             | Reads and writes of `model_call`, by text id, and its operation lock                                                                                             | Opening a transaction, reading or storing a text, or deciding what a row means: the service that owns the step                                                                                   |
| `calls/record/call.rules.ts`                        | Decisions about a call's keys, state, cutoff and refusals                                                                                                        | Decisions about a reply's settlement: `calls/settlement.rules.ts`                                                                                                                                |
| `calls/record/call-trace.state.ts`                  | The span of one running call and why it is held or refused (MEX-53)                                                                                              | The span of a resolved call: `telemetry/call-telemetry.client.ts`                                                                                                                                |
| `calls/budget/call-budget.service.ts`               | `CallBudgetService`: the finance transactions of calls, each Usage step, the kept result, and the closing of an open call                                        | The order of the send: `calls/model-call.service.ts`                                                                                                                                             |
| `reconciliation/cost-reconciliation.service.ts`     | `CostReconciliationService`: one bounded pass over the estimates due                                                                                             | Closing open calls: `calls/budget/call-budget.service.ts`                                                                                                                                        |
| `reconciliation/reconciliation.types.ts`            | The pass's budget and what a supplier is (MEX-56)                                                                                                                | A supplier's client, which Models provides                                                                                                                                                       |
| `images/image-job-records.service.ts`               | `ImageJobRecordsService`: quoting, opening, listing and queuing job records and reading a delivered image                                                        | A job's transaction, money or consumer: `images/image-job.service.ts`                                                                                                                            |
| `images/image-job.service.ts`                       | `ImageJobService`: a job's locked transaction, what it asks and tells the consumer, its Usage money and its failing end                                          | What a consumer asks of the records: `images/image-job-records.service.ts`; talking to the provider, storing or deleting an image: `images/submission/`, `images/completion/`, `images/storage/` |
| `images/image-job.repository.ts`                    | Reads and writes of the job records and of the disposal queue                                                                                                    | Opening a transaction: the service that owns the step                                                                                                                                            |
| `images/image-job.types.ts`                         | The consumer's hooks, the Workflow's steps and the shapes of a job's transaction and end                                                                         | The list of failure reasons: `db/image-job-failure.types.ts`                                                                                                                                     |
| `images/image-job.errors.ts`                        | The error of a job transaction not acknowledged                                                                                                                  | A job's failure reason, which is stored, not thrown                                                                                                                                              |
| `images/job-notice.state.ts`                        | Whether one transaction told the consumer the job's end                                                                                                          | Anything that outlives the transaction                                                                                                                                                           |
| `images/image-job-policy.rules.ts`                  | A job's limits, quote, allocation and derived keys (MEX-29)                                                                                                      | Decisions on the answers of the consumer or provider: `images/image-job-step.rules.ts`                                                                                                           |
| `images/image-job-step.rules.ts`                    | What the consumer's and provider's answers mean for the next step of a job                                                                                       | A limit or key: `images/image-job-policy.rules.ts`                                                                                                                                               |
| `images/image-job-composition.rules.ts`             | What a composition must supply (MEX-30)                                                                                                                          | Constructing anything: `model-execution.module.ts`                                                                                                                                               |
| `images/submission/image-job-submission.service.ts` | `ImageJobSubmissionService`: authorize, the one submission and the status read                                                                                   | Cancelling or finishing: `images/completion/image-job-completion.service.ts`                                                                                                                     |
| `images/completion/image-job-completion.service.ts` | `ImageJobCompletionService`: cancel, settle, deliver or fail                                                                                                     | Storage calls: `images/storage/stored-image.service.ts`                                                                                                                                          |
| `images/storage/stored-image.service.ts`            | `StoredImageService`: storing a job's image once and draining the disposal queue                                                                                 | Reading a delivered image (`images/image-job-records.service.ts`), settling or delivering (`images/completion/`)                                                                                 |
| `worker/index.ts`                                   | The `./worker` entry: what a consumer composes a Worker and starts a job with (MEX-205)                                                                          | Logic; the Workflow, which is its own entry                                                                                                                                                      |
| `worker/image-job.workflow.ts`                      | The `./workflows` entry: the job's Activities in the order their answers name, with the timer between status reads and each Activity's limits (MEX-198, MEX-199) | A rule of the job (`images/image-job-step.rules.ts`); anything Temporal's sandbox refuses                                                                                                        |
| `worker/image-job.activities.ts`                    | `createImageJobActivities`: each step of a job as an Activity, with its cancellation signal (MEX-200)                                                            | What a step does (`images/submission/`, `images/completion/`)                                                                                                                                    |
| `worker/image-job-workflow.client.ts`               | `ImageJobWorkflowClient`: the start of a job's Workflow in Temporal (MEX-202, MEX-203)                                                                           | Which jobs are pending (`images/image-job-records.service.ts`); a consumer's Workflow id                                                                                                         |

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

- **MEX-4** The request is serialized twice, and a call is sent only when both serializations are byte-identical; otherwise it fails as `model_failure` before any reservation. (no reason found)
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
- **MEX-190** The consumer's `admit` only reads and makes no Usage call. (inspection) (no reason found)
- **MEX-8** A call is sent at most once per authorization, through Models with a one-use permit bound to the sha256 of the exact wire. (for MEX-P1, MEX-P2)
- **MEX-106** Every stop before the send (deadline, cancellation, a refused authorization) leaves the call unsent and releases its reservation exactly once; a refused input (MEX-206) releases nothing. (for MEX-P2)
- **MEX-107** A release counts as done only when Usage acknowledges it.
  Without it, a call would be reported as over while its money stays held. (for MEX-P2, MEX-P5)
- **MEX-9** A call reaching its deadline before its send is never sent, and no new authorization is created for it. (for MEX-P2)
- **MEX-10** Every released call was proven unsent: released before its authorization, or after it on Models' proof that nothing was sent.
  Without it, a call that the supplier charges for would count as free and could be sent again. (for MEX-P1, MEX-P3)
- **MEX-62** A later run of a released call may reserve again, under the next key.
  Without it, a call that was stopped before it was sent could never be made. (for MEX-P5)
- **MEX-63** A call that may have been sent is never sent again. (for MEX-P1)
- **MEX-206** A call still to be sent, first run, taken up again or released, goes out only when the input the run brings is the one the call recorded (MEX-2).
  A run with another input fails as `model_failure`, sends nothing, asks Usage nothing, leaves the call as it is and logs the call without content; what is held is given back when the consumer closes the operation.
  A recorded input that is missing or damaged is refused in the same way, and the log says which of the two it was.
  Without it, the supplier would be asked one question and the record would show another. (for MEX-P1, MEX-P9)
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
- **MEX-109** If a settlement is refused as `busy`, it is tried again in place, five times in all, each try waiting for Usage's lock.
  A refusal as `busy` wrote nothing, and without a new try a reply that is already paid for would be thrown away. (for MEX-P4)
- **MEX-110** If the commit of a settlement is not acknowledged, the settlement is not tried again in place (MEX-20).
  Without it, the code would act on an outcome that nobody knows, instead of reading the record. (for MEX-P5)
- **MEX-169** Every warning Usage returns with a settlement (USG-25, USG-161, USG-167) is logged with the attempt's id, for a model call and an image job alike, and changes nothing. (for MEX-P9)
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
- **MEX-20** If Usage does not acknowledge a transition, or the transition meets a busy database, the run fails with `ModelCallUnacknowledged`. (for MEX-P5, MEX-P8, MEX-P9)
  When a write of the call's record fails, the error's cause has the database's message and code and none of the statement's values.
  Without them nobody could tell what failed, and the values hold private text.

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
- **MEX-170** `./db` exports the tables `modelCall`, `modelImageJob` and `modelImageJobDisposal`, for the migration registry and consumers' read-only joins. (for MEX-P10)
- **MEX-171** For image jobs the main entry exports `createImageJobServices` (`submission.authorize`, `submission.submit`, `submission.status`, `completion.cancel` and `completion.finish`, from the consumer's hooks, MEX-30), `createStoredImageServices` (`images.drain`), the policy constants `IMAGE_JOB_LIFETIME_MS` and `DISPOSAL_BUDGET_MS`, and the types of the hooks. (for MEX-P10)
- **MEX-172** `createModelExecutionServices` also gives `imageJobs` (`quote`, `open`, `listPending`, `startPending`, `queueDisposals`, `read`), from the image generators by route key and the storage the application passes it, when it has them (MEX-28, MEX-46). (for MEX-P10)

## Image jobs

One funded asynchronous image job: the consumer opens its Usage operation, and this package runs the job under it. Constrained by [financial integrity](../../../docs/system/financial-integrity.md#required-behavior), [every side effect has a stable effect identity](../../../docs/system/data-integrity.md#invariants), [unknown is never zero](../../../docs/system/financial-integrity.md#invariants) and [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure). The generator is [Images](../images/REQUIREMENTS.md); the bytes are [Object Storage](../../foundation/object-storage/REQUIREMENTS.md).

**The job and its consumer.** Carries SP-212 to SP-214.

- **MEX-28** `imageJobs.open` records one job in the consumer's own transaction, after the consumer has opened its Usage operation: the operation, the consumer's key, the consumer's opaque subject id, the route (the key of the generator that will run it) and the job's deadline.
  Without it, a crash could leave a request for which no image is ever made. (for MEX-P5)
- **MEX-162** The route is fixed when the job is opened; a later change of the consumer's configuration never changes which generator runs, polls, cancels or disposes of it.
  Without it, a supplier would be asked about an image that another one made. (for MEX-P5, MEX-P7)
- **MEX-163** The allocation of a job's operation names the source `image`, the generator's supplier and model, and its quote. (for MEX-P2)
- **MEX-164** `imageJobs.quote(route)` answers the quote and the allocation of the generator the composition was given for that route, or nothing when it has none.
  Without it, the consumer could not have the money for an image admitted before it is made (SP-210). (for MEX-P2)
- **MEX-29** **Limit:** an image is 1,024 by 768 pixels, so its quote is the generator's price for one megapixel.
  **Policy** for the limits of a job: `IMAGE_JOB_SIZE`, `IMAGE_JOB_DEADLINE_MS`, `IMAGE_JOB_LIFETIME_MS`, `IMAGE_JOB_SEND_MARGIN_MS` and `DISPOSAL_BUDGET_MS` in [`src/images/image-job-policy.rules.ts`](src/images/image-job-policy.rules.ts). (for MEX-P2)
- **MEX-173** **Limit:** a job runs at most 10 minutes from its record. (for MEX-P11)
- **MEX-174** **Limit:** a job is not sent with less than 2 minutes of its time left.
  Without it, an image would be paid for that has no time left to arrive. (for MEX-P2)
- **MEX-175** **Limit:** a job's Usage operation and its Workflow last at most twice its 10 minutes (`IMAGE_JOB_LIFETIME_MS`), so a late start still has its whole deadline. (inspection) (for MEX-P5, MEX-P11)
- **MEX-176** **Limit:** a disposal pass takes at most 30 s. (inspection) (for MEX-P11)
- **MEX-30** If a composition lacks any of the consumer's hooks `lock`, `admit`, `prompt`, `finish` or `notify`, or a generator or storage, it fails at composition, never in the middle of a job.
  Without it, an image could be paid for and then not be delivered. (for MEX-P5)
- **MEX-129** The consumer's hooks are passed in-process when the Activities are composed, and one consumer serves one composition. (inspection)
  Passed in any other way, the consumer's part could not commit together with the job's. (for MEX-P5)
- **MEX-31** Every job transaction takes the finance lock, then the consumer's `lock` for the subject. (inspection)
  Without it, two transactions could wait for each other, or a subject could be erased while its image is being delivered. (for MEX-P7, MEX-P11)
- **MEX-32** The consumer's `admit(tx, subject)` answers `continue`, `stop` (the subject exists and may not continue, such as a requester who lost the capability) or `gone` (the subject no longer exists, such as an erased one).
  Without the difference, an ended image would write into an erased subject, or an existing subject would never learn that its image failed. (for MEX-P5, MEX-P7)
- **MEX-130** The consumer's `admit(tx, subject)` only reads and makes no Usage call. (inspection) (no reason found)

**Submission.** Carries SP-214 and SP-215.

- **MEX-33** The job reserves its quote under its own execution in a Usage attempt keyed by the job. (for MEX-P2)
- **MEX-141** If the reservation is refused, the job ends as `not_reserved` with nothing held. (for MEX-P2, MEX-P5)
- **MEX-131** If a refusal is transient, the step is retried; it is never treated as a refusal of the job.
  Without it, an image would fail because the database was busy for a moment. (for MEX-P5)
- **MEX-34** The job is authorized in a finance transaction in which `admit` answers `continue`. (for MEX-P2)
- **MEX-142** When `admit` answers `stop` or `gone` at the authorization, the attempt is released unsent and the job ends; nothing is spent. (for MEX-P2)
- **MEX-35** The job is submitted at most once, ever, also when it is restarted. (for MEX-P1)
- **MEX-143** The transition to `sending` is committed, with a fresh `admit` and the deadline margin, before anything is sent.
  Without it, a restarted job could not know that it may have been sent. (for MEX-P1, MEX-P2)
- **MEX-144** The provider's request id is recorded on the job as soon as it is known.
  Without it, nobody could fetch the image that was paid for, or have it deleted at the supplier. (for MEX-P5, MEX-P7)
- **MEX-145** When a job ended before its request id was known, it keeps its state and failure, records the request id if it has none and queues the provider's job for disposal (MEX-47), since nothing will read its result. (for MEX-P7)
- **MEX-36** A job whose submission outcome is unknown, whose transition another run already made, or whose attempt is not provably unsent is never submitted again, and ends as `submission_unknown` (or `no_attempt`). (for MEX-P1, MEX-P5)
- **MEX-146** However a job is proven unsent, its attempt is released and the job ends as failed. (for MEX-P2, MEX-P5)
- **MEX-37** The prompt of a job is what the consumer's `prompt(tx, subject)` answers at submission, so MEX-2's recorded input does not apply to an image job.
  Without it, a prompt could be read earlier and carried along, and a text erased since then would still be sent. (for MEX-P7)
- **MEX-147** This package never stores a prompt. (inspection)
  Without it, there would be another copy of a private text for an erasure to find. (for MEX-P7, MEX-P8)
- **MEX-148** If a job has no prompt, a prompt the generator refuses, or a quote that differs from the reserved amount, it ends unsent and released as `prompt_unavailable`. (for MEX-P2, MEX-P5)

**Waiting.** Carries SP-214.

- **MEX-38** Each step answers what the Workflow does next, so the Workflow holds no rule: `submit`, `poll` with the poll delay, `cancel`, `finish` with how the job ended, or `end`. (for MEX-P10)
- **MEX-149** The poll delay is a quarter of a second for a scripted job and five seconds otherwise.
  Without the pause, a job that waits its ten minutes would make thousands of requests, and more steps than its Workflow can hold. (for MEX-P11)
- **MEX-150** If a status read does not answer, the job is waiting, bounded by the deadline.
  Without it, one lost answer would throw away an image that is paid for. (for MEX-P4)
- **MEX-151** When a status read comes after the deadline, it answers `cancel`. (for MEX-P11)
- **MEX-153** When a job was cancelled at its deadline, the cancellation answers `finish` as timed out. (for MEX-P5)
- **MEX-152** If a job's request id or generator is missing, it finishes as lost. (for MEX-P5)
- **MEX-39** When a submitted job is still unfinished at its deadline, it is cancelled at the provider (PIX-25) before the job ends as `deadline`, in one attempt.
  Without it, the supplier would go on with work that nobody waits for. (for MEX-P11)
- **MEX-154** An error of the cancellation does not fail the step, unless the caller aborted it: the job goes on to its end as after any other answer.
  Without it, a supplier that is out of reach would leave the job open. (for MEX-P5)

**Settlement and storage.** Carries SP-214 and SP-216.

- **MEX-40** A job that may have been submitted is settled once, when it ends: at the exact cost the supplier states, as reported, zero included. (for MEX-P3)
- **MEX-132** If the supplier states no exact cost, a job that may have been submitted is settled at its quote, the amount reserved, as an estimate. (for MEX-P3)
- **MEX-133** Where the supplier gives no figure of a job's cost to read, the estimate of the job is final: it names no effect identity (USG-68), and the request id stays on the job.
  Without it, passes would look for one in vain. (for MEX-P3, MEX-P11)
- **MEX-134** If Usage refuses a stated cost, that is logged and the job is settled at its quote instead. (for MEX-P3)
- **MEX-135** If Usage refuses the quote too, that is logged and the job still ends.
  Without it, a person would see an image as pending for ever. (for MEX-P5)
- **MEX-41** An image the provider flagged is charged, never acquired or stored, and the job ends as `image_flagged`. (for MEX-P3, MEX-P6)
- **MEX-155** If an image does not validate, the job ends as `image_invalid` or the acquisition's own reason, charged and not stored. (for MEX-P3, MEX-P6)
- **MEX-156** If the caller's abort (a Worker shutting down) cuts an answer short, of the result read or of the acquisition, that is no failure reason: the finish throws, the job stays pending and a rerun finishes it.
  Without it, every release could throw away images that are paid for. (for MEX-P4, MEX-P5)
- **MEX-42** The image is acquired only after settlement and only when `admit` (in a short transaction of its own) answers `continue`. (for MEX-P3, MEX-P7)
- **MEX-157** The image is stored privately under a key derived from the job id.
  Without it, an image could be seen at a public address, or not be found when its subject is erased. (for MEX-P7, MEX-P8)
- **MEX-158** If an object is already stored under the job's key, it is the same bytes, or the job ends as `stored_image_differs`. (for MEX-P6)

**Finishing.** Carries SP-216 and SP-218.

- **MEX-43** When, in the finish transaction, `admit` answers `continue`, Usage says that delivery is clear and the stored image is recorded, the job calls `finish(delivered)` and closes the operation delivered. (for MEX-P6)
- **MEX-136** On `stop`, or a delivery not clear, the finish transaction closes the operation failed and calls `finish(failed, reason)`. (for MEX-P5, MEX-P6)
- **MEX-137** On `gone`, the finish transaction closes the operation failed and calls no consumer write.
  Without it, an erased subject would be written to again. (for MEX-P5, MEX-P7)
- **MEX-138** If Usage does not release the attempt of an unsent job, or does not close the operation of a job that ends, the step fails and the job does not end.
  Without it, an image would count as over while its money stays held. (for MEX-P2, MEX-P5)
- **MEX-139** The consumer's `finish` writes and cannot refuse. (inspection)
  Without it, a job that is over and paid for could not be closed. (for MEX-P5)
- **MEX-44** After the finish transaction commits, the job calls the consumer's `notify(subject)` for a delivered or failed finish.
  Without it, an open page would not learn that its image has come (SP-216). (for MEX-P6)
- **MEX-140** `notify` is best-effort and never fails the job.
  Without it, a step whose work is committed would fail and be run again. (for MEX-P5)
- **MEX-45** A job ends with one reason of the closed set: `no_generator`, `not_reserved`, `not_authorized`, `gone`, `no_attempt`, `submission_unknown`, `not_sent`, `prompt_unavailable`, `stopped`, `deadline`, `job_lost`, `no_job`, `provider_failed`, `result_expired`, `result_unavailable`, `image_flagged`, `image_invalid`, `image_refused`, `image_expired`, `image_unavailable`, `stored_image_differs`, `delivery_blocked` and `not_settled`. (for MEX-P5)
- **MEX-177** No reason, log, error, record or step answer of a job carries a prompt, an image URL or a credential. (for MEX-P8)
- **MEX-46** `imageJobs.read(jobId)` returns the stored image's bytes and content type. (for MEX-P6)
- **MEX-165** When a job has no delivered image, the object is absent or its bytes differ from the recorded size or digest, `imageJobs.read` answers `not_found`. (for MEX-P6)
- **MEX-166** Where `imageJobs` is composed without the generators and the storage, it quotes and reads nothing (`not_found`). (no reason found)
- **MEX-167** `open`, `listPending` and `queueDisposals` work in every composition, so a consumer's erasure queues disposals wherever it runs. (for MEX-P7)
- **MEX-59** When the storage fails in any other way, `imageJobs.read` answers `unavailable`: the image may still be there, and the same read may succeed later.
  Without it, an image would be reported as gone because the storage was down for a moment. (for MEX-P6)

**Disposal and recovery.** Carries SP-116, SP-218 and SP-221.

- **MEX-47** `imageJobs.queueDisposals(tx, jobIds)` queues, in the consumer's transaction and with no finance lock, the stored image and provider job of each listed job that reached the provider. (for MEX-P7)
- **MEX-168** A stored image has at most one queued disposal, and it holds only the job id (which names the stored image), the provider request id, the route, and its queueing and last attempt times: no subject, account or text. (for MEX-P8)
- **MEX-48** `images.drain` works the queue longest-waiting first (since queueing for a disposal never attempted), ties by id, and records each attempt just before it starts, so a disposal that keeps failing never holds back a newer one. (for MEX-P7)
- **MEX-159** `images.drain` stops when its budget (MEX-176) is spent or the caller's signal aborts, so the pass never delays the caller's other recovery. (for MEX-P11)
- **MEX-160** A disposal ends only when the stored image is deleted (OBJ-34) and the provider confirmed its copies deleted or reports no such job (PIX-26); until then it is retried on every later pass. (for MEX-P7)
- **MEX-49** When a job stores its image after its disposal was queued, it re-arms the queue entry: its last attempt is cleared, and the late bytes are deleted on the next drain. (for MEX-P7)
- **MEX-161** A drain removes an entry only while its last attempt is still the one the drain recorded.
  Without it, an image stored during a drain would be forgotten and stay. (for MEX-P7)
- **MEX-50** `imageJobs.listPending(consumer, limit)` lists the jobs of that consumer's key not yet ended, oldest first, with their subject ids. (for MEX-P5)
- **MEX-195** `imageJobs.startPending(consumer, {rows, signal}, start)` gives `start` each job that MEX-50 lists for the consumer, at most `rows` of them, in that order.
  Without it, a job whose start was lost would stay pending for ever. (for MEX-P5)
- **MEX-196** A start that fails holds back no other, and `startPending` then fails with one error that holds every failure.
  Without it, one broken job could keep all later ones from starting. (for MEX-P5)
- **MEX-197** Once the signal aborts, `startPending` starts no further job. (for MEX-P11)

**The Workflow.** Carries SP-214, SP-215 and SP-221. Temporal runs a job's steps, so that they go on after the process that runs them is restarted.

- **MEX-198** `imageJobWorkflow` of `./workflows` is given only a job's id and runs the job's steps as their answers name them (MEX-38): authorization, submission, a status read after each poll delay on a durable timer, cancellation and finish.
  Without it, every consumer would write that order again, and could send or pay twice. (for MEX-P5, MEX-P10)
- **MEX-199** **Limit:** longest try and tries: authorization 2 min, 5; submission 2 min, 1; status read 1 min, 3; cancellation 1 min, 1; finish 5 min, 3.
  The first pause before another try is 1 s for a status read and 2 s for authorization and finish. (for MEX-P1, MEX-P11)
- **MEX-200** `createImageJobActivities(imageJobs)` gives the Activities `imageJobAuthorize`, `imageJobSubmit`, `imageJobStatus`, `imageJobCancel` and `imageJobFinish`; each runs one step of the job it is given the id of, and the steps that reach a supplier get the Activity's cancellation signal.
  A history names its Activities, so a changed name would leave a running job without them. (for MEX-P5)
- **MEX-201** A step for a job that has no record writes nothing, and the authorization and the submission answer `end`.
  Without it, a Workflow would be tried again for ever on a job that nobody has. (for MEX-P5)
- **MEX-202** `ImageJobWorkflowClient.start` starts a job's Workflow under the Workflow id its consumer supplies, on the consumer's task queue and under the name the consumer's Worker registers it with, for at most `IMAGE_JOB_LIFETIME_MS` (MEX-175). (for MEX-P5)
- **MEX-203** A start that finds a Workflow running under that id is no error and leaves it alone; an id whose Workflow has ended may be started again.
  Without it, a job could run twice at once, or never again after its Workflow failed. (for MEX-P1, MEX-P5)
- **MEX-204** `./workflows` loads no runtime code but Temporal's Workflow library.
  Temporal refuses to bundle a Workflow that reaches a database, a supplier or Node. (for MEX-P10)
- **MEX-205** `./workflows` exports `imageJobWorkflow` alone, and `./worker` exports `createImageJobActivities` and `ImageJobWorkflowClient`. (for MEX-P10)

## Owned data

The schema is `modelCall`, `modelImageJob` and `modelImageJobDisposal` in [`src/db/index.ts`](src/db/index.ts). Its privacy is covered by [privacy and erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).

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
- **MEX-51** A `model_image_job` row is identified by its id and, uniquely, by its operation, a Usage operation by foreign key. (for MEX-P1)
- **MEX-182** A delivered `model_image_job` row holds the content type, size, digest and dimensions of its stored image.
  Without them, the image could not be checked when it is read, nor its place be kept on the page (SP-213). (for MEX-P6)
- **MEX-183** The submission state is `unsent`, `sending`, `accepted`, `not_sent` or `unknown`, the state `pending`, `delivered` or `failed`, and the failure reason a value of MEX-45's set, which the table enforces.
  Without it, a job could stand in a state that no step and no recovery (MEX-50) knows, and stay open. (for MEX-P5)
- **MEX-184** Only this package writes `model_image_job`; a consumer may join it read-only. (inspection)
  Without it, other code could mark a submitted job as unsent. (for MEX-P1)
- **MEX-185** Job rows are kept after the consumer erases its subject: they hold no account and no text, and the subject id names a record the consumer deletes. (inspection)
  Without them, a job still running at the erasure could not be ended; how long ended rows stay is an [open question](#open-questions). (for MEX-P5, MEX-P8)
- **MEX-186** Only this package writes `model_image_job_disposal`. (inspection)
  Without it, an entry could be removed before its image is deleted. (for MEX-P7)
- **MEX-187** The order of the disposal queue is served by an index. (inspection) (no reason found)

## Invariants

- **MEX-26** A logical call has at most one authorized, unsettled physical attempt at a time.
  Concurrent runs of one call obtain at most one send permit. (for MEX-P1)
- **MEX-27** A call or an image job that may have been sent is settled at once at a reported or an estimated cost (MEX-13, MEX-111, MEX-40), never at zero for want of evidence: none keeps a reservation waiting for the provider.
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
- **MEX-127** A pass that found no attempt due writes no span. (no reason found)
- **MEX-128** A corrected cost above the reservation, a cost that contradicts one already reported, a cost that Usage refuses, a record of another model or host and a failed row are each logged with the attempt's id and a fixed text, never a record or an error's own text. (for MEX-P8, MEX-P9)

## Not required

- Deciding whether an account can afford the work, holding its limits and freezing it: [Usage](../../commerce/usage/REQUIREMENTS.md). This package asks before each send and obeys the answer.
- Deciding who may ask for work, whether it may still go on, and what a result means: the consumer, for example [Story Play](../../domain/story-play/REQUIREMENTS.md).
- Giving back what was held for a call that was reserved and never came to its send: [Usage](../../commerce/usage/REQUIREMENTS.md) does it when the consumer closes the operation (USG-199).
- Working out what a request costs at most, and what a reply cost: [Models](../models/REQUIREMENTS.md) for a call, [Images](../images/REQUIREMENTS.md) for an image.
- Judging whether an image is harmless: the supplier's own check, read by [Images](../images/REQUIREMENTS.md); whether more is needed is open in [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure).
- Starting recovery, cost correction and disposal: the consumer's schedule, for example [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-221).
- Funded calls that are neither one synchronous model step nor one image job.
- Webhooks and streaming status for image jobs; the provider's own scheduling.
- Persistence of tool effects: the consumer, for example [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-57).

## Open questions

### Defects to fix

Here a page above this set, or a statement of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** a submission of an image ends without a clear answer but with the supplier's number for it, and another run has ended the job meanwhile. The number is then forgotten, so the supplier is never asked to delete that image when its subject is erased. The money is right; what suffers is the erasure. Target: the number is kept and the image queued for disposal, as MEX-145 says. Decides: the tech lead, how. Waits: MEX-144, MEX-145.
- **Defect:** one lost answer throws away an image that is made and paid for. When the read of the result or the download gets no answer, the job ends at once as `result_unavailable` or `image_unavailable`, although the time of the job is not up and the same read could succeed a moment later. While an image is being made, such an answer only means to wait (MEX-150). A refusal that will never change (a 4xx other than 408 and 429) comes back from [Images](../images/REQUIREMENTS.md) as the same `unavailable` (PIX-45), so the two have to be told apart first. Target: a read that may still succeed is repeated until the job's deadline, and a lasting refusal ends the job. Decides: the tech lead, how. Waits: MEX-P4, MEX-155.
- **Defect:** the estimate for a live image is never corrected, although its supplier states the cost of each request in its billing records ([Images](../images/REQUIREMENTS.md#defects-to-fix)). Waits: MEX-P3, MEX-133.
- **Defect:** an image that the supplier could not make because of its own fault is charged at the full amount held (MEX-132), while fal [never charges a server error](https://fal.ai/docs/documentation/model-apis/faq.md). Target: a job that fal reports failed with a server error (5xx) costs nothing. A 422 may be charged, so it stays an estimate until the billing record is read; so does an order after whose answer nobody can tell whether a job was made. [Images](../images/REQUIREMENTS.md#defects-to-fix) has to tell these apart first. Decides: the tech lead, how. Waits: MEX-P3, MEX-132.
- **Defect:** what this set says is logged is printed as plain text to the process's error output, not through the application's logger. It has no common form and is not exported, so whoever searches the logs of the development group never finds it ([structured logs](../../../docs/system/observability-and-operability.md#telemetry)). Decides: the tech lead, how. Waits: MEX-P9.

### Questions for the owner

- **Needs clarification:** who learns that an image of an erased subject could not be deleted? Today the attempt is repeated at every pass without end and only a line in the log says so; if the supplier's setup was removed meanwhile, it can never succeed. By then the person will have been told that everything is gone. Choices: an alert, a page in Admin, or both. Recommended: an alert when an image has waited for more than a day. Decides: the owner. Waits: MEX-P7, MEX-160.

### For the tech lead to find out

- **Needs clarification:** is the price list to be kept with each cost? It goes with every settlement and was meant for working out a cost again; nothing was found that reads it, and [Usage](../../commerce/usage/REQUIREMENTS.md#open-questions) asks the same. Choices: keep it, so that an old cost can be explained and corrected when a price was wrong, or stop recording it. Recommended: keep it; it is a few numbers, and an estimate is worked out from them. Decides: the tech lead, once for both sets. Waits: MEX-66, USG-153.
- **Needs clarification:** may the second serialization of every request go? The permit already refuses any bytes but those the money was held for (MEX-8), and [Models](../models/REQUIREMENTS.md) promises the same bytes for the same request (MOD-48). Without MEX-4 such a call would be reserved, refused at the send and released. Recommended: remove it. Decides: the tech lead. Waits: MEX-4.
- **Needs clarification:** when do the records of calls and images go? They hold no private text, but they belong to the money records of Usage and are to go with them, not before; nothing removes them today. How long private content and payment records stay is for [privacy and data](../../../docs/product/policies/privacy-and-data.md) to say; whether what was spent on models counts as a payment record is a question for [Usage](../../commerce/usage/REQUIREMENTS.md). Decides: the tech lead. Waits: MEX-25, MEX-185.
- **Needs clarification:** what goes wrong without these five, which were found in the code without a reason? The consumer's check may only read, for a call and for an image; image jobs composed without generators and storage answer that nothing is there; a pass with nothing to correct leaves no trace; and an index serves the order of the deletions. Recommended: find the reason, or remove the statement and leave the matter to the code. Decides: the tech lead. Waits: MEX-190, MEX-130, MEX-166, MEX-127, MEX-187.
- **Needs clarification:** which tests are to prove four statements that no test reaches? The tests that name MEX-162 have one generator only, so a changed route would not be seen; no prompt or image address passes through a failing submission or acquisition in those that name MEX-177; no test tries a call record without its Usage operation or attempt (MEX-178, by inspection); and the answers in the tests carry no token counts, so MEX-192 rests on the answer being stored whole. Recommended: a case for each of them but MEX-178, whose keys the schema shows. Decides: the tech lead. Waits: MEX-162, MEX-177, MEX-178, MEX-192.
- **Needs clarification:** should an image be cancelled at the supplier as soon as its subject is erased or its requester loses access? Today that is noticed only when the image is ready, and it is paid for. The [system](../../../docs/system/durability-and-recovery.md#required-behavior) wants a cancellation to reach running work. Recommended: ask `admit` at each status read, once it is known whether a cancelled image costs less. Decides: the tech lead. Waits: MEX-39, MEX-43.
- **Needs clarification:** what happens to the money of an image when Usage refuses both its stated cost and its quote? MEX-135 ends the job, and the amount stays held with only a line in the log, which MEX-27 rules out. No case was found in which Usage would refuse the quote. Recommended: let the step fail and be run again instead of ending the job. Decides: the tech lead. Waits: MEX-27, MEX-135.
- **Needs clarification:** how is the progress of an image seen? A model call leaves a trace (MEX-53); an image job leaves none, only its record and a few log lines. Recommended: one span for each step of a job. Decides: the tech lead. Waits: MEX-P9.
- **Needs clarification:** what does a consumer receive when a step of an image job is not acknowledged? The step fails with an error of its own, and running it again continues from the record; no statement says so, as MEX-20 does for a call. Recommended: state it. Decides: the tech lead. Waits: MEX-131.
- **Needs clarification:** what does running a released call again do? MEX-62 lets it be sent under a new reservation, as the build does, and MEX-75 says that the replay answers `released`, which happens only when the same run found the call released. The set also does not say that a reservation which no longer matches ends in `held`. Recommended: say both plainly. Decides: the tech lead. Waits: MEX-97, MEX-62, MEX-75.
- **Needs clarification:** what may be lost of a cancelled answer? Only its proposed tool calls are handed back, not a text, and a crash just after the settlement loses them too ([README](README.md#known-gaps)), so that nobody records that they never ran. Decides: the tech lead. Waits: MEX-72.
- **Needs clarification:** two consumers in one Worker need distinct Activity names, because each composition registers the same ones; today one consumer serves one Worker, so this is settled when a second consumer is built. Decides: the tech lead. Waits: MEX-129.
