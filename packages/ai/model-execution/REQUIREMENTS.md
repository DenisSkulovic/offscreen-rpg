# Model execution requirements

These are the component requirements of `@offscreen/model-execution`. Statement IDs use the prefix `MEX`.

**Owns:**

- one funded provider call, end to end: a synchronous model step or an asynchronous image job. For a model step: its durable logical identity and recorded input, the per-call financial transaction sequence around one physical send, settlement from the supplier's evidence, the later correction of an estimate from the supplier's record, and the committed result; replay and recovery of that call from its records; the adapter from an agent's step request to such a call. For an image job: its record and route, reservation, authorization under the consumer's lock, the single submission, the polling schedule, the deadline and send margin, cancellation, acquisition, private storage and read-back of the image, settlement and release, the closed set of failure reasons, the disposal queue and its drain, and the list of pending jobs.

**Does not own:**

- admitting the task, opening its operation and choosing its allocations or route: the consumer does, for example [Story Play](../../domain/story-play/REQUIREMENTS.md);
- membership, cancellation policy and what a result means (including what a delivered or failed image means for the consumer's record): the consumer;
- sequencing an image job on durable timers: the consumer's Workflow adapter calls the job's functions, and this package has no Temporal dependency;
- the prompt's text: the consumer derives it at submission;
- money: [Usage](../../commerce/usage/REQUIREMENTS.md);
- the provider protocol, the wire and the supplier's evidence: [Models](../models/CONTRACT.md) for a model step, [Images](../images/REQUIREMENTS.md) for an image job; bytes: [Object Storage](../../foundation/object-storage/REQUIREMENTS.md);
- the turn loop: [Agents](../agents/REQUIREMENTS.md);
- text storage and erasure: [Text Versioning](../../foundation/text-versioning/CONTRACT.md);
- tool effects and workspaces.

## Purpose

Let any server-side consumer make a paid model call, or run an agent whose steps are paid model calls, under the guarantees of [financial integrity](../../../docs/system/financial-integrity.md#required-behavior), with or without a story. Let any server-side consumer likewise generate an image through a funded asynchronous provider job, under the same guarantees, so that the lifecycle of a paid job (reserve, authorize, submit once, poll, settle, store, deliver, dispose) has one owner and the next consumer of a generated image does not copy it. Consumers: Story Play's attempt (SP-58) and illustration (SP-208), and the standalone integration test that proves the mechanism outside a story (MEX-04).

## Required behavior

**The call and its record.** Constrained by [every side effect has a stable effect identity recorded before it happens](../../../docs/system/data-integrity.md#invariants).

- **MEX-1** `ModelCallService.runModelCall` identifies a logical call by its Usage operation and an ordinal of at least 1, which the consumer chooses. Running the same identity again is a replay of that call and never a new call.
- **MEX-2** Before anything of a call is reserved or sent, its exact input text is stored in the consumer's text scope and its deadline is fixed, in one transaction under the consumer's scope lock. A call whose input cannot be stored is not sent. A replay keeps the stored deadline.
- **MEX-3** The first call of an operation fixes the operation's text scope. A call naming another scope for that operation, or a row whose scope differs from the caller's, fails with an error before any lock, write, read or send.

**Dispatch.** Constrained by [dispatch](../../../docs/system/financial-integrity.md#required-behavior).

- **MEX-4** The request is serialized twice, and a call is sent only when both serializations are byte-identical; otherwise it fails as `model_failure` before any reservation.
- **MEX-5** A call reserves the consumer's quote for the exact wire within the operation's allocation for its route, under a reservation key unique in the operation. A replay of an earlier reservation verifies it and never reserves again. The route carries the upstream execution host, which Usage records as evidence. A route the allocation does not cover ends the call failed as `model_failure`, unsent, and is logged as a configuration fault. A refusal for an exhausted allocation (attempts or amount) ends it as `work_limit`, one for an expired operation as `deadline`, and any other final refusal as `model_failure`. A refusal as `frozen` ([USG-70](../../commerce/usage/REQUIREMENTS.md#required-behavior)) ends the call failed as `paused`, unsent.
- **MEX-6** Immediately before the send, one finance transaction takes, in order, the finance lock, the consumer's scope lock and the consumer's `admit` check, then authorizes the one send. When `admit` returns false, the reservation is released in that same transaction and the call fails as `cancelled`. Nothing is sent. An authorization refused as `frozen` releases the reservation in that transaction and the call fails as `paused`.
- **MEX-7** The consumer's `admit` is called inside the finance transaction, in both the dispatch and the settlement transaction. It reads only, makes no Usage call, and returns false when its subject no longer exists. (inspection)
- **MEX-8** A call is sent at most once per authorization, through Models with a one-use permit bound to the sha256 of the exact wire. Every stop before the send (deadline, cancellation, a refused authorization) leaves the call unsent and releases its reservation exactly once, counted as done only when Usage acknowledges it.
- **MEX-9** A call reaching its deadline before its send is never sent, and no new authorization is created for it.
- **MEX-10** Every released call was proven unsent: released before its authorization, or after it on Models' proof that nothing was sent. A later run of the same call may therefore reserve again under the next key. A call that may have been sent is never sent again.
- **MEX-11** The call path holds no database transaction open while the provider is called. (inspection)

**Provider identity and settlement.** Constrained by [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior) and [unknown is never zero](../../../docs/system/financial-integrity.md#invariants).

- **MEX-12** When Models reports the provider's effect id during the stream, the call records it in Usage (USG-24), without delaying the stream. A failed or refused record is logged without content and changes nothing else.
- **MEX-13** After the send, the call settles its attempt once, at the cost and basis `chargeOf` (MOD-42) states from the reply, the route's prices and the amount reserved, with the effect id when exactly one was seen, the provider's token counts (input, output and, where stated, cached input) and the price list. Settlement first waits for any early report of MEX-12 to finish. A settlement refused as `busy` wrote nothing and the reply is already paid for, so it is tried again in place, five times in all, each try waiting for Usage's lock; an unacknowledged commit is never tried again (MEX-20). Every warning Usage returns with a settlement (USG-25 to USG-27) is logged with the attempt's id, for a model call and an image job alike, and changes nothing.
- **MEX-14** Two different effect ids for one call settle it at the whole reservation, estimated, with a warning; the settlement says the identities contradict each other, so the attempt keeps none, the early one included, and no record is read for it; the reply is used as any other.
- **MEX-15** A sent call is settled whether or not its output is valid, erased or cancelled. Only an answer or proposals, with confirmed cleanup and no cancellation (neither the abort signal nor the consumer's `admit` in the settlement transaction), are kept as the call's accepted result. Any other result settles the call as failed (`model_failure`, `deadline` when the step reached its cutoff, or `cancelled` with the unused result returned to the consumer).
- **MEX-16** The accepted result is stored in the call's scope together with the provider-reported token counts of its step, in the transaction that settles its cost. A settlement Usage refuses keeps no result: the call answers `held` and stays open for MEX-18. (for SP-201)

**Delivery, replay and recovery.** Constrained by [a result is delivered only after the operation is clear](../../../docs/system/financial-integrity.md#required-behavior).

- **MEX-17** A replay never sends or charges again. It returns the committed result when the call is accepted and its result text is present and not erased in its scope; `failed` for a settled call and `released` for a released call. A call still authorized is first settled as in MEX-18 and then replays as `failed`, or `released` when Usage had released it. An accepted call whose result cannot be read answers `held`.
- **MEX-18** `settleOpenCalls` closes each authorized call of an operation from Usage's record of its exact physical attempt: an attempt still authorized is settled at once at the amount reserved, estimated, so a call whose process died waits for nobody; the call then ends as settled, or as released when its attempt was. It sends nothing and leaves no call open; a call whose attempt Usage does not know, or whose settlement it refuses, is an error that changes nothing. `settleOpenCallsIn` does the same inside a finance transaction its consumer holds, so the resolutions commit or roll back with the consumer's own records, and writes no span.
- **MEX-55** `reconcileCosts` corrects estimated costs from the suppliers' records. For each supplier it is given, it claims that supplier's due attempts ([USG-73](../../commerce/usage/REQUIREMENTS.md#required-behavior)), up to the caller's row limit, and commits the claim before it reads anything. It then reads each attempt's record once (MOD-22), the longest due first, with no transaction open, and records the answer in a transaction of its own: a cost corrects the attempt (USG-74), a record of another model or host ends its reads, and anything else postpones them (USG-75), a cost that Usage refuses included. It never sends a call and never reads a record twice in one pass. A row that fails leaves its attempt to a later pass and does not stop the others. The pass takes no further row once its budget is spent or the caller aborts, and a read cut short by either records nothing: those attempts are due again when their claim ends. With no supplier it does nothing.
- **MEX-20** A transition that Usage does not acknowledge, or that meets a busy database, fails with `ModelCallUnacknowledged`. Running the call again continues from the record.

**Agent steps.** For SP-58 and MEX-04.

- **MEX-21** `generateStep` turns an agent step request into a funded call and the call's accepted result into the step observation, calling the consumer's `onResult` with each call result. Failed and unsent-exhausted calls become the observation the turn treats as failed, and a `held` answer the one it treats as unknown. A call proven unsent is retried at most three times within one step. One agent turn runs per operation: the step number is the call's ordinal, so running the turn again under the same operation is its replay.

**Public surface.**

- **MEX-22** The package exports from its main entry `createModelExecutionServices`, which creates the services of funded calls (`steps.generateStep`, `openCalls.settleOpenCalls` and `openCalls.settleOpenCallsIn`, `reconciliation.reconcileCosts`), its policy constant `RECONCILIATION_BUDGET_MS` and the types its callers use, `ModelCallInput` among them, and the `modelCall` table from `./db` for the migration registry and consumers' read-only joins. For image jobs it exports `createImageJobServices` (composes the services of the job's steps from the consumer's hooks, MEX-30: `submission.authorize` and `submission.submit`, `tracking.status`, `tracking.cancel` and `tracking.finish`), `createStoredImageServices` (`images.read` and `disposals.drain`), `imageJobAllocation`, `imageJobQuote`, the policy constants `IMAGE_JOB_LIFETIME_MS` and `DISPOSAL_BUDGET_MS`, and the types of the hooks and steps; `createModelExecutionServices` also gives `imageJobs` (`open`, `listPending`, `queueDisposals`); and `modelImageJob` and `modelImageJobDisposal` from `./db`. A single funded call is a one-step turn through `generateStep`.

## Image jobs

One funded asynchronous image job: the consumer opens its Usage operation, and this package runs the job under it. Constrained by [financial integrity](../../../docs/system/financial-integrity.md#required-behavior), [every side effect has a stable effect identity](../../../docs/system/data-integrity.md#invariants), [unknown is never zero](../../../docs/system/financial-integrity.md#invariants) and [erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure). The generator is [Images](../images/REQUIREMENTS.md); the bytes are [Object Storage](../../foundation/object-storage/REQUIREMENTS.md).

**The job and its consumer.** Carries SP-212 to SP-214.

- **MEX-28** `imageJobs.open` records one job in the consumer's own transaction, after the consumer has opened its Usage operation: the operation, the consumer's key, the consumer's opaque subject id, the route (the key of the generator that will run it) and the job's deadline. A job is identified by its id and, uniquely, by its operation. The route is fixed when the job is opened; a later change of the consumer's configuration never changes which generator runs, polls, cancels or disposes of it. The operation's allocation is the one `imageJobAllocation` names: source `image`, the generator's supplier and model, and its quote.
- **MEX-29** **Limit:** an image is 1,024 by 768 pixels, so its quote is the generator's price for one megapixel; a job runs at most 10 minutes from its record, and is not sent with less than 2 minutes of that left; its Usage operation and its consumer's Workflow last at most twice that (`IMAGE_JOB_LIFETIME_MS`), so a late start still has its whole deadline; a disposal pass takes at most 30 s. **Policy:** `IMAGE_JOB_SIZE`, `IMAGE_JOB_DEADLINE_MS`, `IMAGE_JOB_LIFETIME_MS`, `IMAGE_JOB_SEND_MARGIN_MS` and `DISPOSAL_BUDGET_MS` in [`src/image-job/image-job-policy.rules.ts`](src/image-job/image-job-policy.rules.ts).
- **MEX-30** The consumer's hooks are passed in-process when the Activities are composed, and a composition that lacks any of `lock`, `admit`, `prompt`, `finish` or `notify`, or a generator or storage, fails at composition, never in the middle of a job. One consumer serves one composition. The job records only the consumer's key and the subject id the consumer chose.

> **Needs clarification:** two consumers in one Worker need distinct Activity names, because each composition registers the same Activity names; today one consumer serves one Worker, so this is settled when a second consumer is built.

- **MEX-31** Every job transaction takes the finance lock, then the consumer's `lock` for the subject. (inspection)
- **MEX-32** The consumer's `admit(tx, subject)` only reads and makes no Usage call. It answers `continue`, `stop` (the subject exists and may not continue, such as a requester who lost the capability) or `gone` (the subject no longer exists, such as an erased story). It is called in the authorization, submission, storage and finish transactions. (inspection)

**Submission.** Carries SP-214 and SP-215.

- **MEX-33** The job reserves its quote under its own execution in a Usage attempt keyed by the job. A refusal ends the job as `not_reserved` with nothing held; a transient refusal is retried, never treated as a refusal.
- **MEX-34** The job is authorized in a finance transaction in which `admit` answers `continue`. `stop` or `gone` releases the attempt unsent and ends the job; nothing is spent.
- **MEX-35** The job is submitted at most once, ever. The transition to `sending` is committed, with a fresh `admit` and the deadline margin, before anything is sent; a restarted job finds it and sends nothing. The provider's request id is recorded on the job as soon as it is known; a job that ended meanwhile keeps its state and failure, records the request id if it has none and queues the provider's job for disposal (MEX-47), since nothing will read its result.
- **MEX-36** A job whose submission outcome is unknown, whose transition another run already made, or whose attempt is not provably unsent is never submitted again: it is settled as MEX-40 says, and the job ends as `submission_unknown` (or `no_attempt`). A job proven unsent (the provider reports not sent, a refused `admit`, the margin, no prompt or a different quote) is released unsent and ends.
- **MEX-37** The prompt is the consumer's `prompt(tx, subject)` at submission and is never stored by this package, so MEX-2's recorded input does not apply to an image job. A job with no prompt, a prompt the generator refuses, or a quote that differs from the reserved amount ends unsent and released as `prompt_unavailable`.

**Waiting.** Carries SP-214.

- **MEX-38** Each step answers what the Workflow does next, so the Workflow holds no rule: `submit`, `poll` with the poll delay, `cancel`, `finish` with how the job ended, or `end`. A status read that does not answer is waiting, bounded by the deadline; a read after the deadline answers `cancel`, and the cancellation answers `finish` as timed out. A job whose request id or generator is missing finishes as lost.
- **MEX-39** A submitted job still unfinished at its deadline is cancelled at the provider (PIX-25) before the job ends as `deadline`, in one attempt; it is settled as MEX-40 says whatever the cancellation answers, and an error of the cancellation does not fail the job.

**Settlement and storage.** Carries SP-214 and SP-216.

- **MEX-40** A job that may have been submitted is settled once, when it ends: at the exact cost the supplier states, as reported, zero included; otherwise at its quote, the amount reserved, as an estimate. The supplier has no record of a job's cost to read later, so such an estimate is final: it names no effect identity (USG-68), and the request id stays on the job. A stated cost Usage refuses is logged and the job is settled at its quote instead; when that is refused too, it is logged and still ends the job.
- **MEX-41** An image the provider flagged is charged, never acquired or stored, and the job ends as `image_flagged`. An image that does not validate ends the job as `image_invalid` or the acquisition's own reason, charged and not stored.
- **MEX-42** The image is acquired only after settlement and only when `admit` (in a short transaction of its own) answers `continue`; it is stored privately under a key derived from the job id, and an object already under the key must be the same bytes (otherwise `stored_image_differs`). The job row records its content type, size, digest and dimensions.

**Finishing.** Carries SP-216 and SP-218.

- **MEX-43** The finish transaction takes the finance lock, the consumer's lock and runs `admit` and Usage's deliverability. When `admit` answers `continue`, delivery is clear and the stored image is recorded, it calls `finish(delivered)` and closes the operation delivered. On `stop`, or a delivery not clear, it closes the operation failed and calls `finish(failed, reason)`. On `gone` it closes the operation failed and calls no consumer write. Every end settles or releases the attempt first, so no funded operation is left open, and `finish` writes and cannot refuse.
- **MEX-44** After the finish transaction commits the job calls the consumer's `notify(subject)` for a delivered or failed finish. It is best-effort and never fails the job.
- **MEX-45** A job ends with one reason of the closed set: `no_generator`, `not_reserved`, `not_authorized`, `gone`, `no_attempt`, `submission_unknown`, `not_sent`, `prompt_unavailable`, `stopped`, `deadline`, `job_lost`, `no_job`, `provider_failed`, `result_expired`, `result_unavailable`, `image_flagged`, `image_invalid`, `image_refused`, `image_expired`, `image_unavailable`, `stored_image_differs`, `delivery_blocked` and `not_settled`. No reason, log or error carries a prompt, an image URL or a credential.
- **MEX-46** `images.read(jobId)` returns the stored image's bytes and content type, or `not_found` when the job has no delivered image, the object is absent or its digest differs from the recorded one.

**Disposal and recovery.** Carries SP-116, SP-218 and SP-221.

- **MEX-47** `imageJobs.queueDisposals(tx, jobIds)` queues, in the consumer's transaction and with no finance lock, the stored image and provider job of each listed job that reached the provider. A queued disposal holds only the job id (which names the stored image), the provider request id, the route, and its queueing and last attempt times: no subject, story, participant or text.
- **MEX-48** `disposals.drain` works the queue longest-waiting first (since queueing for a disposal never attempted), ties by id, records each attempt just before it starts, and stops when its budget (MEX-29) is spent or the caller's signal aborts, so a disposal that keeps failing never holds back a newer one and the pass never delays the caller's other recovery. A disposal ends only when the stored image is deleted (OBJ-34) and the provider confirmed its copies deleted or reports no such job (PIX-26); until then it is retried on every later pass.
- **MEX-49** A job that stores its image after its disposal was queued re-arms the queue entry (its last attempt is cleared). A drain removes an entry only while its last attempt is still the one the drain recorded, so a re-arm during a drain in flight keeps the entry and the late bytes are deleted on the next drain.
- **MEX-50** `imageJobs.listPending(consumer, limit)` lists the jobs of that consumer's key not yet ended, oldest first, with their subject ids, so the consumer's recovery starts the job of each one a lost start left alone; a running job is left alone, and a restart never submits a second job (MEX-35).

## Owned data

The schema is `modelCall`, `modelImageJob` and `modelImageJobDisposal` in [`src/db/index.ts`](src/db/index.ts). Its privacy is covered by [privacy and erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).

- **MEX-23** A `model_call` row is identified by its id and, uniquely, by its operation and ordinal. Its operation is a Usage operation and its physical attempt is a Usage attempt, both by foreign key. Its input and result texts are texts of its own scope, by a composite foreign key. Its reservation key is unique in its operation. Its state is one of `recorded`, `reserved`, `authorized`, `accepted`, `settled` and `released`.
- **MEX-24** Only this package writes `model_call`. A consumer may join it read-only through the operation. (inspection)
- **MEX-25** Erasing a call's scope leaves the row, its evidence and Usage's records in place and makes its texts unreadable. Settlement after erasure still happens (MEX-15).

- **MEX-51** A `model_image_job` row is identified by its id and, uniquely, by its operation, a Usage operation by foreign key. It holds the operation, the consumer's key, the consumer's subject id, the route, the submission state (`unsent`, `sending`, `accepted`, `not_sent`, `unknown`), the state (`pending`, `delivered`, `failed`), the failure reason (a value of MEX-45's set, which the table enforces), the request id, the deadline, the stored image's content type, size, digest and dimensions (all present when delivered) and its times. Only this package writes it; a consumer may join it read-only. Job rows are kept after the consumer erases its subject: they hold no story, passage, participant or text, and the subject id names a record the consumer deletes.
- **MEX-52** A `model_image_job_disposal` row is identified by its job id and holds what MEX-47 lists. Only this package writes it. Its queue order is served by an index.

## Invariants

- **MEX-26** A logical call has at most one authorized, unsettled physical attempt at a time. Concurrent runs of one call obtain at most one send permit.
- **MEX-27** A call or an image job that may have been sent is settled at once at a reported or an estimated cost (MEX-13, MEX-18, MEX-40), never at zero for want of evidence: none keeps a reservation waiting for the provider.

- **MEX-56** **Limit:** a reconciliation pass takes at most 30 s, the last read included, and its claims end 30 s after the caller's budget, so no other pass reads an attempt this one still may. **Policy:** `RECONCILIATION_BUDGET_MS` in [`src/reconciling-costs/reconciliation.types.ts`](src/reconciling-costs/reconciliation.types.ts).

## Best effort

- **MEX-53** Each run of `runModelCall` is one client span `chat <model>` of the scope `offscreen.model-execution`, a child of the span active when it starts, following the OpenTelemetry GenAI semantic conventions where one names the fact ([Storyteller attempts are observable in development](../../../docs/system/observability-and-operability.md#telemetry)). It carries the identifiers its consumer supplies as `traceAttributes`, `gen_ai.operation.name` (`chat`), `gen_ai.provider.name` (the route's supplier), `gen_ai.request.model`, `offscreen.model_call.step` (the ordinal) and `offscreen.model_call.outcome` (`accepted`, `failed`, `released`, `held`, or `error` when it threw). A run that reserves carries its `offscreen.model_call.try`, and `offscreen.model_call.dispatch` says `sent`, `not_sent` or `replayed` (answered from the record). A call Models did not send carries Models' code as `offscreen.model_call.result_code`, and one Usage refused carries Usage's reason as `offscreen.model_call.refusal`. A sent call carries:
  - the supplier's `offscreen.model_call.result` (`answer`, `proposals`, `refused`, `failed`, `unknown`, `cancelled`), its code, the number of proposed tool calls as `offscreen.model_call.proposed_calls`, and, where the supplier reports them, `gen_ai.response.id` (the first effect id) and `gen_ai.response.finish_reasons`;
  - `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens` (the reply's counts), `gen_ai.usage.cache_read.input_tokens` and `gen_ai.usage.reasoning.output_tokens`, each only where known;
  - `offscreen.model_call.settlement`, `unresolved` from the moment the call is sent until Usage holds its charge as `settled`; `offscreen.usage.cost_known`, true only together with `offscreen.usage.cost_usd`. The cost is the one this run stated to Usage; its basis, measurements and prices are read from Usage, not from the span.

  A held run says why as `offscreen.model_call.settlement_reason` when its charge or result is unresolved: `usage-refused`, `unresolved-record` (a replay) or `result-unavailable`. A `failed`, `held` or `error` run carries an error status and, as `error.type`, its failure reason, its settlement reason or Usage's refusal, and for a throw the error class (`ModelCallUnacknowledged`, `ScopeMismatch` or `exception`). The span carries no input, output or error message, and never changes the call ([telemetry never changes an outcome](../../../docs/system/observability-and-operability.md#invariants)).

- **MEX-54** A call that `settleOpenCalls` later resolves is one span `resolve model call` of the same scope, with the consumer's `traceAttributes`, `offscreen.model_call.step`, `offscreen.model_call.settlement` (`settled` or `released`), `offscreen.usage.cost_known` and, where Usage holds a cost, `offscreen.usage.cost_usd` and `gen_ai.response.id`. This span and that of MEX-53 carry no attribute the development collector does not declare, since it drops the whole span for one ([OBG-4](../../../infra/platform/observability/dev/REQUIREMENTS.md#required-behavior)).

- **MEX-57** A pass that claimed attempts of a supplier is one span `reconcile costs` of the same scope, with `gen_ai.provider.name` and the number of attempts `offscreen.reconciliation.claimed`, `.corrected`, `.unchanged` (the cost was reported already), `.postponed`, `.ended` and `.failed`; a pass that found none due writes no span. A corrected cost above the reservation, a cost that contradicts one already reported, a cost that Usage refuses, a record of another model or host and a failed row are each logged with the attempt's id and a fixed text, never a record or an error's own text.

## Not required

- Funded calls that are neither one synchronous model step nor one image job.
- Webhooks and streaming status for image jobs; the provider's own scheduling.
- Persistence of tool effects.
