# packages/ai/image-jobs requirements

- **ID prefix:** `IMJ`
- **Kind:** server package
- **Owns:** one funded asynchronous image job, from its record to its end: reservation, authorization under the consumer's lock, the single submission, polling, deadline, cancellation, settlement, private storage and read-back of the image, its deletion, the pending jobs and the Workflow that runs a job's steps.
- **Does not own:** admitting the task, opening its operation, choosing its route, the prompt's text and what a result means (the consumer, for example [Story Play](../../domain/story-play/REQUIREMENTS.md)); a job's Workflow id, task queue, registered name and when pending jobs are started again (the consumer); money ([Usage](../../commerce/usage/REQUIREMENTS.md)); the supplier's protocol ([Images](../images/REQUIREMENTS.md)); bytes ([Object Storage](../../foundation/object-storage/REQUIREMENTS.md)); paid text calls ([Model Execution](../model-execution/REQUIREMENTS.md)).

## Purpose

Let any server-side consumer generate an image through a funded asynchronous provider job, under the guarantees of [financial integrity](../../../docs/system/financial-integrity.md#required-behavior), so that the lifecycle of a paid job (reserve, authorize, submit once, poll, settle, store, deliver, dispose) has one owner and the next consumer of a generated image does not copy it.
Consumers: `@offscreen/story-play` (the illustration of a passage, SP-208), `apps/worker` (runs the Activities through Story Play) and `tools/db-migrations` (`./db`).

## Promises

- **IMJ-P1** **Never sent twice.** However often a job is repeated, restarted or left without an answer, its image is ordered from the supplier at most once.
  For: [never charged twice](../../../docs/product/policies/charges-and-spending.md#invariants), [dispatch](../../../docs/system/financial-integrity.md#required-behavior), [unknown outcomes are read, never repeated](../../../docs/system/durability-and-recovery.md#required-behavior).
- **IMJ-P2** **Nothing is sent without leave.** Before a job is sent the money for its image is held, the consumer has just said that the work may go on, and there is time left for it. What is stopped before its send costs nothing and gives its money back.
  For: [admission and dispatch](../../../docs/system/financial-integrity.md#required-behavior), [who pays and how much](../../../docs/product/policies/charges-and-spending.md#who-pays-and-how-much), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-214).
- **IMJ-P3** **Every cost is recorded at once, and set right later.** What an image cost is recorded when its job ends, also when the image is of no use. A cost that nobody stated is an estimate, never nothing, and the estimate is replaced by the supplier's own figure once that can be read.
  For: [an unknown cost is estimated, and failed attempts count](../../../docs/product/policies/charges-and-spending.md#invariants), [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior), [unknown is never zero](../../../docs/system/financial-integrity.md#invariants).
- **IMJ-P4** **Paid work is not thrown away.** A short disturbance loses no image that was paid for.
  For: [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-216).
- **IMJ-P5** **It comes to an end, and says how.** A job ends with its image or as failed for a stated reason. After a crash, a lost answer or a busy database it can be run again or closed from its record, so that nobody waits for ever and the money of work that may have been sent does not stay held.
  For: [admitted work survives](../../../docs/system/durability-and-recovery.md#required-behavior), [illustration states](../../../docs/product/experience/reading-and-choosing.md#states), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-215, SP-221).
- **IMJ-P6** **The right image, or none.** The consumer is given an image only when it is complete, not flagged by the supplier, accounted for and still wanted, and later reads back exactly the image that was stored or learns why it cannot.
  For: [illustrations](../../../docs/product/experience/reading-and-choosing.md#illustrations), [a result is delivered only after the operation is clear](../../../docs/system/financial-integrity.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-216, SP-217, SP-240).
- **IMJ-P7** **Erasure reaches what was made.** Once a consumer has erased what an image was for, no new one is made for it, and its images are deleted here and at the supplier, which is asked until it confirms. One image cannot be found at the supplier: one whose order was lost before the supplier told us its number.
  For: [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure), [erasure is not undone](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-218).
- **IMJ-P8** **Nothing private leaks.** No log, failure reason or record that outlives an erasure holds a private text, a prompt, the address of a picture or a credential, and images are stored where only the system can read them.
  For: [no private content in ordinary telemetry](../../../docs/system/privacy-and-data-lifecycle.md#invariants), [media is never at a public address](../../../docs/product/policies/privacy-and-data.md#who-sees-a-story).
- **IMJ-P9** **A wrong cost can be seen.** What was unusual about the cost of an image is logged.
  For: [the operator's investigation](../../../docs/product/experience/operator-investigation.md#required-behavior), [telemetry](../../../docs/system/observability-and-operability.md#telemetry).
- **IMJ-P10** **One way to order an image.** Any server-side package can order an image through the same small set of operations, whatever it is for, and brings only what is its own.
  For: [every provider call goes through the guarded path](../../../docs/system/financial-integrity.md#required-behavior), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-214), [migrations](../../../tools/db-migrations/REQUIREMENTS.md), [Worker](../../../apps/worker/REQUIREMENTS.md) (WRK-62).
- **IMJ-P11** **No work without end.** Every job and every pass that cleans up has a limit on its time, and waiting for a supplier never holds up anybody else's paid work.
  For: [work is bounded by construction](../../../docs/system/performance-and-capacity.md#invariants), [bounded retries](../../../docs/system/durability-and-recovery.md#bounds), [a transaction contains only store work](../../../docs/system/data-integrity.md#invariants), [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-221).

## Interface

### Offers

| Name                                                                                   | Kind      | Statements     |
| -------------------------------------------------------------------------------------- | --------- | -------------- |
| `.`: `createImageJobServices` (`submission`, `completion`), from the consumer's hooks  | function  | IMJ-75, IMJ-5  |
| `.`: `createImageJobRecordServices` (`imageJobs`), for a consumer's records and reads  | function  | IMJ-76         |
| `.`: `createStoredImageServices` (`images.drain`)                                      | function  | IMJ-75, IMJ-59 |
| `.`: `IMAGE_JOB_LIFETIME_MS`, `DISPOSAL_BUDGET_MS`                                     | constants | IMJ-75, IMJ-89 |
| `.`: `ImageJobConsumer`, `Admission`: what a consumer supplies and answers             | types     | IMJ-75, IMJ-8  |
| `./db`: `modelImageJob`, `modelImageJobDisposal`                                       | tables    | IMJ-77         |
| `./worker`: `createImageJobActivities`, `ImageJobActivities`, `ImageJobWorkflowClient` | factory   | IMJ-69, IMJ-71 |
| `./workflows`: `imageJobWorkflow`                                                      | Workflow  | IMJ-68, IMJ-74 |

### Errors

| Error                                  | Means                                                    | What changed                               | Statements             |
| -------------------------------------- | -------------------------------------------------------- | ------------------------------------------ | ---------------------- |
| A reason of IMJ-50 on a job's record   | The job ended without an image                           | The job failed and its money is closed     | IMJ-50, IMJ-47         |
| A composition that throws              | A hook, the generators or the storage is missing         | Nothing                                    | IMJ-5                  |
| A step that throws                     | The step was not acknowledged, or Usage refused it       | The job is pending; the step can run again | IMJ-12, IMJ-47, IMJ-40 |
| `not_found` from `imageJobs.read`      | There is no delivered image to give                      | Nothing: a read                            | IMJ-53, IMJ-54         |
| `unavailable` from `imageJobs.read`    | The storage did not answer; the image may still be there | Nothing: a read                            | IMJ-56                 |
| `some image jobs could not be started` | One or more starts of a pass failed                      | The other jobs were started                | IMJ-66                 |

### Configuration

None: the package reads no setting; the application passes the generators, the storage and the clock.

## Required behavior

Constrained by [financial integrity](../../../docs/system/financial-integrity.md#required-behavior), [every side effect has a stable effect identity](../../../docs/system/data-integrity.md#invariants), [unknown is never zero](../../../docs/system/financial-integrity.md#invariants) and [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure). The consumer opens a job's Usage operation, and this package runs the job under it.

### The job and its consumer

Carries SP-212 to SP-214.

- **IMJ-1** `imageJobs.open` records one job in the consumer's own transaction, after the consumer has opened its Usage operation: the operation, the consumer's key, the consumer's opaque subject id, the route (the key of the generator that will run it) and the job's deadline.
  Without it, a crash could leave a request for which no image is ever made. (for IMJ-P5)
- **IMJ-2** The route is fixed when the job is opened; a later change of the consumer's configuration never changes which generator runs, polls, cancels or disposes of it.
  Without it, a supplier would be asked about an image that another one made. (for IMJ-P5, IMJ-P7)
- **IMJ-3** The allocation of a job's operation names the source `image`, the generator's supplier and model, and its quote. (for IMJ-P2)
- **IMJ-4** `imageJobs.quote(route)` answers the quote and the allocation of the generator the composition was given for that route, or nothing when it has none.
  Without it, the consumer could not have the money for an image admitted before it is made (SP-210). (for IMJ-P2)
- **IMJ-5** If a composition lacks any of the consumer's hooks `lock`, `admit`, `prompt`, `finish` or `notify`, or a generator or storage, it fails at composition, never in the middle of a job.
  Without it, an image could be paid for and then not be delivered. (for IMJ-P5)
- **IMJ-6** The consumer's hooks are passed in-process when the Activities are composed, and one consumer serves one composition. (inspection)
  Passed in any other way, the consumer's part could not commit together with the job's. (for IMJ-P5)
- **IMJ-7** Every job transaction takes the finance lock, then the consumer's `lock` for the subject. (inspection)
  Without it, two transactions could wait for each other, or a subject could be erased while its image is being delivered. (for IMJ-P7, IMJ-P11)
- **IMJ-8** The consumer's `admit(tx, subject)` answers `continue`, `stop` (the subject exists and may not continue, such as a requester who lost the capability) or `gone` (the subject no longer exists, such as an erased one).
  Without the difference, an ended image would write into an erased subject, or an existing subject would never learn that its image failed. (for IMJ-P5, IMJ-P7)
- **IMJ-9** The consumer's `admit(tx, subject)` only reads and makes no Usage call. (inspection)
  Without it, a Usage change from inside would hold the platform's one finance lock for a second and then be refused `busy` (USG-48), and a write would be committed with an unrelated release or ending. (for IMJ-P2, IMJ-P11)

### Submission

Carries SP-214 and SP-215.

- **IMJ-10** The job reserves its quote under its own execution in a Usage attempt keyed by the job. (for IMJ-P2)
- **IMJ-11** If the reservation is refused, the job ends as `not_reserved` with nothing held. (for IMJ-P2, IMJ-P5)
- **IMJ-12** If a refusal is transient, the step is retried; it is never treated as a refusal of the job.
  Without it, an image would fail because the database was busy for a moment. (for IMJ-P5)
- **IMJ-13** The job is authorized in a finance transaction in which `admit` answers `continue`. (for IMJ-P2)
- **IMJ-14** When `admit` answers `stop` or `gone` at the authorization, the attempt is released unsent and the job ends; nothing is spent. (for IMJ-P2)
- **IMJ-15** The job is submitted at most once, ever, also when it is restarted. (for IMJ-P1)
- **IMJ-16** The transition to `sending` is committed, with a fresh `admit` and the deadline margin, before anything is sent.
  Without it, a restarted job could not know that it may have been sent. (for IMJ-P1, IMJ-P2)
- **IMJ-17** The provider's request id is recorded on the job as soon as it is known.
  Without it, nobody could fetch the image that was paid for, or have it deleted at the supplier. (for IMJ-P5, IMJ-P7)
- **IMJ-18** When a job ended before its request id was known, it keeps its state and failure, records the request id if it has none and queues the provider's job for disposal (IMJ-57), since nothing will read its result. (for IMJ-P7)
- **IMJ-19** A job whose submission outcome is unknown, whose transition another run already made, or whose attempt is not provably unsent is never submitted again, and ends as `submission_unknown` (or `no_attempt`). (for IMJ-P1, IMJ-P5)
- **IMJ-20** However a job is proven unsent, its attempt is released and the job ends as failed. (for IMJ-P2, IMJ-P5)
- **IMJ-21** The prompt of a job is what the consumer's `prompt(subject, {operationId, execution, deadline}, signal)` answers at its submission, outside any transaction; none is recorded beforehand.
  Without it, a consumer that pays for its words would hold the platform's finance lock while they are written. (for IMJ-P7, IMJ-P10)
- **IMJ-94** `prompt` is given the job's operation, the execution it is bound to, and as `deadline` the latest time the job can be sent (IMJ-88).
  Without them, the consumer could neither pay for its words from that operation nor know when they come too late. (for IMJ-P2, IMJ-P10)
- **IMJ-95** After that time the job does not call `prompt`, and ends as `deadline` at the send gate.
  Without it, a consumer whose call stays unanswered would keep the job and its money open for ever. (for IMJ-P5, IMJ-P11)
- **IMJ-96** If `prompt` throws, the submission fails and sends nothing, and the job stays pending with its attempts as they were.
  Without it, a passing fault would end an image whose words are already paid for. (for IMJ-P5)
- **IMJ-22** This package never stores a prompt. (inspection)
  Without it, there would be another copy of a private text for an erasure to find. (for IMJ-P7, IMJ-P8)
- **IMJ-23** If a job has no prompt, a prompt the generator refuses, or a quote that differs from the reserved amount, it ends unsent and released as `prompt_unavailable`. (for IMJ-P2, IMJ-P5)

### Waiting

Carries SP-214.

- **IMJ-24** Each step answers what the Workflow does next, so the Workflow holds no rule: `submit`, `poll` with the poll delay, `cancel`, `finish` with how the job ended, or `end`. (for IMJ-P10)
- **IMJ-25** The poll delay is a quarter of a second for a scripted job and five seconds otherwise.
  Without the pause, a job that waits its ten minutes would make thousands of requests, and more steps than its Workflow can hold. (for IMJ-P11)
- **IMJ-26** If a status read does not answer, the job is waiting, bounded by the deadline.
  Without it, one lost answer would throw away an image that is paid for. (for IMJ-P4)
- **IMJ-27** When a status read comes after the deadline, it answers `cancel`. (for IMJ-P11)
- **IMJ-28** When a job was cancelled at its deadline, the cancellation answers `finish` as timed out. (for IMJ-P5)
- **IMJ-29** If a job's request id or generator is missing, it finishes as lost. (for IMJ-P5)
- **IMJ-30** When a submitted job is still unfinished at its deadline, it is cancelled at the provider (PIX-25) before the job ends as `deadline`, in one attempt.
  Without it, the supplier would go on with work that nobody waits for. (for IMJ-P11)
- **IMJ-31** An error of the cancellation does not fail the step, unless the caller aborted it: the job goes on to its end as after any other answer.
  Without it, a supplier that is out of reach would leave the job open. (for IMJ-P5)

### Settlement and storage

Carries SP-214 and SP-216.

- **IMJ-32** A job that may have been submitted is settled once, when it ends: at the exact cost the supplier states, as reported, zero included. (for IMJ-P3)
- **IMJ-33** If the supplier states no exact cost, a job that may have been submitted is settled at its quote, the amount reserved, as an estimate. (for IMJ-P3)
- **IMJ-34** Where the supplier gives no figure of a job's cost to read, the estimate of the job is final: it names no effect identity (USG-68), and the request id stays on the job.
  Without it, passes would look for one in vain. (for IMJ-P3, IMJ-P11)
- **IMJ-35** If Usage refuses a stated cost, that is logged and the job is settled at its quote instead. (for IMJ-P3)
- **IMJ-36** If Usage refuses the quote too, that is logged and the job still ends.
  Without it, a person would see an image as pending for ever. (for IMJ-P5)
- **IMJ-37** Every warning Usage returns with the settlement of a job (USG-25, USG-161, USG-167) is logged with the attempt's id, and changes nothing. (for IMJ-P9)
- **IMJ-38** An image the provider flagged is charged, never acquired or stored, and the job ends as `image_flagged`. (for IMJ-P3, IMJ-P6)
- **IMJ-39** If an image does not validate, the job ends as `image_invalid` or the acquisition's own reason, charged and not stored. (for IMJ-P3, IMJ-P6)
- **IMJ-40** If the caller's abort (a Worker shutting down) cuts an answer short, of the result read or of the acquisition, that is no failure reason: the finish throws, the job stays pending and a rerun finishes it.
  Without it, every release could throw away images that are paid for. (for IMJ-P4, IMJ-P5)
- **IMJ-41** The image is acquired only after settlement and only when `admit` (in a short transaction of its own) answers `continue`. (for IMJ-P3, IMJ-P7)
- **IMJ-42** The image is stored privately under a key derived from the job id.
  Without it, an image could be seen at a public address, or not be found when its subject is erased. (for IMJ-P7, IMJ-P8)
- **IMJ-43** If an object is already stored under the job's key, it is the same bytes, or the job ends as `stored_image_differs`. (for IMJ-P6)

### Finishing and reading

Carries SP-216 and SP-218.

- **IMJ-44** When, in the finish transaction, `admit` answers `continue`, Usage says that delivery is clear and the stored image is recorded, the job calls `finish(delivered)` and closes the operation delivered. (for IMJ-P6)
- **IMJ-45** On `stop`, or a delivery not clear, the finish transaction closes the operation failed and calls `finish(failed, reason)`. (for IMJ-P5, IMJ-P6)
- **IMJ-46** On `gone`, the finish transaction closes the operation failed and calls no consumer write.
  Without it, an erased subject would be written to again. (for IMJ-P5, IMJ-P7)
- **IMJ-47** If Usage does not release the attempt of an unsent job, or does not close the operation of a job that ends, the step fails and the job does not end.
  Without it, an image would count as over while its money stays held. (for IMJ-P2, IMJ-P5)
- **IMJ-93** A job that fails, also when its subject is gone, first settles at its reservation, as an estimate, every other attempt of its operation that is still authorized.
  Without it, a call of the consumer whose result is unknown would stay held for good. (for IMJ-P2, IMJ-P3)
- **IMJ-48** The consumer's `finish` writes and cannot refuse. (inspection)
  Without it, a job that is over and paid for could not be closed. (for IMJ-P5)
- **IMJ-49** After the finish transaction commits, the job calls the consumer's `notify(subject)` for a delivered or failed finish.
  Without it, an open page would not learn that its image has come (SP-216). (for IMJ-P6)
- **IMJ-50** A job ends with one reason of the closed set: `no_generator`, `not_reserved`, `not_authorized`, `gone`, `no_attempt`, `submission_unknown`, `not_sent`, `prompt_unavailable`, `stopped`, `deadline`, `job_lost`, `no_job`, `provider_failed`, `result_expired`, `result_unavailable`, `image_flagged`, `image_invalid`, `image_refused`, `image_expired`, `image_unavailable`, `stored_image_differs`, `delivery_blocked` and `not_settled`. (for IMJ-P5)
- **IMJ-51** No reason, log, error, record or step answer of a job carries a prompt, an image URL or a credential. (for IMJ-P8)
- **IMJ-52** `imageJobs.read(jobId)` returns the stored image's bytes and content type. (for IMJ-P6)
- **IMJ-53** When a job has no delivered image, the object is absent or its bytes differ from the recorded size or digest, `imageJobs.read` answers `not_found`. (for IMJ-P6)
- **IMJ-54** Where `imageJobs` is composed without the generators and the storage, it quotes and reads nothing (`not_found`).
  Without it, an application without a supplier's setup or a storage would offer an image that nothing there can make, or fail where it is asked for one. (for IMJ-P5, IMJ-P10)
- **IMJ-55** `open`, `listPending` and `queueDisposals` work in every composition, so a consumer's erasure queues disposals wherever it runs. (for IMJ-P7)
- **IMJ-56** When the storage fails in any other way, `imageJobs.read` answers `unavailable`: the image may still be there, and the same read may succeed later.
  Without it, an image would be reported as gone because the storage was down for a moment. (for IMJ-P6)

### Disposal and recovery

Carries SP-116, SP-218 and SP-221.

- **IMJ-57** `imageJobs.queueDisposals(tx, jobIds)` queues, in the consumer's transaction and with no finance lock, the stored image and provider job of each listed job that reached the provider. (for IMJ-P7)
- **IMJ-58** A stored image has at most one queued disposal, and it holds only the job id and its queueing and last attempt times: no subject, account or text.
  The job id names the stored image, and the job's record holds the provider's request id and the route. (for IMJ-P8)
- **IMJ-59** `images.drain` works the queue longest-waiting first (since queueing for a disposal never attempted), ties by id, and records each attempt just before it starts, so a disposal that keeps failing never holds back a newer one. (for IMJ-P7)
- **IMJ-60** `images.drain` stops when its budget (IMJ-90) is spent or the caller's signal aborts, so the pass never delays the caller's other recovery. (for IMJ-P11)
- **IMJ-61** A disposal ends only when the stored image is deleted (OBJ-34) and the provider confirmed its copies deleted or reports no such job (PIX-26); until then it is retried on every later pass. (for IMJ-P7)
- **IMJ-62** When a job stores its image after its disposal was queued, it re-arms the queue entry: its last attempt is cleared, and the late bytes are deleted on the next drain. (for IMJ-P7)
- **IMJ-63** A drain removes an entry only while its last attempt is still the one the drain recorded.
  Without it, an image stored during a drain would be forgotten and stay. (for IMJ-P7)
- **IMJ-64** `imageJobs.listPending(consumer, limit)` lists the jobs of that consumer's key not yet ended, oldest first, with their subject ids. (for IMJ-P5)
- **IMJ-65** `imageJobs.startPending(consumer, {rows, signal}, start)` gives `start` each job that IMJ-64 lists for the consumer, at most `rows` of them, in that order.
  Without it, a job whose start was lost would stay pending for ever. (for IMJ-P5)
- **IMJ-66** A start that fails holds back no other, and `startPending` then fails with one error that holds every failure.
  Without it, one broken job could keep all later ones from starting. (for IMJ-P5)
- **IMJ-67** Once the signal aborts, `startPending` starts no further job. (for IMJ-P11)

### The Workflow

Carries SP-214, SP-215 and SP-221. Temporal runs a job's steps, so that they go on after the process that runs them is restarted.

- **IMJ-68** `imageJobWorkflow` of `./workflows` is given only a job's id and runs the job's steps as their answers name them (IMJ-24): authorization, submission, a status read after each poll delay on a durable timer, cancellation and finish.
  Without it, every consumer would write that order again, and could send or pay twice. (for IMJ-P5, IMJ-P10)
- **IMJ-69** `createImageJobActivities(imageJobs)` gives the Activities `imageJobAuthorize`, `imageJobSubmit`, `imageJobStatus`, `imageJobCancel` and `imageJobFinish`; each runs one step of the job it is given the id of, and the steps that reach a supplier get the Activity's cancellation signal.
  A history names its Activities, so a changed name would leave a running job without them. (for IMJ-P5)
- **IMJ-70** A step for a job that has no record writes nothing, and the authorization and the submission answer `end`.
  Without it, a Workflow would be tried again for ever on a job that nobody has. (for IMJ-P5)
- **IMJ-71** `ImageJobWorkflowClient.start` starts a job's Workflow under the Workflow id its consumer supplies, on the consumer's task queue and under the name the consumer's Worker registers it with, for at most `IMAGE_JOB_LIFETIME_MS` (IMJ-89). (for IMJ-P5)
- **IMJ-72** A start that finds a Workflow running under that id is no error and leaves it alone; an id whose Workflow has ended may be started again.
  Without it, a job could run twice at once, or never again after its Workflow failed. (for IMJ-P1, IMJ-P5)
- **IMJ-73** `./workflows` loads no runtime code but Temporal's Workflow library.
  Temporal refuses to bundle a Workflow that reaches a database, a supplier or Node. (for IMJ-P10)
- **IMJ-74** `./workflows` exports `imageJobWorkflow` alone, and `./worker` exports `createImageJobActivities` and `ImageJobWorkflowClient`. (for IMJ-P10)

### Public surface

- **IMJ-75** The main entry exports `createImageJobServices` (`submission.authorize`, `submission.submit`, `submission.status`, `completion.cancel` and `completion.finish`, from the consumer's hooks, IMJ-5), `createStoredImageServices` (`images.drain`), the policy constants `IMAGE_JOB_LIFETIME_MS` and `DISPOSAL_BUDGET_MS`, and the types of the hooks. (for IMJ-P10)
- **IMJ-76** The main entry also exports `createImageJobRecordServices`, whose `imageJobs` (`quote`, `open`, `listPending`, `startPending`, `queueDisposals`, `read`) use the image generators by route key and the storage the application passes, when it has them (IMJ-1, IMJ-52). (for IMJ-P10)
- **IMJ-77** `./db` exports the tables `modelImageJob` and `modelImageJobDisposal`, for the migration registry and consumers' read-only joins. (for IMJ-P10)

## Services

Five services, because a consumer opens, lists and reads jobs without the supplier or the hooks that running one needs, and a job's submission, its end and its stored image have different transactions.

| Service                      | Responsible for                                                          | Statements                                                                                                                                                     | May call                                           | Not its job                                |
| ---------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------ |
| `ImageJobRecordsService`     | What a consumer asks of its jobs' records and images                     | IMJ-1, IMJ-52, IMJ-57, IMJ-64, IMJ-56, IMJ-2, IMJ-3, IMJ-4, IMJ-53, IMJ-54, IMJ-55, IMJ-65, IMJ-66, IMJ-67                                                     | none                                               | Paying, or anything a consumer's hooks say |
| `ImageJobTransactionService` | A job's locked transaction with its consumer, its money and how it fails | IMJ-5, IMJ-7, IMJ-8, IMJ-6, IMJ-9, IMJ-19, IMJ-32, IMJ-49, IMJ-50, IMJ-45, IMJ-46, IMJ-47, IMJ-48, IMJ-92, IMJ-37, IMJ-93                                      | none                                               | Talking to the supplier                    |
| `ImageJobSubmissionService`  | Submitting a job once and checking its progress                          | IMJ-10, IMJ-13, IMJ-15, IMJ-21, IMJ-24, IMJ-11, IMJ-14, IMJ-16, IMJ-17, IMJ-18, IMJ-20, IMJ-22, IMJ-23, IMJ-25, IMJ-26, IMJ-27, IMJ-29, IMJ-94, IMJ-95, IMJ-96 | `ImageJobTransactionService`                       | Delivery                                   |
| `ImageJobCompletionService`  | Stopping a job, or settling and delivering it                            | IMJ-30, IMJ-38, IMJ-41, IMJ-44, IMJ-33, IMJ-34, IMJ-35, IMJ-36, IMJ-28, IMJ-31, IMJ-39, IMJ-40                                                                 | `ImageJobTransactionService`, `StoredImageService` | Submitting                                 |
| `StoredImageService`         | Storing and deleting images                                              | IMJ-59, IMJ-62, IMJ-42, IMJ-43, IMJ-60, IMJ-61, IMJ-63                                                                                                         | none                                               | Paying                                     |

IMJ-58, IMJ-77, IMJ-75, IMJ-76, IMJ-87, IMJ-88, IMJ-89, IMJ-90, IMJ-51, IMJ-68, IMJ-91, IMJ-69, IMJ-70, IMJ-71, IMJ-72, IMJ-73, IMJ-74, the statements on owned data, IMJ-85 and IMJ-86 hold for the package as a whole.

## Files

| Folder       | Holds                                                                                                       | May import from               |
| ------------ | ----------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `./`         | The job: its services, record, transaction, shapes, limits and decisions; the public surface and the wiring | `db/`, `db/tables/`, `money/` |
| `db/`        | The closed set that the tables enforce                                                                      | none                          |
| `db/tables/` | The tables                                                                                                  | `db/`                         |
| `money/`     | What a settlement of a job's attempt states                                                                 | none                          |
| `worker/`    | A job's Workflow, its Activities and the start of the Workflow; `./worker` and `./workflows`                | `./`                          |

| File                                    | Its job                                                                                                                            | Must not hold                                                                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `index.ts`                              | The package's named exports (IMJ-75)                                                                                               | Construction, which is `image-jobs.module.ts`                                                                                                          |
| `image-jobs.module.ts`                  | The three `create…Services` functions that construct and connect the services                                                      | A choice made from a value of a job: its service                                                                                                       |
| `db/tables/index.ts`                    | The `./db` entry: the two tables                                                                                                   | A table declaration, which is its `*.table.ts`                                                                                                         |
| `db/tables/image-job.table.ts`          | `model_image_job` (IMJ-78)                                                                                                         | The list of failure reasons: `db/image-job-failure.types.ts`                                                                                           |
| `db/tables/image-job-disposal.table.ts` | `model_image_job_disposal` (IMJ-58)                                                                                                | The queue's reads and writes: `image-job.repository.ts`                                                                                                |
| `db/image-job-failure.types.ts`         | The closed set of job failure reasons (IMJ-50), which the table's check repeats                                                    | When a reason applies: `image-job-step.rules.ts`                                                                                                       |
| `db/tables/timestamp.table.ts`          | The one column shape of a time                                                                                                     | A table                                                                                                                                                |
| `money/attempt-outcome.rules.ts`        | What a settlement states: the estimate at the reservation, the stated cost, decimal USD and the text of Usage's warnings           | A Usage call: `image-job-transaction.service.ts`                                                                                                       |
| `image-job-records.service.ts`          | `ImageJobRecordsService`: quoting, opening, listing and queuing job records and reading a delivered image                          | A job's transaction, money or consumer: `image-job-transaction.service.ts`                                                                             |
| `image-job-transaction.service.ts`      | `ImageJobTransactionService`: a job's locked transaction, what it asks and tells the consumer, its Usage money and its failing end | Talking to the supplier, storing or deleting an image: `image-job-submission.service.ts`, `image-job-completion.service.ts`, `stored-image.service.ts` |
| `image-job.repository.ts`               | Reads and writes of the job records and of the disposal queue                                                                      | Opening a transaction: the service that owns the step                                                                                                  |
| `image-job.types.ts`                    | The consumer's hooks, the Workflow's steps and the shapes of a job's transaction and end                                           | The list of failure reasons: `db/image-job-failure.types.ts`                                                                                           |
| `image-job.errors.ts`                   | The error of a job transaction not acknowledged                                                                                    | A job's failure reason, which is stored, not thrown                                                                                                    |
| `job-notice.state.ts`                   | Whether one transaction told the consumer the job's end                                                                            | Anything that outlives the transaction                                                                                                                 |
| `image-job-policy.rules.ts`             | A job's limits, quote, allocation and derived keys (IMJ-86)                                                                        | Decisions on the answers of the consumer or supplier: `image-job-step.rules.ts`                                                                        |
| `image-job-step.rules.ts`               | What the consumer's and supplier's answers mean for the next step of a job                                                         | A limit or key: `image-job-policy.rules.ts`                                                                                                            |
| `image-job-composition.rules.ts`        | What a composition must supply (IMJ-5)                                                                                             | Constructing anything: `image-jobs.module.ts`                                                                                                          |
| `image-job-submission.service.ts`       | `ImageJobSubmissionService`: authorize, the one submission and the status read                                                     | Cancelling or finishing: `image-job-completion.service.ts`                                                                                             |
| `image-job-completion.service.ts`       | `ImageJobCompletionService`: cancel, settle, deliver or fail                                                                       | Storage calls: `stored-image.service.ts`                                                                                                               |
| `stored-image.service.ts`               | `StoredImageService`: storing a job's image once and draining the disposal queue                                                   | Reading a delivered image (`image-job-records.service.ts`), settling or delivering (`image-job-completion.service.ts`)                                 |
| `worker/index.ts`                       | The `./worker` entry: what a consumer composes a Worker and starts a job with (IMJ-74)                                             | Logic; the Workflow, which is its own entry                                                                                                            |
| `worker/image-job.workflow.ts`          | The `./workflows` entry: the Activities in the order their answers name, with the timer and each Activity's limits                 | A rule of the job (`image-job-step.rules.ts`); anything Temporal's sandbox refuses                                                                     |
| `worker/image-job.activities.ts`        | `createImageJobActivities`: each step of a job as an Activity, with its cancellation signal (IMJ-69)                               | What a step does (`image-job-submission.service.ts`, `image-job-completion.service.ts`)                                                                |
| `worker/image-job-workflow.client.ts`   | `ImageJobWorkflowClient`: the start of a job's Workflow in Temporal (IMJ-71, IMJ-72)                                               | Which jobs are pending (`image-job-records.service.ts`); a consumer's Workflow id                                                                      |

## Owned data

The schema is `modelImageJob` and `modelImageJobDisposal` in [`src/db/tables/index.ts`](src/db/tables/index.ts). Its privacy is covered by [privacy and erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).

| Data                       | Kept until                                    | Erased by                            | Statements             |
| -------------------------- | --------------------------------------------- | ------------------------------------ | ---------------------- |
| `model_image_job`          | No end is set yet                             | Nothing: it holds no account or text | IMJ-78, IMJ-82         |
| `model_image_job_disposal` | The image is deleted here and at the supplier | `images.drain`                       | IMJ-61, IMJ-83         |
| The stored images          | The consumer queues their disposal            | `images.drain`                       | IMJ-57, IMJ-42, IMJ-61 |

- **IMJ-78** A `model_image_job` row is identified by its id and, uniquely, by its operation, a Usage operation by foreign key. (for IMJ-P1)
- **IMJ-79** A delivered `model_image_job` row holds the content type, size, digest and dimensions of its stored image.
  Without them, the image could not be checked when it is read, nor its place be kept on the page (SP-213). (for IMJ-P6)
- **IMJ-80** The submission state is `unsent`, `sending`, `accepted`, `not_sent` or `unknown`, the state `pending`, `delivered` or `failed`, and the failure reason a value of IMJ-50's set, which the table enforces.
  Without it, a job could stand in a state that no step and no recovery (IMJ-64) knows, and stay open. (for IMJ-P5)
- **IMJ-81** Only this package writes `model_image_job`; a consumer may join it read-only. (inspection)
  Without it, other code could mark a submitted job as unsent. (for IMJ-P1)
- **IMJ-82** Job rows are kept after the consumer erases its subject: they hold no account and no text, and the subject id names a record the consumer deletes. (inspection)
  Without them, a job still running at the erasure could not be ended; how long ended rows stay is an [open question](#open-questions). (for IMJ-P5, IMJ-P8)
- **IMJ-83** Only this package writes `model_image_job_disposal`. (inspection)
  Without it, an entry could be removed before its image is deleted. (for IMJ-P7)
- **IMJ-84** The order of the disposal queue is served by an index. (inspection)
  Without it, every pass would read and sort the whole queue to take its few entries, and the queue grows for as long as a supplier does not confirm. (for IMJ-P11)

## Invariants

- **IMJ-85** A job that may have been sent is settled at once at a reported or an estimated cost (IMJ-32), never at zero for want of evidence: none keeps a reservation waiting for the provider.
  Without it, a cost that Usage refuses twice could leave the money held. (for IMJ-P3)

## Bounds

- **IMJ-86** **Limit:** an image is 1,024 by 768 pixels, so its quote is the generator's price for one megapixel.
  **Policy** for the limits of a job: `IMAGE_JOB_SIZE`, `IMAGE_JOB_DEADLINE_MS`, `IMAGE_JOB_LIFETIME_MS`, `IMAGE_JOB_SEND_MARGIN_MS` and `DISPOSAL_BUDGET_MS` in [`src/image-job-policy.rules.ts`](src/image-job-policy.rules.ts). (for IMJ-P2)
- **IMJ-87** **Limit:** a job runs at most 10 minutes from its record. (for IMJ-P11)
- **IMJ-88** **Limit:** a job is not sent with less than 2 minutes of its time left.
  Without it, an image would be paid for that has no time left to arrive. (for IMJ-P2)
- **IMJ-89** **Limit:** a job's Usage operation and its Workflow last at most twice its 10 minutes (`IMAGE_JOB_LIFETIME_MS`), so a late start still has its whole deadline. (inspection) (for IMJ-P5, IMJ-P11)
- **IMJ-90** **Limit:** a disposal pass takes at most 30 s. (inspection) (for IMJ-P11)
- **IMJ-91** **Limit:** longest try and tries: authorization 2 min, 5; submission 3 min, 3; status read 1 min, 3; cancellation 1 min, 1; finish 5 min, 3.
  The first pause before another try is 1 s for a status read, 5 s for submission and 2 s for authorization and finish. (for IMJ-P1, IMJ-P11)

## Best effort

- **IMJ-92** `notify` is best-effort and never fails the job.
  Without it, a step whose work is committed would fail and be run again. (for IMJ-P5)

## Concerns

| Concern                   | Answer                                                                                    |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| Authorization             | IMJ-8, IMJ-13, IMJ-14: the consumer decides who may ask and whether the work may go on.   |
| Untrusted input           | IMJ-38, IMJ-39, IMJ-43: what the supplier answers is checked before it is kept.           |
| Secrets and personal data | IMJ-22, IMJ-58, IMJ-51, IMJ-82                                                            |
| Concurrent calls          | IMJ-7, IMJ-15, IMJ-63, IMJ-72                                                             |
| Repetition and retry      | IMJ-15, IMJ-19, IMJ-16, IMJ-72                                                            |
| A dependency fails        | IMJ-12, IMJ-35, IMJ-36, IMJ-47, IMJ-26, IMJ-31, IMJ-56                                    |
| Atomicity                 | IMJ-1, IMJ-44, IMJ-16                                                                     |
| Retention and erasure     | IMJ-57, IMJ-59, IMJ-62, IMJ-82                                                            |
| Telemetry                 | IMJ-37, IMJ-51; how the progress of a job is seen is an [open question](#open-questions). |
| Paid or external calls    | IMJ-10, IMJ-15, IMJ-32                                                                    |

## Not required

- Deciding whether an account can afford the work, holding its limits and freezing it: [Usage](../../commerce/usage/REQUIREMENTS.md). This package asks before each send and obeys the answer.
- Deciding who may ask for work, whether it may still go on, and what a result means: the consumer, for example [Story Play](../../domain/story-play/REQUIREMENTS.md).
- Working out what an image costs at most: [Images](../images/REQUIREMENTS.md).
- Judging whether an image is harmless: the supplier's own check, read by [Images](../images/REQUIREMENTS.md); whether more is needed is open in [privacy and data lifecycle](../../../docs/system/privacy-and-data-lifecycle.md#erasure).
- Starting recovery and disposal: the consumer's schedule, for example [Story Play](../../domain/story-play/REQUIREMENTS.md) (SP-221).
- Paid text calls: [Model Execution](../model-execution/REQUIREMENTS.md).
- Webhooks and streaming status; the supplier's own scheduling.

## Open questions

### Defects to fix

Here a page above this set, or a statement of it, says one thing and the build does another. The target is settled; only the way there is open.

- **Defect:** a submission of an image ends without a clear answer but with the supplier's number for it, and another run has ended the job meanwhile. The number is then forgotten, so the supplier is never asked to delete that image when its subject is erased. The money is right; what suffers is the erasure. Target: the number is kept and the image queued for disposal, as IMJ-18 says. Decides: the tech lead, how. Waits: IMJ-17, IMJ-18.
- **Defect:** one lost answer throws away an image that is made and paid for. When the read of the result or the download gets no answer, the job ends at once as `result_unavailable` or `image_unavailable`, although the time of the job is not up and the same read could succeed a moment later. While an image is being made, such an answer only means to wait (IMJ-26). A refusal that will never change (a 4xx other than 408 and 429) comes back from [Images](../images/REQUIREMENTS.md) as the same `unavailable` (PIX-45), so the two have to be told apart first. Target: a read that may still succeed is repeated until the job's deadline, and a lasting refusal ends the job. Decides: the tech lead, how. Waits: IMJ-P4, IMJ-39.
- **Defect:** the estimate for a live image is never corrected, although its supplier states the cost of each request in its billing records ([Images](../images/REQUIREMENTS.md#defects-to-fix)). Waits: IMJ-P3, IMJ-34.
- **Defect:** an image that the supplier could not make because of its own fault is charged at the full amount held (IMJ-33), while fal [never charges a server error](https://fal.ai/docs/documentation/model-apis/faq.md). Target: a job that fal reports failed with a server error (5xx) costs nothing. A 422 may be charged, so it stays an estimate until the billing record is read; so does an order after whose answer nobody can tell whether a job was made. [Images](../images/REQUIREMENTS.md#defects-to-fix) has to tell these apart first. Decides: the tech lead, how. Waits: IMJ-P3, IMJ-33.
- **Defect:** what this set says is logged is printed as plain text to the process's error output, not through the application's logger. It has no common form and is not exported, so whoever searches the logs of the development group never finds it ([structured logs](../../../docs/system/observability-and-operability.md#telemetry)). Decides: the tech lead, how. Waits: IMJ-P9.
- **Defect:** the check before the send refuses a job without first asking whether another run has marked it as being sent. If two runs overlap there, the second releases the money as not sent and fails the job, although the first may have sent it. Decides: the tech lead, how. Waits: IMJ-P1, IMJ-16, IMJ-19 ([#233](https://github.com/DenisSkulovic/offscreen-rpg/issues/233)).
- **Defect:** a deletion at the supplier that keeps failing is tried again without end, and only a line in the log says so. Target: an alert, decided by the owner, when an image has waited more than one day for its deletion; it names the job and holds nothing private, and comes after the common way of raising alerts ([#313](https://github.com/DenisSkulovic/offscreen-rpg/issues/313)). Decides: the tech lead, how. Waits: IMJ-P7, IMJ-61 ([#233](https://github.com/DenisSkulovic/offscreen-rpg/issues/233)).

### Questions for the owner

### For the tech lead to find out

- **Needs clarification:** when do the records of images go? They hold no private text, but they belong to the money records of Usage and are to go with them, not before; nothing removes them today. How long private content and payment records stay is for [privacy and data](../../../docs/product/policies/privacy-and-data.md) to say. Decides: the tech lead. Waits: IMJ-82.
- **Needs clarification:** which tests are to prove two statements that no test reaches? The tests that name IMJ-2 have one generator only, so a changed route would not be seen; and no prompt or image address passes through a failing submission or acquisition in those that name IMJ-51. Recommended: a case for each. Decides: the tech lead. Waits: IMJ-2, IMJ-51.
- **Needs clarification:** should an image be cancelled at the supplier as soon as its subject is erased or its requester loses access? Today that is noticed only when the image is ready, and it is paid for. The [system](../../../docs/system/durability-and-recovery.md#required-behavior) wants a cancellation to reach running work. Recommended: ask `admit` at each status read, once it is known whether a cancelled image costs less. Decides: the tech lead. Waits: IMJ-30, IMJ-44.
- **Needs clarification:** what happens to the money of an image when Usage refuses both its stated cost and its quote? IMJ-36 ends the job, and the amount stays held with only a line in the log, which IMJ-85 rules out. No case was found in which Usage would refuse the quote. Recommended: let the step fail and be run again instead of ending the job. Decides: the tech lead. Waits: IMJ-85, IMJ-36.
- **Needs clarification:** how is the progress of an image seen? A job leaves only its record and a few log lines. Recommended: one span for each step of a job. Decides: the tech lead. Waits: IMJ-P9.
- **Needs clarification:** what does a consumer receive when a step of a job is not acknowledged? The step fails with an error of its own, and running it again continues from the record; no statement says so. Recommended: state it. Decides: the tech lead. Waits: IMJ-12.
- **Needs clarification:** two consumers in one Worker need distinct Activity names, because each composition registers the same ones; today one consumer serves one Worker, so this is settled when a second consumer is built. Decides: the tech lead. Waits: IMJ-6.
