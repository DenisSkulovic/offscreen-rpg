# System requirements

What Storyhand as a whole must guarantee, one document per guarantee concern, independent of technology. These requirements are constrained by the [product specification](../product/README.md) and constrain each unit's own requirements; the [architecture](../architecture/README.md) shows how they are met. How these documents are written and audited is the [technical documentation rule](../../.agents/rules/technical-documentation.md).

| Concern | Covers |
| --- | --- |
| [Identity and access](identity-and-access.md) | Authentication, authorization, sessions, isolation between accounts, operator access |
| [Security boundaries](security-boundaries.md) | Trust boundaries, untrusted input, secrets, third-party code |
| [Privacy and data lifecycle](privacy-and-data-lifecycle.md) | Personal data, retention, erasure, redaction in telemetry |
| [Data integrity](data-integrity.md) | State authority, transactions, concurrency, idempotency, consistency across stores |
| [Durability and recovery](durability-and-recovery.md) | Loss tolerance, retries, ambiguous outcomes, backup and restore |
| [Financial integrity](financial-integrity.md) | Provider spending, charges, limits, accounting of uncertain costs |
| [Performance and capacity](performance-and-capacity.md) | Latency and throughput bounds, resource limits |
| [Observability and operability](observability-and-operability.md) | Correlation, health, diagnosability, operator control, infrastructure lifecycle |
| [Compatibility and delivery](compatibility-and-delivery.md) | Contract versioning, migrations, rollout and rollback safety, environment parity |
| [Engineering environment](engineering-environment.md) | Reproducible builds, local environments, verification obligations |

## Pages being retired

The pages in `platform/` ([agent-core](platform/agent-core.md), [agent-worker](platform/agent-worker.md), [database-infrastructure](platform/database-infrastructure.md), [database-operations](platform/database-operations.md), [deployment-and-compatibility](platform/deployment-and-compatibility.md), [developer-environments](platform/developer-environments.md), [http-api-and-client-contracts](platform/http-api-and-client-contracts.md), [identities-and-access](platform/identities-and-access.md), [inference](platform/inference.md), [infrastructure-operator-experience](platform/infrastructure-operator-experience.md), [local-developer-platform](platform/local-developer-platform.md), [monorepo-engineering](platform/monorepo-engineering.md), [object-storage-infrastructure](platform/object-storage-infrastructure.md), [observability-native-infrastructure](platform/observability-native-infrastructure.md), [persistence-and-caching](platform/persistence-and-caching.md), [rabbitmq-native-infrastructure](platform/rabbitmq-native-infrastructure.md), [redis-native-infrastructure](platform/redis-native-infrastructure.md), [security-and-trust-boundaries](platform/security-and-trust-boundaries.md), [spending-and-entitlements](platform/spending-and-entitlements.md), [temporal-infrastructure](platform/temporal-infrastructure.md), [topology](platform/topology.md), [verification-programmes](platform/verification-programmes.md), [workstation-observability](platform/workstation-observability.md)) are being moved into the concerns above, unit requirements and the architecture by the [technical documentation restructure](../../work/open/technical-documentation/PROPOSAL.md). They are not current requirements.
