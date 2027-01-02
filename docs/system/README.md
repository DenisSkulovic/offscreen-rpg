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
| [Performance and capacity](performance-and-capacity.md) | The design load for each kind of work, growing with the load, latency and throughput bounds, resource limits |
| [Observability and operability](observability-and-operability.md) | Correlation, health, diagnosability, operator control, infrastructure lifecycle |
| [Compatibility and delivery](compatibility-and-delivery.md) | Contract versioning, migrations, rollout and rollback safety, environment parity |
| [Engineering environment](engineering-environment.md) | Reproducible builds, local environments, verification obligations |
