# 0017 | One Worker process runs any set of roles, chosen by its settings

- **Status:** Accepted
- **Date:** 2026-12-31
- **Scope:** Architecture
- **Decided by:** Owner

## Context

A role is one kind of background work with its own source: Story Play writes passages from Temporal. A second role, for Stripe's events from RabbitMQ, is [designed](https://github.com/DenisSkulovic/offscreen-rpg/issues/177), and finer ones, such as illustrations alone, may follow. [Record 0004](0004-modular-monolith.md#decision) says that each Worker process runs one role. With several roles, that would make every environment run as many Workers as there are roles, also a developer's machine and a small release.

This record replaces that sentence of 0004. Everything else in 0004 holds.

## Decision drivers

- **Freedom of deployment.** Whoever runs Storyhand decides how work is spread over processes, without a change to the code ([Worker: roles](../../apps/worker/REQUIREMENTS.md#roles)).
- **Cost and operability.** An idle Worker takes several hundred megabytes, and one person runs the whole system.
- **Fault isolation and least privilege.** Slow or failing work of one kind should not hold up another, and a process should hold only the credentials it uses ([secrets and credentials](../system/security-boundaries.md#secrets-and-credentials)).

## Considered options

1. **One role in each process.** The strongest isolation and the fewest credentials for each process. It fixes the number of Workers to the number of roles, everywhere, so it fails the drivers of freedom and cost.
2. **Every process runs every role.** One simple deployment. No kind of work can be scaled, isolated or given fewer credentials than all of them.
3. **A process runs the roles that its settings name: one, some or all.** The first two options remain available as settings. The host has to start, watch and stop several roles side by side, and roles that share a process share its fate.

## Decision

We will build one Worker image whose process runs any set of roles, named by its settings.

No role may need another in the same process. Development runs all roles in one Worker.

## Consequences

- Splitting or joining Workers is a change of configuration, not of code.
- Roles in one process share its memory and its end: when one fails for good, the others finish the work in hand and the process ends.
- A process with several roles holds the credentials of all of them. Whoever needs isolation splits them.
- Each role opens its own connections, so a mix of roles counts against the limit of the database.
- The host is tested with several roles, also while only one exists.

## Revisit when

- A role cannot share a process with another, because of its memory, its runtime or its credentials.
- Every environment runs the same mix, so that the choice is no longer used.

## Realized in

- [Worker: roles](../../apps/worker/REQUIREMENTS.md#roles)
- [Building blocks: applications and services](../architecture/building-blocks.md#applications-and-services)
- [Solution strategy: P1](../architecture/solution-strategy.md#p1-applications-are-composition-roots)
