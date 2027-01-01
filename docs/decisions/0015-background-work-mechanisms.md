# 0015 | Background work runs on a CronJob, RabbitMQ or Temporal, chosen by the kind of work

- **Status:** Accepted
- **Date:** 2026-12-24
- **Scope:** Architecture
- **Decided by:** Owner

## Context

[Record 0008](0008-temporal-durable-execution.md) chose Temporal for writing a story: long work of many paid steps. Since then other background work has appeared that is nothing like it. Billing needs its copy of Stripe repaired every few minutes: one bounded step, safe to repeat, whose list of open items is already in PostgreSQL. Stripe's events are handled in the API process after the answer to Stripe. Email and several parts reacting to one paid invoice are foreseeable.

Temporal was the only mechanism running, so each new piece of work drifted towards it. The release definition already names a RabbitMQ broker that no application uses. The question is which mechanism a new piece of background work gets.

## Decision drivers

- **No admitted work is lost or done twice** ([durability and recovery](../system/durability-and-recovery.md#required-behavior)).
- **Simplicity:** the work carries no machinery that its own shape does not need.
- **Isolation:** a failure or backlog of one kind of work does not stop another.
- **Least secret per process** ([security boundaries](../system/security-boundaries.md#invariants)).
- **Operability:** a run, its failure and its backlog can be seen with ordinary tools.

## Considered options

1. **Temporal for all background work.** One engine, one view of every run, and native schedules.
   - No loss: strong, also where the work does not need it.
   - Simplicity: a one-step job gets a workflow, an activity, a Worker role and a process that always runs.
   - Isolation: story writing and unrelated chores share one engine and its outages.
2. **RabbitMQ for all background work, with a clock that publishes messages.**
   - No loss: delivery is at least once; a commit followed by a publish still needs an outbox or a sweep.
   - Simplicity: right for one-step jobs; the state of a long story turn would be written by hand.
   - A broker keeps no time, so scheduled work needs a second part anyway.
3. **By the kind of work: a Kubernetes CronJob for simple periodic work, RabbitMQ for many independent jobs or several consumers of one event, Temporal for long work of several steps.**
   - No loss: each kind uses the guarantee its mechanism gives; the durable record stays in PostgreSQL in all three.
   - Simplicity: each piece of work gets the least machinery that fits it.
   - Isolation: a chore does not depend on the workflow engine, nor a workflow on the broker.
   - Cost: up to three mechanisms to know and operate.
4. **A PostgreSQL job table polled by the Worker for everything that is not a workflow.**
   - No loss: the job commits with the change that caused it.
   - Simplicity: no broker, but claiming, backoff, dead letters and fan-out are written and maintained here.

## Decision

We will choose the mechanism by the kind of work:

- **A Kubernetes CronJob** starts periodic work that is one bounded step, safe to repeat, and caught up by the next run when a run is missed.
- **RabbitMQ** distributes many independent short jobs among any free workers, or delivers one event to several consumers.
- **Temporal** runs work of several steps whose progress has to survive a crash: long waits, paid steps, cancellation between steps. A periodic pass over Temporal's own executions stays with Temporal.

RabbitMQ enters with the first work that has its shape, not before. The release definition keeps the broker for it.

## Consequences

- Billing's repair becomes a CronJob that runs the command it already has; no Worker role and no permanent process is added.
- A new piece of background work is first classified, and its proposal says why its kind is the one it names.
- The CronJob exists only in the release environment. In development the same command is run by hand.
- A CronJob may start a run twice or not at all, so its work has to stay safe to repeat.
- The first use of RabbitMQ brings a broker to operate in every environment that uses it, a consumer role in the Worker, and an outbox or sweep between the database commit and the message.
- Story Play's recovery pass, which works on Temporal executions, stays where it is. Image disposal and cost correction are CronJobs of the Worker image.

## Revisit when

- The number of scheduled jobs, or the need to pause and rerun them, outgrows what a cluster's CronJobs show.
- Work with RabbitMQ's shape appears, and its measured load would be met by claiming rows in PostgreSQL alone.
- The release environment is no longer Kubernetes.

## Realized in

- [Solution strategy: background work gets the mechanism of its kind](../architecture/solution-strategy.md#p9-background-work-gets-the-mechanism-of-its-kind)
- [Deployment](../architecture/deployment.md#release)
- RabbitMQ: [Stripe's events](../../packages/commerce/billing/REQUIREMENTS.md#events-handed-over-by-message), with [Billing's repair](../../infra/kubernetes/charts/storyhand/README.md#the-billing-repair) as the sweep
- [Application workloads](../../infra/kubernetes/charts/storyhand/REQUIREMENTS.md#required-behavior)
- [Durable execution](../architecture/concepts/durable-execution.md)
