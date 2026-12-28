# Durability and recovery

**Type:** system requirements. **Owns:** what survives the loss of a process, connection or message, how retries are limited, how an unknown outcome is resolved, and what restore and environment operations must preserve. **Does not own:** command identity and atomic commits ([data integrity](data-integrity.md)), holding uncertain expense ([financial integrity](financial-integrity.md)), or how operations report progress ([observability and operability](observability-and-operability.md)).

## Purpose

A participant who comes back days later must find their story exactly as they left it, and a crash, lost message or timeout must neither lose admitted work nor repeat an effect ([history is exact and persistent](../product/foundations/vision.md#history-is-exact-and-persistent), [publication](../product/storyteller/library-and-workbench.md#publication)). These guarantees bind every unit that runs, retries or recovers work. [Durable execution](../architecture/concepts/durable-execution.md) and the [failure paths of continuing a story](../architecture/runtime/continuing-a-story.md#failure-paths) show how they are met.

## Required behavior

**Admitted work survives.**

- Work admitted by a committed record survives the loss of any process, worker, connection or message, and resumes from committed state.
- Cancellation propagates to running work. An infrastructure failure is surfaced as a failure, not masked by an automatic restart.

**Unknown outcomes are read, never repeated.**

- When the outcome of a commit, a provider send, a publication, a tool effect or an infrastructure change is unknown, it is resolved by reading the authoritative record by its stable identity, on the authoritative copy. The lookup distinguishes committed, absent, conflicting and unavailable, and changes nothing. The action is never repeated, and the outcome is never assumed to be success or failure.
- [Making a customer at the payment service](financial-integrity.md#required-behavior) has a narrow exception to this and to the retry rules below, stated with customer payments.
- An unknown effect is reported by the unit that executed it and resolved only by the unit that owns the effect.
- After an unknown outcome, a client reads the same operation. It never submits the command again by itself and never shows the outcome as success or failure ([states](../product/experience/reading-and-choosing.md#states)).
- A read that finds an operation absent does not prove it can no longer commit. A client keeps the operation's identity and request, and resolves the absence only by reading again or by the participant explicitly submitting the same command under the same identity, which the owning unit replays or admits once. Absence is never treated as non-execution because time has passed.

**Retries.**

- What a paid or mutating step has sent or changed is never sent or changed again automatically. A step of durable execution may run again under the same identity, because it reads its record first and answers from it. A provider attempt that may have been sent is repeated only when it is proven unsent.
- A store transaction is retried automatically only as a whole operation, after a confirmed abort, under the same stable identity.
- A refusal proven to have had no effect returns to its requester and is not retried automatically.
- Overload, a refusal or unavailability never triggers an automatic retry of a mutation.

**Environment operations.**

- Routine operations on an environment (ensure, start, stop, upgrade, rollout) never delete retained data. Teardown, reset and destructive rollback are separate operations that need explicit authority.
- An infrastructure change whose outcome is uncertain keeps the state it reached and is inspected before the next apply ([infrastructure lifecycle](observability-and-operability.md#infrastructure-lifecycle)). It is not rolled back or cleaned up automatically.
- The release environment's authoritative store is backed up continuously to storage outside its own volumes, and restoring it into a new cluster is a documented, demonstrated procedure. Its recovery-point and recovery-time objectives and the backup retention are in the [PostgreSQL platform](../../infra/kubernetes/platform/postgres/REQUIREMENTS.md#bounds).

## Invariants

- An unknown outcome is never converted into a known failure, a safe retry or a zero without reconciliation against the authoritative record. A model call's unknown cost is recorded as an estimate marked as one ([financial integrity](financial-integrity.md#invariants)); the call is still never sent again.
- Committed records outlive the code that wrote them. A release, a migration or the retirement of an implementation never deletes or rewrites committed records, including financial records and their protections.
- A restore or failover that loses acknowledged records stops the affected work until it is reconciled against external evidence, such as the supplier's records. It is never hidden by resetting state.
- Deleting an environment, its execution history or its cluster is not a backup.

## Bounds

- **Limit:** automatic retries of any durable step are bounded in number and time.

## Not required

- Recovering from an unknown outcome by repeating the action automatically.
- Deciding who bears an uncertain expense while it is unresolved: [financial integrity](financial-integrity.md#invariants).
