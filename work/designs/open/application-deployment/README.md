# INFRA-D01 | Application deployment foundation

**Standing:** Open design, initial E1 proposal, 2026-12-03. Owner commissioned the focused post-demolition review and authorized establishment of this dossier. Not ratified, Ready or commissioned for construction. Source review at `9d0ef372dd8932da86b7cc40b14de5ba806c38b9`; refreshed against main `543fc28a2ed0599c750eda52542091166efdb583` (two intervening documentation-only commits). Local dirty state and live resources unobserved. No cluster operation, deployment, reset, deletion, migration or provider spend authorized.

- [E1 draft](E1-DRAFT.md): source inventory, proposed conventional target, exact ownership boundaries, open contract decisions and proof obligations.
- [Release installation and custody](RELEASE.md): refined create-only deployment, native ownership-safe teardown, exact credential boundaries, additional findings I08–I10 and observed executable caller map.
- [Workload chart and development binding](WORKLOADS.md): ordinary resource templates, explicit per-role profiles, revised Web/API lifecycle, parked Worker and dev-slot convergence (I11).
- [Gateway and authentication routing](GATEWAY.md): exact destination selection, backend method authority, native normalization decision, private ingress and final A1 cutover (I12).
- [Application telemetry collection](COLLECTOR.md): native OTLP lane, NetworkPolicy and TLS, signal identity, bounded delivery and existing Helm history custody (I13).
- Counterparts: [WEB-D01](../web-app-foundation/README.md), [API-D01](../api-app-foundation/README.md), [WRK-D01](../worker-pod/README.md), [TMP-D01](../temporal-runtime/README.md), [AUTHN-D01](../authn/README.md), [OBS-D01](../observability/README.md). [DB-D01](../database-foundation/README.md) owns database and migration contracts.
- Existing source owners: [infrastructure](../../../../infra/README.md), [architecture laws](../../../../.agents/rules/architecture-boundaries.md), [design method](../../../../.agents/rules/target-driven-renewal.md).

**Goal:** three conventional Kubernetes applications (Next.js Web, NestJS API, native Temporal Worker), existing development slot isolation and platform services, ordinary native rollout and telemetry. Remove application-specific machinery left behind by demolition, not legitimate custody or safeguards.

**Next milestone:** release, workload, routing and collection contracts are refined in RELEASE.md, WORKLOADS.md, GATEWAY.md and COLLECTOR.md (still proposed). Jointly resolve DB credential/migration, eventual Worker binding/metrics law, final A1-only release and native canonicalization, and OBS lab trust/TLS/identity and exact Collector history transition. Complete executable caller closure, targeted native-mechanism evidence, self-defense, independent review and informed owner ratification before construction planning. No Change or queue selection is created by this dossier.
