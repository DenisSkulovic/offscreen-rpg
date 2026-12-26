# 0008 | Temporal runs story writing as durable workflows

- **Status:** Accepted
- **Date:** 2026-12-11
- **Scope:** Architecture
- **Decided by:** Owner

## Context

Writing a passage runs the Storyteller over many model and tool steps. Each model step may cost money, and an attempt can take minutes. The work outlives the HTTP request that admitted it, and it has to survive process crashes, restarts and lost acknowledgements without sending a paid step twice or losing track of one that was sent.

The [first technical architecture of 2026-09-17](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/architecture.md) proposed BullMQ on Redis, fed by a PostgreSQL outbox, with a dispatcher and a reconciler that rescanned overdue work. It named a PostgreSQL-backed job queue as a way to drop Redis. The [same day's revision](https://github.com/DenisSkulovic/offscreen-rpg/blob/215d205b2c75b9dd4ffa16c22d88a34857c5262c/docs/technical/execution.md) replaced BullMQ with Temporal: durable timers and workflow history removed the need for a second queue system and for a home-made reconciler of delayed jobs.

The [durable writer design (DUR-D01)](https://github.com/DenisSkulovic/offscreen-rpg/blob/e6949d8c7f405f6575cc52b822061829731323a0/work/archive/2026-12/other/2026-12-10--first-playable/durable-agent-execution/E2-CANDIDATE.md), ratified on 2026-12-06, re-examined the shape for the Storyteller. It compared a long API request, a database-polled job for the whole mission and one long activity for the whole turn, and selected a workflow per writing attempt with each step as an activity. It also declined Temporal's AI SDK integration, because that path bypasses the repository's spending custody. The owner had confirmed Temporal on 2026-12-03 as the durable execution foundation for Storyteller and agent flows ([Temporal infrastructure](https://github.com/DenisSkulovic/offscreen-rpg/blob/95ee240012257ed3c21e5df664e62678a5029407/docs/system/platform/temporal-infrastructure.md)).

## Decision drivers

- **Durable start and exact executor.** Admitted work starts after its transaction commits, a missed start is found by recovery, and every step verifies the one execution bound to the attempt ([writing execution](../../packages/domain/story-play/REQUIREMENTS.md#the-storytellers-step)).
- **A paid step is sent at most once.** No automatic retry of a potentially sent attempt; an unknown outcome is reconciled ([durability and recovery](../system/durability-and-recovery.md#required-behavior)).
- **Bounded recovery.** A periodic pass starts pending attempts and resolves ended ones; an execution counts as ended only on the engine's report or after its run timeout ([recovery](../../packages/domain/story-play/REQUIREMENTS.md#recovery)).
- **Convergence.** Duplicate deliveries, retried activities and competing recovery passes converge to one outcome ([Story Play invariants](../../packages/domain/story-play/REQUIREMENTS.md#invariants)).
- **Cancellation.** Checked before every step, tool call and dispatch ([writing execution](../../packages/domain/story-play/REQUIREMENTS.md#the-storytellers-step)).
- **Maintainability.** Prefer a maintained engine over writing durable continuation, timers and step history by hand.

## Considered options

1. **Temporal: a workflow per writing attempt, each step an activity, run by a Worker process.**
   - Durable start: the workflow is started after commit under a stable identity; recovery finds attempts that never started.
   - At most once: each completed step is recorded in history and reused on replay; paid activities are configured for a single attempt, and recovery asks PostgreSQL what happened.
   - Recovery and convergence: the engine reports whether an execution ended; history makes replays deterministic.
   - Cancellation: native cancellation between steps.
   - Maintainability: continuation, timers and retries come from the engine. Costs: a second stateful service, deterministic workflow code and versioned deployments.
2. **BullMQ on Redis, fed by a PostgreSQL outbox with a dispatcher and reconciler.**
   - Durable start: the outbox gives it.
   - At most once: jobs are retried whole; per-step progress has to be stored and resumed by hand.
   - Recovery: delayed jobs are hints, so a reconciler rescans PostgreSQL for overdue work.
   - Cancellation: by checks inside the job.
   - Maintainability: Redis becomes required, and the step history and reconciler are written in the repository.
3. **A PostgreSQL job table polled by the Worker, running the whole mission.**
   - Durable start: the job row is committed with the admission.
   - At most once and recovery: the whole turn reruns or resumes from hand-written checkpoints; per-step durability is weaker.
   - Maintainability: no new service, but durable continuation, timers and step history are reimplemented.
4. **Run the writing inside the API request.**
   - Durable start, recovery: fails. A restart loses the attempt.
   - Maintainability: the simplest, but it does not meet the drivers.

## Decision

We will run story writing as Temporal workflows: one workflow per writing attempt, with each model call, tool call and control operation as an activity, started only after the admitting PostgreSQL transaction commits.

The workflows and activities live in the story-play package. The Worker application is a generic host for them. PostgreSQL stays the authority on what happened; Temporal history is operational evidence, not product data.

## Consequences

- Each step survives crashes and restarts, and the workflow resumes where it stopped.
- Temporal is a second stateful service, with its own persistence, to run in every environment that writes stories.
- Workflow code is deterministic. It imports no database or network client; histories are replay-tested, but replay of a history written by an earlier build is not yet tested.
- Running attempts finish on the build that started them, so Worker releases are versioned and old builds drain before retirement.
- Activity inputs and results carry story content into history. That content is encrypted, large payloads leave history ([0010](0010-s3-object-storage.md)), and [story erasure deletes the matching workflow histories](0016-histories-lapse.md).
- Temporal's own retry cannot resolve a paid step whose outcome is unknown. That case is handled by recovery against PostgreSQL and Usage.
- The release environment does not run Temporal today, so story writing has not run in a cluster.

## Revisit when

- A writing attempt becomes one bounded call that completes within a request.
- The environment chosen for release cannot run a Temporal service, and a hosted Temporal service is not affordable for it.
- A requirement appears that Temporal's execution model cannot meet, such as running one attempt across workers on different builds.

## Realized in

- [Durable execution](../architecture/concepts/durable-execution.md)
- [Building blocks](../architecture/building-blocks.md)
- [Continuing a story](../architecture/runtime/continuing-a-story.md)
- [Solution strategy: durable work is admitted before it runs](../architecture/solution-strategy.md#p7-durable-work-is-admitted-before-it-runs)
- [Writing execution](../../packages/domain/story-play/REQUIREMENTS.md#the-storytellers-step)
- [Temporal platform](../../infra/kubernetes/platform/temporal/REQUIREMENTS.md#required-behavior)
- [Compatibility and delivery: durable execution](../system/compatibility-and-delivery.md#durable-execution)
