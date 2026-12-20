# Model execution requirements

These are the component requirements of `@offscreen/model-execution`. Statement IDs use the prefix `MEX`.

**Owns:**

- one funded model call, end to end: its durable logical identity and recorded input, the per-call financial transaction sequence around one physical send, settlement from the supplier's evidence, and the committed result;
- replay and recovery of that call from its records;
- the adapter from an agent's step request to such a call.

**Does not own:**

- admitting the task, opening its operation and choosing its allocations or route: the consumer does, for example [Story Play](../../domain/story-play/REQUIREMENTS.md);
- membership, cancellation policy and what a result means: the consumer;
- money: [Usage](../../commerce/usage/REQUIREMENTS.md);
- the provider protocol, the wire and the supplier's evidence: [Models](../models/CONTRACT.md);
- the turn loop: [Agents](../agents/REQUIREMENTS.md);
- text storage and erasure: [Text Versioning](../../foundation/text-versioning/CONTRACT.md);
- tool effects and workspaces.

## Purpose

Let any server-side consumer make a paid model call, or run an agent whose steps are paid model calls, under the guarantees of [financial integrity](../../../docs/system/financial-integrity.md#required-behavior), with or without a story. Consumers: Story Play's attempt (SP-58), and the standalone integration test that proves the mechanism outside a story (MEX-04).

## Required behavior

**The call and its record.** Constrained by [every side effect has a stable effect identity recorded before it happens](../../../docs/system/data-integrity.md#invariants).

- **MEX-1** `runModelCall` identifies a logical call by its Usage operation and an ordinal of at least 1, which the consumer chooses. Running the same identity again is a replay of that call and never a new call.
- **MEX-2** Before anything of a call is reserved or sent, its exact input text is stored in the consumer's text scope and its deadline is fixed, in one transaction under the consumer's scope lock. A call whose input cannot be stored is not sent. A replay keeps the stored deadline.
- **MEX-3** The first call of an operation fixes the operation's text scope. A call naming another scope for that operation, or a row whose scope differs from the caller's, fails with an error before any lock, write, read or send.

**Dispatch.** Constrained by [dispatch](../../../docs/system/financial-integrity.md#required-behavior).

- **MEX-4** The request is serialized twice, and a call is sent only when both serializations are byte-identical; otherwise it fails as `model_failure` before any reservation.
- **MEX-5** A call reserves the consumer's quote for the exact wire within the operation's allocation for its route, under a reservation key unique in the operation. A replay of an earlier reservation verifies it and never reserves again. The route carries the upstream execution host, which Usage records as evidence. A route the allocation does not cover ends the call failed as `model_failure`, unsent, and is logged as a configuration fault.
- **MEX-6** Immediately before the send, one finance transaction takes, in order, the finance lock, the consumer's scope lock and the consumer's `admit` check, then authorizes the one send. When `admit` returns false, the reservation is released in that same transaction and the call fails as `cancelled`. Nothing is sent.
- **MEX-7** The consumer's `admit` is called inside the finance transaction, in both the dispatch and the settlement transaction. It reads only, makes no Usage call, and returns false when its subject no longer exists. (inspection)
- **MEX-8** A call is sent at most once per authorization, through Models with a one-use permit bound to the sha256 of the exact wire. Every stop before the send (deadline, cancellation, a refused authorization) leaves the call unsent and releases its reservation exactly once, counted as done only when Usage acknowledges it.
- **MEX-9** A call reaching its deadline before its send is never sent, and no new authorization is created for it.
- **MEX-10** Every released call was proven unsent: released before its authorization, or after it on Models' proof that nothing was sent. A later run of the same call may therefore reserve again under the next key. A call that may have been sent is never sent again.
- **MEX-11** The call path holds no database transaction open while the provider is called. (inspection)

**Provider identity and settlement.** Constrained by [settlement and delivery](../../../docs/system/financial-integrity.md#required-behavior) and [unknown is never zero](../../../docs/system/financial-integrity.md#invariants).

- **MEX-12** When Models reports the provider's effect id during the stream, the call reports it to Usage as an `unknown` outcome carrying that id, without delaying the stream. A failed report is logged without content and changes nothing else.
- **MEX-13** After the send, the call reports every outcome the supplier's evidence supports to Usage. A qualified charge with exactly one effect id is reported as charged with its token measurements; anything else is reported as unknown, never as zero. Settlement first waits for any early report of MEX-12 to finish.
- **MEX-14** Two different effect ids for one call leave its charge unresolved and the call held. A later report never clears that conflict.
- **MEX-15** A sent call is settled whether or not its output is valid, erased or cancelled. Only an answer or proposals, with confirmed cleanup, qualified evidence and no cancellation (neither the abort signal nor the consumer's `admit` in the settlement transaction), are kept as the call's accepted result. Any other result settles the call as failed (`model_failure`, or `cancelled` with the unused result returned to the consumer).
- **MEX-16** The accepted result is stored in the call's scope together with the provider-reported token counts of its step, in the settlement transaction, and only when Usage reports that exact physical attempt clear. Otherwise the call is held. (for SP-201)

**Delivery, replay and recovery.** Constrained by [a result is delivered only after the operation is clear](../../../docs/system/financial-integrity.md#required-behavior).

- **MEX-17** A replay never sends or charges again. It returns the committed result when the call is accepted, its result text is present and not erased in its scope, and Usage reports its physical attempt clear; `failed` for a settled call, `released` for a released call, and `held` otherwise.
- **MEX-18** `resolveOpenCalls` resolves each authorized or held call of an operation from Usage's record of its exact physical attempt: settled when clear, released when released. It sends nothing and leaves a call held while Usage's record is unknown. It reports whether every call is known.
- **MEX-19** `everyCallAccepted` reports whether every call of an operation holds its accepted result.
- **MEX-20** A transition that Usage does not acknowledge, or that meets a busy database, fails with `ModelCallUnacknowledged`. Running the call again continues from the record.

**Agent steps.** For SP-58 and MEX-04.

- **MEX-21** `generateStep` turns an agent step request into a funded call and the call's accepted result into the step observation, calling the consumer's `onResult` with each call result. Failed, held and unsent-exhausted calls become the observation the turn treats as failed or unknown. A call proven unsent is retried at most three times within one step. One agent turn runs per operation: the step number is the call's ordinal, so running the turn again under the same operation is its replay.

**Public surface.**

- **MEX-22** The package exports `generateStep`, `resolveOpenCalls`, `everyCallAccepted` and the type `ModelCallInput` from its main entry, and the `modelCall` table from `./db` for the migration registry and consumers' read-only joins. A single funded call is a one-step turn through `generateStep`.

## Owned data

The schema is `modelCall` in [`src/db/tables.ts`](src/db/tables.ts). Its privacy is covered by [privacy and erasure](../../../docs/system/privacy-and-data-lifecycle.md#erasure).

- **MEX-23** A `model_call` row is identified by its id and, uniquely, by its operation and ordinal. Its operation is a Usage operation and its physical attempt is a Usage attempt, both by foreign key. Its input and result texts are texts of its own scope, by a composite foreign key. Its reservation key is unique in its operation. Its state is one of `recorded`, `reserved`, `authorized`, `held`, `accepted`, `settled` and `released`.
- **MEX-24** Only this package writes `model_call`. A consumer may join it read-only through the operation. (inspection)
- **MEX-25** Erasing a call's scope leaves the row, its evidence and Usage's records in place and makes its texts unreadable. Settlement after erasure still happens (MEX-15).

## Invariants

- **MEX-26** A logical call has at most one authorized, unsettled physical attempt at a time. Concurrent runs of one call obtain at most one send permit.
- **MEX-27** A call whose outcome is unknown keeps Usage's whole reservation held until evidence resolves it.

## Not required

- Funded calls that are not one synchronous model step, such as asynchronous provider jobs.
- Persistence of tool effects.
