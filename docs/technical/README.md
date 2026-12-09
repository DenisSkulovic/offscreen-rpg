# Technical documentation

System-wide and cross-package engineering requirements and reusable foundations after the December 2026 reset. A package's own requirements live at its root ([where requirements live](../../REPOSITORY-STRUCTURE.md#where-requirements-live)); these pages link them rather than restate them. The product vision is [separate](../product/README.md). Current source and evidence establish implementation; a technical contract does not establish deployment, qualification or permission to operate.

## Start with the current architecture

[Architecture overview](../architecture/README.md) explains the retained application and platform boundaries. The [binding architecture laws](../../.agents/rules/architecture-boundaries.md) govern new code: conventional thin applications, package-owned product logic, native framework/SDK mechanisms, intentional public surfaces, no speculative abstractions. The [open designs](../../work/designs/README.md) own proposed renewals.

| Application | Current source entry |
| --- | --- |
| Web | [Next.js](../../apps/web/README.md) |
| API | [NestJS](../../apps/api/README.md) |
| Worker | [Generic execution host](../../apps/worker/README.md) |

Do not infer completed gameplay, live model access, or a runnable default cluster topology from these entrypoints.

## Foundations

These technical documents have been shortened during the reset. They describe retained boundaries and obligations, not a new domain design or a quality certification of every surviving package.

| Concern | Contract and source |
| --- | --- |
| Generic agent execution | [Agents](platform/agent-core.md), [package](../../packages/ai/agents/README.md) |
| Guarded inference | [Models](platform/inference.md), [package](../../packages/ai/models/README.md) |
| Financial limits and provider exposure | [Spending and entitlements](platform/spending-and-entitlements.md), [usage](../../packages/commerce/usage/README.md), [entitlements](../../packages/commerce/entitlements/README.md) |
| PostgreSQL and migrations | [Database infrastructure](platform/database-infrastructure.md), [DB package](../../packages/foundation/db/README.md) |
| Storage and optional cache | [Persistence and caching](platform/persistence-and-caching.md), [text versioning](../../packages/foundation/text-versioning/README.md), [object storage](../../packages/foundation/object-storage/README.md), [cache](../../packages/foundation/cache/README.md) |
| Durable execution host | [Worker](../../apps/worker/README.md) |
| Deployment and development | [Deployment and compatibility](platform/deployment-and-compatibility.md), [developer environments](platform/developer-environments.md) (topology evolving; check current source and operator gates) |
| Engineering system and code quality | [Monorepo engineering](platform/monorepo-engineering.md), [code quality](../../.agents/rules/code-quality.md) |
| Evidence and qualification | [Verification programmes](platform/verification-programmes.md), [capability catalog](../../infra/verification/CAPABILITIES.md) |

## Platform operations

The following retained infrastructure owners remain useful, but their older realization notes and cross-links still require reconciliation. Use the [runbooks](../runbooks/README.md), actual infrastructure source and current operator permissions for commands.

| Concern | Document |
| --- | --- |
| Database maintenance | [Database operations](platform/database-operations.md) |
| Release platform (previous estate) | [Release platform](platform/local-developer-platform.md), [operator experience](platform/infrastructure-operator-experience.md) |
| S3-compatible storage | [Object storage infrastructure](platform/object-storage-infrastructure.md) |
| Redis | [Native Redis](platform/redis-native-infrastructure.md) |
| RabbitMQ | [Native RabbitMQ](platform/rabbitmq-native-infrastructure.md) |
| Temporal | [Temporal infrastructure](platform/temporal-infrastructure.md) |
| Observability | [Native observability](platform/observability-native-infrastructure.md), [workstation observability](platform/workstation-observability.md) |

## Application contracts pending reconciliation

The following five documents still contain old application specifications. They are **not current implementation instructions** for the renewed applications. Their still-applicable security and correctness constraints remain in force; resolve material ambiguity with the owner and current designs instead of inferring a replacement architecture.

- [Topology](platform/topology.md)
- [HTTP API and client contracts](platform/http-api-and-client-contracts.md)
- [Identities and access](platform/identities-and-access.md)
- [Security and trust boundaries](platform/security-and-trust-boundaries.md)
- [Agent Worker](platform/agent-worker.md)

These pages are deferred while their owning subsystems are under active renewal. Do not copy their historical routes, schemas, worker registrations or deployment profiles into new code.

## Standing constraints and retired architecture

Authentication is not authorization. Private data must remain isolated; a model is not the authority for mechanics, money or durable effects. Preserve atomic publication, stable command identity, migration integrity, idempotency, exact immutable references and branch isolation. Never convert uncertain provider expense or an unknown commit outcome into safe retry without reconciliation. Never treat a cached projection as durable truth. These constraints survive retirement of particular implementations. See [decisions](../decisions/README.md), [architecture laws](../../.agents/rules/architecture-boundaries.md) and the applicable foundation contracts above.

The old admin, client, engine, lab, application observability and Storyteller technical trees, plus the old data/persistence, execution/delivery and notification pages, were removed. Recover their exact content from the [pre-documentation-reset tree](https://github.com/DenisSkulovic/offscreen-rpg/tree/a202807a1dc6eaa26dbd7f33872da4d2b31d9ae3/docs/technical) if historical rationale is necessary. It is not a mandate to rebuild the deleted system. This index neither commissions a successor nor waives safety, compatibility or missing proof.
