# 0016 | Execution histories and stored payloads of an erased story lapse, and are not deleted with it

- **Status:** Accepted
- **Date:** 2026-12-26
- **Scope:** Architecture
- **Decided by:** Owner

## Context

Writing a passage leaves story text in Temporal: the inputs and results of each activity stand in the workflow history, encrypted, and large ones in object storage behind a reference. [Record 0008](0008-temporal-durable-execution.md#consequences) says that erasing a story deletes the matching workflow histories, and [record 0010](0010-s3-object-storage.md#consequences) that stored payloads wait for a lifecycle rule. No code deletes a history.

The [design that makes each call of a turn its own step](https://github.com/DenisSkulovic/offscreen-rpg/blob/aa265501f6f119d707cbe1a209ba7266e36fc12e/work/open/turn-steps/PROPOSAL.md) puts more story text into histories, because every model step carries the conversation. The question had to be settled before that is built. This record replaces the sentence of 0008 on the deletion of histories; everything else in 0008 holds.

## Decision drivers

- **Erasure reaches every copy,** and what remains is stated plainly ([erasure](../system/privacy-and-data-lifecycle.md#erasure)).
- **Confidentiality.** Until a copy is gone, nobody outside the system can read it ([invariants of privacy](../system/privacy-and-data-lifecycle.md#invariants)).
- **Simplicity and operability.** Each further step of an erasure can fail, and has to be repeated and watched.

## Considered options

1. **Delete each history when its story is erased.**
   - Erasure: the history is gone at once. The large payloads in object storage are not: they still wait for their expiry.
   - Confidentiality: the payloads that wait are encrypted, as in the second option.
   - Simplicity: the erasure gets an operation against a second system that can fail or meet a running execution, so it needs a record of what is still to be deleted, and retries.
2. **Let histories and stored payloads lapse together, within one stated bound.**
   - Erasure: a copy outlives the story for some days, and the privacy requirements say for how long at most.
   - Confidentiality: the copies stay encrypted until they are gone.
   - Simplicity: no code. The history retention of Temporal and the expiry rule of the bucket do it, but both have to be declared, or a copy stays for ever.

## Decision

We will let the execution histories and stored payloads of an erased story lapse, encrypted until then, within one bound for both, and not delete them when the story is erased.

## Consequences

- Erasing a story needs no operation on the workflow engine.
- For some days after an erasure, encrypted text of the story still exists. This is stated to whoever asks what remains.
- Every release environment that writes stories has to declare both periods, and the Worker checks them before it writes.
- The history of an execution can be inspected only for a short time. What has to last is in PostgreSQL.
- The bound also limits how long an execution may stay open.

## Revisit when

- A law, a contract or a promise to participants asks for a shorter time than the bound.
- Temporal or the object store cannot delete within it.
- Payloads are kept that are not encrypted, or whose key is known outside the system.

## Realized in

- [Privacy and data lifecycle: bounds](../system/privacy-and-data-lifecycle.md#bounds)
- [Durable execution](../architecture/concepts/durable-execution.md)
- [Temporal platform](../../infra/kubernetes/platform/temporal/REQUIREMENTS.md#required-behavior)
- [Object storage platform](../../infra/kubernetes/platform/object-storage/REQUIREMENTS.md#required-behavior)
- [Worker: roles](../../apps/worker/REQUIREMENTS.md#roles)
