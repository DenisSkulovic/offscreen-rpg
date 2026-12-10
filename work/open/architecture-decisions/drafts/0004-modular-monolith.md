# 0004 | Build a modular monolith run as separate Web, API and Worker processes, not a service per capability

- **Status:** Accepted
- **Date:** 2026-12-10
- **Scope:** Architecture
- **Decided by:** Owner

## Context

Storyhand's capabilities (stories, story play, Storyteller profiles, document collections, authentication, spending and administration) keep their data in one PostgreSQL database. Some operations span several of them and have to commit together: admitting a story step, for example, commits its receipt, its attempt and its financial operation in one transaction. Writing a passage calls a model and takes far longer than an HTTP request should stay open. One owner runs and operates the whole system.

The [first technical architecture](https://github.com/DenisSkulovic/offscreen-rpg/blob/fd4b424ac202cf0630e7d1164279fd6c08a40bf7/docs/technical/architecture.md#runtime-shape) (September 2026) chose a TypeScript modular monolith: the API and the workers import the same application modules and use the same database, as separate processes so that long model calls do not occupy HTTP requests. It allowed extracting a service only when a measured scaling, ownership or isolation need paid for independent deployment, contracts and failure handling. In November 2026 the original record [D-0001](https://github.com/DenisSkulovic/offscreen-rpg/blob/43cc44b0643e629ea0c7960208b66249b8ea428d/docs/decisions/D-0001--modular-engine.md) kept that shape and set aside [event-sourced microservices](https://github.com/DenisSkulovic/offscreen-rpg/blob/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical/engine/selected-architecture.md#alternatives-that-lose-for-now) because they need many operational contracts before domain seams are stable. On 2026-11-19 the owner added an educational laboratory that practiced separately deployable processes, including a private Game Authority process behind the API; that process was removed with the old engine in the December 2026 package regrouping.

This record supersedes [0001](0001-modular-engine.md). 0001 also carried the rule that a model is not the sole authority over committed effects; that rule is principle [P8](../architecture/solution-strategy.md#p8-the-model-proposes-the-system-decides) of the solution strategy and is not part of this decision.

## Decision drivers

- **Atomic changes across capabilities.** Each kind of state has one owner, and owners commit together through transaction-scoped operations ([P4](../architecture/solution-strategy.md#p4-one-owner-for-each-kind-of-state), [transactions and idempotency](../architecture/concepts/transactions-and-idempotency.md#how-it-works), [selected provider-expense custody](../system/platform/spending-and-entitlements.md#selected-provider-expense-custody)).
- **Long work outside the request, recovered without repeating effects.** Admitted work runs durably after the request returns ([P7](../architecture/solution-strategy.md#p7-durable-work-is-admitted-before-it-runs), [dispatch and recovery guarantees](../system/platform/inference.md#dispatch-and-recovery-guarantees), [quality goal 4](../architecture/README.md#quality-goals)).
- **Guarantees enforced by their owner**, whichever process calls it ([P6](../architecture/solution-strategy.md#p6-guarantees-live-with-their-owner)).
- **Operability.** One person can build, release and recover the whole system.
- **Scalability and fault isolation.** Story writing can be scaled and restarted without taking the HTTP interface down.

## Considered options

1. **One process for everything.** The simplest to deploy. Atomic changes stay local calls. But model calls and workflow execution would share the process lifetime and resources with HTTP traffic, a restart for any change would interrupt writing, and writing could not be scaled on its own. It fails the long-work and fault-isolation drivers.
2. **A modular monolith of packages composed by separate Web, API and Worker processes.** Packages are called in process and share one database, so an admission that touches story play and spending commits in one transaction. The Worker runs long work outside HTTP and can be scaled and restarted separately. There is one codebase and one release. Package boundaries are kept by dependency rules and review rather than by the network.
3. **A service per capability, each with its own database, possibly event-sourced.** Gives independent deployment and hard isolation between capabilities. Committing a story admission and its financial operation together would become a cross-service protocol with compensation, each boundary a versioned network contract, and every service a separate thing to run, monitor and recover. It does worse on atomic changes and operability, and its benefits (independent teams and release cadences) do not exist here.

## Decision

We will build Storyhand as a modular monolith: capability packages composed by three kinds of process, Web, API and Worker, that share one codebase and one PostgreSQL database, and not as a service per capability.

A call from one package to another stays an in-process call. Applications only compose packages ([P1](../architecture/solution-strategy.md#p1-applications-are-composition-roots)). Each Worker process runs one role.

## Consequences

- Operations that span capabilities commit in one database transaction, with no distributed protocol between them.
- HTTP requests do not wait on model calls, and the Worker scales and restarts independently of the API and Web.
- Package boundaries are not enforced by the network. A misuse of another package's internals is caught only by dependency rules and review.
- All processes share one schema. A migration has to stay compatible with both the old and the new processes during a rollout.
- A defect or a heavy dependency in a shared package reaches every process that composes it.
- The database is one shared capacity limit and one shared failure domain.
- Moving work from the API to the Worker needs a durable hand-off, which is a separate decision.

## Revisit when

- A capability shows a measured scaling, availability or isolation need that the shared processes and database cannot meet.
- A capability gets its own owning team or a release cadence independent of the rest.
- A requirement calls for a trust boundary, such as separating provider credentials or spending custody into their own credentialed process, that an in-process package cannot provide.

## Realized in

- [Building blocks: applications and services](../architecture/building-blocks.md#applications-and-services) and [server-side packages](../architecture/building-blocks.md#server-side-packages)
- [Deployment](../architecture/deployment.md#development)
- [Solution strategy: P1](../architecture/solution-strategy.md#p1-applications-are-composition-roots), [P4](../architecture/solution-strategy.md#p4-one-owner-for-each-kind-of-state) and [P6](../architecture/solution-strategy.md#p6-guarantees-live-with-their-owner)
