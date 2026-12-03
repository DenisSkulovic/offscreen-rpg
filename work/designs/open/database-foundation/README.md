# DB-D01 | Database foundation renewal

**Standing:** Open E1 working draft, opened 2026-12-03. Not frozen, ratified, ready or commissioned. No source construction, deployment, database connection, reset or destructive operation authorized. Owner: repository owner; author/design-cycle responsibility: ChatGPT. [E1 draft](E1-DRAFT.md).

## Target

A conventional PostgreSQL foundation for the post-demolition monorepo: node-postgres Pool, Drizzle ORM, Drizzle Kit, package-owned tables and SQL, one application migration history. Make the ordinary path small and recognizable. Preserve actual durability, concurrency, connection custody, security, migration integrity and honest uncertainty; do not preserve legacy abstractions merely because they exist or have tests.

## Boundaries

- `packages/foundation/db`: connection configuration, pool and Drizzle handle, readiness query, close, narrowly justified transaction and migration safety only.
- `tools/db-migrations`: explicit schema composition and standard generation/check workflow; no business schema ownership.
- Capability packages own tables, queries, transaction invariants and idempotency. Apps own composition, intake and process lifetime. Temporal persistence remains separate.
- Existing release migration Job, credentials and dev-slot custody are integration seams, not permission to change infrastructure or operate databases. Exceptional `tools/db-operations` tooling remains outside the initial redesign except for shared migration lock compatibility.
- The [retired predecessor](../../archive/database-foundation/README.md) is historical input only. This is a new post-demolition design, not revival of its implementation or acceptance state.

## Coordination

| Counterpart | Boundary |
| --- | --- |
| [API-D01](../api-app-foundation/README.md) | One pool, ordinary DI, host intake and drain, bounded readiness |
| [AUTHN-D01](../authn/README.md) | Native Drizzle handle, package-owned auth tables, SDK transaction option |
| [OBS-D01](../observability/README.md) | No private DB telemetry subsystem; native safe signals only |
| [WRK-D01](../worker-pod/README.md) / [TMP-D01](../temporal-runtime/README.md) | Role-specific pool only when required; native activity intake; separate Temporal persistence |
| [WEB-D01](../web-app-foundation/README.md) | No database driver or direct SQL |
| [USG-D01](../usage/README.md) | Explicit disposition of surviving financial transaction consumers and guarantees |

## Current milestone

[E1](E1-DRAFT.md) iteration 07 is the compact selected architecture after the owner-approved committee correction: native pool/Drizzle, stable-first narrow SDK correction, retirement-first consumer closure and AuthN-only migrations. [SDK evidence](SDK-SEAMS.md) retains the installed fault receipt, [retirement closure](CONSUMERS.md) replaces the earlier Usage adapter proposal, and [deployment interface](DEPLOYMENT.md) preserves the DB/INFRA role/Job/capacity decisions. [DEV schema gate agreement](DEPLOYMENT.md#dev-slot-migration-input-and-schema-gate-iteration-08) (iteration 08) selects immutable applied inputs and same-artifact native schema checking; DEV implementation/proof remains pending. Next: joint USG/MDL and schema-owner acknowledgement, exact local tracked-reference witness, final AuthN schema and INFRA/TMP capacity convergence, independent final verdict and owner ratification. No source deletion, construction, dependency install/patch, database reset or live operation authorized.

## Status log

- 2026-12-03 — owner commissioned read-only database architecture review and authorized establishment of this open dossier. Source assessment at `9d0ef372dd8932da86b7cc40b14de5ba806c38b9`; handoff/catalog baseline `543fc28a2ed0599c750eda52542091166efdb583`. Comparison shows intervening counterpart/design changes, not database implementation changes. No tests or live operations run. Initial target remains a proposal.
