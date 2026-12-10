# Architecture overview

The December 2026 repository reset retired the previous application architecture and its detailed atlas. This page is an orientation to the surviving system, not a new domain design or a deployment claim.

## Views

- [Context](context.md): what surrounds Storyhand and what crosses each boundary.
- [Building blocks](building-blocks.md): the applications, services and packages, and what each owns.
- [Deployment](deployment.md): what runs where.
- [Information](information.md): where each kind of data lives and who is its authority.
- Runtime flows: [starting a story](runtime/starting-a-story.md), [continuing a story](runtime/continuing-a-story.md).
- Cross-cutting concepts: [identity and authorization](concepts/identity-and-authorization.md), [transactions and idempotency](concepts/transactions-and-idempotency.md), [durable execution](concepts/durable-execution.md), [cost control](concepts/cost-control.md), [telemetry](concepts/telemetry.md).

## What exists

```mermaid
flowchart LR
    Browser --> Web[Next.js web]
    Browser -->|API requests via configured edge| API[NestJS API]
    Web -->|Server session lookup| API
    API --> DB[(PostgreSQL)]
    Worker[Node worker] -->|Explicit probe role only| Temporal
```

This is a logical source map. Browser routing depends on the selected web deployment profile. The worker's probe role is not connected to a player command. The ordinary development and release application topology remains under reconciliation; the diagram does not claim that all three apps are jointly deployed.

| Application | Current responsibility |
| --- | --- |
| [Web](../../apps/web/README.md) | Next.js shell, authentication UI, server-side session checks and placeholder product pages. |
| [API](../../apps/api/README.md) | NestJS host, Better Auth, authenticated identity and health. |
| [Worker](../../apps/worker/README.md) | Process lifecycle, health and explicit Temporal probe role. No product workload. |

Reusable [packages](../../packages/README.md) supply foundations, agents, models, commerce and platform capabilities. They are not evidence of application adoption. The [infrastructure](../../infra/README.md) retains local Kubernetes and backing services; read the [developer environment contract](../system/platform/developer-environments.md) and [deployment contract](../system/platform/deployment-and-compatibility.md) before operating them.

## Where to go next

- [Product](../product/README.md): intended experience and behavior, retained independently of the reset.
- [System requirements](../system/README.md): surviving engineering constraints and contracts. Some documents are still being reconciled.
- [Decisions](../decisions/README.md): dated decisions and their current standing.
- [Runbooks](../runbooks/README.md): operating procedures, subject to current source and explicit authorization.
- [Open designs](../../work/README.md): future architecture decisions, not automatically approved implementation.

## Constraints that survive the reset

- A model proposes content; it is not the sole authority for mechanical truth, authorization, money or durable effects. Do not silently relax the standing rule in [D-0001](../decisions/0001-modular-engine.md).
- An accepted request is not a committed outcome. Durable publication must not expose half-written state. Exact immutable references must be verified before an authoritative pointer selects them.
- A historical fork must not acquire later parent facts. When that product capability is designed, authorization, exact historical identity and branch isolation need their own proof.
- A user session is not permission to access another user's data, staff powers or provider funds. Private caches and derived data never bypass resource authorization.
- Retries and recovery must preserve durable identity, idempotency and known/unknown outcomes. A timeout does not establish that an external effect did not happen. Never blindly resend an uncertain paid request.
- Source inspection, offline tests, native component proof and integrated product proof are different evidence levels. Healthy Pods alone do not prove a usable game.

## Historical atlas

The former 15 illustrated chapters covered the retired game, prior deployment shape, historical forks, staff console and proposed chaos lab. They remain available at the [last pre-retirement revision](https://github.com/DenisSkulovic/offscreen-rpg/tree/43cc44b0643e629ea0c7960208b66249b8ea428d/docs/architecture), including their rationale, diagrams and original evidence links. They no longer govern current design or serve as implementation instructions. Their technical dependencies have themselves been retired or are being reconciled. Product intent is not deleted by this retirement.
